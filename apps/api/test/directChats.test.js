import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { openStore } from "@yuk/store";
import { createPublicApp } from "../src/public.js";
import { createSessions } from "../src/telegramAuth.js";

const NOW = 1_800_000_000_000;
let server;
let base;
let store;
let sessions;
let audioDir;
const pushed = [];

before(async () => {
  let tick = NOW;
  audioDir = mkdtempSync(`${tmpdir()}/yuk-dm-audio-`);
  store = openStore({ file: ":memory:", now: () => (tick += 100) });
  sessions = createSessions(randomBytes(32), { now: () => NOW });
  store.saveDriver(101, { name: "Azimjon", username: "azim_uz" });
  store.saveDriver(102, { name: "Bobur", username: "bobur_trans" });
  store.saveDriver(103, { name: "Yashirin", username: null });
  store.saveDriver(104, { name: "O'chirilgan", username: "deleted_user" });
  store.deleteDriver(104, { via: "web" });
  store.saveDriver(9001, { name: "Yuk Agenti", username: "YukExperti" });

  const app = createPublicApp({
    store,
    env: { ...process.env, SUPPORT_USERNAME: "YukExperti" },
    chatAudioDir: audioDir,
    sessions,
    scope: "qoshni",
    onDirectMessage: (event) => pushed.push(event),
    now: () => NOW,
  });
  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      base = `http://127.0.0.1:${port}/pub`;
      resolve();
    });
  });
});

after(() => {
  server?.close();
  store?.close();
  if (audioDir) rmSync(audioDir, { recursive: true, force: true });
});

async function api(uid, method, path, body) {
  const token = sessions.issue(uid);
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      "x-app-version": "44",
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}

test("/me/chats/search: @username bo'yicha topadi va telefon/maxfiy maydon qaytarmaydi", async () => {
  const res = await api(101, "GET", "/me/chats/search?q=@bobur");
  assert.equal(res.status, 200);
  assert.deepEqual(res.json.items, [{ chatId: 102, name: "Bobur", username: "bobur_trans" }]);

  const none = await api(101, "GET", "/me/chats/search?q=deleted_user");
  assert.equal(none.status, 200);
  assert.deepEqual(none.json.items, []);
});

test("/me/chats va /me/chats/:peerId: yozish, o'qish va push xabarnoma", async () => {
  // Bo'sh xabar — 400
  const empty = await api(101, "POST", "/me/chats/102", { text: "   " });
  assert.equal(empty.status, 400);

  // O'ziga yozib bo'lmaydi — 404
  const self = await api(101, "POST", "/me/chats/101", { text: "salom" });
  assert.equal(self.status, 404);

  // 101 → 102 xabar yuboradi
  const sent = await api(101, "POST", "/me/chats/102", { text: "Salom Bobur!" });
  assert.equal(sent.status, 201);
  assert.equal(sent.json.message.from, "me");
  assert.equal(sent.json.message.text, "Salom Bobur!");
  assert.equal(pushed.length, 1);
  assert.equal(pushed[0].to.chatId, 102);

  // 102 ro'yxatda 1 ta o'qilmagan suhbatni ko'radi
  const list2 = await api(102, "GET", "/me/chats");
  assert.equal(list2.status, 200);
  assert.equal(list2.json.unreadTotal, 1);
  assert.equal(list2.json.chats[0].peer.username, "azim_uz");
  assert.equal(list2.json.chats[0].unread, 1);

  // 102 chatni ochadi → o'qiladi
  const thread2 = await api(102, "GET", "/me/chats/101");
  assert.equal(thread2.status, 200);
  assert.equal(thread2.json.messages.length, 1);
  assert.equal(thread2.json.messages[0].from, "them");

  // Endi 101 o'qilganlik (peerReadId) ni ko'radi
  const thread1 = await api(101, "GET", "/me/chats/102");
  assert.equal(thread1.status, 200);
  assert.equal(thread1.json.peerReadId, sent.json.message.id);

  const list2After = await api(102, "GET", "/me/chats");
  assert.equal(list2After.json.unreadTotal, 0);
});

test("pinlangan Sarvar (Agent) va obunaga qarab kunlik limit (Free 3, Pro 20)", async () => {
  // 101 Free obunada: Sarvar pinlangan va 3 ta xabargacha limit
  const list1 = await api(101, "GET", "/me/chats");
  assert.equal(list1.status, 200);
  assert.equal(list1.json.pinned?.peer.chatId, 9001);
  assert.equal(list1.json.pinned?.peer.name, "Sarvar");
  assert.match(list1.json.pinned?.info, /agentga murojaat qiling/);
  assert.deepEqual(list1.json.pinned?.quota, { plan: "free", used: 0, limit: 3, remaining: 3 });

  const openAgent = await api(101, "GET", "/me/chats/9001");
  assert.equal(openAgent.status, 200);
  assert.equal(openAgent.json.isAgent, true);
  assert.equal(openAgent.json.quota.limit, 3);

  for (let i = 1; i <= 3; i++) {
    const ok = await api(101, "POST", "/me/chats/9001", { text: `Savol ${i}` });
    assert.equal(ok.status, 201);
    assert.equal(ok.json.quota.used, i);
  }
  const over = await api(101, "POST", "/me/chats/9001", { text: "Savol 4" });
  assert.equal(over.status, 429);
  assert.equal(over.json.code, "limit");
  assert.equal(over.json.quota.remaining, 0);

  // Obuna Pro ga o'tsa → limit 20 ga ko'tariladi va yozish davom etadi
  store.saveDriver(101, { plan: "pro" });
  const proSend = await api(101, "POST", "/me/chats/9001", { text: "Pro savol" });
  assert.equal(proSend.status, 201);
  assert.equal(proSend.json.quota.limit, 20);
  assert.equal(proSend.json.quota.used, 4);

  // Sarvar muntazam chats ro'yxatida takrorlanmaydi (faqat pinned da)
  const listAfter = await api(101, "GET", "/me/chats");
  assert.equal(listAfter.json.chats.some((c) => c.peer.chatId === 9001), false);
  assert.equal(listAfter.json.pinned.last.text, "Pro savol");
});

test("ovozli xabar: Free da 403 (plan), Pro va Max da yuboriladi va faqat ishtirokchilarga eshitiladi", async () => {
  // 102 Free obunada — taqiqlanadi
  const denied = await fetch(`${base}/me/chats/101/voice`, {
    method: "POST",
    headers: { authorization: `Bearer ${sessions.issue(102)}`, "content-type": "audio/aac", "x-duration-ms": "4500" },
    body: Buffer.from("FAKE-AAC"),
  });
  assert.equal(denied.status, 403);
  assert.equal((await denied.json()).code, "plan");

  // 102 Pro obunaga o'tsa — yuboradi
  store.saveDriver(102, { plan: "pro" });
  const ok = await fetch(`${base}/me/chats/101/voice`, {
    method: "POST",
    headers: { authorization: `Bearer ${sessions.issue(102)}`, "content-type": "audio/aac", "x-duration-ms": "4500" },
    body: Buffer.from("FAKE-AAC"),
  });
  assert.equal(ok.status, 201);
  const { message } = await ok.json();
  assert.equal(message.audio, true);
  assert.equal(message.durationMs, 4500);

  // Qabul qiluvchi (101) eshitadi, begona (103) — 404
  const listen101 = await fetch(`${base}/me/chats/audio/${message.id}`, {
    headers: { authorization: `Bearer ${sessions.issue(101)}` },
  });
  assert.equal(listen101.status, 200);
  assert.equal(Buffer.from(await listen101.arrayBuffer()).toString(), "FAKE-AAC");

  const listen103 = await fetch(`${base}/me/chats/audio/${message.id}`, {
    headers: { authorization: `Bearer ${sessions.issue(103)}` },
  });
  assert.equal(listen103.status, 404);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { GrammyError } from "grammy";
import { openStore } from "@yuk/store";
import { createPromoLoop, promoText } from "../src/promos.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

function setup() {
  let time = 1_800_000_000_000;
  const store = openStore({ file: ":memory:", now: () => time });
  store.saveDriver(1, { name: "Ali", role: "haydovchi", phone: "+998900000001" });
  store.saveDriver(2, { name: "Bloklagan", role: "haydovchi", phone: "+998900000002" });
  store.saveDriver(3, { name: "Raqamsiz", role: "haydovchi" });
  const sent = [];
  const api = {
    async sendMessage(chatId, text) {
      if (chatId === 2) throw new GrammyError("x", { ok: false, error_code: 403, description: "Forbidden: bot was blocked by the user" }, "sendMessage", {});
      sent.push({ chatId, text });
    },
    async sendPhoto() {
      throw new Error("rasm yo'q — chaqirilmasligi kerak");
    },
  };
  const logs = [];
  const loop = createPromoLoop({ store, api, log: (line) => logs.push(line), gapMs: 0, dir: "/yo'q" });
  return { store, loop, sent, logs, advance: (ms) => (time += ms), now: () => time };
}

test("aksiya matni: sarlavha qalin, HTML belgilar zararsiz, sovg'ada muddat qatori", () => {
  const text = promoText({ kind: "gift", title: "1 <hafta> Pro", text: "Sizga & do'stlaringizga" }, { plan: "pro", until: Date.UTC(2026, 11, 17, 10) });
  assert.match(text, /^<b>1 &lt;hafta&gt; Pro<\/b>\n\nSizga &amp; do'stlaringizga\n\n🎁 ⭐ Pro obunangiz 17\.12\.2026 gacha faol\.$/);
});

test("sovg'a aksiyasi: vaqti kelganda raqam ulashganlarga yuboriladi, Pro beriladi, keyingi aylanishda tugaydi", async () => {
  const { store, loop, sent, advance, now } = setup();
  const { promo } = store.savePromo({ kind: "gift", giftDays: 7, title: "Sovg'a", text: "7 kun Pro", startAt: now() + HOUR });
  assert.deepEqual(await loop.runOnce(), { sent: 0, failed: 0 }, "hali erta");
  advance(HOUR);
  assert.deepEqual(await loop.runOnce(), { sent: 1, failed: 1 });
  assert.deepEqual(sent.map((m) => m.chatId), [1]);
  assert.match(sent[0].text, /<b>Sovg'a<\/b>[\s\S]*Pro obunangiz .* gacha faol/);
  assert.deepEqual([store.getDriver(1).plan, store.getDriver(1).planUntil], ["pro", now() + 7 * DAY]);
  assert.equal(store.getDriver(3).plan, "free", "raqamsizga berilmaydi");
  assert.deepEqual(await loop.runOnce(), { sent: 0, failed: 0 });
  assert.equal(store.getPromo(promo.id).doneAt, now(), "bir martalik aksiya tugadi");
  store.saveDriver(3, { phone: "+998900000003" });
  await loop.runOnce();
  assert.equal(sent.length, 1, "tugagan aksiya keyin kelganlarga ketmaydi");
});

test("sinov: faqat adminlarga, hech kimga sovg'a berilmaydi va hisobga kirmaydi", async () => {
  const { store, loop, sent, now } = setup();
  store.saveDriver(1, { isAdmin: true });
  const { promo } = store.savePromo({ kind: "gift", giftDays: 7, title: "Sovg'a", text: "7 kun Pro", startAt: now() + DAY });
  store.askPromoTest(promo.id);
  await loop.runOnce();
  assert.deepEqual(sent.map((m) => m.chatId), [1]);
  assert.match(sent[0].text, /^🧪/);
  assert.equal(store.getDriver(1).plan, "free");
  assert.equal(store.listPromos()[0].sent, 0);
});

test("vaqtinchalik xato: sovg'a bir marta beriladi, xabar keyingi aylanishda qayta yuboriladi; band odam kutiladi", async () => {
  let time = 1_800_000_000_000;
  const store = openStore({ file: ":memory:", now: () => time });
  store.saveDriver(1, { name: "Ali", role: "haydovchi", phone: "+998900000001" });
  store.saveDriver(2, { name: "Band", role: "haydovchi", phone: "+998900000002" });
  const sent = [];
  let broken = true;
  const busy = new Set([2]);
  const api = {
    async sendMessage(chatId, text) {
      if (broken) throw new Error("Too Many Requests: retry after 300");
      sent.push(chatId);
      void text;
    },
  };
  const loop = createPromoLoop({ store, api, log: () => {}, now: () => time, gapMs: 0, dir: "/yo'q", held: (id) => busy.has(id) });
  const { promo } = store.savePromo({ kind: "gift", giftDays: 7, title: "Sovg'a", text: "7 kun Pro", startAt: time - 1000 });
  await loop.runOnce();
  const until = store.getDriver(1).planUntil;
  assert.equal(until, time + 7 * 86_400_000, "sovg'a berildi");
  assert.equal(store.getDriver(2).plan, "free", "band odamga hali tegilmadi");
  assert.equal(store.getPromo(promo.id).doneAt, null, "tugamagan");
  broken = false;
  time += 60_000;
  await loop.runOnce();
  assert.deepEqual(sent, [1]);
  assert.equal(store.getDriver(1).planUntil, until, "sovg'a ikkinchi marta qo'shilmadi");
  busy.clear();
  await loop.runOnce();
  assert.deepEqual(sent, [1, 2]);
  await loop.runOnce();
  assert.notEqual(store.getPromo(promo.id).doneAt, null);
  assert.deepEqual([store.listPromos()[0].sent, store.listPromos()[0].failed], [2, 0]);
});

test("poke: raqam ulashilganda sovg'a 30 soniyalik aylanishni kutmaydi; aylanish ustiga tushsa — tugashi bilan yana bir marta", async () => {
  const { store, loop, sent, now, advance } = setup();
  advance(1000); // aksiya boshlanishi mavjud raqamlardan keyin
  store.savePromo({ kind: "gift", giftDays: 7, title: "Yangilarga", text: "7 kun Pro", startAt: now(), onlyNew: true });
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
  await loop.runOnce();
  assert.equal(sent.length, 0, "aksiyadan oldin ulashganlarga berilmaydi");
  store.saveDriver(3, { phone: "+998900000003" });
  loop.poke();
  await settle();
  assert.deepEqual(sent.map((m) => m.chatId), [3]);
  assert.equal(store.getDriver(3).plan, "pro");
  // Aylanish ketayotganda yana bir kishi ulashdi — o'tkazib yuborilmaydi
  store.saveDriver(4, { name: "To'rtinchi", role: "haydovchi", phone: "+998900000004" });
  const first = loop.runOnce();
  store.saveDriver(5, { name: "Beshinchi", role: "haydovchi", phone: "+998900000005" });
  loop.poke();
  await first;
  await settle();
  assert.deepEqual(sent.map((m) => m.chatId).sort(), [3, 4, 5]);
});

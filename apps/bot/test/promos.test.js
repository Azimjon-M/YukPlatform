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

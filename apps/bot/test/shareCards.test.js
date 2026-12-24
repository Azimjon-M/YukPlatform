import assert from "node:assert/strict";
import test from "node:test";
import { againError, cardKeyboard, cardText, createShareCards } from "../src/shareCards.js";

const CARD = { postId: 77, no: 3, chatId: 42, mode: "once", stopped: false, groups: 12, total: 20, queued: 8, dueAt: 1000, startedAt: 1000, checking: 0, gone: 0, alive: 0, cardId: null, issues: [] };
const button = (card) => cardKeyboard(card, 2000)?.inline_keyboard.flat()[0];

test("holat xabari: ketyapti → to'xtatish; to'xtadi / tugadi → qayta tarqatish; takror yuk — tugmasiz", () => {
  assert.match(cardText(CARD, { now: 2000 }), /E'lon #3.*12\/20/);
  assert.equal(button(CARD).callback_data, "yb:stop:77");
  const wait = { ...CARD, groups: 0, dueAt: 121_000 };
  assert.match(cardText(wait, { now: 2000 }), /2 daqiqadan keyin/);
  assert.equal(button(wait).callback_data, "yb:stop:77");
  const stopped = { ...CARD, queued: 0, stopped: true };
  assert.match(cardText(stopped), /to'xtatildi: 12 ta/);
  assert.equal(button(stopped).callback_data, "yb:again:77");
  const done = { ...CARD, queued: 0, groups: 19, gone: 1, issues: [{ target: "@g_1", note: "o'chirildi: yozish pullik" }] };
  assert.match(cardText(done), /19\/20/);
  assert.doesNotMatch(cardText(done), /@g_1/, "guruh nomi yuk beruvchiga ko'rinmaydi");
  assert.match(cardText(done, { details: true }), /@g_1 — o'chirildi: yozish pullik/);
  assert.equal(button({ ...CARD, mode: "off" }), undefined);
  assert.match(againError({ reason: "early", waitMs: 61_000 }), /2 daqiqadan/);
});

test("holat xabari bitta: bir marta yoziladi, o'zgarsa tahrirlanadi, o'zgarmasa so'rov ketmaydi; tekshiruv tugagach yopiladi", async () => {
  let card = { ...CARD };
  const calls = [];
  const saved = [];
  const store = {
    shareCards: () => [card],
    saveShareCard: (id, value) => {
      saved.push(value);
      if (value.cardId) card = { ...card, cardId: value.cardId };
    },
  };
  const api = {
    async sendMessage() { calls.push("send"); return { message_id: 500 }; },
    async editMessageText(chatId, id) { calls.push(`edit ${id}`); },
  };
  const cards = createShareCards({ api, store, log: () => {} });
  await Promise.all([cards.run(), cards.run(77)]);
  assert.deepEqual(calls, ["send"]);
  card = { ...card, groups: 20, queued: 0, checking: 20 };
  await cards.run();
  await cards.run();
  assert.deepEqual(calls, ["send", "edit 500"]);
  assert.ok(!saved.some((v) => v.done));
  card = { ...card, checking: 0 };
  await cards.run();
  assert.equal(saved.at(-1).done, true);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { mediaText, missedMessages } from "../src/opsInbox.js";

test("matnsiz xabarlar: kontakt raqami, stiker, lokatsiya, fayl ko'rinadi", () => {
  const doc = (...attributes) => mediaText({ media: { className: "MessageMediaDocument", document: { attributes } } });
  assert.equal(mediaText({ media: { className: "MessageMediaContact", firstName: "Ali", phoneNumber: "998901234567" } }), "[Kontakt yubordi: Ali, +998901234567]");
  assert.equal(doc({ className: "DocumentAttributeSticker", alt: "👍" }), "[Stiker yubordi: 👍]");
  assert.match(doc({ className: "DocumentAttributeFilename", fileName: "yuk.xlsx" }), /yuk\.xlsx/);
  assert.match(doc({ className: "DocumentAttributeVideo" }), /Video/);
  assert.equal(mediaText({ media: { className: "MessageMediaGeo", geo: { lat: 41.31, long: 69.24 } } }), "[Lokatsiya yubordi (41.3100, 69.2400)]");
  assert.equal(mediaText({ media: { className: "MessageMediaPhoto" } }), null);
  assert.equal(mediaText({}), null);
});

test("o'tkazib yuborilgan xabarlar: faqat o'qilmagan shaxsiy, bir sutkagacha, vaqt tartibida", async () => {
  const now = 1_800_000_000_000;
  const m = (id, minutesAgo, o = {}) => ({ id, className: "Message", date: now / 1000 - minutesAgo * 60, ...o });
  const dialog = (inputEntity, unreadCount, o = {}) => ({ isUser: true, entity: {}, inputEntity, unreadCount, ...o });
  const chats = { ali: [m(9, 5), m(8, 7), m(7, 3000)], vali: [m(10, 6), m(6, 8, { out: true })] };
  const asked = [];
  const client = {
    getDialogs: async () => [dialog("ali", 3), dialog("vali", 40), dialog("oqilgan", 0), dialog("bot", 2, { entity: { bot: true } }), dialog("telegram", 1, { entity: { id: 777000 } }), dialog("guruh", 9, { isUser: false })],
    getMessages: async (peer, { limit }) => (asked.push([peer, limit]), chats[peer]),
  };
  assert.deepEqual((await missedMessages(client, { now })).map((x) => x.id), [8, 10, 9]);
  assert.deepEqual(asked, [["ali", 3], ["vali", 10]]);
});

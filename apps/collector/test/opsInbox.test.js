import assert from "node:assert/strict";
import { test } from "node:test";
import { handledIds, mediaText, missedMessages } from "../src/opsInbox.js";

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
    iterDialogs: async function* () { yield* [dialog("ali", 3), dialog("vali", 40), dialog("oqilgan", 0), dialog("bot", 2, { entity: { bot: true } }), dialog("telegram", 1, { entity: { id: 777000 } }), dialog("guruh", 9, { isUser: false })]; },
    getMessages: async (peer, { limit }) => (asked.push([peer, limit]), chats[peer]),
  };
  assert.deepEqual((await missedMessages(client, { now })).map((x) => x.id), [8, 10, 9]);
  assert.deepEqual(asked, [["ali", 3], ["vali", 10]]);
});

test("o'qilgan, lekin javobsiz qolganlar: oxirgi javobdan keyingilari; qabul qilingani, egasiniki va yangisi kirmaydi", async () => {
  const now = 1_800_000_000_000;
  const m = (id, minutesAgo, o = {}) => ({ id, className: "Message", date: now / 1000 - minutesAgo * 60, ...o });
  const chats = {
    lola: [m(30, 60), m(29, 61), m(28, 62, { out: true }), m(27, 63)],
    javobli: [m(31, 50, { out: true }), m(26, 55)],
    qabul: [m(32, 40)],
    egasi: [m(33, 30)],
    yangi: [m(34, 1)],
    eski: [m(5, 3000)],
  };
  const client = {
    // 200 ta guruhdan keyin turgan suhbatlar ham topilishi kerak
    iterDialogs: async function* () {
      for (let i = 0; i < 200; i += 1) yield { isUser: false };
      for (const [k, list] of Object.entries(chats)) yield { isUser: true, entity: { id: k }, inputEntity: k, unreadCount: 0, message: list[0] };
    },
    getMessages: async (peer) => chats[peer],
  };
  assert.deepEqual((await missedMessages(client, { now, handled: new Set([32]), ownerId: "egasi" })).map((x) => x.id), [29, 30]);
});

test("inbox'dan qabul qilingan raqamlar: eskisi va buzuq qator o'tkazib yuboriladi", () => {
  const now = Date.parse("2026-12-26T10:00:00Z");
  const text = '{"at":"2026-12-26T09:00:00Z","id":7}\nbuzuq\n{"at":"2026-12-20T09:00:00Z","id":3}\n';
  assert.deepEqual([...handledIds(text, now)], [7]);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { openStore } from "../src/index.js";

function setup() {
  let t = 1_000;
  const store = openStore({ file: ":memory:", now: () => (t += 100) });
  store.saveDriver(1, { name: "Men", username: "men_uz" });
  store.saveDriver(2, { name: "Ali", username: "Ali_Driver" });
  store.saveDriver(3, { name: "Vali", username: "valisher_99" });
  store.saveDriver(4, { name: "Usernamesiz", username: null });
  store.saveDriver(5, { name: "O'chirilgan", username: "ali_old" });
  store.deleteDriver(5, { via: "web" });
  store.saveDriver(6, { name: "Bloklangan", username: "ali_ban" });
  store.banDriver(6);
  return store;
}

test("searchChatUsers: @username bo'yicha qidiradi, o'zi / usernamesiz / o'chirilgan / bloklangan chiqmaydi", () => {
  const store = setup();
  assert.deepEqual(store.searchChatUsers(1, ""), []);
  assert.deepEqual(store.searchChatUsers(1, "@"), []);
  const res = store.searchChatUsers(1, "@ali");
  assert.deepEqual(
    res.map((u) => u.username),
    ["Ali_Driver", "valisher_99"],
  );
  // Exact match birinchi, keyin prefix, keyin ichida uchraganlari
  store.saveDriver(7, { name: "Alisher", username: "ali" });
  const res2 = store.searchChatUsers(1, "ali");
  assert.deepEqual(
    res2.map((u) => u.username),
    ["ali", "Ali_Driver", "valisher_99"],
  );
  // O'zini topmaydi
  assert.deepEqual(store.searchChatUsers(1, "men"), []);
  // LIKE maxsus belgisi (%) hammaga mos bo'lib ketmaydi
  assert.deepEqual(store.searchChatUsers(1, "%"), []);
  store.close();
});

test("shaxsiy chat: yuborish, o'qish, o'qilganlik belgisi (peerReadId) va ro'yxat", () => {
  const store = setup();
  const m1 = store.sendDirectMessage(1, 2, "Salom, yuk bormi?");
  const m2 = store.sendDirectMessage(2, 1, "Ha, Andijondan bor");
  assert.equal(m1.from, "me");
  assert.equal(m1.read, false);
  assert.equal(store.unreadDirectCount(1), 1);
  assert.equal(store.unreadDirectCount(2), 1);

  // Suhbatlar ro'yxatida oxirgi xabar va o'qilmagan soni
  const chatsFor1 = store.listDirectChats(1);
  assert.equal(chatsFor1.length, 1);
  assert.equal(chatsFor1[0].peer.chatId, 2);
  assert.equal(chatsFor1[0].last.text, "Ha, Andijondan bor");
  assert.equal(chatsFor1[0].unread, 1);

  // 1-foydalanuvchi ochib o'qiydi → kelgan xabarlar o'qildi deb belgilanadi
  store.markDirectRead(1, 2);
  assert.equal(store.unreadDirectCount(1), 0);
  assert.equal(store.directReadCursor(2, 1), m2.id); // 2-foydalanuvchi yuborgani o'qilgani ko'rinadi
  assert.equal(store.directReadCursor(1, 2), 0); // 1 yuborgan m1 hali 2 o'qimagan

  // after bilan faqat yangi xabarlar keladi
  const m3 = store.sendDirectMessage(2, 1, "Narxi 3 mln");
  const tail = store.directMessages(1, 2, { after: m2.id });
  assert.deepEqual(
    tail.map((m) => m.id),
    [m3.id],
  );
  assert.equal(store.directSentCountSince(2, 1, 0), 2);
  assert.equal(store.directSentCountSince(2, 1, m3.at + 1), 0);
  const incoming = store.incomingDirectMessagesAfter(1, m2.id);
  assert.deepEqual(incoming.map((m) => m.id), [m3.id]);
  store.close();
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { hashPhone, MAIN_TG_ACCOUNT, openStore, TG_ACCOUNT_NAME } from "../src/index.js";

const fresh = () => {
  const clock = { t: 1_000 };
  return { clock, store: openStore({ file: ":memory:", now: () => clock.t }) };
};

test("akkaunt nomi: kichik lotin harflari, raqam, _ -; asosiy — «asosiy»", () => {
  assert.equal(MAIN_TG_ACCOUNT, "asosiy");
  for (const name of ["ikkinchi", "dost_1", "a2", "haydovchi-guruh"]) assert.ok(TG_ACCOUNT_NAME.test(name), name);
  for (const name of ["", "a", "Ikkinchi", "1akk", "../x", "nom bilan", "a".repeat(21)]) assert.ok(!TG_ACCOUNT_NAME.test(name), name);
});

test("hashPhone: format farqi muhim emas, raqamsiz — null, raqamning o'zi chiqmaydi", () => {
  const h = hashPhone("+998 90 123-45-67");
  assert.equal(h, hashPhone("998901234567"), "bo'shliq/format bir xil xesh berishi kerak");
  assert.notEqual(h, hashPhone("+998901234568"), "boshqa raqam — boshqa xesh");
  assert.equal(hashPhone(""), null);
  assert.equal(hashPhone(null), null);
  assert.ok(!h.includes("901234567"), "xeshda raqamning o'zi bo'lmasligi kerak");
});

test("setTgAccountOwner/setTgAccountPhoneHash: raqam xeshi saqlanadi, keyingi saqlashlar o'chirmaydi", () => {
  const { store } = fresh();
  store.setTgAccountOwner("ikkinchi", 500, hashPhone("+998901234567"));
  assert.equal(store.listTgAccounts().find((a) => a.name === "ikkinchi").phoneHash, hashPhone("998901234567"));
  // Collector o'z qatorini yozsa ham xesh (va egasi) saqlanib qoladi
  store.saveTgAccount("ikkinchi", { userId: "77", status: "ok" });
  const row = store.listTgAccounts().find((a) => a.name === "ikkinchi");
  assert.equal(row.phoneHash, hashPhone("998901234567"));
  assert.equal(row.addedBy, 500);
  // Egasi yo'q (admin qo'shgan) akkaunt uchun faqat xesh
  store.setTgAccountPhoneHash("uchinchi", hashPhone("+998901110022"));
  assert.equal(store.listTgAccounts().find((a) => a.name === "uchinchi").phoneHash, hashPhone("998901110022"));
});

test("saveTgAccount: kim va holati; berilmagan maydon o'zgarmaydi; asosiy ro'yxatda birinchi", () => {
  const { clock, store } = fresh();
  store.saveTgAccount("ikkinchi", { userId: 222, username: "ikki", firstName: "Ikki", status: "ok" });
  store.saveTgAccount(MAIN_TG_ACCOUNT, { userId: 111, username: null, firstName: "Asosiy", status: "ok" });
  clock.t = 2_000;
  store.saveTgAccount("ikkinchi", { status: "error", error: "ulanib bo'lmadi" });
  const [main, second] = store.listTgAccounts();
  assert.equal(main.name, "asosiy");
  assert.deepEqual(
    [second.name, second.userId, second.username, second.firstName, second.status, second.error, second.updatedAt, second.dialogs],
    ["ikkinchi", "222", "ikki", "Ikki", "error", "ulanib bo'lmadi", 2_000, 0],
  );
  store.saveTgAccount("ikkinchi", { status: "ok", error: null });
  assert.equal(store.listTgAccounts()[1].error, null);
});

test("setTgDialogs: ro'yxat butunlay almashtiriladi; findTgDialog — asosiy birinchi", () => {
  const { clock, store } = fresh();
  store.saveTgAccount("ikkinchi", { status: "ok" });
  store.saveTgAccount("asosiy", { status: "ok" });
  const yopiq = { id: "-1001234567", title: "Haydovchilar (yopiq)", username: null, type: "guruh", members: 80 };
  store.setTgDialogs("ikkinchi", [yopiq, { id: "-4001", title: "Kichik guruh", type: "guruh" }]);
  clock.t = 5_000;
  store.setTgDialogs("asosiy", [{ ...yopiq, members: 81 }]);
  assert.deepEqual(
    store.findTgDialog("-1001234567").map((d) => [d.account, d.members]),
    [["asosiy", 81], ["ikkinchi", 80]],
  );
  assert.equal(store.listTgAccounts().find((a) => a.name === "asosiy").dialogsAt, 5_000);
  store.setTgDialogs("ikkinchi", [{ id: "-4001", title: "Kichik guruh", type: "guruh" }]);
  assert.deepEqual(store.tgDialogs({ account: "ikkinchi" }).map((d) => d.peerId), ["-4001"], "chiqib ketgan guruh o'chdi");
  assert.equal(store.tgDialogs().length, 2);
});

test("ro'yxatni yangilash so'rovi: vaqti saqlanadi", () => {
  const { clock, store } = fresh();
  assert.equal(store.dialogsRefreshRequest(), null);
  clock.t = 7_000;
  assert.equal(store.requestDialogsRefresh(), 7_000);
  assert.equal(store.dialogsRefreshRequest(), 7_000);
});

test("manba qo'shimcha akkaunt bilan: account, nomi; a'zo bo'lish navbatiga tushmaydi; jonli belgi o'zgaradi", () => {
  const { store } = fresh();
  const before = store.changeMarks().sources;
  assert.ok(store.addSource("-1001234567", { account: "ikkinchi", title: "Haydovchilar", chatType: "group", members: 80 }));
  const row = store.listSources().find((s) => s.name === "-1001234567");
  assert.deepEqual([row.account, row.title, row.chatType, row.members], ["ikkinchi", "Haydovchilar", "group", 80]);
  assert.equal(store.requestJoin("-1001234567"), "account");
  assert.equal(row.joinState, null);
  store.addSource("@ochiq");
  assert.equal(store.listSources().find((s) => s.name === "@ochiq").account, null);
  assert.notEqual(store.changeMarks().sources, before);
  const marks = store.changeMarks().sources;
  store.saveTgAccount("ikkinchi", { status: "ok" });
  assert.notEqual(store.changeMarks().sources, marks, "akkaunt holati ham sahifani yangilaydi");
});

test("avtomatik Pro: akkaunt bog'lagan bo'lsa bas (raqam shart emas, 2026-11-26); akkaunt chiqib ketsa — tushadi", () => {
  const store = openStore({ file: ":memory:" });
  store.saveDriver(70, { profile: { x: 1 }, active: true, role: "haydovchi" });
  assert.equal(store.getDriver(70).autoPro, false);
  store.setTgAccountOwner("dost", 70, null);
  assert.equal(store.getDriver(70).autoPro, true, "raqamsiz ham");
  assert.equal(store.activeUsers("haydovchi").find((u) => u.chatId === 70).autoPro, true);
  assert.equal(store.listDrivers().find((u) => u.chatId === 70).autoPro, true);
  store.saveTgAccount("dost", { status: "error" });
  assert.equal(store.getDriver(70).autoPro, true, "vaqtinchalik ulanish xatosi — Pro qoladi");
  store.saveTgAccount("dost", { status: "logged_out" });
  assert.equal(store.getDriver(70).autoPro, false, "akkaunt chiqib ketdi");
  store.close();
});

test("Auto scan (2026-11-27): o'qib bo'lmagan (error) guruh — Auto scan qayta bosilsa 1 kun kutmasdan yana tekshiriladi", () => {
  let time = 1_000_000;
  const store = openStore({ file: ":memory:", now: () => time });
  store.saveTgAccount("ufk-1", { userId: 1, status: "ok" });
  store.setTgDialogs("ufk-1", [{ id: "-1004489147352", title: "YUK MARKAZI", username: null, type: "guruh", members: 647 }]);
  store.requestAccountScan("ufk-1");
  const since = store.listTgAccounts().find((a) => a.name === "ufk-1").scanRequestedAt;
  store.finishDialogScan("-1004489147352", { account: "ufk-1", state: "error", note: "a'zo emas" });
  assert.deepEqual(store.dialogsToScan("ufk-1", { since }), [], "shu so'rov ichida — qayta urinmaydi");
  time += 60_000;
  store.requestAccountScan("ufk-1");
  const again = store.listTgAccounts().find((a) => a.name === "ufk-1").scanRequestedAt;
  assert.deepEqual(store.dialogsToScan("ufk-1", { since: again }).map((d) => d.peerId), ["-1004489147352"]);
});

test("obunalar ko'chirish (2026-11-27): akkaunt ulagani uchun avtomatik Pro bo'lganlar bir marta haqiqiy Pro'ga o'tadi; keyin ulaganlar — yo'q", async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const file = join(mkdtempSync(join(tmpdir(), "yuk-plans-")), "yuk.db");
  let store = openStore({ file });
  store.saveDriver(10, { name: "Akkauntli", role: "haydovchi" });
  store.saveDriver(20, { name: "Oddiy", role: "haydovchi" });
  store.saveDriver(30, { name: "Max", role: "haydovchi", plan: "max" });
  store.saveTgAccount("u10-1", { userId: 999, status: "ok" });
  store.setTgAccountOwner("u10-1", 10);
  store.db.exec("DELETE FROM settings WHERE key = 'plans_v2'"); // eski baza: ko'chirish hali bo'lmagan
  store.db.close();
  store = openStore({ file });
  assert.deepEqual([10, 20, 30].map((id) => store.getDriver(id).plan), ["pro", "free", "max"]);
  // Ko'chirishdan keyin akkaunt ulagan odam Free'da qoladi (akkaunt ulash endi Pro bermaydi)
  store.saveTgAccount("u20-1", { userId: 998, status: "ok" });
  store.setTgAccountOwner("u20-1", 20);
  store.db.close();
  store = openStore({ file });
  assert.equal(store.getDriver(20).plan, "free");
  store.db.close();
});

test("yukni bo'lishish (2026-12-05): sourceHourlyRates va claimBalanceJoin — a'zo bo'lmagan eng gavjum guruh, har guruhga bir marta", () => {
  let now = 1_800_000_000_000;
  const store = openStore({ file: ":memory:", now: () => now });
  for (const name of ["@gavjum", "@ortacha", "@jimjit"]) store.addSource(name);
  store.addSource("-1005", { account: "b" });
  let id = 0;
  const fill = (source, n) => { for (let i = 0; i < n; i++) store.addPost({ source, messageId: ++id, text: `Toshkentdan Samarqandga yuk bor ${id} +998900000001`, postedAt: now }); };
  fill("@gavjum", 900);
  fill("@ortacha", 700);
  fill("@jimjit", 10);
  assert.equal(Math.round(store.sourceHourlyRates(6).get("@gavjum")), 150);
  store.setTgDialogs("b", [{ id: "-1001", title: "G", username: "Gavjum", type: "guruh" }]);
  // b — @gavjum a'zosi: keyingi gavjum guruh (@ortacha, soatiga 117); @jimjit chegaradan past
  assert.deepEqual(store.claimBalanceJoin("b", { minPerHour: 100 }), { name: "@ortacha", title: null, perHour: 117 });
  assert.equal(store.claimBalanceJoin("b", { minPerHour: 100 }), null, "ikkinchi marta urinilmaydi");
  assert.equal(store.claimBalanceJoin("c", { minPerHour: 100 }).name, "@gavjum", "boshqa akkaunt — o'zi a'zo bo'lmagan eng gavjumiga");
  store.close();
});

test("e'lonlarni tarqatish (2026-12-05): akkaunt va guruh tugmalari, navbat, guruh oralig'i, eng yangisi birinchi, taqiq va kutish", () => {
  let now = 1_800_000_000_000;
  const store = openStore({ file: ":memory:", now: () => now });
  const A = "tarqatuvchi";
  const CLOSED = "-1001234567003";
  store.saveTgAccount(A, { userId: "777", status: "ok" });
  store.saveTgAccount("ikkinchi", { userId: "778", status: "ok" });
  store.setTgDialogs(A, [
    { id: "-1001", title: "Katta guruh", username: "katta_guruh", type: "guruh", members: 50000 },
    { id: "-1002", title: "Kanal", username: "kanal_x", type: "kanal", members: 10 },
    { id: CLOSED, title: "Yopiq", username: null, type: "guruh", members: 300 },
  ]);
  store.setTgDialogs("ikkinchi", [{ id: "-1001", title: "Katta guruh", username: "Katta_Guruh", type: "guruh", members: 50000 }]);
  store.setShareSettings({ enabled: true, delaySec: 180, gapSec: 20, defaultGapMin: 15, accounts: ["begona"] });
  assert.deepEqual(store.shareSettings().accounts, [], "akkauntlar faqat setShareAccount bilan");
  assert.deepEqual(store.shareGroups(A).map((g) => [g.name, g.enabled]), [["@katta_guruh", false], [CLOSED, false]], "kanal taklif qilinmaydi");
  assert.equal(store.saveShareTarget(A, "noto'g'ri nom"), null);
  store.saveShareTarget(A, "@katta_guruh", { enabled: true });
  store.saveShareTarget(A, CLOSED, { enabled: true, gapMin: 1 });
  store.saveShareTarget("ikkinchi", "@Katta_Guruh", { enabled: true });
  // 1-bosqich o'chiq: akkauntdan foydalanilmayapti — hech narsa navbatga tushmaydi va tekshirilmaydi
  assert.equal(store.enqueueShare(1, "Toshkent → Samarqand · 5 t"), 0);
  assert.equal(store.shareTargetToScan(A), null);
  store.setShareAccount(A, true);
  store.setShareAccount("ikkinchi", true);
  assert.ok(["@katta_guruh", CLOSED].includes(store.shareTargetToScan(A)), "yoqilgan akkauntning guruhlari tekshiriladi");
  store.saveShareScan(A, "@katta_guruh", { title: "Katta guruh", slowSec: 1800, canSend: true });
  store.saveShareScan(A, CLOSED, { canSend: true });

  const post1 = store.addDirectPost({ chatId: 5, text: "Toshkent → Samarqand · 5 t · +998900000001", loads: [{ fromCity: "Toshkent", toCity: "Samarqand", phones: ["+998900000001"] }] });
  assert.equal(store.shareHistory().length, 2, "bir guruh ikki akkauntda yoqilgan — baribir bir marta");
  assert.equal(store.nextShare(A), null, "3 daqiqa o'tmagan");
  now += 181_000;
  assert.equal(store.nextShare("ikkinchi"), null, "guruh birinchi akkauntga tushgan");
  const first = store.nextShare(A);
  assert.match(first.text, /^Toshkent → Samarqand\n5 t\n\+998900000001\n\n✅ Yuk Ekspert orqali berildi/);
  store.finishShare(first.id, { ok: true, messageId: 10 });
  assert.equal(store.nextShare(A), null, "ikki yuborish orasi 20 s");
  now += 21_000;
  const second = store.nextShare(A);
  assert.notEqual(second.target, first.target);
  store.finishShare(second.id, { ok: true, messageId: 11 });

  // Yana ikki e'lon: sekin rejimli guruh (30 daqiqa) tashlab ketiladi, 1 daqiqalik guruh — eng yangisini oladi
  store.addDirectPost({ chatId: 5, text: "Andijon → Toshkent · 3 t", loads: [{ fromCity: "Andijon", toCity: "Toshkent", phones: ["+998900000001"] }] });
  now += 30_000;
  const post3 = store.addDirectPost({ chatId: 5, text: "Buxoro → Navoiy · 8 t", loads: [{ fromCity: "Buxoro", toCity: "Navoiy", phones: ["+998900000001"] }] });
  now += 181_000;
  const third = store.nextShare(A);
  assert.deepEqual([third.target, third.postId], [CLOSED, post3.id], "oralig'i o'tgan guruhga, eng yangi e'lon");
  // Telegram «kuting» dedi — guruh kutadi, xabar navbatda qoladi
  store.finishShare(third.id, { retryAfterSec: 300, error: "sekin rejim" });
  now += 21_000;
  assert.equal(store.nextShare(A), null);
  now += 300_000;
  const again = store.nextShare(A);
  assert.equal(again.id, third.id);
  // Guruhga yozish taqiqlandi — guruh «yoza olmaydi», navbatdagilari bekor
  store.finishShare(again.id, { forbid: true, error: "CHAT_WRITE_FORBIDDEN" });
  const closed = store.shareGroups(A).find((g) => g.name === CLOSED);
  assert.equal(closed.canSend, false);
  assert.equal(closed.queued, 0);
  // 2-bosqich: guruh o'chirildi — navbatdagisi bekor; akkaunt o'chirildi — undan yuborilmaydi
  store.addDirectPost({ chatId: 5, text: "Nukus → Urganch · 2 t", loads: [{ fromCity: "Nukus", toCity: "Urganch", phones: ["+998900000001"] }] });
  store.saveShareTarget(A, "@katta_guruh", { enabled: false });
  assert.equal(store.shareGroups(A).find((g) => g.name === "@katta_guruh").queued, 0);
  store.setShareAccount(A, false);
  now += 3_600_000;
  assert.equal(store.nextShare(A), null);
  assert.ok(store.ownSenderIds().has("777"));
  assert.ok(post1.id < post3.id);
  store.close();
});

test("tarqatish: har guruhga bir marta; guruhimiz havolasi; kunlik chegara; to'xtatish — navbatdagisi bekor, yozilgani o'chirishga", async () => {
  const { shareText } = await import("../src/shares.js");
  assert.equal(shareText("A → B · 5 t", { footer: true, bot: "bot_x", group: "@bizning_guruh" }), "A → B\n5 t\n\n✅ Yuk Ekspert orqali berildi — @bot_x\n👥 Guruhimiz — @bizning_guruh");
  assert.equal(shareText("A → B", { footer: false, group: "@bizning_guruh" }), "A → B\n\n👥 Guruhimiz — @bizning_guruh");
  let now = 1_800_000_000_000;
  const store = openStore({ file: ":memory:", now: () => now });
  const A = "tarqatuvchi";
  store.saveTgAccount(A, { userId: "777", status: "ok" });
  store.setTgDialogs(A, [
    { id: "-1001", title: "G1", username: "guruh_bir", type: "guruh", members: 100 },
    { id: "-1002", title: "G2", username: "guruh_ikki", type: "guruh", members: 50 },
  ]);
  const saved = store.setShareSettings({ enabled: true, delaySec: 60, gapSec: 5, perDay: 3, defaultGapMin: 10 });
  assert.equal(saved.groupLink, true, "guruh havolasi — belgi, standart yoqiq");
  assert.equal(store.shareOurGroup(), "@Yuk_Ekspert_chat");
  store.setShareAccount(A, true);
  for (const name of ["@guruh_bir", "@guruh_ikki"]) {
    store.saveShareTarget(A, name, { enabled: true });
    store.saveShareScan(A, name, { canSend: true });
  }
  assert.equal(store.shareActive(), true);
  const first = store.addDirectPost({ chatId: 5, text: "Toshkent → Samarqand · 5 t", loads: [{ fromCity: "Toshkent", toCity: "Samarqand", phones: ["+998900000001"] }] });
  now += 61_000;
  const a = store.nextShare(A);
  assert.doesNotMatch(a.text, /@/, "guruhga @ yoki havola ketmaydi (2026-12-24)");
  store.finishShare(a.id, { ok: true, messageId: 1 });
  now += 6_000;
  const b = store.nextShare(A);
  store.finishShare(b.id, { ok: true, messageId: 2 });
  assert.notEqual(a.target, b.target);
  // har guruhga BIR marta: oraliq o'tsa ham qayta yozilmaydi
  now += 30 * 60_000;
  assert.equal(store.nextShare(A), null);
  assert.deepEqual(store.shareHistory().map((h) => [h.state, h.sentCount, h.times]), [["sent", 1, 1], ["sent", 1, 1]]);
  // kunlik chegara (3 ta yuborish): ikkinchi e'londan faqat bittasi ketadi
  const second = store.addDirectPost({ chatId: 5, text: "Buxoro → Navoiy · 8 t", loads: [{ fromCity: "Buxoro", toCity: "Navoiy", phones: ["+998900000001"] }] });
  now += 61_000;
  const c = store.nextShare(A);
  store.finishShare(c.id, { ok: true, messageId: 3 });
  now += 6_000;
  assert.equal(store.nextShare(A), null, "kunlik chegara to'ldi");
  // To'xtatish (takror yoki yuborilmagan yuk — bot directDone; faqat egasi): navbatdagisi bekor, yozilgani o'chirishga
  assert.equal(store.stopShare(second.id, 999), null, "begona to'xtata olmaydi");
  assert.deepEqual(store.stopShare(second.id, null, { remove: true }), { cancelled: 1, toRemove: 1 });
  assert.equal(store.shareStatus(second.id).stopped, true);
  const removal = store.nextShareRemoval(A);
  assert.equal(removal.messageId, 3);
  store.finishShareRemoval(removal.id, true);
  assert.equal(store.nextShareRemoval(A), null);
  assert.equal(store.shareStatus(first.id).stopped, false);
  store.close();
});

test("tarqatish: guruh cheklovi (sekin rejim) — 10 daqiqagacha kutadi, uzunroq bo'lsa shu safar tashlab ketadi; umumiy oraliq hamma guruhga qo'llanadi", () => {
  let now = 1_800_000_000_000;
  const store = openStore({ file: ":memory:", now: () => now });
  const A = "tarqatuvchi";
  store.saveTgAccount(A, { userId: "777", status: "ok" });
  store.setTgDialogs(A, [
    { id: "-1001", title: "Sekin", username: "sekin_guruh", type: "guruh", members: 100 },
    { id: "-1002", title: "Tez", username: "tez_guruh", type: "guruh", members: 50 },
  ]);
  store.setShareSettings({ enabled: true, delaySec: 60, gapSec: 5, times: 1, defaultGapMin: 15 });
  store.setShareAccount(A, true);
  store.saveShareTarget(A, "@sekin_guruh", { enabled: true });
  store.saveShareTarget(A, "@tez_guruh", { enabled: true });
  store.saveShareScan(A, "@sekin_guruh", { canSend: true, slowSec: 3600 }); // Telegram: soatiga 1 ta xabar
  store.saveShareScan(A, "@tez_guruh", { canSend: true });
  // Umumiy oraliq 3 daqiqaga tushirildi — hamma guruhga qo'llanadi (sekin rejim baribir ustun)
  store.setShareSettings({ defaultGapMin: 3 });
  assert.deepEqual(store.shareGroups(A).map((g) => [g.name, g.gapSec, g.slowSec]), [["@sekin_guruh", 180, 3600], ["@tez_guruh", 180, null]]);
  const sendAll = () => {
    const out = [];
    for (let job; (job = store.nextShare(A)); now += 6_000) {
      store.finishShare(job.id, { ok: true, messageId: out.length + 1 });
      out.push(`${job.postId}→${job.target}`);
    }
    return out;
  };
  const p1 = store.addDirectPost({ chatId: 5, text: "Toshkent → Samarqand · 5 t", loads: [{ fromCity: "Toshkent", toCity: "Samarqand", phones: ["+998900000001"] }] }).id;
  now += 61_000;
  assert.deepEqual(sendAll().sort(), [`${p1}→@sekin_guruh`, `${p1}→@tez_guruh`]);
  // 10 daqiqadan keyin yangi e'lon: tez guruhga darhol, sekin guruh esa hali cheklovda
  now += 10 * 60_000;
  const p2 = store.addDirectPost({ chatId: 5, text: "Andijon → Toshkent · 3 t", loads: [{ fromCity: "Andijon", toCity: "Toshkent", phones: ["+998900000001"] }] }).id;
  now += 61_000;
  assert.deepEqual(sendAll(), [`${p2}→@tez_guruh`]);
  // Cheklov yana 45 daqiqadan keyin tugaydi — e'lon u paytga eskiradi: kutilmaydi
  const slow = store.shareHistory().find((h) => h.postId === p2 && h.target === "@sekin_guruh");
  assert.deepEqual([slow.state, slow.error], ["skipped", "sekin rejim — bu safar tashlab ketildi"]);
  // Cheklov tugashiga 5 daqiqa qolganda berilgan e'lon — kutadi va chiqadi
  now += 43 * 60_000;
  const p4 = store.addDirectPost({ chatId: 5, text: "Navoiy → Buxoro · 3 t", loads: [{ fromCity: "Navoiy", toCity: "Buxoro", phones: ["+998900000001"] }] }).id;
  now += 61_000;
  assert.deepEqual(sendAll(), [`${p4}→@tez_guruh`]);
  now += 6 * 60_000;
  assert.deepEqual(sendAll(), [`${p4}→@sekin_guruh`]);
  // Telegram baribir «yana 30 s kuting» desa — navbatda qoladi va keyin ketadi
  const p3 = store.addDirectPost({ chatId: 5, text: "Buxoro → Navoiy · 8 t", loads: [{ fromCity: "Buxoro", toCity: "Navoiy", phones: ["+998900000001"] }] }).id;
  now += 61_000;
  const tez = store.nextShare(A);
  store.finishShare(tez.id, { retryAfterSec: 30, error: "sekin rejim: 30 s kutish" });
  now += 10_000;
  assert.equal(store.nextShare(A), null);
  now += 25_000;
  assert.equal(store.nextShare(A).id, tez.id, "kutish tugadi — o'sha e'lon");
  assert.ok(p3 > p2);
  store.close();
});

test("obuna ta'siri tarqatishga: Free 2 daq va faqat free guruh, Pro 30 s va pro+free, Max darhol + tanlash + navbat ustuvorligi", () => {
  let now = 1_800_000_000_000;
  const store = openStore({ file: ":memory:", now: () => now });
  const A = "tarqatuvchi";
  store.saveTgAccount(A, { userId: "777", status: "ok" });
  store.saveDriver(10, { name: "Free", role: "yuk_beruvchi", plan: "free", active: true });
  store.saveDriver(20, { name: "Pro", role: "yuk_beruvchi", plan: "pro", active: true });
  store.saveDriver(30, { name: "Max", role: "yuk_beruvchi", plan: "max", active: true });
  assert.deepEqual([store.shipperDailyLimitFor(10), store.shipperDailyLimitFor(20), store.shipperDailyLimitFor(30)], [10, 30, 100]);

  store.setShareSettings({ enabled: true, delaySec: 120, proDelaySec: 30, maxDelaySec: 0, freeMaxTargets: 1, proMaxTargets: 2, gapSec: 5, defaultGapMin: 1 });
  store.setShareAccount(A, true);
  store.saveShareTarget(A, "@pub_bir", { enabled: true, minPlan: "free", gapMin: 1 });
  store.saveShareTarget(A, "@pub_ikki", { enabled: true, minPlan: "free", gapMin: 1 });
  store.saveShareTarget(A, "-100111", { enabled: true, minPlan: "pro", gapMin: 1 });
  store.saveShareTarget(A, "-100222", { enabled: true, minPlan: "max", gapMin: 1 });
  for (const name of ["@pub_bir", "@pub_ikki", "-100111", "-100222"]) store.saveShareScan(A, name, { canSend: true, members: 100 });

  // Preview har xil obuna uchun
  assert.equal(store.sharePlanOptions("free").eligibleCount, 1);
  assert.equal(store.sharePlanOptions("pro").eligibleCount, 2);
  assert.equal(store.sharePlanOptions("max").eligibleCount, 4);
  assert.equal(store.sharePlanOptions("max").canSelect, true);

  // 1. Free: faqat 1 ta guruh (freeMaxTargets=1) va 120 s kechikish
  const freePost = store.addDirectPost({ chatId: 10, text: "A → B · free", loads: [{ fromCity: "A", toCity: "B", phones: ["+998900000001"] }] });
  assert.equal(freePost.shareQueued, 1);
  assert.equal(store.nextShare(A), null, "Free uchun 120 s kutiladi");

  // 2. Max darhol (0 s) va faqat tanlangan guruhga (-100222)
  const maxPost = store.addDirectPost({ chatId: 30, text: "A → B · max", loads: [{ fromCity: "A", toCity: "B", phones: ["+998900000001"] }], targets: ["-100222"] });
  assert.equal(maxPost.shareQueued, 1);
  const immediate = store.nextShare(A);
  assert.deepEqual([immediate.postId, immediate.target], [maxPost.id, "-100222"]);
  store.finishShare(immediate.id, { ok: true, messageId: 1 });

  // 3. Bir vaqtda Pro va Free tayyor bo'lsa — Pro birinchi ketadi (ustuvorlik)
  now += 150_000;
  const freeEarly = store.addDirectPost({ chatId: 10, text: "A → B · free2", loads: [{ fromCity: "A", toCity: "B", phones: ["+998900000001"] }] });
  const proPost = store.addDirectPost({ chatId: 20, text: "A → B · pro", loads: [{ fromCity: "A", toCity: "B", phones: ["+998900000001"] }] });
  assert.equal(proPost.shareQueued, 2);
  now += 125_000;
  const first = store.nextShare(A);
  assert.equal(first.postId, proPost.id, "Pro Free'dan oldin navbatdan chiqadi");
  assert.ok(freeEarly.id > 0);
  store.close();
});

test("yuk beruvchi tanlovi: saqlangan guruhlar bo'yicha ketadi; o'z akkauntidan — faqat rozilik bilan, havolasiz, alohida chegara", () => {
  let now = 1_800_000_000_000;
  const store = openStore({ file: ":memory:", now: () => now });
  const A = "tarqatuvchi";
  const U = "uabc-1"; // foydalanuvchining o'z akkaunti
  store.saveTgAccount(A, { userId: "777", status: "ok" });
  store.saveTgAccount(U, { userId: "888", status: "ok" });
  store.setTgAccountOwner(U, 10);
  store.setTgDialogs(U, [
    { id: "-1005550001", title: "O'z guruhim", type: "guruh", members: 900 },
    { id: "-1005550002", title: "Yana guruh", username: "ozguruh_ikki", type: "guruh", members: 500 },
    { id: "-1005550003", title: "Kanal", type: "kanal", members: 9000 },
    { id: "-1005550004", title: "Umumiy", username: "pub_bir", type: "guruh", members: 100 }, // bizning akkaunt ham yozadi
    { id: "-1005550005", title: "To'rtinchi", type: "guruh", members: 50 },
    { id: "-1005550006", title: "Beshinchi", type: "guruh", members: 40 },
  ]);
  store.saveDriver(10, { name: "Free", role: "yuk_beruvchi", plan: "free", active: true });
  store.saveDriver(11, { name: "Begona", role: "yuk_beruvchi", plan: "free", active: true });
  store.setShareSettings({ enabled: true, delaySec: 0, freeMaxTargets: 2, gapSec: 5, defaultGapMin: 1 });
  store.setShareAccount(A, true);
  for (const name of ["@pub_bir", "@pub_ikki", "@pub_uch"]) {
    store.saveShareTarget(A, name, { enabled: true, gapMin: 1 });
    store.saveShareScan(A, name, { canSend: true, members: 100 });
  }

  // Boshlang'ich holat: hamma obunada tanlash bor, ro'yxat to'liq, tanlov — «hammasi» (chegara 2)
  let view = store.sharePlanOptions("free", 10);
  assert.equal(view.canSelect, true);
  assert.equal(view.targets.length, 3);
  assert.equal(view.selected, null);
  assert.equal(view.eligibleCount, 2);
  assert.equal(view.own.linked, true);
  assert.equal(view.own.consent, false);
  assert.deepEqual(view.own.targets.map((t) => t.name), ["-1005550001", "@ozguruh_ikki", "-1005550005", "-1005550006"], "kanal va bizning guruh kirmaydi");
  assert.equal(view.targets[0].account, undefined, "akkaunt nomi tashqariga chiqmaydi");
  assert.equal(store.sharePlanOptions("free", 11).own.linked, false);

  // Rozilik bermasdan o'z guruhini tanlab bo'lmaydi
  view = store.setSharePrefs(10, { ownTargets: ["-1005550001"] }, "free");
  assert.deepEqual(view.own.selected, []);
  // Begona guruh, begona odamning guruhi — saqlanmaydi; Free chegarasi 3 ta
  view = store.setSharePrefs(10, { targets: ["@pub_uch", "@yoq_guruh"], own: true, ownTargets: ["-1005550001", "@ozguruh_ikki", "-1005550005", "-1005550006", "@pub_bir"] }, "free");
  assert.deepEqual(view.selected, ["@pub_uch"]);
  assert.deepEqual(view.own.selected, ["-1005550001", "@ozguruh_ikki", "-1005550005"]);
  assert.equal(view.eligibleCount, 4);
  assert.deepEqual(store.setSharePrefs(11, { own: true, ownTargets: ["-1005550001"] }, "free").own.selected, [], "begona akkaunt guruhi");

  const { id, shareQueued } = store.addDirectPost({ chatId: 10, text: "Toshkent → Samarqand · 5 t · +998901112233", loads: [{ fromCity: "Toshkent", toCity: "Samarqand", phones: ["+998900000001"] }] });
  assert.equal(shareQueued, 4);
  const ours = store.nextShare(A);
  assert.equal(ours.target, "@pub_uch");
  assert.match(ours.text, /Yuk Ekspert/);
  store.finishShare(ours.id, { ok: true, messageId: 1 });
  assert.equal(store.nextShare(A), null, "bizning akkaunt o'z guruhlariga tegmaydi");

  const first = store.nextShare(U);
  assert.equal(first.target, "-1005550001", "eng katta guruhdan boshlab");
  assert.doesNotMatch(first.text, /Yuk Ekspert|@/, "o'z nomidan — havolasiz oddiy matn");
  store.finishShare(first.id, { ok: true, messageId: 2 });
  now += 20_000;
  assert.equal(store.nextShare(U), null, "ikki guruh orasida 45 s");
  now += 30_000;
  const second = store.nextShare(U);
  assert.equal(second.target, "@ozguruh_ikki");
  // Guruh yozishga ruxsat bermadi — keyin ro'yxatda ko'rinmaydi
  store.finishShare(second.id, { forbid: true, error: "CHAT_WRITE_FORBIDDEN" });
  assert.ok(!store.sharePlanOptions("free", 10).own.targets.some((t) => t.name === "@ozguruh_ikki"));
  assert.equal(store.shareStatus(id).groups, 2);

  // Tarqatuvchi akkauntning egasi ham uni o'z nomidan ishlata oladi: yoqilmagan guruhlari «o'z guruhlari» bo'lib chiqadi
  store.saveDriver(777, { name: "Ega", role: "yuk_beruvchi", plan: "free", active: true });
  store.setTgDialogs(A, [{ id: "-1007770001", title: "Egasining guruhi", type: "guruh", members: 10 }, { id: "-1007770002", title: "Bizniki", username: "pub_bir", type: "guruh", members: 100 }]);
  const owner = store.setSharePrefs(777, { targets: [], own: true, ownTargets: ["-1007770001", "@pub_bir"] }, "free");
  assert.deepEqual([owner.own.linked, owner.own.selected], [true, ["-1007770001"]]);
  now += 10 * 60_000;
  assert.equal(store.addDirectPost({ chatId: 777, text: "Termiz → Denov · 1 t · +998901112233", loads: [{ fromCity: "Termiz", toCity: "Denov", phones: ["+998900000001"] }] }).shareQueued, 1);
  assert.equal(store.nextShare(A).target, "-1007770001");
  store.finishShare(store.nextShare(A).id, { ok: true, messageId: 9 });

  // Rozilik olib tashlansa — keyingi e'lon faqat bizning akkauntdan
  store.setSharePrefs(10, { own: false }, "free");
  now += 10 * 60_000;
  assert.equal(store.addDirectPost({ chatId: 10, text: "Buxoro → Navoiy · 3 t · +998901112233", loads: [{ fromCity: "Buxoro", toCity: "Navoiy", phones: ["+998900000001"] }] }).shareQueued, 1);
  // «Hammasi»ga qaytarish
  assert.equal(store.setSharePrefs(10, { targets: null }, "free").selected, null);
  // Bosh sozlamada o'chirilsa — o'z akkauntidan yuborilmaydi
  store.setSharePrefs(10, { own: true, ownTargets: ["-1005550005"] }, "free");
  store.setShareSettings({ own: false });
  assert.equal(store.sharePlanOptions("free", 10).own.enabled, false);
  assert.equal(store.addDirectPost({ chatId: 10, text: "Jizzax → Guliston · 2 t · +998901112233", loads: [{ fromCity: "Jizzax", toCity: "Guliston", phones: ["+998900000001"] }] }).shareQueued, 2);
  store.close();
});

test("tarqatish: raqam alohida berilgan bo'lsa ham guruhga chiqadi; raqamsiz e'lon hech qachon yozilmaydi (2026-12-23)", async () => {
  const { shareHasPhone, shareText } = await import("../src/shares.js");
  const phones = ["+998901234567"];
  assert.equal(shareText("Yuk bor bagdoddan samarqandga", { footer: false, phones }), "Yuk bor bagdoddan samarqandga\n📞 +998 90 123 45 67");
  assert.equal(shareText("A → B · 90 123 45 67", { footer: false, phones }), "A → B\n90 123 45 67", "matnda bor — takrorlanmaydi");
  assert.ok(shareHasPhone(shareText("x".repeat(5000), { phones })), "uzun matnda ham raqam kesilmaydi");
  assert.ok(shareHasPhone(shareText("A → B", { phones: ["+905321234567"] })), "chet el raqami");
  assert.equal(shareHasPhone("📦 Toshkent → Samarqand\n20 tonna, 3 000 000 so'm"), false, "narx va vazn — raqam emas");
  let now = 1_800_000_000_000;
  const store = openStore({ file: ":memory:", now: () => now });
  store.saveTgAccount("t", { userId: "777", status: "ok" });
  store.setTgDialogs("t", [{ id: "-1001", title: "G", username: "guruh_a", type: "guruh", members: 5 }]);
  store.setShareSettings({ enabled: true, delaySec: 0, gapSec: 5, defaultGapMin: 1 });
  store.saveShareTarget("t", "@guruh_a", { enabled: true });
  store.setShareAccount("t", true);
  assert.equal(store.addDirectPost({ chatId: 5, text: "Yuk bor", loads: [{}] }).shareQueued, 0, "raqam yo'q — navbatga tushmaydi");
  assert.equal(store.addDirectPost({ chatId: 5, text: "Yuk bor", loads: [{ phones }] }).shareQueued, 1);
  now += 1000;
  assert.match(store.nextShare("t").text, /📞 \+998 90 123 45 67/);
  store.db.exec("UPDATE share_queue SET text = '📦 Yuk bor'"); // boshqa yo'l bilan raqamsiz tushib qolgan
  assert.equal(store.nextShare("t"), null);
  assert.deepEqual({ ...store.db.prepare("SELECT state, error FROM share_queue").get() }, { state: "skipped", error: "telefon raqamsiz — yuborilmadi" });
  store.close();
});

test("tarqatuvchi akkaunt a'zo bo'lmagan guruhlarga sekin qo'shiladi: 2 soatda bitta, kuniga 5 ta, har guruhga bir marta", () => {
  let now = 1_800_000_000_000;
  const HOUR = 3_600_000;
  const store = openStore({ file: ":memory:", now: () => now });
  store.saveTgAccount("s", { userId: "9", status: "ok" });
  store.setTgDialogs("s", [{ id: "-1001", title: "A", username: "guruh_azo", type: "guruh", members: 9 }]);
  const add = (name) => {
    store.saveShareTarget("s", name, { enabled: true });
    store.saveShareScan("s", name, { canSend: false, note: "a'zo emas" });
  };
  ["@guruh_azo", "-1001234567", ...Array.from({ length: 7 }, (_, i) => `@guruh_${i}`)].forEach(add);
  assert.equal(store.claimShareJoin("s"), null, "tarqatuvchi emas");
  store.setShareAccount("s", true);
  const joined = [];
  for (let h = 0; h < 24; h++) {
    const job = store.claimShareJoin("s");
    if (job?.name) {
      joined.push(job.name);
      store.finishReaderJoin(job.name, "s", { state: "joined" });
      assert.deepEqual(store.claimShareJoin("s"), { wait: true }, "darhol keyingisi yo'q");
    }
    now += HOUR;
  }
  assert.equal(joined.length, 5);
  for (let h = 0; h < 48; h++, now += HOUR) {
    const job = store.claimShareJoin("s");
    if (job?.name) joined.push(job.name), store.finishReaderJoin(job.name, "s", { state: "joined" });
  }
  assert.deepEqual([...joined].sort(), Array.from({ length: 7 }, (_, i) => `@guruh_${i}`), "a'zo bo'lgani va yopig'i yo'q, takror yo'q");
  assert.equal(store.claimShareJoin("s"), null);
  store.close();
});

// 20 ta guruhli tarqatuvchi: g0 — eng kattasi
// Filtrdan o'tgan yuk guruhlari (sources) — soatlik e'lon faqat shularga ketadi
const passSources = (store, names, state = "ok") => {
  for (const n of names) store.db.prepare("INSERT INTO sources (name, enabled, created_at, check_state) VALUES (?, 1, 0, ?) ON CONFLICT (name) DO UPDATE SET check_state = excluded.check_state").run(n, state);
};
function shareSetup(count = 4, settings = {}) {
  const clock = { t: 1_800_000_000_000 };
  const store = openStore({ file: ":memory:", now: () => clock.t });
  store.saveTgAccount("s", { userId: "9", status: "ok" });
  store.saveDriver(5, { name: "Yuk beruvchi", role: "yuk_beruvchi", plan: "max", active: true });
  store.setShareSettings({ enabled: true, gapSec: 5, defaultGapMin: 1, ...settings });
  store.setShareAccount("s", true);
  for (let i = 0; i < count; i++) {
    store.saveShareTarget("s", `@guruh_${i}`, { enabled: true });
    store.saveShareScan("s", `@guruh_${i}`, { canSend: true, members: 1000 - i });
  }
  let trip = 0; // har e'lon — boshqa yuk (bir xillarining o'z testi bor)
  const post = () => store.addDirectPost({ chatId: 5, text: "A → B · 5 t", loads: [{ fromCity: "A", toCity: `B${++trip}`, phones: ["+998901234567"] }] }).id;
  let messageId = 0;
  const send = (max = Infinity) => {
    const out = [];
    for (let job; out.length < max && (job = store.nextShare("s")); clock.t += 5_000) {
      store.finishShare(job.id, { ok: true, messageId: ++messageId });
      out.push(`${job.postId}:${job.target}`);
    }
    return out;
  };
  return { clock, store, post, send };
}

test("tarqatish 2026-12-24: 20 guruh 5 s oraliqda, kattasidan boshlab; to'xtatilsa yozilgani qoladi; qayta tarqatish 15 daqiqada bir", () => {
  const { clock, store, post, send } = shareSetup(20);
  store.setSetting("group_topics", JSON.stringify({ chat: "@Yuk_Ekspert_chat", topics: {} }));
  store.saveShareTarget("s", "@Yuk_Ekspert_chat", { enabled: true });
  const start = clock.t;
  const id = post();
  assert.deepEqual(send(), Array.from({ length: 20 }, (_, i) => `${id}:@guruh_${i}`), "o'z guruhimizga bot yozadi — bu ro'yxatda yo'q");
  assert.ok(clock.t - start <= 100_000);
  assert.deepEqual(store.repeatShare(id, 5), { ok: false, reason: "early", waitMs: 15 * 60_000 - 100_000 });
  assert.equal(store.repeatShare(id, 6).reason, "missing", "begona");

  clock.t += 5 * 60_000;
  const second = post();
  send(12);
  assert.equal(store.stopShare(second, 6), null, "begona to'xtata olmaydi");
  assert.deepEqual(store.stopShare(second, 5), { cancelled: 8, toRemove: 0 });
  assert.equal(store.nextShareRemoval("s"), null, "guruhdagi xabarga tegilmaydi");
  assert.deepEqual(send(), []);
  let card = store.shareCards(second)[0];
  assert.deepEqual([card.no, card.groups, card.total, card.stopped], [2, 12, 20, true]);
  // To'xtatilgan e'lon boshqasiga xalaqit bermaydi
  const third = post();
  clock.t += 61_000;
  assert.equal(send().length, 20);

  clock.t += 15 * 60_000;
  store.saveShareTarget("s", "@guruh_3", { enabled: false });
  assert.deepEqual(store.repeatShare(second, 5), { ok: true, queued: 19 });
  assert.equal(store.repeatShare(second, 5).reason, "running");
  card = store.shareCards(second)[0];
  assert.deepEqual([card.groups, card.queued, card.stopped, card.gone], [0, 19, false, 0], "sanoq boshidan");
  assert.equal(send().length, 19);
  assert.deepEqual(store.sharedLoads(third).loads, [{ fromCity: "A", toCity: "B3", phones: ["+998901234567"] }]);
  clock.t += 25 * 3_600_000;
  assert.equal(store.repeatShare(second, 5).reason, "old");
  // Takror yuk (bot directDone): qayta tarqatib bo'lmaydi
  const dup = post();
  send(1);
  assert.equal(store.stopShare(dup, null, { remove: true }).toRemove, 1);
  clock.t += 16 * 60_000;
  assert.equal(store.repeatShare(dup, 5).reason, "missing");
  store.close();
});

test("tarqatish: yozilgan xabar tekshiriladi — sababi aniq o'chirish guruhni darhol, sababsizi ikkinchisida ro'yxatdan chiqaradi", () => {
  const { clock, store, post, send } = shareSetup(3);
  const id = post();
  send();
  assert.equal(store.nextShareCheck("s"), null, "20 soniya o'tmagan");
  clock.t += 20_000;
  const checks = (verdict) => {
    const out = [];
    for (let job; (job = store.nextShareCheck("s")); ) out.push([job.target, store.finishShareCheck(job.id, verdict[job.target] ?? { alive: true }).disabled]);
    return out;
  };
  assert.deepEqual(checks({ "@guruh_1": { alive: false, reason: "yozish pullik" }, "@guruh_2": { alive: false } }), [["@guruh_0", false], ["@guruh_1", true], ["@guruh_2", false]]);
  clock.t += 60_000;
  assert.deepEqual(checks({}), [["@guruh_0", false]]);
  clock.t += 10 * 60_000;
  checks({});
  assert.equal(store.nextShareCheck("s"), null);
  const card = store.shareCards(id)[0];
  assert.deepEqual([card.alive, card.gone, card.checking], [1, 2, 0]);
  assert.deepEqual(card.issues, [{ target: "@guruh_1", note: "o'chirildi: yozish pullik" }, { target: "@guruh_2", note: "o'chirildi: sababi noma'lum" }]);
  post();
  assert.deepEqual(send().map((x) => x.split(":")[1]), ["@guruh_0", "@guruh_2"], "pullik guruhga yozilmaydi");
  clock.t += 30_000;
  assert.deepEqual(checks({ "@guruh_2": { alive: false } }), [["@guruh_0", false], ["@guruh_2", true]]);
  // Admin qaytadan yoqsa — sanoq boshidan
  store.saveShareTarget("s", "@guruh_2", { enabled: true });
  assert.equal(store.db.prepare("SELECT gone_count FROM share_targets WHERE name = '@guruh_2'").get().gone_count, 0);
  store.close();
});

test("tarqatish: Telegram spam cheklovi bazada saqlanadi — muddati tugaguncha yozilmaydi", () => {
  const { clock, store, post, send } = shareSetup(2);
  const id = post();
  send(1);
  store.pauseShares("s", clock.t + 3_600_000);
  assert.equal(store.shareStatus(id).queued, 0);
  post();
  assert.deepEqual(send(), []);
  clock.t += 3_600_001;
  post();
  assert.equal(send().length, 2);
  store.close();
});

test("bir xil e'lon (2026-12-24): 1 daqiqada 2 tagacha; guruhlarga 5 daqiqa oraliq bilan, 10 daqiqadan uzog'i chiqmaydi", () => {
  const { clock, store, send } = shareSetup(2);
  const LOAD = { fromCity: "Andijon", toCity: "Toshkent", weightT: 20, truckClass: "fura", phones: ["+998901234567"] };
  const post = (load = LOAD) => store.addDirectPost({ chatId: 5, text: "A → B", loads: [load] }).id;
  const a = post();
  clock.t += 20_000;
  assert.equal(store.sameAdWait(5, [LOAD]), 0);
  const b = post();
  assert.equal(store.sameAdWait(5, [LOAD]), 40_000, "3-si — birinchisidan 60 s o'tgach");
  assert.equal(store.sameAdWait(5, [{ ...LOAD, truckClass: "isuzu" }]), 0, "boshqa mashina — boshqa yuk");
  assert.equal(store.sameAdWait(6, [LOAD]), 0, "boshqa odam");
  clock.t += 40_001;
  assert.equal(store.sameAdWait(5, [LOAD]), 0);
  const c = post();
  const d = post();
  const other = post({ ...LOAD, toCity: "Buxoro" });
  assert.deepEqual([a, b, c, d, other].map((id) => store.shareStatus(id).queued), [2, 2, 2, 0, 2], "4-si 14 daqiqa kutardi — guruhga chiqmaydi");
  assert.equal(store.shareCards(d)[0].issues.length, 2);
  // Boshqa yuk kutmaydi; bir xillari 5 daqiqadan keyin
  assert.deepEqual([...new Set(send().map((x) => Number(x.split(":")[0])))], [other], "eng yangisi birinchi");
  clock.t += 61_000; // guruhning o'z oralig'i
  assert.deepEqual([...new Set(send().map((x) => Number(x.split(":")[0])))], [a]);
  clock.t += 5 * 60_000;
  assert.deepEqual([...new Set(send().map((x) => Number(x.split(":")[0])))], [b]);
  clock.t += 5 * 60_000;
  assert.deepEqual([...new Set(send().map((x) => Number(x.split(":")[0])))], [c]);
  store.close();
});

test("Sarvarga yozganlar: begona keyin botga kirsa — sanaladi", () => {
  const clock = { t: 1_800_000_000_000 };
  const store = openStore({ file: ":memory:", now: () => clock.t });
  store.saveDriver(1, { role: "haydovchi" });
  assert.deepEqual(store.touchAgentContact(1, { user: true }), { first: true });
  assert.deepEqual([store.touchAgentContact("2"), store.touchAgentContact("2"), store.touchAgentContact(3)].map((x) => x.first), [true, false, true]);
  clock.t += 1000;
  store.saveDriver(2, { name: "Yangi" });
  assert.equal(store.agentPitchDue(2), true);
  store.markAgentPitched(2);
  assert.deepEqual([store.agentPitchDue(2), store.agentPitchDue(3)], [false, true]);
  assert.deepEqual({ ...store.agentContactStats() }, { people: 3, guests: 2, pitched: 1, joined: 1 });
  store.close();
});

test("soatlik e'lon (2026-12-24): egasi o'zi tarqatayotgan yangi e'lon, o'z matnida, turmagan guruhlarga; soatiga bitta; yuk beruvchiniki oldin; pauzada va o'chiqda — jim", () => {
  const { clock, store, post, send } = shareSetup(5);
  const at = (hour) => Date.UTC(2027, 0, 20, hour - 5, 1); // Toshkent vaqti
  clock.t = at(10);
  let n = 0;
  const seen = (text, ...groups) => groups.map((g) => store.addPost({ source: g, messageId: ++n, text, postedAt: clock.t }));
  const phonesOf = (text) => /tel (\d+)/.exec(text)?.slice(1) ?? null;
  seen("yuk tel 901234501", "@guruh_0", "@x", "@y");
  assert.equal(store.planHourlyAd("s", phonesOf), null, "yoqilmagan");
  store.setHourlyAd({ enabled: true });
  assert.equal(store.planHourlyAd("s", phonesOf), null, "guruh tanlanmagan");
  store.setTgDialogs("s", [0, 1, 2, 3, 4, 5].map((i) => ({ id: `-100${i}`, title: `Yuk G${i}`, username: `guruh_${i}`, type: "guruh", members: 10 })));
  passSources(store, [0, 1, 2, 3, 4, 5].map((i) => `@guruh_${i}`));
  assert.equal(store.setHourlyGroups("s", [0, 1, 2, 3, 4].map((i) => `@guruh_${i}`)).count, 5);
  clock.t += 61_000;
  seen("yuk tel 901234501", "@guruh_0", "@x", "@y");
  assert.equal(store.planHourlyAd("boshqa", phonesOf), null, "tarqatuvchi emas");
  store.pauseShares("s", clock.t + 1);
  assert.equal(store.planHourlyAd("s", phonesOf), null, "pauza");
  store.setSetting("share_paused:s", "0");
  const plan = store.planHourlyAd("s", phonesOf);
  assert.deepEqual([plan.groups, store.planHourlyAd("s", phonesOf)], [4, null]);
  const ad = post();
  const first = send();
  clock.t += 60_000; // bitta guruhga ikki xabar orasi
  const order = [...first, ...send()].map((x) => Number(x.split(":")[0]));
  assert.deepEqual([order.slice(0, 5).every((id) => id === ad), order.slice(5)], [true, Array(4).fill(plan.postId)]);
  assert.deepEqual(store.recentShareAds().find((a) => a.found)?.text, "yuk tel 901234501");
  // Keyingi soat: o'sha raqam sutkada qaytarilmaydi, bitta guruhdagi, eskirgan va raqamsiz e'lon olinmaydi
  clock.t = at(11);
  seen("yana tel 901234501", "@a", "@b", "@c");
  seen("yakka tel 901234502", "@a");
  seen("raqamsiz", "@a", "@b", "@c");
  assert.equal(store.planHourlyAd("s", phonesOf), null);
  seen("eski tel 901234503", "@a", "@b", "@c");
  clock.t += 5 * 60_000;
  assert.equal(store.planHourlyAd("s", phonesOf), null);
  seen("yangi tel 901234504", "@a", "@b", "@c");
  clock.t += 61_000;
  assert.equal(store.planHourlyAd("s", phonesOf).groups, 5);
  store.setHourlyAd({ enabled: false });
  assert.equal(store.nextShare("s"), null, "o'chirilsa navbatdagisi ham ketmaydi");
  const { ads, sent, failed, gone } = store.hourlyAdStats();
  assert.deepEqual([ads, sent, failed, gone], [2, 4, 0, 0]);
  store.setHourlyAd({ enabled: true });
  clock.t = at(23);
  seen("kech tel 901234505", "@a", "@b", "@c");
  assert.equal(store.planHourlyAd("s", phonesOf), null, "23 dan keyin yo'q");
  store.close();
});

test("soatlik guruhlar: a'zo guruhlardan maksimumgacha; tarqatish ro'yxatiga tegmaydi; almashtirilsa — eskisiga ketmaydi", () => {
  const { clock, store, post, send } = shareSetup(2, { perDay: 100 });
  clock.t = Date.UTC(2027, 0, 20, 5, 1);
  store.setTgDialogs("s", ["guruh_0", "guruh_1", "yangi_1", "yangi_2", "Yuk_Ekspert_chat"].map((u, i) => ({ id: `-100${i}`, title: `Yuk ${u}`, username: u, type: "guruh", members: 100 - i })));
  store.setHourlyAd({ enabled: true, maxGroups: 2, minGroups: 1 });
  passSources(store, ["@guruh_0", "@guruh_1", "@yangi_1", "@yangi_2"]);
  assert.deepEqual(store.setHourlyGroups("s", []), { ok: false, max: 2 });
  assert.deepEqual(store.setHourlyGroups("s", ["@guruh_0", "@guruh_1", "@yangi_1"]), { ok: false, max: 2 });
  assert.equal(store.setHourlyGroups("s", ["@azo_emas"]).unknown, "@azo_emas");
  assert.equal(store.setHourlyGroups("s", ["@Yuk_Ekspert_chat"]).unknown, "@Yuk_Ekspert_chat");
  assert.deepEqual(store.setHourlyGroups("s", ["@yangi_1", "@YANGI_1", "@yangi_2"]), { ok: true, count: 2 });
  // Filtrdan o'tmagan guruh (nomida «yuk» bo'lsa ham): tanlab bo'lmaydi, oldin tanlanib qolgan bo'lsa ham e'lon ketmaydi (2026-12-24)
  const planned = (state, n) => {
    passSources(store, ["@yangi_2"], state);
    store.addPost({ source: "@begona_z", messageId: n, text: `sinov 9012345${n}`, postedAt: clock.t });
    const plan = store.planHourlyAd("s", () => [`9012345${n}`]);
    const to = store.db.prepare("SELECT target FROM share_queue WHERE post_id = ? ORDER BY target").all(plan.postId).map((r) => r.target);
    store.db.exec("DELETE FROM share_queue; DELETE FROM hourly_ads; DELETE FROM posts; DELETE FROM settings WHERE key = 'hourly_ad_last'");
    clock.t += 61_000;
    return to;
  };
  assert.deepEqual(planned("failed", 91), ["@yangi_1"]);
  assert.equal(store.setHourlyGroups("s", ["@yangi_2"]).foreign, "@yangi_2");
  assert.equal(store.shareGroups("s").find((g) => g.name === "@yangi_2").freight, false);
  assert.deepEqual(planned("ok", 92), ["@yangi_1", "@yangi_2"]);
  assert.equal(store.shareTargetToScan("s").startsWith("@yangi_"), true, "yangi guruh tekshiriladi");
  const flags = () => Object.fromEntries(store.shareGroups("s").map((g) => [g.name, [g.enabled, g.hourly]]));
  assert.deepEqual([flags()["@guruh_0"], flags()["@yangi_1"]], [[true, false], [false, true]]);
  // Ikki e'londan tanlangan guruhlarning ko'prog'ida yo'g'i olinadi, garchi eskiroq bo'lsa ham
  store.addPost({ source: "@z", messageId: 1, text: "keng 901234501", postedAt: clock.t - 5000 });
  store.addPost({ source: "@yangi_1", messageId: 2, text: "tor 901234502", postedAt: clock.t });
  const plan = store.planHourlyAd("s", (t) => [t.split(" ")[1]]);
  assert.deepEqual([plan.source, plan.groups], ["@z", 2]);
  assert.equal(send(1).length, 1);
  store.setHourlyGroups("s", ["@guruh_0"]);
  assert.deepEqual(send(), [], "tanlovdan olingan guruhga navbatdagisi ketmaydi");
  const ad = post();
  clock.t += 60_000;
  assert.deepEqual(send().sort(), [`${ad}:@guruh_0`, `${ad}:@guruh_1`], "yuk beruvchi e'loni — o'z ro'yxatiga");
  store.close();
});

test("soatlik e'lon tarixi: havola, turgani qayta so'raladi, guruh natijalari va cheklov tekshiruvi", () => {
  const { clock, store } = shareSetup(3, { perDay: 100 });
  clock.t = Date.UTC(2027, 0, 20, 5, 1);
  store.setTgDialogs("s", ["guruh_0", "guruh_1", "guruh_2", "yangi_1"].map((u, i) => ({ id: `-100${i}`, title: `Yuk ${u}`, username: u, type: "guruh", members: 100 - i })));
  store.setHourlyAd({ enabled: true, minGroups: 1 });
  passSources(store, ["@guruh_0", "@guruh_1", "@guruh_2"]);
  store.setHourlyGroups("s", ["@guruh_0", "@guruh_1", "@guruh_2"]);
  const link = "https://t.me/z/1";
  const { postId } = (store.addPost({ source: "@z", messageId: 1, text: "yuk 901234501", postedAt: clock.t, link }), store.planHourlyAd("s", () => ["901234501"]));
  const step = (result) => {
    clock.t += 5_000;
    const job = store.nextShare("s");
    store.finishShare(job.id, result);
    return job.target;
  };
  const sent = step({ ok: true, messageId: 77 });
  const refused = step({ error: "USER_BANNED_IN_CHANNEL", forbid: true });
  const ad = () => store.hourlyAdView("s").ads[0];
  const at = (name) => ad().groups.find((g) => g.name === name);
  assert.equal(ad().link, link);
  assert.equal(`@${ad().from.username}`, ad().source, "kimdan olingani");
  assert.deepEqual([at(sent).url, at(sent).state, at(sent).checkedAt], [`https://t.me/${sent.slice(1)}/77`, "sent", null]);
  assert.deepEqual([at(refused).url, at(refused).state], [null, "failed"]);
  // Qo'lda tekshirish: darhol, keyingi avtomatik tekshiruvlar esa o'z vaqtida qoladi
  assert.equal(store.checkHourlyAd(999), null);
  assert.equal(store.checkHourlyAd(postId), 1);
  assert.equal(at(sent).checking, true);
  store.finishShareCheck(store.nextShareCheck("s").id, { alive: true });
  assert.deepEqual([at(sent).checking, at(sent).checkedAt], [false, clock.t]);
  assert.equal(store.nextShareCheck("s"), null);
  for (const wait of [20_000, 60_000, 600_000]) {
    clock.t += wait;
    const job = store.nextShareCheck("s");
    assert.ok(job, `${wait} ms dagi tekshiruv qoldi`);
    store.finishShareCheck(job.id, { alive: true });
  }
  clock.t += 3_600_000;
  assert.equal(store.nextShareCheck("s"), null);
  assert.equal(store.checkHourlyAd(postId), 1, "keyin ham so'rasa bo'ladi");
  store.finishShareCheck(store.nextShareCheck("s").id, { alive: false, reason: "yozish pullik" });
  assert.deepEqual([at(sent).state, at(sent).note], ["gone", "yozish pullik"]);
  const { results } = store.hourlyAdView("s");
  assert.deepEqual([results[sent].sent, results[sent].gone, results[refused].failed, results[refused].last.note], [1, 1, 1, "USER_BANNED_IN_CHANNEL"]);
  // Limit, o'chirilgani va sababi guruh qayta tekshirilgandan keyin ham saqlanadi — keyingi tanlovda ko'rinadi
  store.db.prepare("UPDATE share_sends SET gone_note = 'yozish pullik' WHERE target = ? AND gone_at IS NOT NULL").run(sent);
  store.saveShareScan("s", sent, { canSend: true, slowSec: 900 });
  const again = store.hourlyAdView("s");
  assert.deepEqual([again.results[sent].goneNote, again.results[sent].last.state, again.ads[0].groups.find((x) => x.name === sent).slowSec], ["yozish pullik", "gone", 900]);
  assert.ok(again.results[sent].goneAt);
  // Cheklov tekshiruvi: hammasi navbatga; tarqatish va soatlik ro'yxat o'zgarmaydi
  const lists = () => JSON.stringify(store.shareGroups("s").filter((g) => g.enabled || g.hourly).map((g) => g.name).sort());
  const before = lists();
  assert.equal(store.scanHourlyGroups("s", { all: true }), 4);
  assert.deepEqual([store.hourlyAdView("s").scanning.length, lists()], [4, before]);
  const names = new Set();
  for (let name; (name = store.shareTargetToScan("s")); store.saveShareScan("s", name, { canSend: true })) names.add(name);
  assert.deepEqual([names.size, names.has("@yangi_1")], [4, true]);
  store.close();
});

test("soatlik e'lon tarixi: yuk beruvchining umumiy e'loni kirmaydi", () => {
  const { store, post, send } = shareSetup(2, { perDay: 100 });
  const ad = post();
  assert.equal(send().length, 2);
  store.touchAgentContact(501);
  store.touchAgentContact(501);
  const view = store.hourlyAdView("s");
  assert.deepEqual([view.ads.length, view.day.messages, view.day.groups, view.day.people], [0, 0, 0, 1]);
  assert.equal(store.removeHourlyAd(ad), null, "yuk beruvchi e'loni bu tugma bilan o'chmaydi");
  store.close();
});

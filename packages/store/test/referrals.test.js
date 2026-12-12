import assert from "node:assert/strict";
import { test } from "node:test";
import { inviteCode, inviterOf, openStore } from "../src/index.js";

const DAY = 24 * 60 * 60 * 1000;
function setup() {
  let time = 1_800_000_000_000;
  const store = openStore({ file: ":memory:", now: () => time });
  store.saveDriver(100, { name: "Taklif qiluvchi" });
  store.setInviteSettings({ mode: "days" }); // bu fayl — Pro kunlari rejimi; yulduzcha rejimi stars.test.js da
  return { store, tick: (ms) => (time += ms), now: () => time };
}
// Yangi odam havola bilan kiradi (bot avval addReferral, keyin saveDriver qiladi), so'ng a'zo bo'ladi
function join(store, id, inviter = 100) {
  const added = store.addReferral(inviter, id);
  // Raqamini ham ulashgan: taklif faqat shunday do'stni sanaydi (needPhone, 2026-12-12)
  store.saveDriver(id, { name: `U${id}`, phone: `+99890${String(id).padStart(7, "0")}` });
  return added ? store.referralJoined(id) : null;
}

test("havola kodi: chat id ↔ kod", () => {
  assert.equal(inviterOf(inviteCode(982350004)), 982350004);
  assert.equal(inviterOf("ref_!!"), null);
  assert.equal(inviterOf("ref_0"), null);
});

test("faqat yangi odam, bir marta, o'zini emas", () => {
  const { store } = setup();
  assert.equal(store.addReferral(100, 100), false); // o'zini
  assert.equal(store.addReferral(999, 5), false); // taklif qiluvchi yo'q
  store.saveDriver(7, { name: "Eski" });
  assert.equal(store.addReferral(100, 7), false); // bazada bor odam
  assert.equal(store.addReferral(100, 8), true);
  store.saveDriver(200, { name: "Boshqa" });
  assert.equal(store.addReferral(200, 8), false); // birinchi havola yutadi
});

test("5 ta do'st a'zo bo'lsa — 7 kun Pro, bot xabari navbatga", () => {
  const { store, now } = setup();
  for (let id = 1; id <= 4; id++) assert.deepEqual(join(store, id), []);
  assert.equal(store.getDriver(100).plan, "free");
  assert.equal(store.inviteStats(100).left, 1);
  const [reward] = join(store, 5);
  assert.equal(reward.days, 7);
  const user = store.getDriver(100);
  assert.equal(user.plan, "pro");
  assert.equal(user.planUntil, now() + 7 * DAY);
  const stats = store.inviteStats(100);
  assert.deepEqual([stats.invited, stats.joined, stats.ready, stats.left, stats.earnedDays], [5, 5, 0, 5, 7]);
  assert.ok(store.takeBotNotices().some((n) => n.chatId === 100 && n.kind === "invite"));
  const news = store.takeInviteNews(100);
  assert.equal(news.joined, 5);
  assert.equal(news.rewards.length, 1);
  assert.deepEqual(store.takeInviteNews(100), { joined: 0, rewards: [] }); // ikkinchi marta aytilmaydi
});

test("a'zo bo'lmagan hisoblanmaydi; chiqib ketgan hisobdan chiqadi, qaytsa — yana hisobda", () => {
  const { store } = setup();
  store.addReferral(100, 1);
  store.saveDriver(1, { phone: "+998900000001" });
  assert.equal(store.inviteStats(100).joined, 0);
  for (let id = 2; id <= 5; id++) join(store, id);
  assert.equal(store.referralLeft(2), true);
  assert.equal(store.inviteStats(100).ready, 3);
  store.referralJoined(1);
  assert.equal(store.getDriver(100).plan, "free"); // 4 ta
  store.referralJoined(2);
  assert.equal(store.getDriver(100).plan, "pro"); // 5 ta
  assert.equal(store.referralLeft(2), false); // mukofotga ishlatilgan — qaytarib olinmaydi
});

test("amaldagi obuna ustiga qo'shiladi; muddatsiz obuna o'zgarmaydi", () => {
  const { store, now } = setup();
  store.db.prepare("UPDATE drivers SET plan = 'max', plan_until = ? WHERE chat_id = 100").run(now() + 3 * DAY);
  for (let id = 1; id <= 5; id++) join(store, id);
  assert.equal(store.getDriver(100).plan, "max");
  assert.equal(store.getDriver(100).planUntil, now() + 10 * DAY);
  store.db.prepare("UPDATE drivers SET plan = 'pro', plan_until = NULL WHERE chat_id = 100").run();
  store.setInviteSettings({ monthLimit: 0 });
  for (let id = 11; id <= 15; id++) join(store, id);
  assert.equal(store.getDriver(100).planUntil, null);
  assert.equal(store.takeInviteNews(100).rewards.at(-1).applied, false);
});

test("oylik chegara: ortiqchasi navbatda turadi, keyin beriladi", () => {
  const { store, tick, now } = setup();
  store.setInviteSettings({ per: 1, days: 7, monthLimit: 14 });
  for (let id = 1; id <= 3; id++) join(store, id);
  assert.equal(store.inviteStats(100).earnedDays, 14);
  assert.equal(store.inviteStats(100).waiting, true);
  tick(31 * DAY);
  assert.equal(store.settleInvites(100).length, 1);
  assert.equal(store.getDriver(100).planUntil, now() + 7 * DAY); // eskisi tugagan — yangidan
});

test("do'sti obuna sotib olsa — bir martalik mukofot (to'lov tasdiqlanganda)", () => {
  const { store, now } = setup();
  join(store, 1);
  store.setPlanSettings({ week: { pro: 15000 }, autoGrant: false });
  const first = store.claimPayment({ chatId: 1, plan: "pro", amount: 15000, sure: true }).payment;
  assert.equal(store.getDriver(100).plan, "free"); // hali tasdiqlanmagan
  store.decidePayment(first.id, true);
  assert.equal(store.getDriver(100).plan, "pro");
  assert.equal(store.getDriver(100).planUntil, now() + 7 * DAY);
  const second = store.claimPayment({ chatId: 1, plan: "pro", amount: 15000, sure: true }).payment;
  store.decidePayment(second.id, true);
  assert.equal(store.getDriver(100).planUntil, now() + 7 * DAY); // ikkinchi xarid uchun yo'q
  const rejected = store.claimPayment({ chatId: 100, plan: "pro", amount: 1, sure: false }).payment;
  assert.ok(store.decidePayment(rejected.id, false)); // taklif qilinmagan odamda ham xato bermaydi
});

test("dastur o'chirilgan — yozilmaydi", () => {
  const { store } = setup();
  store.setInviteSettings({ enabled: false });
  assert.equal(store.addReferral(100, 1), false);
});

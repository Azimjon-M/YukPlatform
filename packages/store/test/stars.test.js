import { test } from "node:test";
import assert from "node:assert/strict";
import { formatStarCode, normalizeStarCode, openStore } from "../src/index.js";

const DAY = 86_400_000;
function setup() {
  let time = 1_800_000_000_000;
  const now = () => time;
  const store = openStore({ file: ":memory:", now });
  for (const [id, name, username] of [[1, "Ali", "ali_uz"], [2, "Vali", "vali_uz"], [3, "Sami", null]]) store.saveDriver(id, { name, username });
  return { store, now, tick: (ms) => (time += ms) };
}

test("yulduzcha: taklif — har a'zo bo'lgan do'st uchun yulduzcha, do'st obuna olsa yana; oylik chegara", () => {
  const { store } = setup();
  assert.equal(store.inviteSettings().mode, "stars");
  store.setInviteSettings({ joinStars: 1, buyStars: 5, monthStars: 2 });
  for (const id of [11, 12, 13]) assert.equal(store.addReferral(1, id), true);
  assert.deepEqual(store.referralJoined(11).map((g) => g.stars), [1]);
  assert.deepEqual(store.referralJoined(11), [], "bir do'st — bir marta");
  store.referralJoined(12);
  assert.equal(store.starBalance(1), 2);
  assert.deepEqual(store.referralJoined(13), [], "30 kunda 2 ta chegara — navbatda");
  assert.equal(store.starBalance(1), 2);
  assert.equal(store.getDriver(1).plan, "free", "Pro kunlari endi berilmaydi");
  // Do'st obuna oldi
  store.saveDriver(11, { name: "Do'st" });
  assert.equal(store.referralBought(11).stars, 5);
  assert.equal(store.referralBought(11), null);
  assert.equal(store.starBalance(1), 7);
  const news = store.takeStarNews(1);
  assert.deepEqual(news.map((n) => [n.type, n.why, n.stars]), [["earn", "join", 1], ["earn", "join", 1], ["earn", "buy", 5]]);
  assert.deepEqual(store.takeStarNews(1), []);
  assert.equal(store.takeBotNotices().filter((n) => n.kind === "stars").length, 1);
});

test("yulduzcha: obuna sotib olish — balans, narx, muddat ustiga qo'shiladi; yetmasa — yo'q", () => {
  const { store, now } = setup();
  store.setStarSettings({ prices: { pro: { week: 5, month: 15 }, max: { week: 15 } } });
  assert.deepEqual(store.starOffers().map((o) => [o.plan, o.period, o.days, o.stars]), [["pro", "week", 7, 5], ["pro", "month", 30, 15], ["max", "week", 7, 15], ["max", "month", 30, 45]]);
  assert.deepEqual(store.buyWithStars(1, "pro", "week"), { ok: false, error: "balance", need: 5 });
  store.addStars(1, 12, "admin");
  const first = store.buyWithStars(1, "pro", "week");
  assert.deepEqual([first.ok, first.until, first.balance], [true, now() + 7 * DAY, 7]);
  const second = store.buyWithStars(1, "pro", "week");
  assert.deepEqual([second.until, second.balance], [now() + 14 * DAY, 2], "ustiga qo'shildi");
  assert.equal(store.buyWithStars(1, "pro", "year").error, "offer", "narxi yo'q — sotilmaydi");
  assert.equal(store.getDriver(1).plan, "pro");
  // Max'i bor odam Pro ololmaydi — yulduzcha yechilmaydi
  store.saveDriver(2, { plan: "max", planUntil: now() + 30 * DAY, why: "admin" });
  store.addStars(2, 10, "admin");
  assert.equal(store.buyWithStars(2, "pro", "week").error, "higher");
  assert.equal(store.starBalance(2), 10);
});

test("yulduzcha: sovg'a kodi — 16 belgi, bir marta, o'ziga emas; bekor qilinsa yoki muddati o'tsa yulduzcha qaytadi", () => {
  const { store, now, tick } = setup();
  store.addStars(1, 20, "admin");
  const gift = store.createStarGift(1, "pro", "week");
  assert.equal(gift.ok, true);
  assert.match(gift.code, /^[A-HJ-NP-Z2-9]{16}$/);
  assert.equal(store.starBalance(1), 15);
  assert.equal(normalizeStarCode(` ${formatStarCode(gift.code).toLowerCase()} `), gift.code);
  assert.equal(normalizeStarCode(`gift_${gift.code}`), gift.code);
  assert.equal(normalizeStarCode("ABCD"), null);
  assert.equal(store.redeemStarGift(1, gift.code).error, "own");
  assert.equal(store.redeemStarGift(2, "AAAA-BBBB-CCCC-DDDD").error, "code");
  const got = store.redeemStarGift(2, formatStarCode(gift.code));
  assert.deepEqual([got.ok, got.plan, got.until, got.from], [true, "pro", now() + 7 * DAY, "Ali"]);
  assert.equal(store.redeemStarGift(3, gift.code).error, "used");
  assert.equal(store.getDriver(2).plan, "pro");
  assert.deepEqual(store.takeStarNews(1).map((n) => [n.type, n.by]), [["used", "Vali"]]);
  // Bekor qilish
  const second = store.createStarGift(1, "pro", "week");
  assert.equal(store.cancelStarGift(2, second.code).ok, false, "begona bekor qila olmaydi");
  assert.deepEqual([store.cancelStarGift(1, second.code).ok, store.starBalance(1)], [true, 15]);
  assert.equal(store.redeemStarGift(3, second.code).error, "expired");
  // Muddati o'tdi
  const third = store.createStarGift(1, "pro", "week");
  assert.equal(store.starBalance(1), 10);
  tick(31 * DAY);
  assert.equal(store.redeemStarGift(3, third.code).error, "expired");
  assert.equal(store.starInfo(1).balance, 15, "o'qilganda qaytarildi");
  assert.deepEqual(store.starInfo(1).gifts.map((g) => g.state), ["refunded", "refunded", "used"]);
  // Muddatsiz Pro'si bor odam kodni ishlata olmaydi — kod yonmaydi
  const fourth = store.createStarGift(1, "pro", "week");
  store.saveDriver(3, { plan: "pro", planUntil: null, why: "admin" });
  assert.equal(store.redeemStarGift(3, fourth.code).error, "forever");
  store.saveDriver(3, { plan: "free", why: "admin" });
  assert.equal(store.redeemStarGift(3, fourth.code).ok, true);
});

test("yulduzcha: @username yoki telefon bo'yicha sovg'a; Pro'si bor odamga Max — alohida, Pro kunlari saqlanadi", () => {
  const { store, now } = setup();
  store.addStars(1, 100, "admin");
  assert.equal(store.giftStarsTo(1, "pro", "week", "salom dunyo").error, "target");
  assert.equal(store.giftStarsTo(1, "pro", "week", "@yoq_odam").error, "not_found");
  assert.equal(store.giftStarsTo(1, "pro", "week", "@Ali_UZ").error, "own");
  const a = store.giftStarsTo(1, "pro", "week", "@VALI_uz");
  assert.deepEqual([a.ok, a.to, a.balance], [true, "Vali", 95]);
  assert.deepEqual(store.takeStarNews(2).map((n) => [n.type, n.plan, n.days, n.from]), [["gift", "pro", 7, "Ali"]]);
  store.saveDriver(3, { phone: "+998901234567" });
  const b = store.giftStarsTo(1, "max", "week", "90 123 45 67");
  assert.deepEqual([b.ok, b.to, b.balance], [true, "Sami", 80]);
  assert.equal(store.getDriver(3).plan, "max");
  // Vali'da 7 kun Pro bor: Max sovg'a — alohida turadi
  const c = store.giftStarsTo(1, "max", "week", "vali_uz");
  assert.equal(c.ok, true);
  const vali = store.getDriver(2);
  assert.deepEqual([vali.plan, vali.paidPlan, vali.paidUntil], ["max", "pro", now() + 7 * DAY]);
});

test("missiyalar: o'zi tekshiriladi va bir marta beriladi; havola missiyasi — bosilganda; o'chirilgani ko'rinmaydi", () => {
  const { store } = setup();
  assert.match(store.saveMission({ kind: "phone", title: "", stars: 3 }).error, /nomini/);
  assert.match(store.saveMission({ kind: "link", title: "Instagram", stars: 2, url: "instagram.com/x" }).error, /https/);
  const phone = store.saveMission({ kind: "phone", title: "Raqam ulashing", stars: 3 }).mission;
  const friends = store.saveMission({ kind: "invites", title: "2 do'st", stars: 4, target: 2 }).mission;
  const link = store.saveMission({ kind: "link", title: "Instagram", stars: 2, url: "https://instagram.com/x" }).mission;
  assert.deepEqual(store.starInfo(1).earned, []);
  assert.deepEqual(store.missionsFor(1).map((m) => [m.id, m.done, m.have, m.need]), [[phone.id, false, null, null], [friends.id, false, 0, 2], [link.id, false, null, null]]);
  store.saveDriver(1, { phone: "+998901234567" });
  store.setInviteSettings({ joinStars: 0 });
  for (const id of [21, 22]) {
    store.addReferral(1, id);
    store.referralJoined(id);
  }
  const info = store.starInfo(1);
  assert.deepEqual(info.earned.map((e) => e.stars), [3, 4]);
  assert.equal(info.balance, 7);
  assert.deepEqual(store.starInfo(1).earned, [], "ikkinchi marta berilmaydi");
  assert.equal(store.claimMission(1, phone.id).error, "done");
  assert.deepEqual([store.claimMission(1, link.id).ok, store.claimMission(1, link.id).error, store.starBalance(1)], [true, "done", 9]);
  assert.equal(store.claimMission(2, friends.id).error, "not_done");
  store.setMissionOn(link.id, false);
  assert.equal(store.missionsFor(2).length, 2);
  assert.equal(store.claimMission(2, link.id).error, "mission");
  assert.deepEqual(store.listMissions().map((m) => [m.on, m.done]), [[true, 1], [true, 1], [false, 1]]);
  assert.equal(store.deleteMission(phone.id), true);
  assert.equal(store.starBalance(1), 9, "o'chirilgan missiya yulduzchasi qoladi");
  assert.deepEqual([store.findStarUser("@ALI_uz"), store.findStarUser("1"), store.findStarUser("90 123 45 67"), store.findStarUser("@yoq_odam")], [1, null, 1, null]);
});

test("yulduzcha: Max yillik sotilmaydi — narx kiritilsa ham 0 bo'lib qoladi (2026-12-12)", () => {
  const store = openStore({ file: ":memory:" });
  const saved = store.setStarSettings({ prices: { pro: { year: 266 }, max: { year: 800 } } });
  assert.deepEqual([saved.prices.pro.year, saved.prices.max.year], [266, 0]);
  assert.equal(store.starOffers().some((o) => o.plan === "max" && o.period === "year"), false);
});

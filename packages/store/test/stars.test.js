import { test } from "node:test";
import assert from "node:assert/strict";
import { formatStarCode, normalizeStarCode, openStore, starsForCash } from "../src/index.js";

const DAY = 86_400_000;
function setup() {
  let time = 1_800_000_000_000;
  const now = () => time;
  const store = openStore({ file: ":memory:", now });
  for (const [id, name, username] of [[1, "Ali", "ali_uz"], [2, "Vali", "vali_uz"], [3, "Sami", null]]) store.saveDriver(id, { name, username });
  return { store, now, tick: (ms) => (time += ms) };
}

test("yulduz: taklif — har a'zo bo'lgan do'st uchun yulduz, do'st obuna olsa yana; oylik chegara", () => {
  const { store } = setup();
  assert.equal(store.inviteSettings().mode, "stars");
  store.setInviteSettings({ joinStars: 1, buyStars: 5, monthStars: 2 });
  for (const id of [11, 12, 13]) assert.equal(store.addReferral(1, id), true);
  // Do'st raqamini ulashmaguncha sanalmaydi (needPhone); ulashgach — keyingi tekshiruvda yulduz beriladi
  store.saveDriver(11, { name: "Do'st" });
  assert.deepEqual(store.referralJoined(11), [], "raqam ulashilmagan — yulduz yo'q");
  assert.equal(store.starBalance(1), 0);
  for (const id of [11, 12, 13]) store.saveDriver(id, { name: `D${id}`, phone: `+9989011100${id}` });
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

test("yulduz: obuna sotib olish — balans, narx, muddat ustiga qo'shiladi; yetmasa — yo'q", () => {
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
  // Max'i bor odam Pro olsa — rad etilmaydi, navbatga qo'yiladi: Max tugagach boshlanadi (2026-12-13)
  store.saveDriver(2, { plan: "max", planUntil: now() + 30 * DAY, why: "admin" });
  store.addStars(2, 10, "admin");
  const queued = store.buyWithStars(2, "pro", "week");
  assert.deepEqual([queued.ok, queued.waits, queued.startsAt, queued.until, queued.balance], [true, true, now() + 30 * DAY, now() + 37 * DAY, 5]);
  const two = store.getDriver(2);
  assert.deepEqual([two.plan, two.planUntil, two.next], ["max", now() + 30 * DAY, { plan: "pro", until: now() + 37 * DAY }]);
  // Muddatsiz Max'i bor odamga Pro kerak emas — yulduz yechilmaydi
  store.saveDriver(3, { plan: "max", planUntil: null, why: "admin" });
  store.addStars(3, 10, "admin");
  assert.equal(store.buyWithStars(3, "pro", "week").error, "higher");
  assert.equal(store.starBalance(3), 10);
});

test("yulduz: sovg'a kodi — 16 belgi, bir marta, o'ziga emas; bekor qilinsa yoki muddati o'tsa yulduz qaytadi", () => {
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

test("yulduz: @username yoki telefon bo'yicha sovg'a; Pro'si bor odamga Max — alohida, Pro kunlari saqlanadi", () => {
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
  // …va Max ishlab turgan 7 kunda Pro kunlari o'tmaydi: Pro tugashi 7 kunga suriladi (navbat qoidasi, 2026-12-13)
  assert.deepEqual([vali.plan, vali.planUntil, vali.paidPlan, vali.paidUntil], ["max", now() + 7 * DAY, "pro", now() + 14 * DAY]);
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
  assert.equal(store.starBalance(1), 9, "o'chirilgan missiya yulduzi qoladi");
  assert.deepEqual([store.findStarUser("@ALI_uz"), store.findStarUser("1"), store.findStarUser("90 123 45 67"), store.findStarUser("@yoq_odam")], [1, null, 1, null]);
});

test("yulduz: Max yillik sotilmaydi — narx kiritilsa ham 0 bo'lib qoladi (2026-12-12)", () => {
  const store = openStore({ file: ":memory:" });
  const saved = store.setStarSettings({ prices: { pro: { year: 266 }, max: { year: 800 } } });
  assert.deepEqual([saved.prices.pro.year, saved.prices.max.year], [266, 0]);
  assert.equal(store.starOffers().some((o) => o.plan === "max" && o.period === "year"), false);
});

test("yulduz naqdga (2026-12-12): shartlar, summa → yulduz, faqat tasdiqdan keyin tushadi, ikki marta tushmaydi", () => {
  let time = Date.UTC(2026, 11, 12, 7, 30);
  const store = openStore({ file: ":memory:", now: () => time });
  for (const id of [1, 2, 3]) store.saveDriver(id, { name: `U${id}` });
  // Narx belgilanmagan — sotilmaydi
  assert.equal(store.claimStarPayment({ chatId: 1, amount: 15_000 }).error, "off");
  assert.deepEqual(store.setStarSettings({ cash: { price: 1500 } }).cash, { price: 1500, packs: [10, 30, 100], min: 10 });
  // Kontakt ulashmagan → yo'q; a'zo emas → yo'q
  assert.equal(store.claimStarPayment({ chatId: 1, amount: 15_000 }).error, "phone");
  store.saveDriver(1, { phone: "+998901112233" });
  store.setSubscription(1, { ok: false, missing: ["@Yuk_Ekspert"] });
  assert.deepEqual(store.claimStarPayment({ chatId: 1, amount: 15_000 }), { ok: false, error: "sub", missing: ["@Yuk_Ekspert"] });
  // Yordamchi hozirgina tekshirdi: a'zo — bazadagi eski «a'zo emas» ustidan
  const made = store.claimStarPayment({ chatId: 1, amount: 16_000, member: true, paidAt: "12:29 12.12.2026", txn: "S-1" });
  assert.deepEqual([made.ok, made.payment.status, made.payment.plan, made.payment.stars, made.payment.price], [true, "asked", "stars", 10, 15_000]);
  assert.equal(store.starBalance(1), 0, "tasdiqlanmaguncha yulduz yo'q");
  assert.equal(store.claimStarPayment({ chatId: 1, amount: 15_000, member: true }).error, "open");
  assert.equal(store.lapsePayments().length, 0);
  // Tasdiq: yulduz tushadi; qayta tasdiqlab bo'lmaydi; obuna o'zgarmaydi
  assert.equal(store.decidePayment(made.payment.id, true).status, "confirmed");
  assert.equal(store.starBalance(1), 10);
  assert.equal(store.decidePayment(made.payment.id, true), null);
  assert.equal(store.creditStarPayment(made.payment.id, 1, 10), null);
  assert.equal(store.starBalance(1), 10);
  assert.equal(store.getDriver(1).plan, "free");
  // Rad etilgan to'lov yulduz bermaydi
  store.saveDriver(2, { phone: "+998901112244" });
  const bad = store.claimStarPayment({ chatId: 2, amount: 150_000 }).payment;
  assert.equal(bad.stars, 100);
  // Faqat paketlar: 10 / 30 / 100 — oraliq summa pastdagi paketga tushadi (mayda-chuyda sotilmaydi)
  assert.deepEqual([14_999, 15_000, 44_000, 45_000, 149_999, 300_000].map((sum) => starsForCash(store.starCash(), sum)), [0, 10, 10, 30, 30, 100]);
  assert.deepEqual(store.setStarSettings({ cash: { packs: "100, 30 10, 30" } }).cash.packs, [10, 30, 100]);
  assert.equal(store.decidePayment(bad.id, false, "pul tushmagan").status, "rejected");
  assert.equal(store.starBalance(2), 0);
  // Eng kamidan oz summa: so'rov yoziladi (egasi hal qiladi), narx summadan katta — bank o'zi tasdiqlamaydi
  const small = store.claimStarPayment({ chatId: 2, amount: 3_000 }).payment;
  assert.deepEqual([small.stars, small.price], [10, 15_000]);
  store.addBankIncome({ msgId: 1, amount: 3_000, paidAt: time, via: "CLICK" });
  assert.deepEqual(store.matchBankIncomes(), []);
  // Aldov: tasdiqlangandan keyin qaytarib olish — faqat balansda qolgani
  store.buyWithStars(1, "pro", "week"); // standart narx: 5 ⭐
  assert.equal(store.revokeStarPayment(made.payment.id, 1), 5);
  assert.equal(store.starBalance(1), 0);
  assert.equal(store.revokeStarPayment(made.payment.id, 1), 0);
});

test("yulduz naqdga + bank: kirim mos kelsa o'zi tasdiqlanadi va yulduz tushadi", () => {
  let time = Date.UTC(2026, 11, 12, 7, 30); // 12:30 Toshkent
  const store = openStore({ file: ":memory:", now: () => time });
  store.saveDriver(7, { name: "A", phone: "+998901112233" });
  store.setStarSettings({ cash: { price: 1500 } });
  const p = store.claimStarPayment({ chatId: 7, amount: 45_000, sure: true, paidAt: "12:28 12.12.2026", app: "Click" }).payment;
  store.addBankIncome({ msgId: 9, amount: 45_000, paidAt: Date.UTC(2026, 11, 12, 7, 28), via: "CLICK P2P" });
  const [done] = store.matchBankIncomes();
  assert.deepEqual([done.id, done.status, done.stars], [p.id, "confirmed", 30]);
  assert.equal(store.starBalance(7), 30);
  assert.deepEqual(store.matchBankIncomes(), []);
  assert.equal(store.starBalance(7), 30);
});

test("xavfsizlik (2026-12-12): noto'g'ri kod va qidiruv chegarasi; bitta raqam bir marta sanaladi; ban — kodlar ham olinadi", () => {
  let time = Date.UTC(2026, 11, 12, 7, 30);
  const store = openStore({ file: ":memory:", now: () => time });
  for (const id of [1, 2, 3]) store.saveDriver(id, { name: `U${id}`, phone: `+99890111000${id}` });
  // 1) Kodni taxminlash: 8 ta noto'g'ri urinishdan keyin bir soat to'xtatiladi (to'g'ri kod ham o'tmaydi)
  store.addStars(1, 100, "admin");
  const gift = store.createStarGift(1, "pro", "week");
  for (let i = 0; i < 8; i++) assert.equal(store.redeemStarGift(2, "ABCDEFGHJKLMNPQ" + "23456789"[i]).error, "code");
  assert.equal(store.redeemStarGift(2, gift.code).error, "wait");
  time += 61 * 60 * 1000;
  assert.equal(store.redeemStarGift(2, gift.code).ok, true);
  // 2) Qidiruv: balansi yetmaydigan odam «topilmadi»ni ko'rmaydi; yetadigani 10 ta topilmagandan keyin to'xtatiladi
  assert.equal(store.giftStarsTo(3, "pro", "week", "@yoq_odam").error, "balance");
  for (let i = 0; i < 10; i++) assert.equal(store.giftStarsTo(1, "pro", "week", `@yoq_odam${i}`).error, "not_found");
  assert.equal(store.giftStarsTo(1, "pro", "week", "@yoq_odam").error, "wait");
  // 3) Taklif: bitta telefon raqami faqat bir marta sanaladi (akkauntni o'chirib, yangisini ochish)
  store.setInviteSettings({ joinStars: 1, monthStars: 0 });
  store.addReferral(3, 50);
  store.saveDriver(50, { name: "A", phone: "+998907770000" });
  assert.equal(store.referralJoined(50).length, 1);
  // Raqam ulashish a'zolikni chetlab o'tmaydi: a'zo bo'lmagan do'st raqam ulashsa ham sanalmaydi
  store.addReferral(3, 52);
  store.saveDriver(52, { name: "A'zo emas", phone: "+998907770052" });
  assert.deepEqual(store.referralRecheck(52), []);
  assert.equal(store.starBalance(3), 1);
  store.addReferral(3, 51);
  store.saveDriver(51, { name: "A yana", phone: "+998907770000" });
  assert.deepEqual(store.referralJoined(51), []);
  assert.equal(store.starBalance(3), 1);
  // 4) Aldov: tasdiqlangan xarid yulduzini kodga «yashirgan» bo'lsa ham qaytarib olinadi
  store.setStarSettings({ cash: { price: 1500 } });
  const pay = store.claimStarPayment({ chatId: 2, amount: 15_000, sure: true }).payment;
  store.decidePayment(pay.id, true);
  const hidden = store.createStarGift(2, "pro", "week"); // 5 ⭐ kodga o'tdi
  assert.equal(store.starBalance(2), 5);
  assert.equal(store.revokeStarPayment(pay.id, 2), 10);
  assert.equal(store.starBalance(2), 0);
  assert.equal(store.redeemStarGift(3, hidden.code).error, "expired");
});

test("yulduz jo'natish (2026-12-12): kamida 10, faqat bizning foydalanuvchiga (@username / telefon), kunlik chegara", () => {
  let time = Date.UTC(2026, 11, 12, 9);
  const store = openStore({ file: ":memory:", now: () => time });
  store.saveDriver(1, { name: "Ali", username: "ali_uz", phone: "+998901110001" });
  store.saveDriver(2, { name: "Vali", username: "Vali_UZ", phone: "+998901110002" });
  store.saveDriver(3, { name: "Raqamsiz" });
  store.addStars(1, 700, "admin");
  store.addStars(3, 50, "admin");
  assert.equal(store.sendStars(1, "@vali_uz", 9).error, "amount");
  assert.equal(store.sendStars(1, "@vali_uz", 10.5).error, "amount");
  assert.equal(store.sendStars(1, "???", 10).error, "target");
  assert.equal(store.sendStars(3, "@vali_uz", 10).error, "phone", "jo'natuvchi raqamini ulashgan bo'lishi kerak");
  assert.equal(store.sendStars(2, "@ali_uz", 10).error, "balance");
  assert.equal(store.sendStars(1, "@yoq_odam", 10).error, "send_not_found");
  assert.equal(store.sendStars(1, "90 999 99 99", 10).error, "send_not_found");
  assert.equal(store.sendStars(1, "@ali_uz", 10).error, "send_own");
  // @username (katta-kichik harf farqsiz) va telefon bo'yicha
  const sent = store.sendStars(1, "@VALI_uz", 10);
  assert.deepEqual([sent.ok, sent.stars, sent.to, sent.balance], [true, 10, "Vali", 690]);
  assert.equal(store.sendStars(1, "90 111 00 02", 40).ok, true);
  assert.deepEqual([store.starBalance(1), store.starBalance(2)], [650, 50]);
  const news = store.takeStarNews(2);
  assert.deepEqual(news.map((n) => [n.type, n.stars, n.note]), [["earn", 10, "Kimdan: Ali"], ["earn", 40, "Kimdan: Ali"]]);
  // Hisobini o'chirgan va bloklangan odamga jo'natilmaydi
  store.saveDriver(4, { name: "Blok", username: "blok_uz", phone: "+998901110004" });
  store.banDriver(4);
  assert.equal(store.sendStars(1, "@blok_uz", 10).error, "send_not_found");
  // Kunlik chegara: jami 500 ⭐ va 5 marta
  assert.equal(store.sendStars(1, "@vali_uz", 451).error, "send_limit");
  assert.equal(store.sendStars(1, "@vali_uz", 450).ok, true);
  assert.equal(store.sendStars(1, "@vali_uz", 10).error, "send_limit");
  time += 25 * 60 * 60 * 1000;
  for (let i = 0; i < 5; i++) assert.equal(store.sendStars(1, "@vali_uz", 10).ok, true);
  assert.equal(store.sendStars(1, "@vali_uz", 10).error, "send_limit", "kuniga 5 marta");
  assert.equal(store.starBalance(1) + store.starBalance(2), 700, "yulduz yo'qolmaydi va ko'paymaydi");
});

test("yulduz promokodi (2026-12-13): har kishiga bir marta N yulduz; son chegarasi, muddat, to'xtatish; Mini App maydonidan ham ishlaydi", () => {
  const { store, now, tick } = setup();
  assert.equal(store.savePromoCode({ code: "yulduz10", stars: 0 }).ok, false);
  const made = store.savePromoCode({ code: "yulduz10", stars: 10, maxUses: 2, endAt: now() + DAY });
  assert.deepEqual([made.ok, made.code.code, made.code.stars, made.code.giftDays, made.code.state], [true, "YULDUZ10", 10, null, "run"]);
  // Yordamchi akkaunt orqali (activatePromoCode)
  const first = store.activatePromoCode(1, "yulduz10");
  assert.deepEqual([first.ok, first.stars, first.balance, store.starBalance(1)], [true, 10, 10, 10]);
  assert.equal(store.activatePromoCode(1, "YULDUZ10").error, "used");
  assert.equal(store.starBalance(1), 10, "ikkinchi marta berilmaydi");
  // Mini App / botdagi «Promokod» maydoni orqali (redeemStarGift)
  assert.deepEqual(store.redeemStarGift(2, " Yulduz10 "), { ok: true, stars: 10, balance: 10, promo: "YULDUZ10" });
  assert.equal(store.redeemStarGift(2, "YULDUZ10").error, "promo_used");
  assert.equal(store.redeemStarGift(3, "YULDUZ10").error, "promo_full", "2 kishilik kod to'ldi");
  assert.equal(store.starBalance(3), 0);
  assert.equal(store.starInfo(1).history[0].kind, "promo");
  // Yulduz kodi narxga ta'sir qilmaydi (chegirma kodi emas)
  assert.equal(store.planSettingsFor(1).discount?.code ?? null, null);
  // Muddati o'tgan va to'xtatilgan kod
  const late = store.savePromoCode({ code: "KECH", stars: 5, endAt: now() + DAY }).code;
  const off = store.savePromoCode({ code: "TOXTA", stars: 5 }).code;
  store.setPromoCodeStatus(off.id, false);
  tick(2 * DAY);
  assert.equal(store.redeemStarGift(3, "KECH").error, "expired");
  assert.equal(store.activatePromoCode(3, "TOXTA").error, "off");
  assert.equal(store.redeemStarGift(3, "YOQKOD").error, "code");
  assert.equal(late.stars, 5);
});

test("yulduz promokodi: yozilishdagi mayda farqlar kechiriladi (2026-12-13: «FOR-ME-ONCE» topilmadi)", () => {
  for (const typed of ["FOR-ME-ONCE", "for me once", "FOR–ME–ONCE", "«For_Me_Once»", "formeonce", "FОR-MЕ-ОNСЕ"]) {
    const { store } = setup();
    assert.equal(store.savePromoCode({ code: "FOR-ME-ONCE", stars: 1000, maxUses: 1 }).ok, true);
    const got = store.redeemStarGift(1, typed);
    assert.deepEqual([got.ok, got.stars, got.promo], [true, 1000, "FOR-ME-ONCE"], typed);
  }
  // Ikki kod belgilarsiz bir xil bo'lsa — faqat aynan yozilgani ishlaydi
  const { store } = setup();
  store.savePromoCode({ code: "AB-CD", stars: 5 });
  store.savePromoCode({ code: "ABCD", stars: 7 });
  assert.equal(store.redeemStarGift(1, "ab_cd").error, "code");
  assert.equal(store.redeemStarGift(1, "ab-cd").stars, 5);
  assert.equal(store.redeemStarGift(2, "abcd").stars, 7);
  assert.equal(store.redeemStarGift(3, "boshqa-kod").error, "code");
});

test("yulduz jo'natish — kod orqali (2026-12-13): yechiladi, kodni kiritgan oladi, bir marta; bekor qilinsa qaytadi; kunlik chegara", () => {
  const { store, tick } = setup();
  store.saveDriver(1, { name: "Ali", username: "ali_uz", phone: "+998901110001" });
  store.addStars(1, 700, "admin");
  assert.equal(store.createStarCode(2, 10).error, "phone", "raqam ulashmagan jo'nata olmaydi");
  assert.equal(store.createStarCode(1, 9).error, "amount");
  assert.equal(store.createStarCode(1, 701).error, "balance");
  const made = store.createStarCode(1, 100);
  assert.deepEqual([made.ok, made.stars, made.balance, made.code.length], [true, 100, 600, 16]);
  assert.equal(store.starInfo(1).gifts[0].plan, "stars");
  // O'zi ishlata olmaydi; do'sti kiritadi — yulduz tushadi, ikkinchi marta ishlamaydi
  assert.equal(store.redeemStarGift(1, made.code).error, "code_own");
  const got = store.redeemStarGift(2, made.code.toLowerCase().replace(/(.{4})/g, "$1-"));
  assert.deepEqual([got.ok, got.stars, got.balance, got.from, got.starCode], [true, 100, 100, "Ali", true]);
  assert.equal(store.redeemStarGift(3, made.code).error, "used");
  assert.equal(store.starBalance(1) + store.starBalance(2), 700, "yulduz yo'qolmaydi va ko'paymaydi");
  // Bekor qilish — yulduz qaytadi, kod o'ladi; bekor qilingan kod kunlik chegaraga kirmaydi
  const second = store.createStarCode(1, 50);
  assert.deepEqual([store.cancelStarGift(1, second.code).ok, store.starBalance(1)], [true, 600]);
  assert.equal(store.redeemStarGift(2, second.code).error, "expired");
  // Kunlik chegara: 5 ta kod va jami 500 ⭐ (birinchi 100 ⭐ hisobda)
  assert.equal(store.createStarCode(1, 401).error, "send_limit");
  for (let i = 0; i < 4; i++) assert.equal(store.createStarCode(1, 10).ok, true);
  assert.equal(store.createStarCode(1, 10).error, "send_limit", "kuniga 5 ta");
  tick(25 * 60 * 60 * 1000);
  assert.equal(store.createStarCode(1, 10).ok, true);
});

test("obunalar navbati (2026-12-13): bir xili qo'shiladi; kattasi birinchi, kichigi kutadi va kunlari o'tmaydi; naqd to'lov ham shunday", () => {
  let time = 1_800_000_000_000;
  const store = openStore({ file: ":memory:", now: () => time });
  for (const id of [1, 2, 3, 4]) store.saveDriver(id, { name: `U${id}`, phone: `+99890000000${id}` });
  store.setPlanSettings({ prices: { pro: 49_000, max: 119_000 } });
  // 1) Uchta 30 kunlik Max — 90 kun uzluksiz
  for (let i = 0; i < 3; i++) store.decidePayment(store.claimPayment({ chatId: 1, plan: "max", amount: 119_000 }).payment.id, true);
  assert.deepEqual([store.getDriver(1).plan, store.getDriver(1).planUntil], ["max", time + 90 * DAY]);
  // 2) Pro (30 kun) bor, naqdga Max (30 kun) oldi: Pro o'chmaydi, Max tugagach to'liq 30 kuni bilan davom etadi
  store.decidePayment(store.claimPayment({ chatId: 2, plan: "pro", amount: 49_000 }).payment.id, true);
  store.decidePayment(store.claimPayment({ chatId: 2, plan: "max", amount: 119_000 }).payment.id, true);
  let u = store.getDriver(2);
  assert.deepEqual([u.plan, u.planUntil, u.next], ["max", time + 30 * DAY, { plan: "pro", until: time + 60 * DAY }]);
  time += 31 * DAY;
  u = store.getDriver(2);
  assert.deepEqual([u.plan, u.planUntil, u.next], ["pro", time - DAY + 30 * DAY, null], "Max tugadi — Pro qolgan 29 kuni bilan");
  // 3) Max bor, naqdga Pro oldi: Max o'chmaydi, Pro navbatga turadi; yana Max olsa — Pro yana suriladi
  store.decidePayment(store.claimPayment({ chatId: 3, plan: "max", amount: 119_000 }).payment.id, true);
  store.decidePayment(store.claimPayment({ chatId: 3, plan: "pro", amount: 49_000 }).payment.id, true);
  u = store.getDriver(3);
  assert.deepEqual([u.plan, u.planUntil, u.next], ["max", time + 30 * DAY, { plan: "pro", until: time + 60 * DAY }]);
  store.decidePayment(store.claimPayment({ chatId: 3, plan: "max", amount: 119_000 }).payment.id, true);
  u = store.getDriver(3);
  assert.deepEqual([u.plan, u.planUntil, u.next], ["max", time + 60 * DAY, { plan: "pro", until: time + 90 * DAY }]);
  // 4) Muddatsiz Max ustiga naqd Pro — obunaga tegilmaydi (avval Pro'ga tushirib yuborardi)
  store.saveDriver(4, { plan: "max", planUntil: null, why: "admin" });
  store.decidePayment(store.claimPayment({ chatId: 4, plan: "pro", amount: 49_000 }).payment.id, true);
  assert.deepEqual([store.getDriver(4).plan, store.getDriver(4).planUntil], ["max", null]);
});

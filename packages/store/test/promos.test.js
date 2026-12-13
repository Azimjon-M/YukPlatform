import { test } from "node:test";
import assert from "node:assert/strict";
import { openStore } from "../src/index.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

function setup() {
  let time = 1_800_000_000_000;
  const store = openStore({ file: ":memory:", now: () => time });
  store.saveDriver(1, { name: "Ali", role: "haydovchi", phone: "+998900000001" });
  store.saveDriver(2, { name: "Vali", role: "yuk_beruvchi", phone: "+998900000002" });
  store.saveDriver(3, { name: "Raqamsiz", role: "haydovchi" });
  store.setPlanSettings({ prices: { pro: 49_000, max: 120_000 }, week: { pro: 15_000, max: 0 }, days: 30 });
  return { store, advance: (ms) => (time += ms), now: () => time };
}
const base = (now, extra = {}) => ({ kind: "notice", title: "Yangilik", text: "Matn", startAt: now + HOUR, ...extra });

test("aksiya: sarlavha va matn majburiy; chegirma odatdagidan arzon bo'lishi va tugash vaqti bo'lishi shart", () => {
  const { store, now } = setup();
  assert.match(store.savePromo(base(now(), { title: " " })).error, /Sarlavha/);
  assert.match(store.savePromo(base(now(), { text: "" })).error, /Matn/);
  assert.match(store.savePromo(base(now(), { kind: "gift" })).error, /kun/);
  assert.match(store.savePromo(base(now(), { kind: "discount", prices: { prices: { pro: 29_000 } } })).error, /tugash/i);
  assert.match(store.savePromo(base(now(), { kind: "discount", endAt: now() + DAY, prices: {} })).error, /Kamida/);
  assert.match(store.savePromo(base(now(), { kind: "discount", endAt: now() + DAY, prices: { prices: { pro: 49_000 } } })).error, /arzon/);
  assert.match(store.savePromo(base(now(), { kind: "discount", endAt: now() + DAY, prices: { week: { max: 5_000 } } })).error, /belgilanmagan/);
  assert.equal(store.savePromo(base(now(), { kind: "discount", endAt: now() + DAY, prices: { prices: { pro: 29_000 } } })).ok, true);
});

test("sovg'a: faqat raqamini ulashganlarga, har kishiga bir marta; Free → Pro, muddatli obuna uzayadi, muddatsizga yuborilmaydi", () => {
  const { store, advance, now } = setup();
  store.saveDriver(4, { name: "Muddatsiz", role: "haydovchi", phone: "+998900000004", plan: "max" });
  const { promo } = store.savePromo(base(now(), { kind: "gift", giftDays: 7 }));
  assert.deepEqual(store.duePromos(), [], "hali boshlanmagan");
  assert.equal(store.listPromos()[0].state, "wait");
  assert.equal(store.listPromos()[0].waiting, 2);
  advance(HOUR);
  assert.deepEqual(store.duePromos().map((p) => p.id), [promo.id]);
  assert.deepEqual(store.promoPending(promo.id), [1, 2], "raqamsiz (3) va muddatsiz Max (4) kirmaydi");
  const first = store.claimPromoSend(promo.id, 1);
  assert.deepEqual(first, { plan: "pro", until: now() + 7 * DAY, keeps: null });
  assert.equal(store.claimPromoSend(promo.id, 1), null, "ikkinchi marta berilmaydi");
  assert.deepEqual([store.getDriver(1).plan, store.getDriver(1).planUntil], ["pro", now() + 7 * DAY]);
  store.finishPromoSend(promo.id, 1, true);
  store.claimPromoSend(promo.id, 2);
  store.finishPromoSend(promo.id, 2, false);
  assert.deepEqual(store.promoPending(promo.id), []);
  const row = store.listPromos()[0];
  assert.deepEqual([row.state, row.sent, row.failed, row.waiting], ["run", 1, 1, 0]);
  store.finishPromo(promo.id);
  assert.equal(store.listPromos()[0].state, "done");
  assert.deepEqual(store.duePromos(), []);
  // Ikkinchi sovg'a: Pro'si bor odamga ustiga qo'shiladi
  const second = store.savePromo(base(now() - 2 * HOUR, { kind: "gift", giftDays: 3 })).promo;
  assert.deepEqual(store.claimPromoSend(second.id, 1), { plan: "pro", until: now() + 10 * DAY, keeps: null });
  advance(11 * DAY);
  assert.equal(store.getDriver(1).plan, "free", "muddat tugadi — Free");
});

test("muddatli aksiya: tugaguncha raqamini endi ulashganlar ham oladi; rol bo'yicha; to'xtatilsa yuborilmaydi", () => {
  const { store, advance, now } = setup();
  const { promo } = store.savePromo(base(now() - HOUR, { audience: "haydovchi", endAt: now() + DAY }));
  assert.deepEqual(store.promoPending(promo.id), [1]);
  store.claimPromoSend(promo.id, 1);
  store.saveDriver(3, { phone: "+998900000003" });
  assert.deepEqual(store.promoPending(promo.id), [3]);
  store.setPromoStatus(promo.id, false);
  assert.deepEqual(store.duePromos(), []);
  assert.equal(store.listPromos()[0].state, "off");
  store.setPromoStatus(promo.id, true);
  advance(2 * DAY);
  assert.deepEqual(store.duePromos(), [], "muddati o'tdi");
  assert.equal(store.listPromos()[0].state, "done");
  assert.match(store.savePromo(base(now() + HOUR), promo.id).error, /Boshlangan/);
});

test("chegirma: faqat o'z vaqtida amaldagi narxni tushiradi; chek chegirmali summada qabul qilinadi; tahrir — odatdagi narx", () => {
  const { store, advance, now } = setup();
  const { promo } = store.savePromo(base(now(), { kind: "discount", endAt: now() + 3 * DAY, prices: { prices: { pro: 29_000 } } }));
  assert.equal(store.planSettings().prices.pro, 49_000, "hali boshlanmagan");
  assert.equal(store.planSettings().discount, undefined);
  assert.equal(store.claimPayment({ chatId: 3, plan: "pro", amount: 29_000, sure: true }).payment.days, 7, "chegirmasiz 29 ming — faqat haftalikka yetadi");
  advance(HOUR);
  const live = store.planSettings();
  assert.deepEqual([live.prices.pro, live.prices.max, live.week.pro], [29_000, 120_000, 15_000]);
  assert.deepEqual([live.discount.title, live.discount.until, live.discount.base.prices.pro], ["Yangilik", promo.endAt, 49_000]);
  assert.equal(store.planSettingsBase().prices.pro, 49_000);
  // Narxni tahrirlash chegirmali narxni «odatdagi» qilib yozib qo'ymaydi
  store.setPlanSettings({ payInfo: "Click" });
  assert.equal(store.planSettingsBase().prices.pro, 49_000);
  const paid = store.claimPayment({ chatId: 2, plan: "pro", amount: 29_000, sure: true });
  assert.deepEqual([paid.payment.status, paid.payment.price, paid.payment.days], ["held", 29_000, 30]);
  store.setPromoStatus(promo.id, false);
  assert.equal(store.planSettings().prices.pro, 49_000, "to'xtatildi — odatdagi narx");
  store.setPromoStatus(promo.id, true);
  advance(3 * DAY);
  assert.equal(store.planSettings().prices.pro, 49_000, "tugadi");
});

test("sovg'a Max alohida turadi: Free → Max; Pro'si bor odamning Pro kunlari sovg'a paytida o'tmaydi, sovg'a tugagach Pro davom etadi", () => {
  const { store, now, advance } = setup();
  store.claimPayment({ chatId: 2, plan: "pro", amount: 49_000, sure: true });
  const proUntil = store.getDriver(2).planUntil;
  const { promo } = store.savePromo(base(now() - HOUR, { kind: "gift", giftDays: 3, giftPlan: "max" }));
  assert.equal(promo.giftPlan, "max");
  const giftUntil = now() + 3 * DAY;
  assert.deepEqual(store.claimPromoSend(promo.id, 1), { plan: "max", until: giftUntil, keeps: null });
  assert.equal(store.getDriver(1).plan, "max");
  assert.deepEqual(store.claimPromoSend(promo.id, 2), { plan: "max", until: giftUntil, keeps: "pro" });
  const during = store.getDriver(2);
  // Navbat qoidasi (2026-12-13): Max ishlab turgan 3 kunda Pro kunlari o'tmaydi — Pro tugashi 3 kunga surildi
  assert.deepEqual([during.plan, during.planUntil, during.paidPlan, during.paidUntil, during.gift], ["max", giftUntil, "pro", proUntil + 3 * DAY, { plan: "max", until: giftUntil }]);
  assert.deepEqual(during.next, { plan: "pro", until: proUntil + 3 * DAY }, "navbatda kutayotgan obuna ko'rinadi");
  // sovg'a paytida Max sotib olsa — pulli Max sovg'a tugagandan boshlanadi
  assert.equal(store.planEnd({ plan: "free", plan_until: null, gift_plan: "max", gift_until: giftUntil }, "max", 30), giftUntil + 30 * DAY);
  advance(4 * DAY);
  const after = store.getDriver(2);
  assert.deepEqual([after.plan, after.planUntil, after.gift], ["pro", proUntil + 3 * DAY, null], "sovg'a tugadi — o'z Pro'si to'liq kunlari bilan davom etadi");
  assert.equal(store.getDriver(1).plan, "free");
  assert.equal(store.savePromo(base(now() + HOUR, { kind: "gift", giftDays: 3 })).promo.giftPlan, "pro", "tanlanmasa — Pro");
});

test("faqat yangilar: raqamini boshlanishdan keyin ulashgan oladi, eskilar yo'q; tugash bo'lmasa ham davom etadi", () => {
  const { store, advance, now } = setup();
  const { promo } = store.savePromo(base(now(), { kind: "gift", giftDays: 7, onlyNew: true }));
  assert.equal(promo.onlyNew, true);
  advance(2 * HOUR);
  assert.deepEqual(store.promoPending(promo.id), [], "eski foydalanuvchilar (1, 2) kirmaydi");
  store.saveDriver(3, { phone: "+998900000003" });
  assert.deepEqual(store.promoPending(promo.id), [3]);
  assert.equal(store.claimPromoSend(promo.id, 3).plan, "pro");
  assert.equal(store.listPromos()[0].state, "run");
});

test("sinov so'rovi bir marta olinadi; o'chirilgan aksiya bilan yuborilganlar ro'yxati ham ketadi", () => {
  const { store, now } = setup();
  const { promo } = store.savePromo(base(now()));
  store.saveDriver(1, { isAdmin: true });
  store.askPromoTest(promo.id);
  assert.deepEqual(store.takePromoTests().map((p) => p.id), [promo.id]);
  assert.deepEqual(store.takePromoTests(), []);
  assert.deepEqual(store.promoTesters(), [1]);
  assert.equal(store.setPromoImage(promo.id, "1-a.jpg").image, "1-a.jpg");
  assert.equal(store.deletePromo(promo.id), true);
  assert.deepEqual(store.listPromos(), []);
});

test("promokod: faqat yozgan odamga arzon, bitta to'lovga; rad etilsa yana ishlaydi; son va muddat cheklovi", () => {
  const { store, advance, now } = setup();
  assert.match(store.savePromoCode({ code: "a b", prices: { prices: { pro: 29_000 } } }).error, /Kod/);
  assert.match(store.savePromoCode({ code: "yangi", prices: { prices: { pro: 60_000 } } }).error, /arzon/);
  const made = store.savePromoCode({ code: " yangi2027 ", maxUses: 1, endAt: now() + 5 * DAY, prices: { prices: { pro: 29_000 } } });
  assert.deepEqual([made.ok, made.code.code, made.code.state], [true, "YANGI2027", "run"]);
  assert.match(store.savePromoCode({ code: "YANGI2027", prices: { prices: { pro: 20_000 } } }).error, /allaqachon/);

  assert.equal(store.activatePromoCode(1, "yo'q").error, "format");
  assert.equal(store.activatePromoCode(1, "BOSHQA").error, "unknown");
  assert.equal(store.activatePromoCode(999, "YANGI2027").error, "no_user");
  assert.equal(store.activatePromoCode(1, "yangi 2027").ok, true);
  assert.equal(store.activatePromoCode(1, "YANGI2027").again, true, "qayta yozsa — xato emas");
  assert.equal(store.activatePromoCode(2, "YANGI2027").error, "full", "1 kishilik kod");
  // Narx faqat shu odamga
  assert.equal(store.planSettingsFor(1).prices.pro, 29_000);
  assert.deepEqual([store.planSettingsFor(1).discount.code, store.planSettingsFor(1).discount.base.prices.pro], ["YANGI2027", 49_000]);
  assert.equal(store.planSettingsFor(2).prices.pro, 49_000);
  assert.equal(store.planSettings().prices.pro, 49_000, "umumiy narx o'zgarmaydi");
  // Boshqa odam 29 ming to'lasa — oylik emas (haftalikka yetadi)
  assert.equal(store.claimPayment({ chatId: 2, plan: "pro", amount: 29_000, sure: true }).payment.days, 7);
  const paid = store.claimPayment({ chatId: 1, plan: "pro", amount: 29_000, sure: true }).payment;
  assert.deepEqual([paid.status, paid.price, paid.days, paid.promoCode], ["held", 29_000, 30, "YANGI2027"]);
  assert.equal(store.planSettingsFor(1).prices.pro, 49_000, "kod ishlatildi");
  assert.equal(store.activatePromoCode(1, "YANGI2027").error, "used");
  assert.deepEqual([store.listPromoCodes()[0].activated, store.listPromoCodes()[0].paid], [1, 1]);
  // Egasi rad etdi — kod yana ishlaydi
  store.decidePayment(paid.id, false);
  assert.equal(store.planSettingsFor(1).prices.pro, 29_000);
  assert.equal(store.listPromoCodes()[0].paid, 0);
  // To'liq narx to'lansa kod sarflanmaydi
  advance(31 * DAY);
  assert.equal(store.planSettingsFor(1).prices.pro, 49_000, "kod muddati tugadi");
  assert.equal(store.activatePromoCode(1, "YANGI2027").error, "done");
  assert.equal(store.listPromoCodes()[0].state, "done");
});

test("promokod + umumiy chegirma: arzoni olinadi, odatdagi narx (base) saqlanadi; to'xtatilgan kod ishlamaydi", () => {
  const { store, now } = setup();
  store.savePromo(base(now() - HOUR, { kind: "discount", endAt: now() + DAY, prices: { prices: { pro: 39_000 } } }));
  const { code } = store.savePromoCode({ code: "DOST", prices: { prices: { pro: 29_000 }, week: { pro: 10_000 } } });
  store.activatePromoCode(1, "DOST");
  const mine = store.planSettingsFor(1);
  assert.deepEqual([mine.prices.pro, mine.week.pro, mine.discount.base.prices.pro, mine.discount.base.week.pro], [29_000, 10_000, 49_000, 15_000]);
  assert.equal(store.planSettingsFor(2).prices.pro, 39_000);
  // Umumiy chegirma narxida to'lasa (39 ming) — kod narxidan yuqori, lekin kodsiz ham yetardi: kod sarflanmaydi
  const p = store.claimPayment({ chatId: 1, plan: "pro", amount: 39_000, sure: true }).payment;
  // 2026-12-13: narxdan (29 ming) ko'p to'langani uchun darhol yoqilmaydi — ortiqchasini egasi qaytaradi
  assert.deepEqual([p.status, p.promoCode, p.over], ["asked", null, 10_000]);
  assert.equal(store.planSettingsFor(1).prices.pro, 29_000, "kod hali ishlatilmagan");
  store.setPromoCodeStatus(code.id, false);
  assert.equal(store.planSettingsFor(2).prices.pro, 39_000);
  assert.equal(store.activatePromoCode(2, "DOST").error, "off");
  assert.equal(store.deletePromoCode(code.id), true);
  assert.deepEqual(store.listPromoCodes(), []);
});

test("sovg'a + tasdiq kutayotgan to'lov: chek rad etilsa ham sovg'a kunlari qoladi", () => {
  const { store, now } = setup();
  const pay = store.claimPayment({ chatId: 1, plan: "pro", amount: 49_000, sure: true }).payment;
  assert.equal(pay.status, "held");
  const { promo } = store.savePromo(base(now() - HOUR, { kind: "gift", giftDays: 7 }));
  assert.deepEqual(store.claimPromoSend(promo.id, 1), { plan: "pro", until: now() + 37 * DAY });
  store.decidePayment(pay.id, false);
  assert.deepEqual([store.getDriver(1).plan, store.getDriver(1).planUntil], ["pro", now() + 7 * DAY]);
});

test("xabar vaqtinchalik yetmasa: sovg'a qayta berilmaydi, xabar qayta uriniladi, 3-urinishdan keyin «yetmadi»", () => {
  const { store, advance, now } = setup();
  const { promo } = store.savePromo(base(now() - HOUR, { kind: "gift", giftDays: 7 }));
  const granted = store.claimPromoSend(promo.id, 1);
  store.retryPromoSend(promo.id, 1);
  assert.deepEqual(store.promoUnsent(promo.id), [], "20 soniya o'tmaguncha qayta olinmaydi");
  advance(30_000);
  assert.deepEqual(store.promoUnsent(promo.id), [{ chatId: 1, plan: "pro", until: granted.until }]);
  assert.equal(store.promoUnsentCount(promo.id), 1);
  assert.deepEqual(store.promoPending(promo.id), [2], "belgilangan odam qayta navbatga tushmaydi");
  store.retryPromoSend(promo.id, 1);
  store.retryPromoSend(promo.id, 1);
  assert.equal(store.promoUnsentCount(promo.id), 0);
  assert.equal(store.listPromos()[0].failed, 1);
});

test("sovg'a promokodi (2026-12-12): bir kishiga 30 kun Max — shu zahoti beriladi, qayta ishlamaydi, tugash sanasisiz yaratiladi", () => {
  let time = Date.UTC(2026, 11, 12, 8);
  const store = openStore({ file: ":memory:", now: () => time });
  store.setPlanSettings({ prices: { pro: 49_000, max: 149_000 } });
  for (const id of [1, 2, 3]) store.saveDriver(id, { name: `U${id}` });
  assert.match(store.savePromoCode({ code: "BOSH" }).error, /Sovg'a obuna/);
  const made = store.savePromoCode({ code: "max-dost", giftPlan: "max", giftDays: 30, maxUses: 1, endAt: "", startAt: "" });
  assert.equal(made.ok, true);
  assert.deepEqual([made.code.giftPlan, made.code.giftDays, made.code.endAt, made.code.state], ["max", 30, null, "run"]);
  // Pro'si bor odam: Max alohida sovg'a bo'lib turadi, o'z Pro muddati o'zgarmaydi
  store.db.prepare("UPDATE drivers SET plan = 'pro', plan_until = ? WHERE chat_id = 1").run(time + 10 * 86_400_000);
  const got = store.activatePromoCode(1, "MAX-DOST");
  assert.equal(got.ok, true);
  assert.deepEqual([got.gift.plan, got.gift.until, got.gift.keeps], ["max", time + 30 * 86_400_000, "pro"]);
  assert.equal(store.getDriver(1).plan, "max");
  assert.equal(store.planSettingsFor(1).discount ?? null, null, "sovg'a kodi narxlarni o'zgartirmaydi");
  // Qayta va boshqa odam
  assert.equal(store.activatePromoCode(1, "MAX-DOST").error, "used");
  assert.equal(store.activatePromoCode(2, "MAX-DOST").error, "full");
  // Boshqa (chegirma) kodini yozgandan keyin ham sovg'a kodi qayta ishlamaydi
  store.savePromoCode({ code: "ARZON", prices: { prices: { pro: 29_000 } } });
  assert.equal(store.activatePromoCode(1, "ARZON").ok, true);
  assert.equal(store.activatePromoCode(1, "MAX-DOST").error, "used");
  // Muddatsiz Max'i bor odamga foydasi yo'q — kod sarflanmaydi
  store.savePromoCode({ code: "HAMMA", giftPlan: "max", giftDays: 7 });
  store.db.prepare("UPDATE drivers SET plan = 'max', plan_until = NULL WHERE chat_id = 3").run();
  assert.equal(store.activatePromoCode(3, "HAMMA").error, "useless");
  assert.equal(store.listPromoCodes().find((c) => c.code === "HAMMA").activated, 0);
  // Free odam: obuna o'ziga yoziladi
  assert.equal(store.activatePromoCode(2, "HAMMA").gift.plan, "max");
  assert.equal(store.getDriver(2).plan, "max");
});

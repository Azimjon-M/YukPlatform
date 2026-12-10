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
  assert.deepEqual(first, { plan: "pro", until: now() + 7 * DAY });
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
  assert.deepEqual(store.claimPromoSend(second.id, 1), { plan: "pro", until: now() + 10 * DAY });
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

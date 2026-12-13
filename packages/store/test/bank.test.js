import { test } from "node:test";
import assert from "node:assert/strict";
import { openStore, payApp, pickIncome, receiptTime, tashkentMs } from "../src/index.js";

const MIN = 60_000;
const HOUR = 60 * MIN;

function setup() {
  let time = tashkentMs(2026, 12, 12, 12, 30);
  const now = () => time;
  const store = openStore({ file: ":memory:", now });
  store.setPlanSettings({ prices: { pro: 49_000, max: 149_000 }, week: { pro: 15_000, max: 49_000 } });
  for (const id of [7, 8, 9]) store.saveDriver(id, { name: `U${id}` });
  return { store, now, tick: (ms) => (time += ms) };
}

test("bank: chekdagi vaqt matni va to'lov ilovasi", () => {
  const created = tashkentMs(2026, 12, 12, 12, 30);
  assert.equal(receiptTime("12.12.2026 12:17", created), tashkentMs(2026, 12, 12, 12, 17));
  assert.equal(receiptTime("2026-12-12 12:17:45", created), tashkentMs(2026, 12, 12, 12, 17));
  assert.equal(receiptTime("12:17", created), tashkentMs(2026, 12, 12, 12, 17));
  assert.equal(receiptTime("23:50", created), tashkentMs(2026, 12, 11, 23, 50), "kelajak emas — kechagi kun");
  assert.equal(receiptTime("bugun", created), null);
  assert.equal(payApp("ZOOMRAD P2P VISA2HUM"), "zoomrad");
  assert.equal(payApp("Click"), "click");
  assert.equal(payApp("noma'lum bank"), null);
});

test("bank: mos kirim — summa + vaqt; boshqa ilova, uzoq vaqt, ikki nomzod — mos emas", () => {
  const createdAt = tashkentMs(2026, 12, 12, 12, 30);
  const at = (h, m) => tashkentMs(2026, 12, 12, h, m);
  const pay = (extra) => ({ amount: 49_000, price: 49_000, paidAt: "12:17 12.12.2026", createdAt, app: null, ...extra });
  const a = { id: 1, amount: 49_000, paidAt: at(12, 18), via: "ZOOMRAD P2P VISA2HUM" };
  const far = { id: 2, amount: 49_000, paidAt: at(9, 40), via: "CLICK P2P" };
  assert.equal(pickIncome(pay(), [far, a]).id, 1, "chekdagi vaqtga yaqini");
  assert.equal(pickIncome(pay(), [far]), null, "vaqti 10 daqiqadan uzoq");
  assert.equal(pickIncome(pay({ app: "Click" }), [a]), null, "chek Click'dan, kirim Zoomrad'dan");
  assert.equal(pickIncome(pay({ app: "Zoomrad" }), [a]).id, 1);
  assert.equal(pickIncome(pay({ amount: 49_490 }), [a]).id, 1, "chekda komissiya bilan");
  assert.equal(pickIncome(pay({ amount: 15_000 }), [a]), null, "narxga yetmagan summa");
  assert.equal(pickIncome(pay(), [{ ...a, amount: 15_000 }]), null);
  // Chekda vaqt o'qilmagan: bitta nomzod — mos, ikkita — yo'q
  assert.equal(pickIncome(pay({ paidAt: null }), [a]).id, 1);
  assert.equal(pickIncome(pay({ paidAt: null }), [a, { ...a, id: 3, paidAt: at(12, 5) }]), null);
  assert.equal(pickIncome(pay({ paidAt: null }), [{ ...a, paidAt: at(13, 30) }]), null, "chekdan ancha keyin tushgan pul");
});

test("bank: kirim cheki bilan mos kelsa to'lov o'zi tasdiqlanadi; bir kirim — bitta to'lov", () => {
  const { store, now, tick } = setup();
  const paidAt = tashkentMs(2026, 12, 12, 12, 17);
  // Chek shubhali ko'ringan (sure: false) → asked; bank kirimi kelgach — tasdiqlanadi va obuna yoqiladi
  const asked = store.claimPayment({ chatId: 7, plan: "pro", amount: 49_000, sure: false, paidAt: "12:17 12.12.2026", app: "Zoomrad" }).payment;
  assert.equal(asked.status, "asked");
  assert.deepEqual(store.matchBankIncomes(), [], "kirim hali yo'q — hech narsa o'zgarmaydi");
  assert.equal(store.addBankIncome({ msgId: 100, amount: 49_000, paidAt, via: "ZOOMRAD P2P VISA2HUM" }), true);
  assert.equal(store.addBankIncome({ msgId: 100, amount: 49_000, paidAt, via: "ZOOMRAD P2P VISA2HUM" }), false, "shu xabar ikkinchi marta yozilmaydi");
  const [done] = store.matchBankIncomes();
  assert.deepEqual([done.id, done.status, done.payApp], [asked.id, "confirmed", "Zoomrad"]);
  assert.equal(store.bankIncome(done.bankIncome).paymentId, asked.id);
  assert.deepEqual([store.getDriver(7).plan, store.getDriver(7).planUntil], ["pro", now() + 30 * 24 * HOUR]);
  // Boshqa odam xuddi shu chekni (yoki soxtasini) yubordi: kirim band — tasdiqlanmaydi
  tick(5 * MIN);
  const fake = store.claimPayment({ chatId: 8, plan: "pro", amount: 49_000, sure: true, paidAt: "12:17 12.12.2026" }).payment;
  assert.deepEqual(store.matchBankIncomes(), []);
  assert.equal(store.listPayments({ status: "open" }).some((p) => p.id === fake.id), true);
  // Held to'lov: kirim keyin keldi — tasdiqlanadi, muddat ikki marta qo'shilmaydi
  const held = store.claimPayment({ chatId: 9, plan: "pro", amount: 15_000, sure: true, paidAt: "12:33" }).payment;
  assert.equal(held.status, "held");
  const until = store.getDriver(9).planUntil;
  store.addBankIncome({ msgId: 101, amount: 15_000, paidAt: tashkentMs(2026, 12, 12, 12, 34), via: "CLICK P2P" });
  assert.deepEqual(store.matchBankIncomes().map((p) => [p.id, p.status]), [[held.id, "confirmed"]]);
  assert.equal(store.getDriver(9).planUntil, until);
  assert.equal(store.bankSeenSince(now() - HOUR), true);
});

test("bank + ishonchli chek: qo'lda tasdiqlangan to'lovning kirimi band bo'ladi; takror chek o'zi tasdiqlanmaydi", () => {
  const { store, tick } = setup();
  // 1) Avto-yoqish o'chiq: ishonchli chek ham asked; egasi kirim kelishidan oldin qo'lda tasdiqladi
  store.setPlanSettings({ autoGrant: false });
  const first = store.claimPayment({ chatId: 7, plan: "pro", amount: 49_000, sure: true, paidAt: "12:17 12.12.2026", txn: "T-1" }).payment;
  assert.equal(first.status, "asked");
  store.addBankIncome({ msgId: 200, amount: 49_000, paidAt: tashkentMs(2026, 12, 12, 12, 17), via: "CLICK P2P" });
  assert.equal(store.decidePayment(first.id, true).status, "confirmed");
  assert.equal(store.getPayment(first.id).bankIncome ?? null, null, "qo'lda tasdiqlangan — «bank tasdiqladi» deb yozilmaydi");
  // Shu summa va vaqt yozilgan boshqa chek: kirim band — o'zi tasdiqlanmaydi
  tick(2 * MIN);
  const copy = store.claimPayment({ chatId: 8, plan: "pro", amount: 49_000, sure: true, paidAt: "12:17 12.12.2026" }).payment;
  assert.deepEqual(store.matchBankIncomes(), []);
  assert.equal(store.getPayment(copy.id).status, "asked");
  assert.equal(store.getDriver(8).plan, "free");

  // 2) Takror chek (tranzaksiya raqami avval ishlatilgan): bo'sh kirim bo'lsa ham o'zi tasdiqlanmaydi
  store.setPlanSettings({ autoGrant: true });
  const again = store.claimPayment({ chatId: 9, plan: "pro", amount: 15_000, sure: true, paidAt: "12:31", txn: "T-1" }).payment;
  assert.deepEqual([again.status, again.dupOf], ["asked", first.id]);
  store.addBankIncome({ msgId: 201, amount: 15_000, paidAt: tashkentMs(2026, 12, 12, 12, 31), via: "CLICK P2P" });
  assert.deepEqual(store.matchBankIncomes(), []);
  assert.equal(store.getDriver(9).plan, "free");
  // Egasi rad etsa — kirim bo'sh qoladi (haqiqiy to'lovchi chekini kutadi)
  store.decidePayment(again.id, false, "takror chek");
  assert.equal(store.bankIncome(2).paymentId, null);
});

test("bank + ishonchli chek: avto-yoqilgan (held) to'lov bank bilan tasdiqlansa muddati o'tib bekor bo'lmaydi", () => {
  const { store, tick } = setup();
  store.setPlanSettings({ autoGrant: true, holdHours: 24 });
  const held = store.claimPayment({ chatId: 7, plan: "max", amount: 149_000, sure: true, paidAt: "12:29 12.12.2026" }).payment;
  assert.equal(held.status, "held");
  store.addBankIncome({ msgId: 300, amount: 149_000, paidAt: tashkentMs(2026, 12, 12, 12, 29), via: "PAYME" });
  assert.equal(store.matchBankIncomes()[0].status, "confirmed");
  tick(25 * HOUR);
  assert.deepEqual(store.lapsePayments(), []);
  assert.equal(store.getDriver(7).plan, "max");
  // Kirim kelmagan held to'lov esa muddatida bekor bo'ladi, keyin kelgan kirim uni o'zi qaytarmaydi (egasi hal qiladi)
  const lone = store.claimPayment({ chatId: 8, plan: "pro", amount: 49_000, sure: true, paidAt: "13:30 13.12.2026" }).payment;
  tick(25 * HOUR);
  assert.deepEqual(store.lapsePayments().map((p) => p.id), [lone.id]);
  assert.equal(store.getDriver(8).plan, "free");
});

test("bank xavfsizligi (2026-12-12): bitta kirimga ikki chek — hech biri o'zi tasdiqlanmaydi; shubhali yulduzcha cheki va rad etilgan odam — faqat egasi", () => {
  const { store, tick } = setup();
  store.setStarSettings({ cash: { price: 1500 } });
  for (const id of [7, 8, 9]) store.saveDriver(id, { phone: `+99890222000${id}` });
  // 1) Ikki odam bir xil summa va vaqt yozilgan chek yubordi, kirim esa bitta
  const a = store.claimPayment({ chatId: 7, plan: "pro", amount: 15_000, sure: true, paidAt: "12:20 12.12.2026" }).payment;
  const b = store.claimStarPayment({ chatId: 8, amount: 15_000, sure: true, paidAt: "12:21 12.12.2026" }).payment;
  store.addBankIncome({ msgId: 400, amount: 15_000, paidAt: tashkentMs(2026, 12, 12, 12, 20), via: "CLICK" });
  assert.deepEqual(store.matchBankIncomes(), []);
  // Egasi birini rad etdi — ikkinchisi endi yagona da'vogar: o'zi tasdiqlanadi
  store.decidePayment(b.id, false, "pul tushmagan");
  assert.deepEqual(store.matchBankIncomes().map((p) => p.id), [a.id]);
  // 2) Rad etilgan odamning keyingi cheki — kirim mos kelsa ham o'zi tasdiqlanmaydi
  tick(20 * MIN);
  const again = store.claimStarPayment({ chatId: 8, amount: 45_000, sure: true, paidAt: "12:49 12.12.2026" }).payment;
  store.addBankIncome({ msgId: 401, amount: 45_000, paidAt: tashkentMs(2026, 12, 12, 12, 49), via: "CLICK" });
  assert.deepEqual(store.matchBankIncomes(), []);
  store.decidePayment(again.id, true);
  assert.equal(store.starBalance(8), 30);
  // 3) Yordamchi shubhali degan yulduzcha cheki — faqat egasi
  const unsure = store.claimStarPayment({ chatId: 9, amount: 150_000, sure: false, paidAt: "12:50 12.12.2026" }).payment;
  store.addBankIncome({ msgId: 402, amount: 150_000, paidAt: tashkentMs(2026, 12, 12, 12, 50), via: "PAYME" });
  assert.deepEqual(store.matchBankIncomes(), []);
  assert.equal(store.getPayment(unsure.id).status, "asked");
  assert.equal(store.starBalance(9), 0);
});

test("nostandart summa (2026-12-13): ortiqcha yoki kam to'lov o'zi tasdiqlanmaydi — egasi hal qiladi; komissiyali chek — tasdiqlanadi", () => {
  const { store } = setup();
  const paidAt = tashkentMs(2026, 12, 12, 12, 17);
  // 49 ming o'rniga 50 ming: ishonchli chek bo'lsa ham darhol yoqilmaydi, bank kirimi (50 ming) bilan ham tasdiqlanmaydi
  const over = store.claimPayment({ chatId: 7, plan: "pro", amount: 50_000, sure: true, paidAt: "12:17 12.12.2026" }).payment;
  assert.deepEqual([over.status, over.price, over.over, over.short], ["asked", 49_000, 1_000, 0]);
  store.addBankIncome({ msgId: 200, amount: 50_000, paidAt, via: "CLICK P2P" });
  assert.deepEqual(store.matchBankIncomes(), []);
  assert.equal(store.getDriver(7).plan ?? "free", "free");
  // Egasi tasdiqlaydi — obuna yoqiladi, kirim band bo'ladi (boshqa chekka o'tmaydi)
  const done = store.decidePayment(over.id, true, null);
  assert.deepEqual([done.status, done.over, store.getDriver(7).plan], ["confirmed", 1_000, "pro"]);
  // Kam to'lov: short ko'rsatiladi, o'zi tasdiqlanmaydi
  const less = store.claimPayment({ chatId: 8, plan: "max", amount: 40_000, sure: true, paidAt: "12:20 12.12.2026", period: "week" }).payment;
  assert.deepEqual([less.status, less.price, less.over, less.short], ["asked", 49_000, 0, 9_000]);
  store.addBankIncome({ msgId: 201, amount: 40_000, paidAt: tashkentMs(2026, 12, 12, 12, 20), via: "CLICK P2P" });
  assert.deepEqual(store.matchBankIncomes(), []);
  // Chekda komissiya bilan 15 150, kartaga aynan narx (15 000) tushgan — bu nostandart emas, o'zi tasdiqlanadi
  const fee = store.claimPayment({ chatId: 9, plan: "pro", amount: 15_150, sure: false, paidAt: "12:25 12.12.2026" }).payment;
  store.addBankIncome({ msgId: 202, amount: 15_000, paidAt: tashkentMs(2026, 12, 12, 12, 25), via: "CLICK P2P" });
  assert.deepEqual(store.matchBankIncomes().map((p) => [p.id, p.status]), [[fee.id, "confirmed"]]);
});

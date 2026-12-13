// Obuna muddati va to'lovlar (2026-11-27, Azimjon: «obunani tanlab pulni Click qilib chek tashlasa — tekshirib, yoki tekshira
// olmasa mendan so'rab, akkauntiga obunani beradigan qilish kerak … mendan tasdiqni kutmay obunani berib, meni ogohlantirsa,
// men tasdiqlasam obuna bekor bo'lmasligi»).
//
// drivers.plan_until — obuna qachongacha (ms; NULL — muddatsiz: boshqaruv markazidan qo'lda berilgan). Muddati o'tgan obuna
// o'qilganda Free deb ko'rinadi (index.js driverRow / admin.js listDrivers — effectivePlan).
//
// payments — foydalanuvchi yuborgan to'lov cheki (yordamchi akkaunt «Sarvar» qabul qiladi, apps/collector opsResponder.js):
//   held      — chek ishonchli ko'rindi: obuna DARHOL yoqildi, lekin egasi hold_until gacha tasdiqlashi kerak;
//   asked     — chekni tekshirib bo'lmadi (yoki bu odam avval rad etilgan): obuna berilmadi, egasidan so'raldi;
//   confirmed — egasi tasdiqladi (asked bo'lsa — obuna shu paytda yoqiladi; held bo'lsa — o'zgarishsiz qoladi);
//   rejected  — egasi rad etdi (held bo'lsa — avvalgi obunasi qaytariladi);
//   lapsed    — held, lekin egasi muddatida tasdiqlamadi — avvalgi obunasi qaytarildi (egasi keyin ham tasdiqlashi mumkin).
// notified — oxirgi aytilgan holat (yordamchi foydalanuvchiga va egasiga yozadi; ikki marta yozmaslik uchun).
import { PLAN_FEATURES_MAX, PLAN_FEATURE_LEN } from "@yuk/shared";
import { starsForCash } from "./stars.js";
import { activeDiscount, applyDiscount, userCodeDiscount } from "./promos.js";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const SETTINGS_KEY = "plan_settings";
export const PAID_PLANS = ["pro", "max"];
export const PAYMENT_OPEN = ["held", "asked"];

// Narx va to'lov sozlamalari (boshqaruv markazi «Haydovchilar» → «💳 Obuna va to'lov»). prices 0 — hali belgilanmagan
// autoGrant — ishonchli chekda obuna darhol yoqilsinmi (true), yoki har doim avval egasi tasdiqlasinmi (false; Azimjon,
// 2026-11-27: «pul tushmagan bo'lsa-yu chek haqiqiy deb obuna taqdim etishidan cho'chiyapman»)
// prices — oylik (days kunga), week — haftalik (WEEK_DAYS kunga; 2026-11-27, Azimjon: «Haftalik obunalar ham kerak»); 0 — yo'q
// year — yillik (YEAR_DAYS kunga; 2026-12-12, Azimjon: «obunani 3 xil: haftalik, oylik va yillik variantlari kerak»); 0 — yo'q
export const WEEK_DAYS = 7;
export const YEAR_DAYS = 365;
// Muddat → sozlamadagi narx guruhi (prices — oylik)
export const PERIOD_GROUP = { week: "week", month: "prices", year: "year" };
export const DEFAULT_PLAN_SETTINGS = { prices: { pro: 0, max: 0 }, week: { pro: 0, max: 0 }, year: { pro: 0, max: 0 }, days: 30, payInfo: "", holdHours: 48, autoGrant: true, features: { free: [], pro: [], max: [] } };

// Shu obunaning sotiladigan muddatlari: [{ period: "week" | "month" | "year", price, days }] (narxi belgilanganlari, arzonidan)
export function planOffers(settings, plan) {
  return [
    { period: "week", price: settings?.week?.[plan] || 0, days: WEEK_DAYS },
    { period: "month", price: settings?.prices?.[plan] || 0, days: settings?.days ?? DEFAULT_PLAN_SETTINGS.days },
    { period: "year", price: settings?.year?.[plan] || 0, days: YEAR_DAYS },
  ].filter((o) => o.price > 0);
}

// To'langan summa va aytilgan muddatga qarab taklif: summa yetadigan eng uzun muddat (oylikka yetsa — oy, «haftalik» degan
// bo'lsa ham); hech biriga yetmasa — aytilgan muddat (yoki eng arzoni): narx shu bo'yicha ko'rsatiladi, egasi hal qiladi
export function pickOffer(settings, plan, { amount = null, period = null } = {}) {
  const offers = planOffers(settings, plan);
  if (!offers.length) return null;
  const affordable = amount != null ? offers.filter((o) => amount >= o.price) : [];
  if (affordable.length) return affordable.at(-1);
  return offers.find((o) => o.period === period) ?? offers[0];
}

export function cleanPlanSettings(input = {}) {
  const num = (value, fallback, min, max) => {
    const n = Math.round(Number(value));
    return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
  };
  return {
    prices: { pro: num(input.prices?.pro, 0, 0, 1e9), max: num(input.prices?.max, 0, 0, 1e9) },
    week: { pro: num(input.week?.pro, 0, 0, 1e9), max: num(input.week?.max, 0, 0, 1e9) },
    // Max yillik sotilmaydi (2026-12-12, Azimjon: «Max yillik obunasi yo'q bo'ladi, juda katta minusga kirayapmiz») — doim 0
    year: { pro: num(input.year?.pro, 0, 0, 1e9), max: 0 },
    days: num(input.days, DEFAULT_PLAN_SETTINGS.days, 1, 366),
    payInfo: String(input.payInfo ?? "").trim().slice(0, 500),
    holdHours: num(input.holdHours, DEFAULT_PLAN_SETTINGS.holdHours, 1, 24 * 14),
    autoGrant: input.autoGrant !== false,
    features: cleanFeatures(input.features),
  };
}

// Saytdagi tarif tavsiflari: { free, pro, max } — har biri satrlar ro'yxati; bo'sh ro'yxat = standart matn (@yuk/shared)
function cleanFeatures(input) {
  const lines = (value) =>
    (Array.isArray(value) ? value : String(value ?? "").split("\n"))
      .map((line) => String(line ?? "").replace(/\s+/g, " ").trim().slice(0, PLAN_FEATURE_LEN))
      .filter(Boolean)
      .slice(0, PLAN_FEATURES_MAX);
  return { free: lines(input?.free), pro: lines(input?.pro), max: lines(input?.max) };
}

export const PLAN_RANK = { free: 0, pro: 1, max: 2 };
// O'z (pulli / qo'lda berilgan) obunasi. Muddati o'tgan bo'lsa — Free
export const paidPlan = (row, time) => (row.plan && row.plan !== "free" && row.plan_until != null && row.plan_until <= time ? "free" : (row.plan ?? "free"));
// Sovg'a obuna (Chegirmalar → sovg'a, promos.js claimPromoSend): O'Z obunasidan ALOHIDA turadi — drivers.gift_plan /
// gift_until. O'z obunasiga (plan / plan_until) tegmaydi: Pro'si bor odamga Max sovg'a qilinsa, sovg'a tugaguncha Max,
// keyin o'z Pro'si o'z muddati bilan davom etadi (egasi: «Pro muddati turversin, sovg'alar alohida bo'lsin»)
export const activeGift = (row, time) => (PLAN_RANK[row.gift_plan] > 0 && row.gift_until != null && row.gift_until > time ? { plan: row.gift_plan, until: row.gift_until } : null);
// Amaldagi obuna: o'ziniki va sovg'adan kattasi. Qatorda gift_* ustunlari bo'lmasa (SELECT plan, plan_until) — faqat o'ziniki
export const effectivePlan = (row, time) => {
  const own = paidPlan(row, time);
  const gift = activeGift(row, time);
  return gift && PLAN_RANK[gift.plan] > PLAN_RANK[own] ? gift.plan : own;
};
// Ko'rsatish uchun: { plan, planUntil, planDays, paidPlan, paidUntil, gift, next } — gift faqat amaldagi obuna sovg'a bo'lganda;
// next — navbatda kutayotgan kichikroq obuna (stackPlan): { plan, until } | null
export const planView = (row, time) => {
  const own = paidPlan(row, time);
  const paidUntil = own === "free" ? null : (row.plan_until ?? null);
  const gift = activeGift(row, time);
  if (gift && PLAN_RANK[gift.plan] > PLAN_RANK[own]) {
    const next = own !== "free" && (paidUntil == null || paidUntil > gift.until) ? { plan: own, until: paidUntil } : null;
    return { plan: gift.plan, planUntil: gift.until, planDays: null, paidPlan: own, paidUntil, gift, next };
  }
  const next = gift && own !== "free" && paidUntil != null && PLAN_RANK[gift.plan] < PLAN_RANK[own] && gift.until > paidUntil ? { plan: gift.plan, until: gift.until } : null;
  return { plan: own, planUntil: paidUntil, planDays: own === "free" || row.plan_until == null ? null : (row.plan_days ?? null), paidPlan: own, paidUntil, gift: null, next };
};

// OBUNALAR NAVBATI (Azimjon, 2026-12-13: «Pro va Max birga bo'lsa qanday bo'ladi?» → «ikkalasini ham qil»). Odamda ikkita
// «uya» bor: o'ziniki (plan / plan_until) va ikkinchisi (gift_plan / gift_until). Qoidalar — hamma yo'l uchun bitta
// (yulduz, sovg'a kodi, naqd to'lov, aksiya sovg'asi):
//   • bir xil obuna — muddatiga qo'shiladi (3 × 30 kun = 90 kun, uzluksiz);
//   • kattasi (Max) doim birinchi ishlaydi; kichigi (Pro) o'chmaydi va KUNLARI O'TMAYDI — Max tugagach davom etadi.
//     Buning uchun kichik obunaning tugash sanasi katta obunaga qo'shilgan kunlar qadar suriladi;
//   • kattasi ishlab turganda kichigi olinsa — rad etilmaydi, navbatga qo'yiladi (kattasidan keyin boshlanadi);
//   • muddatsiz obuna ustiga o'shani yoki kichigini qo'shib bo'lmaydi ("forever" / "higher").
// row — { plan, plan_until, gift_plan, gift_until }. → { plan, planUntil, giftPlan, giftUntil, until, slot, startsAt } | { error }
// (until — olingan obunaning tugashi; startsAt — u qachon ishlay boshlaydi: hozir yoki kattasi tugagach)
export function stackPlan(row, want, days, time) {
  const add = days * DAY;
  let own = paidPlan(row, time);
  let ownUntil = own === "free" ? null : (row.plan_until ?? null); // own !== "free" va null — muddatsiz
  let gift = activeGift(row, time);
  // Ikkala uyada bir xil obuna (eski yozuvlar) — bittaga birlashtiriladi
  if (gift && gift.plan === own) {
    if (ownUntil != null) ownUntil = Math.max(ownUntil, gift.until);
    gift = null;
  }
  const done = (until, slot) => ({ plan: own, planUntil: own === "free" ? null : ownUntil, giftPlan: gift?.plan ?? null, giftUntil: gift?.until ?? null, until, slot, startsAt: Math.max(time, until - add) });
  if (own === want) {
    if (ownUntil == null) return { error: "forever" };
    if (gift && PLAN_RANK[gift.plan] > PLAN_RANK[want]) ownUntil = Math.max(ownUntil, gift.until) + add; // kattasi ikkinchi uyada — undan keyin
    else {
      ownUntil = Math.max(ownUntil, time) + add;
      if (gift) gift = { plan: gift.plan, until: gift.until + add }; // navbatdagi kichigi suriladi
    }
    return done(ownUntil, "own");
  }
  if (gift?.plan === want) {
    if (PLAN_RANK[own] > PLAN_RANK[want]) {
      if (ownUntil == null) return { error: "higher" };
      gift = { plan: want, until: Math.max(gift.until, ownUntil) + add };
    } else {
      gift = { plan: want, until: Math.max(gift.until, time) + add };
      if (own !== "free" && ownUntil != null) ownUntil += add; // o'z (kichik) obunasi kutadi
    }
    return done(gift.until, "gift");
  }
  if (own === "free") {
    own = want;
    if (gift && PLAN_RANK[gift.plan] > PLAN_RANK[want]) ownUntil = gift.until + add;
    else {
      ownUntil = time + add;
      if (gift) gift = { plan: gift.plan, until: gift.until + add };
    }
    return done(ownUntil, "own");
  }
  if (gift) return { error: "higher" }; // uchinchi xil obuna uchun joy yo'q (hozir faqat Pro va Max bor — bo'lmaydi)
  if (PLAN_RANK[own] > PLAN_RANK[want]) {
    if (ownUntil == null) return { error: "higher" };
    gift = { plan: want, until: ownUntil + add };
  } else {
    gift = { plan: want, until: time + add };
    if (ownUntil != null) ownUntil += add;
  }
  return done(gift.until, "gift");
}
// stackPlan natijasini bazaga yozish (plan_days — faqat o'z uyasiga yangi muddat yozilganda)
export function applyStack(db, chatId, s, days, time) {
  db.prepare("UPDATE drivers SET plan = ?, plan_until = ?, gift_plan = ?, gift_until = ?, updated_at = ? WHERE chat_id = ?").run(s.plan, s.planUntil, s.giftPlan, s.giftUntil, time, chatId);
  if (s.slot === "own") db.prepare("UPDATE drivers SET plan_days = ? WHERE chat_id = ?").run(days, chatId);
}

export function migratePlans(db) {
  const columns = db.prepare("PRAGMA table_info(drivers)").all().map((c) => c.name);
  if (!columns.includes("plan_until")) db.exec("ALTER TABLE drivers ADD COLUMN plan_until INTEGER");
  if (!columns.includes("plan_days")) db.exec("ALTER TABLE drivers ADD COLUMN plan_days INTEGER");
  if (!columns.includes("gift_plan")) db.exec("ALTER TABLE drivers ADD COLUMN gift_plan TEXT");
  if (!columns.includes("gift_until")) db.exec("ALTER TABLE drivers ADD COLUMN gift_until INTEGER");
  db.exec(`CREATE TABLE IF NOT EXISTS payments (
    id INTEGER PRIMARY KEY,
    chat_id INTEGER NOT NULL,
    plan TEXT NOT NULL,
    days INTEGER NOT NULL,
    amount INTEGER,                    -- chekdagi summa (so'm), o'qib bo'lmasa NULL
    price INTEGER,                     -- o'sha paytdagi narx
    status TEXT NOT NULL,              -- held | asked | confirmed | rejected | lapsed
    receipt TEXT,                      -- chek fayli (apps/collector/receipts/…)
    note TEXT,                         -- yordamchining izohi (chekda nimani ko'rdi)
    reason TEXT,                       -- egasining sababi (rad etganda)
    txn TEXT,                          -- chekdagi tranzaksiya raqami (bir chek ikki marta ishlatilmasin)
    paid_at TEXT,                      -- chekdagi sana-vaqt (matn: egasi bank hisobidan shu vaqtni qidiradi)
    prev_plan TEXT, prev_until INTEGER,-- held: rad etilsa yoki muddat o'tsa shu qaytariladi
    hold_until INTEGER,
    created_at INTEGER NOT NULL,
    decided_at INTEGER,
    notified TEXT
  )`);
  db.exec("CREATE INDEX IF NOT EXISTS payments_chat ON payments (chat_id, created_at)");
  const pay = db.prepare("PRAGMA table_info(payments)").all().map((c) => c.name);
  if (!pay.includes("txn")) db.exec("ALTER TABLE payments ADD COLUMN txn TEXT");
  if (!pay.includes("paid_at")) db.exec("ALTER TABLE payments ADD COLUMN paid_at TEXT");
  if (!pay.includes("sure")) db.exec("ALTER TABLE payments ADD COLUMN sure INTEGER"); // yordamchi chekni ishonchli dedimi (1 / 0; eski qatorlarda NULL)
  if (!pay.includes("stars")) db.exec("ALTER TABLE payments ADD COLUMN stars INTEGER"); // yulduz xaridi (plan = 'stars'); NULL — obuna to'lovi
  if (!pay.includes("promo_code")) db.exec("ALTER TABLE payments ADD COLUMN promo_code TEXT"); // shu kod narxi bilan to'langan
  // held to'lov rad etilsa ikkinchi uya (gift_*) ham qaytariladi — stackPlan uni ham o'zgartiradi. prev_gift_saved = 1 — saqlangan
  for (const [col, type] of [["prev_gift_plan", "TEXT"], ["prev_gift_until", "INTEGER"], ["prev_gift_saved", "INTEGER"]])
    if (!pay.includes(col)) db.exec(`ALTER TABLE payments ADD COLUMN ${col} ${type}`);
  // Avvaldan berilgan muddatli obunalar (plan_days ustuni bo'lmagan): oxirgi tasdiqlangan / held to'lov kunini yozish
  db.exec(`UPDATE drivers SET plan_days = (
    SELECT p.days FROM payments p
    WHERE p.chat_id = drivers.chat_id AND p.plan = drivers.plan AND p.status IN ('held', 'confirmed')
    ORDER BY p.id DESC LIMIT 1
  ) WHERE plan != 'free' AND plan_until IS NOT NULL AND plan_days IS NULL`);
}

const paymentRow = (row) =>
  row && {
    id: row.id,
    chatId: row.chat_id,
    plan: row.plan,
    days: row.days,
    amount: row.amount ?? null,
    price: row.price ?? null,
    // Nostandart summa: narxdan shuncha ko'p (over — qaytarish kerak) yoki kam (short) to'langan; aniq bo'lsa ikkalasi 0
    over: row.amount != null && row.price && row.amount > row.price ? row.amount - row.price : 0,
    short: row.amount != null && row.price && row.amount < row.price ? row.price - row.amount : 0,
    status: row.status,
    receipt: row.receipt ?? null,
    note: row.note ?? null,
    reason: row.reason ?? null,
    txn: row.txn ?? null,
    paidAt: row.paid_at ?? null,
    stars: row.stars ?? null, // yulduz xaridi: nechta (obuna to'lovida null)
    promoCode: row.promo_code ?? null,
    bankIncome: row.bank_income ?? null, // shu bank kirimi bilan o'zi tasdiqlangan (bank.js)
    payApp: row.pay_app ?? null, // chekdagi to'lov ilovasi (Sarvar o'qigan)
    dupOf: row.dup_of ?? null, // shu tranzaksiya raqami avval ishlatilgan to'lov (claimPayment natijasida)
    holdUntil: row.hold_until ?? null,
    createdAt: row.created_at,
    decidedAt: row.decided_at ?? null,
    notified: row.notified ?? null,
    name: row.name ?? null, // listPayments: foydalanuvchi ismi / username
    username: row.username ?? null,
  };

export function createPlanQueries(db, now) {
  const get = (id) => paymentRow(db.prepare("SELECT p.*, d.name, d.username FROM payments p LEFT JOIN drivers d ON d.chat_id = p.chat_id WHERE p.id = ?").get(id));
  const setPlan = (chatId, plan, until, days = null) =>
    db
      .prepare("UPDATE drivers SET plan = ?, plan_until = ?, plan_days = ?, updated_at = ? WHERE chat_id = ?")
      .run(plan, until, plan === "free" || until == null ? null : (days ?? null), now(), chatId);
  // To'langan obunani berish — navbat qoidasi bilan (stackPlan): mavjud obuna o'chmaydi. Muddatsiz obunasi bor — tegilmaydi
  const grantPaid = (chatId, user, plan, days, time) => {
    const s = stackPlan(user, plan, days, time);
    if (!s.error) applyStack(db, chatId, s, days, time);
    return s;
  };
  // held to'lov rad etildi / muddati o'tdi: to'lovdan oldingi holat qaytariladi (ikkala uya)
  const restorePaid = (p) => {
    setPlan(p.chat_id, p.prev_plan ?? "free", p.prev_until ?? null);
    if (p.prev_gift_saved) db.prepare("UPDATE drivers SET gift_plan = ?, gift_until = ? WHERE chat_id = ?").run(p.prev_gift_plan ?? null, p.prev_gift_until ?? null, p.chat_id);
  };
  // Odatdagi (egasi belgilagan) narxlar
  const base = () => {
    try {
      return cleanPlanSettings(JSON.parse(db.prepare("SELECT value FROM settings WHERE key = ?").get(SETTINGS_KEY)?.value ?? "{}"));
    } catch {
      return cleanPlanSettings();
    }
  };
  // Amaldagi narxlar: hozir chegirma (promos.js) bo'lsa — arzonlashgan narx + discount: { title, until, base }.
  // Sayt, Mini App, yordamchi va claimPayment shuni o'qiydi — chegirma paytida hammasi bir xil narxni ko'radi
  const settings = () => applyDiscount(base(), activeDiscount(db, now()));
  // Shu odam uchun: umumiy chegirma ustiga o'zining faol promokodi (bo'lsa; discount.code — kod nomi)
  const settingsFor = (chatId) => applyDiscount(settings(), userCodeDiscount(db, chatId, now()));

  return {
    planSettings: settings,
    planSettingsBase: base, // boshqaruv markazidagi tahrir va chegirmani tekshirish uchun
    planSettingsFor: settingsFor, // yordamchi akkaunt shu odamga aytadigan va chekida qabul qilinadigan narxlar
    setPlanSettings(input) {
      const value = cleanPlanSettings({ ...base(), ...input, prices: { ...base().prices, ...(input?.prices ?? {}) }, week: { ...base().week, ...(input?.week ?? {}) }, year: { ...base().year, ...(input?.year ?? {}) }, features: { ...base().features, ...(input?.features ?? {}) } });
      db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)").run(SETTINGS_KEY, JSON.stringify(value));
      return value;
    },

    getPayment: get,
    // status: "open" (held + asked) | aniq holat | berilmasa — hammasi; eng yangisi birinchi
    listPayments({ status = null, chatId = null, limit = 50 } = {}) {
      const where = [];
      const params = [];
      if (status === "open") where.push("p.status IN ('held', 'asked')");
      else if (status) (where.push("p.status = ?"), params.push(status));
      if (chatId != null) (where.push("p.chat_id = ?"), params.push(chatId));
      return db
        .prepare(`SELECT p.*, d.name, d.username FROM payments p LEFT JOIN drivers d ON d.chat_id = p.chat_id ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY p.id DESC LIMIT ?`)
        .all(...params, limit)
        .map(paymentRow);
    },

    // Chek keldi. sure — yordamchi chekni ishonchli deb topdi (summa yetarli, yangi, to'g'ri qabul qiluvchi).
    // → { ok: true, payment } yoki { ok: false, error: "no_user" | "plan" | "open" (ochiq so'rovi bor; payment — o'shasi) }.
    // Darhol yoqish (held) faqat: sure, narx belgilangan va summa ≥ narx, bu odamning oxirgi 30 kunda rad etilgan / muddati
    // o'tgan cheki yo'q. Aks holda — asked (egasi hal qiladi). Obuna muddati: hozirgisi shu obuna va hali tugamagan bo'lsa —
    // uning ustiga qo'shiladi (uzaytirish)
    // txn — chekdagi tranzaksiya raqami: avval (rad etilmagan) to'lovda ishlatilgan bo'lsa — darhol yoqilmaydi, dupOf qaytadi
    // period — foydalanuvchi aytgan muddat ("week" | "month" | "year" | null): haqiqiy muddat summaga qarab tanlanadi (pickOffer)
    claimPayment({ chatId, plan, amount = null, receipt = null, note = null, sure = false, txn = null, paidAt = null, period = null, app = null }) {
      if (!PAID_PLANS.includes(plan)) return { ok: false, error: "plan" };
      const user = db.prepare("SELECT chat_id, plan, plan_until, gift_plan, gift_until FROM drivers WHERE chat_id = ?").get(chatId);
      if (!user) return { ok: false, error: "no_user" };
      const open = db.prepare("SELECT id FROM payments WHERE chat_id = ? AND status IN ('held', 'asked') ORDER BY id DESC").get(chatId);
      if (open) return { ok: false, error: "open", payment: get(open.id) };
      const time = now();
      const current = settingsFor(chatId);
      const { holdHours, autoGrant } = current;
      const paid = Number.isFinite(Number(amount)) && Number(amount) > 0 ? Math.round(Number(amount)) : null;
      const offer = pickOffer(current, plan, { amount: paid, period });
      const price = offer?.price ?? null;
      const days = offer?.days ?? current.days;
      const bad = db.prepare("SELECT 1 FROM payments WHERE chat_id = ? AND status IN ('rejected', 'lapsed') AND created_at > ?").get(chatId, time - 30 * DAY);
      const code = txn ? String(txn).replace(/\s+/g, "").slice(0, 60) || null : null;
      const dup = code ? db.prepare("SELECT id FROM payments WHERE txn = ? AND status <> 'rejected' ORDER BY id LIMIT 1").get(code) : null;
      const held = autoGrant && Boolean(sure) && price != null && paid != null && paid === price && !bad && !dup; // aynan narx: ortiqcha/kam summa — faqat egasi (2026-12-13)
      const id = db
        .prepare(
          `INSERT INTO payments (chat_id, plan, days, amount, price, status, receipt, note, prev_plan, prev_until, hold_until, created_at, txn, paid_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(chatId, plan, days, paid, price, held ? "held" : "asked", receipt, note ? String(note).slice(0, 500) : null, user.plan ?? "free", user.plan_until ?? null, held ? time + holdHours * HOUR : null, time, code, paidAt ? String(paidAt).slice(0, 40) : null)
        .lastInsertRowid;
      if (app) db.prepare("UPDATE payments SET pay_app = ? WHERE id = ?").run(String(app).slice(0, 40), Number(id));
      db.prepare("UPDATE payments SET sure = ? WHERE id = ?").run(sure ? 1 : 0, Number(id));
      db.prepare("UPDATE payments SET prev_gift_plan = ?, prev_gift_until = ?, prev_gift_saved = 1 WHERE id = ?").run(user.gift_plan ?? null, user.gift_until ?? null, Number(id));
      if (held) grantPaid(chatId, user, plan, days, time);
      // Promokod: shu to'lov kodsiz narxga yetmagan-u kod narxiga yetgan bo'lsa — kod shu to'lovga «ishlatildi»
      // (to'lov rad etilsa yoki muddati o'tsa, kod yana ishlaydi — promos.js CODE_SPENT_SQL)
      const codeName = current.discount?.code ?? null;
      if (codeName && offer && paid != null && paid >= offer.price) {
        const group = PERIOD_GROUP[offer.period] ?? "prices";
        const plain = settings()[group]?.[plan] || 0;
        if (plain > offer.price && paid < plain) {
          db.prepare("UPDATE payments SET promo_code = ? WHERE id = ?").run(codeName, Number(id));
          this.markPromoCodePaid?.(chatId, codeName, Number(id));
        }
      }
      return { ok: true, payment: { ...get(Number(id)), dupOf: dup?.id ?? null } };
    },

    // Yulduz xaridi (stars.js; 2026-12-12). Obunadan farqi: yulduz HECH QACHON oldindan berilmaydi (held yo'q) —
    // u darhol sarflanishi yoki sovg'a qilinishi mumkin, qaytarib bo'lmaydi; faqat to'lov tasdiqlanganda (egasi yoki bank
    // kirimi — bank.js) tushadi. Faqat paketlar sotiladi (10 / 30 / 100): summa yetadigan eng katta paket (starsForCash); eng kichigiga yetmasa ham so'rov
    // yoziladi (egasi hal qiladi), lekin bank uni o'zi tasdiqlamaydi (price > amount).
    // member / missing — a'zolikning yangi tekshiruvi (yordamchi Bot API orqali so'raydi), starBuyCheck ga uzatiladi.
    // → { ok: true, payment } | { ok: false, error: "off" | "no_user" | "phone" | "sub" | "open", missing?, payment? }
    claimStarPayment({ chatId, amount = null, receipt = null, note = null, sure = false, txn = null, paidAt = null, app = null, member = null, missing = null }) {
      const check = this.starBuyCheck(chatId, { member, missing });
      if (!check.ok) return check;
      const open = db.prepare("SELECT id FROM payments WHERE chat_id = ? AND status IN ('held', 'asked') ORDER BY id DESC").get(chatId);
      if (open) return { ok: false, error: "open", payment: get(open.id) };
      const cash = this.starCash();
      const paid = Number.isFinite(Number(amount)) && Number(amount) > 0 ? Math.round(Number(amount)) : null;
      const stars = starsForCash(cash, paid) || cash.min;
      const code = txn ? String(txn).replace(/\s+/g, "").slice(0, 60) || null : null;
      const dup = code ? db.prepare("SELECT id FROM payments WHERE txn = ? AND status <> 'rejected' ORDER BY id LIMIT 1").get(code) : null;
      const id = db
        .prepare("INSERT INTO payments (chat_id, plan, days, stars, amount, price, status, receipt, note, created_at, txn, paid_at, pay_app) VALUES (?, 'stars', 0, ?, ?, ?, 'asked', ?, ?, ?, ?, ?, ?)")
        .run(chatId, stars, paid, stars * cash.price, receipt, note ? String(note).slice(0, 500) : null, now(), code, paidAt ? String(paidAt).slice(0, 40) : null, app ? String(app).slice(0, 40) : null)
        .lastInsertRowid;
      db.prepare("UPDATE payments SET sure = ? WHERE id = ?").run(sure ? 1 : 0, Number(id));
      return { ok: true, payment: { ...get(Number(id)), dupOf: dup?.id ?? null } };
    },

    // Yangi muddat oxiri: shu obuna hali amalda bo'lsa — ustiga qo'shiladi. Xuddi shu obuna SOVG'A sifatida turgan bo'lsa —
    // pulli muddat sovg'a tugagandan boshlanadi (sovg'a paytida to'lagan odam sovg'a kunlarini yo'qotmasin)
    planEnd(user, plan, days, time = now()) {
      const s = stackPlan(user, plan, days, time);
      return s.error ? null : s.until;
    },

    // Egasining qarori. → yangilangan to'lov | null (topilmadi yoki allaqachon hal qilingan: confirmed / rejected)
    decidePayment(id, ok, reason = null) {
      const p = db.prepare("SELECT * FROM payments WHERE id = ?").get(id);
      if (!p || ["confirmed", "rejected"].includes(p.status)) return null;
      const time = now();
      if (p.stars != null) {
        // Yulduz xaridi: holat va yulduz bitta tranzaksiyada (yarmida uzilsa — ikkalasi ham yo'q, qayta tasdiqlanadi)
        const own = !db.isTransaction;
        if (own) db.exec("BEGIN IMMEDIATE");
        try {
          db.prepare("UPDATE payments SET status = ?, decided_at = ?, reason = ? WHERE id = ?").run(ok ? "confirmed" : "rejected", time, reason ? String(reason).slice(0, 500) : null, id);
          if (ok) this.creditStarPayment(id, p.chat_id, p.stars);
          if (own) db.exec("COMMIT");
        } catch (error) {
          if (own) db.exec("ROLLBACK");
          throw error;
        }
        if (ok && p.bank_income == null) this.spendBankIncome?.(id);
        return get(id);
      }
      if (ok) {
        // asked / lapsed — obuna shu paytda yoqiladi; held — allaqachon yoqilgan
        if (p.status !== "held") {
          const user = db.prepare("SELECT plan, plan_until, gift_plan, gift_until FROM drivers WHERE chat_id = ?").get(p.chat_id);
          if (user) grantPaid(p.chat_id, user, p.plan, p.days, time);
        }
      } else if (p.status === "held") {
        restorePaid(p);
      }
      db.prepare("UPDATE payments SET status = ?, decided_at = ?, reason = ? WHERE id = ?").run(ok ? "confirmed" : "rejected", time, reason ? String(reason).slice(0, 500) : null, id);
      // Bu odamni kimdir taklif qilgan bo'lsa — taklif qiluvchiga bir martalik mukofot (referrals.js)
      if (ok) this.referralBought?.(p.chat_id);
      // Qo'lda tasdiqlangan to'lovning bank kirimi band qilinadi (bank.js) — u boshqa chekni tasdiqlab yubormasin
      if (ok && p.bank_income == null) this.spendBankIncome?.(id);
      return get(id);
    },

    // Tasdiqlanmagan (held) va muddati o'tganlar: avvalgi obuna qaytariladi → [to'lov, ...]
    lapsePayments() {
      const time = now();
      const rows = db.prepare("SELECT * FROM payments WHERE status = 'held' AND hold_until IS NOT NULL AND hold_until <= ?").all(time);
      for (const p of rows) {
        restorePaid(p);
        db.prepare("UPDATE payments SET status = 'lapsed', decided_at = ? WHERE id = ?").run(time, p.id);
      }
      return rows.map((p) => get(p.id));
    },

    // Yordamchi hali aytmagan holatlar (yangi chek → egasiga; qaror / muddat o'tdi → foydalanuvchiga)
    paymentNotices() {
      return db
        .prepare("SELECT p.*, d.name, d.username FROM payments p LEFT JOIN drivers d ON d.chat_id = p.chat_id WHERE p.notified IS NULL OR p.notified <> p.status ORDER BY p.id")
        .all()
        .map(paymentRow);
    },
    markPaymentNotified(id, status) {
      return db.prepare("UPDATE payments SET notified = ? WHERE id = ?").run(status, id).changes > 0;
    },
  };
}

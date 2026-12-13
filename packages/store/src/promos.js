// Aksiyalar va chegirmalar (2026-12-10, Azimjon: «dashboardga kun oy yilni belgilab avtomatik bildirishnoma jo'natadigan qil
// … 1 ta rasm, Title * va desc * … sensiz ham men shunaqa avtomatik narsalar, chegirmalar, challengelar o'tkaza olay …
// chegirma aktiv bo'lsa Sarvar 49 emas 29 mingni ham qabul qiladigan bo'lsin»).
//
// Bitta aksiya = bot orqali boradigan xabar (sarlavha + matn + ixtiyoriy 1 ta rasm) va uning ta'siri:
//   notice   — faqat xabar;
//   gift     — xabar + sovg'a obuna: `giftDays` kun `giftPlan` (pro | max). Sovg'a o'z obunasidan KATTA bo'lsa (Free → Pro / Max,
//              Pro → Max) — ALOHIDA turadi (drivers.gift_plan / gift_until; o'z obunasi va muddati o'zgarmaydi). Teng yoki
//              kichik bo'lsa (Pro'ga Pro, Max'ga Pro / Max) — o'z muddatli obunasining ustiga shuncha kun qo'shiladi;
//              muddatsiz obunasi borlarga yuborilmaydi — ularga beradigan narsa yo'q);
//   discount — xabar + [startAt, endAt) oralig'ida obuna narxlari `prices` ga tushadi. store.planSettings() shu narxni
//              qaytaradi, shuning uchun sayt, Mini App, yordamchi «Sarvar» va claimPayment — hammasi bir xil narxni ko'radi.
//
// Kimga: FAQAT raqamini ulashganlarga (phone IS NOT NULL), bloklanmagan, hisobini o'chirmagan; audience — hammasi yoki
// bitta rol. Har kishiga har aksiya bir marta (promo_sends).
// Qachon: startAt da boshlanadi. endAt bo'lmasa — o'sha paytdagi hamma mos odamga yuborilib, tugaydi. endAt bo'lsa —
// shu vaqtgacha yangi mos bo'lganlar ham (masalan, raqamini endi ulashgan) oladi: «yakshanbagacha raqam ulashing» kabi.
// Yuborishni bot qiladi (apps/bot/src/promos.js): bu fayl — faqat baza va qoidalar.
import { PLAN_RANK, activeGift, effectivePlan, paidPlan } from "./plans.js";

const DAY = 24 * 60 * 60 * 1000;
export const PROMO_KINDS = ["notice", "gift", "discount"];
export const PROMO_AUDIENCES = ["all", "haydovchi", "yuk_beruvchi"];
export const PROMO_TITLE_MAX = 120;
export const PROMO_TEXT_MAX = 850; // rasm bilan ketadi: Telegram rasm izohi 1024 belgigacha (sarlavha + sovg'a qatori bilan)
const PRICE_KEYS = [["prices", "pro"], ["prices", "max"], ["week", "pro"], ["week", "max"], ["year", "pro"]]; // Max yillik yo'q (2026-12-12)
const priceName = (g, p) => `${p === "max" ? "Max" : "Pro"} ${g === "week" ? "haftalik" : g === "year" ? "yillik" : "oylik"}`;

export const PROMOS_SQL = `
CREATE TABLE IF NOT EXISTS promos (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL,                 -- notice | gift | discount
  title TEXT NOT NULL,
  text TEXT NOT NULL,
  image TEXT,                         -- fayl nomi (PROMO_DIR ichida) | NULL
  tg_file TEXT,                       -- Telegram file_id (birinchi yuborilgandan keyin — qayta yuklamaslik uchun)
  audience TEXT NOT NULL DEFAULT 'all',
  start_at INTEGER NOT NULL,
  end_at INTEGER,
  gift_days INTEGER,
  prices TEXT,                        -- discount: {"prices":{"pro":29000,"max":0},"week":{"pro":0,"max":0}}; 0 — chegirmasiz
  status TEXT NOT NULL DEFAULT 'on',  -- on | off (egasi to'xtatgan)
  done_at INTEGER,                    -- yuborish tugadi
  test_at INTEGER,                    -- «o'zimga sinab yubor» so'rovi (bot adminlarga yuboradi va tozalaydi)
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS promo_sends (
  promo_id INTEGER NOT NULL,
  chat_id INTEGER NOT NULL,
  at INTEGER NOT NULL,
  ok INTEGER,                         -- NULL — yuborilmoqda; 1 — yetdi; 0 — yetmadi (botni bloklagan)
  plan TEXT, plan_until INTEGER,      -- gift: sovg'adan keyingi obuna
  tries INTEGER NOT NULL DEFAULT 0,   -- xabar necha marta yuborib ko'rildi (vaqtinchalik xato — keyingi aylanishda yana)
  PRIMARY KEY (promo_id, chat_id)
);
-- Promokodlar: kodni yordamchi akkauntga («Sarvar») yozgan odamga — faqat unga — narx arzonlashadi, bitta to'lovga
CREATE TABLE IF NOT EXISTS promo_codes (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,          -- KATTA harflarda: YANGI2027
  note TEXT,                          -- egasining izohi (kimga, nima uchun)
  prices TEXT NOT NULL,               -- chegirma bilan bir xil shakl
  start_at INTEGER NOT NULL,
  end_at INTEGER,                     -- NULL — muddatsiz
  max_uses INTEGER,                   -- nechta odam faollashtira oladi; NULL — cheklanmagan
  status TEXT NOT NULL DEFAULT 'on',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS promo_code_uses (
  code_id INTEGER NOT NULL,
  chat_id INTEGER NOT NULL,
  at INTEGER NOT NULL,                -- qachon faollashtirdi
  payment_id INTEGER,                 -- shu kod narxi bilan qilingan to'lov (rad etilsa — kod yana ishlaydi)
  PRIMARY KEY (code_id, chat_id)
);`;

// Kod yozilishi: bo'sh joysiz, KATTA harflarda; 3–24 belgi (harf, raqam, - va _). → "YANGI2027" | null
export function normalizePromoCode(text) {
  const code = String(text ?? "").trim().replace(/\s+/g, "").toUpperCase();
  return /^[A-Z0-9_-]{3,24}$/.test(code) ? code : null;
}

// To'lov shu holatlarda «kodni ishlatgan» hisoblanadi (rad etilgan / muddati o'tgan — yo'q: kod yana ishlaydi)
const CODE_SPENT_SQL = "EXISTS (SELECT 1 FROM payments p WHERE p.id = u.payment_id AND p.status IN ('held', 'asked', 'confirmed'))";

// Shu odamning faol (faollashtirilgan, hali ishlatilmagan, muddati o'tmagan) promokodi → { code, until, prices } | null
export function userCodeDiscount(db, chatId, time) {
  let row;
  try {
    row = db
      .prepare(
        `SELECT c.code, c.end_at, c.prices FROM promo_code_uses u JOIN promo_codes c ON c.id = u.code_id
         WHERE u.chat_id = ? AND c.gift_days IS NULL AND c.stars IS NULL AND c.status = 'on' AND c.start_at <= ? AND (c.end_at IS NULL OR c.end_at > ?) AND NOT ${CODE_SPENT_SQL}
         ORDER BY u.at DESC LIMIT 1`,
      )
      .get(chatId, time, time);
  } catch {
    return null;
  }
  return row ? { code: row.code, title: `promokod ${row.code}`, until: row.end_at ?? null, prices: cleanPrices(parse(row.prices)) } : null;
}

const parse = (text) => {
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
};

const cleanPrices = (input) => {
  const out = { prices: { pro: 0, max: 0 }, week: { pro: 0, max: 0 }, year: { pro: 0, max: 0 } };
  for (const [group, plan] of PRICE_KEYS) {
    const n = Math.round(Number(input?.[group]?.[plan]));
    out[group][plan] = Number.isFinite(n) && n > 0 && n <= 1e9 ? n : 0;
  }
  return out;
};

// Kiritilgan aksiya → { value } yoki { error: "o'zbekcha sabab" }. base — odatdagi narxlar (chegirma shundan arzon bo'lishi shart)
export function cleanPromo(input = {}, base = null) {
  const kind = PROMO_KINDS.includes(input.kind) ? input.kind : null;
  if (!kind) return { error: "Aksiya turini tanlang" };
  const title = String(input.title ?? "").trim();
  const text = String(input.text ?? "").trim();
  if (!title) return { error: "Sarlavha yozilmagan" };
  if (!text) return { error: "Matn yozilmagan" };
  if (title.length > PROMO_TITLE_MAX) return { error: `Sarlavha ${PROMO_TITLE_MAX} belgidan oshmasin` };
  if (text.length > PROMO_TEXT_MAX) return { error: `Matn ${PROMO_TEXT_MAX} belgidan oshmasin` };
  const startAt = Math.round(Number(input.startAt));
  if (!Number.isFinite(startAt) || startAt <= 0) return { error: "Boshlanish vaqtini belgilang" };
  const endAt = input.endAt == null || input.endAt === "" ? null : Math.round(Number(input.endAt));
  if (endAt != null && (!Number.isFinite(endAt) || endAt <= startAt)) return { error: "Tugash vaqti boshlanishdan keyin bo'lishi kerak" };
  const value = { kind, title, text, audience: PROMO_AUDIENCES.includes(input.audience) ? input.audience : "all", startAt, endAt, giftDays: null, giftPlan: null, prices: null, onlyNew: input.onlyNew === true };
  if (kind === "gift") {
    const days = Math.round(Number(input.giftDays));
    if (!Number.isFinite(days) || days < 1 || days > 366) return { error: "Sovg'a necha kunligini yozing (1–366)" };
    value.giftDays = days;
    value.giftPlan = input.giftPlan === "max" ? "max" : "pro";
  }
  if (kind === "discount") {
    if (endAt == null) return { error: "Chegirma qachon tugashini belgilang" };
    const prices = cleanPrices(input.prices);
    const set = PRICE_KEYS.filter(([g, p]) => prices[g][p] > 0);
    if (!set.length) return { error: "Kamida bitta chegirmali narxni yozing" };
    for (const [g, p] of set) {
      const normal = base?.[g]?.[p] || 0;
      const name = priceName(g, p);
      if (!normal) return { error: `${name} obunaning odatdagi narxi belgilanmagan — avval «Obuna sozlamalari»da narx qo'ying` };
      if (prices[g][p] >= normal) return { error: `${name}: chegirmali narx odatdagidan (${normal}) arzon bo'lishi kerak` };
    }
    value.prices = prices;
  }
  return { value };
}

// Hozir amal qilayotgan chegirmalar → { ids, title, until, prices: { prices, week } } | null.
// Bir nechtasi ustma-ust tushsa — har narx bo'yicha eng arzoni; until — eng yaqin tugashi (narx o'shanda o'zgaradi)
export function activeDiscount(db, time) {
  let rows;
  try {
    rows = db.prepare("SELECT id, title, end_at, prices FROM promos WHERE kind = 'discount' AND status = 'on' AND start_at <= ? AND end_at > ? ORDER BY id").all(time, time);
  } catch {
    return null; // jadval hali yo'q (juda eski baza ochilayotgan payt)
  }
  if (!rows.length) return null;
  const best = cleanPrices(null);
  for (const row of rows) {
    const p = cleanPrices(parse(row.prices));
    for (const [g, k] of PRICE_KEYS) if (p[g][k] > 0 && (best[g][k] === 0 || p[g][k] < best[g][k])) best[g][k] = p[g][k];
  }
  return { ids: rows.map((r) => r.id), title: rows.at(-1).title, until: Math.min(...rows.map((r) => r.end_at)), prices: best };
}

// Odatdagi sozlamalar + chegirma → amaldagi sozlamalar. Chegirma faqat narxi belgilangan va undan arzon bo'lgan joyga tushadi.
// Chegirma bo'lmasa — o'sha obyektning o'zi (discount maydoni qo'shilmaydi)
export function applyDiscount(settings, discount) {
  if (!discount) return settings;
  const out = { ...settings, prices: { ...settings.prices }, week: { ...settings.week }, year: { ...(settings.year ?? { pro: 0, max: 0 }) } };
  let changed = false;
  for (const [g, k] of PRICE_KEYS) {
    const cut = discount.prices[g][k];
    const normal = settings[g]?.[k] ?? 0;
    if (cut > 0 && normal > 0 && cut < normal) {
      out[g][k] = cut;
      changed = true;
    }
  }
  if (!changed) return settings;
  // Ustma-ust qo'llansa (umumiy chegirma, keyin promokod): base — eng boshidagi odatdagi narx bo'lib qoladi
  const base = settings.discount?.base ?? { prices: { ...settings.prices }, week: { ...settings.week }, year: { ...(settings.year ?? { pro: 0, max: 0 }) } };
  out.discount = { title: discount.title, until: discount.until, base, ...(discount.code ? { code: discount.code } : {}) };
  return out;
}

// Aksiyaning hozirgi holati: off — to'xtatilgan; wait — hali boshlanmagan; run — yuborilmoqda / amal qilmoqda; done — tugagan
export function promoState(promo, time) {
  if (promo.status === "off") return "off";
  if (time < promo.startAt) return "wait";
  if (promo.endAt != null) return time < promo.endAt ? "run" : "done";
  return promo.doneAt != null ? "done" : "run";
}

// Kiritilgan promokod → { value } | { error }
export function cleanPromoCode(input = {}, base = null, time = Date.now()) {
  const code = normalizePromoCode(input.code);
  if (!code) return { error: "Kod 3–24 belgi bo'lsin: lotin harflari, raqam, - yoki _ (masalan YANGI2027)" };
  const startAt = input.startAt == null || input.startAt === "" ? time : Math.round(Number(input.startAt));
  if (!Number.isFinite(startAt) || startAt <= 0) return { error: "Boshlanish vaqti noto'g'ri" };
  const endAt = input.endAt == null || input.endAt === "" ? null : Math.round(Number(input.endAt));
  if (endAt != null && (!Number.isFinite(endAt) || endAt <= startAt)) return { error: "Tugash vaqti boshlanishdan keyin bo'lishi kerak" };
  const max = input.maxUses == null || input.maxUses === "" ? null : Math.round(Number(input.maxUses));
  if (max != null && (!Number.isFinite(max) || max < 1 || max > 1e6)) return { error: "Nechta odamga — 1 dan katta son yozing yoki bo'sh qoldiring" };
  const note = String(input.note ?? "").trim().slice(0, 200) || null;
  // Yulduz promokodi: har kishiga bir marta shuncha yulduz
  if (input.stars != null && input.stars !== "") {
    const stars = Math.round(Number(input.stars));
    if (!Number.isFinite(stars) || stars < 1 || stars > 100000) return { error: "Nechta yulduz berilishini yozing (1–100 000)" };
    return { value: { code, note, prices: cleanPrices({}), startAt, endAt, maxUses: max, giftPlan: null, giftDays: null, stars } };
  }
  // Sovg'a promokodi: narx emas, obunaning o'zi beriladi (giftDays kun giftPlan)
  if (input.giftDays != null && input.giftDays !== "") {
    const days = Math.round(Number(input.giftDays));
    if (!Number.isFinite(days) || days < 1 || days > 366) return { error: "Sovg'a necha kunligini yozing (1–366)" };
    return { value: { code, note, prices: cleanPrices({}), startAt, endAt, maxUses: max, giftPlan: input.giftPlan === "max" ? "max" : "pro", giftDays: days, stars: null } };
  }
  const prices = cleanPrices(input.prices);
  const set = PRICE_KEYS.filter(([g, p]) => prices[g][p] > 0);
  if (!set.length) return { error: "Kamida bitta promokod narxini yozing yoki «Sovg'a obuna» turini tanlang" };
  for (const [g, p] of set) {
    const normal = base?.[g]?.[p] || 0;
    const name = priceName(g, p);
    if (!normal) return { error: `${name} obunaning odatdagi narxi belgilanmagan — avval «Obuna sozlamalari»da narx qo'ying` };
    if (prices[g][p] >= normal) return { error: `${name}: promokod narxi odatdagidan (${normal}) arzon bo'lishi kerak` };
  }
  return { value: { code, note, prices, startAt, endAt, maxUses: max, giftPlan: null, giftDays: null, stars: null } };
}

const promoRow = (row) =>
  row && {
    id: row.id,
    kind: row.kind,
    title: row.title,
    text: row.text,
    image: row.image ?? null,
    tgFile: row.tg_file ?? null,
    audience: row.audience,
    // Faqat YANGI foydalanuvchilar: raqamini aksiya boshlangandan KEYIN ulashganlar (eski foydalanuvchilarga bormaydi).
    // Tugash vaqti bo'lmasa — egasi to'xtatmaguncha ishlayveradi («yangi kelganga 1 hafta Pro sovg'a»)
    onlyNew: row.only_new === 1,
    startAt: row.start_at,
    endAt: row.end_at ?? null,
    giftDays: row.gift_days ?? null,
    giftPlan: row.kind === "gift" ? (row.gift_plan === "max" ? "max" : "pro") : null,
    prices: row.kind === "discount" ? cleanPrices(parse(row.prices)) : null,
    status: row.status,
    doneAt: row.done_at ?? null,
    testAt: row.test_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };

// notBanned — index.js NOT_BANNED (drivers qatori bloklanmagan)
export function createPromoQueries(db, now, notBanned = "1") {
  db.exec(PROMOS_SQL);
  const get = (id) => promoRow(db.prepare("SELECT * FROM promos WHERE id = ?").get(id));
  const touch = (id) => db.prepare("UPDATE promos SET updated_at = ? WHERE id = ?").run(now(), id);

  if (!db.prepare("PRAGMA table_info(promos)").all().some((c) => c.name === "gift_plan")) db.exec("ALTER TABLE promos ADD COLUMN gift_plan TEXT"); // NULL — pro
  if (!db.prepare("PRAGMA table_info(promos)").all().some((c) => c.name === "only_new")) db.exec("ALTER TABLE promos ADD COLUMN only_new INTEGER NOT NULL DEFAULT 0");
  // Eski bazalar: tries ustuni keyin qo'shilgan
  if (!db.prepare("PRAGMA table_info(promo_sends)").all().some((c) => c.name === "tries")) db.exec("ALTER TABLE promo_sends ADD COLUMN tries INTEGER NOT NULL DEFAULT 0");
  // Sovg'a promokodi (2026-12-12, Azimjon: «faqat bir kishi uchun ishlaydigan 1 oylik Max» yasamoqchi bo'ldi — promokod
  // faqat narx arzonlashtira olardi): gift_days NULL emas — kod narx emas, gift_days kunlik gift_plan obunani o'zi beradi
  // stars (2026-12-13, Azimjon: «yulduzni promokod orqali jo'natay»): NULL emas — kod shuncha yulduz beradi (har kishiga bir marta)
  for (const [col, type] of [["gift_plan", "TEXT"], ["gift_days", "INTEGER"], ["stars", "INTEGER"]])
    if (!db.prepare("PRAGMA table_info(promo_codes)").all().some((c) => c.name === col)) db.exec(`ALTER TABLE promo_codes ADD COLUMN ${col} ${type}`);

  // Sovg'a obuna berish (aksiya ham, sovg'a promokodi ham shu orqali). TRANZAKSIYA ICHIDA chaqiriladi.
  // user — { plan, plan_until, gift_plan, gift_until }; meta — tarixga yoziladigan qo'shimcha ({ promo, title } / { code }).
  // → { plan, until, keeps?, applied }: applied false — muddatsiz obunasi bor, hech narsa o'zgarmadi
  const giveGift = (chatId, user, want, days, time, meta) => {
    const active = paidPlan(user, time); // o'z obunasi
    const gift = activeGift(user, time);
    const event = (detail) => db.prepare("INSERT INTO user_events (chat_id, type, detail, at) VALUES (?, 'promo_gift', ?, ?)").run(chatId, JSON.stringify({ ...meta, days, ...detail }), time);
    if (PLAN_RANK[want] > PLAN_RANK[active] && !(gift && PLAN_RANK[gift.plan] > PLAN_RANK[want])) {
      // Sovg'a o'z obunasidan kattaroq (Free → Pro / Max, Pro → Max): ALOHIDA turadi — o'z obunasi va muddatiga
      // tegilmaydi (plans.js activeGift). Xuddi shu sovg'asi hali tugamagan bo'lsa — ustiga qo'shiladi
      // 2026-12-13 (navbat qoidasi, plans.js stackPlan): sovg'a ishlab turgan kunlarda o'z (kichik) obunasining kunlari
      // O'TMAYDI — uning tugash sanasi sovg'a kunlari qadar suriladi (muddatsiz bo'lsa — tegilmaydi)
      const until = (gift?.plan === want ? gift.until : time) + days * DAY;
      db.prepare("UPDATE drivers SET gift_plan = ?, gift_until = ?, updated_at = ? WHERE chat_id = ?").run(want, until, time, chatId);
      if (active !== "free" && user.plan_until != null) db.prepare("UPDATE drivers SET plan_until = ? WHERE chat_id = ?").run(user.plan_until + days * DAY, chatId);
      const keeps = active === "free" ? null : active;
      event({ plan: want, until, keeps });
      return { plan: want, until, keeps, applied: true };
    }
    if (active !== "free" && user.plan_until == null) return { plan: active, until: null, applied: false };
    const free = active === "free";
    const plan = free ? want : active;
    const until = (free ? time : user.plan_until) + days * DAY;
    // Tasdiq kutayotgan (held) to'lovi bo'lsa: rad etilganda obuna «to'lovdan oldingi holat»ga qaytadi — sovg'a
    // o'sha holatga ham qo'shib qo'yiladi, aks holda rad etilgan chek sovg'ani ham o'chirib yuborardi
    const heldPay = db.prepare("SELECT id, prev_plan, prev_until FROM payments WHERE chat_id = ? AND status = 'held' ORDER BY id DESC LIMIT 1").get(chatId);
    if (heldPay) {
      const prevFree = effectivePlan({ plan: heldPay.prev_plan, plan_until: heldPay.prev_until }, time) === "free";
      if (prevFree) db.prepare("UPDATE payments SET prev_plan = ?, prev_until = ? WHERE id = ?").run(want, time + days * DAY, heldPay.id);
      else if (heldPay.prev_until != null) db.prepare("UPDATE payments SET prev_until = ? WHERE id = ?").run(heldPay.prev_until + days * DAY, heldPay.id);
    }
    if (free) db.prepare("UPDATE drivers SET plan = ?, plan_until = ?, plan_days = ?, updated_at = ? WHERE chat_id = ?").run(plan, until, days, time, chatId);
    else db.prepare("UPDATE drivers SET plan_until = ?, updated_at = ? WHERE chat_id = ?").run(until, time, chatId);
    event({ plan, until });
    return { plan, until, applied: true };
  };
  const codeRow = (row, time) => {
    if (!row) return null;
    const state = row.status !== "on" ? "off" : time < row.start_at ? "wait" : row.end_at != null && time >= row.end_at ? "done" : row.max_uses != null && row.activated >= row.max_uses ? "full" : "run";
    return { id: row.id, code: row.code, note: row.note ?? null, giftDays: row.gift_days ?? null, giftPlan: row.gift_days ? (row.gift_plan === "max" ? "max" : "pro") : null, stars: row.stars ?? null, prices: cleanPrices(parse(row.prices)), startAt: row.start_at, endAt: row.end_at ?? null, maxUses: row.max_uses ?? null, status: row.status, state, activated: row.activated ?? 0, paid: row.paid ?? 0, createdAt: row.created_at };
  };
  const CODE_SELECT = `SELECT c.*,
      (SELECT COUNT(*) FROM promo_code_uses u WHERE u.code_id = c.id) AS activated,
      (SELECT COUNT(*) FROM promo_code_uses u WHERE u.code_id = c.id AND ${CODE_SPENT_SQL}) AS paid
    FROM promo_codes c`;

  // Shu aksiyani hali olmagan mos odamlar. gift — sovg'adan kam bo'lmagan MUDDATSIZ obunasi borlar kirmaydi (foydasi yo'q)
  const pendingSql = (promo) => `
    SELECT drivers.chat_id FROM drivers
    WHERE drivers.phone IS NOT NULL AND drivers.deleted_at IS NULL AND drivers.chat_id > 0 AND ${notBanned}
      ${promo.audience === "all" ? "" : "AND drivers.role = ?"}
      ${promo.onlyNew ? `AND drivers.phone_at >= ${Number(promo.startAt)}` : ""}
      ${promo.kind === "gift" ? `AND NOT (drivers.plan_until IS NULL AND drivers.plan IN (${promo.giftPlan === "max" ? "'max'" : "'pro', 'max'"}))` : ""}
      AND NOT EXISTS (SELECT 1 FROM promo_sends s WHERE s.promo_id = ? AND s.chat_id = drivers.chat_id)
    ORDER BY drivers.chat_id`;
  const pendingArgs = (promo) => [...(promo.audience === "all" ? [] : [promo.audience]), promo.id];

  return {
    getPromo: get,
    // Eng yangisi birinchi; har biriga holat va hisob: { state, sent, failed, waiting }
    listPromos() {
      const time = now();
      return db
        .prepare("SELECT * FROM promos ORDER BY id DESC")
        .all()
        .map((row) => {
          const promo = promoRow(row);
          const sends = db.prepare("SELECT SUM(ok = 1) AS sent, SUM(ok = 0) AS failed FROM promo_sends WHERE promo_id = ?").get(promo.id);
          const state = promoState(promo, time);
          const waiting = state === "wait" || state === "run" ? db.prepare(`SELECT COUNT(*) AS n FROM (${pendingSql(promo)})`).get(...pendingArgs(promo)).n : 0;
          return { ...promo, tgFile: undefined, state, sent: sends.sent ?? 0, failed: sends.failed ?? 0, waiting };
        });
    },

    // Yangi aksiya (id yo'q) yoki tahrir. Tahrir faqat boshlanmagan aksiyada: boshlangani odamlarga ketib bo'lgan.
    // → { ok: true, promo } | { ok: false, error }
    savePromo(input, id = null) {
      const time = now();
      const old = id != null ? get(id) : null;
      if (id != null && !old) return { ok: false, error: "Aksiya topilmadi" };
      if (old && promoState(old, time) !== "wait") return { ok: false, error: "Boshlangan aksiyani o'zgartirib bo'lmaydi — to'xtatib, yangisini yarating" };
      const cleaned = cleanPromo(input, this.planSettingsBase?.() ?? null);
      if (cleaned.error) return { ok: false, error: cleaned.error };
      const v = cleaned.value;
      const args = [v.kind, v.title, v.text, v.audience, v.startAt, v.endAt, v.giftDays, v.giftPlan, v.prices ? JSON.stringify(v.prices) : null, v.onlyNew ? 1 : 0, time];
      if (old) {
        db.prepare("UPDATE promos SET kind = ?, title = ?, text = ?, audience = ?, start_at = ?, end_at = ?, gift_days = ?, gift_plan = ?, prices = ?, only_new = ?, updated_at = ? WHERE id = ?").run(...args, id);
        return { ok: true, promo: get(id) };
      }
      const newId = db
        .prepare("INSERT INTO promos (kind, title, text, audience, start_at, end_at, gift_days, gift_plan, prices, only_new, updated_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .run(...args, time).lastInsertRowid;
      return { ok: true, promo: get(Number(newId)) };
    },

    // To'xtatish / davom ettirish. To'xtatilgan chegirma narxlari darhol odatdagiga qaytadi
    setPromoStatus(id, on) {
      const done = db.prepare("UPDATE promos SET status = ?, updated_at = ? WHERE id = ?").run(on ? "on" : "off", now(), id).changes > 0;
      return done ? get(id) : null;
    },
    // Rasm almashsa — eski Telegram file_id ham tozalanadi
    setPromoImage(id, image) {
      const done = db.prepare("UPDATE promos SET image = ?, tg_file = NULL, updated_at = ? WHERE id = ?").run(image ?? null, now(), id).changes > 0;
      return done ? get(id) : null;
    },
    setPromoTgFile(id, fileId) {
      db.prepare("UPDATE promos SET tg_file = ? WHERE id = ?").run(fileId ?? null, id);
    },
    deletePromo(id) {
      db.prepare("DELETE FROM promo_sends WHERE promo_id = ?").run(id);
      return db.prepare("DELETE FROM promos WHERE id = ?").run(id).changes > 0;
    },

    // «O'zimga sinab yubor»: bot keyingi aylanishda adminlarga yuboradi (hech kimga sovg'a berilmaydi, hisobga kirmaydi)
    askPromoTest(id) {
      return db.prepare("UPDATE promos SET test_at = ? WHERE id = ?").run(now(), id).changes > 0;
    },
    takePromoTests() {
      const rows = db.prepare("SELECT * FROM promos WHERE test_at IS NOT NULL ORDER BY id").all().map(promoRow);
      if (rows.length) db.prepare("UPDATE promos SET test_at = NULL WHERE test_at IS NOT NULL").run();
      return rows;
    },
    promoTesters() {
      return db.prepare("SELECT chat_id FROM drivers WHERE is_admin = 1 AND chat_id > 0").all().map((r) => r.chat_id);
    },

    // Bot uchun: yuborilishi kerak bo'lgan aksiyalar (boshlangan, to'xtatilmagan, tugamagan)
    duePromos() {
      const time = now();
      return db
        .prepare("SELECT * FROM promos WHERE status = 'on' AND start_at <= ? AND done_at IS NULL AND (end_at IS NULL OR end_at > ?) ORDER BY id")
        .all(time, time)
        .map(promoRow);
    },
    promoPending(id, limit = 100) {
      const promo = get(id);
      if (!promo) return [];
      return db.prepare(`${pendingSql(promo)} LIMIT ?`).all(...pendingArgs(promo), limit).map((r) => r.chat_id);
    },

    // Bitta odamga yuborishdan OLDIN: «oldi» deb belgilanadi va sovg'a beriladi (bitta tranzaksiya — ikki marta berilmaydi;
    // xabar yetmasa ham sovg'a qoladi: «berildi» degan xabar bilan obuna hech qachon ajralib qolmasin).
    // → { plan, until } (gift) | {} | null (allaqachon olgan yoki aksiya / odam yo'q)
    claimPromoSend(id, chatId) {
      const promo = get(id);
      if (!promo) return null;
      const time = now();
      db.exec("BEGIN IMMEDIATE");
      try {
        const user = db.prepare("SELECT plan, plan_until, gift_plan, gift_until FROM drivers WHERE chat_id = ?").get(chatId);
        const fresh = user && db.prepare("INSERT OR IGNORE INTO promo_sends (promo_id, chat_id, at) VALUES (?, ?, ?)").run(id, chatId, time).changes > 0;
        if (!fresh) {
          db.exec("ROLLBACK");
          return null;
        }
        let granted = {};
        if (promo.kind === "gift") {
          const { applied, ...gift } = giveGift(chatId, user, promo.giftPlan, promo.giftDays, time, { promo: id, title: promo.title });
          if (applied) db.prepare("UPDATE promo_sends SET plan = ?, plan_until = ? WHERE promo_id = ? AND chat_id = ?").run(gift.plan, gift.until, id, chatId);
          granted = gift;
        }
        db.exec("COMMIT");
        return granted;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    finishPromoSend(id, chatId, ok) {
      db.prepare("UPDATE promo_sends SET ok = ?, tries = tries + 1 WHERE promo_id = ? AND chat_id = ?").run(ok ? 1 : 0, id, chatId);
    },
    // Vaqtinchalik xato (Telegram cheklovi, tarmoq): keyingi aylanishda qayta uriniladi; 3-urinishdan keyin — «yetmadi»
    retryPromoSend(id, chatId) {
      db.prepare("UPDATE promo_sends SET tries = tries + 1, ok = CASE WHEN tries + 1 >= 3 THEN 0 ELSE NULL END WHERE promo_id = ? AND chat_id = ?").run(id, chatId);
    },
    // Belgilangan-u xabari hali yetmaganlar (xato yoki bot o'rtada to'xtagan): [{ chatId, plan, until }] — sovg'a qayta berilmaydi
    promoUnsent(id, limit = 100) {
      return db
        .prepare("SELECT chat_id, plan, plan_until FROM promo_sends WHERE promo_id = ? AND ok IS NULL AND at < ? ORDER BY at LIMIT ?")
        .all(id, now() - 20_000, limit)
        .map((r) => ({ chatId: r.chat_id, plan: r.plan ?? null, until: r.plan_until ?? null }));
    },
    promoUnsentCount(id) {
      return db.prepare("SELECT COUNT(*) AS n FROM promo_sends WHERE promo_id = ? AND ok IS NULL").get(id).n;
    },
    // Bir martalik aksiya (endAt yo'q): hamma olib bo'ldi
    finishPromo(id) {
      db.prepare("UPDATE promos SET done_at = ?, updated_at = ? WHERE id = ? AND done_at IS NULL").run(now(), now(), id);
      touch(id);
    },
    // --- Promokodlar ---
    listPromoCodes() {
      const time = now();
      return db.prepare(`${CODE_SELECT} ORDER BY c.id DESC`).all().map((row) => codeRow(row, time));
    },
    // → { ok: true, code } | { ok: false, error }. Tahrir yo'q: narxni o'zgartirish kerak bo'lsa — o'chirib, yangisi
    savePromoCode(input) {
      const time = now();
      const cleaned = cleanPromoCode(input, this.planSettingsBase?.() ?? null, time);
      if (cleaned.error) return { ok: false, error: cleaned.error };
      const v = cleaned.value;
      if (db.prepare("SELECT 1 FROM promo_codes WHERE code = ?").get(v.code)) return { ok: false, error: `«${v.code}» kodi allaqachon bor` };
      const id = db
        .prepare("INSERT INTO promo_codes (code, note, prices, start_at, end_at, max_uses, gift_plan, gift_days, stars, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .run(v.code, v.note, JSON.stringify(v.prices), v.startAt, v.endAt, v.maxUses, v.giftPlan, v.giftDays, v.stars ?? null, time, time).lastInsertRowid;
      return { ok: true, code: codeRow(db.prepare(`${CODE_SELECT} WHERE c.id = ?`).get(Number(id)), time) };
    },
    setPromoCodeStatus(id, on) {
      return db.prepare("UPDATE promo_codes SET status = ?, updated_at = ? WHERE id = ?").run(on ? "on" : "off", now(), id).changes > 0;
    },
    deletePromoCode(id) {
      db.prepare("DELETE FROM promo_code_uses WHERE code_id = ?").run(id);
      return db.prepare("DELETE FROM promo_codes WHERE id = ?").run(id).changes > 0;
    },
    // Foydalanuvchi kodni yozdi (yordamchi akkaunt chaqiradi). Bir odamda bir paytda bitta faol kod: yangisi eskisini
    // (hali ishlatilmaganini) almashtiradi. → { ok: true, code, again } | { ok: false, error:
    //   "format" | "no_user" | "unknown" | "off" | "wait" | "done" | "full" | "used" (shu kod bilan allaqachon to'lagan) }
    activatePromoCode(chatId, text) {
      const code = normalizePromoCode(text);
      if (!code) return { ok: false, error: "format" };
      const time = now();
      if (!db.prepare("SELECT 1 FROM drivers WHERE chat_id = ?").get(chatId)) return { ok: false, error: "no_user" };
      const row = codeRow(db.prepare(`${CODE_SELECT} WHERE c.code = ?`).get(code), time);
      if (!row) return { ok: false, error: "unknown" };
      const mine = db.prepare(`SELECT u.*, ${CODE_SPENT_SQL} AS spent FROM promo_code_uses u WHERE u.code_id = ? AND u.chat_id = ?`).get(row.id, chatId);
      if (mine?.spent) return { ok: false, error: "used" };
      if (row.state === "off" || row.state === "wait" || row.state === "done") return { ok: false, error: row.state };
      if (!mine && row.state === "full") return { ok: false, error: "full" };
      // Yulduz promokodi: har kishi bir marta; yulduz shu zahoti hisobiga tushadi (yozuv PRIMARY KEY — ikki marta berilmaydi)
      if (row.stars) {
        if (mine) return { ok: false, error: "used" };
        db.prepare("INSERT INTO promo_code_uses (code_id, chat_id, at) VALUES (?, ?, ?)").run(row.id, chatId, time);
        const balance = this.addStars?.(chatId, row.stars, "promo", row.code) ?? null;
        if (balance == null) {
          db.prepare("DELETE FROM promo_code_uses WHERE code_id = ? AND chat_id = ?").run(row.id, chatId);
          return { ok: false, error: "no_user" };
        }
        db.prepare("UPDATE promo_codes SET updated_at = ? WHERE id = ?").run(time, row.id);
        return { ok: true, code: row, again: false, stars: row.stars, balance };
      }
      // Sovg'a promokodi: har kishi bir marta; obuna shu zahoti beriladi (yozuv va obuna — bitta tranzaksiyada).
      // "useless" — sovg'adan kam bo'lmagan muddatsiz obunasi bor: kod sarflanmaydi
      if (row.giftDays) {
        if (mine) return { ok: false, error: "used" };
        db.exec("BEGIN IMMEDIATE");
        try {
          const user = db.prepare("SELECT plan, plan_until, gift_plan, gift_until FROM drivers WHERE chat_id = ?").get(chatId);
          const { applied, ...gift } = giveGift(chatId, user, row.giftPlan, row.giftDays, time, { code: row.code });
          if (!applied) {
            db.exec("ROLLBACK");
            return { ok: false, error: "useless" };
          }
          db.prepare("INSERT INTO promo_code_uses (code_id, chat_id, at) VALUES (?, ?, ?)").run(row.id, chatId, time);
          db.prepare("UPDATE promo_codes SET updated_at = ? WHERE id = ?").run(time, row.id);
          db.exec("COMMIT");
          return { ok: true, code: row, again: false, gift };
        } catch (error) {
          db.exec("ROLLBACK");
          throw error;
        }
      }
      // (sovg'a kodlarining yozuvi o'chirilmaydi — aks holda boshqa kod yozib, sovg'ani qayta olish mumkin bo'lardi)
      db.prepare(`DELETE FROM promo_code_uses AS u WHERE u.chat_id = ? AND u.code_id <> ? AND u.code_id NOT IN (SELECT id FROM promo_codes WHERE gift_days IS NOT NULL OR stars IS NOT NULL) AND NOT ${CODE_SPENT_SQL}`).run(chatId, row.id);
      if (!mine) db.prepare("INSERT INTO promo_code_uses (code_id, chat_id, at) VALUES (?, ?, ?)").run(row.id, chatId, time);
      else db.prepare("UPDATE promo_code_uses SET at = ?, payment_id = NULL WHERE code_id = ? AND chat_id = ?").run(time, row.id, chatId);
      db.prepare("UPDATE promo_codes SET updated_at = ? WHERE id = ?").run(time, row.id);
      return { ok: true, code: row, again: Boolean(mine) };
    },
    // claimPayment: to'lov shu kod narxi bilan qabul qilindi
    markPromoCodePaid(chatId, code, paymentId) {
      db.prepare("UPDATE promo_code_uses SET payment_id = ? WHERE chat_id = ? AND code_id = (SELECT id FROM promo_codes WHERE code = ?)").run(paymentId, chatId, code);
    },

    // Jonli yangilanish belgisi (admin.js changeMarks)
    promoMark() {
      const codes = Object.values(db.prepare("SELECT COUNT(*), MAX(updated_at) FROM promo_codes").get()).join("|") + "|" + Object.values(db.prepare("SELECT COUNT(*), COUNT(payment_id) FROM promo_code_uses").get()).join("|");
      return codes + "|" + Object.values(db.prepare("SELECT COUNT(*), MAX(updated_at) FROM promos").get()).join("|") + "|" + Object.values(db.prepare("SELECT COUNT(*), SUM(ok) FROM promo_sends").get()).join("|");
    },
  };
}

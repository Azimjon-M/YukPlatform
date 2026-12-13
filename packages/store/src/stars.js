// Yulduzlar (2026-12-12, Azimjon: «Account egasi ishlar bajarib yulduz yig'ib, unda obuna sotib olish yoki
// shunchaki yig'ish … ma'lum yulduzga obuna sotib olish yoki sovg'a qilish … sovg'aga 16 talik takrorlanmas kalit …
// yoki @username / telefon raqamini kiritsin»).
//
//   Yig'ish:  do'st taklif qilish (referrals.js, mode "stars"): do'st kanal va guruhga a'zo bo'ldi → +joinStars;
//             do'stning to'lovi tasdiqlandi → +buyStars. (Boshqa «ishlar» keyin shu yerga qo'shiladi: addStars.)
//   Sarflash: buyWithStars — o'ziga obuna; createStarGift — 16 belgili sovg'a kodi (yulduz kod yaratilganda yechiladi;
//             ishlatilmasa giftDays kundan keyin yoki bekor qilinganda QAYTADI); giftStarsTo — @username yoki telefon
//             bo'yicha darhol (odam botda bo'lishi kerak).
//   Narxlar:  boshqaruv markazi (star_settings.prices; 0 — sotilmaydi). Muddatlar obuna sozlamasidagidek (7 / oy / 365 kun).
//
// Hisob — star_tx jadvali (har o'zgarish bir qator; balans = yig'indi): hech narsa «ustidan yozilmaydi», shuning uchun
// har bir yulduz qayerdan kelib, qayerga ketgani ko'rinadi. Hamma o'zgarish bitta tranzaksiyada (bot va API — alohida
// jarayonlar: ikki marta sarflab bo'lmaydi).
//
// Obuna berish qoidasi (grant): Free yoki o'sha obuna (muddatli) — o'z obunasiga qo'shiladi; o'z obunasidan KATTASI
// (Pro'si bor odamga Max) — alohida sovg'a ustuniga (o'z Pro kunlari yo'qolmaydi, plans.js activeGift); o'z obunasi
// KATTAROQ yoki shu obuna muddatsiz — berilmaydi (yulduz yechilmaydi, kod saqlanib qoladi).
import { randomBytes } from "node:crypto";
import { typedPhone } from "@yuk/shared";
import { PAID_PLANS, PLAN_RANK, WEEK_DAYS, YEAR_DAYS, activeGift, paidPlan } from "./plans.js";

const DAY = 24 * 60 * 60 * 1000;
const SETTINGS_KEY = "star_settings";
const NOTICE = "stars"; // bot_notices: bot yangilikni yozadi (takeStarNews)
export const STAR_PERIODS = ["week", "month", "year"];
export const STAR_GIFT_PREFIX = "gift_"; // t.me/<bot>?start=gift_<KOD>
// Standart: 5 do'st = 1 hafta Pro (avvalgi taklif mukofoti bilan bir xil qiymat)
export const DEFAULT_STAR_SETTINGS = {
  prices: { pro: { week: 5, month: 15, year: 0 }, max: { week: 15, month: 45, year: 0 } },
  giftDays: 30, // ishlatilmagan sovg'a kodi shuncha kundan keyin bekor bo'ladi (yulduzlar qaytadi)
  // Naqd pulga sotish (2026-12-12, Azimjon: «Yulduzlarni alohida sotib oladigan qilishni istayman … naqdga ham»;
  // «1 ta yulduz = 1 500 so'm»; «10 ta, 30 ta va 100 ta sotib oladigan qilmoqchiman, mayda-chuyda bo'lmasin»):
  // price — bitta yulduz narxi (so'm; 0 — sotilmaydi), packs — faqat shu miqdorlar sotiladi; min — eng kichik paket
  cash: { price: 0, packs: [10, 30, 100], min: 10 },
};
export const STAR_PACKS_MAX = 6;
// To'langan summaga qaysi paket: summa yetadigan eng kattasi (ortiqchasi hisobga olinmaydi). → yulduz soni (0 — eng
// kichik paketga ham yetmaydi yoki sotilmaydi)
export const starsForCash = (cash, amount) =>
  cash?.price > 0 && Number(amount) > 0 ? ((cash.packs ?? []).filter((n) => n * cash.price <= Number(amount)).at(-1) ?? 0) : 0;

export function cleanStarSettings(input = {}) {
  const num = (value, fallback, min, max) => {
    const n = Math.round(Number(value));
    return value != null && value !== "" && Number.isFinite(n) && n >= min && n <= max ? n : fallback;
  };
  const prices = {};
  for (const plan of PAID_PLANS) {
    prices[plan] = {};
    for (const period of STAR_PERIODS) prices[plan][period] = num(input.prices?.[plan]?.[period], DEFAULT_STAR_SETTINGS.prices[plan][period], 0, 1e6);
  }
  prices.max.year = 0; // Max yillik sotilmaydi — pulga ham, yulduzga ham (2026-12-12, Azimjon: «katta minusga kirayapmiz»)
  const list = Array.isArray(input.cash?.packs) ? input.cash.packs : String(input.cash?.packs ?? "").split(/[^\d]+/);
  const packs = [...new Set(list.map((n) => Math.round(Number(n))).filter((n) => Number.isFinite(n) && n >= 1 && n <= 100000))].sort((a, b) => a - b).slice(0, STAR_PACKS_MAX);
  const sold = packs.length ? packs : [...DEFAULT_STAR_SETTINGS.cash.packs];
  const cash = { price: num(input.cash?.price, DEFAULT_STAR_SETTINGS.cash.price, 0, 1e7), packs: sold, min: sold[0] };
  return { prices, giftDays: num(input.giftDays, DEFAULT_STAR_SETTINGS.giftDays, 1, 366), cash };
}

// 16 belgi: adashtiradigan harflarsiz (0/O, 1/I yo'q) — 32^16 ≈ 10^24 ta variant, taxmin qilib bo'lmaydi
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const STAR_CODE_LENGTH = 16;
export function newStarCode(bytes = randomBytes(STAR_CODE_LENGTH)) {
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
}
// Foydalanuvchi yozgani → kod (bo'sh joy, chiziqcha, kichik harf — farqi yo'q) | null
// star_gifts.plan shu bo'lsa — kod obuna emas, yulduzning o'zini beradi (createStarCode)
export const STAR_CODE_PLAN = "stars";
export function normalizeStarCode(text) {
  const code = String(text ?? "").replace(new RegExp(`^${STAR_GIFT_PREFIX}`, "i"), "").replace(/[^a-z0-9]/gi, "").toUpperCase();
  return code.length === STAR_CODE_LENGTH && [...code].every((c) => CODE_ALPHABET.includes(c)) ? code : null;
}
// Yulduz promokodini solishtirish kaliti: faqat harf va raqam, KATTA; kirill o'xshashlari lotinga ("for – me_once" → "FORMEONCE")
const CYR_LOOKALIKE = { А: "A", В: "B", Е: "E", К: "K", М: "M", Н: "H", О: "O", Р: "P", С: "C", Т: "T", Х: "X", У: "Y" };
export const starPromoKey = (text) =>
  String(text ?? "").normalize("NFKC").toUpperCase().replace(/[АВЕКМНОРСТХУ]/g, (c) => CYR_LOOKALIKE[c]).replace(/[^A-Z0-9]/g, "");
// Ko'rsatish uchun: ABCD-EFGH-JKLM-NPQR
export const formatStarCode = (code) => String(code ?? "").replace(/(.{4})(?=.)/g, "$1-");

// Xato matnlari (bot va Mini App bir xil yozadi). who: "me" — o'ziga / kod ishlatyapti, "them" — birovga sovg'a
const ERRORS = {
  offer: "Bu obuna yulduzga hozir sotilmayapti. Sahifani yangilab, qayta urinib ko'ring.",
  code: "Bunday promokod topilmadi. Tekshirib, qayta yozing.",
  promo_off: "Bu promokod hozir ishlamaydi.",
  promo_wait: "Bu promokod hali boshlanmagan.",
  promo_full: "Bu promokoddan foydalanuvchilar soni to'lgan.",
  promo_used: "Siz bu promokoddan allaqachon foydalangansiz — u bir kishiga bir marta beriladi.",
  used: "Bu promokod allaqachon ishlatilgan.",
  expired: "Bu promokodning muddati tugagan yoki egasi bekor qilgan.",
  own: "O'zingizga sovg'a qila olmaysiz — bu obunani o'zingizga «Obuna olish» orqali oling.",
  target: "Tushunmadim. @username yoki telefon raqamini yozing (masalan: @ali_uz yoki 90 123 45 67).",
  not_found: "Bu odam botimizda topilmadi. U avval botga kirishi kerak — yoki «🔑 Kod olish» orqali kod yuboring.",
  no_user: "Avval botda /start ni bosing.",
  amount: `Eng kami ${10} ⭐ jo'natiladi — butun son yozing.`,
  phone: "Yulduz jo'natish uchun avval telefon raqamingizni ulashing (botda /raqam).",
  send_own: "O'zingizga jo'nata olmaysiz.",
  code_own: "Bu kodni o'zingiz yaratgansiz — uni boshqa odam kiritadi. Kerak bo'lmasa, «Bekor qilish» ni bosing: yulduz qaytadi.",
  send_limit: "Bugungi jo'natish chegarasi tugadi (kuniga 5 marta va jami 500 ⭐ gacha). Ertaga davom etasiz.",
  send_not_found: "Bu odam bizning foydalanuvchimiz emas. @username yoki raqamni tekshiring — u avval botga kirgan bo'lishi kerak.",
  wait: "Juda ko'p noto'g'ri urinish. Xavfsizlik uchun bir soatdan keyin qayta urinib ko'ring.",
};
// Xavfsizlik chegaralari (2026-12-12, Azimjon: «Yulduz pulga teng bo'lmoqda … xavfsizlikni juda kuchli qil»):
// bir soatda nechta NOTO'G'RI urinishdan keyin to'xtatiladi — kodni taxminlab topish va «bu raqam botda bormi» deb
// tekshirib chiqishga qarshi
// Yulduzni bir-biriga jo'natish (2026-12-12, Azimjon: «foydalanuvchilar bir-biriga jo'natadigan qilish kerak, faqat
// 10 tadan ko'p; @username / telefon bizning foydalanuvchimiz ekaniga ishonch hosil qil»). Kunlik chegaralar — Claude
// qo'shgan: yulduz pulga teng, soxta akkauntlardan yig'ilganini bitta hisobga tez to'plab bo'lmasin
export const STAR_SEND = { min: 10, max: 10_000, perDay: 5, starsPerDay: 500 };
export const STAR_GUARD = { windowMs: 60 * 60 * 1000, code: 8, lookup: 10 };
// who: "me" (o'ziga olyapti / kod ishlatyapti) | "them" (birovga sovg'a qilyapti)
export function starErrorText(result, who = "me") {
  if (result.error === "balance") return `Yulduz yetmaydi — yana ${result.need} ⭐ kerak. Do'stlaringizni taklif qilib yig'ing.`;
  if (result.error === "higher") return who === "me" ? "Sizda bundan kattaroq obuna bor — bu obuna kerak emas. Yulduz yechilmadi, kod ham saqlanib qoldi." : "Bu odamda bundan kattaroq obuna bor — sovg'a berilmadi, yulduz yechilmadi.";
  if (result.error === "forever") return who === "me" ? "Sizda shu obuna muddatsiz bor — qo'shimcha kun kerak emas. Yulduz yechilmadi, kod ham saqlanib qoldi." : "Bu odamda shu obuna muddatsiz bor — sovg'a berilmadi, yulduz yechilmadi.";
  return ERRORS[result.error] ?? "Bajarilmadi. Birozdan keyin qayta urinib ko'ring.";
}

// Missiyalar (2026-12-12, Azimjon: «Dashboardda … yulduz yig'ish uchun missiyalar kiritadigan bo'lsin»): egasi
// boshqaruv markazida yozadi; har missiya har odamga BIR marta yulduz beradi. Bajarilganini tizim o'zi tekshiradi
// (link — tekshirib bo'lmaydi: havolani ochganda beriladi).
export const MISSION_KINDS = {
  phone: { title: "Telefon raqamini ulashish", auto: true },
  profile: { title: "Ro'yxatdan o'tish (filtrni to'ldirish)", auto: true },
  tg_account: { title: "Telegram akkauntini ulash", auto: true },
  app: { title: "Android ilovaga kirish", auto: true },
  invites: { title: "N ta do'st taklif qilish", auto: true, target: true },
  buy: { title: "Obuna sotib olish", auto: true },
  link: { title: "Havolani ochish (tekshirilmaydi)", auto: false, url: true },
};

export const STARS_SQL = `
CREATE TABLE IF NOT EXISTS star_tx (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id INTEGER NOT NULL,
  amount INTEGER NOT NULL,           -- + yig'ildi, − sarflandi
  kind TEXT NOT NULL,                -- invite_join | invite_buy | buy | gift_code | gift_direct | refund | admin | cash (naqdga olindi) | cash_back
  ref TEXT,                          -- nima uchun (do'st id, obuna, kod)
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS star_tx_chat ON star_tx (chat_id, id);
CREATE TABLE IF NOT EXISTS star_gifts (
  code TEXT PRIMARY KEY,             -- 16 belgi
  from_id INTEGER NOT NULL,
  plan TEXT NOT NULL,
  days INTEGER NOT NULL,
  stars INTEGER NOT NULL,            -- kod uchun yechilgan yulduz (qaytarilganda shuncha qaytadi)
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  to_id INTEGER,                     -- kim oldi
  used_at INTEGER,
  refunded_at INTEGER                -- bekor qilindi / muddati o'tdi — yulduzlar qaytarildi
);
CREATE INDEX IF NOT EXISTS star_gifts_from ON star_gifts (from_id, created_at);
CREATE TABLE IF NOT EXISTS star_missions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,                -- MISSION_KINDS
  title TEXT NOT NULL,
  text TEXT,
  stars INTEGER NOT NULL,
  target INTEGER,                    -- invites: nechta do'st
  url TEXT,                          -- link: qaysi havola
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS star_mission_done (
  mission_id INTEGER NOT NULL,
  chat_id INTEGER NOT NULL,
  stars INTEGER NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (mission_id, chat_id)
);
CREATE TABLE IF NOT EXISTS star_news (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id INTEGER NOT NULL,
  data TEXT NOT NULL,                -- { type: "earn" | "gift" | "refund" | "used", … }
  created_at INTEGER NOT NULL,
  told_at INTEGER
);
CREATE INDEX IF NOT EXISTS star_news_chat ON star_news (chat_id, told_at);
CREATE TABLE IF NOT EXISTS star_guard (
  chat_id INTEGER NOT NULL,
  kind TEXT NOT NULL,                -- code (noto'g'ri sovg'a kodi) | lookup (topilmagan @username / telefon)
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS star_guard_chat ON star_guard (chat_id, kind, at);
`;

export function createStarQueries(db, now) {
  db.exec(STARS_SQL);

  const settings = () => {
    try {
      return cleanStarSettings(JSON.parse(db.prepare("SELECT value FROM settings WHERE key = ?").get(SETTINGS_KEY)?.value ?? "{}"));
    } catch {
      return cleanStarSettings();
    }
  };
  const monthDays = () => {
    try {
      const n = Number(JSON.parse(db.prepare("SELECT value FROM settings WHERE key = 'plan_settings'").get()?.value ?? "{}").days);
      return Number.isInteger(n) && n > 0 ? n : 30;
    } catch {
      return 30;
    }
  };
  const daysOf = (period) => (period === "week" ? WEEK_DAYS : period === "year" ? YEAR_DAYS : monthDays());
  // Sotiladigan takliflar: [{ plan, period, days, stars }] (narxi belgilanganlari)
  const offers = () => {
    const { prices } = settings();
    return PAID_PLANS.flatMap((plan) => STAR_PERIODS.map((period) => ({ plan, period, days: daysOf(period), stars: prices[plan][period] }))).filter((o) => o.stars > 0);
  };
  const offerOf = (plan, period) => offers().find((o) => o.plan === plan && o.period === period) ?? null;

  const balance = (chatId) => db.prepare("SELECT COALESCE(SUM(amount), 0) AS n FROM star_tx WHERE chat_id = ?").get(chatId).n;
  const tx = (chatId, amount, kind, ref = null) => db.prepare("INSERT INTO star_tx (chat_id, amount, kind, ref, created_at) VALUES (?, ?, ?, ?, ?)").run(chatId, amount, kind, ref, now());
  const news = (chatId, data) => {
    db.prepare("INSERT INTO star_news (chat_id, data, created_at) VALUES (?, ?, ?)").run(chatId, JSON.stringify(data), now());
    if (!db.prepare("SELECT 1 FROM bot_notices WHERE chat_id = ? AND kind = ?").get(chatId, NOTICE)) {
      db.prepare("INSERT INTO bot_notices (chat_id, kind, created_at) VALUES (?, ?, ?)").run(chatId, NOTICE, now());
    }
  };
  // Bitta tranzaksiya (ichma-ich chaqirilsa — tashqisi ichida)
  const atomic = (work) => {
    if (db.isTransaction) return work();
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = work();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  };

  // Noto'g'ri urinishlar hisobi (bot va Mini App — umumiy, bazada): strike — yozish, blocked — chegaradan oshdimi
  const strike = (chatId, kind) => {
    db.prepare("INSERT INTO star_guard (chat_id, kind, at) VALUES (?, ?, ?)").run(chatId, kind, now());
    db.prepare("DELETE FROM star_guard WHERE at < ?").run(now() - 24 * 60 * 60 * 1000);
  };
  const blocked = (chatId, kind) =>
    db.prepare("SELECT COUNT(*) AS n FROM star_guard WHERE chat_id = ? AND kind = ? AND at > ?").get(chatId, kind, now() - STAR_GUARD.windowMs).n >= STAR_GUARD[kind];

  const userRow = (chatId) => db.prepare("SELECT chat_id, name, username, plan, plan_until, gift_plan, gift_until, deleted_at FROM drivers WHERE chat_id = ?").get(chatId);
  const nameOf = (user) => user?.name || (user?.username ? `@${user.username}` : null);

  // Obunani shu odamga berish mumkinmi va qanday. → { how: "own" | "gift", until } | { error: "higher" | "forever" }
  function plan(user, want, days, time) {
    const own = paidPlan(user, time);
    const gift = activeGift(user, time);
    if (PLAN_RANK[own] > PLAN_RANK[want]) return { error: "higher" };
    if (own === want && user.plan_until == null) return { error: "forever" };
    if (PLAN_RANK[want] > PLAN_RANK[own] && own !== "free") {
      if (gift && PLAN_RANK[gift.plan] > PLAN_RANK[want]) return { error: "higher" };
      return { how: "gift", until: (gift?.plan === want ? gift.until : time) + days * DAY };
    }
    // Free yoki o'sha obuna: o'z muddatiga qo'shiladi; xuddi shu obuna sovg'a bo'lib turgan bo'lsa — sovg'adan keyin boshlanadi
    const ownEnd = own === want && user.plan_until > time ? user.plan_until : time;
    const giftEnd = gift?.plan === want ? gift.until : time;
    return { how: "own", until: Math.max(ownEnd, giftEnd) + days * DAY };
  }
  function grant(chatId, want, days, time) {
    const user = userRow(chatId);
    if (!user || user.deleted_at != null) return { error: "no_user" };
    const made = plan(user, want, days, time);
    if (made.error) return made;
    if (made.how === "gift") db.prepare("UPDATE drivers SET gift_plan = ?, gift_until = ?, updated_at = ? WHERE chat_id = ?").run(want, made.until, time, chatId);
    else db.prepare("UPDATE drivers SET plan = ?, plan_until = ?, plan_days = ?, updated_at = ? WHERE chat_id = ?").run(want, made.until, days, time, chatId);
    db.prepare("INSERT INTO user_events (chat_id, type, detail, at) VALUES (?, 'stars_plan', ?, ?)").run(chatId, JSON.stringify({ plan: want, days, until: made.until }), time);
    return { plan: want, days, until: made.until };
  }

  // Muddati o'tgan, ishlatilmagan kodlar: yulduzlar egasiga qaytadi
  function expire(chatId = null) {
    const time = now();
    const rows = chatId == null
      ? db.prepare("SELECT * FROM star_gifts WHERE used_at IS NULL AND refunded_at IS NULL AND expires_at <= ?").all(time)
      : db.prepare("SELECT * FROM star_gifts WHERE from_id = ? AND used_at IS NULL AND refunded_at IS NULL AND expires_at <= ?").all(chatId, time);
    for (const g of rows) {
      if (!db.prepare("UPDATE star_gifts SET refunded_at = ? WHERE code = ? AND used_at IS NULL AND refunded_at IS NULL").run(time, g.code).changes) continue;
      tx(g.from_id, g.stars, "refund", g.code);
      news(g.from_id, { type: "refund", stars: g.stars, plan: g.plan, days: g.days, why: "expired" });
    }
    return rows.length;
  }

  const giftRow = (g) => ({
    code: g.code, plan: g.plan, days: g.days, stars: g.stars, createdAt: g.created_at, expiresAt: g.expires_at,
    usedAt: g.used_at ?? null, refundedAt: g.refunded_at ?? null,
    state: g.used_at != null ? "used" : g.refunded_at != null ? "refunded" : "open",
  });

  // --- Missiyalar ---
  const missionRow = (m) => ({ id: m.id, kind: m.kind, title: m.title, text: m.text ?? "", stars: m.stars, target: m.target ?? null, url: m.url ?? null, on: m.enabled === 1, createdAt: m.created_at });
  const invitedCount = (chatId) => db.prepare("SELECT COUNT(*) AS n FROM referrals WHERE inviter_id = ? AND joined_at IS NOT NULL AND left_at IS NULL").get(chatId).n;
  // Shart bajarilganmi. → { ok, have?, need? }
  function missionState(m, chatId) {
    const one = (sql, ...args) => Boolean(db.prepare(sql).get(...args));
    if (m.kind === "phone") return { ok: one("SELECT 1 FROM drivers WHERE chat_id = ? AND phone IS NOT NULL", chatId) };
    if (m.kind === "profile") return { ok: one("SELECT 1 FROM drivers WHERE chat_id = ? AND profile IS NOT NULL", chatId) };
    if (m.kind === "tg_account") return { ok: one("SELECT 1 FROM tg_accounts WHERE (added_by = ? OR user_id = ?) AND COALESCE(status, 'ok') NOT IN ('logged_out', 'duplicate')", chatId, String(chatId)) };
    if (m.kind === "app") return { ok: one("SELECT 1 FROM app_devices WHERE chat_id = ?", chatId) };
    if (m.kind === "buy") return { ok: one("SELECT 1 FROM payments WHERE chat_id = ? AND status = 'confirmed' AND stars IS NULL", chatId) }; // yulduz xaridi — obuna emas
    if (m.kind === "invites") {
      const need = m.target ?? 1;
      const have = Math.min(invitedCount(chatId), need);
      return { ok: have >= need, have, need };
    }
    return { ok: false }; // link — faqat claimMission (havola ochilganda)
  }
  const award = (m, chatId) => {
    if (!db.prepare("INSERT OR IGNORE INTO star_mission_done (mission_id, chat_id, stars, at) VALUES (?, ?, ?, ?)").run(m.id, chatId, m.stars, now()).changes) return false;
    tx(chatId, m.stars, "mission", String(m.id));
    return true;
  };
  const findUser = (text) => {
    const raw = String(text ?? "").trim();
    if (/^-?\d{5,15}$/.test(raw) && !typedPhone(raw)) return db.prepare("SELECT chat_id FROM drivers WHERE chat_id = ?").get(Number(raw));
    const username = /^@?[A-Za-z][A-Za-z0-9_]{3,31}$/.test(raw) ? raw.replace(/^@/, "").toLowerCase() : null;
    if (username) return db.prepare("SELECT chat_id FROM drivers WHERE lower(username) = ? ORDER BY updated_at DESC LIMIT 1").get(username);
    const phone = typedPhone(raw);
    return phone ? db.prepare("SELECT chat_id FROM drivers WHERE phone = ? ORDER BY updated_at DESC LIMIT 1").get(phone) : null;
  };

  return {
    // Boshqaruv markazi: missiyalar ro'yxati (nechta odam bajargani bilan)
    listMissions() {
      return db.prepare("SELECT m.*, (SELECT COUNT(*) FROM star_mission_done d WHERE d.mission_id = m.id) AS done FROM star_missions m ORDER BY m.id").all().map((m) => ({ ...missionRow(m), done: m.done }));
    },
    // → { mission } | { error }
    saveMission(input = {}) {
      const kind = MISSION_KINDS[input.kind] ? input.kind : null;
      const title = String(input.title ?? "").trim().slice(0, 80);
      const text = String(input.text ?? "").trim().slice(0, 300) || null;
      const stars = Math.round(Number(input.stars));
      if (!kind) return { error: "Missiya turini tanlang" };
      if (!title) return { error: "Missiya nomini yozing" };
      if (!Number.isFinite(stars) || stars < 1 || stars > 100000) return { error: "Yulduz soni 1 dan katta bo'lsin" };
      const target = MISSION_KINDS[kind].target ? Math.round(Number(input.target)) : null;
      if (MISSION_KINDS[kind].target && !(target >= 1 && target <= 10000)) return { error: "Nechta do'st kerakligini yozing" };
      const url = MISSION_KINDS[kind].url ? String(input.url ?? "").trim() : null;
      if (MISSION_KINDS[kind].url && !/^https:\/\/[^\s]{4,300}$/.test(url)) return { error: "Havola https:// bilan boshlansin" };
      const time = now();
      const id = Number(input.id) || null;
      if (id) {
        if (!db.prepare("UPDATE star_missions SET kind = ?, title = ?, text = ?, stars = ?, target = ?, url = ?, updated_at = ? WHERE id = ?").run(kind, title, text, stars, target, url, time, id).changes) return { error: "Missiya topilmadi" };
        return { mission: missionRow(db.prepare("SELECT * FROM star_missions WHERE id = ?").get(id)) };
      }
      const made = db.prepare("INSERT INTO star_missions (kind, title, text, stars, target, url, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(kind, title, text, stars, target, url, time, time).lastInsertRowid;
      return { mission: missionRow(db.prepare("SELECT * FROM star_missions WHERE id = ?").get(made)) };
    },
    setMissionOn(id, on) {
      return db.prepare("UPDATE star_missions SET enabled = ?, updated_at = ? WHERE id = ?").run(on ? 1 : 0, now(), id).changes > 0;
    },
    // Missiya o'chadi; berilgan yulduzlar va «kim bajargan» yozuvi qoladi (id qayta ishlatilmaydi — AUTOINCREMENT)
    deleteMission(id) {
      return db.prepare("DELETE FROM star_missions WHERE id = ?").run(id).changes > 0;
    },
    // Foydalanuvchiga: yoqilgan missiyalar holati bilan → [{ id, kind, title, text, stars, url, done, have, need }]
    missionsFor(chatId) {
      const done = new Set(db.prepare("SELECT mission_id FROM star_mission_done WHERE chat_id = ?").all(chatId).map((r) => r.mission_id));
      return db.prepare("SELECT * FROM star_missions WHERE enabled = 1 ORDER BY id").all().map((m) => {
        const state = done.has(m.id) ? { ok: true } : missionState(m, chatId);
        return { id: m.id, kind: m.kind, title: m.title, text: m.text ?? "", stars: m.stars, url: m.url ?? null, done: done.has(m.id), have: state.have ?? null, need: state.need ?? null };
      });
    },
    // O'zi tekshiriladigan missiyalar: bajarilganlari uchun yulduz (sahifa / /yulduz ochilganda). → [{ id, title, stars }]
    settleMissions(chatId) {
      if (!userRow(chatId)) return [];
      return atomic(() => {
        const given = [];
        const rows = db.prepare("SELECT * FROM star_missions m WHERE enabled = 1 AND kind <> 'link' AND NOT EXISTS (SELECT 1 FROM star_mission_done d WHERE d.mission_id = m.id AND d.chat_id = ?) ORDER BY id").all(chatId);
        for (const m of rows) if (missionState(m, chatId).ok && award(m, chatId)) given.push({ id: m.id, title: m.title, stars: m.stars });
        return given;
      });
    },
    // «Havolani ochish» missiyasi: bosilganda beriladi. → { ok, stars, balance } | { ok: false }
    claimMission(chatId, id) {
      return atomic(() => {
        const m = db.prepare("SELECT * FROM star_missions WHERE id = ? AND enabled = 1").get(id);
        if (!m || !userRow(chatId)) return { ok: false, error: "mission" };
        if (m.kind !== "link" && !missionState(m, chatId).ok) return { ok: false, error: "not_done" };
        if (!award(m, chatId)) return { ok: false, error: "done" };
        return { ok: true, stars: m.stars, title: m.title, balance: balance(chatId) };
      });
    },
    // Boshqaruv markazi: id / @username / telefon bo'yicha odam → chat id | null
    findStarUser(text) {
      return findUser(text)?.chat_id ?? null;
    },
    // Boshqaruv markazi: kimda nechta va oxirgi harakatlar
    starHolders({ limit = 30 } = {}) {
      return db.prepare("SELECT t.chat_id AS chatId, d.name, d.username, SUM(t.amount) AS balance FROM star_tx t LEFT JOIN drivers d ON d.chat_id = t.chat_id GROUP BY t.chat_id HAVING balance > 0 ORDER BY balance DESC LIMIT ?").all(limit);
    },
    starLog({ limit = 40 } = {}) {
      return db.prepare("SELECT t.id, t.chat_id AS chatId, d.name, d.username, t.amount, t.kind, t.created_at AS at FROM star_tx t LEFT JOIN drivers d ON d.chat_id = t.chat_id ORDER BY t.id DESC LIMIT ?").all(limit);
    },
    starSettings: settings,
    setStarSettings(input) {
      const current = settings();
      const merged = { ...current, ...(input ?? {}), cash: { ...current.cash, ...(input?.cash ?? {}) }, prices: { pro: { ...current.prices.pro, ...(input?.prices?.pro ?? {}) }, max: { ...current.prices.max, ...(input?.prices?.max ?? {}) } } };
      const value = cleanStarSettings(merged);
      db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)").run(SETTINGS_KEY, JSON.stringify(value));
      return value;
    },
    starOffers: offers,
    starBalance: balance,
    // Naqdga sotish sozlamasi: { price, packs, min } (price 0 — sotilmaydi)
    starCash: () => settings().cash,
    // Shu odam yulduz sotib ola oladimi (2026-12-12, Azimjon: «sotib olishi uchun ham guruh/kanallarga a'zo va kontakt
    // ulashgan bo'lishi kerak»). member — hozirgina tekshirilgan a'zolik (true | false | null = tekshirib bo'lmadi: unda
    // botning oxirgi yozgani — drivers.sub_ok — ishlatiladi; u ham yo'q bo'lsa to'silmaydi).
    // → { ok: true } | { ok: false, error: "off" | "no_user" | "phone" | "sub", missing }
    starBuyCheck(chatId, { member = null, missing = null } = {}) {
      if (!(settings().cash.price > 0)) return { ok: false, error: "off" };
      const user = db.prepare("SELECT chat_id, phone, sub_ok, sub_missing, deleted_at FROM drivers WHERE chat_id = ?").get(chatId);
      if (!user || user.deleted_at != null) return { ok: false, error: "no_user" };
      if (!user.phone) return { ok: false, error: "phone" };
      const isMember = member ?? (user.sub_ok == null ? null : user.sub_ok === 1);
      if (isMember === false) {
        let list = missing;
        if (!list) try { list = JSON.parse(user.sub_missing ?? "[]"); } catch { list = []; }
        return { ok: false, error: "sub", missing: Array.isArray(list) ? list : [] };
      }
      return { ok: true };
    },
    // Tasdiqlangan naqd to'lov uchun yulduz (plans.js decidePayment chaqiradi). Bir to'lov — bir marta. → balans | null
    creditStarPayment(paymentId, chatId, stars) {
      return atomic(() => {
        if (db.prepare("SELECT 1 FROM star_tx WHERE kind = 'cash' AND ref = ?").get(String(paymentId))) return null;
        if (!userRow(chatId) || !(stars > 0)) return null;
        tx(chatId, stars, "cash", String(paymentId));
        return balance(chatId);
      });
    },
    // Aldov aniqlandi (to'lov tasdiqlangandan keyin pul tushmagani bilindi): shu to'lov bergan yulduzlardan balansda
    // qolgani qaytarib olinadi (sarflab bo'lingani — yo'q). → olingan son
    revokeStarPayment(paymentId, chatId) {
      return atomic(() => {
        // Avval ishlatilmagan sovg'a kodlari bekor qilinadi (yulduzi balansga qaytadi) — aks holda aldoqchi
        // yulduzni kodga «yashirib», keyin kodni ishlatishi yoki sotishi mumkin edi
        const time = now();
        for (const g of db.prepare("SELECT * FROM star_gifts WHERE from_id = ? AND used_at IS NULL AND refunded_at IS NULL").all(chatId)) {
          db.prepare("UPDATE star_gifts SET refunded_at = ? WHERE code = ?").run(time, g.code);
          tx(chatId, g.stars, "refund", g.code);
        }
        const given = db.prepare("SELECT COALESCE(SUM(amount), 0) AS n FROM star_tx WHERE kind IN ('cash', 'cash_back') AND ref = ?").get(String(paymentId)).n;
        const take = Math.min(given, Math.max(0, balance(chatId)));
        if (take > 0) tx(chatId, -take, "cash_back", String(paymentId));
        return take;
      });
    },

    // Yulduz qo'shish / ayirish (taklif mukofoti, boshqaruv markazi). told — odamga yoziladigan yangilik (bo'lsa)
    addStars(chatId, amount, kind, ref = null, told = null) {
      const n = Math.round(Number(amount));
      if (!Number.isFinite(n) || n === 0 || !userRow(chatId)) return null;
      return atomic(() => {
        tx(chatId, n, kind, ref == null ? null : String(ref));
        if (told) news(chatId, { ...told, stars: n });
        return balance(chatId);
      });
    },
    // Shu turdagi yulduzlar shu vaqtdan beri (oylik chegara uchun)
    starsEarnedSince(chatId, kind, since) {
      return db.prepare("SELECT COALESCE(SUM(amount), 0) AS n FROM star_tx WHERE chat_id = ? AND kind = ? AND amount > 0 AND created_at > ?").get(chatId, kind, since).n;
    },

    // Account sahifasi: balans, takliflar, oxirgi harakatlar, o'zi yaratgan sovg'a kodlari
    starInfo(chatId) {
      atomic(() => expire(chatId));
      const earned = this.settleMissions(chatId);
      return {
        send: STAR_SEND, // bir-biriga jo'natish qoidalari (sahifa uchun)
        earned, // hozirgina berilgan missiya yulduzlari (sahifa «🎉 +N ⭐» deb ko'rsatadi)
        missions: this.missionsFor(chatId),
        balance: balance(chatId),
        offers: offers(),
        giftDays: settings().giftDays,
        cash: settings().cash,
        history: db.prepare("SELECT id, amount, kind, ref, created_at FROM star_tx WHERE chat_id = ? ORDER BY id DESC LIMIT 20").all(chatId)
          .map((r) => ({ id: r.id, amount: r.amount, kind: r.kind, at: r.created_at, ref: r.kind === "buy" ? r.ref : null })),
        gifts: db.prepare("SELECT * FROM star_gifts WHERE from_id = ? ORDER BY created_at DESC LIMIT 20").all(chatId).map(giftRow),
      };
    },

    // O'ziga obuna. → { ok, plan, days, until, balance } | { ok: false, error: "offer" | "balance" | "higher" | "forever" | "no_user", need? }
    buyWithStars(chatId, wantPlan, period) {
      return atomic(() => {
        const offer = offerOf(wantPlan, period);
        if (!offer) return { ok: false, error: "offer" };
        const have = balance(chatId);
        if (have < offer.stars) return { ok: false, error: "balance", need: offer.stars - have };
        const made = grant(chatId, offer.plan, offer.days, now());
        if (made.error) return { ok: false, error: made.error };
        tx(chatId, -offer.stars, "buy", `${offer.plan}:${offer.period}`);
        return { ok: true, ...made, stars: offer.stars, balance: have - offer.stars };
      });
    },

    // Sovg'a kodi. → { ok, code, expiresAt, balance, … } | { ok: false, error: "offer" | "balance", need? }
    createStarGift(chatId, wantPlan, period) {
      return atomic(() => {
        const offer = offerOf(wantPlan, period);
        if (!offer) return { ok: false, error: "offer" };
        const have = balance(chatId);
        if (have < offer.stars) return { ok: false, error: "balance", need: offer.stars - have };
        const time = now();
        let code = newStarCode();
        while (db.prepare("SELECT 1 FROM star_gifts WHERE code = ?").get(code)) code = newStarCode();
        const expiresAt = time + settings().giftDays * DAY;
        db.prepare("INSERT INTO star_gifts (code, from_id, plan, days, stars, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(code, chatId, offer.plan, offer.days, offer.stars, time, expiresAt);
        tx(chatId, -offer.stars, "gift_code", code);
        return { ok: true, code, plan: offer.plan, days: offer.days, stars: offer.stars, expiresAt, balance: have - offer.stars };
      });
    },

    // O'zi yaratgan, hali ishlatilmagan kodni bekor qilish — yulduzlar qaytadi. → { ok, balance } | { ok: false }
    cancelStarGift(chatId, text) {
      const code = normalizeStarCode(text);
      if (!code) return { ok: false, error: "code" };
      return atomic(() => {
        const g = db.prepare("SELECT * FROM star_gifts WHERE code = ? AND from_id = ?").get(code, chatId);
        if (!g || g.used_at != null || g.refunded_at != null) return { ok: false, error: g?.used_at != null ? "used" : "code" };
        db.prepare("UPDATE star_gifts SET refunded_at = ? WHERE code = ?").run(now(), code);
        tx(chatId, g.stars, "refund", code);
        return { ok: true, stars: g.stars, balance: balance(chatId) };
      });
    },

    // Kodni ishlatish. → { ok, plan, days, until, from } | { ok: false, error: "code" | "used" | "expired" | "own" | "higher" | "forever" | "no_user" }
    // «higher» / «forever» — kod YONMAYDI: obunasi tugagach ishlatsa bo'ladi (yoki boshqaga bersa)
    redeemStarGift(chatId, text) {
      const code = normalizeStarCode(text);
      if (blocked(chatId, "code")) return { ok: false, error: "wait" };
      // Yulduz promokodi (boshqaruv markazida yaratilgan; promos.js): shu maydonga yozilsa ham ishlaydi → { ok, stars, balance, promo }
      // Yozilishdagi mayda farqlar kechiriladi (Azimjon, 2026-12-13: «FOR-ME-ONCE» ni kiritdi — «topilmadi»): bo'sh joy,
      // har xil chiziqcha (– — ‑), qo'shtirnoq, pastki chiziq va kirill o'xshash harflari (О, Е, М, С…) farq qilmaydi.
      // Avval aynan o'zi; bo'lmasa — belgilarsiz solishtirganda YAGONA mos kelgan kod (ikkitasi mos kelsa — hech biri)
      const word = String(text ?? "").replace(/\s+/g, "").toUpperCase();
      const key = starPromoKey(text);
      let starPromo = null;
      try {
        if (key.length >= 3 && key.length <= 24) {
          const rows = db.prepare("SELECT code FROM promo_codes WHERE stars IS NOT NULL").all();
          const loose = rows.filter((r) => starPromoKey(r.code) === key);
          starPromo = rows.find((r) => r.code === word) ?? (loose.length === 1 ? loose[0] : null);
        }
      } catch {
        starPromo = null; // promo_codes jadvali yo'q (eski baza)
      }
      if (starPromo && this.activatePromoCode) {
        const r = this.activatePromoCode(chatId, starPromo.code);
        if (r.ok) return { ok: true, stars: r.stars, balance: r.balance, promo: r.code.code };
        return { ok: false, error: { off: "promo_off", wait: "promo_wait", done: "expired", full: "promo_full", used: "promo_used", no_user: "no_user" }[r.error] ?? "code" };
      }
      if (!code) {
        strike(chatId, "code");
        return { ok: false, error: "code" };
      }
      return atomic(() => {
        const time = now();
        const g = db.prepare("SELECT * FROM star_gifts WHERE code = ?").get(code);
        if (!g) {
          strike(chatId, "code"); // mavjud bo'lmagan kod — taxmin qilib ko'rish urinishi
          return { ok: false, error: "code" };
        }
        if (g.used_at != null) return { ok: false, error: "used" };
        if (g.refunded_at != null || g.expires_at <= time) return { ok: false, error: "expired" };
        if (g.from_id === Number(chatId)) return { ok: false, error: g.plan === STAR_CODE_PLAN ? "code_own" : "own" };
        // Yulduz kodi (createStarCode): obuna emas, yulduzning o'zi tushadi
        if (g.plan === STAR_CODE_PLAN) {
          if (!userRow(chatId) || userRow(chatId).deleted_at != null) return { ok: false, error: "no_user" };
          db.prepare("UPDATE star_gifts SET to_id = ?, used_at = ? WHERE code = ?").run(chatId, time, code);
          tx(chatId, g.stars, "receive", code);
          news(g.from_id, { type: "used", plan: g.plan, days: 0, stars: g.stars, by: nameOf(userRow(chatId)) });
          return { ok: true, stars: g.stars, balance: balance(chatId), from: nameOf(userRow(g.from_id)), fromUsername: userRow(g.from_id)?.username ?? null, starCode: true };
        }
        const made = grant(chatId, g.plan, g.days, time);
        if (made.error) return { ok: false, error: made.error };
        db.prepare("UPDATE star_gifts SET to_id = ?, used_at = ? WHERE code = ?").run(chatId, time, code);
        news(g.from_id, { type: "used", plan: g.plan, days: g.days, by: nameOf(userRow(chatId)) });
        return { ok: true, ...made, from: nameOf(userRow(g.from_id)), fromUsername: userRow(g.from_id)?.username ?? null };
      });
    },

    // Yulduz jo'natish — KOD orqali (Azimjon, 2026-12-13: «username/telefon o'rniga promokod kabi qilsak»): yulduz hisobdan
    // yechiladi va 16 belgili bir martalik kod beriladi; kodni kim birinchi kiritsa (bizning foydalanuvchi) — o'sha oladi.
    // Ishlatilmagan kod bekor qilinsa yoki muddati o'tsa — yulduz qaytadi (cancelStarGift / expire). Kunlik chegara: STAR_SEND.
    // → { ok, code, stars, expiresAt, balance } | { ok: false, error: "amount" | "phone" | "balance" | "send_limit" | "no_user" }
    createStarCode(chatId, amount) {
      const n = Number(amount);
      if (!Number.isSafeInteger(n) || n < STAR_SEND.min || n > STAR_SEND.max) return { ok: false, error: "amount" };
      return atomic(() => {
        const me = db.prepare("SELECT chat_id, phone FROM drivers WHERE chat_id = ? AND deleted_at IS NULL").get(chatId);
        if (!me) return { ok: false, error: "no_user" };
        if (!me.phone) return { ok: false, error: "phone" };
        const have = balance(chatId);
        if (have < n) return { ok: false, error: "balance", need: n - have };
        const time = now();
        // Kunlik chegara: bekor qilingan / qaytarilgan kodlar hisobga kirmaydi
        const day = db.prepare("SELECT COUNT(*) AS times, COALESCE(SUM(stars), 0) AS stars FROM star_gifts WHERE from_id = ? AND plan = ? AND refunded_at IS NULL AND created_at > ?").get(chatId, STAR_CODE_PLAN, time - DAY);
        if (day.times >= STAR_SEND.perDay || day.stars + n > STAR_SEND.starsPerDay) return { ok: false, error: "send_limit" };
        let code = newStarCode();
        while (db.prepare("SELECT 1 FROM star_gifts WHERE code = ?").get(code)) code = newStarCode();
        const expiresAt = time + settings().giftDays * DAY;
        db.prepare("INSERT INTO star_gifts (code, from_id, plan, days, stars, created_at, expires_at) VALUES (?, ?, ?, 0, ?, ?, ?)").run(code, chatId, STAR_CODE_PLAN, n, time, expiresAt);
        tx(chatId, -n, "send", code);
        return { ok: true, code, stars: n, expiresAt, balance: have - n };
      });
    },

    // Yulduzning o'zini boshqa foydalanuvchiga jo'natish (@username yoki telefon; u bizda ro'yxatda bo'lishi shart).
    // → { ok, to, stars, balance } | { ok: false, error: "amount" | "phone" | "target" | "balance" | "send_limit" | "wait"
    //   | "send_not_found" | "send_own" | "no_user" }
    sendStars(chatId, target, amount) {
      const n = Number(amount);
      if (!Number.isSafeInteger(n) || n < STAR_SEND.min || n > STAR_SEND.max) return { ok: false, error: "amount" };
      const text = String(target ?? "").trim();
      const username = /^@?[A-Za-z][A-Za-z0-9_]{3,31}$/.test(text) ? text.replace(/^@/, "").toLowerCase() : null;
      const phone = username ? null : typedPhone(text);
      if (!username && !phone) return { ok: false, error: "target" };
      return atomic(() => {
        const me = db.prepare("SELECT chat_id, phone FROM drivers WHERE chat_id = ? AND deleted_at IS NULL").get(chatId);
        if (!me) return { ok: false, error: "no_user" };
        if (!me.phone) return { ok: false, error: "phone" };
        // Avval balans (yulduzi yo'q odam «bu raqam botda bormi» ni bilib ololmaydi), keyin kunlik chegara
        const have = balance(chatId);
        if (have < n) return { ok: false, error: "balance", need: n - have };
        const day = db.prepare("SELECT COUNT(*) AS times, COALESCE(-SUM(amount), 0) AS stars FROM star_tx WHERE chat_id = ? AND kind = 'send' AND created_at > ?").get(chatId, now() - DAY);
        if (day.times >= STAR_SEND.perDay || day.stars + n > STAR_SEND.starsPerDay) return { ok: false, error: "send_limit" };
        if (blocked(chatId, "lookup")) return { ok: false, error: "wait" };
        // Faqat bizning foydalanuvchi: bazada bor, hisobini o'chirmagan va bloklanmagan
        const to = db
          .prepare(
            `SELECT d.chat_id FROM drivers d WHERE ${username ? "lower(d.username) = ?" : "d.phone = ?"} AND d.deleted_at IS NULL AND d.chat_id > 0
               AND NOT EXISTS (SELECT 1 FROM bans b WHERE b.chat_id = d.chat_id) ORDER BY d.updated_at DESC LIMIT 1`,
          )
          .get(username ?? phone);
        if (!to) {
          strike(chatId, "lookup");
          return { ok: false, error: "send_not_found" };
        }
        if (to.chat_id === Number(chatId)) return { ok: false, error: "send_own" };
        tx(chatId, -n, "send", String(to.chat_id));
        tx(to.chat_id, n, "receive", String(chatId));
        news(to.chat_id, { type: "earn", why: "send", stars: n, note: `Kimdan: ${nameOf(userRow(chatId)) ?? "foydalanuvchi"}` });
        return { ok: true, stars: n, to: nameOf(userRow(to.chat_id)), balance: have - n };
      });
    },

    // @username yoki telefon bo'yicha darhol sovg'a (odam botda bo'lishi kerak).
    // → { ok, to, plan, days, until, balance } | { ok: false, error: "offer" | "balance" | "target" | "not_found" | "own" | "higher" | "forever" }
    giftStarsTo(chatId, wantPlan, period, target) {
      const text = String(target ?? "").trim();
      const username = /^@?[A-Za-z][A-Za-z0-9_]{3,31}$/.test(text) ? text.replace(/^@/, "").toLowerCase() : null;
      const phone = username ? null : typedPhone(text);
      if (!username && !phone) return { ok: false, error: "target" };
      return atomic(() => {
        const offer = offerOf(wantPlan, period);
        if (!offer) return { ok: false, error: "offer" };
        // Avval balans: yulduzi yetmaydigan odam «bu raqam / username botda bormi» degan javobni ololmaydi
        const have = balance(chatId);
        if (have < offer.stars) return { ok: false, error: "balance", need: offer.stars - have };
        if (blocked(chatId, "lookup")) return { ok: false, error: "wait" };
        const to = username
          ? db.prepare("SELECT chat_id FROM drivers WHERE lower(username) = ? AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 1").get(username)
          : db.prepare("SELECT chat_id FROM drivers WHERE phone = ? AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 1").get(phone);
        if (!to) {
          strike(chatId, "lookup");
          return { ok: false, error: "not_found" };
        }
        if (to.chat_id === Number(chatId)) return { ok: false, error: "own" };
        const made = grant(to.chat_id, offer.plan, offer.days, now());
        if (made.error) return { ok: false, error: made.error };
        tx(chatId, -offer.stars, "gift_direct", String(to.chat_id));
        news(to.chat_id, { type: "gift", plan: offer.plan, days: offer.days, until: made.until, from: nameOf(userRow(chatId)) });
        return { ok: true, ...made, stars: offer.stars, to: nameOf(userRow(to.chat_id)), balance: have - offer.stars };
      });
    },

    // Muddati o'tgan kodlar (bot har 10 daqiqada) → nechta qaytarildi
    expireStarGifts() {
      return atomic(() => expire());
    },

    // Odamga hali aytilmagan yangiliklar (bot bir marta yozadi) → [{ type, … }]
    takeStarNews(chatId) {
      const rows = db.prepare("SELECT id, data FROM star_news WHERE chat_id = ? AND told_at IS NULL ORDER BY id").all(chatId);
      db.prepare("UPDATE star_news SET told_at = ? WHERE chat_id = ? AND told_at IS NULL").run(now(), chatId);
      return rows.map((r) => ({ ...JSON.parse(r.data), balance: balance(chatId) }));
    },

    // Shubhali tez yig'ish: oxirgi 24 soatda taklif (a'zolik) uchun `min` va undan ko'p yulduz olganlar — yordamchi
    // egasiga xabar beradi (soxta akkauntlar bilan yig'ish belgisi). → [{ chatId, name, username, stars }]
    starAlerts({ min = 30, sinceMs = 24 * 60 * 60 * 1000 } = {}) {
      return db.prepare(
        `SELECT t.chat_id AS chatId, d.name, d.username, SUM(t.amount) AS stars FROM star_tx t LEFT JOIN drivers d ON d.chat_id = t.chat_id
         WHERE t.kind = 'invite_join' AND t.amount > 0 AND t.created_at > ? GROUP BY t.chat_id HAVING stars >= ? ORDER BY stars DESC LIMIT 20`,
      ).all(now() - sinceMs, min);
    },

    // Boshqaruv markazi: jami
    starTotals() {
      const t = db.prepare("SELECT COALESCE(SUM(CASE WHEN amount > 0 AND kind <> 'refund' THEN amount ELSE 0 END), 0) AS earned, COALESCE(SUM(amount), 0) AS held, COUNT(DISTINCT chat_id) AS users FROM star_tx").get();
      const g = db.prepare("SELECT COUNT(*) AS codes, COALESCE(SUM(used_at IS NOT NULL), 0) AS used FROM star_gifts").get();
      return { earned: t.earned, held: t.held, users: t.users, codes: g.codes, used: g.used };
    },
  };
}

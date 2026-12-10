// Aksiyalar va chegirmalar (2026-12-10, Azimjon: «dashboardga kun oy yilni belgilab avtomatik bildirishnoma jo'natadigan qil
// … 1 ta rasm, Title * va desc * … sensiz ham men shunaqa avtomatik narsalar, chegirmalar, challengelar o'tkaza olay …
// chegirma aktiv bo'lsa Sarvar 49 emas 29 mingni ham qabul qiladigan bo'lsin»).
//
// Bitta aksiya = bot orqali boradigan xabar (sarlavha + matn + ixtiyoriy 1 ta rasm) va uning ta'siri:
//   notice   — faqat xabar;
//   gift     — xabar + sovg'a obuna: `giftDays` kun Pro (Free → Pro; muddatli Pro / Max — ustiga qo'shiladi;
//              muddatsiz obunasi borlarga yuborilmaydi — ularga beradigan narsa yo'q);
//   discount — xabar + [startAt, endAt) oralig'ida obuna narxlari `prices` ga tushadi. store.planSettings() shu narxni
//              qaytaradi, shuning uchun sayt, Mini App, yordamchi «Sarvar» va claimPayment — hammasi bir xil narxni ko'radi.
//
// Kimga: FAQAT raqamini ulashganlarga (phone IS NOT NULL), bloklanmagan, hisobini o'chirmagan; audience — hammasi yoki
// bitta rol. Har kishiga har aksiya bir marta (promo_sends).
// Qachon: startAt da boshlanadi. endAt bo'lmasa — o'sha paytdagi hamma mos odamga yuborilib, tugaydi. endAt bo'lsa —
// shu vaqtgacha yangi mos bo'lganlar ham (masalan, raqamini endi ulashgan) oladi: «yakshanbagacha raqam ulashing» kabi.
// Yuborishni bot qiladi (apps/bot/src/promos.js): bu fayl — faqat baza va qoidalar.
import { effectivePlan } from "./plans.js";

const DAY = 24 * 60 * 60 * 1000;
export const PROMO_KINDS = ["notice", "gift", "discount"];
export const PROMO_AUDIENCES = ["all", "haydovchi", "yuk_beruvchi"];
export const PROMO_TITLE_MAX = 120;
export const PROMO_TEXT_MAX = 850; // rasm bilan ketadi: Telegram rasm izohi 1024 belgigacha (sarlavha + sovg'a qatori bilan)
const PRICE_KEYS = [["prices", "pro"], ["prices", "max"], ["week", "pro"], ["week", "max"]];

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
  PRIMARY KEY (promo_id, chat_id)
);`;

const parse = (text) => {
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
};

const cleanPrices = (input) => {
  const out = { prices: { pro: 0, max: 0 }, week: { pro: 0, max: 0 } };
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
  const value = { kind, title, text, audience: PROMO_AUDIENCES.includes(input.audience) ? input.audience : "all", startAt, endAt, giftDays: null, prices: null };
  if (kind === "gift") {
    const days = Math.round(Number(input.giftDays));
    if (!Number.isFinite(days) || days < 1 || days > 366) return { error: "Sovg'a necha kunligini yozing (1–366)" };
    value.giftDays = days;
  }
  if (kind === "discount") {
    if (endAt == null) return { error: "Chegirma qachon tugashini belgilang" };
    const prices = cleanPrices(input.prices);
    const set = PRICE_KEYS.filter(([g, p]) => prices[g][p] > 0);
    if (!set.length) return { error: "Kamida bitta chegirmali narxni yozing" };
    for (const [g, p] of set) {
      const normal = base?.[g]?.[p] || 0;
      const name = `${p === "max" ? "Max" : "Pro"} ${g === "week" ? "haftalik" : "oylik"}`;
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
  const out = { ...settings, prices: { ...settings.prices }, week: { ...settings.week } };
  let changed = false;
  for (const [g, k] of PRICE_KEYS) {
    const cut = discount.prices[g][k];
    if (cut > 0 && settings[g][k] > 0 && cut < settings[g][k]) {
      out[g][k] = cut;
      changed = true;
    }
  }
  if (!changed) return settings;
  out.discount = { title: discount.title, until: discount.until, base: { prices: { ...settings.prices }, week: { ...settings.week } } };
  return out;
}

// Aksiyaning hozirgi holati: off — to'xtatilgan; wait — hali boshlanmagan; run — yuborilmoqda / amal qilmoqda; done — tugagan
export function promoState(promo, time) {
  if (promo.status === "off") return "off";
  if (time < promo.startAt) return "wait";
  if (promo.endAt != null) return time < promo.endAt ? "run" : "done";
  return promo.doneAt != null ? "done" : "run";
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
    startAt: row.start_at,
    endAt: row.end_at ?? null,
    giftDays: row.gift_days ?? null,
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

  // Shu aksiyani hali olmagan mos odamlar. gift — muddatsiz obunasi borlar kirmaydi
  const pendingSql = (promo) => `
    SELECT drivers.chat_id FROM drivers
    WHERE drivers.phone IS NOT NULL AND drivers.deleted_at IS NULL AND drivers.chat_id > 0 AND ${notBanned}
      ${promo.audience === "all" ? "" : "AND drivers.role = ?"}
      ${promo.kind === "gift" ? "AND NOT (COALESCE(drivers.plan, 'free') <> 'free' AND drivers.plan_until IS NULL)" : ""}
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
      const args = [v.kind, v.title, v.text, v.audience, v.startAt, v.endAt, v.giftDays, v.prices ? JSON.stringify(v.prices) : null, time];
      if (old) {
        db.prepare("UPDATE promos SET kind = ?, title = ?, text = ?, audience = ?, start_at = ?, end_at = ?, gift_days = ?, prices = ?, updated_at = ? WHERE id = ?").run(...args, id);
        return { ok: true, promo: get(id) };
      }
      const newId = db
        .prepare("INSERT INTO promos (kind, title, text, audience, start_at, end_at, gift_days, prices, updated_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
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
        const user = db.prepare("SELECT plan, plan_until FROM drivers WHERE chat_id = ?").get(chatId);
        const fresh = user && db.prepare("INSERT OR IGNORE INTO promo_sends (promo_id, chat_id, at) VALUES (?, ?, ?)").run(id, chatId, time).changes > 0;
        if (!fresh) {
          db.exec("ROLLBACK");
          return null;
        }
        let granted = {};
        if (promo.kind === "gift") {
          const active = effectivePlan(user, time);
          if (active !== "free" && user.plan_until == null) granted = { plan: active, until: null };
          else {
            const free = active === "free";
            const plan = free ? "pro" : active;
            const until = (free ? time : user.plan_until) + promo.giftDays * DAY;
            if (free) db.prepare("UPDATE drivers SET plan = ?, plan_until = ?, plan_days = ?, updated_at = ? WHERE chat_id = ?").run(plan, until, promo.giftDays, time, chatId);
            else db.prepare("UPDATE drivers SET plan_until = ?, updated_at = ? WHERE chat_id = ?").run(until, time, chatId);
            db.prepare("UPDATE promo_sends SET plan = ?, plan_until = ? WHERE promo_id = ? AND chat_id = ?").run(plan, until, id, chatId);
            db.prepare("INSERT INTO user_events (chat_id, type, detail, at) VALUES (?, 'promo_gift', ?, ?)").run(chatId, JSON.stringify({ promo: id, title: promo.title, days: promo.giftDays, plan, until }), time);
            granted = { plan, until };
          }
        }
        db.exec("COMMIT");
        return granted;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    finishPromoSend(id, chatId, ok) {
      db.prepare("UPDATE promo_sends SET ok = ? WHERE promo_id = ? AND chat_id = ?").run(ok ? 1 : 0, id, chatId);
    },
    // Bir martalik aksiya (endAt yo'q): hamma olib bo'ldi
    finishPromo(id) {
      db.prepare("UPDATE promos SET done_at = ?, updated_at = ? WHERE id = ? AND done_at IS NULL").run(now(), now(), id);
      touch(id);
    },
    // Jonli yangilanish belgisi (admin.js changeMarks)
    promoMark() {
      return Object.values(db.prepare("SELECT COUNT(*), MAX(updated_at) FROM promos").get()).join("|") + "|" + Object.values(db.prepare("SELECT COUNT(*), SUM(ok) FROM promo_sends").get()).join("|");
    },
  };
}

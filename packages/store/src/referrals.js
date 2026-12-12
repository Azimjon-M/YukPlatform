// Do'stlarni taklif qilish (2026-12-03, Azimjon: «Bizga invite link kerak … odam qo'shgan va kanal guruhimizga a'zo
// bo'lganini check qiladigan … obuna sotib olsa faqat 1 martalik haftalik Pro avtomatik beriladigan»).
//
// Har foydalanuvchining o'z havolasi bor: t.me/<bot>?start=ref_<kod> (kod — chat id, 36 lik sanoqda).
//   1. YANGI odam (bazada umuman bo'lmagan) shu havola bilan botga kirdi → referrals qatori (bir odam — bir marta,
//      birinchi havola yutadi; o'zini o'zi taklif qila olmaydi).
//   2. U majburiy kanal va guruhga a'zo bo'ldi (bot getChatMember bilan tekshiradi) → joined_at: «hisobga o'tdi».
//      Mukofot berilguncha chiqib ketsa (left_at) — hisobdan chiqadi; qaytsa — yana hisobda.
//   3. Hisobdagilar `per` taga yetsa → taklif qiluvchiga `days` kun Pro; o'sha `per` tasi «ishlatildi» (counted_at).
//   4. Taklif qilingan odamning to'lovi birinchi marta tasdiqlansa → taklif qiluvchiga yana `buyDays` kun Pro
//      (har do'st uchun faqat bir marta; plans.js decidePayment chaqiradi).
// Soxta akkauntlar bilan cheksiz Pro yig'ilmasin: a'zolik uchun mukofot 30 kun ichida ko'pi bilan `monthLimit` kun
// (0 — cheklovsiz); chegaradan oshgani yo'qolmaydi — navbatda turadi, joy ochilganda beriladi.
//
// Mukofot kunlari (grantBonus): Free → Pro; muddatli Pro / Max — o'sha obunaning ustiga qo'shiladi; muddatsiz
// (qo'lda berilgan) obuna — o'zgarmaydi.
import { effectivePlan } from "./plans.js";

const DAY = 24 * 60 * 60 * 1000;
const SETTINGS_KEY = "invite_settings";
export const INVITE_PREFIX = "ref_";
// mode (2026-12-12): "stars" — mukofot yulduzcha bilan (stars.js: har a'zo bo'lgan do'st uchun joinStars, do'st obuna
// olsa buyStars; 30 kunda a'zolik uchun ko'pi bilan monthStars, 0 — cheklovsiz); "days" — avvalgidek Pro kunlari
export const DEFAULT_INVITE_SETTINGS = { enabled: true, mode: "stars", joinStars: 1, buyStars: 5, monthStars: 50, needPhone: true, per: 5, days: 7, buyDays: 7, monthLimit: 28 };

export const inviteCode = (chatId) => `${INVITE_PREFIX}${Number(chatId).toString(36)}`;
// "ref_1z141z" → chat id | null. Faqat musbat (shaxsiy chat) id
export function inviterOf(code) {
  const text = String(code ?? "").trim().toLowerCase();
  const body = text.startsWith(INVITE_PREFIX) ? text.slice(INVITE_PREFIX.length) : text;
  if (!/^[0-9a-z]{1,12}$/.test(body)) return null;
  const id = parseInt(body, 36);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export function cleanInviteSettings(input = {}) {
  const num = (value, fallback, min, max) => {
    const n = Math.round(Number(value));
    return value != null && value !== "" && Number.isFinite(n) && n >= min && n <= max ? n : fallback;
  };
  const d = DEFAULT_INVITE_SETTINGS;
  return {
    enabled: input.enabled !== false,
    mode: input.mode === "days" ? "days" : "stars",
    joinStars: num(input.joinStars, d.joinStars, 0, 1000),
    buyStars: num(input.buyStars, d.buyStars, 0, 10000),
    monthStars: num(input.monthStars, d.monthStars, 0, 100000),
    // Do'st telefon raqamini ulashgan bo'lsagina hisobga olinadi va bitta raqam faqat bir marta sanaladi (2026-12-12:
    // yulduzcha pulga teng — soxta / qayta ochilgan akkauntlar bilan yig'ishga qarshi)
    needPhone: input.needPhone !== false,
    per: num(input.per, d.per, 1, 1000),
    days: num(input.days, d.days, 1, 366),
    buyDays: num(input.buyDays, d.buyDays, 0, 366), // 0 — xarid uchun mukofot yo'q
    monthLimit: num(input.monthLimit, d.monthLimit, 0, 3660), // 0 — cheklovsiz
  };
}

export const REFERRALS_SQL = `
CREATE TABLE IF NOT EXISTS referrals (
  invitee_id INTEGER PRIMARY KEY,   -- taklif qilingan odam
  inviter_id INTEGER NOT NULL,      -- kim taklif qildi
  created_at INTEGER NOT NULL,      -- havola bilan kirgan vaqti
  joined_at INTEGER,                -- kanal va guruhga a'zoligi tasdiqlandi
  left_at INTEGER,                  -- mukofotga ishlatilguncha chiqib ketdi
  counted_at INTEGER,               -- mukofotga ishlatildi
  bought_at INTEGER,                -- to'lovi tasdiqlandi (xarid mukofoti berildi)
  told_at INTEGER                   -- a'zo bo'lgani taklif qiluvchiga aytildi
);
CREATE INDEX IF NOT EXISTS referrals_inviter ON referrals (inviter_id, joined_at);
CREATE TABLE IF NOT EXISTS referral_rewards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  inviter_id INTEGER NOT NULL,
  kind TEXT NOT NULL,               -- joins (per ta do'st a'zo bo'ldi) | buy (do'sti obuna oldi)
  days INTEGER NOT NULL,
  invitee_id INTEGER,               -- buy: qaysi do'sti
  plan TEXT,                        -- mukofotdan keyingi obuna
  plan_until INTEGER,               -- ...va muddati (NULL — muddatsiz obuna, o'zgarmadi)
  applied INTEGER NOT NULL DEFAULT 1, -- 0 — muddatsiz obunasi bor edi, kun qo'shilmadi
  created_at INTEGER NOT NULL,
  told_at INTEGER
);
CREATE INDEX IF NOT EXISTS referral_rewards_inviter ON referral_rewards (inviter_id, created_at);
`;

const NOTICE = "invite"; // bot_notices: bot taklif qiluvchiga yangilikni yozadi (apps/bot bot.js inviteNews)

export function createReferralQueries(db, now, starApi = null) {
  db.exec(REFERRALS_SQL);
  const hasPlanDays = db.prepare("PRAGMA table_info(drivers)").all().some((c) => c.name === "plan_days");

  const settings = () => {
    try {
      return cleanInviteSettings(JSON.parse(db.prepare("SELECT value FROM settings WHERE key = ?").get(SETTINGS_KEY)?.value ?? "{}"));
    } catch {
      return cleanInviteSettings();
    }
  };
  const notify = (chatId) => {
    const waiting = db.prepare("SELECT 1 FROM bot_notices WHERE chat_id = ? AND kind = ?").get(chatId, NOTICE);
    if (!waiting) db.prepare("INSERT INTO bot_notices (chat_id, kind, created_at) VALUES (?, ?, ?)").run(chatId, NOTICE, now());
  };

  // → { plan, until, applied } | null (foydalanuvchi yo'q)
  function grantBonus(chatId, days) {
    const user = db.prepare("SELECT plan, plan_until FROM drivers WHERE chat_id = ?").get(chatId);
    if (!user) return null;
    const time = now();
    const active = effectivePlan(user, time);
    if (active !== "free" && user.plan_until == null) return { plan: active, until: null, applied: false };
    const fresh = active === "free";
    const plan = fresh ? "pro" : active;
    const until = (fresh ? time : user.plan_until) + days * DAY;
    if (fresh && hasPlanDays) db.prepare("UPDATE drivers SET plan = ?, plan_until = ?, plan_days = ?, updated_at = ? WHERE chat_id = ?").run(plan, until, days, time, chatId);
    else db.prepare("UPDATE drivers SET plan = ?, plan_until = ?, updated_at = ? WHERE chat_id = ?").run(plan, until, time, chatId);
    return { plan, until, applied: true };
  }

  function reward(inviterId, kind, days, inviteeId = null) {
    const granted = grantBonus(inviterId, days);
    if (!granted) return null;
    const id = db
      .prepare("INSERT INTO referral_rewards (inviter_id, kind, days, invitee_id, plan, plan_until, applied, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(inviterId, kind, days, inviteeId, granted.plan, granted.until, granted.applied ? 1 : 0, now()).lastInsertRowid;
    notify(inviterId);
    return { id: Number(id), kind, days, ...granted };
  }

  // Mukofotga tayyor do'stlar. needPhone: do'st raqamini ulashgan va shu raqam avval boshqa taklifda sanalmagan bo'lsin
  const PHONE_OK = `EXISTS (SELECT 1 FROM drivers d WHERE d.chat_id = r.invitee_id AND d.phone IS NOT NULL AND d.deleted_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM referrals r2 JOIN drivers d2 ON d2.chat_id = r2.invitee_id WHERE d2.phone = d.phone AND r2.counted_at IS NOT NULL AND r2.invitee_id <> r.invitee_id))`;
  const ready = (inviterId) =>
    db.prepare(`SELECT r.invitee_id FROM referrals r WHERE r.inviter_id = ? AND r.joined_at IS NOT NULL AND r.left_at IS NULL AND r.counted_at IS NULL${settings().needPhone ? ` AND ${PHONE_OK}` : ""} ORDER BY r.joined_at, r.invitee_id`).all(inviterId);

  // Hisobdagilar `per` taga yetgan bo'lsa — mukofot (bir nechta bo'lishi mumkin). → berilgan mukofotlar
  // Bitta tranzaksiyada (BEGIN IMMEDIATE): bot va API — ikki alohida jarayon; ikkalasi bir vaqtda hisoblasa, o'sha
  // do'stlar uchun mukofot ikki marta berilishi mumkin edi. Ichma-ich chaqirilsa (tashqi tranzaksiya ochiq) — o'zi ochmaydi
  function settle(inviterId) {
    if (db.isTransaction) return settleNow(inviterId);
    db.exec("BEGIN IMMEDIATE");
    try {
      const given = settleNow(inviterId);
      db.exec("COMMIT");
      return given;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  // Yulduzcha rejimi: hisobdagi har do'st uchun darhol joinStars (oylik chegara to'lsa — navbatda qoladi)
  function settleStars(inviterId, { joinStars, monthStars }, stars) {
    const given = [];
    if (!joinStars || !stars?.addStars) return given;
    const mark = db.prepare("UPDATE referrals SET counted_at = ?, told_at = COALESCE(told_at, ?) WHERE invitee_id = ?");
    for (const row of ready(inviterId)) {
      if (monthStars > 0 && stars.starsEarnedSince(inviterId, "invite_join", now() - 30 * DAY) + joinStars > monthStars) break;
      const balance = stars.addStars(inviterId, joinStars, "invite_join", row.invitee_id, { type: "earn", why: "join" });
      if (balance == null) break;
      mark.run(now(), now(), row.invitee_id);
      given.push({ kind: "joins", stars: joinStars, balance });
    }
    return given;
  }
  function settleNow(inviterId) {
    const all = settings();
    const { enabled, per, days, monthLimit } = all;
    const given = [];
    if (!enabled) return given;
    if (all.mode === "stars") return settleStars(inviterId, all, starApi);
    for (;;) {
      const rows = ready(inviterId);
      if (rows.length < per) break;
      if (monthLimit > 0) {
        const recent = db.prepare("SELECT COALESCE(SUM(days), 0) AS n FROM referral_rewards WHERE inviter_id = ? AND kind = 'joins' AND created_at > ?").get(inviterId, now() - 30 * DAY).n;
        if (recent + days > monthLimit) break;
      }
      const made = reward(inviterId, "joins", days);
      if (!made) break;
      const mark = db.prepare("UPDATE referrals SET counted_at = ? WHERE invitee_id = ?");
      for (const row of rows.slice(0, per)) mark.run(now(), row.invitee_id);
      given.push(made);
    }
    return given;
  }

  return {
    inviteSettings: settings,
    setInviteSettings(input) {
      const value = cleanInviteSettings({ ...settings(), ...(input ?? {}) });
      db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)").run(SETTINGS_KEY, JSON.stringify(value));
      return value;
    },

    // Yangi odam havola bilan kirdi. Bot buni odamni bazaga YOZISHDAN OLDIN chaqiradi: bazada bor odam (eski
    // foydalanuvchi, hisobini o'chirib qaytgan) taklif qilingan hisoblanmaydi. → true (yozildi)
    addReferral(inviterId, inviteeId) {
      if (!settings().enabled || !inviterId || !inviteeId || Number(inviterId) === Number(inviteeId)) return false;
      if (db.prepare("SELECT 1 FROM drivers WHERE chat_id = ?").get(inviteeId)) return false;
      if (!db.prepare("SELECT 1 FROM drivers WHERE chat_id = ? AND deleted_at IS NULL").get(inviterId)) return false;
      return db.prepare("INSERT OR IGNORE INTO referrals (invitee_id, inviter_id, created_at) VALUES (?, ?, ?)").run(inviteeId, inviterId, now()).changes > 0;
    },

    // A'zoligi tasdiqlandi (bot members.js onChecked, har tekshiruvda — arzon: bitta qator). → berilgan mukofotlar
    referralJoined(inviteeId) {
      const row = db.prepare("SELECT inviter_id, joined_at, left_at, counted_at FROM referrals WHERE invitee_id = ?").get(inviteeId);
      if (!row || row.counted_at != null) return [];
      // A'zo bo'lib turibdi, lekin hali sanalmagan (masalan raqamini endi ulashdi yoki oylik chegara ochildi) — qayta hisob
      if (row.joined_at != null && row.left_at == null) return settle(row.inviter_id);
      if (row.joined_at == null) {
        db.prepare("UPDATE referrals SET joined_at = ?, left_at = NULL WHERE invitee_id = ?").run(now(), inviteeId);
        // Yulduzcha rejimida xabarni stars.js yozadi («⭐ +1 …») — ikki marta yozilmasin
        if (settings().mode !== "stars" || !settings().joinStars) notify(row.inviter_id);
      } else db.prepare("UPDATE referrals SET left_at = NULL WHERE invitee_id = ?").run(inviteeId);
      return settle(row.inviter_id);
    },

    // Do'st raqamini ulashdi (bot): A'ZOLIGI ALLAQACHON tasdiqlangan bo'lsagina qayta hisoblanadi — bu yerda a'zolik
    // belgilanmaydi (referralJoined dan farqi), aks holda raqam ulashish a'zolik shartini chetlab o'tar edi
    referralRecheck(inviteeId) {
      const row = db.prepare("SELECT inviter_id FROM referrals WHERE invitee_id = ? AND joined_at IS NOT NULL AND left_at IS NULL AND counted_at IS NULL").get(inviteeId);
      return row ? settle(row.inviter_id) : [];
    },

    // A'zo emas: mukofotga ishlatilmagan bo'lsa — hisobdan chiqadi
    referralLeft(inviteeId) {
      return db.prepare("UPDATE referrals SET left_at = ? WHERE invitee_id = ? AND joined_at IS NOT NULL AND left_at IS NULL AND counted_at IS NULL").run(now(), inviteeId).changes > 0;
    },

    // Taklif qilingan odamning to'lovi tasdiqlandi (plans.js decidePayment) — har do'st uchun bir marta. → mukofot | null
    referralBought(inviteeId) {
      const { enabled, buyDays, mode, buyStars } = settings();
      const row = db.prepare("SELECT inviter_id, bought_at FROM referrals WHERE invitee_id = ?").get(inviteeId);
      if (!enabled || !row || row.bought_at != null) return null;
      if (mode === "stars") {
        if (!buyStars || !starApi?.addStars) return null;
        db.prepare("UPDATE referrals SET bought_at = ? WHERE invitee_id = ?").run(now(), inviteeId);
        const balance = starApi.addStars(row.inviter_id, buyStars, "invite_buy", inviteeId, { type: "earn", why: "buy" });
        return balance == null ? null : { kind: "buy", stars: buyStars, balance };
      }
      if (!buyDays) return null;
      db.prepare("UPDATE referrals SET bought_at = ? WHERE invitee_id = ?").run(now(), inviteeId);
      return reward(row.inviter_id, "buy", buyDays, inviteeId);
    },

    // Navbatda qolgan mukofot (oylik chegara) — joy ochilgan bo'lsa beriladi
    settleInvites: settle,

    // Havola egasiga ko'rsatiladigan hisob (bot /taklif, ilova)
    inviteStats(chatId) {
      const s = settings();
      const c = db
        .prepare(
          `SELECT COUNT(*) AS invited,
                  COALESCE(SUM(joined_at IS NOT NULL AND left_at IS NULL), 0) AS joined,
                  COALESCE(SUM(joined_at IS NOT NULL AND left_at IS NULL AND counted_at IS NULL), 0) AS ready,
                  COALESCE(SUM(bought_at IS NOT NULL), 0) AS bought
           FROM referrals WHERE inviter_id = ?`,
        )
        .get(chatId);
      const r = db.prepare("SELECT COUNT(*) AS rewards, COALESCE(SUM(CASE WHEN applied THEN days ELSE 0 END), 0) AS days FROM referral_rewards WHERE inviter_id = ?").get(chatId);
      return {
        code: inviteCode(chatId),
        ...s,
        stars: starApi?.starBalance ? starApi.starBalance(chatId) : 0,
        invited: c.invited, // havola bilan kirganlar
        joined: c.joined, // kanal va guruhga a'zo bo'lganlar
        ready: c.ready, // keyingi mukofot uchun yig'ilgani (odatda < per; chegarada turgan bo'lsa — ko'proq)
        left: Math.max(0, s.per - c.ready), // keyingi mukofotgacha nechta do'st kerak
        waiting: c.ready >= s.per, // mukofot navbatda (oylik chegara)
        bought: c.bought,
        rewards: r.rewards,
        earnedDays: r.days,
      };
    },

    // Taklif qiluvchiga hali aytilmagan yangiliklar (bot bir marta yozadi). → { joined: son, rewards: [...] }
    takeInviteNews(chatId) {
      const time = now();
      const joined = db.prepare("UPDATE referrals SET told_at = ? WHERE inviter_id = ? AND joined_at IS NOT NULL AND told_at IS NULL").run(time, chatId).changes;
      const rewards = db.prepare("SELECT id, kind, days, plan, plan_until, applied FROM referral_rewards WHERE inviter_id = ? AND told_at IS NULL ORDER BY id").all(chatId);
      db.prepare("UPDATE referral_rewards SET told_at = ? WHERE inviter_id = ? AND told_at IS NULL").run(time, chatId);
      return { joined, rewards: rewards.map((r) => ({ id: r.id, kind: r.kind, days: r.days, plan: r.plan, until: r.plan_until ?? null, applied: r.applied === 1 })) };
    },

    // Boshqaruv markazi: eng ko'p taklif qilganlar
    listInviters({ limit = 50 } = {}) {
      return db
        .prepare(
          `SELECT r.inviter_id AS chatId, d.name, d.username,
                  COUNT(*) AS invited,
                  COALESCE(SUM(r.joined_at IS NOT NULL AND r.left_at IS NULL), 0) AS joined,
                  COALESCE(SUM(r.bought_at IS NOT NULL), 0) AS bought,
                  (SELECT COALESCE(SUM(CASE WHEN w.applied THEN w.days ELSE 0 END), 0) FROM referral_rewards w WHERE w.inviter_id = r.inviter_id) AS earnedDays
           FROM referrals r LEFT JOIN drivers d ON d.chat_id = r.inviter_id
           GROUP BY r.inviter_id ORDER BY joined DESC, invited DESC LIMIT ?`,
        )
        .all(limit);
    },
    inviteTotals() {
      return db.prepare("SELECT COUNT(*) AS invited, COALESCE(SUM(joined_at IS NOT NULL AND left_at IS NULL), 0) AS joined, COALESCE(SUM(bought_at IS NOT NULL), 0) AS bought FROM referrals").get();
    },
  };
}

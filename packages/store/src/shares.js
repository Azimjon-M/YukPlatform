// «📣 E'lonlarni tashqi guruhlarga tarqatish» (2026-12-05, Azimjon: «foydalanuvchilarimiz kam … e'lonini avval o'zimiznikilarga
// va ma'lum vaqtdan so'ng ochiq guruhlarga tarqatish … dashboardda boshqaradigan qilib qo'y: qaysi guruhlarga jo'natilishi;
// guruhni shunchaki qo'shib qo'yish kifoya bo'lsin, akkauntni a'zo qilaman va buni scan qiladigan ham bo'lsin»).
//
// Yuk beruvchining O'Z e'loni (ilova / Mini App / botdagi «📦 Yuk berish») avval bizning foydalanuvchilarga ketadi (Max darhol,
// Pro 10 s, Free va guruhimiz 20 s — roles.js), keyin delaySec (standart 3 daqiqa) o'tgach — belgilangan tashqi guruhlarga,
// ALOHIDA Telegram akkaunt nomidan (o'quvchi akkauntlar emas: ular chiqarib yuborilsa, o'qishni ham yo'qotamiz).
//   share_targets — qaysi guruhlarga (boshqaruv markazida belgilanadi): har birining o'z oralig'i (masalan @XALQARO_YUKLARI —
//                   15 daqiqada 1 marta), Telegram'dagi «sekin rejim» va yozish huquqi collector tekshiruvidan (scan);
//   share_queue   — har e'lon × guruh: qachon yuboriladi, natijasi. Yuboradigan — collector (live.js shareNext), chunki
//                   akkaunt sessiyasi faqat o'sha jarayonda ochiq.
// O'z e'lonimiz o'quvchi akkauntlar orqali qaytib yig'ilmasligi uchun: yuborgan akkauntning xabarlari o'qishda tashlanadi
// (ownSenderIds → collector addMessage).
export const SHARES_SQL = `
CREATE TABLE IF NOT EXISTS share_targets (
  name TEXT PRIMARY KEY,              -- "@guruh" yoki "-100…" (yopiq)
  title TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  gap_s INTEGER NOT NULL DEFAULT 900, -- shu guruhga ikki e'lon orasidagi eng kam vaqt (admin qo'yadi)
  slow_s INTEGER,                     -- Telegram'dagi «sekin rejim» (scan); gap_s dan katta bo'lsa — shu ishlatiladi
  can_send INTEGER,                   -- 1 — yoza oladi, 0 — yo'q (a'zo emas, cheklangan, kanal), NULL — hali tekshirilmagan
  note TEXT,                          -- oxirgi tekshiruv / xato izohi
  members INTEGER,
  scanned_at INTEGER,
  rescan INTEGER NOT NULL DEFAULT 1,  -- 1 — collector qayta tekshirsin
  last_sent_at INTEGER,
  wait_until INTEGER,                 -- Telegram «N soniya kuting» degan (SLOWMODE_WAIT) — shungacha yuborilmaydi
  added_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS share_queue (
  id INTEGER PRIMARY KEY,
  post_id INTEGER NOT NULL,
  target TEXT NOT NULL,
  text TEXT NOT NULL,
  due_at INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'queued', -- queued | sent | failed | skipped
  error TEXT,
  sent_at INTEGER,
  message_id INTEGER,
  created_at INTEGER NOT NULL,
  UNIQUE (post_id, target)
);
CREATE INDEX IF NOT EXISTS share_queue_state ON share_queue (state, due_at);
`;

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export const DEFAULT_SHARE_SETTINGS = {
  enabled: false, // egasi akkauntni ulab, guruhlarni belgilagach yoqadi
  account: null, // qaysi Telegram akkaunt nomidan (tg_accounts.name)
  delaySec: 180, // e'lon berilganidan necha soniya keyin tashqariga (avval o'zimiznikilar)
  maxAgeMin: 60, // shundan eski e'lon endi yuborilmaydi (guruh oralig'i tufayli navbatda qolib ketgan)
  gapSec: 20, // istalgan ikki yuborish orasi (bir akkauntdan ketma-ket yozish spamga o'xshamasin)
  perDay: 150, // sutkada jami nechta xabar
  defaultGapMin: 15, // yangi qo'shilgan guruhning oralig'i
  footer: true, // oxirida «Yuk Ekspert orqali berildi»
};

const int = (value, min, max, fallback) => {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

export function cleanShareSettings(input = {}, prev = DEFAULT_SHARE_SETTINGS) {
  const d = { ...DEFAULT_SHARE_SETTINGS, ...prev };
  const account = input.account === undefined ? d.account : input.account;
  return {
    enabled: input.enabled === undefined ? Boolean(d.enabled) : Boolean(input.enabled),
    account: typeof account === "string" && /^[\w-]{1,40}$/.test(account) ? account : null,
    delaySec: int(input.delaySec ?? d.delaySec, 0, 3600, d.delaySec),
    maxAgeMin: int(input.maxAgeMin ?? d.maxAgeMin, 5, 24 * 60, d.maxAgeMin),
    gapSec: int(input.gapSec ?? d.gapSec, 5, 600, d.gapSec),
    perDay: int(input.perDay ?? d.perDay, 1, 2000, d.perDay),
    defaultGapMin: int(input.defaultGapMin ?? d.defaultGapMin, 1, 24 * 60, d.defaultGapMin),
    footer: input.footer === undefined ? Boolean(d.footer) : Boolean(input.footer),
  };
}

// Guruh nomi: "@nomi" yoki "-100123…" (collector normalizeSource bilan bir ko'rinish)
const TARGET_RE = /^(@[A-Za-z][A-Za-z0-9_]{3,31}|-\d{5,20})$/;
export const validShareTarget = (name) => typeof name === "string" && TARGET_RE.test(name.trim());

// Yuk beruvchi e'lonining matni (posts.text — «A → B · yuk · mashina · narx · telefon») → guruhga yoziladigan ko'rinish:
// har qism alohida qatorda, oxirida (xohlasa) bizning imzo
export function shareText(postText, { footer = true, bot = null } = {}) {
  const parts = String(postText ?? "").split(" · ").map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return "";
  const lines = [`📦 ${parts[0]}`, ...parts.slice(1)];
  if (footer) lines.push("", `✅ Yuk Ekspert orqali berildi${bot ? ` — @${String(bot).replace(/^@/, "")}` : ""}`);
  return lines.join("\n").slice(0, 3500);
}

export function createShareQueries(db, now) {
  db.exec(SHARES_SQL);
  const setting = (key) => db.prepare("SELECT value FROM settings WHERE key = ?").get(key)?.value ?? null;
  const settings = () => {
    try {
      return cleanShareSettings(JSON.parse(setting("share_settings") ?? "{}"));
    } catch {
      return { ...DEFAULT_SHARE_SETTINGS };
    }
  };
  const targetRow = (r) => ({
    name: r.name,
    title: r.title ?? null,
    enabled: r.enabled === 1,
    gapSec: r.gap_s,
    slowSec: r.slow_s ?? null,
    canSend: r.can_send == null ? null : r.can_send === 1,
    note: r.note ?? null,
    members: r.members ?? null,
    scannedAt: r.scanned_at ?? null,
    lastSentAt: r.last_sent_at ?? null,
    waitUntil: r.wait_until ?? null,
  });

  return {
    shareSettings: settings,
    setShareSettings(input) {
      const next = cleanShareSettings(input, settings());
      db.prepare("INSERT INTO settings (key, value) VALUES ('share_settings', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(JSON.stringify(next));
      // Akkaunt almashsa — hamma guruh qayta tekshiriladi (yangi akkaunt a'zomi, yoza oladimi)
      db.prepare("UPDATE share_targets SET rescan = 1").run();
      return next;
    },

    // Boshqaruv markazi uchun: guruhlar + 24 soatda nechta yuborilgan, navbatda nechta
    listShareTargets() {
      const since = now() - DAY;
      return db
        .prepare(
          `SELECT t.*,
             (SELECT COUNT(*) FROM share_queue q WHERE q.target = t.name AND q.state = 'sent' AND q.sent_at > ?) AS sent_day,
             (SELECT COUNT(*) FROM share_queue q WHERE q.target = t.name AND q.state = 'queued') AS queued
           FROM share_targets t ORDER BY t.enabled DESC, t.title, t.name`,
        )
        .all(since)
        .map((r) => ({ ...targetRow(r), sentDay: r.sent_day, queued: r.queued }));
    },

    // Guruhni qo'shish / o'zgartirish. gapMin berilmasa — sozlamadagi standart. → guruh | null (nom noto'g'ri)
    saveShareTarget(name, { enabled, gapMin, title } = {}) {
      if (!validShareTarget(name)) return null;
      const key = name.trim();
      const prev = db.prepare("SELECT * FROM share_targets WHERE lower(name) = lower(?)").get(key);
      const gap = gapMin === undefined ? (prev?.gap_s ?? settings().defaultGapMin * 60) : int(gapMin, 1, 24 * 60, 15) * 60;
      if (prev) {
        db.prepare("UPDATE share_targets SET enabled = ?, gap_s = ?, title = COALESCE(?, title), rescan = CASE WHEN ? = 1 AND enabled = 0 THEN 1 ELSE rescan END WHERE name = ?").run(
          enabled === undefined ? prev.enabled : enabled ? 1 : 0,
          gap,
          title ?? null,
          enabled ? 1 : 0,
          prev.name,
        );
      } else {
        db.prepare("INSERT INTO share_targets (name, title, enabled, gap_s, added_at) VALUES (?, ?, ?, ?, ?)").run(key, title ?? null, enabled === false ? 0 : 1, gap, now());
      }
      return targetRow(db.prepare("SELECT * FROM share_targets WHERE lower(name) = lower(?)").get(key));
    },
    removeShareTarget(name) {
      db.prepare("DELETE FROM share_queue WHERE target = ? AND state = 'queued'").run(name);
      return db.prepare("DELETE FROM share_targets WHERE name = ?").run(name).changes > 0;
    },
    rescanShareTarget(name) {
      return db.prepare("UPDATE share_targets SET rescan = 1, wait_until = NULL WHERE name = ?").run(name).changes > 0;
    },

    // Tanlasa bo'ladigan guruhlar: tarqatuvchi akkaunt a'zo bo'lgan guruhlar (tg_dialogs — collector 30 daqiqada yangilaydi).
    // Kanallar chiqarilmaydi (u yerga faqat admin yoza oladi). → [{ name, title, members, chosen }]
    shareCandidates(account) {
      if (!account) return [];
      const chosen = new Set(db.prepare("SELECT lower(name) AS n FROM share_targets").all().map((r) => r.n));
      return db
        .prepare("SELECT peer_id, title, username, type, members FROM tg_dialogs WHERE account = ? AND type = 'guruh' ORDER BY members DESC, title")
        .all(account)
        .map((r) => {
          const name = r.username ? `@${r.username}` : r.peer_id;
          return { name, title: r.title ?? null, members: r.members ?? null, chosen: chosen.has(name.toLowerCase()) };
        });
    },

    // Yuk beruvchining e'loni qabul qilindi (addDirectPost) — yoqilgan har bir guruh uchun navbatga. → nechta qo'yildi
    enqueueShare(postId, postText) {
      const s = settings();
      if (!s.enabled || !s.account) return 0;
      const text = shareText(postText, { footer: s.footer, bot: setting("bot_username") });
      if (!text) return 0;
      const insert = db.prepare("INSERT OR IGNORE INTO share_queue (post_id, target, text, due_at, created_at) VALUES (?, ?, ?, ?, ?)");
      let count = 0;
      for (const t of db.prepare("SELECT name FROM share_targets WHERE enabled = 1 AND COALESCE(can_send, 1) = 1").all()) {
        count += insert.run(postId, t.name, text, now() + s.delaySec * 1000, now()).changes;
      }
      return count;
    },

    // Collector (shu akkaunt jarayoni): hozir yuborsa bo'ladigan bitta xabar → { id, target, text, postId } | null.
    // Tartib: vaqti kelgan, guruhining oralig'i o'tgan; bir guruhga bir nechta e'lon navbatda bo'lsa — ENG YANGISI (qolganlari
    // maxAgeMin dan o'tsa «skipped»). Sutkalik chegara va ikki yuborish orasidagi vaqt ham shu yerda
    nextShare(account) {
      const s = settings();
      if (!s.enabled || !s.account || s.account !== account) return null;
      const time = now();
      db.prepare("UPDATE share_queue SET state = 'skipped', error = 'eskirdi (navbatda qoldi)' WHERE state = 'queued' AND created_at < ?").run(time - s.maxAgeMin * MINUTE);
      const lastSent = db.prepare("SELECT MAX(sent_at) AS at FROM share_queue WHERE state = 'sent'").get().at ?? 0;
      if (time - lastSent < s.gapSec * 1000) return null;
      if (db.prepare("SELECT COUNT(*) AS n FROM share_queue WHERE state = 'sent' AND sent_at > ?").get(time - DAY).n >= s.perDay) return null;
      const row = db
        .prepare(
          `SELECT q.id, q.target, q.text, q.post_id FROM share_queue q JOIN share_targets t ON t.name = q.target
            WHERE q.state = 'queued' AND q.due_at <= ? AND t.enabled = 1 AND COALESCE(t.can_send, 1) = 1
              AND COALESCE(t.wait_until, 0) <= ?
              AND COALESCE(t.last_sent_at, 0) + MAX(t.gap_s, COALESCE(t.slow_s, 0)) * 1000 <= ?
            ORDER BY q.created_at DESC, q.id DESC LIMIT 1`,
        )
        .get(time, time, time);
      return row ? { id: row.id, target: row.target, text: row.text, postId: row.post_id } : null;
    },

    // Yuborish natijasi. ok — ketdi; retryAfterSec — Telegram «kuting» dedi (navbatda qoladi); forbid — bu guruhga yozib
    // bo'lmaydi (guruh «yoza olmaydi» deb belgilanadi, navbatdagilari bekor); aks holda — shu xabar «failed»
    finishShare(id, { ok = false, messageId = null, error = null, retryAfterSec = null, forbid = false } = {}) {
      const row = db.prepare("SELECT target FROM share_queue WHERE id = ?").get(id);
      if (!row) return;
      const time = now();
      if (ok) {
        db.prepare("UPDATE share_queue SET state = 'sent', sent_at = ?, message_id = ?, error = NULL WHERE id = ?").run(time, messageId, id);
        db.prepare("UPDATE share_targets SET last_sent_at = ?, wait_until = NULL, can_send = 1 WHERE name = ?").run(time, row.target);
      } else if (retryAfterSec != null) {
        db.prepare("UPDATE share_targets SET wait_until = ?, note = ? WHERE name = ?").run(time + retryAfterSec * 1000, error, row.target);
      } else if (forbid) {
        db.prepare("UPDATE share_targets SET can_send = 0, note = ? WHERE name = ?").run(error, row.target);
        db.prepare("UPDATE share_queue SET state = 'failed', error = ? WHERE target = ? AND state = 'queued'").run(error, row.target);
      } else {
        db.prepare("UPDATE share_queue SET state = 'failed', error = ? WHERE id = ?").run(error, id);
      }
    },

    // Collector tekshirishi kerak bo'lgan guruh (yangi qo'shilgan, «qayta tekshir» bosilgan yoki bir sutkadan eski) → nom | null
    shareTargetToScan(account) {
      const s = settings();
      if (!s.account || s.account !== account) return null;
      return db.prepare("SELECT name FROM share_targets WHERE enabled = 1 AND (rescan = 1 OR scanned_at IS NULL OR scanned_at < ?) ORDER BY rescan DESC, COALESCE(scanned_at, 0) LIMIT 1").get(now() - DAY)?.name ?? null;
    },
    saveShareScan(name, { title = null, slowSec = null, canSend = null, note = null, members = null } = {}) {
      db.prepare("UPDATE share_targets SET title = COALESCE(?, title), slow_s = ?, can_send = ?, note = ?, members = COALESCE(?, members), scanned_at = ?, rescan = 0 WHERE name = ?").run(
        title,
        slowSec,
        canSend == null ? null : canSend ? 1 : 0,
        note,
        members,
        now(),
        name,
      );
    },

    // Oxirgi yuborishlar (boshqaruv markazi)
    shareHistory({ limit = 50 } = {}) {
      return db
        .prepare(
          `SELECT q.id, q.post_id, q.target, q.state, q.error, q.due_at, q.sent_at, q.created_at, t.title, substr(q.text, 1, 140) AS text
           FROM share_queue q LEFT JOIN share_targets t ON t.name = q.target ORDER BY q.id DESC LIMIT ?`,
        )
        .all(limit)
        .map((r) => ({ id: r.id, postId: r.post_id, target: r.target, title: r.title ?? null, state: r.state, error: r.error ?? null, dueAt: r.due_at, sentAt: r.sent_at ?? null, createdAt: r.created_at, text: r.text }));
    },

    // O'z akkauntlarimizning Telegram id lari: ular guruhga yozgan xabar (biz tarqatgan e'lon) qayta yig'ilmaydi
    ownSenderIds() {
      return new Set(db.prepare("SELECT user_id FROM tg_accounts WHERE user_id IS NOT NULL").all().map((r) => String(r.user_id)));
    },
  };
}

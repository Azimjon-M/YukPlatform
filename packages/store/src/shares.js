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
  account TEXT NOT NULL,              -- qaysi akkaunt nomidan (tg_accounts.name); bir guruh bir nechta akkauntda bo'lishi mumkin
  name TEXT NOT NULL,                 -- "@guruh" yoki "-100…" (yopiq)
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
  added_at INTEGER NOT NULL,
  PRIMARY KEY (account, name)
);
CREATE TABLE IF NOT EXISTS share_queue (
  id INTEGER PRIMARY KEY,
  post_id INTEGER NOT NULL,
  account TEXT NOT NULL,
  target TEXT NOT NULL,
  text TEXT NOT NULL,
  due_at INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'queued', -- queued | sent | failed | skipped
  error TEXT,
  sent_at INTEGER,
  message_id INTEGER,
  created_at INTEGER NOT NULL,
  UNIQUE (post_id, target)            -- bir e'lon bir guruhga bir marta (guruh ikki akkauntda yoqilgan bo'lsa ham)
);
CREATE INDEX IF NOT EXISTS share_queue_state ON share_queue (state, due_at);
-- Har bir yuborish (bir e'lon bir guruhga bir necha marta ketishi mumkin — settings.times): kunlik chegara, guruhdagi
-- sanoq va keyin xabarni guruhdan o'chirish (message_id) uchun
CREATE TABLE IF NOT EXISTS share_sends (
  id INTEGER PRIMARY KEY,
  queue_id INTEGER NOT NULL,
  account TEXT NOT NULL,
  target TEXT NOT NULL,
  message_id INTEGER,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS share_sends_account ON share_sends (account, at);
-- Yuk beruvchining tanlovi (2026-12-05, Azimjon: «1 marotaba» yoki «o'zim to'xtataman»): e'lon bo'yicha rejim va to'xtatilgani
CREATE TABLE IF NOT EXISTS share_posts (
  post_id INTEGER PRIMARY KEY,
  chat_id INTEGER NOT NULL,
  mode TEXT NOT NULL,                 -- once | repeat
  created_at INTEGER NOT NULL,
  stopped_at INTEGER
);
`;

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export const DEFAULT_SHARE_SETTINGS = {
  enabled: false, // umumiy tugma: egasi akkaunt va guruhlarni belgilagach yoqadi
  accounts: [], // foydalaniladigan Telegram akkauntlar (tg_accounts.name) — har biri alohida yoqiladi / o'chiriladi
  delaySec: 180, // e'lon berilganidan necha soniya keyin tashqariga (avval o'zimiznikilar)
  // «O'zim to'xtataman» rejimida har guruhga KO'PI BILAN necha marta (yuk beruvchi to'xtatmasa ham shu yerda tugaydi —
  // unutib qo'ysa, e'lon cheksiz aylanib akkaunt bloklanmasin). «1 marotaba» rejimida — doim 1. Orasi — guruh oralig'i
  times: 3,
  maxAgeMin: 120, // ichki himoya: vaqti kelganiga shuncha bo'lsa ham yuborib bo'lmagan e'lon tashlanadi (sozlamalarda ko'rinmaydi)
  gapSec: 20, // istalgan ikki yuborish orasi (bir akkauntdan ketma-ket yozish spamga o'xshamasin)
  perDay: 150, // sutkada jami nechta xabar
  defaultGapMin: 15, // yangi qo'shilgan guruhning oralig'i
  footer: true, // oxirida «Yuk Ekspert orqali berildi»
  groupLink: true, // oxirida guruhimiz ham yozilsin (nomi o'zgarmas — OUR_GROUP; bot imzosi kabi belgi bilan yoqiladi)
};

const int = (value, min, max, fallback) => {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

export function cleanShareSettings(input = {}, prev = DEFAULT_SHARE_SETTINGS) {
  const d = { ...DEFAULT_SHARE_SETTINGS, ...prev };
  const accounts = Array.isArray(input.accounts) ? input.accounts : (d.accounts ?? []);
  return {
    enabled: input.enabled === undefined ? Boolean(d.enabled) : Boolean(input.enabled),
    accounts: [...new Set(accounts.filter((a) => typeof a === "string" && /^[\w-]{1,40}$/.test(a)))],
    delaySec: int(input.delaySec ?? d.delaySec, 0, 3600, d.delaySec),
    times: int(input.times ?? d.times, 1, 20, d.times ?? 3),
    groupLink: input.groupLink === undefined ? Boolean(d.groupLink) : Boolean(input.groupLink),
    maxAgeMin: int(input.maxAgeMin ?? d.maxAgeMin, 120, 24 * 60, 120), // sozlamalarda ko'rinmaydi — kamida 2 soat
    gapSec: int(input.gapSec ?? d.gapSec, 5, 600, d.gapSec),
    perDay: int(input.perDay ?? d.perDay, 1, 2000, d.perDay),
    defaultGapMin: int(input.defaultGapMin ?? d.defaultGapMin, 1, 24 * 60, d.defaultGapMin),
    footer: input.footer === undefined ? Boolean(d.footer) : Boolean(input.footer),
  };
}

// Bizning ochiq guruhimiz — xabar oxiridagi havola uchun (o'zgarmas; bot bo'limlarga e'lon chiqaradigan guruh —
// settings.group_topics.chat — boshqa bo'lsa, o'sha olinadi)
export const OUR_GROUP = "@Yuk_Ekspert_chat";

// Guruh nomi: "@nomi" yoki "-100123…" (collector normalizeSource bilan bir ko'rinish)
const TARGET_RE = /^(@[A-Za-z][A-Za-z0-9_]{3,31}|-\d{5,20})$/;
export const validShareTarget = (name) => typeof name === "string" && TARGET_RE.test(name.trim());

// Yuk beruvchi e'lonining matni (posts.text — «A → B · yuk · mashina · narx · telefon») → guruhga yoziladigan ko'rinish:
// har qism alohida qatorda, oxirida (xohlasa) bizning imzo
export function shareText(postText, { footer = true, bot = null, group = "" } = {}) {
  const parts = String(postText ?? "").split(" · ").map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return "";
  const lines = [`📦 ${parts[0]}`, ...parts.slice(1)];
  if (footer || group) lines.push("");
  if (footer) lines.push(`✅ Yuk Ekspert orqali berildi${bot ? ` — @${String(bot).replace(/^@/, "")}` : ""}`);
  if (group) lines.push(`👥 Guruhimiz — ${group}`);
  return lines.join("\n").slice(0, 3500);
}

export function createShareQueries(db, now) {
  // Birinchi (bir akkauntli) sxema: share_targets da account ustuni yo'q edi — jadval bo'sh paytida almashtiriladi
  const old = db.prepare("PRAGMA table_info(share_targets)").all();
  if (old.length && !old.some((c) => c.name === "account")) db.exec("DROP TABLE share_queue; DROP TABLE share_targets;");
  db.exec(SHARES_SQL);
  // Qayta jo'natish (times): navbat qatorida necha marta ketishi kerakligi va nechtasi ketgani
  const queueCols = db.prepare("PRAGMA table_info(share_queue)").all().map((c) => c.name);
  if (!queueCols.includes("times")) db.exec("ALTER TABLE share_queue ADD COLUMN times INTEGER NOT NULL DEFAULT 1");
  if (!queueCols.includes("sent_count")) db.exec("ALTER TABLE share_queue ADD COLUMN sent_count INTEGER NOT NULL DEFAULT 0");
  // To'xtatilganda guruhdan o'chirish: remove — 1 kerak, 2 o'chirildi, 3 o'chirib bo'lmadi
  const sendCols = db.prepare("PRAGMA table_info(share_sends)").all().map((c) => c.name);
  if (!sendCols.includes("remove")) db.exec("ALTER TABLE share_sends ADD COLUMN remove INTEGER NOT NULL DEFAULT 0");
  const setting = (key) => db.prepare("SELECT value FROM settings WHERE key = ?").get(key)?.value ?? null;
  const settings = () => {
    try {
      return cleanShareSettings(JSON.parse(setting("share_settings") ?? "{}"));
    } catch {
      return { ...DEFAULT_SHARE_SETTINGS };
    }
  };
  // Guruhimiz nomi: bot bo'limlarga e'lon chiqaradigan guruh (@nomi bo'lsa), aks holda OUR_GROUP
  const ourGroup = () => {
    try {
      const chat = JSON.parse(setting("group_topics") ?? "null")?.chat;
      return typeof chat === "string" && /^@[A-Za-z][A-Za-z0-9_]{3,31}$/.test(chat) ? chat : OUR_GROUP;
    } catch {
      return OUR_GROUP;
    }
  };
  const saveSettings = (next) => db.prepare("INSERT INTO settings (key, value) VALUES ('share_settings', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(JSON.stringify(next));
  const uses = (account) => settings().accounts.includes(account);
  const targetRow = (r) => ({
    account: r.account,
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
  // Guruhga ikki xabar orasidagi haqiqiy vaqt (ms): admin qo'ygan oraliq yoki Telegram'dagi «sekin rejim» — qaysi biri katta.
  // Sekin rejimga 5 soniya zaxira: soat farqi tufayli bir zum erta yuborib, Telegram'dan «kuting» olmaslik uchun
  const SLOW_MARGIN_S = 5;
  const EFFECTIVE_GAP = `MAX(t.gap_s, CASE WHEN COALESCE(t.slow_s, 0) > 0 THEN t.slow_s + ${SLOW_MARGIN_S} ELSE 0 END) * 1000`;
  const effectiveGapMs = (target) => Math.max(target?.gap_s ?? 900, target?.slow_s ? target.slow_s + SLOW_MARGIN_S : 0) * 1000;
  const getTarget = (account, name) => db.prepare("SELECT * FROM share_targets WHERE account = ? AND lower(name) = lower(?)").get(account, name);

  return {
    shareSettings: settings,
    shareOurGroup: ourGroup,
    // accounts bu yerda o'zgarmaydi (setShareAccount) — forma faqat umumiy sozlamalarni yuboradi
    setShareSettings(input) {
      const prev = settings();
      const next = cleanShareSettings({ ...input, accounts: prev.accounts }, prev);
      saveSettings(next);
      // «Qayta jo'natish orasi» o'zgarsa — HAMMA guruhga qo'llanadi (2026-12-05: sozlamani 3 daqiqa qilgan, guruhlarda esa
      // eski 15 daqiqa qolib ketgan edi). Keyin biror guruhda alohida o'zgartirsa bo'ladi. Telegram'dagi «sekin rejim»
      // (slow_s) bundan katta bo'lsa — baribir o'sha ishlaydi (EFFECTIVE_GAP)
      if (next.defaultGapMin !== prev.defaultGapMin) db.prepare("UPDATE share_targets SET gap_s = ?").run(next.defaultGapMin * 60);
      return next;
    },
    // «Shu akkauntdan foydalanish» — yoqish / o'chirish. Yoqilganda uning guruhlari qayta tekshiriladi
    setShareAccount(account, use) {
      const prev = settings();
      const accounts = use ? [...new Set([...prev.accounts, account])] : prev.accounts.filter((a) => a !== account);
      const next = cleanShareSettings({ accounts }, prev);
      saveSettings(next);
      if (use) db.prepare("UPDATE share_targets SET rescan = 1 WHERE account = ?").run(account);
      return next;
    },

    // Boshqaruv markazi: bitta akkauntning guruhlari — u a'zo bo'lgan guruhlar (tg_dialogs; kanallarsiz — u yerga faqat admin
    // yozadi) + ilgari belgilangan, lekin hozir ro'yxatda yo'q guruhlar. Har birida: yoqilganmi, oralig'i, tekshiruv natijasi,
    // 24 soatda nechta yuborilgan, navbatda nechta
    shareGroups(account) {
      const since = now() - DAY;
      const targets = new Map(
        db
          .prepare(
            `SELECT t.*,
               (SELECT COUNT(*) FROM share_sends x WHERE x.account = t.account AND x.target = t.name AND x.at > ?) AS sent_day,
               (SELECT COUNT(*) FROM share_queue q WHERE q.account = t.account AND q.target = t.name AND q.state = 'queued') AS queued
             FROM share_targets t WHERE t.account = ?`,
          )
          .all(since, account)
          .map((r) => [r.name.toLowerCase(), { ...targetRow(r), sentDay: r.sent_day, queued: r.queued }]),
      );
      const out = [];
      const blank = { enabled: false, gapSec: settings().defaultGapMin * 60, slowSec: null, canSend: null, note: null, scannedAt: null, lastSentAt: null, waitUntil: null, sentDay: 0, queued: 0 };
      for (const r of db.prepare("SELECT peer_id, title, username, members FROM tg_dialogs WHERE account = ? AND type = 'guruh' ORDER BY members DESC, title").all(account)) {
        const name = r.username ? `@${r.username}` : r.peer_id;
        const saved = targets.get(name.toLowerCase());
        targets.delete(name.toLowerCase());
        out.push({ account, ...blank, ...(saved ?? {}), name, title: r.title ?? saved?.title ?? null, members: r.members ?? saved?.members ?? null, member: true });
      }
      for (const saved of targets.values()) out.push({ ...saved, member: false }); // akkaunt guruhdan chiqqan (yoki ro'yxat hali yangilanmagan)
      return out.sort((a, b) => Number(b.enabled) - Number(a.enabled) || (b.members ?? 0) - (a.members ?? 0));
    },

    // Guruhni belgilash / o'zgartirish. gapMin berilmasa — avvalgisi (yangi guruhda — sozlamadagi standart). → guruh | null
    saveShareTarget(account, name, { enabled, gapMin, title } = {}) {
      if (!validShareTarget(name) || typeof account !== "string" || !account) return null;
      const key = name.trim();
      const prev = getTarget(account, key);
      const gap = gapMin === undefined ? (prev?.gap_s ?? settings().defaultGapMin * 60) : int(gapMin, 1, 24 * 60, 15) * 60;
      if (prev) {
        const on = enabled === undefined ? prev.enabled : enabled ? 1 : 0;
        // qayta yoqilganda — qayta tekshiriladi
        db.prepare("UPDATE share_targets SET enabled = ?, gap_s = ?, title = COALESCE(?, title), rescan = CASE WHEN ? = 1 AND enabled = 0 THEN 1 ELSE rescan END WHERE account = ? AND name = ?").run(on, gap, title ?? null, on, account, prev.name);
        if (!on) db.prepare("UPDATE share_queue SET state = 'skipped', error = 'guruh o''chirildi' WHERE account = ? AND target = ? AND state = 'queued'").run(account, prev.name);
      } else {
        db.prepare("INSERT INTO share_targets (account, name, title, enabled, gap_s, added_at) VALUES (?, ?, ?, ?, ?, ?)").run(account, key, title ?? null, enabled === false ? 0 : 1, gap, now());
      }
      return targetRow(getTarget(account, key));
    },
    rescanShareTarget(account, name) {
      return db.prepare("UPDATE share_targets SET rescan = 1, wait_until = NULL WHERE account = ? AND name = ?").run(account, name).changes > 0;
    },

    // Yuk beruvchining e'loni qabul qilindi (addDirectPost) — foydalanilayotgan akkauntlarning yoqilgan guruhlari uchun navbatga.
    // Bir guruh ikki akkauntda yoqilgan bo'lsa — bittasidan (UNIQUE post_id + target). → nechta qo'yildi
    // mode: "repeat" — «o'zim to'xtataman» (har guruhga settings.times martagacha), aks holda — bir marta. chatId — yuk egasi
    enqueueShare(postId, postText, { mode = "once", chatId = null } = {}) {
      const s = settings();
      if (!s.enabled || !s.accounts.length) return 0;
      const repeat = mode === "repeat";
      if (chatId != null) db.prepare("INSERT OR IGNORE INTO share_posts (post_id, chat_id, mode, created_at) VALUES (?, ?, ?, ?)").run(postId, chatId, repeat ? "repeat" : "once", now());
      const text = shareText(postText, { footer: s.footer, bot: setting("bot_username"), group: s.groupLink ? ourGroup() : "" });
      if (!text) return 0;
      const insert = db.prepare("INSERT OR IGNORE INTO share_queue (post_id, account, target, text, due_at, created_at, times) VALUES (?, ?, ?, ?, ?, ?, ?)");
      let count = 0;
      const taken = new Set(); // guruh nomi (kichik harfda) — ikkinchi akkauntdan takror yuborilmasin
      for (const account of s.accounts) {
        for (const t of db.prepare("SELECT name FROM share_targets WHERE account = ? AND enabled = 1 AND COALESCE(can_send, 1) = 1").all(account)) {
          const key = t.name.toLowerCase();
          if (taken.has(key)) continue;
          taken.add(key);
          count += insert.run(postId, account, t.name, text, now() + s.delaySec * 1000, now(), repeat ? s.times : 1).changes;
        }
      }
      return count;
    },

    // Collector (shu akkaunt jarayoni): hozir yuborsa bo'ladigan bitta xabar → { id, target, text, postId } | null.
    // Tartib: vaqti kelgan, guruhining oralig'i o'tgan; avval hali bir marta ham ketmaganlari, ular orasida ENG YANGI e'lon;
    // keyin qayta jo'natishlar. Vaqti kelganiga maxAgeMin bo'lsa ham yuborib bo'lmagani tashlanadi (bir marta ham ketmagani —
    // «skipped», ketgani — «sent»). Sutkalik chegara va ikki yuborish orasidagi vaqt — har akkauntga alohida
    nextShare(account) {
      const s = settings();
      if (!s.enabled || !s.accounts.includes(account)) return null;
      const time = now();
      // Eskirgan deb faqat UZOQ kutgani tashlanadi: vaqti kelganiga maxAgeMin + shu guruhning ikki oralig'i o'tgan bo'lsa.
      // Guruhning cheklovi (sekin rejim, «kuting») tugashini kutib turgan e'lon tashlanmaydi — cheklov tugashi bilan ketadi
      db.prepare(
        `UPDATE share_queue SET state = CASE WHEN sent_count > 0 THEN 'sent' ELSE 'skipped' END,
           error = CASE WHEN sent_count > 0 THEN error ELSE 'eskirdi (navbatda qoldi)' END
         WHERE state = 'queued' AND due_at + COALESCE((SELECT 2 * ${EFFECTIVE_GAP} FROM share_targets t WHERE t.account = share_queue.account AND t.name = share_queue.target), 0) < ?`,
      ).run(time - s.maxAgeMin * MINUTE);
      const lastSent = db.prepare("SELECT MAX(at) AS at FROM share_sends WHERE account = ?").get(account).at ?? 0;
      if (time - lastSent < s.gapSec * 1000) return null;
      if (db.prepare("SELECT COUNT(*) AS n FROM share_sends WHERE account = ? AND at > ?").get(account, time - DAY).n >= s.perDay) return null;
      const row = db
        .prepare(
          `SELECT q.id, q.target, q.text, q.post_id FROM share_queue q JOIN share_targets t ON t.account = q.account AND t.name = q.target
            WHERE q.account = ? AND q.state = 'queued' AND q.due_at <= ? AND t.enabled = 1 AND COALESCE(t.can_send, 1) = 1
              AND COALESCE(t.wait_until, 0) <= ?
              AND COALESCE(t.last_sent_at, 0) + ${EFFECTIVE_GAP} <= ?
            ORDER BY q.sent_count, q.created_at DESC, q.id DESC LIMIT 1`,
        )
        .get(account, time, time, time);
      return row ? { id: row.id, target: row.target, text: row.text, postId: row.post_id } : null;
    },

    // Yuborish natijasi. ok — ketdi; retryAfterSec — Telegram «kuting» dedi (navbatda qoladi); forbid — bu guruhga yozib
    // bo'lmaydi (guruh «yoza olmaydi» deb belgilanadi, navbatdagilari bekor); aks holda — shu xabar «failed»
    finishShare(id, { ok = false, messageId = null, error = null, retryAfterSec = null, forbid = false } = {}) {
      const row = db.prepare("SELECT account, target, times, sent_count FROM share_queue WHERE id = ?").get(id);
      if (!row) return;
      const time = now();
      const at = [row.account, row.target];
      if (ok) {
        // Yana ketishi kerak bo'lsa (times) — navbatda qoladi, keyingisi shu guruhning oralig'idan keyin
        const done = row.sent_count + 1 >= row.times;
        const target = db.prepare("SELECT gap_s, slow_s FROM share_targets WHERE account = ? AND name = ?").get(...at);
        const again = time + effectiveGapMs(target);
        db.prepare("UPDATE share_queue SET state = ?, sent_count = sent_count + 1, sent_at = ?, message_id = ?, due_at = ?, error = NULL WHERE id = ?").run(done ? "sent" : "queued", time, messageId, done ? time : again, id);
        db.prepare("INSERT INTO share_sends (queue_id, account, target, message_id, at) VALUES (?, ?, ?, ?, ?)").run(id, row.account, row.target, messageId, time);
        db.prepare("UPDATE share_targets SET last_sent_at = ?, wait_until = NULL, can_send = 1 WHERE account = ? AND name = ?").run(time, ...at);
      } else if (retryAfterSec != null) {
        db.prepare("UPDATE share_targets SET wait_until = ?, note = ? WHERE account = ? AND name = ?").run(time + retryAfterSec * 1000, error, ...at);
      } else if (forbid) {
        db.prepare("UPDATE share_targets SET can_send = 0, note = ? WHERE account = ? AND name = ?").run(error, ...at);
        db.prepare("UPDATE share_queue SET state = 'failed', error = ? WHERE account = ? AND target = ? AND state = 'queued'").run(error, ...at);
      } else {
        db.prepare("UPDATE share_queue SET state = 'failed', error = ? WHERE id = ?").run(error, id);
      }
    },

    // Tarqatish ishlayaptimi (bot va ilova «1 marotaba / o'zim to'xtataman» tugmalarini shunga qarab ko'rsatadi)
    shareActive() {
      const s = settings();
      return s.enabled && s.accounts.length > 0 && db.prepare(`SELECT 1 FROM share_targets WHERE enabled = 1 AND COALESCE(can_send, 1) = 1 AND account IN (${s.accounts.map(() => "?").join(", ")}) LIMIT 1`).get(...s.accounts) != null;
    },

    // Yuk egasi uchun holat: → { mode, stopped, sent (nechta xabar yozildi), groups (nechta guruhga), queued (yana nechta kutmoqda) } | null
    shareStatus(postId) {
      const post = db.prepare("SELECT * FROM share_posts WHERE post_id = ?").get(postId);
      if (!post) return null;
      const q = db.prepare("SELECT COALESCE(SUM(sent_count), 0) AS sent, COALESCE(SUM(sent_count > 0), 0) AS groups, COALESCE(SUM(state = 'queued'), 0) AS queued FROM share_queue WHERE post_id = ?").get(postId);
      return { postId, chatId: post.chat_id, mode: post.mode, stopped: post.stopped_at != null, sent: q.sent, groups: q.groups, queued: q.queued };
    },
    // Yuk egasining «o'zim to'xtataman» rejimidagi hali to'xtatilmagan e'lonlari (ilova / bot tugma ko'rsatishi uchun)
    shareOpenPosts(chatId) {
      return db.prepare("SELECT post_id FROM share_posts WHERE chat_id = ? AND stopped_at IS NULL AND created_at > ? ORDER BY post_id DESC").all(chatId, now() - 2 * DAY).map((r) => r.post_id);
    },

    // «⛔ To'xtatish» (yuk yopildi): hali yuborilmaganlari bekor, guruhlarga yozilganlari o'chirishga belgilanadi (collector
    // o'chiradi — tarqatuvchi akkaunt o'z xabarini o'chira oladi). chatId — faqat egasi to'xtata oladi (null — admin).
    // → { cancelled, toRemove } | null (bunday e'lon yo'q yoki begona)
    stopShare(postId, chatId = null) {
      const post = db.prepare("SELECT * FROM share_posts WHERE post_id = ?").get(postId);
      if (!post || (chatId != null && post.chat_id !== Number(chatId))) return null;
      const time = now();
      db.prepare("UPDATE share_posts SET stopped_at = COALESCE(stopped_at, ?) WHERE post_id = ?").run(time, postId);
      const cancelled = db
        .prepare("UPDATE share_queue SET state = CASE WHEN sent_count > 0 THEN 'sent' ELSE 'skipped' END, error = 'yuk egasi to''xtatdi' WHERE post_id = ? AND state = 'queued'")
        .run(postId).changes;
      const toRemove = db
        .prepare("UPDATE share_sends SET remove = 1 WHERE remove = 0 AND message_id IS NOT NULL AND at > ? AND queue_id IN (SELECT id FROM share_queue WHERE post_id = ?)")
        .run(time - 2 * DAY, postId).changes; // Telegram o'z xabarini 48 soat ichida o'chirishga ruxsat beradi
      return { cancelled, toRemove };
    },
    // Collector: shu akkaunt guruhdan o'chirishi kerak bo'lgan bitta xabar → { id, target, messageId } | null
    nextShareRemoval(account) {
      const row = db.prepare("SELECT id, target, message_id FROM share_sends WHERE account = ? AND remove = 1 ORDER BY id LIMIT 1").get(account);
      return row ? { id: row.id, target: row.target, messageId: row.message_id } : null;
    },
    finishShareRemoval(id, ok) {
      db.prepare("UPDATE share_sends SET remove = ? WHERE id = ?").run(ok ? 2 : 3, id);
    },

    // Collector tekshirishi kerak bo'lgan guruh (yangi belgilangan, «qayta tekshir» bosilgan yoki bir sutkadan eski) → nom | null
    shareTargetToScan(account) {
      if (!uses(account)) return null;
      return (
        db
          .prepare("SELECT name FROM share_targets WHERE account = ? AND enabled = 1 AND (rescan = 1 OR scanned_at IS NULL OR scanned_at < ?) ORDER BY rescan DESC, COALESCE(scanned_at, 0) LIMIT 1")
          .get(account, now() - DAY)?.name ?? null
      );
    },
    saveShareScan(account, name, { title = null, slowSec = null, canSend = null, note = null, members = null } = {}) {
      db.prepare("UPDATE share_targets SET title = COALESCE(?, title), slow_s = ?, can_send = ?, note = ?, members = COALESCE(?, members), scanned_at = ?, rescan = 0 WHERE account = ? AND name = ?").run(
        title,
        slowSec,
        canSend == null ? null : canSend ? 1 : 0,
        note,
        members,
        now(),
        account,
        name,
      );
    },

    // Oxirgi yuborishlar (boshqaruv markazi)
    shareHistory({ limit = 50 } = {}) {
      return db
        .prepare(
          `SELECT q.id, q.post_id, q.account, q.target, q.state, q.error, q.due_at, q.sent_at, q.created_at, q.times, q.sent_count, t.title, substr(q.text, 1, 140) AS text
           FROM share_queue q LEFT JOIN share_targets t ON t.account = q.account AND t.name = q.target ORDER BY q.id DESC LIMIT ?`,
        )
        .all(limit)
        .map((r) => ({ id: r.id, postId: r.post_id, account: r.account, target: r.target, title: r.title ?? null, state: r.state, error: r.error ?? null, dueAt: r.due_at, sentAt: r.sent_at ?? null, createdAt: r.created_at, times: r.times, sentCount: r.sent_count, text: r.text }));
    },

    // O'z akkauntlarimizning Telegram id lari: ular guruhga yozgan xabar (biz tarqatgan e'lon) qayta yig'ilmaydi
    ownSenderIds() {
      return new Set(db.prepare("SELECT user_id FROM tg_accounts WHERE user_id IS NOT NULL").all().map((r) => String(r.user_id)));
    },
  };
}

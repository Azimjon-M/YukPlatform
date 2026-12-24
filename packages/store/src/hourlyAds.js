// Soatiga bir marta: ochiq guruhdagi yangi yuk e'loni qolgan guruhlarimizga aynan o'z matni bilan qo'yiladi (2026-12-24, Azimjon:
// «istalgan 1 ta guruhdan e'lonni ol va boshqa guruhlarga jo'nat … 1 soatda 1 marotaba»). Reklama matni qo'shilmaydi: odamlar
// Sarvarga yozadi yoki biosidagi botga kiradi. Faqat egasi O'ZI ham bir necha guruhga tarqatayotgan e'lon olinadi (minGroups).
// Yuborish — oddiy share_queue orqali (shares.js): pauza, oraliq, o'chirilganini tekshirish va himoya o'sha yerda.
import { SHARE_CHECKS_MS, freightCheck } from "./shares.js";
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const TASHKENT = 5 * HOUR;
export const DEFAULT_HOURLY = { enabled: false, everyHours: 1, fromHour: 9, toHour: 23, maxGroups: 10, minGroups: 3 };
const LIMITS = { everyHours: [1, 24], fromHour: [0, 23], toHour: [1, 24], maxGroups: [1, 50], minGroups: [1, 20] };
const RUN_NOW_MS = 10 * MINUTE; // «Hozir yuborish»: shuncha vaqt mos e'lon qidiriladi
const FRESH_MS = 3 * MINUTE;
const SCAN_POSTS = 5000;
const RETRY_MS = MINUTE; // mos e'lon topilmasa — shu soat ichida yana qaraladi

// Yozgan xabarimizga havola: ochiq guruh — t.me/nomi/id, yopiq (faqat a'zolarga ochiladi) — t.me/c/…/id
const messageUrl = (target, id) =>
  id == null ? null : target.startsWith("@") ? `https://t.me/${target.slice(1)}/${id}` : target.startsWith("-100") ? `https://t.me/c/${target.slice(4)}/${id}` : null;

export function createHourlyAdQueries(db, now) {
  db.exec("CREATE TABLE IF NOT EXISTS hourly_ads (post_id INTEGER PRIMARY KEY, at INTEGER NOT NULL, phones TEXT NOT NULL)");
  // hourly = 1 — soatlik e'lon uchun tanlangan guruh (yuk beruvchilar e'loni ro'yxatidan — enabled — mustaqil). Birinchi marta: hozirgilari
  if (!db.prepare("PRAGMA table_info(share_targets)").all().some((c) => c.name === "hourly")) {
    db.exec("ALTER TABLE share_targets ADD COLUMN hourly INTEGER NOT NULL DEFAULT 0");
    db.exec("UPDATE share_targets SET hourly = 1 WHERE enabled = 1");
  }
  const ownGroup = () => String(json("group_topics").chat ?? "@Yuk_Ekspert_chat").toLowerCase();
  const get = (key) => db.prepare("SELECT value FROM settings WHERE key = ?").get(key)?.value ?? null;
  const set = (key, value) => db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(key, String(value));
  const json = (key) => {
    try {
      return JSON.parse(get(key) ?? "null") ?? {};
    } catch {
      return {};
    }
  };
  const settings = () => ({ ...DEFAULT_HOURLY, ...json("hourly_ad") });
  let retryAt = 0;
  let scannedAt = 0;

  return {
    hourlyAdSettings: settings,
    setHourlyAd(input) {
      const next = { ...settings() };
      if (input.enabled !== undefined) next.enabled = Boolean(input.enabled);
      for (const [key, [min, max]] of Object.entries(LIMITS)) {
        const n = Math.round(Number(input[key]));
        if (input[key] != null && input[key] !== "" && Number.isFinite(n)) next[key] = Math.min(max, Math.max(min, n));
      }
      if (next.fromHour >= next.toHour) return null; // «22 dan 9 gacha» — tushunarsiz oraliq saqlanmaydi
      set("hourly_ad", JSON.stringify(next));
      if (!next.enabled) db.prepare("UPDATE share_queue SET state = 'skipped', error = 'soatlik e''lon o''chirildi' WHERE state = 'queued' AND post_id IN (SELECT post_id FROM hourly_ads)").run();
      return next;
    },
    // Collector har qadamda so'raydi. phonesOf(matn) — e'lon yaroqli bo'lsa raqamlari, aks holda null (parser store'ga bog'lanmaydi).
    // → { postId, source, groups } | null
    planHourlyAd(account, phonesOf) {
      const time = now();
      const wantedAt = Number(get("hourly_ad_now") ?? 0); // boshqaruv markazidagi «Hozir yuborish»
      const forced = wantedAt > 0 && time - wantedAt < RUN_NOW_MS;
      if (time < retryAt && !(forced && wantedAt > scannedAt)) return null;
      const s = settings();
      const share = json("share_settings");
      const local = time + TASHKENT;
      const hour = Math.floor((local % DAY) / HOUR);
      const slot = Math.floor(local / HOUR);
      if (!share.enabled || !share.accounts?.includes(account)) return null;
      if (!forced && (!s.enabled || hour < s.fromHour || hour >= s.toHour || slot - Number(get("hourly_ad_last") ?? 0) < s.everyHours)) return null;
      if (time < Number(get(`share_paused:${account}`) ?? 0)) return null;
      retryAt = time + RETRY_MS;
      scannedAt = time;
      const targets = db
        .prepare("SELECT name FROM share_targets WHERE account = ? AND hourly = 1 AND COALESCE(can_send, 1) = 1 AND lower(name) NOT IN (?, '@yuk_ekspert_chat') ORDER BY COALESCE(members, 0) DESC")
        .all(account, ownGroup())
        .map((r) => r.name)
        .filter(freightCheck(db)); // filtrdan o'tmagan guruhga hech qachon
      if (!targets.length) return null;
      const posts = db.prepare("SELECT id, source, text, posted_at, shipper, media FROM posts ORDER BY id DESC LIMIT ?").all(SCAN_POSTS);
      const spread = new Map(); // matn → shu matn chiqqan guruhlar
      for (const p of posts) {
        if (!spread.has(p.text)) spread.set(p.text, new Set());
        spread.get(p.text).add(String(p.source).toLowerCase());
      }
      const used = new Set(db.prepare("SELECT phones FROM hourly_ads WHERE at > ?").all(time - DAY).flatMap((r) => JSON.parse(r.phones)));
      const banned = db.prepare("SELECT 1 FROM bans WHERE kind = 'phone' AND value = ?");
      let best = null; // tanlangan guruhlarning eng ko'pida hali yo'q e'lon; teng bo'lsa — yangirog'i
      for (const p of posts.sort((a, b) => b.posted_at - a.posted_at)) {
        if (time - p.posted_at > FRESH_MS) break;
        const where = spread.get(p.text);
        if (p.shipper != null || p.media != null || !String(p.source).startsWith("@") || where.size < s.minGroups) continue;
        const phones = phonesOf(p.text);
        if (!phones?.length || phones.some((x) => used.has(x) || banned.get(x))) continue;
        const to = targets.filter((t) => !where.has(t.toLowerCase())).slice(0, s.maxGroups);
        if (to.length > (best?.to.length ?? 0)) best = { p, to, phones };
        if (best?.to.length === Math.min(targets.length, s.maxGroups)) break;
      }
      if (best) {
        const { p, to, phones } = best;
        const insert = db.prepare("INSERT OR IGNORE INTO share_queue (post_id, account, target, text, due_at, created_at, times, priority, own) VALUES (?, ?, ?, ?, ?, ?, 1, -1, 0)");
        db.prepare("INSERT OR IGNORE INTO hourly_ads (post_id, at, phones) VALUES (?, ?, ?)").run(p.id, time, JSON.stringify(phones));
        set("hourly_ad_last", slot);
        set("hourly_ad_now", 0);
        let groups = 0;
        for (const t of to) groups += insert.run(p.id, account, t, p.text.trim(), time, time).changes;
        return { postId: p.id, source: p.source, groups };
      }
      return null;
    },
    // Soatlik e'lon guruhlari: names — to'liq yangi tanlov (akkaunt a'zo guruhlardan). → { ok, count } | { ok: false, max | unknown | foreign }
    setHourlyGroups(account, names) {
      const list = [...new Map((Array.isArray(names) ? names : []).map((n) => [String(n).trim().toLowerCase(), String(n).trim()])).values()];
      const max = settings().maxGroups;
      if (!list.length || list.length > max) return { ok: false, max };
      const dialogs = new Map(
        db
          .prepare("SELECT peer_id, username, title, members FROM tg_dialogs WHERE account = ? AND type = 'guruh'")
          .all(account)
          .map((d) => [(d.username ? `@${d.username}` : String(d.peer_id)).toLowerCase(), d]),
      );
      const unknown = list.find((n) => n.toLowerCase() === ownGroup() || !dialogs.has(n.toLowerCase()));
      if (unknown) return { ok: false, unknown };
      const isFreight = freightCheck(db);
      const foreign = list.find((n) => !isFreight(n));
      if (foreign) return { ok: false, foreign };
      const time = now();
      const gap = (json("share_settings").defaultGapMin ?? 1) * 60;
      const find = db.prepare("SELECT name, hourly FROM share_targets WHERE account = ? AND lower(name) = lower(?)");
      db.exec("SAVEPOINT hourly_groups");
      try {
        const keep = new Set(list.map((n) => n.toLowerCase()));
        for (const r of db.prepare("SELECT name FROM share_targets WHERE account = ? AND hourly = 1").all(account)) {
          if (keep.has(r.name.toLowerCase())) continue;
          db.prepare("UPDATE share_targets SET hourly = 0 WHERE account = ? AND name = ?").run(account, r.name);
          db.prepare("UPDATE share_queue SET state = 'skipped', error = 'tanlovdan olindi' WHERE account = ? AND target = ? AND state = 'queued' AND post_id IN (SELECT post_id FROM hourly_ads)").run(account, r.name);
        }
        for (const picked of list) {
          const d = dialogs.get(picked.toLowerCase());
          const name = d.username ? `@${d.username}` : String(d.peer_id); // Telegram'dagi asl yozilishi
          const row = find.get(account, name);
          // Yangi tanlangan guruhni collector tekshiradi: yozsa bo'ladimi, sekin rejim (rescan)
          if (!row) db.prepare("INSERT INTO share_targets (account, name, title, enabled, min_plan, gap_s, added_at, members, rescan, hourly) VALUES (?, ?, ?, 0, 'free', ?, ?, ?, 1, 1)").run(account, name, d.title ?? null, gap, time, d.members ?? null);
          else if (row.hourly !== 1) db.prepare("UPDATE share_targets SET hourly = 1, rescan = 1, gone_count = 0 WHERE account = ? AND name = ?").run(account, row.name);
        }
        db.exec("RELEASE hourly_groups");
      } catch (error) {
        db.exec("ROLLBACK TO hourly_groups; RELEASE hourly_groups");
        throw error;
      }
      return { ok: true, count: list.length };
    },
    hourlyGroupCount: (account) => db.prepare("SELECT COUNT(*) AS n FROM share_targets WHERE account = ? AND hourly = 1").get(account).n,
    // Boshqaruv markazi: jadvalni kutmay bitta e'lon. → { ok } | { ok: false, pausedUntil } | { ok: false, off: true }
    runHourlyAdNow(account) {
      const time = now();
      const share = json("share_settings");
      if (!share.enabled || !share.accounts?.includes(account)) return { ok: false, off: true };
      const paused = Number(get(`share_paused:${account}`) ?? 0);
      if (paused > time) return { ok: false, pausedUntil: paused };
      set("hourly_ad_now", time);
      return { ok: true };
    },
    // Bitta soatlik e'lonni hamma guruhdan olib tashlash (Telegram 48 soatgacha ruxsat beradi) → nechta xabar | null
    removeHourlyAd(postId) {
      if (!db.prepare("SELECT 1 FROM hourly_ads WHERE post_id = ?").get(postId)) return null;
      db.prepare("UPDATE share_queue SET state = 'skipped', error = 'e''lon olib tashlandi' WHERE post_id = ? AND state = 'queued'").run(postId);
      return db
        .prepare("UPDATE share_sends SET remove = 1, check_at = NULL WHERE remove = 0 AND gone_at IS NULL AND message_id IS NOT NULL AND at > ? AND queue_id IN (SELECT id FROM share_queue WHERE post_id = ?)")
        .run(now() - 2 * DAY, postId).changes;
    },
    // Boshqaruv markazi: sozlama, pauza, keyingi vaqt va oxirgi e'lonlar guruhma-guruh
    hourlyAdView(account, { limit = 60 } = {}) {
      const time = now();
      const s = settings();
      const paused = Number(get(`share_paused:${account}`) ?? 0);
      const wantedAt = Number(get("hourly_ad_now") ?? 0);
      let nextAt = null;
      if (s.enabled) {
        const first = Math.max(time, paused, (Number(get("hourly_ad_last") ?? 0) + s.everyHours) * HOUR - TASHKENT);
        for (let at = first, i = 0; i < 26; i++, at = (Math.floor(at / HOUR) + 1) * HOUR) {
          const hour = Math.floor(((at + TASHKENT) % DAY) / HOUR);
          if (hour >= s.fromHour && hour < s.toHour) {
            nextAt = at;
            break;
          }
        }
      }
      const groups = db.prepare(
        `SELECT q.target, q.state, q.error, x.message_id, x.at, x.gone_at, x.gone_note, x.remove, x.checked_at, x.check_at, t.title, t.slow_s
           FROM share_queue q LEFT JOIN share_sends x ON x.queue_id = q.id LEFT JOIN share_targets t ON t.account = q.account AND t.name = q.target WHERE q.post_id = ? AND q.account = ? AND q.own = 0 ORDER BY q.id, x.id`,
      );
      const ads = db
        .prepare(
          // Faqat soatlik e'lonlar (2026-12-24, Azimjon: «umumiy e'lonlar emas») — yuk beruvchilarniki bu tarixga kirmaydi
          `SELECT a.post_id, a.at, a.text, p.source, p.link, p.sender, p.posted_at, src.title AS source_title
             FROM (SELECT post_id, MIN(created_at) AS at, text FROM share_queue WHERE account = ? AND own = 0 AND post_id IN (SELECT post_id FROM hourly_ads) GROUP BY post_id ORDER BY at DESC LIMIT ?) a
             LEFT JOIN posts p ON p.id = a.post_id LEFT JOIN sources src ON src.name = p.source ORDER BY a.at DESC`,
        )
        .all(account, limit)
        .map((h) => ({
          id: h.post_id,
          at: h.at,
          // Kimdan olingan: guruh nomi va e'lonni yozgan odam
          from: h.source ? { name: h.source_title ?? null, username: h.source.replace(/^@/, ""), sender: h.sender ?? null } : null,
          postedAt: h.posted_at ?? null,
          source: h.source ?? null,
          text: h.text ?? null,
          link: h.link ?? null, // asl e'lon
          groups: groups.all(h.post_id, account).map((g) => ({
            name: g.target,
            // sent | queued | failed | skipped | gone (guruh o'chirdi) | removing | removed (o'zimiz oldik)
            state: g.remove === 1 ? "removing" : g.remove === 2 ? "removed" : g.gone_at != null ? "gone" : g.state,
            note: g.gone_note ?? g.error ?? null,
            messageId: g.message_id ?? null,
            title: g.title ?? null,
            slowSec: g.slow_s ?? null, // guruhdagi limit: shuncha soniyada 1 ta xabar
            url: messageUrl(g.target, g.message_id),
            sentAt: g.at ?? null,
            goneAt: g.gone_at ?? null,
            checkedAt: g.checked_at ?? null, // Telegram'dan so'ralgan oxirgi aniq javob
            checking: g.check_at != null && g.check_at <= time,
          })),
        }));
      // Guruh bo'yicha hamma urinishlar (yuk beruvchilar e'loni ham): qabul qilyaptimi, o'chiryaptimi, oxirgisi qanday tugagan
      const results = {};
      const rows = db.prepare(
        `SELECT q.target, q.state, q.error, COALESCE(x.at, q.sent_at, q.created_at) AS at, x.gone_at, x.gone_note
           FROM share_queue q LEFT JOIN share_sends x ON x.queue_id = q.id
          WHERE q.account = ? AND q.own = 0 AND q.state IN ('sent', 'failed') AND q.created_at > ? ORDER BY at`,
      );
      for (const r of rows.all(account, time - 365 * DAY)) {
        const out = (results[r.target] ??= { sent: 0, failed: 0, gone: 0, goneNote: null, goneAt: null, last: null });
        if (r.state === "failed") out.failed++;
        else out.sent++;
        if (r.gone_at != null) {
          out.gone++;
          out.goneAt = r.gone_at;
          out.goneNote = r.gone_note ?? out.goneNote; // sababi (pullik, odam qo'shish) — guruh qayta tekshirilsa ham yo'qolmaydi
        }
        out.last = { state: r.gone_at != null ? "gone" : r.state, note: r.gone_note ?? r.error ?? null, at: r.at };
      }
      const scanning = db.prepare("SELECT name FROM share_targets WHERE account = ? AND rescan = 1").all(account).map((r) => r.name);
      // Oxirgi sutka: soatlik e'londan nechta xabar nechta guruhga ketdi va akkauntga necha kishi yozdi
      const day = db.prepare("SELECT COUNT(*) AS messages, COUNT(DISTINCT x.target) AS groups, MAX(x.at) AS lastAt FROM share_sends x JOIN share_queue q ON q.id = x.queue_id WHERE x.account = ? AND q.own = 0 AND x.at > ? AND q.post_id IN (SELECT post_id FROM hourly_ads)").get(account, time - DAY);
      const people = db.prepare("SELECT COUNT(*) AS n FROM agent_contacts WHERE last_at > ?").get(time - DAY).n;
      return { account, day: { ...day, people }, results, scanning, ownGroup: ownGroup(), settings: s, pausedUntil: paused > time ? paused : null, searching: wantedAt > 0 && time - wantedAt < RUN_NOW_MS, nextAt, ads };
    },
    // «Turibdimi»: shu e'lonning hamma xabarini Telegram'dan hozir so'rash (collector shareCheck) → nechta | null
    checkHourlyAd(postId) {
      const time = now();
      if (!db.prepare("SELECT 1 FROM share_queue WHERE post_id = ? AND own = 0 LIMIT 1").get(postId)) return null;
      return db
        .prepare("UPDATE share_sends SET check_at = ?, check_step = CASE WHEN at + ? > ? THEN -1 WHEN at + ? > ? THEN 0 WHEN at + ? > ? THEN 1 ELSE 2 END WHERE message_id IS NOT NULL AND gone_at IS NULL AND remove = 0 AND queue_id IN (SELECT id FROM share_queue WHERE post_id = ? AND own = 0)")
        .run(time, ...SHARE_CHECKS_MS.flatMap((ms) => [ms, time]), postId).changes; // avtomatik tekshiruvlar jadvali o'z joyida qoladi
    },
    // Guruhlar cheklovini qayta tekshirish: tanlanganlar yoki akkaunt a'zo bo'lgan hammasi (collector 20 soniyada bittadan) → nechta
    scanHourlyGroups(account, { all = false } = {}) {
      if (!all) return db.prepare("UPDATE share_targets SET rescan = 1 WHERE account = ? AND hourly = 1").run(account).changes;
      const gap = (json("share_settings").defaultGapMin ?? 1) * 60;
      const names = db
        .prepare("SELECT peer_id, username, title, members FROM tg_dialogs WHERE account = ? AND type = 'guruh'")
        .all(account)
        .map((d) => ({ ...d, name: d.username ? `@${d.username}` : String(d.peer_id) }))
        .filter((d) => d.name.toLowerCase() !== ownGroup());
      const update = db.prepare("UPDATE share_targets SET rescan = 1 WHERE account = ? AND lower(name) = lower(?)");
      const insert = db.prepare("INSERT INTO share_targets (account, name, title, enabled, min_plan, gap_s, added_at, members, rescan) VALUES (?, ?, ?, 0, 'free', ?, ?, ?, 1)");
      for (const d of names) if (!update.run(account, d.name).changes) insert.run(account, d.name, d.title ?? null, gap, now(), d.members ?? null);
      return names.length;
    },
    // Qo'lda pauza / davom ettirish (tarqatuvchi akkaunt o'zi pauza bo'lmaydi — live.js). until null — davom
    setSharePause(account, until = null) {
      set(`share_paused:${account}`, until == null ? 0 : Number(until));
    },
    // Egasiga hisobot (/soatlik): oxirgi 24 soat
    hourlyAdStats() {
      return {
        ...settings(),
        ...db
          .prepare(
            `SELECT COUNT(DISTINCT h.post_id) AS ads, COALESCE(SUM(q.state = 'sent'), 0) AS sent, COALESCE(SUM(q.state = 'failed'), 0) AS failed,
                    COALESCE(SUM(EXISTS (SELECT 1 FROM share_sends x WHERE x.queue_id = q.id AND x.gone_at IS NOT NULL)), 0) AS gone
               FROM hourly_ads h LEFT JOIN share_queue q ON q.post_id = h.post_id WHERE h.at > ?`,
          )
          .get(now() - DAY),
      };
    },
  };
}

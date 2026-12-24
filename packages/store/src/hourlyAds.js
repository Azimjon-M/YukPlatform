// Soatiga bir marta: ochiq guruhdagi yangi yuk e'loni qolgan guruhlarimizga aynan o'z matni bilan qo'yiladi (2026-12-24, Azimjon:
// «istalgan 1 ta guruhdan e'lonni ol va boshqa guruhlarga jo'nat … 1 soatda 1 marotaba»). Reklama matni qo'shilmaydi: odamlar
// Sarvarga yozadi yoki biosidagi botga kiradi. Faqat egasi O'ZI ham bir necha guruhga tarqatayotgan e'lon olinadi (minGroups).
// Yuborish — oddiy share_queue orqali (shares.js): pauza, oraliq, o'chirilganini tekshirish va himoya o'sha yerda.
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

export function createHourlyAdQueries(db, now) {
  db.exec("CREATE TABLE IF NOT EXISTS hourly_ads (post_id INTEGER PRIMARY KEY, at INTEGER NOT NULL, phones TEXT NOT NULL)");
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
      const own = String(json("group_topics").chat ?? "@Yuk_Ekspert_chat").toLowerCase();
      const targets = db
        .prepare("SELECT name FROM share_targets WHERE account = ? AND enabled = 1 AND COALESCE(can_send, 1) = 1 AND name LIKE '@%' AND lower(name) NOT IN (?, '@yuk_ekspert_chat') ORDER BY COALESCE(members, 0) DESC")
        .all(account, own)
        .map((r) => r.name);
      if (!targets.length) return null;
      const posts = db.prepare("SELECT id, source, text, posted_at, shipper, media FROM posts ORDER BY id DESC LIMIT ?").all(SCAN_POSTS);
      const spread = new Map(); // matn → shu matn chiqqan guruhlar
      for (const p of posts) {
        if (!spread.has(p.text)) spread.set(p.text, new Set());
        spread.get(p.text).add(String(p.source).toLowerCase());
      }
      const used = new Set(db.prepare("SELECT phones FROM hourly_ads WHERE at > ?").all(time - DAY).flatMap((r) => JSON.parse(r.phones)));
      const banned = db.prepare("SELECT 1 FROM bans WHERE kind = 'phone' AND value = ?");
      for (const p of posts.sort((a, b) => b.posted_at - a.posted_at)) {
        if (time - p.posted_at > FRESH_MS) break;
        const where = spread.get(p.text);
        if (p.shipper != null || p.media != null || !String(p.source).startsWith("@") || where.size < s.minGroups) continue;
        const phones = phonesOf(p.text);
        if (!phones?.length || phones.some((x) => used.has(x) || banned.get(x))) continue;
        const to = targets.filter((t) => !where.has(t.toLowerCase())).slice(0, s.maxGroups);
        if (!to.length) continue;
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
    hourlyAdView(account, { limit = 15 } = {}) {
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
        `SELECT q.target, q.state, q.error, x.message_id, x.at, x.gone_at, x.gone_note, x.remove
           FROM share_queue q LEFT JOIN share_sends x ON x.queue_id = q.id WHERE q.post_id = ? ORDER BY q.id`,
      );
      const ads = db
        .prepare("SELECT h.post_id, h.at, p.source, p.text FROM hourly_ads h LEFT JOIN posts p ON p.id = h.post_id ORDER BY h.at DESC LIMIT ?")
        .all(limit)
        .map((h) => ({
          id: h.post_id,
          at: h.at,
          source: h.source ?? null,
          text: h.text ?? null,
          groups: groups.all(h.post_id).map((g) => ({
            name: g.target,
            // sent | queued | failed | skipped | gone (guruh o'chirdi) | removing | removed (o'zimiz oldik)
            state: g.remove === 1 ? "removing" : g.remove === 2 ? "removed" : g.gone_at != null ? "gone" : g.state,
            note: g.gone_note ?? g.error ?? null,
            messageId: g.message_id ?? null,
          })),
        }));
      return { account, settings: s, pausedUntil: paused > time ? paused : null, searching: wantedAt > 0 && time - wantedAt < RUN_NOW_MS, nextAt, ads };
    },
    // Qo'lda pauza / davom ettirish (himoya ham shu joyga yozadi). until null — davom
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

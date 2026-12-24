// Soatiga bir marta: ochiq guruhdagi yangi yuk e'loni qolgan guruhlarimizga aynan o'z matni bilan qo'yiladi (2026-12-24, Azimjon:
// «istalgan 1 ta guruhdan e'lonni ol va boshqa guruhlarga jo'nat … 1 soatda 1 marotaba»). Reklama matni qo'shilmaydi: odamlar
// Sarvarga yozadi yoki biosidagi botga kiradi. Faqat egasi O'ZI ham bir necha guruhga tarqatayotgan e'lon olinadi (minGroups).
// Yuborish — oddiy share_queue orqali (shares.js): pauza, oraliq, o'chirilganini tekshirish va himoya o'sha yerda.
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const TASHKENT = 5 * HOUR;
export const DEFAULT_HOURLY = { enabled: false, fromHour: 9, toHour: 23, maxGroups: 10, minGroups: 3 };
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

  return {
    hourlyAdSettings: settings,
    setHourlyAd(input) {
      const next = { ...settings(), ...input };
      set("hourly_ad", JSON.stringify(next));
      if (!next.enabled) db.prepare("UPDATE share_queue SET state = 'skipped', error = 'soatlik e''lon o''chirildi' WHERE state = 'queued' AND post_id IN (SELECT post_id FROM hourly_ads)").run();
      return next;
    },
    // Collector har qadamda so'raydi. phonesOf(matn) — e'lon yaroqli bo'lsa raqamlari, aks holda null (parser store'ga bog'lanmaydi).
    // → { postId, source, groups } | null
    planHourlyAd(account, phonesOf) {
      const time = now();
      if (time < retryAt) return null;
      const s = settings();
      const share = json("share_settings");
      const local = time + TASHKENT;
      const hour = Math.floor((local % DAY) / HOUR);
      const slot = Math.floor(local / HOUR);
      if (!s.enabled || !share.enabled || !share.accounts?.includes(account) || hour < s.fromHour || hour >= s.toHour) return null;
      if (Number(get("hourly_ad_last") ?? 0) >= slot || time < Number(get(`share_paused:${account}`) ?? 0)) return null;
      retryAt = time + RETRY_MS;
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
        let groups = 0;
        for (const t of to) groups += insert.run(p.id, account, t, p.text.trim(), time, time).changes;
        return { postId: p.id, source: p.source, groups };
      }
      return null;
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

// Guruhlarda soatiga bir marta reklama (2026-12-24, Azimjon: «5 sekundda 1 ta, ~50 ta guruhga … 1 soatda 1, 09:00 dan 23:00 gacha»)
// va yordamchi akkaunt (Sarvar) bilan gaplashganlar hisobi. Yuborish — o'sha share_queue orqali (shares.js nextShare), post_id
// manfiy (= −soat raqami): yuk beruvchilarning e'lonlari har doim oldin ketadi (priority −1) va ularning kunlik chegarasi yeyilmaydi.
// O'zini himoya qiladi: xabarimizni o'chirgan guruhga reklama boshqa yozilmaydi; bir safarda ko'pi o'chirilsa — ertagacha to'xtaydi.
import { promoRoute, promoText, PROMO_LOADS } from "@yuk/shared";

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
const TASHKENT = 5 * HOUR;
export const DEFAULT_PROMO = { enabled: false, fromHour: 9, toHour: 23, maxGroups: 50 };
const LOADS_WINDOW_MS = 30 * 60_000;
const MIN_LOADS = 3;
const SLOW_MAX_S = 1800; // «sekin rejim»i bundan uzun guruhda reklama yuk beruvchining e'loniga xalaqit beradi
const GONE_STOP = { min: 5, share: 0.3 }; // bir safarda kamida 5 ta va 30% i o'chirilsa — to'xtash

export const PROMO_SQL = `
CREATE TABLE IF NOT EXISTS agent_contacts (
  chat_id INTEGER PRIMARY KEY,
  first_at INTEGER NOT NULL,
  last_at INTEGER NOT NULL,
  messages INTEGER NOT NULL DEFAULT 1,
  was_user INTEGER NOT NULL            -- birinchi yozganda bizning foydalanuvchimiz edimi
);
`;

export function createSharePromoQueries(db, now) {
  db.exec(PROMO_SQL);
  if (!db.prepare("PRAGMA table_info(share_targets)").all().some((c) => c.name === "promo")) db.exec("ALTER TABLE share_targets ADD COLUMN promo INTEGER NOT NULL DEFAULT 1");
  const get = (key) => db.prepare("SELECT value FROM settings WHERE key = ?").get(key)?.value ?? null;
  const set = (key, value) => db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(key, String(value));
  const json = (key) => {
    try {
      return JSON.parse(get(key) ?? "null") ?? {};
    } catch {
      return {};
    }
  };
  const settings = () => ({ ...DEFAULT_PROMO, ...json("share_promo") });
  const runStats = (postId) =>
    db
      .prepare("SELECT COUNT(*) AS sent, COALESCE(SUM(x.gone_at IS NOT NULL), 0) AS gone FROM share_sends x JOIN share_queue q ON q.id = x.queue_id WHERE q.post_id = ?")
      .get(postId);

  return {
    promoSettings: settings,
    setPromoSettings(input) {
      const next = { ...settings(), ...input };
      set("share_promo", JSON.stringify(next));
      if (input.enabled) set("share_promo_stop", 0);
      if (input.enabled === false) db.prepare("UPDATE share_queue SET state = 'skipped', error = 'reklama o''chirildi' WHERE post_id < 0 AND state = 'queued'").run();
      return next;
    },

    // Collector har qadamda so'raydi: shu soatning reklamasi hali qo'yilmagan bo'lsa — navbatga.
    // → { groups } | { stopped: true, sent, gone } (ko'p o'chirildi — ertagacha) | null
    planPromo(account) {
      const s = settings();
      if (!s.enabled) return null;
      const time = now();
      const local = time + TASHKENT;
      const hour = Math.floor((local % DAY) / HOUR);
      const slot = Math.floor(local / HOUR);
      const share = json("share_settings");
      if (hour < s.fromHour || hour >= s.toHour || !share.enabled || !share.accounts?.includes(account)) return null;
      const last = Number(get("share_promo_last") ?? 0);
      if (last >= slot || time < Number(get(`share_paused:${account}`) ?? 0) || time < Number(get("share_promo_stop") ?? 0)) return null;
      const bot = get("bot_username")?.replace(/^@/, "");
      const agent = db.prepare("SELECT username FROM tg_accounts WHERE name = ?").get(account)?.username;
      if (!bot || !agent) return null;
      set("share_promo_last", slot);
      const prev = last ? runStats(-last) : { sent: 0, gone: 0 };
      if (prev.gone >= GONE_STOP.min && prev.gone >= prev.sent * GONE_STOP.share) {
        set("share_promo_stop", (Math.floor(local / DAY) + 1) * DAY - TASHKENT);
        return { stopped: true, ...prev };
      }
      // Yangi yuklar, har yo'nalish bir marta. Shu guruhning o'zidan olingan yuk o'sha guruhga yozilmaydi
      const fresh = db
        .prepare("SELECT l.data, p.source FROM loads l JOIN posts p ON p.id = l.post_id WHERE l.kind = 'yuk' AND l.created_at > ? AND p.shipper IS NULL AND p.source LIKE '@%' ORDER BY l.id DESC LIMIT 200")
        .all(time - LOADS_WINDOW_MS)
        .map((r) => ({ load: JSON.parse(r.data), source: r.source.toLowerCase() }))
        .filter((x) => promoRoute(x.load));
      const ownGroup = String(json("group_topics").chat ?? "@Yuk_Ekspert_chat").toLowerCase();
      const targets = db
        .prepare("SELECT name FROM share_targets WHERE account = ? AND can_send = 1 AND promo = 1 AND COALESCE(slow_s, 0) <= ? AND name LIKE '@%' AND lower(name) NOT IN (?, '@yuk_ekspert_chat') ORDER BY COALESCE(members, 0) DESC LIMIT ?")
        .all(account, SLOW_MAX_S, ownGroup, s.maxGroups);
      const insert = db.prepare("INSERT OR IGNORE INTO share_queue (post_id, account, target, text, due_at, created_at, times, priority, own) VALUES (?, ?, ?, ?, ?, ?, 1, -1, 0)");
      let groups = 0;
      for (const t of targets) {
        const routes = new Set();
        const loads = [];
        for (const x of fresh) {
          const route = promoRoute(x.load);
          if (x.source === t.name.toLowerCase() || routes.has(route)) continue;
          routes.add(route);
          if (loads.push(x.load) === PROMO_LOADS) break;
        }
        if (loads.length < MIN_LOADS) continue;
        groups += insert.run(-slot, account, t.name, promoText(loads, { bot, agent, variant: slot }), time, time).changes;
      }
      return { groups };
    },

    // Egasiga hisobot (/reklama): oxirgi 24 soat
    promoStats() {
      const since = now() - DAY;
      return {
        ...settings(),
        stoppedUntil: Math.max(Number(get("share_promo_stop") ?? 0) - now(), 0) ? Number(get("share_promo_stop")) : null,
        ...db
          .prepare("SELECT COUNT(DISTINCT q.post_id) AS runs, COUNT(*) AS sent, COALESCE(SUM(x.gone_at IS NOT NULL), 0) AS gone FROM share_sends x JOIN share_queue q ON q.id = x.queue_id WHERE q.post_id < 0 AND x.at > ?")
          .get(since),
        refused: db.prepare("SELECT COUNT(*) AS n FROM share_targets WHERE promo = 0").get().n,
        // Sarvarga yozganlar: begonalar va ulardan keyin botga kirganlari
        ...db
          .prepare(
            `SELECT COUNT(*) AS people, COALESCE(SUM(c.was_user = 0), 0) AS guests,
                    COALESCE(SUM(c.was_user = 0 AND EXISTS (SELECT 1 FROM drivers d WHERE d.chat_id = c.chat_id AND d.created_at >= c.first_at)), 0) AS joined
               FROM agent_contacts c WHERE c.last_at > ?`,
          )
          .get(since),
      };
    },

    // Yordamchiga yozgan odam → { first: birinchi marta yozyaptimi }
    touchAgentContact(chatId, { user = false } = {}) {
      const time = now();
      const first = db.prepare("INSERT OR IGNORE INTO agent_contacts (chat_id, first_at, last_at, was_user) VALUES (?, ?, ?, ?)").run(Number(chatId), time, time, user ? 1 : 0).changes > 0;
      if (!first) db.prepare("UPDATE agent_contacts SET last_at = ?, messages = messages + 1 WHERE chat_id = ?").run(time, Number(chatId));
      return { first };
    },

    // Shu akkaunt guruhdagi qaysi xabarimizni yozgan: "ad" — yuk beruvchining e'loni, "promo" — reklama, null — bilmaymiz
    shareMessageKind(target, messageId) {
      const row = db.prepare("SELECT q.post_id FROM share_sends x JOIN share_queue q ON q.id = x.queue_id WHERE lower(x.target) = lower(?) AND x.message_id = ? ORDER BY x.id DESC LIMIT 1").get(target, messageId);
      return row ? (row.post_id < 0 ? "promo" : "ad") : null;
    },
    isShareGroup(target) {
      return db.prepare("SELECT 1 FROM share_targets WHERE lower(name) = lower(?) LIMIT 1").get(target) != null;
    },
    // Oxirgi sutkada guruhlarga tarqatilgan e'lonlar (matni guruhlarda ochiq turibdi) — Sarvar qaysi yuk so'ralayotganini bilsin
    recentShareAds(limit = 8) {
      return db
        .prepare(
          `SELECT s.created_at, s.stopped_at, (SELECT q.text FROM share_queue q WHERE q.post_id = s.post_id AND q.own = 0 LIMIT 1) AS text
             FROM share_posts s WHERE s.created_at > ? AND s.mode != 'off' ORDER BY s.post_id DESC LIMIT ?`,
        )
        .all(now() - DAY, limit)
        .filter((r) => r.text)
        .map((r) => ({ at: r.created_at, stopped: r.stopped_at != null, text: r.text }));
    },
  };
}

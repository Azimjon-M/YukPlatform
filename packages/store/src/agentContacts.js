// Yordamchi akkauntga (Sarvar) shaxsiy chatda yozganlar hisobi (2026-12-24). Botimizdan foydalanmaydigan odamga («mehmon»)
// bot haqidagi taklif BIR MARTA aytiladi (pitched_at). Guruhlarga reklama yozilmaydi: u yerga faqat yuk e'lonlari boradi.
const DAY = 24 * 60 * 60_000;

export const CONTACTS_SQL = `
CREATE TABLE IF NOT EXISTS agent_contacts (
  chat_id INTEGER PRIMARY KEY,
  first_at INTEGER NOT NULL,
  last_at INTEGER NOT NULL,
  messages INTEGER NOT NULL DEFAULT 1,
  was_user INTEGER NOT NULL            -- birinchi yozganda bizning foydalanuvchimiz edimi
);
`;

export function createAgentContactQueries(db, now) {
  db.exec(CONTACTS_SQL);
  if (!db.prepare("PRAGMA table_info(agent_contacts)").all().some((c) => c.name === "pitched_at")) db.exec("ALTER TABLE agent_contacts ADD COLUMN pitched_at INTEGER");

  return {
    // Yordamchiga yozgan odam → { first: birinchi marta yozyaptimi }
    touchAgentContact(chatId, { user = false } = {}) {
      const time = now();
      const first = db.prepare("INSERT OR IGNORE INTO agent_contacts (chat_id, first_at, last_at, was_user) VALUES (?, ?, ?, ?)").run(Number(chatId), time, time, user ? 1 : 0).changes > 0;
      if (!first) db.prepare("UPDATE agent_contacts SET last_at = ?, messages = messages + 1 WHERE chat_id = ?").run(time, Number(chatId));
      return { first };
    },
    // Taklif hali aytilmaganmi. Javob ketgandan keyin markAgentPitched — AI xato bersa, keyingi javobda aytiladi
    agentPitchDue(chatId) {
      return db.prepare("SELECT pitched_at FROM agent_contacts WHERE chat_id = ?").get(Number(chatId))?.pitched_at == null;
    },
    markAgentPitched(chatId) {
      db.prepare("UPDATE agent_contacts SET pitched_at = ? WHERE chat_id = ?").run(now(), Number(chatId));
    },
    // Egasiga hisobot (/reklama): oxirgi 24 soatda yozganlar, begonalari, taklif olganlari va keyin botga kirganlari
    agentContactStats() {
      return db
        .prepare(
          `SELECT COUNT(*) AS people, COALESCE(SUM(c.was_user = 0), 0) AS guests, COALESCE(SUM(c.pitched_at IS NOT NULL), 0) AS pitched,
                  COALESCE(SUM(c.was_user = 0 AND EXISTS (SELECT 1 FROM drivers d WHERE d.chat_id = c.chat_id AND d.created_at >= c.first_at)), 0) AS joined
             FROM agent_contacts c WHERE c.last_at > ?`,
        )
        .get(now() - DAY);
    },

    // Shu xabarni akkaunt yuk e'loni sifatida yozganmi (guruhdagi murojaatga javob matni shunga qarab)
    isShareMessage(target, messageId) {
      return db.prepare("SELECT 1 FROM share_sends x JOIN share_queue q ON q.id = x.queue_id WHERE lower(x.target) = lower(?) AND x.message_id = ? AND q.post_id > 0 LIMIT 1").get(target, messageId) != null;
    },
    isShareGroup(target) {
      return db.prepare("SELECT 1 FROM share_targets WHERE lower(name) = lower(?) LIMIT 1").get(target) != null;
    },
    // Oxirgi sutkada guruhlarga tarqatilgan e'lonlar (matni guruhlarda ochiq turibdi) — Sarvar qaysi yuk so'ralayotganini bilsin
    recentShareAds(limit = 8) {
      return db
        .prepare(
          `SELECT s.created_at, s.stopped_at, 0 AS found, (SELECT q.text FROM share_queue q WHERE q.post_id = s.post_id AND q.own = 0 LIMIT 1) AS text
             FROM share_posts s WHERE s.created_at > ? AND s.mode != 'off'
           UNION ALL SELECT h.at, NULL, 1, (SELECT q.text FROM share_queue q WHERE q.post_id = h.post_id AND q.state = 'sent' LIMIT 1) FROM hourly_ads h WHERE h.at > ?
           ORDER BY 1 DESC LIMIT ?`,
        )
        .all(now() - DAY, now() - DAY, limit)
        .filter((r) => r.text)
        .map((r) => ({ at: r.created_at, stopped: r.stopped_at != null, found: r.found === 1, text: r.text }));
    },
  };
}

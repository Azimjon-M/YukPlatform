// Ilova ichidagi shaxsiy chatlar (Telegram'dan tashqari, @username qidiruv orqali yozishmalar).
// Har juft foydalanuvchi uchun yagona juftlik kaliti (a_id = min, b_id = max) — suhbat tarixi,
// oxirgi xabar va o'qilmaganlar soni indekslangan holda tez olinadi.
export const DIRECT_CHATS_SQL = `
CREATE TABLE IF NOT EXISTS direct_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  a_id INTEGER NOT NULL,
  b_id INTEGER NOT NULL,
  sender_id INTEGER NOT NULL,
  recipient_id INTEGER NOT NULL,
  text TEXT NOT NULL,
  audio TEXT,
  duration_ms INTEGER,
  read_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS dm_pair ON direct_messages (a_id, b_id, id);
CREATE INDEX IF NOT EXISTS dm_recipient_unread ON direct_messages (recipient_id, read_at);
CREATE INDEX IF NOT EXISTS dm_sender ON direct_messages (sender_id, id);
`;

const pairOf = (u1, u2) => {
  const x = Number(u1);
  const y = Number(u2);
  return x < y ? [x, y] : [y, x];
};

const peerView = (row) => ({
  chatId: row.chat_id,
  name: row.name ?? null,
  username: row.username ?? null,
});

const msgView = (row, viewerId) => ({
  id: row.id,
  from: row.sender_id === Number(viewerId) ? "me" : "them",
  text: row.text ?? "",
  audio: Boolean(row.audio),
  durationMs: row.duration_ms ?? null,
  read: row.read_at != null,
  at: row.created_at,
});

export function createDirectChatQueries(db, now, notBannedSql = "1=1") {
  db.exec(DIRECT_CHATS_SQL);
  const cols = db.prepare("PRAGMA table_info(direct_messages)").all().map((c) => c.name);
  if (!cols.includes("audio")) db.exec("ALTER TABLE direct_messages ADD COLUMN audio TEXT");
  if (!cols.includes("duration_ms")) db.exec("ALTER TABLE direct_messages ADD COLUMN duration_ms INTEGER");

  const q = {
    search: db.prepare(
      `SELECT chat_id, name, username
       FROM drivers
       WHERE chat_id != ?
         AND deleted_at IS NULL
         AND username IS NOT NULL
         AND trim(username) != ''
         AND ${notBannedSql}
         AND (
           CASE WHEN length(?) = 1 THEN lower(username) LIKE ? ESCAPE '\\'
           ELSE lower(username) LIKE ? ESCAPE '\\' END
         )
       ORDER BY
         CASE WHEN lower(username) = ? THEN 0 WHEN lower(username) LIKE ? ESCAPE '\\' THEN 1 ELSE 2 END,
         updated_at DESC
       LIMIT ?`,
    ),
    peer: db.prepare(
      `SELECT chat_id, name, username, deleted_at, (${notBannedSql}) AS allowed
       FROM drivers
       WHERE chat_id = ?`,
    ),
    hasPair: db.prepare("SELECT 1 FROM direct_messages WHERE a_id = ? AND b_id = ? LIMIT 1"),
    list: db.prepare(
      `SELECT
         m.id AS last_id,
         m.sender_id AS last_sender_id,
         m.text AS last_text,
         m.audio AS last_audio,
         m.read_at AS last_read_at,
         m.created_at AS last_at,
         CASE WHEN m.a_id = ? THEN m.b_id ELSE m.a_id END AS peer_id,
         d.name AS peer_name,
         d.username AS peer_username,
         (SELECT COUNT(*) FROM direct_messages u WHERE u.a_id = m.a_id AND u.b_id = m.b_id AND u.recipient_id = ? AND u.read_at IS NULL) AS unread
       FROM direct_messages m
       JOIN (
         SELECT a_id, b_id, MAX(id) AS max_id
         FROM direct_messages
         WHERE a_id = ? OR b_id = ?
         GROUP BY a_id, b_id
       ) latest ON latest.max_id = m.id
       LEFT JOIN drivers d ON d.chat_id = (CASE WHEN m.a_id = ? THEN m.b_id ELSE m.a_id END)
       ORDER BY m.id DESC
       LIMIT ?`,
    ),
    history: db.prepare(
      "SELECT * FROM (SELECT * FROM direct_messages WHERE a_id = ? AND b_id = ? ORDER BY id DESC LIMIT ?) ORDER BY id ASC",
    ),
    after: db.prepare("SELECT * FROM direct_messages WHERE a_id = ? AND b_id = ? AND id > ? ORDER BY id ASC LIMIT ?"),
    insert: db.prepare(
      "INSERT INTO direct_messages (a_id, b_id, sender_id, recipient_id, text, audio, duration_ms, read_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)",
    ),
    getById: db.prepare("SELECT * FROM direct_messages WHERE id = ?"),
    audioFor: db.prepare("SELECT audio FROM direct_messages WHERE id = ? AND (sender_id = ? OR recipient_id = ?)"),
    markRead: db.prepare(
      "UPDATE direct_messages SET read_at = ? WHERE a_id = ? AND b_id = ? AND recipient_id = ? AND read_at IS NULL",
    ),
    readCursor: db.prepare(
      "SELECT MAX(id) AS id FROM direct_messages WHERE a_id = ? AND b_id = ? AND sender_id = ? AND read_at IS NOT NULL",
    ),
    sentSince: db.prepare("SELECT COUNT(*) AS n FROM direct_messages WHERE sender_id = ? AND recipient_id = ? AND created_at >= ?"),
    incomingAfter: db.prepare(
      "SELECT id, sender_id, text, audio, created_at FROM direct_messages WHERE recipient_id = ? AND id > ? ORDER BY id ASC LIMIT ?",
    ),
    unreadTotal: db.prepare("SELECT COUNT(*) AS n FROM direct_messages WHERE recipient_id = ? AND read_at IS NULL"),
  };

  return {
    // @username bo'yicha ro'yxatdan o'tgan foydalanuvchilarni qidirish (o'zidan va bloklangan/o'chirilganlardan tashqari)
    searchChatUsers(viewerId, rawQuery, limit = 20) {
      const cleaned = String(rawQuery ?? "").trim().replace(/^@+/, "").toLowerCase();
      if (!cleaned) return [];
      const esc = cleaned.replace(/[\\%_]/g, "\\$&");
      return q.search
        .all(Number(viewerId), cleaned, `${esc}%`, `%${esc}%`, cleaned, `${esc}%`, limit)
        .map(peerView);
    },

    // Suhbatdosh ma'lumoti: mavjud bo'lsa { chatId, name, username, canSend } | null
    getChatPeer(viewerId, peerId) {
      const id = Number(peerId);
      const me = Number(viewerId);
      if (!Number.isSafeInteger(id) || id === me) return null;
      const row = q.peer.get(id);
      if (!row) return null;
      const canSend = row.deleted_at == null && Boolean(row.allowed);
      if (!canSend) {
        const [a, b] = pairOf(me, id);
        if (!q.hasPair.get(a, b)) return null;
      }
      return { ...peerView(row), canSend };
    },

    // Foydalanuvchi yozishgan barcha suhbatlar ro'yxati (oxirgi xabar va o'qilmaganlar soni bilan)
    listDirectChats(viewerId, limit = 50) {
      const me = Number(viewerId);
      return q.list.all(me, me, me, me, me, limit).map((row) => ({
        peer: {
          chatId: row.peer_id,
          name: row.peer_name ?? null,
          username: row.peer_username ?? null,
        },
        last: {
          id: row.last_id,
          from: row.last_sender_id === me ? "me" : "them",
          text: row.last_text || (row.last_audio ? "🎤 Ovozli xabar" : ""),
          audio: Boolean(row.last_audio),
          read: row.last_read_at != null,
          at: row.last_at,
        },
        unread: Number(row.unread || 0),
      }));
    },

    // Suhbat xabarlari (?after=id bo'lsa faqat keyingilar)
    directMessages(viewerId, peerId, { after = 0, limit = 100 } = {}) {
      const [a, b] = pairOf(viewerId, peerId);
      const rows = after > 0 ? q.after.all(a, b, Number(after), limit) : q.history.all(a, b, limit);
      return rows.map((row) => msgView(row, viewerId));
    },

    // Suhbatdoshdan kelgan xabarlarni o'qilgan deb belgilash
    markDirectRead(viewerId, peerId) {
      const [a, b] = pairOf(viewerId, peerId);
      return Number(q.markRead.run(now(), a, b, Number(viewerId)).changes || 0);
    },

    // Men yuborgan xabarlardan suhbatdosh o'qigan eng oxirgi id (✓✓ belgisi uchun)
    directReadCursor(viewerId, peerId) {
      const [a, b] = pairOf(viewerId, peerId);
      return Number(q.readCursor.get(a, b, Number(viewerId))?.id || 0);
    },

    // Shu suhbatdoshga sinceMs dan beri yuborilgan xabarlar soni (agent kunlik limiti uchun)
    directSentCountSince: (senderId, recipientId, sinceMs) =>
      Number(q.sentSince.get(Number(senderId), Number(recipientId), Number(sinceMs))?.n || 0),

    // Agentga ilovadan kelgan yangi xabarlar (opsResponder navbati uchun)
    incomingDirectMessagesAfter: (recipientId, afterId = 0, limit = 20) =>
      q.incomingAfter.all(Number(recipientId), Number(afterId), limit).map((row) => ({
        id: row.id,
        fromId: row.sender_id,
        text: row.text ?? "",
        audio: Boolean(row.audio),
        at: row.created_at,
      })),

    // Ovozli xabar fayli nomi (faqat yuboruvchi yoki qabul qiluvchiga)
    directAudioOf: (viewerId, id) => q.audioFor.get(Number(id), Number(viewerId), Number(viewerId))?.audio ?? null,

    // Hamma suhbatlardagi jami o'qilmagan xabarlar soni
    unreadDirectCount: (viewerId) => Number(q.unreadTotal.get(Number(viewerId))?.n || 0),

    // Xabar yuborish → { id, from: "me", text, audio, durationMs, read: false, at }
    sendDirectMessage(senderId, recipientId, text = "", { audio = null, durationMs = null } = {}) {
      const s = Number(senderId);
      const r = Number(recipientId);
      if (!Number.isSafeInteger(s) || !Number.isSafeInteger(r) || s === r) {
        throw new Error("Qabul qiluvchi noto'g'ri");
      }
      const clean = String(text ?? "").trim();
      if (!clean && !audio) throw new Error("Xabar bo'sh");
      const [a, b] = pairOf(s, r);
      const { lastInsertRowid } = q.insert.run(a, b, s, r, clean, audio ?? null, durationMs ?? null, now());
      return msgView(q.getById.get(Number(lastInsertRowid)), s);
    },
  };
}

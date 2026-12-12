// Boshqaruv markazi adminlari va ular qilgan ishlar jurnali (Azimjon, 2026-12-12: «Dashboardga Adminlar sahifasi
// kerak. Men loyihaga adminlar tayinlashim mumkin. Ularning username va paroli va ular qilgan ishlar logda saqlansin»).
//
// Egasi (asosiy hisob) — eskicha settings.admin_user / admin_pass_hash da. Bu yerda — egasi tayinlagan QO'SHIMCHA
// adminlar: har birining o'z logini va paroli bor. Parol bazada faqat hisoblangan (scrypt) ko'rinishda turadi —
// uni hech kim (egasi ham) o'qiy olmaydi; hisoblash apps/api/src/adminAuth.js da.
//
// admin_log — panelda qilingan har bir O'ZGARTIRISH (GET emas): kim, qachon, nima, natija. Egasining ishlari ham yoziladi.
const DAY = 24 * 60 * 60 * 1000;
export const ADMIN_LOG_KEEP_DAYS = 180; // jurnal shuncha kun saqlanadi
export const ADMIN_MAX = 30; // adminlar soni chegarasi

export function migrateAdmins(db) {
  db.exec(`
CREATE TABLE IF NOT EXISTS admins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  login TEXT NOT NULL UNIQUE,       -- kichik harflarda (adminAuth.normalizeLogin)
  name TEXT,                        -- kimligi (egasi uchun eslatma): «Sardor, operator»
  pass_hash TEXT NOT NULL,          -- scrypt:<salt>|<hash>
  pass_set_at INTEGER NOT NULL,     -- parol almashsa eski sessiyalar uziladi
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  last_login_at INTEGER
);
CREATE TABLE IF NOT EXISTS admin_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  login TEXT NOT NULL,
  role TEXT NOT NULL,               -- owner | admin
  action TEXT NOT NULL,             -- o'zbekcha nomi: «Foydalanuvchini blokladi»
  method TEXT,
  path TEXT,
  detail TEXT,                      -- so'rov mazmuni (parol / kalitlarsiz, qisqartirilgan)
  status INTEGER,                   -- HTTP javob kodi (200 — bajarildi, 4xx/5xx — bajarilmadi)
  ip TEXT
);
CREATE INDEX IF NOT EXISTS admin_log_at ON admin_log (at);
CREATE INDEX IF NOT EXISTS admin_log_login ON admin_log (login, at);
`);
  // pass_enc — parolning data/secret.key bilan SHIFRLANGAN nusxasi (Azimjon, 2026-12-12: «accordion ochilsa login va
  // parollar ko'rinsin, hatto o'zimniki ham»). Faqat egasiga ko'rsatiladi; kalit faylisiz o'qib bo'lmaydi
  if (!db.prepare("PRAGMA table_info(admins)").all().some((c) => c.name === "pass_enc")) db.exec("ALTER TABLE admins ADD COLUMN pass_enc TEXT");
}

const adminRow = (r) =>
  r && { id: r.id, login: r.login, name: r.name ?? null, active: r.active === 1, createdAt: r.created_at, lastLoginAt: r.last_login_at ?? null, passSetAt: r.pass_set_at };

export function createAdminAccounts(db, now = Date.now) {
  return {
    // Ro'yxat (parolsiz) + har birining jurnaldagi ishlari soni va oxirgi ishi
    listAdmins() {
      return db
        .prepare(
          `SELECT a.*, (SELECT COUNT(*) FROM admin_log l WHERE l.login = a.login AND l.role = 'admin') AS actions,
                  (SELECT MAX(at) FROM admin_log l WHERE l.login = a.login AND l.role = 'admin') AS last_action_at
           FROM admins a ORDER BY a.id`,
        )
        .all()
        .map((r) => ({ ...adminRow(r), actions: r.actions, lastActionAt: r.last_action_at ?? null }));
    },
    getAdmin: (id) => adminRow(db.prepare("SELECT * FROM admins WHERE id = ?").get(Number(id))),
    // Kirish tekshiruvi uchun: parol hisobi bilan (faqat adminAuth ishlatadi, javoblarga chiqmaydi)
    adminSecret(key) {
      const r = typeof key === "number" ? db.prepare("SELECT * FROM admins WHERE id = ?").get(key) : db.prepare("SELECT * FROM admins WHERE login = ?").get(String(key));
      return r ? { ...adminRow(r), passHash: r.pass_hash, passEnc: r.pass_enc ?? null } : null;
    },
    // → admin | { error: "taken" | "limit" }
    addAdmin({ login, name = null, passHash, passEnc = null }) {
      if (db.prepare("SELECT COUNT(*) AS n FROM admins").get().n >= ADMIN_MAX) return { error: "limit" };
      if (db.prepare("SELECT 1 FROM admins WHERE login = ?").get(login)) return { error: "taken" };
      const time = now();
      const id = db.prepare("INSERT INTO admins (login, name, pass_hash, pass_enc, pass_set_at, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(login, name ? String(name).trim().slice(0, 80) || null : null, passHash, passEnc, time, time).lastInsertRowid;
      return adminRow(db.prepare("SELECT * FROM admins WHERE id = ?").get(Number(id)));
    },
    // name / active / passHash dan berilgani o'zgaradi. Parol almashsa yoki o'chirilsa — sessiyalari uziladi (pass_set_at)
    updateAdmin(id, { name, active, passHash, passEnc } = {}) {
      const row = db.prepare("SELECT * FROM admins WHERE id = ?").get(Number(id));
      if (!row) return null;
      if (name !== undefined) db.prepare("UPDATE admins SET name = ? WHERE id = ?").run(name ? String(name).trim().slice(0, 80) || null : null, row.id);
      if (active !== undefined) db.prepare("UPDATE admins SET active = ? WHERE id = ?").run(active ? 1 : 0, row.id);
      if (passEnc !== undefined) db.prepare("UPDATE admins SET pass_enc = ? WHERE id = ?").run(passEnc, row.id); // sessiyalarni uzmaydi
      if (passHash !== undefined) db.prepare("UPDATE admins SET pass_hash = ?, pass_set_at = ? WHERE id = ?").run(passHash, now(), row.id);
      return adminRow(db.prepare("SELECT * FROM admins WHERE id = ?").get(row.id));
    },
    // Admin o'chiriladi, jurnaldagi ishlari QOLADI (kim nima qilgani yo'qolmasin)
    removeAdmin: (id) => db.prepare("DELETE FROM admins WHERE id = ?").run(Number(id)).changes > 0,
    touchAdminLogin: (id) => void db.prepare("UPDATE admins SET last_login_at = ? WHERE id = ?").run(now(), Number(id)),

    addAdminLog({ login, role, action, method = null, path = null, detail = null, status = null, ip = null }) {
      db.prepare("INSERT INTO admin_log (at, login, role, action, method, path, detail, status, ip) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
        now(), String(login ?? "?").slice(0, 60), role === "admin" ? "admin" : "owner", String(action).slice(0, 200), method, path ? String(path).slice(0, 200) : null,
        detail ? String(detail).slice(0, 600) : null, status, ip ? String(ip).slice(0, 60) : null,
      );
      if (Math.random() < 0.02) db.prepare("DELETE FROM admin_log WHERE at < ?").run(now() - ADMIN_LOG_KEEP_DAYS * DAY);
    },
    // Yangi → eski. login — bitta odamniki; before — sahifalash (shu id dan eskilari)
    // Egasining o'zi haqida (ro'yxatda u ham ko'rinsin): ishlari soni, oxirgi ishi va oxirgi kirishi
    ownerLogStats() {
      const r = db.prepare("SELECT COUNT(*) AS actions, MAX(at) AS last_action_at, MAX(CASE WHEN path = '/login' THEN at END) AS last_login_at FROM admin_log WHERE role = 'owner'").get();
      return { actions: r.actions, lastActionAt: r.last_action_at ?? null, lastLoginAt: r.last_login_at ?? null };
    },
    // role: "owner" — faqat egasining ishlari (logini o'zgargan bo'lsa ham hammasi)
    adminLog({ login = null, role = null, before = null, limit = 100 } = {}) {
      const where = [];
      const args = [];
      if (role === "owner" || role === "admin") where.push("role = ?"), args.push(role);
      if (login) where.push("login = ?"), args.push(String(login));
      if (before) where.push("id < ?"), args.push(Number(before));
      const size = Math.min(Math.max(Number(limit) || 100, 1), 500);
      const rows = db.prepare(`SELECT * FROM admin_log ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY id DESC LIMIT ?`).all(...args, size + 1);
      return { items: rows.slice(0, size).map((r) => ({ id: r.id, at: r.at, login: r.login, role: r.role, action: r.action, method: r.method, path: r.path, detail: r.detail, status: r.status, ip: r.ip })), more: rows.length > size };
    },
  };
}

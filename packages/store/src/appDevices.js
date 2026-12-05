// Ilova qurilmalari (Azimjon, 2026-11-26: «1 akkauntda bir nechta qurilma ishlay olmasin, max 2 ta; yana kirmoqchi bo'lsa
// qaysidir qurilmani chiqaradigan qil. Bu faqat ilova uchun»). Har ilovaga kirish — bitta qator: tokenning sha256 izi
// (tokenning o'zi saqlanmaydi), qurilma nomi, qachon kirdi / oxirgi marta ko'rindi, chiqarilgan bo'lsa — qachon.
// Faol qurilma — chiqarilmagan va tokeni hali amal qiladigan (sinceMs dan keyin kirgan). Mini App / sayt bu yerga yozilmaydi.
export function createAppDeviceQueries(db, now) {
  // version — ilovaning versionCode'i (X-App-Version): boshqaruv markazidagi «Ilova» bo'limida kim qaysi versiyada
  if (!db.prepare("PRAGMA table_info(app_devices)").all().some((c) => c.name === "version")) db.exec("ALTER TABLE app_devices ADD COLUMN version INTEGER");
  const q = {
    insert: db.prepare("INSERT OR IGNORE INTO app_devices (id, chat_id, token_hash, name, created_at, seen_at, version) VALUES (?, ?, ?, ?, ?, ?, ?)"),
    byToken: db.prepare("SELECT * FROM app_devices WHERE token_hash = ?"),
    active: db.prepare(
      "SELECT * FROM app_devices WHERE chat_id = ? AND revoked_at IS NULL AND created_at >= ? ORDER BY seen_at DESC, created_at DESC",
    ),
    touch: db.prepare("UPDATE app_devices SET seen_at = ?, version = COALESCE(?, version) WHERE id = ?"),
    revoke: db.prepare("UPDATE app_devices SET revoked_at = ? WHERE chat_id = ? AND id = ? AND revoked_at IS NULL"),
    revokeAll: db.prepare("UPDATE app_devices SET revoked_at = ? WHERE chat_id = ? AND revoked_at IS NULL"),
    clean: db.prepare("DELETE FROM app_devices WHERE created_at < ?"),
    one: db.prepare("SELECT * FROM app_devices WHERE chat_id = ? AND id = ?"),
  };
  const row = (r) =>
    r && { id: r.id, chatId: r.chat_id, name: r.name, createdAt: r.created_at, seenAt: r.seen_at, revokedAt: r.revoked_at ?? null, version: r.version ?? null };
  const ONLINE_MS = 5 * 60_000; // ilova har so'rovda emas, 5 daqiqada bir «ko'rindi» deb yoziladi (public.js)
  return {
    // Hodisalar (user_events: app_login / app_logout) — boshqaruv markazi «Ilova» jurnali uchun. by — kim chiqardi:
    // user (o'zi), replaced (boshqa qurilmadan kirganda), admin (boshqaruv markazidan)
    addAppDevice({ id, chatId, tokenHash, name = null, version = null }) {
      q.clean.run(now() - 90 * 24 * 60 * 60 * 1000);
      const added = q.insert.run(id, chatId, tokenHash, name, now(), now(), version).changes > 0;
      if (added) this.logEvent?.(chatId, "app_login", { device: name, version });
      return row(q.byToken.get(tokenHash));
    },
    appDeviceByToken: (tokenHash) => row(q.byToken.get(tokenHash)) ?? null,
    activeAppDevices: (chatId, sinceMs) => q.active.all(chatId, sinceMs).map(row),
    touchAppDevice: (id, version = null) => q.touch.run(now(), version, id),
    revokeAppDevice(chatId, id, { by = "user" } = {}) {
      const device = q.one.get(chatId, id);
      const ok = q.revoke.run(now(), chatId, id).changes > 0;
      if (ok) this.logEvent?.(chatId, "app_logout", { device: device?.name ?? null, by });
      return ok;
    },
    revokeAppDevicesOf(chatId, { by = "user" } = {}) {
      const count = q.revokeAll.run(now(), chatId).changes;
      if (count) this.logEvent?.(chatId, "app_logout", { devices: count, by });
      return count;
    },

    // --- Boshqaruv markazi → «📱 Ilova» (2026-12-05, Azimjon: «ilovalar uchun alohida boshqaruv bo'limi … holatlarini yozib
    // borsin, boshqarsin») ---
    // Ilovani ishlatgan har bir foydalanuvchi: qurilmalari (faol / chiqarilgan, versiyasi, oxirgi ko'ringani), ilova pauzasi,
    // bildirishnoma tokenlari. sinceMs — token amal qilish muddati (undan eski kirish — o'lik)
    appUsers({ sinceMs = now() - 30 * 24 * 60 * 60 * 1000 } = {}) {
      const devices = new Map();
      for (const r of db.prepare("SELECT * FROM app_devices ORDER BY seen_at DESC").all()) {
        const d = row(r);
        (devices.get(d.chatId) ?? devices.set(d.chatId, []).get(d.chatId)).push({ ...d, active: d.revokedAt == null && d.createdAt >= sinceMs, online: d.revokedAt == null && now() - d.seenAt <= ONLINE_MS });
      }
      const push = new Map(db.prepare("SELECT chat_id, COUNT(*) AS n FROM push_tokens GROUP BY chat_id").all().map((r) => [r.chat_id, r.n]));
      const ids = [...new Set([...devices.keys(), ...push.keys()])];
      const out = [];
      for (const chatId of ids) {
        const user = this.getDriver?.(chatId);
        if (!user) continue;
        const list = devices.get(chatId) ?? [];
        const active = list.filter((d) => d.active);
        out.push({
          chatId,
          name: user.name ?? null,
          username: user.username ?? null,
          plan: user.plan ?? "free",
          deleted: user.deletedAt != null,
          appActive: user.appActive !== false,
          hasFilter: Boolean(user.role === "haydovchi" ? user.profile : user.profiles?.haydovchi),
          pushTokens: push.get(chatId) ?? 0,
          devices: list,
          activeDevices: active.length,
          online: active.some((d) => d.online),
          seenAt: list.reduce((max, d) => Math.max(max, d.seenAt), 0) || null,
          version: active.reduce((max, d) => Math.max(max, d.version ?? 0), 0) || null,
        });
      }
      return out.sort((a, b) => Number(b.online) - Number(a.online) || (b.seenAt ?? 0) - (a.seenAt ?? 0));
    },
    // Ilova hodisalari jurnali: kirdi / chiqdi / pauza / davom / bildirishnoma — eng yangisi birinchi
    appEvents({ limit = 100 } = {}) {
      return db
        .prepare(
          `SELECT e.id, e.chat_id, e.type, e.detail, e.at, d.name, d.username FROM user_events e LEFT JOIN drivers d ON d.chat_id = e.chat_id
            WHERE substr(e.type, 1, 4) = 'app_' ORDER BY e.id DESC LIMIT ?`,
        )
        .all(limit)
        .map((r) => {
          let detail = null;
          try {
            detail = r.detail ? JSON.parse(r.detail) : null;
          } catch {
            detail = null;
          }
          return { id: r.id, chatId: r.chat_id, type: r.type, detail, at: r.at, name: r.name ?? null, username: r.username ?? null };
        });
    },
  };
}

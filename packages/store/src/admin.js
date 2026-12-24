import { foldText } from "@yuk/shared";
import { AUTO_PRO_SQL } from "./tgAccounts.js";
import { planView } from "./plans.js";
// Boshqaruv markazi (apps/api) uchun so'rovlar: yuklar ro'yxati va filtrlar, navbat, haydovchilar, manbalar, ko'rsatkichlar.
// Bot va collector bularni ishlatmaydi — ular index.js dagi asosiy funksiyalar bilan ishlaydi.

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const parse = (text) => (text == null ? null : JSON.parse(text));

// Toshkent kunining boshi (UTC+5, yozgi vaqt yo'q): «bugun olgan yuklari» shu paytdan sanaladi
export const tashkentDayStart = (time) => Math.floor((time + 5 * HOUR) / DAY) * DAY - 5 * HOUR;
const clampLimit = (limit, max = 200) => Math.min(Math.max(Number(limit) || 50, 1), max);
const clampOffset = (offset) => Math.max(Number(offset) || 0, 0);

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)];
}

function postRow(row) {
  return {
    id: row.id,
    source: row.source,
    messageId: row.message_id,
    link: row.link,
    text: row.text,
    postedAt: row.posted_at,
    status: row.status,
    error: row.error,
    createdAt: row.created_at,
    doneAt: row.done_at ?? null,
    parsedBy: row.parsed_by ?? null, // rules — AI'siz qoidaviy parser tushundi, ai — AI, shipper — yuk beruvchining o'zi
    via: row.via ?? null, // yuk beruvchida: bot (oddiy xabar) | web (forma)
    fromShipper: row.shipper != null, // «📦 Yuk berish» — guruhdan emas, yuk egasining o'zi yubordi
    media: row.media ?? null, // voice | round — matn ovozli xabar / dumaloq videodan o'girilgan
  };
}

// SQL shartlari va qiymatlari: [["json_extract(...) = ?", value], ...] → { where, params }.
// Qiymati bo'sh shart tashlanadi; shartdagi har bir "?" uchun o'sha qiymat qo'yiladi.
function buildWhere(conditions) {
  const used = conditions.filter(([, value]) => value !== undefined && value !== null && value !== "");
  return {
    where: used.length ? `WHERE ${used.map(([sql]) => sql).join(" AND ")}` : "",
    params: used.flatMap(([sql, value]) => new Array(sql.split("?").length - 1).fill(value)),
  };
}

// Rol bo'yicha foydalanuvchilar soni. total — shu bo'lim ro'yxatidagi hamma (admin format.js driverShown: chiqqan / hisobini
// o'chirgan odam oxirgi roli bo'yicha); active — faol. Yuk beruvchiga filtr formasi (profile) SHART EMAS: 2026-12-24 gacha
// profile talab qilingani uchun yuk beruvchilar 0 ko'rinardi
export const USER_COUNTS_SQL = `
  SELECT COALESCE(role, CASE WHEN deleted_at IS NOT NULL THEN COALESCE(json_extract(deleted_snapshot, '$.role'), json_extract(deleted_snapshot, '$.signedOutRole'))
                             WHEN signed_out_at IS NOT NULL THEN signed_out_role
                             WHEN profile IS NOT NULL THEN 'haydovchi' END) AS role,
         COUNT(*) AS total,
         SUM(active = 1 AND deleted_at IS NULL AND (profile IS NOT NULL OR role = 'yuk_beruvchi')) AS active
    FROM drivers GROUP BY 1`;

export function createAdminQueries(db, now) {
  const metricsCache = new Map(); // hours → { at, value } (metrics maxAgeMs)
  // Sekin o'zgaradigan og'ir sanoqlar (2026-12-14, boshqaruv markazini tezlashtirish): 9,8 mln takror e'lonni sanash 0,5 s,
  // 24 soatlik ovozli e'lonlar 0,3 s — bular har daqiqada emas, ttlMs da bir marta sanaladi. ttlMs = 0 — kesh yo'q (testlar)
  const slowCache = new Map();
  const slow = (key, ttlMs, fn) => {
    if (!(ttlMs > 0)) return fn();
    const hit = slowCache.get(key);
    if (hit && now() - hit.at < ttlMs) return hit.value;
    const value = fn();
    slowCache.set(key, { at: now(), value });
    return value;
  };
  // Fonda yangilash faqat hisob shundan yangi bo'lsa: panel soatlab ochilmagan bo'lsa, eski raqam ko'rsatilmaydi — kutiladi
  const STALE_OK_MS = 10 * 60_000;
  let metricsRefreshing = false;
  let sourceStatsRefreshing = false;
  const queries = {
    // --- Yuklar ---
    // filters: from, to (viloyat kodi), truckClass, bodyType, q (matn), hours (oxirgi N soat)
    // → { total, items: [{ id, load, post, createdAt, sentTo, channelMessageId }] } — eng yangisi birinchi
    // kind: "yuk" (standart) yoki "mashina" (bo'sh mashina e'lonlari)
    listLoads({ from, to, truckClass, bodyType, q, hours, limit, offset, kind = "yuk" } = {}) {
      const { where, params } = buildWhere([
        ["l.kind = ?", kind],
        ["json_extract(l.data, '$.fromRegion') = ?", from],
        ["json_extract(l.data, '$.toRegion') = ?", to],
        ["json_extract(l.data, '$.truckClass') = ?", truckClass],
        ["json_extract(l.data, '$.bodyType') = ?", bodyType],
        // Kirill/lotin farqisiz (store fold, @yuk/shared foldText): «тошкент» = «Тошкент» = «toshkent»
        // l.data — AI yozgan lotin joy nomlari (LIKE lotinda katta-kichik harfni farqlamaydi), p.text_fold — e'lon matni
        ["(l.data LIKE ? OR p.text_fold LIKE ?)", q ? `%${foldText(q)}%` : null],
        ["l.created_at > ?", hours ? now() - Number(hours) * HOUR : null],
      ]);
      const values = params;
      const from_ = "FROM loads l JOIN posts p ON p.id = l.post_id";
      // Sanoq: posts jadvali faqat matn qidiruvida kerak — usiz 150 ming yukni sanash 0,28 s emas, 0,04 s (2026-12-14)
      const total = db.prepare(`SELECT COUNT(*) AS n ${q ? from_ : "FROM loads l"} ${where}`).get(...values).n;
      const rows = db
        .prepare(
          `SELECT l.id, l.data, l.created_at, l.sent_to, l.channel_message_id, p.source, p.link, p.posted_at
           ${from_} ${where} ORDER BY l.id DESC LIMIT ? OFFSET ?`,
        )
        .all(...values, clampLimit(limit), clampOffset(offset));
      return {
        total,
        items: rows.map((row) => ({
          id: row.id,
          load: parse(row.data),
          post: { source: row.source, link: row.link, postedAt: row.posted_at },
          createdAt: row.created_at,
          sentTo: row.sent_to,
          channelMessageId: row.channel_message_id,
        })),
      };
    },

    // --- E'lonlar navbati ---
    // status: new | done | duplicate | failed (bo'sh — hammasi); q — matn ichida qidirish (kirill/lotin farqisiz).
    // Qidiruvda «Hammasi» takrorlarsiz: ular asl e'lonning aynan nusxasi (asli baribir topiladi), bazaning 86 %i —
    // takrorlar bilan 1,2 mln qator 3 s edi va API'ni band qilardi (2026-11-16). «Takror» bo'limida qidirilsa — oxirgi 24 soat.
    // Matn — posts.text_fold (kirill → lotin, kichik harf; @yuk/shared foldText)
    listPosts({ status, q, limit, offset } = {}) {
      const { where, params } = buildWhere([
        ["status = ?", status],
        ["status IN ('new', 'done', 'failed', 'skipped')", q && !status ? true : null],
        ["created_at > ?", q && status === "duplicate" ? now() - 24 * HOUR : null],
        ["text_fold LIKE ?", q ? `%${foldText(q)}%` : null],
      ]);
      const total = db.prepare(`SELECT COUNT(*) AS n FROM posts ${where}`).get(...params).n;
      const rows = db.prepare(`SELECT * FROM posts ${where} ORDER BY id DESC LIMIT ? OFFSET ?`).all(...params, clampLimit(limit), clampOffset(offset));
      return { total, items: rows.map(postRow) };
    },

    // «Barcha xatolarni o'chirish» (2026-11-18, Azimjon: «vaqti o'tgan xatolarga qayta ishlov kerak emas»).
    // Avval «Qayta navbatga» bor edi — olib tashlandi: soatlab oldingi e'lon haydovchiga endi kerak emas.
    // Xato bilan tugagan e'lonlar bazadan o'chiriladi. Istisno — haydovchiga allaqachon ketganlari:
    //   • tezkor rejimda asl matn bilan yuborilgan (post_deliveries) — «📞 Telefon qilish» tugmasi raqamni
    //     aynan shu e'lon matnidan oladi, o'chirsak haydovchidagi tugma ishlamay qoladi;
    //   • yuk yozilgani bor (loads.post_id — FOREIGN KEY, o'chirib bo'lmaydi).
    // Ular «o'tkazib yuborildi» bo'lib ro'yxatdan chiqadi, xato matni izoh sifatida qoladi.
    // → { deleted, hidden } — nechtasi o'chdi, nechtasi faqat yashirildi
    clearFailed() {
      db.exec("BEGIN");
      try {
        const hidden = db
          .prepare(
            `UPDATE posts SET status = 'skipped', error = 'Xato (tozalangan): ' || COALESCE(error, '—')
             WHERE status = 'failed' AND (id IN (SELECT post_id FROM post_deliveries) OR id IN (SELECT post_id FROM loads))`,
          )
          .run().changes;
        const deleted = db.prepare("DELETE FROM posts WHERE status = 'failed'").run().changes;
        db.exec("COMMIT");
        return { deleted: Number(deleted), hidden: Number(hidden) };
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },

    // --- Haydovchilar ---
    // Har foydalanuvchiga: oxirgi faollik (seenAt/seenVia) va olgan yuklari (deliveries: bugun — Toshkent vaqti bilan)
    // maxAgeMs — post_deliveries bo'yicha jami sanoq (570 ming qator, ~0,2 s) shuncha vaqt qayta ishlatiladi (boshqaruv
    // markazi ro'yxati har o'zgarishda qayta so'raydi); qolgan hamma narsa har safar yangi
    listDrivers({ maxAgeMs = 0 } = {}) {
      const time = now();
      // Blok ro'yxati (bans): id, username yoki raqamdan biri mos kelsa — bloklangan. by — qaysi biri bo'yicha
      const bans = new Map(db.prepare("SELECT kind, value, chat_id, reason, created_at FROM bans").all().map((b) => [`${b.kind}:${b.value}`, b]));
      const banned = (row) => {
        const keys = [`id:${row.chat_id}`, row.username ? `username:${row.username.toLowerCase()}` : null, row.phone ? `phone:${row.phone}` : null];
        const hit = keys.filter(Boolean).map((k) => bans.get(k)).find(Boolean);
        return hit ? { by: hit.kind, value: hit.value, at: hit.created_at, chatId: hit.chat_id, reason: hit.reason ?? null } : null;
      };
      const sent = new Map(
        db
          .prepare(
            `SELECT chat_id, SUM(ok) AS total, SUM(ok = 1 AND sent_at >= ?) AS today, MAX(CASE WHEN ok = 1 THEN sent_at END) AS last_at,
                    SUM(ok = 0) AS failed, MAX(CASE WHEN ok = 0 THEN id END) AS failed_id,
                    SUM(called_at IS NOT NULL) AS called
             FROM deliveries GROUP BY chat_id`,
          )
          .all(tashkentDayStart(time))
          .map((r) => [r.chat_id, r]),
      );
      // Oxirgi yuborilgan yuk (yo'nalishi ko'rinsin) va oxirgi xato matni
      const lastLoad = db.prepare(
        "SELECT l.data FROM deliveries d JOIN loads l ON l.id = d.load_id WHERE d.chat_id = ? AND d.ok = 1 ORDER BY d.sent_at DESC, d.id DESC LIMIT 1",
      );
      const failure = db.prepare("SELECT error, sent_at FROM deliveries WHERE id = ?");
      const deliveries = (chatId) => {
        const r = sent.get(chatId);
        if (!r) return { today: 0, total: 0, lastAt: null, lastLoad: null, failed: 0, lastError: null, lastErrorAt: null, called: 0 };
        const fail = r.failed_id ? failure.get(r.failed_id) : null;
        return {
          today: r.today ?? 0,
          total: r.total ?? 0,
          lastAt: r.last_at ?? null,
          lastLoad: r.last_at ? parse(lastLoad.get(chatId)?.data) : null,
          failed: r.failed ?? 0,
          lastError: fail?.error ?? null,
          lastErrorAt: fail?.sent_at ?? null,
          // Nechta yukda «📞 Telefon qilish» ni bosgan (2026-11-09 dan)
          called: r.called ?? 0,
        };
      };
      // Tezkor rejimda asl matn bilan yuborilgan e'lonlar (post_deliveries, 2026-11-14)
      const rawSent = slow(`rawSent:${tashkentDayStart(time)}`, maxAgeMs, () => new Map(
        db
          .prepare(
            `SELECT chat_id, SUM(ok) AS total, SUM(ok = 1 AND sent_at >= ?) AS today, MAX(CASE WHEN ok = 1 THEN sent_at END) AS last_at,
                    SUM(called_at IS NOT NULL) AS called
             FROM post_deliveries GROUP BY chat_id`,
          )
          .all(tashkentDayStart(time))
          .map((r) => [r.chat_id, { today: r.today ?? 0, total: r.total ?? 0, lastAt: r.last_at ?? null, called: r.called ?? 0 }]),
      ));
      const noRaw = { today: 0, total: 0, lastAt: null, called: 0 };
      return db
        .prepare(`SELECT *, ${AUTO_PRO_SQL} AS auto_pro FROM drivers ORDER BY updated_at DESC`)
        .all()
        .map((row) => ({
          chatId: row.chat_id,
          name: row.name,
          username: row.username,
          role: row.role ?? (row.profile != null ? "haydovchi" : null),
          profile: parse(row.profile),
          registering: row.profile == null && row.draft != null,
          active: row.active === 1,
          ...planView(row, now()),
          autoPro: row.auto_pro === 1,
          isAdmin: row.is_admin === 1,
          // O'z raqami (ixtiyoriy). Faqat boshqaruv markazida (localhost) ko'rsatiladi, Mini App'dagi admin ro'yxatida — yo'q
          phone: row.phone ?? null,
          phoneAt: row.phone_at ?? null,
          // Hisobdan chiqqan (web «🚪 Chiqish», store.signOut): rol va profil ustunlari bo'sh, lekin ma'lumot o'chmagan —
          // oxirgi rol va o'sha rolning sozlamalari ko'rsatiladi
          signedOutAt: row.signed_out_at ?? null,
          signedOutRole: row.signed_out_role ?? null,
          savedProfile: row.signed_out_role ? ((parse(row.profiles) ?? {})[row.signed_out_role] ?? null) : null,
          seenAt: row.seen_at ?? null,
          seenVia: row.seen_via ?? null,
          deliveries: deliveries(row.chat_id),
          rawDeliveries: rawSent.get(row.chat_id) ?? noRaw,
          // Hisobini o'chirgan (store.deleteDriver): o'sha paytdagi rol, sozlamalar, raqam — deletedSnapshot da.
          // deletedCount — necha marta o'chirgan (qaytgan bo'lsa ham qoladi), returnedAt — oxirgi qaytgani
          deletedAt: row.deleted_at ?? null,
          deletedVia: row.deleted_via ?? null,
          deletedCount: row.deleted_count ?? 0,
          deletedSnapshot: parse(row.deleted_snapshot),
          returnedAt: row.returned_at ?? null,
          // Pauza: kim (user | idle | blocked | admin) va qachon; «24 soat kirmadingiz» ogohlantirishi
          pausedAt: row.paused_at ?? null,
          pausedBy: row.paused_by ?? null,
          idleWarnedAt: row.idle_warned_at ?? null,
          // Kanal va guruhga a'zolik (bot tekshiradi): true | false | null — hali tekshirilmagan
          subOk: row.sub_ok == null ? null : row.sub_ok === 1,
          subMissing: parse(row.sub_missing) ?? [],
          subCheckedAt: row.sub_checked_at ?? null,
          // Boshqaruv markazidan bloklangan: { by: id | username | phone, value, at, chatId } yoki null
          banned: banned(row),
          // Botdagi savol-javobda qaysi qadamda turibdi (ro'yxatdan o'tishni tugatmagan bo'lsa)
          draftStep: parse(row.draft)?.step ?? null,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        }));
    },

    // «Batafsil» (boshqaruv markazi akkordeoni): ikkala rolning saqlangan sozlamalari, tarix va oxirgi yuborilganlar
    driverDetails(chatId, { events = 100, sent = 30 } = {}) {
      const row = db.prepare("SELECT profiles, draft, phone_asked_at FROM drivers WHERE chat_id = ?").get(chatId);
      if (!row) return null;
      return {
        profiles: parse(row.profiles) ?? {},
        draft: parse(row.draft),
        phoneAskedAt: row.phone_asked_at ?? null,
        events: db
          .prepare("SELECT type, detail, at FROM user_events WHERE chat_id = ? ORDER BY id DESC LIMIT ?")
          .all(chatId, events)
          .map((r) => ({ type: r.type, detail: parse(r.detail), at: r.at })),
        deliveries: db
          .prepare(
            `SELECT d.ok, d.error, d.sent_at, d.called_at, l.data, l.kind, p.link FROM deliveries d
             LEFT JOIN loads l ON l.id = d.load_id LEFT JOIN posts p ON p.id = l.post_id
             WHERE d.chat_id = ? ORDER BY d.id DESC LIMIT ?`,
          )
          .all(chatId, sent)
          .map((r) => ({
            ok: r.ok === 1,
            error: r.error,
            at: r.sent_at,
            calledAt: r.called_at ?? null, // «📞 Telefon qilish» ni bosgan vaqt
            load: parse(r.data),
            kind: r.kind ?? "yuk",
            link: r.link ?? null,
          })),
        // Tezkor rejimda asl matn bilan ketgan oxirgi e'lonlar (matnning boshi — qaysi e'lon ekani ko'rinsin)
        rawDeliveries: db
          .prepare(
            `SELECT d.ok, d.error, d.sent_at, d.called_at, p.text, p.link, p.source FROM post_deliveries d
             LEFT JOIN posts p ON p.id = d.post_id WHERE d.chat_id = ? ORDER BY d.id DESC LIMIT ?`,
          )
          .all(chatId, sent)
          .map((r) => ({
            ok: r.ok === 1,
            error: r.error,
            at: r.sent_at,
            calledAt: r.called_at ?? null,
            text: r.text == null ? null : r.text.slice(0, 160),
            link: r.link ?? null,
            source: r.source ?? null,
          })),
      };
    },

    // Jonli yangilanish (apps/api live.js har soniyada so'raydi): har bo'lim uchun qisqa «belgi» — o'zgarsa, ochiq sahifa
    // qayta so'raydi. Bot va collector boshqa jarayon, shuning uchun o'zgarishni bazadan sezamiz. So'rovlar arzon:
    // MAX(id) — darhol, qolganlari indeks yoki kichik jadval
    changeMarks() {
      const one = (sql) => Object.values(db.prepare(sql).get()).join("|");
      const deliveries = `${one("SELECT MAX(id) FROM deliveries")}|${one("SELECT MAX(id) FROM post_deliveries")}`;
      return {
        drivers: `${one("SELECT COUNT(*), MAX(updated_at), MAX(seen_at), SUM(active), SUM(is_admin), SUM(sub_ok), COUNT(sub_ok) FROM drivers")}|${one("SELECT COUNT(*), MAX(created_at) FROM bans")}|${deliveries}|${one("SELECT MAX(id) FROM user_events")}|${one("SELECT COUNT(*), MAX(decided_at), SUM(status = 'held'), SUM(status = 'asked'), SUM(status = 'confirmed') FROM payments")}`,
        // Ikki alohida so'rov: bitta so'rovda ikki MAX bo'lsa SQLite indeksdan foydalanmay butun jadvalni o'qiydi
        // (9 mln qatorda 0,5 s — har soniyada; 2026-12-09 da API shu tufayli band bo'lib, sayt sekinlashgan)
        posts: `${one("SELECT MAX(id) FROM posts")}|${one("SELECT MAX(done_at) FROM posts")}`,
        loads: `${one("SELECT MAX(id) FROM loads")}|${deliveries}`,
        promos: this.promoMark?.() ?? "",
        ai: `${one("SELECT COUNT(*), MAX(updated_at) FROM ai_slots")}|${one("SELECT COUNT(*), MAX(id), SUM(enabled) FROM ai_keys")}`,
        sources: `${one(
          "SELECT COUNT(*), SUM(enabled), SUM(joined), SUM(poll_ms), SUM(watch = 'tops'), SUM(join_state IS NOT NULL), MAX(join_at), MAX(check_at), COUNT(check_state), COUNT(account) FROM sources",
        )}|${one("SELECT COUNT(*), MAX(updated_at) FROM tg_accounts")}|${one("SELECT COUNT(*), MAX(at) FROM dialog_scans")}`,
      };
    },

    // --- Manbalar (collector kuzatadigan guruhlar) ---
    listSources() {
      return db
        .prepare("SELECT * FROM sources ORDER BY created_at, name")
        .all()
        .map((row) => ({
          name: row.name,
          enabled: row.enabled === 1,
          note: row.note,
          createdAt: row.created_at,
          // collector akkaunti a'zomi: true — jonli, false — so'rab turiladi, null — collector hali tekshirmagan
          joined: row.joined == null ? null : row.joined === 1,
          checkedAt: row.checked_at,
          // collector navbati: necha ms da bir so'raladi va qanday kuzatiladi ("tops" | "poll"); null — hali yozilmagan
          pollMs: row.poll_ms ?? null,
          watch: row.watch ?? null,
          // a'zo bo'lish navbati: wanted | joined | requested | error | null
          joinState: row.join_state ?? null,
          joinError: row.join_error ?? null,
          joinAt: row.join_at ?? null,
          // Foydalanuvchi qo'shgan bo'lsa (userSources.js): kim, guruh nomi, tekshiruv holati. Admin qo'shganda — null
          addedBy: row.added_by ?? null,
          title: row.title ?? null,
          members: row.members ?? null,
          chatType: row.chat_type ?? null,
          checkState: row.check_state ?? null,
          checkAt: row.check_at ?? null,
          checkUntil: row.check_until ?? null,
          checkNote: row.check_note ?? null,
          checkStats: parse(row.check_stats),
          // Qaysi Telegram akkaunti o'qiydi (tgAccounts.js): null — asosiy; nom — yopiq guruhga a'zo qo'shimcha akkaunt
          account: row.account ?? null,
          // Ovozli xabar / dumaloq video matnga o'giriladimi: yopiq guruh — doim; ochiq — faqat admin yoqqan bo'lsa (sources.voice)
          voice: !String(row.name).startsWith("@") || row.voice === 1,
        }));
    },

    // «A'zo bo'lish» tugmasi: navbatga qo'yadi (collector sekin, bittadan qo'shiladi).
    // → "wanted" | "joined" (akkaunt allaqachon a'zo) | "requested" (so'rov allaqachon yuborilgan) | null (bunday manba yo'q)
    // "account" — bu guruhni qo'shimcha akkaunt o'qiydi (yopiq guruh: unga odam qo'shadi, asosiy akkaunt a'zo bo'lmaydi)
    requestJoin(name) {
      const row = db.prepare("SELECT joined, join_state, account FROM sources WHERE name = ?").get(name);
      if (!row) return null;
      if (row.account) return "account";
      if (row.joined === 1) return "joined";
      if (row.join_state === "requested" || row.join_state === "wanted") return row.join_state;
      db.prepare("UPDATE sources SET join_state = 'wanted', join_error = NULL WHERE name = ?").run(name);
      return "wanted";
    },

    // Navbatdan olib tashlash (faqat hali urinilmagan bo'lsa) → true / false
    cancelJoin(name) {
      return db.prepare("UPDATE sources SET join_state = NULL WHERE name = ? AND join_state = 'wanted'").run(name).changes > 0;
    },

    // Collector yozadi: natija va vaqti
    setJoinState(name, state, { error = null } = {}) {
      return db.prepare("UPDATE sources SET join_state = ?, join_error = ?, join_at = ? WHERE name = ?").run(state, error, now(), name).changes > 0;
    },

    // Oxirgi sinceMs dan beri nechta guruhga qo'shildi / so'rov yubordi (kunlik limit uchun; collector qayta yoqilsa ham saqlanadi)
    joinsSince(since) {
      return db.prepare("SELECT COUNT(*) AS n FROM sources WHERE join_at > ? AND join_state IN ('joined', 'requested')").get(since).n;
    },

    // Collector har 10 daqiqada yozadi. Ro'yxatda yo'q nom (terminaldan berilgan guruh) — e'tiborsiz
    setSourceMembership(name, joined) {
      return db.prepare("UPDATE sources SET joined = ?, checked_at = ? WHERE name = ?").run(joined ? 1 : 0, now(), name).changes > 0;
    },

    // Collector navbati o'zgarganda yozadi (boshqaruv markazidagi «har 25 s» belgisi uchun)
    setSourceSchedule(name, { pollMs, watch }) {
      return db.prepare("UPDATE sources SET poll_ms = ?, watch = ? WHERE name = ?").run(pollMs ?? null, watch ?? null, name).changes > 0;
    },

    // Har bir guruh qanchalik faol: oxirgi recentMs va dayMs ichida guruhda yozilgan e'lonlar soni (takrorlar ham —
    // ularni ham o'qish kerak). Collector shundan so'rash oralig'ini hisoblaydi. → { "@guruh": { recent, day } }
    // posted_at bo'yicha: collector o'chiq turgan payt yozilib, keyin olingan e'lonlar ham o'z vaqtiga tushadi
    sourceActivity({ recentMs = 3 * HOUR, dayMs = 24 * HOUR } = {}) {
      const time = now();
      const rows = db
        .prepare(
          `SELECT source, SUM(posted_at > ?) AS recent, COUNT(*) AS day
           FROM posts WHERE created_at > ? AND posted_at > ? GROUP BY source`,
        )
        .all(time - recentMs, time - dayMs - HOUR, time - dayMs);
      return Object.fromEntries(rows.map((r) => [r.source, { recent: r.recent ?? 0, day: r.day }]));
    },

    // → true (qo'shildi) yoki false (allaqachon bor).
    // account — yopiq guruhni o'qiydigan qo'shimcha akkaunt (null — asosiy); title/chatType/members — collector yozgan
    // guruhlar ro'yxatidan (yopiq guruhning manzili yo'q, boshqaruv markazida nomi ko'rinsin)
    addSource(name, { note = null, enabled = true, account = null, title = null, chatType = null, members = null } = {}) {
      const result = db
        .prepare("INSERT OR IGNORE INTO sources (name, enabled, note, created_at, account, title, chat_type, members) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
        .run(name, enabled ? 1 : 0, note, now(), account, title, chatType, members);
      return result.changes > 0;
    },

    setSourceEnabled(name, enabled) {
      return db.prepare("UPDATE sources SET enabled = ? WHERE name = ?").run(enabled ? 1 : 0, name).changes > 0;
    },

    // Ochiq guruhning ovozli xabarlarini tekshirish (yopiq guruhga ma'nosiz — ular doim tekshiriladi)
    setSourceVoice(name, on) {
      return db.prepare("UPDATE sources SET voice = ? WHERE name = ?").run(on ? 1 : 0, name).changes > 0;
    },

    // Collector media.js: ovozli xabari matnga o'giriladigan OCHIQ guruhlar ("@nom", kichik harfda)
    voiceSourceNames() {
      return new Set(db.prepare("SELECT name FROM sources WHERE voice = 1").all().map((r) => String(r.name).toLowerCase()));
    },

    removeSource(name) {
      return db.prepare("DELETE FROM sources WHERE name = ?").run(name).changes > 0;
    },

    // Jadval bo'sh bo'lsa, .env dagi TG_SOURCES ro'yxatini bir marta yozadi
    seedSources(names) {
      const count = db.prepare("SELECT COUNT(*) AS n FROM sources").get().n;
      if (count > 0) return 0;
      let added = 0;
      for (const name of names) if (this.addSource(name)) added++;
      return added;
    },

    // Har bir manba bo'yicha oxirgi N soat: e'lonlar, takrorlar, yuklar, oxirgi e'lon vaqti;
    // live — jonli kelganlari; delaySec — guruhga yozilganidan navbatga tushguncha o'rtacha soniya
    // (10 daqiqadan ko'p kechikkanlari hisobga olinmaydi: ular collector to'xtab turganda yozilgan eski e'lonlar;
    // jonli e'lon kompyuter soati Telegram'dan orqada bo'lsa manfiy chiqadi (09.11: −2 s) — 0 deb olinadi)
    // maxAgeMs — metrics kabi: shuncha yangi hisob bo'lsa, o'shani qaytaradi (posts bo'yicha 24 soat — ~0,4 s)
    // background — metrics dagidek: eskirgan hisob darhol qaytadi, yangisi javobdan keyin hisoblanadi (2026-12-14)
    sourceStats({ hours = 24, maxAgeMs = 0, background = false } = {}) {
      const key = `sources:${hours}`;
      const cached = metricsCache.get(key);
      if (maxAgeMs > 0 && cached && now() - cached.at < maxAgeMs) return cached.value;
      const compute = () => {
        const value = computeSourceStats(hours);
        metricsCache.set(key, { at: now(), value });
        return value;
      };
      if (background && cached && now() - cached.at < STALE_OK_MS) {
        if (!sourceStatsRefreshing) {
          sourceStatsRefreshing = true;
          setTimeout(() => {
            try {
              compute();
            } catch {
              // baza yopilgan — keyingi so'rov qayta urinadi
            } finally {
              sourceStatsRefreshing = false;
            }
          }, 1500).unref?.();
        }
        return cached.value;
      }
      return compute();
    },

    // Tugagan Toshkent kunlarini source_days ga yozadi: oxirgi `days` kundan hali yo'qlari, bir chaqiriqda ko'pi bilan `max` ta
    // (har kun ~1,5 s — server bir marta qisqa qotadi; API har daqiqada bittadan). Nechta kun yozilganini qaytaradi
    fillSourceDays({ days = 7, max = 1 } = {}) {
      const today = tashkentDayStart(now());
      const done = new Set(db.prepare("SELECT day FROM source_days WHERE source = '*' AND day >= ?").all(today - days * DAY).map((r) => r.day));
      let filled = 0;
      for (let i = 1; i <= days && filled < max; i++) {
        const day = today - i * DAY;
        if (done.has(day)) continue;
        writeSourceDay(day);
        filled++;
      }
      return filled;
    },

    // Oxirgi `days` tugagan kun, guruh bo'yicha: { "@a": [{ day, posts, uniq, loads, deliveries } × days] } (eskisidan yangisiga;
    // hisoblanmagan kun — null). ready — nechta kun hisoblangan
    sourceDays({ days = 7 } = {}) {
      const today = tashkentDayStart(now());
      const list = Array.from({ length: days }, (_, i) => today - (days - i) * DAY);
      const rows = db.prepare("SELECT * FROM source_days WHERE day >= ? AND day < ?").all(list[0], today);
      const ready = new Set(rows.filter((r) => r.source === "*").map((r) => r.day));
      const by = new Map();
      for (const r of rows) if (r.source !== "*") by.set(`${r.source}|${r.day}`, r);
      const sources = new Set(rows.filter((r) => r.source !== "*").map((r) => r.source));
      const out = {};
      for (const source of sources) {
        out[source] = list.map((day) => {
          if (!ready.has(day)) return null;
          const r = by.get(`${source}|${day}`);
          return { day, posts: r?.posts ?? 0, uniq: r?.uniq ?? 0, loads: r?.loads ?? 0, deliveries: r?.deliveries ?? 0 };
        });
      }
      return { days: list, ready: list.filter((d) => ready.has(d)).length, sources: out };
    },
  };

  function writeSourceDay(day) {
    const end = day + DAY;
    const out = new Map();
    const row = (source) => out.get(source) ?? out.set(source, { posts: 0, uniq: 0, loads: 0, deliveries: 0 }).get(source);
    for (const r of db
      .prepare("SELECT source, COUNT(*) AS n, SUM(status != 'duplicate') AS u FROM posts INDEXED BY posts_created WHERE created_at >= ? AND created_at < ? GROUP BY source")
      .all(day, end)) Object.assign(row(r.source), { posts: r.n, uniq: r.u ?? 0 });
    for (const r of db
      .prepare("SELECT p.source, COUNT(*) AS n FROM loads l JOIN posts p ON p.id = l.post_id WHERE l.created_at >= ? AND l.created_at < ? AND l.kind = 'yuk' GROUP BY p.source")
      .all(day, end)) row(r.source).loads = r.n;
    for (const r of db
      .prepare("SELECT p.source, COUNT(*) AS n FROM post_deliveries d JOIN posts p ON p.id = d.post_id WHERE d.sent_at >= ? AND d.sent_at < ? AND d.ok = 1 GROUP BY p.source")
      .all(day, end)) row(r.source).deliveries = r.n;
    const total = { posts: 0, uniq: 0, loads: 0, deliveries: 0 };
    for (const v of out.values()) for (const k in total) total[k] += v[k];
    out.set("*", total);
    const put = db.prepare("INSERT OR REPLACE INTO source_days (source, day, posts, uniq, loads, deliveries) VALUES (?, ?, ?, ?, ?, ?)");
    db.exec("BEGIN");
    try {
      for (const [source, v] of out) put.run(source, day, v.posts, v.uniq, v.loads, v.deliveries);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  function computeSourceStats(hours) {
    const since = now() - hours * HOUR;
    const posts = db
      .prepare(
        `SELECT source, COUNT(*) AS posts, SUM(status = 'duplicate') AS duplicates, MAX(posted_at) AS last_post_at,
                SUM(via = 'live') AS live,
                AVG(CASE WHEN created_at - posted_at BETWEEN -60000 AND 600000 THEN MAX(created_at - posted_at, 0) END) AS delay_ms
         FROM posts INDEXED BY posts_created WHERE created_at > ? GROUP BY source`,
      )
      .all(since);
    const loads = db
      .prepare("SELECT p.source, COUNT(*) AS loads FROM loads l JOIN posts p ON p.id = l.post_id WHERE l.created_at > ? AND l.kind = 'yuk' GROUP BY p.source")
      .all(since);
    // Haydovchilarga yuborilgani (post_deliveries, muvaffaqiyatlisi) — yuborilgan vaqti bo'yicha
    const deliveries = db
      .prepare("SELECT p.source, COUNT(*) AS n FROM post_deliveries d JOIN posts p ON p.id = d.post_id WHERE d.sent_at > ? AND d.ok = 1 GROUP BY p.source")
      .all(since);
    const out = {};
    const blank = () => ({ posts: 0, duplicates: 0, loads: 0, deliveries: 0, lastPostAt: null, live: 0, delaySec: null });
    for (const row of posts) {
      out[row.source] = {
        posts: row.posts,
        duplicates: row.duplicates ?? 0,
        loads: 0,
        deliveries: 0,
        lastPostAt: row.last_post_at,
        live: row.live ?? 0,
        delaySec: row.delay_ms == null ? null : Math.round(row.delay_ms / 1000),
      };
    }
    for (const row of loads) (out[row.source] ??= blank()).loads = row.loads;
    for (const row of deliveries) (out[row.source] ??= blank()).deliveries = row.n;
    return out;
  }

  const cachedQueries = {
    // --- Ko'rsatkichlar (bosh sahifa) ---
    // maxAgeMs — shuncha yangi hisob bo'lsa, o'shani qaytaradi (2026-11-16: posts million qator, bitta hisob ~0,5–1,5 s;
    // boshqaruv markazi ochiq turganda har o'zgarishda so'ralib, API jarayoni qotib qoldi — yuk.gtpro.uz javob bermadi)
    // background — eskirgan bo'lsa ham bor hisobni DARHOL qaytaradi, yangisini esa javobdan keyin (1,5 s o'tib) hisoblaydi:
    // sahifa hech qachon hisobni kutmaydi va shu sahifaning boshqa so'rovlari uning ortida navbatda turmaydi (2026-12-14)
    metrics({ hours = 24, maxAgeMs = 0, background = false } = {}) {
      const cached = metricsCache.get(hours);
      if (maxAgeMs > 0 && cached && now() - cached.at < maxAgeMs) return cached.value;
      const compute = () => {
        const value = computeMetrics(hours, maxAgeMs > 0);
        metricsCache.set(hours, { at: now(), value });
        return value;
      };
      if (background && cached && now() - cached.at < STALE_OK_MS) {
        if (!metricsRefreshing) {
          metricsRefreshing = true;
          setTimeout(() => {
            try {
              compute();
            } catch {
              // baza yopilgan (server to'xtayapti) — keyingi so'rov qayta urinadi
            } finally {
              metricsRefreshing = false;
            }
          }, 1500).unref?.();
        }
        return cached.value;
      }
      return compute();
    },
  };

  // lazy — chaqiruvchi eskiroq hisobga rozi (maxAgeMs > 0): sekin o'zgaradigan og'ir sanoqlar kamroq yangilanadi
  function computeMetrics(hours, lazy = false) {
    const time = now();
    const since = time - hours * HOUR;
    const count = (sql, ...params) => db.prepare(sql).get(...params).n;
    // Holatlar: har biri indeks bo'yicha alohida sanaladi (GROUP BY 11 mln qatorni o'qirdi — 0,7 s). Takrorlar (bazaning
    // 89 %i, faqat ma'lumot uchun) — 10 daqiqada bir marta
    const statusCount = db.prepare("SELECT COUNT(*) AS n FROM posts WHERE status = ?");
    const statuses = {};
    for (const status of ["new", "done", "failed", "skipped", "duplicate"]) {
      const n = status === "duplicate" ? slow("posts:duplicate", lazy ? 10 * 60_000 : 0, () => statusCount.get(status).n) : statusCount.get(status).n;
      if (n > 0) statuses[status] = n;
    }

    // Kechikish: e'lon guruhda chiqqanidan yuk bazaga yozilib yuborilguncha (oxirgi soat), daqiqa
    const delays = db
      .prepare("SELECT l.created_at - p.posted_at AS ms FROM loads l JOIN posts p ON p.id = l.post_id WHERE l.created_at > ?")
      .all(time - HOUR)
      .map((r) => r.ms);
    const oldestNew = db.prepare("SELECT MIN(posted_at) AS t FROM posts WHERE status = 'new'").get().t;

    // Soatma-soat: kelgan e'lonlar (takrorsiz), tahlil qilingan e'lonlar, yangi yuklar
    const bucket = (rows) => {
      const out = new Array(hours).fill(0);
      for (const { t, n } of rows) {
        const index = hours - 1 - Math.floor((time - t) / HOUR);
        if (index >= 0 && index < hours) out[index] += n;
      }
      return out;
    };
    const group = (sql) => db.prepare(sql).all(since);
    const firstPostId = db.prepare("SELECT MIN(id) AS id FROM posts INDEXED BY posts_created WHERE created_at > ?").get(since).id; // INDEXED BY shart: usiz SQLite butun jadvalni id bo'yicha o'qiydi (30 GB — 35 s, 2026-12-14)
    const hourly = {
      // Takrorsiz e'lonlar: 24 soatda 430 ming qatorning 9 %i — hammasini o'qimasdan, holat indeksi bo'yicha shu oraliqning
      // id laridan olinadi (0,5 s → 0,08 s). firstId — oraliqdagi eng kichik id
      posts: bucket(
        firstPostId == null
          ? []
          : db
              .prepare("SELECT created_at AS t, 1 AS n FROM posts INDEXED BY posts_status WHERE status IN ('new', 'done', 'failed', 'skipped') AND id >= ? AND created_at > ?")
              .all(firstPostId, since),
      ),
      processed: bucket(group("SELECT done_at AS t, 1 AS n FROM posts WHERE done_at > ?")),
      loads: bucket(group("SELECT created_at AS t, 1 AS n FROM loads WHERE created_at > ? AND kind = 'yuk'")),
    };

    // drivers — haydovchilar, shippers — yuk beruvchilar: Foydalanuvchilar sahifasidagi ro'yxat bilan bir xil son
    const users = (role) => db.prepare(USER_COUNTS_SQL).all().find((r) => r.role === role) ?? {};
    const drivers = users("haydovchi");
    const shippers = users("yuk_beruvchi");
    const loadStats = (kind) =>
      db
        .prepare("SELECT COUNT(*) AS total, SUM(sent_to > 0) AS delivered, SUM(sent_to) AS messages FROM loads WHERE created_at > ? AND kind = ?")
        .get(since, kind);
    const loads = loadStats("yuk");
    const trucks = loadStats("mashina");

    // Haydovchilarga asl matn bilan yuborish (2026-11-20: saralash o'chiq, guruh e'lonlari AI'siz — asosiy ko'rsatkich shu).
    // post_deliveries: har (e'lon, haydovchi) — bitta qator; ok=0 — Telegram rad etdi (bloklagan, 429 …)
    const feed = db
      .prepare(
        `SELECT SUM(ok) AS sent, COUNT(DISTINCT CASE WHEN ok = 1 THEN post_id END) AS posts, COUNT(DISTINCT CASE WHEN ok = 1 THEN chat_id END) AS drivers,
                SUM(ok = 0) AS failed, SUM(called_at IS NOT NULL) AS calls
           FROM post_deliveries WHERE sent_at > ?`,
      )
      .get(since);
    // Har e'lon birinchi haydovchiga qachon yetdi — soatma-soat chiziq va tezlik (guruhda chiqqanidan, oxirgi soat)
    const firstSent = db
      .prepare(
        `SELECT MIN(d.sent_at) AS t, MIN(d.sent_at) - p.posted_at AS ms FROM post_deliveries d JOIN posts p ON p.id = d.post_id
          WHERE d.sent_at > ? AND d.ok = 1 GROUP BY d.post_id`,
      )
      .all(since);
    hourly.sent = bucket(firstSent.map((r) => ({ t: r.t, n: 1 })));
    const feedDelays = firstSent.filter((r) => r.t > time - HOUR && r.ms >= 0).map((r) => r.ms);
    // E'lon yoki e'lon emas (oxirgi hours soatda yopilganlar): bot pipeline.js — fast/rules/ai hukmi; postType (boshqa,
    // mashina_bor) error ustunida; «Boshqa yo'nalish» — yuk, faqat chet el yo'nalishi
    const verdict = db
      .prepare(
        `SELECT SUM(status = 'done' AND (error IS NULL OR error LIKE 'Boshqa yo%')) AS loads,
                SUM(status = 'done' AND error IN ('boshqa', 'mashina_bor')) AS chatter,
                SUM(error LIKE 'Aloqasiz%') AS no_contact, SUM(error LIKE 'Eskirgan%') AS stale
           FROM posts WHERE done_at > ?`,
      )
      .get(since);
    // Ovozli / dumaloq video e'lonlar soni — kuniga o'nlab, sanash esa 0,3 s: 5 daqiqada bir marta
    const media = slow(`media:${hours}`, lazy ? 5 * 60_000 : 0, () =>
      Object.fromEntries(
        db.prepare("SELECT media, COUNT(*) AS n FROM posts INDEXED BY posts_created WHERE created_at > ? AND media IS NOT NULL GROUP BY media").all(since).map((r) => [r.media, r.n]),
      ),
    );
    const usersOverview = db
      .prepare(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN NOT (gift_plan = 'max' AND gift_until > ?1) AND NOT (COALESCE(plan, 'free') = 'max' AND (plan_until IS NULL OR plan_until > ?1))
                          AND ((COALESCE(plan, 'free') = 'pro' AND (plan_until IS NULL OR plan_until > ?1)) OR (gift_plan = 'pro' AND gift_until > ?1)) THEN 1 ELSE 0 END) AS pro,
                SUM(CASE WHEN (COALESCE(plan, 'free') = 'max' AND (plan_until IS NULL OR plan_until > ?1)) OR (gift_plan = 'max' AND gift_until > ?1) THEN 1 ELSE 0 END) AS max,
                SUM(CASE WHEN phone IS NOT NULL THEN 1 ELSE 0 END) AS with_phone,
                SUM(CASE WHEN seen_at > ? THEN 1 ELSE 0 END) AS seen_24h,
                SUM(CASE WHEN signed_out_at IS NULL AND paused_at IS NOT NULL THEN 1 ELSE 0 END) AS paused
           FROM drivers WHERE deleted_at IS NULL`,
      )
      .get(time, since);
    const payments = db
      .prepare(
        `SELECT SUM(CASE WHEN status IN ('held', 'asked') THEN 1 ELSE 0 END) AS pending,
                SUM(CASE WHEN status = 'confirmed' AND decided_at > ? THEN 1 ELSE 0 END) AS confirmed_24h,
                COALESCE(SUM(CASE WHEN status = 'confirmed' AND decided_at > ? THEN COALESCE(amount, price, 0) ELSE 0 END), 0) AS revenue_24h
           FROM payments`,
      )
      .get(since, since);
    const deviceCutoff = time - 30 * DAY;
    const appStats = db
      .prepare(
        `SELECT COUNT(DISTINCT CASE WHEN revoked_at IS NULL AND created_at >= ? THEN chat_id END) AS users,
                COUNT(CASE WHEN revoked_at IS NULL AND created_at >= ? THEN 1 END) AS devices,
                COUNT(DISTINCT CASE WHEN revoked_at IS NULL AND created_at >= ? AND seen_at >= ? THEN chat_id END) AS online,
                COUNT(DISTINCT CASE WHEN revoked_at IS NULL AND created_at >= ? AND seen_at >= ? THEN chat_id END) AS today
           FROM app_devices`,
      )
      .get(deviceCutoff, deviceCutoff, deviceCutoff, time - 5 * 60_000, deviceCutoff, since);
    const appPush = count("SELECT COUNT(DISTINCT chat_id) AS n FROM push_tokens");
    const appVersions = Object.fromEntries(
      db
        .prepare("SELECT COALESCE(version, 0) AS version, COUNT(DISTINCT chat_id) AS n FROM app_devices WHERE revoked_at IS NULL AND created_at >= ? GROUP BY version")
        .all(deviceCutoff)
        .map((r) => [r.version, r.n]),
    );
    const chats = db
      .prepare(
        `SELECT COUNT(*) AS messages_24h,
                SUM(CASE WHEN audio IS NOT NULL THEN 1 ELSE 0 END) AS voice_24h,
                COUNT(DISTINCT a_id || ':' || b_id) AS pairs_24h
           FROM direct_messages WHERE created_at > ?`,
      )
      .get(since);
    const chatsUnread = count("SELECT COUNT(*) AS n FROM direct_messages WHERE read_at IS NULL");
    const sourcesSummary = db
      .prepare(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN enabled = 1 THEN 1 ELSE 0 END) AS enabled,
                SUM(CASE WHEN check_state IN ('probe', 'trial', 'review') THEN 1 ELSE 0 END) AS checking,
                SUM(CASE WHEN join_state = 'wanted' THEN 1 ELSE 0 END) AS join_wanted
           FROM sources`,
      )
      .get();
    const tgSummary = db
      .prepare(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN status = 'ok' THEN 1 ELSE 0 END) AS ok,
                SUM(CASE WHEN status IN ('error', 'logged_out') THEN 1 ELSE 0 END) AS broken
           FROM tg_accounts`,
      )
      .get();
    const shareTargets = db
      .prepare("SELECT COUNT(*) AS total, SUM(CASE WHEN enabled = 1 AND can_send = 1 THEN 1 ELSE 0 END) AS ready FROM share_targets")
      .get();
    const shareQueue = db
      .prepare(
        `SELECT SUM(CASE WHEN state = 'queued' THEN 1 ELSE 0 END) AS queued,
                SUM(CASE WHEN state = 'failed' AND created_at > ? THEN 1 ELSE 0 END) AS failed_24h
           FROM share_queue`,
      )
      .get(since);
    const shareSent24h = count("SELECT COUNT(*) AS n FROM share_sends WHERE at > ?", since);

    const proUsers = usersOverview.pro ?? 0;
    const maxUsers = usersOverview.max ?? 0;
    const totalUsers = usersOverview.total ?? 0;

    return {
      now: time,
      hours,
      queue: {
        waiting: statuses.new ?? 0,
        failed: statuses.failed ?? 0,
        oldestWaitingMin: oldestNew ? Math.round((time - oldestNew) / 60000) : null,
      },
      posts: statuses,
      lastHour: {
        // INDEXED BY posts_created: aks holda SQLite posts_status ni tanlab, million qatorli 'duplicate' ro'yxatini
        // aylanardi (2026-11-16: 890 ms, boshqaruv markazi ochiq turganda API qotib qoldi)
        posts: count("SELECT COUNT(*) AS n FROM posts INDEXED BY posts_created WHERE created_at > ? AND status != 'duplicate'", time - HOUR),
        duplicates: count("SELECT COUNT(*) AS n FROM posts INDEXED BY posts_created WHERE created_at > ? AND status = 'duplicate'", time - HOUR),
        processed: count("SELECT COUNT(*) AS n FROM posts WHERE done_at > ?", time - HOUR),
        loads: delays.length,
        medianDelayMin: delays.length ? Math.round((median(delays) / 60000) * 10) / 10 : null,
        // Haydovchiga yetgan e'lonlar va guruhda chiqqanidan birinchi haydovchiga yetguncha (median, soniya)
        feedPosts: feedDelays.length,
        feedDelaySec: feedDelays.length ? Math.round(median(feedDelays) / 1000) : null,
      },
      feed: { sent: feed.sent ?? 0, posts: feed.posts ?? 0, drivers: feed.drivers ?? 0, failed: feed.failed ?? 0, calls: feed.calls ?? 0 },
      verdict: { loads: verdict.loads ?? 0, chatter: verdict.chatter ?? 0, noContact: verdict.no_contact ?? 0, stale: verdict.stale ?? 0 },
      media: { voice: media.voice ?? 0, round: media.round ?? 0 },
      // Kim tushundi (oxirgi hours soatda tugagan e'lonlar): AI'siz qoidaviy parser yoki AI;
      // noContact — telefon ham, lichka ham yo'q, shuning uchun hech kim tahlil qilmay yopilganlar (apps/bot pipeline.js NO_CONTACT)
      parsedBy: {
        rules: count("SELECT COUNT(*) AS n FROM posts WHERE done_at > ? AND parsed_by = 'rules'", since),
        ai: count("SELECT COUNT(*) AS n FROM posts WHERE done_at > ? AND parsed_by = 'ai'", since),
        // AI'siz (2026-11-20): qoidalar to'liq tushunmagan, o'zimizning model (fastLook) hukmi bilan yopilgan
        fast: count("SELECT COUNT(*) AS n FROM posts WHERE done_at > ? AND parsed_by = 'fast'", since),
        noContact: count("SELECT COUNT(*) AS n FROM posts WHERE done_at > ? AND error LIKE 'Aloqasiz%'", since),
        // «📦 Yuk berish» — yuk beruvchilarning o'zi yuborgan (botga yozib yoki formadan)
        shipper: count("SELECT COUNT(*) AS n FROM posts WHERE created_at > ? AND shipper IS NOT NULL", since),
      },
      loads: { total: loads.total ?? 0, delivered: loads.delivered ?? 0, messages: loads.messages ?? 0 },
      trucks: { total: trucks.total ?? 0, delivered: trucks.delivered ?? 0, messages: trucks.messages ?? 0 },
      drivers: { total: drivers.total ?? 0, active: drivers.active ?? 0 },
      shippers: { total: shippers.total ?? 0, active: shippers.active ?? 0 },
      users: {
        total: totalUsers,
        active24h: usersOverview.seen_24h ?? 0,
        withPhone: usersOverview.with_phone ?? 0,
        paused: usersOverview.paused ?? 0,
      },
      plans: {
        free: Math.max(0, totalUsers - proUsers - maxUsers),
        pro: proUsers,
        max: maxUsers,
        pendingPayments: payments.pending ?? 0,
        confirmed24h: payments.confirmed_24h ?? 0,
        revenue24h: payments.revenue_24h ?? 0,
      },
      app: {
        users: appStats.users ?? 0,
        devices: appStats.devices ?? 0,
        online: appStats.online ?? 0,
        today: appStats.today ?? 0,
        pushUsers: appPush,
        versions: appVersions,
      },
      chats: {
        messages24h: chats.messages_24h ?? 0,
        voice24h: chats.voice_24h ?? 0,
        pairs24h: chats.pairs_24h ?? 0,
        unread: chatsUnread,
      },
      sources: {
        total: sourcesSummary.total ?? 0,
        enabled: sourcesSummary.enabled ?? 0,
        checking: sourcesSummary.checking ?? 0,
        joinWanted: sourcesSummary.join_wanted ?? 0,
      },
      tgAccounts: {
        total: tgSummary.total ?? 0,
        ok: tgSummary.ok ?? 0,
        broken: tgSummary.broken ?? 0,
      },
      shares: {
        targets: shareTargets.total ?? 0,
        readyTargets: shareTargets.ready ?? 0,
        queued: shareQueue.queued ?? 0,
        failed24h: shareQueue.failed_24h ?? 0,
        sent24h: shareSent24h,
      },
      hourly,
    };
  }

  return { ...queries, ...cachedQueries };
}

// Yulduz hisob-kitobi tekshiruvi va muhim jadvallarning zaxira nusxasi (Azimjon, 2026-12-13: «yulduz pulga teng —
// tashqaridan yulduz kirmasligiga kafolat»). Yulduz balansi alohida raqam emas — star_tx qatorlari yig'indisi, shuning
// uchun «begona yulduz» faqat star_tx ga qo'shilgan qator bo'la oladi. Bu yerda har bir qator O'Z ASOSI bilan
// solishtiriladi: naqd → tasdiqlangan to'lov, promokod → faollashtirish yozuvi, taklif → hisobga olingan do'st,
// missiya → bajarilgan missiya, kod → star_gifts. Asosi topilmagan qator — muammo (egasiga xabar beriladi).
import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, statfsSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const KNOWN_KINDS = ["invite_join", "invite_buy", "mission", "cash", "cash_back", "promo", "admin", "buy", "gift_code", "gift_direct", "send", "receive", "refund"];
const CREATED = ["cash", "promo", "invite_join", "invite_buy", "mission", "admin"]; // yulduz «yo'qdan» paydo bo'ladigan turlar
const MAX_PROBLEMS = 30;

export function createAuditQueries(db, now) {
  const all = (sql, ...params) => {
    try {
      return db.prepare(sql).all(...params);
    } catch {
      return []; // eski baza: jadval yoki ustun yo'q — bu tekshiruv o'tkazib yuboriladi
    }
  };
  return {
    // → { checkedAt, ok, held, users, created: {tur: son}, spent, inCodes, day: {…oxirgi 24 soat}, problems: [{ type, text }] }
    starAudit() {
      const problems = [];
      const add = (type, text) => problems.length < MAX_PROBLEMS && problems.push({ type, text });
      const who = (id) => `id ${id}`;

      const kinds = all("SELECT kind, COUNT(*) AS n, COALESCE(SUM(amount), 0) AS sum, COALESCE(SUM(CASE WHEN amount > 0 THEN amount ELSE 0 END), 0) AS plus FROM star_tx GROUP BY kind");
      const sumOf = (kind) => kinds.find((k) => k.kind === kind)?.sum ?? 0;
      for (const k of kinds) if (!KNOWN_KINDS.includes(k.kind)) add("kind", `Noma'lum turdagi yozuv: «${k.kind}» — ${k.n} ta, jami ${k.sum} ⭐`);

      // 1) Manfiy balans bo'lmasligi kerak
      for (const r of all("SELECT chat_id, SUM(amount) AS s FROM star_tx GROUP BY chat_id HAVING s < 0 LIMIT 10")) add("negative", `${who(r.chat_id)} balansi manfiy: ${r.s} ⭐`);

      // 2) Naqd: har bir yozuv — shu odamning, shuncha yulduzli to'lovi; bitta to'lovga bir marta
      for (const r of all(
        `SELECT t.id, t.chat_id, t.amount, t.ref, p.id AS pid, p.chat_id AS payer, p.stars, p.status,
                (SELECT COALESCE(SUM(amount), 0) FROM star_tx b WHERE b.kind = 'cash_back' AND b.ref = t.ref) AS back
         FROM star_tx t LEFT JOIN payments p ON p.id = CAST(t.ref AS INTEGER) WHERE t.kind = 'cash'`,
      )) {
        if (r.pid == null) add("cash", `#${r.id}: ${who(r.chat_id)} ga +${r.amount} ⭐ naqd deb yozilgan, lekin to'lov #${r.ref} yo'q`);
        else if (r.payer !== r.chat_id || r.stars !== r.amount) add("cash", `#${r.id}: ${who(r.chat_id)} ga +${r.amount} ⭐, to'lov #${r.pid} esa ${who(r.payer)} uchun ${r.stars ?? 0} ⭐`);
        else if (r.status !== "confirmed" && r.amount + r.back > 0) add("cash_unpaid", `To'lov #${r.pid} tasdiqlanmagan (${r.status}), lekin ${r.amount + r.back} ⭐ qaytarib olinmagan — ${who(r.chat_id)}`);
      }
      for (const r of all("SELECT ref, COUNT(*) AS n FROM star_tx WHERE kind = 'cash' GROUP BY ref HAVING n > 1")) add("cash", `To'lov #${r.ref} uchun yulduz ${r.n} marta berilgan`);

      // 3) Promokod: faollashtirish yozuvi bor, soni kodnikiga teng, bir odamga bir marta, max_uses dan oshmagan.
      //    Kod keyin o'chirilgan bo'lsa — tekshirib bo'lmaydi (alohida sanaladi)
      let promoGone = 0;
      for (const r of all(
        `SELECT t.id, t.chat_id, t.amount, t.ref, c.id AS cid, c.stars, u.chat_id AS used
         FROM star_tx t LEFT JOIN promo_codes c ON c.code = t.ref LEFT JOIN promo_code_uses u ON u.code_id = c.id AND u.chat_id = t.chat_id WHERE t.kind = 'promo'`,
      )) {
        if (r.cid == null) promoGone += r.amount;
        else if (r.stars !== r.amount) add("promo", `#${r.id}: ${who(r.chat_id)} «${r.ref}» kodidan +${r.amount} ⭐ olgan, kod esa ${r.stars ?? 0} ⭐ beradi`);
        else if (r.used == null) add("promo", `#${r.id}: ${who(r.chat_id)} «${r.ref}» kodidan +${r.amount} ⭐ olgan, lekin faollashtirish yozuvi yo'q`);
      }
      for (const r of all("SELECT chat_id, ref, COUNT(*) AS n FROM star_tx WHERE kind = 'promo' GROUP BY chat_id, ref HAVING n > 1")) add("promo", `${who(r.chat_id)} «${r.ref}» kodini ${r.n} marta ishlatgan`);
      for (const r of all("SELECT c.code, c.max_uses, COUNT(t.id) AS n FROM promo_codes c JOIN star_tx t ON t.kind = 'promo' AND t.ref = c.code WHERE c.max_uses IS NOT NULL GROUP BY c.id HAVING n > c.max_uses"))
        add("promo", `«${r.code}» kodi ${r.n} marta ishlatilgan, chegarasi ${r.max_uses}`);

      // 4) Taklif: har do'st uchun bir marta, va o'sha do'st haqiqatan shu odam taklif qilgan va hisobga olingan
      for (const r of all(
        `SELECT t.id, t.chat_id, t.amount, t.ref, r.inviter_id, r.counted_at FROM star_tx t LEFT JOIN referrals r ON r.invitee_id = CAST(t.ref AS INTEGER) WHERE t.kind = 'invite_join' AND t.amount > 0`,
      )) {
        if (r.inviter_id == null || r.inviter_id !== r.chat_id) add("invite", `#${r.id}: ${who(r.chat_id)} ga +${r.amount} ⭐ taklif uchun, lekin ${who(r.ref)} uning taklifi emas`);
        else if (r.counted_at == null) add("invite", `#${r.id}: ${who(r.chat_id)} ga +${r.amount} ⭐, lekin do'sti (${who(r.ref)}) hisobga olinmagan`);
      }
      for (const r of all("SELECT chat_id, ref, COUNT(*) AS n FROM star_tx WHERE kind = 'invite_join' AND amount > 0 GROUP BY ref HAVING n > 1")) add("invite", `${who(r.ref)} uchun taklif yulduzi ${r.n} marta berilgan`);
      for (const r of all(`SELECT t.id, t.chat_id, t.amount, t.ref, r.inviter_id FROM star_tx t LEFT JOIN referrals r ON r.invitee_id = CAST(t.ref AS INTEGER) WHERE t.kind = 'invite_buy' AND t.amount > 0`))
        if (r.inviter_id !== r.chat_id) add("invite", `#${r.id}: ${who(r.chat_id)} ga +${r.amount} ⭐ (do'sti obuna oldi), lekin ${who(r.ref)} uning taklifi emas`);

      // 5) Missiya: bajarilgan missiya yozuvi bor va soni teng
      for (const r of all(
        `SELECT t.id, t.chat_id, t.amount, t.ref, d.stars FROM star_tx t LEFT JOIN star_mission_done d ON d.mission_id = CAST(t.ref AS INTEGER) AND d.chat_id = t.chat_id WHERE t.kind = 'mission'`,
      ))
        if (r.stars == null || r.stars !== r.amount) add("mission", `#${r.id}: ${who(r.chat_id)} ga +${r.amount} ⭐ missiya #${r.ref} uchun, lekin bajarilgani haqida yozuv ${r.stars == null ? "yo'q" : `${r.stars} ⭐`}`);

      // 6) Kod orqali kelgan yulduz: kod bor, shu odam ishlatgan, soni teng (eski to'g'ridan-to'g'ri jo'natma — jo'natuvchida teng yechim bor)
      for (const r of all(
        `SELECT t.id, t.chat_id, t.amount, t.ref, g.to_id, g.used_at, g.stars, g.plan,
                (SELECT COUNT(*) FROM star_tx s WHERE s.kind = 'send' AND s.chat_id = CAST(t.ref AS INTEGER) AND s.ref = CAST(t.chat_id AS TEXT) AND s.amount = -t.amount) AS direct
         FROM star_tx t LEFT JOIN star_gifts g ON g.code = t.ref WHERE t.kind = 'receive'`,
      )) {
        if (r.plan == null) {
          if (!r.direct) add("receive", `#${r.id}: ${who(r.chat_id)} ga +${r.amount} ⭐ kelgan, lekin jo'natuvchi yoki kod topilmadi («${r.ref}»)`);
        } else if (r.to_id !== r.chat_id || r.used_at == null || r.stars !== r.amount || r.plan !== "stars") add("receive", `#${r.id}: ${who(r.chat_id)} ga +${r.amount} ⭐, «${r.ref}» kodi esa bunga mos emas`);
      }
      for (const r of all("SELECT ref, COUNT(*) AS n FROM star_tx t WHERE kind = 'receive' AND EXISTS (SELECT 1 FROM star_gifts g WHERE g.code = t.ref) GROUP BY ref HAVING n > 1")) add("receive", `«${r.ref}» kodi ${r.n} marta ishlatilgan`);
      // 7) Qaytarilgan yulduz: kod egasiga, bir marta, kod bekor qilingan
      for (const r of all(`SELECT t.id, t.chat_id, t.amount, t.ref, g.from_id, g.refunded_at, g.stars, g.used_at FROM star_tx t LEFT JOIN star_gifts g ON g.code = t.ref WHERE t.kind = 'refund'`))
        if (r.from_id !== r.chat_id || r.refunded_at == null || r.stars !== r.amount || r.used_at != null) add("refund", `#${r.id}: ${who(r.chat_id)} ga +${r.amount} ⭐ qaytarilgan, «${r.ref}» kodi esa bunga mos emas`);
      for (const r of all("SELECT ref, COUNT(*) AS n FROM star_tx WHERE kind = 'refund' GROUP BY ref HAVING n > 1")) add("refund", `«${r.ref}» kodi uchun yulduz ${r.n} marta qaytarilgan`);

      // 8) Saqlanish: foydalanuvchilar orasidagi jo'natmalar yulduz yaratmaydi —
      //    jo'natilgan + kelgan + (yulduz kodlaridan) qaytarilgan + kodlarda kutayotgan = 0
      const inCodes = all("SELECT COALESCE(SUM(stars), 0) AS n FROM star_gifts WHERE plan = 'stars' AND used_at IS NULL AND refunded_at IS NULL")[0]?.n ?? 0;
      const starRefunds = all("SELECT COALESCE(SUM(t.amount), 0) AS n FROM star_tx t JOIN star_gifts g ON g.code = t.ref WHERE t.kind = 'refund' AND g.plan = 'stars'")[0]?.n ?? 0;
      const drift = sumOf("send") + sumOf("receive") + starRefunds + inCodes;
      if (drift !== 0) add("transfer", `Jo'natmalar hisobi ${drift > 0 ? "+" : ""}${drift} ⭐ ga to'g'ri kelmayapti (jo'natilgan ${-sumOf("send")}, kelgan ${sumOf("receive")}, qaytarilgan ${starRefunds}, kodlarda ${inCodes})`);

      const total = all("SELECT COALESCE(SUM(amount), 0) AS held, COUNT(DISTINCT chat_id) AS users, COUNT(*) AS rows FROM star_tx")[0] ?? { held: 0, users: 0, rows: 0 };
      const since = now() - 24 * 60 * 60 * 1000;
      const day = Object.fromEntries(all("SELECT kind, COALESCE(SUM(amount), 0) AS sum FROM star_tx WHERE created_at > ? AND amount > 0 GROUP BY kind", since).map((r) => [r.kind, r.sum]));
      return {
        checkedAt: now(),
        ok: problems.length === 0,
        rows: total.rows,
        held: total.held,
        users: total.users,
        inCodes,
        created: Object.fromEntries(CREATED.map((k) => [k, kinds.find((x) => x.kind === k)?.plus ?? 0])),
        spent: -(sumOf("buy") + sumOf("gift_code") + sumOf("gift_direct") + sumOf("cash_back")) - all("SELECT COALESCE(SUM(t.amount), 0) AS n FROM star_tx t JOIN star_gifts g ON g.code = t.ref WHERE t.kind = 'refund' AND g.plan <> 'stars'")[0].n,
        promoGone,
        day: Object.fromEntries(CREATED.map((k) => [k, day[k] ?? 0])),
        problems,
      };
    },
  };
}

// --- Zaxira nusxa ---
// Baza ~30 GB (e'lonlar), uni butun ko'chirib bo'lmaydi. Qayta tiklab bo'lmaydigan qism esa kichik: foydalanuvchilar,
// to'lovlar, yulduzlar, promokodlar, sozlamalar, adminlar. Shu jadvallar alohida kichik faylga ko'chiriladi.
export const BACKUP_TABLES = [
  "drivers", "user_events", "bans", "payments", "bank_incomes", "star_tx", "star_gifts", "star_guard", "star_missions", "star_mission_done", "star_news",
  "promos", "promo_sends", "promo_codes", "promo_code_uses", "referrals", "referral_rewards", "invite_checks", "settings", "admins", "admin_log",
  "sources", "ai_keys", "tg_accounts", "app_devices", "share_targets", "share_prefs", "push_tokens",
];
const BACKUP_NAME = /^yuk-muhim-(\d{4}-\d{2}-\d{2})\.db$/;

// file — jonli baza; dir — zaxira papkasi; keep — nechta kunlik nusxa saqlanadi; secretFile — shifr kaliti (usiz parollar
// va AI kalitlari o'qilmaydi) ham yoniga ko'chiriladi. → { at, file, bytes, tables, rows, kept } (xato — throw)
// Disk to'lib qolmasligi uchun (Azimjon, 2026-12-13: «cheksiz yig'ilib xotirani to'ldirib qo'ymasin»):
//  • kuniga BITTA fayl (nomi — kun; shu kuni qayta olinsa ustidan yoziladi), eng ko'pi `keep` ta;
//  • papkadagi nusxalar jami `maxBytes` dan oshmaydi — oshsa eng eskisidan o'chiriladi (eng yangisi doim qoladi);
//  • diskda `minFreeBytes` dan kam joy bo'lsa — nusxa OLINMAYDI (xato; eski nusxalar joyida qoladi);
//  • uzilib qolgan urinishning yarim fayllari (*.tmp, *-journal) har safar tozalanadi.
export function backupCritical({ file, dir, now = Date.now(), keep = 14, secretFile = null, tables = BACKUP_TABLES, maxBytes = 300 * 1024 * 1024, minFreeBytes = 1024 * 1024 * 1024, freeBytes = null }) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  for (const f of readdirSync(dir)) if (/\.tmp(-journal|-wal|-shm)?$/.test(f)) rmSync(path.join(dir, f), { force: true });
  const free = freeBytes ?? (() => {
    try {
      const s = statfsSync(dir);
      return Number(s.bavail) * Number(s.bsize);
    } catch {
      return Infinity; // o'lchab bo'lmadi — nusxa olinaveradi
    }
  })();
  if (free < minFreeBytes) throw new Error(`diskda joy kam (${Math.round(free / 1024 / 1024)} MB bo'sh) — zaxira nusxa olinmadi`);
  const day = new Date(now + 5 * 60 * 60 * 1000).toISOString().slice(0, 10); // Toshkent kuni
  const target = path.join(dir, `yuk-muhim-${day}.db`);
  const tmp = `${target}.tmp`;
  rmSync(tmp, { force: true });
  const out = new DatabaseSync(tmp);
  let counts = {};
  try {
    out.exec("PRAGMA busy_timeout = 15000");
    out.prepare("ATTACH DATABASE ? AS src").run(file);
    const have = new Map(out.prepare("SELECT name, sql FROM src.sqlite_master WHERE type = 'table'").all().map((r) => [r.name, r.sql]));
    out.exec("BEGIN"); // bitta o'qish tranzaksiyasi — hamma jadval bir lahzadagi holatda
    for (const name of tables) {
      if (!have.has(name)) continue;
      out.exec(have.get(name));
      out.exec(`INSERT INTO main."${name}" SELECT * FROM src."${name}"`);
      counts[name] = out.prepare(`SELECT COUNT(*) AS n FROM main."${name}"`).get().n;
    }
    out.exec("COMMIT");
    out.exec("DETACH DATABASE src");
    const check = out.prepare("PRAGMA integrity_check").get();
    if (Object.values(check)[0] !== "ok") throw new Error(`zaxira fayl buzuq: ${Object.values(check)[0]}`);
  } catch (error) {
    out.close();
    rmSync(tmp, { force: true });
    throw error;
  }
  out.close();
  chmodSync(tmp, 0o600);
  renameSync(tmp, target);
  if (secretFile && existsSync(secretFile)) {
    copyFileSync(secretFile, path.join(dir, "secret.key"));
    chmodSync(path.join(dir, "secret.key"), 0o600);
  }
  const old = readdirSync(dir).filter((f) => BACKUP_NAME.test(f)).sort().reverse(); // eng yangisi birinchi
  let kept = 0;
  let total = 0;
  for (const f of old) {
    const size = statSync(path.join(dir, f)).size;
    if (kept >= 1 && (kept >= keep || total + size > maxBytes)) rmSync(path.join(dir, f), { force: true });
    else {
      kept += 1;
      total += size;
    }
  }
  return { at: now, file: target, bytes: statSync(target).size, tables: Object.keys(counts).length, rows: Object.values(counts).reduce((a, b) => a + b, 0), counts, kept, totalBytes: total };
}

// «📣 E'lonlarni tashqi guruhlarga tarqatish» (2026-12-05, Azimjon: «foydalanuvchilarimiz kam … e'lonini avval o'zimiznikilarga
// va ma'lum vaqtdan so'ng ochiq guruhlarga tarqatish … dashboardda boshqaradigan qilib qo'y: qaysi guruhlarga jo'natilishi;
// guruhni shunchaki qo'shib qo'yish kifoya bo'lsin, akkauntni a'zo qilaman va buni scan qiladigan ham bo'lsin»).
//
// Yuk beruvchining O'Z e'loni (ilova / Mini App / botdagi «📦 Yuk berish») avval bizning foydalanuvchilarga ketadi (Max darhol,
// Pro 10 s, Free va guruhimiz 20 s — roles.js), keyin delaySec (standart 3 daqiqa) o'tgach — belgilangan tashqi guruhlarga,
// ALOHIDA Telegram akkaunt nomidan (o'quvchi akkauntlar emas: ular chiqarib yuborilsa, o'qishni ham yo'qotamiz).
//   share_targets — qaysi guruhlarga (boshqaruv markazida belgilanadi): har birining o'z oralig'i (masalan @XALQARO_YUKLARI —
//                   15 daqiqada 1 marta), Telegram'dagi «sekin rejim» va yozish huquqi collector tekshiruvidan (scan);
//   share_queue   — har e'lon × guruh: qachon yuboriladi, natijasi. Yuboradigan — collector (live.js shareNext), chunki
//                   akkaunt sessiyasi faqat o'sha jarayonda ochiq.
// O'z e'lonimiz o'quvchi akkauntlar orqali qaytib yig'ilmasligi uchun: yuborgan akkauntning xabarlari o'qishda tashlanadi
// (ownSenderIds → collector addMessage).
import { PLAN_IDS, PLANS, formatContactPhone, isClosedSource, planRankOf, typedPhone, stripAdLinks } from "@yuk/shared";
import { OWNS_ACCOUNT_SQL } from "./tgAccounts.js";
export const SHARES_SQL = `
CREATE TABLE IF NOT EXISTS share_targets (
  account TEXT NOT NULL,              -- qaysi akkaunt nomidan (tg_accounts.name); bir guruh bir nechta akkauntda bo'lishi mumkin
  name TEXT NOT NULL,                 -- "@guruh" yoki "-100…" (yopiq)
  title TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  gap_s INTEGER NOT NULL DEFAULT 900, -- shu guruhga ikki e'lon orasidagi eng kam vaqt (admin qo'yadi)
  slow_s INTEGER,                     -- Telegram'dagi «sekin rejim» (scan); gap_s dan katta bo'lsa — shu ishlatiladi
  can_send INTEGER,                   -- 1 — yoza oladi, 0 — yo'q (a'zo emas, cheklangan, kanal), NULL — hali tekshirilmagan
  note TEXT,                          -- oxirgi tekshiruv / xato izohi
  members INTEGER,
  scanned_at INTEGER,
  rescan INTEGER NOT NULL DEFAULT 1,  -- 1 — collector qayta tekshirsin
  last_sent_at INTEGER,
  wait_until INTEGER,                 -- Telegram «N soniya kuting» degan (SLOWMODE_WAIT) — shungacha yuborilmaydi
  added_at INTEGER NOT NULL,
  PRIMARY KEY (account, name)
);
CREATE TABLE IF NOT EXISTS share_queue (
  id INTEGER PRIMARY KEY,
  post_id INTEGER NOT NULL,
  account TEXT NOT NULL,
  target TEXT NOT NULL,
  text TEXT NOT NULL,
  due_at INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'queued', -- queued | sent | failed | skipped
  error TEXT,
  sent_at INTEGER,
  message_id INTEGER,
  created_at INTEGER NOT NULL,
  UNIQUE (post_id, target)            -- bir e'lon bir guruhga bir marta (guruh ikki akkauntda yoqilgan bo'lsa ham)
);
CREATE INDEX IF NOT EXISTS share_queue_state ON share_queue (state, due_at);
-- Har bir yuborish (bir e'lon bir guruhga bir necha marta ketishi mumkin — settings.times): kunlik chegara, guruhdagi
-- sanoq va keyin xabarni guruhdan o'chirish (message_id) uchun
CREATE TABLE IF NOT EXISTS share_sends (
  id INTEGER PRIMARY KEY,
  queue_id INTEGER NOT NULL,
  account TEXT NOT NULL,
  target TEXT NOT NULL,
  message_id INTEGER,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS share_sends_account ON share_sends (account, at);
-- Yuk beruvchining tanlovi (2026-12-05, Azimjon: «1 marotaba» yoki «o'zim to'xtataman»): e'lon bo'yicha rejim va to'xtatilgani
CREATE TABLE IF NOT EXISTS share_posts (
  post_id INTEGER PRIMARY KEY,
  chat_id INTEGER NOT NULL,
  mode TEXT NOT NULL,                 -- once | repeat
  created_at INTEGER NOT NULL,
  stopped_at INTEGER
);
-- Yuk beruvchining tanlovi (2026-12-09, Azimjon: «haydovchidagi filtr kabi — e'lon beruvchi ham o'z guruhlarini belgilab
-- yoki hammasini tanlab jo'natsin»): targets — bizning akkaunt yozadigan guruhlardan tanlangani (NULL — hammasi);
-- own = 1 — «mening nomimdan guruhlarimga yozilsin» roziligi; own_targets — o'zi a'zo guruhlardan tanlangani
CREATE TABLE IF NOT EXISTS share_prefs (
  chat_id INTEGER PRIMARY KEY,
  targets TEXT,
  own INTEGER NOT NULL DEFAULT 0,
  own_targets TEXT,
  updated_at INTEGER NOT NULL
);
`;

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export const DEFAULT_SHARE_SETTINGS = {
  enabled: false, // umumiy tugma: egasi akkaunt va guruhlarni belgilagach yoqadi
  accounts: [], // foydalaniladigan Telegram akkauntlar (tg_accounts.name) — har biri alohida yoqiladi / o'chiriladi
  delaySec: PLANS.free.shareDelaySec, // Free: tashqariga nechcha soniyadan keyin (standart 120 s = 2 daq)
  proDelaySec: PLANS.pro.shareDelaySec, // Pro: 30 s
  maxDelaySec: PLANS.max.shareDelaySec, // Max: 0 s (darhol)
  freeMaxTargets: PLANS.free.shareMaxTargets, // Free: sanoqli ochiq guruh (standart 5)
  proMaxTargets: PLANS.pro.shareMaxTargets, // Pro: 20 ta guruh (yopiq ham)
  times: 1, // ishlatilmaydi: e'lon har guruhga bir marta ketadi (qayta jo'natish rejimi 2026-12-05 da olib tashlangan)
  maxAgeMin: 120, // ichki himoya: vaqti kelganiga shuncha bo'lsa ham yuborib bo'lmagan e'lon tashlanadi (sozlamalarda ko'rinmaydi)
  gapSec: 20, // istalgan ikki yuborish orasi (bir akkauntdan ketma-ket yozish spamga o'xshamasin)
  perDay: 150, // sutkada jami nechta xabar
  defaultGapMin: 15, // yangi qo'shilgan guruhning oralig'i
  footer: true, // oxirida «Yuk Ekspert orqali berildi»
  groupLink: true, // oxirida guruhimiz ham yozilsin (nomi o'zgarmas — OUR_GROUP; bot imzosi kabi belgi bilan yoqiladi)
  own: true, // foydalanuvchi o'z bog'lagan akkaunti nomidan o'zi a'zo guruhlarga yozdira oladi (roziligi bilan)
};

// Foydalanuvchining O'Z akkauntidan yozish — shaxsiy akkaunt bloklanmasligi uchun qattiq va o'zgarmas chegaralar
// (boshqaruv markazidagi sozlamalar bizning akkauntlar uchun; bu yerga ta'sir qilmaydi)
export const OWN_SHARE = {
  gapSec: 45, // ikki guruh orasida
  groupGapSec: 300, // bitta guruhga ikki xabar orasida
  perDay: 60, // sutkada jami
};

// Tez tarqatish (2026-12-24, Azimjon: «20 ta guruhga 5 sekund oralatib … 15 minut cheklov bo'lsa hisobga olamiz»): e'lon
// 10 daqiqada eskiradi — shu vaqtda yozib bo'lmaydigan guruh (sekin rejim) shu safar tashlab ketiladi
export const SHARE_WAIT_MAX_MS = 10 * MINUTE;
// «🔁 Qayta tarqatish» — bitta e'lon uchun eng ko'pi shuncha vaqtda bir marta, e'lon berilganidan bir sutkagacha
export const SHARE_AGAIN_MS = 15 * MINUTE;
// Yuk beruvchining bir xil ikki e'loni bitta guruhga shuncha oraliq bilan yoziladi (yonma-yon bir xil xabar — spam)
export const SAME_AD_GAP_MS = 5 * MINUTE;
// Yozilgan xabar guruhda turibdimi (admin boti o'chirmadimi) — yuborilganidan shuncha keyin qaraladi
export const SHARE_CHECKS_MS = [20_000, MINUTE, 10 * MINUTE];
// Sababi noma'lum o'chirish ketma-ket shuncha marta bo'lsa — guruh ro'yxatdan chiqariladi (sababi aniq bo'lsa — darhol)
const GONE_LIMIT = 2;

// Tarqatuvchi akkauntni yangi guruhlarga qo'shish sur'ati (claimShareJoin)
export const SHARE_JOIN = { perDay: 5, gapMs: 2 * 60 * MINUTE };

const int = (value, min, max, fallback) => {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

export function cleanShareSettings(input = {}, prev = DEFAULT_SHARE_SETTINGS) {
  const d = { ...DEFAULT_SHARE_SETTINGS, ...prev };
  const accounts = Array.isArray(input.accounts) ? input.accounts : (d.accounts ?? []);
  return {
    enabled: input.enabled === undefined ? Boolean(d.enabled) : Boolean(input.enabled),
    accounts: [...new Set(accounts.filter((a) => typeof a === "string" && /^[\w-]{1,40}$/.test(a)))],
    delaySec: int(input.delaySec ?? d.delaySec, 0, 3600, d.delaySec),
    proDelaySec: int(input.proDelaySec ?? d.proDelaySec, 0, 3600, d.proDelaySec),
    maxDelaySec: int(input.maxDelaySec ?? d.maxDelaySec, 0, 3600, d.maxDelaySec),
    freeMaxTargets: int(input.freeMaxTargets ?? d.freeMaxTargets, 0, 500, d.freeMaxTargets),
    proMaxTargets: int(input.proMaxTargets ?? d.proMaxTargets, 0, 500, d.proMaxTargets),
    times: int(input.times ?? d.times, 1, 20, d.times ?? 3),
    groupLink: input.groupLink === undefined ? Boolean(d.groupLink) : Boolean(input.groupLink),
    maxAgeMin: int(input.maxAgeMin ?? d.maxAgeMin, 120, 24 * 60, 120), // sozlamalarda ko'rinmaydi — kamida 2 soat
    gapSec: int(input.gapSec ?? d.gapSec, 5, 600, d.gapSec),
    perDay: int(input.perDay ?? d.perDay, 1, 2000, d.perDay),
    defaultGapMin: int(input.defaultGapMin ?? d.defaultGapMin, 1, 24 * 60, d.defaultGapMin),
    footer: input.footer === undefined ? Boolean(d.footer) : Boolean(input.footer),
    own: input.own === undefined ? Boolean(d.own) : Boolean(input.own),
  };
}

// Bizning ochiq guruhimiz — xabar oxiridagi havola uchun (o'zgarmas; bot bo'limlarga e'lon chiqaradigan guruh —
// settings.group_topics.chat — boshqa bo'lsa, o'sha olinadi)
export const OUR_GROUP = "@Yuk_Ekspert_chat";

// Guruh nomi: "@nomi" yoki "-100123…" (collector normalizeSource bilan bir ko'rinish)
const TARGET_RE = /^(@[A-Za-z][A-Za-z0-9_]{3,31}|-\d{5,20})$/;
export const validShareTarget = (name) => typeof name === "string" && TARGET_RE.test(name.trim());

// Matnda yozilgan telefonlar (aniq tanilganlari): "… 90 123 45 67" → ["+998901234567"]
const phonesInText = (text) => (String(text ?? "").match(/\+?\d[\d\s().-]{7,}\d/g) ?? []).map(typedPhone).filter(Boolean);
// Tashqi guruhga chiqadigan xabarda telefon bormi. 2026-12-23 hodisasi: yuk beruvchi raqamini alohida bergan (loads[].phones),
// tarqatish esa faqat yozgan matnini olgan — 30 ta guruhga raqamsiz chiqib, odamlar tarqatuvchi akkauntga qo'ng'iroq qilgan.
// Shuning uchun ikki joyda tekshiriladi: navbatga qo'yishda (enqueueShare) va yuborishdan oldin (nextShare)
export const shareHasPhone = (text) => /^📞 \+?\d[\d ]{7,}/mu.test(text ?? "") || phonesInText(text).length > 0;
export const NO_PHONE_SHARE = "telefon raqamsiz — yuborilmadi";

// Yuk beruvchi e'lonining matni (posts.text — «A → B · yuk · mashina · narx · telefon») → guruhga yoziladigan ko'rinish:
// har qism alohida qatorda, bezak va reklamasiz (2026-12-24, Azimjon: «qanday e'lon bo'lsa anashunday yoz»), oxirida (faqat
// sozlamada yoqilsa) bizning imzo. phones — e'longa biriktirilgan raqamlar: matnda yo'qlari
// «📞» qatori bo'lib qo'shiladi
export function shareText(postText, { footer = true, bot = null, group = "", phones = [] } = {}) {
  const parts = String(postText ?? "").split(" · ").map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return "";
  // Uzun matn qisqaradi — raqam va imzo hech qachon kesilmaydi
  const body = parts.join("\n").slice(0, 3000);
  const written = new Set(phonesInText(body));
  const missing = [...new Set(phones.filter(Boolean))].filter((p) => !written.has(p));
  const lines = [body];
  if (missing.length) lines.push(`📞 ${missing.map(formatContactPhone).join(", ")}`);
  if (footer || group) lines.push("");
  if (footer) lines.push(`✅ Yuk Ekspert orqali berildi${bot ? ` — @${String(bot).replace(/^@/, "")}` : ""}`);
  if (group) lines.push(`👥 Guruhimiz — ${group}`);
  return lines.join("\n").slice(0, 3500);
}

// Loyihadagi yuk guruhimi: Auto scan / qo'shish filtridan o'tgan (check_state ok) yoki boshqaruv markazidan qo'lda qo'shilgan
// (NULL) va yoqilgan manba (2026-12-24, Azimjon: «faqat Auto scandagi aynan filterdan o'tgan guruhlar»). Notanishlar akkauntni
// begona guruhlarga ham qo'shib qo'yadi (mol bozori, metan zapravka) — nomi «yuk» bo'lsa ham, filtrdan o'tmagani hisobga kirmaydi
export const freightCheck = (db) => {
  const source = db.prepare("SELECT 1 FROM sources WHERE lower(name) = lower(?) AND enabled = 1 AND COALESCE(check_state, 'ok') = 'ok'");
  return (name) => source.get(name) != null;
};

export function createShareQueries(db, now) {
  // Birinchi (bir akkauntli) sxema: share_targets da account ustuni yo'q edi — jadval bo'sh paytida almashtiriladi
  const old = db.prepare("PRAGMA table_info(share_targets)").all();
  if (old.length && !old.some((c) => c.name === "account")) db.exec("DROP TABLE share_queue; DROP TABLE share_targets;");
  db.exec(SHARES_SQL);
  // Qayta jo'natish (times): navbat qatorida necha marta ketishi kerakligi va nechtasi ketgani
  const targetCols = db.prepare("PRAGMA table_info(share_targets)").all().map((c) => c.name);
  if (!targetCols.includes("min_plan")) db.exec("ALTER TABLE share_targets ADD COLUMN min_plan TEXT NOT NULL DEFAULT 'free'");
  const queueCols = db.prepare("PRAGMA table_info(share_queue)").all().map((c) => c.name);
  if (!queueCols.includes("times")) db.exec("ALTER TABLE share_queue ADD COLUMN times INTEGER NOT NULL DEFAULT 1");
  if (!queueCols.includes("sent_count")) db.exec("ALTER TABLE share_queue ADD COLUMN sent_count INTEGER NOT NULL DEFAULT 0");
  if (!queueCols.includes("priority")) db.exec("ALTER TABLE share_queue ADD COLUMN priority INTEGER NOT NULL DEFAULT 0");
  // own = 1 — foydalanuvchining o'z akkaunti nomidan (bizning tarqatuvchi akkaunt emas)
  if (!queueCols.includes("own")) db.exec("ALTER TABLE share_queue ADD COLUMN own INTEGER NOT NULL DEFAULT 0");
  // To'xtatilganda guruhdan o'chirish: remove — 1 kerak, 2 o'chirildi, 3 o'chirib bo'lmadi
  const sendCols = db.prepare("PRAGMA table_info(share_sends)").all().map((c) => c.name);
  if (!sendCols.includes("remove")) db.exec("ALTER TABLE share_sends ADD COLUMN remove INTEGER NOT NULL DEFAULT 0");
  // Yozilgan xabarni tekshirish: check_at — keyingi tekshiruv, gone_at — guruhdan o'chirilgani aniqlangan vaqt
  if (!sendCols.includes("checked_at")) db.exec("ALTER TABLE share_sends ADD COLUMN checked_at INTEGER"); // guruhda turibdimi — oxirgi aniq javob vaqti
  if (!sendCols.includes("check_at")) db.exec("ALTER TABLE share_sends ADD COLUMN check_at INTEGER; ALTER TABLE share_sends ADD COLUMN check_step INTEGER NOT NULL DEFAULT 0; ALTER TABLE share_sends ADD COLUMN gone_at INTEGER; ALTER TABLE share_sends ADD COLUMN gone_note TEXT");
  if (!targetCols.includes("gone_count")) db.exec("ALTER TABLE share_targets ADD COLUMN gone_count INTEGER NOT NULL DEFAULT 0");
  // Botdagi holat xabari («12/20 guruh», to'xtatish / qayta tarqatish): started_at — oxirgi tarqatish boshlangani
  const postCols = db.prepare("PRAGMA table_info(share_posts)").all().map((c) => c.name);
  if (!postCols.includes("card_id")) db.exec("ALTER TABLE share_posts ADD COLUMN started_at INTEGER; ALTER TABLE share_posts ADD COLUMN card_id INTEGER; ALTER TABLE share_posts ADD COLUMN card_done INTEGER NOT NULL DEFAULT 0");
  if (!postCols.includes("ad_key")) db.exec("ALTER TABLE share_posts ADD COLUMN ad_key TEXT"); // @yuk/shared adKey: bir xil e'lonlar
  const setting = (key) => db.prepare("SELECT value FROM settings WHERE key = ?").get(key)?.value ?? null;
  const settings = () => {
    try {
      return cleanShareSettings(JSON.parse(setting("share_settings") ?? "{}"));
    } catch {
      return { ...DEFAULT_SHARE_SETTINGS };
    }
  };
  // Guruhimiz nomi: bot bo'limlarga e'lon chiqaradigan guruh (@nomi bo'lsa), aks holda OUR_GROUP
  const ourGroup = () => {
    try {
      const chat = JSON.parse(setting("group_topics") ?? "null")?.chat;
      return typeof chat === "string" && /^@[A-Za-z][A-Za-z0-9_]{3,31}$/.test(chat) ? chat : OUR_GROUP;
    } catch {
      return OUR_GROUP;
    }
  };
  // Bot o'z guruhimizga mashina turi bo'limlariga o'zi yozadi (groupTopics.js) — tarqatuvchi akkaunt u yerga ikkinchi marta yozmaydi
  const botGroup = () => (setting("group_topics") ? low(ourGroup()) : null);
  // Telegram «spam» degan akkaunt shu vaqtgacha yozmaydi (bazada — collector qayta yoqilsa ham saqlanadi)
  const pausedUntil = (account) => Number(setting(`share_paused:${account}`) ?? 0);
  const saveSettings = (next) => db.prepare("INSERT INTO settings (key, value) VALUES ('share_settings', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(JSON.stringify(next));
  const uses = (account) => settings().accounts.includes(account);
  const targetRow = (r) => ({
    account: r.account,
    name: r.name,
    title: r.title ?? null,
    enabled: r.enabled === 1,
    minPlan: PLAN_IDS.includes(r.min_plan) ? r.min_plan : "free",
    closed: isClosedSource(r.name),
    gapSec: r.gap_s,
    slowSec: r.slow_s ?? null,
    canSend: r.can_send == null ? null : r.can_send === 1,
    note: r.note ?? null,
    members: r.members ?? null,
    scannedAt: r.scanned_at ?? null,
    lastSentAt: r.last_sent_at ?? null,
    waitUntil: r.wait_until ?? null,
  });
  // Guruhga ikki xabar orasidagi haqiqiy vaqt (ms): admin qo'ygan oraliq yoki Telegram'dagi «sekin rejim» — qaysi biri katta.
  // Sekin rejimga 5 soniya zaxira: soat farqi tufayli bir zum erta yuborib, Telegram'dan «kuting» olmaslik uchun
  const SLOW_MARGIN_S = 5;
  const EFFECTIVE_GAP = `MAX(t.gap_s, CASE WHEN COALESCE(t.slow_s, 0) > 0 THEN t.slow_s + ${SLOW_MARGIN_S} ELSE 0 END) * 1000`;
  const effectiveGapMs = (target) => Math.max(target?.gap_s ?? 900, target?.slow_s ? target.slow_s + SLOW_MARGIN_S : 0) * 1000;
  const getTarget = (account, name) => db.prepare("SELECT * FROM share_targets WHERE account = ? AND lower(name) = lower(?)").get(account, name);

  const low = (x) => String(x ?? "").trim().toLowerCase();
  const names = (value) => (Array.isArray(value) ? [...new Set(value.filter((x) => typeof x === "string" && validShareTarget(x)).map((x) => x.trim()))].slice(0, 500) : null);
  const jsonList = (text) => {
    try {
      return names(JSON.parse(text ?? "null"));
    } catch {
      return null;
    }
  };
  const planCap = (s, plan) => (plan === "max" ? Infinity : plan === "pro" ? s.proMaxTargets : s.freeMaxTargets);
  const planDelay = (s, plan) => (plan === "max" ? s.maxDelaySec : plan === "pro" ? s.proDelaySec : s.delaySec);
  const ownCap = (plan) => PLANS[plan].shareOwnTargets;

  // Bizning akkauntlar yozadigan guruhlar, shu obunaga ruxsat etilganlari (a'zolar soni bo'yicha; takrorsiz)
  const oursFor = (s, plan) => {
    const rank = planRankOf(plan);
    const taken = new Set([botGroup()].filter(Boolean));
    const out = [];
    let total = 0;
    for (const account of s.accounts) {
      for (const t of db
        .prepare("SELECT name, title, members, min_plan FROM share_targets WHERE account = ? AND enabled = 1 AND COALESCE(can_send, 1) = 1 ORDER BY COALESCE(members, 0) DESC, added_at ASC")
        .all(account)) {
        const key = low(t.name);
        if (taken.has(key)) continue;
        taken.add(key);
        total += 1;
        const minPlan = PLAN_IDS.includes(t.min_plan) ? t.min_plan : "free";
        if (planRankOf(minPlan) <= rank) out.push({ account, name: t.name, title: t.title ?? null, members: t.members ?? null, minPlan, closed: isClosedSource(t.name) });
      }
    }
    return { list: out, total, taken };
  };

  // Foydalanuvchining O'Z bog'lagan akkauntlari a'zo bo'lgan guruhlar (kanallarsiz), bizning akkaunt yozadiganlaridan
  // tashqari; yozib bo'lmasligi aniqlangan guruh ham kirmaydi. Bog'langan HAR QANDAY akkaunt yetarli (Azimjon, 2026-12-09:
  // «1 ta bog'langan bo'lsa shuni yetarli qil») — u guruh o'qiydigan yoki tarqatuvchi akkaunt bo'lsa ham: egasi o'zi rozilik beradi
  const ownGroupsOf = (s, chatId, skip) => {
    if (chatId == null) return { linked: false, list: [] };
    const accounts = db
      .prepare(
        `SELECT t.name FROM tg_accounts t LEFT JOIN drivers ON drivers.chat_id = ?
          WHERE (t.added_by = ? OR (drivers.chat_id IS NOT NULL AND ${OWNS_ACCOUNT_SQL})) AND COALESCE(t.status, 'ok') = 'ok' ORDER BY t.name`,
      )
      .all(Number(chatId), Number(chatId))
      .map((r) => r.name);
    const ourGroupKey = low(ourGroup());
    const taken = new Set(skip);
    const list = [];
    for (const account of accounts) {
      const blocked = new Set(db.prepare("SELECT name FROM share_targets WHERE account = ? AND can_send = 0").all(account).map((r) => low(r.name)));
      for (const r of db.prepare("SELECT peer_id, title, username, members FROM tg_dialogs WHERE account = ? AND type = 'guruh' ORDER BY COALESCE(members, 0) DESC, title").all(account)) {
        const name = r.username ? `@${r.username}` : r.peer_id;
        const key = low(name);
        if (!validShareTarget(name) || taken.has(key) || blocked.has(key) || key === ourGroupKey) continue;
        taken.add(key);
        list.push({ account, name, title: r.title ?? null, members: r.members ?? null, closed: isClosedSource(name) });
      }
    }
    return { linked: accounts.length > 0, list };
  };

  const prefsOf = (chatId) => {
    const row = chatId == null ? null : db.prepare("SELECT * FROM share_prefs WHERE chat_id = ?").get(Number(chatId));
    return { targets: jsonList(row?.targets), own: row?.own === 1, ownTargets: jsonList(row?.own_targets) ?? [] };
  };

  // Shu e'lon qaysi guruhlarga ketadi: bizning akkauntdan (ours) va foydalanuvchining o'z akkauntidan (own).
  // picked — bir martalik tanlov (so'rovda kelgan), bo'lmasa saqlangan tanlov; null — hammasi (obuna chegarasigacha)
  const planFor = (s, plan, chatId, picked = null) => {
    const prefs = prefsOf(chatId);
    const ours = oursFor(s, plan);
    const chosen = names(picked) ?? prefs.targets;
    const wanted = chosen ? new Set(chosen.map(low)) : null;
    const cap = planCap(s, plan);
    const oursPicked = (wanted ? ours.list.filter((t) => wanted.has(low(t.name))) : ours.list).slice(0, Number.isFinite(cap) ? cap : undefined);
    const own = s.own ? ownGroupsOf(s, chatId, ours.taken) : { linked: false, list: [] };
    const ownWanted = new Set(prefs.ownTargets.map(low));
    const ownPicked = prefs.own ? own.list.filter((t) => ownWanted.has(low(t.name))).slice(0, ownCap(plan)) : [];
    return { prefs, ours, cap, oursPicked, wanted, own, ownPicked };
  };

  // Vaqtida ulgurmaydigan navbat: (1) guruhning cheklovi 10 daqiqadan keyin tugaydi — kutilmaydi; (2) 10 daqiqada navbati
  // kelmadi. Foydalanuvchining o'z akkauntidan (own) — sekinroq yoziladi, unda maxAgeMin amal qiladi
  const expire = (s) => {
    const time = now();
    db.prepare(
      `UPDATE share_queue SET state = 'skipped', error = 'sekin rejim — bu safar tashlab ketildi'
        WHERE state = 'queued' AND own = 0 AND due_at + ? < (SELECT MAX(COALESCE(t.last_sent_at, 0) + ${EFFECTIVE_GAP}, COALESCE(t.wait_until, 0))
          FROM share_targets t WHERE t.account = share_queue.account AND t.name = share_queue.target)`,
    ).run(SHARE_WAIT_MAX_MS);
    db.prepare("UPDATE share_queue SET state = 'skipped', error = 'eskirdi (navbatda qoldi)' WHERE state = 'queued' AND due_at < CASE own WHEN 1 THEN ? ELSE ? END").run(time - s.maxAgeMin * MINUTE, time - SHARE_WAIT_MAX_MS);
  };

  const statusOf = (post) => {
    const id = post.post_id;
    const since = post.started_at ?? post.created_at;
    const q = db.prepare("SELECT COUNT(*) AS total, COALESCE(SUM(sent_count), 0) AS sent, COALESCE(SUM(sent_count > 0), 0) AS groups, COALESCE(SUM(state = 'queued'), 0) AS queued, MIN(CASE WHEN state = 'queued' THEN due_at END) AS due FROM share_queue WHERE post_id = ?").get(id);
    const c = db.prepare("SELECT COALESCE(SUM(x.check_at IS NOT NULL), 0) AS checking, COALESCE(SUM(x.gone_at IS NOT NULL), 0) AS gone, COALESCE(SUM(x.check_at IS NULL AND x.gone_at IS NULL AND x.check_step > 0), 0) AS alive FROM share_sends x JOIN share_queue q ON q.id = x.queue_id WHERE q.post_id = ? AND x.at >= ?").get(id, since);
    return { postId: id, chatId: post.chat_id, mode: post.mode, stopped: post.stopped_at != null, sent: q.sent, groups: q.groups, queued: q.queued, total: q.total, dueAt: q.due ?? null, startedAt: since, checking: c.checking, gone: c.gone, alive: c.alive };
  };
  // Shu guruhga e'lon qachon yozilsin: egasining bir xil e'loni yaqinda yozilgan (yoki navbatda) bo'lsa — undan 5 daqiqa
  // keyin. 10 daqiqadan uzoq kutish kerak bo'lsa — null (bu guruhga chiqmaydi: e'lon u paytga eskiradi)
  const SAME_AD_ERROR = "bir xil e'lonlar ko'p — bu guruhga chiqmadi";
  const spacedDue = (postId, chatId, key, target, dueAt) => {
    if (!key || chatId == null) return dueAt;
    const last = db
      .prepare(
        `SELECT MAX(q.due_at) AS at FROM share_posts p JOIN share_queue q ON q.post_id = p.post_id
          WHERE p.chat_id = ? AND p.ad_key = ? AND p.post_id != ? AND q.target = ? AND q.state IN ('queued', 'sent')`,
      )
      .get(Number(chatId), key, postId, target).at;
    const due = Math.max(dueAt, (last ?? -Infinity) + SAME_AD_GAP_MS);
    return due - dueAt > SHARE_WAIT_MAX_MS ? null : due;
  };
  const postOf = (postId, chatId) => {
    const post = db.prepare("SELECT * FROM share_posts WHERE post_id = ?").get(postId);
    return !post || (chatId != null && post.chat_id !== Number(chatId)) ? null : post;
  };

  return {
    shareSettings: settings,
    shareOurGroup: ourGroup,
    // accounts bu yerda o'zgarmaydi (setShareAccount) — forma faqat umumiy sozlamalarni yuboradi
    setShareSettings(input) {
      const prev = settings();
      const next = cleanShareSettings({ ...input, accounts: prev.accounts }, prev);
      saveSettings(next);
      // «Qayta jo'natish orasi» o'zgarsa — HAMMA guruhga qo'llanadi (2026-12-05: sozlamani 3 daqiqa qilgan, guruhlarda esa
      // eski 15 daqiqa qolib ketgan edi). Keyin biror guruhda alohida o'zgartirsa bo'ladi. Telegram'dagi «sekin rejim»
      // (slow_s) bundan katta bo'lsa — baribir o'sha ishlaydi (EFFECTIVE_GAP)
      if (next.defaultGapMin !== prev.defaultGapMin) db.prepare("UPDATE share_targets SET gap_s = ?").run(next.defaultGapMin * 60);
      return next;
    },
    // «Shu akkauntdan foydalanish» — yoqish / o'chirish. Yoqilganda uning guruhlari qayta tekshiriladi
    setShareAccount(account, use) {
      const prev = settings();
      const accounts = use ? [...new Set([...prev.accounts, account])] : prev.accounts.filter((a) => a !== account);
      const next = cleanShareSettings({ accounts }, prev);
      saveSettings(next);
      if (use) db.prepare("UPDATE share_targets SET rescan = 1 WHERE account = ?").run(account);
      return next;
    },

    // Boshqaruv markazi: bitta akkauntning guruhlari — u a'zo bo'lgan guruhlar (tg_dialogs; kanallarsiz — u yerga faqat admin
    // yozadi) + ilgari belgilangan, lekin hozir ro'yxatda yo'q guruhlar. Har birida: yoqilganmi, oralig'i, tekshiruv natijasi,
    // 24 soatda nechta yuborilgan, navbatda nechta
    shareGroups(account) {
      const since = now() - DAY;
      const targets = new Map(
        db
          .prepare(
            `SELECT t.*,
               (SELECT COUNT(*) FROM share_sends x WHERE x.account = t.account AND x.target = t.name AND x.at > ?) AS sent_day,
               (SELECT COUNT(*) FROM share_queue q WHERE q.account = t.account AND q.target = t.name AND q.state = 'queued') AS queued
             FROM share_targets t WHERE t.account = ?`,
          )
          .all(since, account)
          .map((r) => [r.name.toLowerCase(), { ...targetRow(r), hourly: r.hourly === 1, sentDay: r.sent_day, queued: r.queued }]),
      );
      const isFreight = freightCheck(db);
      const out = [];
      const blank = { enabled: false, hourly: false, minPlan: "free", gapSec: settings().defaultGapMin * 60, slowSec: null, canSend: null, note: null, scannedAt: null, lastSentAt: null, waitUntil: null, sentDay: 0, queued: 0 };
      for (const r of db.prepare("SELECT peer_id, title, username, members FROM tg_dialogs WHERE account = ? AND type = 'guruh' ORDER BY members DESC, title").all(account)) {
        const name = r.username ? `@${r.username}` : r.peer_id;
        const saved = targets.get(name.toLowerCase());
        targets.delete(name.toLowerCase());
        out.push({ account, ...blank, ...(saved ?? {}), name, closed: isClosedSource(name), title: r.title ?? saved?.title ?? null, members: r.members ?? saved?.members ?? null, member: true });
      }
      for (const g of out) g.freight = isFreight(g.name);
      for (const saved of targets.values()) out.push({ ...saved, freight: isFreight(saved.name), member: false }); // akkaunt guruhdan chiqqan (yoki ro'yxat hali yangilanmagan)
      return out.sort((a, b) => Number(b.enabled) - Number(a.enabled) || (b.members ?? 0) - (a.members ?? 0));
    },

    // Guruhni belgilash / o'zgartirish. gapMin berilmasa — avvalgisi (yangi guruhda — sozlamadagi standart). → guruh | null
    saveShareTarget(account, name, { enabled, gapMin, title, minPlan } = {}) {
      if (!validShareTarget(name) || typeof account !== "string" || !account) return null;
      const key = name.trim();
      const prev = getTarget(account, key);
      const gap = gapMin === undefined ? (prev?.gap_s ?? settings().defaultGapMin * 60) : int(gapMin, 1, 24 * 60, 15) * 60;
      const cleanPlan = PLAN_IDS.includes(minPlan) ? minPlan : null;
      if (prev) {
        const on = enabled === undefined ? prev.enabled : enabled ? 1 : 0;
        const nextPlan = cleanPlan ?? (PLAN_IDS.includes(prev.min_plan) ? prev.min_plan : "free");
        // qayta yoqilganda — qayta tekshiriladi
        db.prepare("UPDATE share_targets SET enabled = ?, min_plan = ?, gap_s = ?, title = COALESCE(?, title), rescan = CASE WHEN ? = 1 AND enabled = 0 THEN 1 ELSE rescan END, gone_count = 0 WHERE account = ? AND name = ?").run(on, nextPlan, gap, title ?? null, on, account, prev.name);
        if (!on) db.prepare("UPDATE share_queue SET state = 'skipped', error = 'guruh o''chirildi' WHERE account = ? AND target = ? AND state = 'queued'").run(account, prev.name);
      } else {
        db.prepare("INSERT INTO share_targets (account, name, title, enabled, min_plan, gap_s, added_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(account, key, title ?? null, enabled === false ? 0 : 1, cleanPlan ?? "free", gap, now());
      }
      return targetRow(getTarget(account, key));
    },
    rescanShareTarget(account, name) {
      return db.prepare("UPDATE share_targets SET rescan = 1, wait_until = NULL WHERE account = ? AND name = ?").run(account, name).changes > 0;
    },

    // Yuk beruvchiga ko'rsatiladigan holat (ilova / Mini App) va enqueueShare uchun yagona manba: obunaga mos guruhlar,
    // chegaralar, kechikish va foydalanuvchining saqlangan tanlovi. chatId berilmasa — faqat obuna bo'yicha umumiy ko'rinish
    sharePlanOptions(plan = "free", chatId = null) {
      const s = settings();
      const norm = PLAN_IDS.includes(plan) ? plan : "free";
      const p = planFor(s, norm, chatId);
      const strip = ({ account: _a, minPlan: _m, ...rest }) => rest;
      const active = s.enabled && p.ours.total > 0;
      return {
        plan: norm,
        active: active || (s.enabled && p.ownPicked.length > 0),
        delaySec: planDelay(s, norm),
        maxTargets: Number.isFinite(p.cap) ? p.cap : null,
        canSelect: true,
        totalTargets: p.ours.total,
        eligibleCount: (active ? p.oursPicked.length : 0) + (s.enabled ? p.ownPicked.length : 0),
        targets: active ? p.ours.list.map(strip) : [],
        selected: p.wanted ? p.oursPicked.map((t) => t.name) : null, // null — hammasi
        own: {
          enabled: s.enabled && s.own,
          linked: p.own.linked,
          consent: p.prefs.own,
          maxTargets: ownCap(norm),
          targets: p.own.list.map(strip),
          selected: p.ownPicked.map((t) => t.name),
        },
      };
    },

    // Tanlovni saqlash (ilova / Mini App «Tarqatish guruhlari»). targets: null — hammasi, [] — hech biri; own — rozilik;
    // ownTargets — o'z guruhlari. Faqat ruxsat etilgan nomlar va obuna chegarasigacha saqlanadi → yangi holat
    setSharePrefs(chatId, { targets, own, ownTargets } = {}, plan = "free") {
      const s = settings();
      const norm = PLAN_IDS.includes(plan) ? plan : "free";
      const prev = prefsOf(chatId);
      const ours = oursFor(s, norm);
      const cap = planCap(s, norm);
      let nextTargets = prev.targets;
      if (targets === null) nextTargets = null;
      else if (Array.isArray(targets)) {
        const wanted = new Set((names(targets) ?? []).map(low));
        nextTargets = ours.list.filter((t) => wanted.has(low(t.name))).map((t) => t.name).slice(0, Number.isFinite(cap) ? cap : undefined);
      }
      const nextOwn = own === undefined ? prev.own : Boolean(own);
      let nextOwnTargets = prev.ownTargets;
      if (Array.isArray(ownTargets)) {
        const wanted = new Set((names(ownTargets) ?? []).map(low));
        nextOwnTargets = ownGroupsOf(s, chatId, ours.taken).list.filter((t) => wanted.has(low(t.name))).map((t) => t.name).slice(0, ownCap(norm));
      }
      db.prepare(
        `INSERT INTO share_prefs (chat_id, targets, own, own_targets, updated_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (chat_id) DO UPDATE SET targets = excluded.targets, own = excluded.own, own_targets = excluded.own_targets, updated_at = excluded.updated_at`,
      ).run(Number(chatId), nextTargets ? JSON.stringify(nextTargets) : null, nextOwn ? 1 : 0, JSON.stringify(nextOwn ? nextOwnTargets : []), now());
      return this.sharePlanOptions(norm, chatId);
    },

    // Yuk beruvchining e'loni qabul qilindi (addDirectPost) — obunaga qarab kechikish, ustuvorlik (Max → Pro → Free) va
    // foydalanuvchi tanlagan guruhlar bo'yicha navbatga qo'yiladi: bizning akkaunt a'zo guruhlarga — bizning akkauntdan;
    // foydalanuvchining o'zi a'zo guruhlarga (roziligi bo'lsa) — uning bog'lagan akkauntidan, havolalarsiz oddiy matn bilan
    // (guruh adminlari reklama havolasi uchun odamni chiqarib yuboradi). Har guruhga BIR MARTA. → nechta qo'yildi
    // phones — e'lonning raqamlari (loads[].phones); raqamsiz e'lon tashqi guruhlarga chiqmaydi (0)
    enqueueShare(postId, postText, { chatId = null, plan = "free", targets = null, phones = [], adKey = null } = {}) {
      const s = settings();
      if (!s.enabled) return 0;
      const norm = PLAN_IDS.includes(plan) ? plan : "free";
      const rank = planRankOf(norm);
      const p = planFor(s, norm, chatId, targets);
      const ours = s.accounts.length ? p.oursPicked : [];
      if (!ours.length && !p.ownPicked.length) return 0;
      const text = shareText(postText, { footer: s.footer, bot: setting("bot_username"), group: s.groupLink ? ourGroup() : "", phones });
      const plain = shareText(postText, { footer: false, phones });
      if (!text) return 0;
      if (!shareHasPhone(text) || !shareHasPhone(plain)) {
        console.error(`Tarqatish: e'lon #${postId} — ${NO_PHONE_SHARE}`);
        return 0;
      }
      if (chatId != null) db.prepare("INSERT OR IGNORE INTO share_posts (post_id, chat_id, mode, created_at, started_at, ad_key) VALUES (?, ?, 'once', ?, ?, ?)").run(postId, chatId, now(), now(), adKey);
      const dueAt = now() + planDelay(s, norm) * 1000;
      const insert = db.prepare("INSERT OR IGNORE INTO share_queue (post_id, account, target, text, due_at, created_at, times, priority, own, state, error) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)");
      let count = 0;
      const add = (t, body, own) => {
        const due = spacedDue(postId, chatId, adKey, t.name, dueAt);
        const { changes } = insert.run(postId, t.account, t.name, body, due ?? dueAt, now(), rank, own, due == null ? "skipped" : "queued", due == null ? SAME_AD_ERROR : null);
        if (due != null) count += changes;
      };
      for (const t of ours) add(t, text, 0);
      for (const t of p.ownPicked) {
        // Guruh holati (kutish, yozib bo'lmasligi) shu jadvalda saqlanadi; enabled = 0 — bizning ro'yxatga kirmaydi
        db.prepare("INSERT OR IGNORE INTO share_targets (account, name, title, enabled, gap_s, rescan, added_at) VALUES (?, ?, ?, 0, ?, 0, ?)").run(t.account, t.name, t.title, OWN_SHARE.groupGapSec, now());
        add(t, plain, 1);
      }
      return count;
    },

    // Collector (shu akkaunt jarayoni): hozir yuborsa bo'ladigan bitta xabar → { id, target, text, postId } | null.
    // Tartib: vaqti kelgan, guruhining oralig'i o'tgan; avval yuqori obuna (Max → Pro → Free), keyin eng yangi e'lon, uning
    // ichida — eng katta guruhdan boshlab (id — enqueueShare a'zolar soni bo'yicha qo'yadi).
    nextShare(account) {
      const s = settings();
      if (!s.enabled) return null;
      const ours = s.accounts.includes(account);
      if (!ours && !s.own) return null;
      const time = now();
      expire(s);
      if (time < pausedUntil(account)) return null;
      const lastSent = db.prepare("SELECT MAX(at) AS at FROM share_sends WHERE account = ?").get(account).at ?? 0;
      if (time - lastSent < (ours ? s.gapSec : OWN_SHARE.gapSec) * 1000) return null;
      if (db.prepare("SELECT COUNT(*) AS n FROM share_sends WHERE account = ? AND at > ?").get(account, time - DAY).n >= (ours ? s.perDay : OWN_SHARE.perDay)) return null;
      const next = db.prepare(
          `SELECT q.id, q.target, q.text, q.post_id FROM share_queue q JOIN share_targets t ON t.account = q.account AND t.name = q.target
            WHERE q.account = ? AND q.state = 'queued' AND q.due_at <= ? AND (q.own = 1 OR (? = 1 AND (t.enabled = 1 OR (t.hourly = 1 AND q.post_id IN (SELECT post_id FROM hourly_ads))))) AND COALESCE(t.can_send, 1) = 1
              AND COALESCE(t.wait_until, 0) <= ?
              AND COALESCE(t.last_sent_at, 0) + ${EFFECTIVE_GAP} <= ?
            ORDER BY q.sent_count, q.priority DESC, q.created_at DESC, q.id ASC LIMIT 1`,
        );
      const pick = () => next.get(account, time, ours ? 1 : 0, time, time);
      let row = pick();
      // Oxirgi to'siq: raqamsiz xabar qaysi yo'l bilan navbatga tushgan bo'lmasin — guruhga yozilmaydi
      while (row && !shareHasPhone(row.text)) {
        db.prepare("UPDATE share_queue SET state = 'skipped', error = ? WHERE id = ?").run(NO_PHONE_SHARE, row.id);
        row = pick();
      }
      // @username va havolasiz: guruhlar reklama deb bloklaydi (egasining o'z akkaunti — o'z ixtiyorida)
      return row ? { id: row.id, target: row.target, text: ours ? stripAdLinks(row.text) : row.text, postId: row.post_id } : null;
    },

    // Yuborish natijasi. ok — ketdi; retryAfterSec — Telegram «kuting» dedi (navbatda qoladi); forbid — bu guruhga yozib
    // bo'lmaydi (guruh «yoza olmaydi» deb belgilanadi, navbatdagilari bekor); aks holda — shu xabar «failed»
    finishShare(id, { ok = false, messageId = null, error = null, retryAfterSec = null, forbid = false } = {}) {
      const row = db.prepare("SELECT account, target, times, sent_count, own FROM share_queue WHERE id = ?").get(id);
      if (!row) return;
      const time = now();
      const at = [row.account, row.target];
      if (ok) {
        // Yana ketishi kerak bo'lsa (times) — navbatda qoladi, keyingisi shu guruhning oralig'idan keyin
        const done = row.sent_count + 1 >= row.times;
        const target = db.prepare("SELECT gap_s, slow_s FROM share_targets WHERE account = ? AND name = ?").get(...at);
        const again = time + effectiveGapMs(target);
        db.prepare("UPDATE share_queue SET state = ?, sent_count = sent_count + 1, sent_at = ?, message_id = ?, due_at = ?, error = NULL WHERE id = ?").run(done ? "sent" : "queued", time, messageId, done ? time : again, id);
        db.prepare("INSERT INTO share_sends (queue_id, account, target, message_id, at, check_at) VALUES (?, ?, ?, ?, ?, ?)").run(id, row.account, row.target, messageId, time, row.own || messageId == null ? null : time + SHARE_CHECKS_MS[0]);
        db.prepare("UPDATE share_targets SET last_sent_at = ?, wait_until = NULL, can_send = 1 WHERE account = ? AND name = ?").run(time, ...at);
      } else if (retryAfterSec != null) {
        db.prepare("UPDATE share_targets SET wait_until = ?, note = ? WHERE account = ? AND name = ?").run(time + retryAfterSec * 1000, error, ...at);
      } else if (forbid) {
        db.prepare("UPDATE share_targets SET can_send = 0, note = ? WHERE account = ? AND name = ?").run(error, ...at);
        db.prepare("UPDATE share_queue SET state = 'failed', error = ? WHERE account = ? AND target = ? AND state = 'queued'").run(error, ...at);
      } else {
        db.prepare("UPDATE share_queue SET state = 'failed', error = ? WHERE id = ?").run(error, id);
      }
    },

    // Tarqatish ishlayaptimi (bot va ilova «1 marotaba / o'zim to'xtataman» tugmalarini shunga qarab ko'rsatadi)
    shareActive() {
      const s = settings();
      return s.enabled && s.accounts.length > 0 && db.prepare(`SELECT 1 FROM share_targets WHERE enabled = 1 AND COALESCE(can_send, 1) = 1 AND account IN (${s.accounts.map(() => "?").join(", ")}) LIMIT 1`).get(...s.accounts) != null;
    },

    // Yuk egasi uchun holat: → { mode, stopped, sent (nechta xabar yozildi), groups (nechta guruhga), queued (yana nechta kutmoqda) } | null
    shareStatus(postId) {
      const post = postOf(postId);
      return post ? statusOf(post) : null;
    },
    // Yuk egasining «o'zim to'xtataman» rejimidagi hali to'xtatilmagan e'lonlari (ilova / bot tugma ko'rsatishi uchun)
    shareOpenPosts(chatId) {
      return db.prepare("SELECT post_id FROM share_posts WHERE chat_id = ? AND stopped_at IS NULL AND created_at > ? ORDER BY post_id DESC").all(chatId, now() - 2 * DAY).map((r) => r.post_id);
    },

    // «⛔ To'xtatish» (yuk ketdi): hali yozilmagan guruhlar bekor, yozilganlari guruhda qoladi (2026-12-24, Azimjon: «o'chirish
    // yoki edit qilish ortiqcha»). chatId — faqat egasi to'xtata oladi (null — tizim). remove — takror / yuborilmagan yuk
    // (bot directDone): yozib ulgurilganlari ham o'chiriladi va qayta tarqatib bo'lmaydi.
    // → { cancelled, toRemove } | null (bunday e'lon yo'q yoki begona)
    stopShare(postId, chatId = null, { remove = false } = {}) {
      const post = postOf(postId, chatId);
      if (!post) return null;
      const time = now();
      db.prepare("UPDATE share_posts SET stopped_at = COALESCE(stopped_at, ?), mode = CASE WHEN ? = 1 THEN 'off' ELSE mode END WHERE post_id = ?").run(time, remove ? 1 : 0, postId);
      const cancelled = db.prepare("UPDATE share_queue SET state = 'skipped', error = 'yuk egasi to''xtatdi' WHERE post_id = ? AND state = 'queued'").run(postId).changes;
      const toRemove = remove
        ? db
            .prepare("UPDATE share_sends SET remove = 1, check_at = NULL WHERE remove = 0 AND message_id IS NOT NULL AND at > ? AND queue_id IN (SELECT id FROM share_queue WHERE post_id = ?)")
            .run(time - 2 * DAY, postId).changes // Telegram o'z xabarini 48 soat ichida o'chirishga ruxsat beradi
        : 0;
      return { cancelled, toRemove };
    },

    // «🔁 Qayta tarqatish»: o'sha guruhlarga yana bir marta. → { ok: true, queued } | { ok: false, reason, waitMs? }
    // reason: missing (yo'q / begona / tarqatilmagan) | old (bir sutkadan eski) | running (hozir ketyapti) | early | off
    repeatShare(postId, chatId) {
      const s = settings();
      const post = postOf(postId, chatId);
      const time = now();
      if (!post || post.mode === "off") return { ok: false, reason: "missing" };
      if (time - post.created_at > DAY) return { ok: false, reason: "old" };
      expire(s);
      const status = statusOf(post);
      if (status.queued) return { ok: false, reason: "running" };
      if (time - status.startedAt < SHARE_AGAIN_MS) return { ok: false, reason: "early", waitMs: SHARE_AGAIN_MS - (time - status.startedAt) };
      if (!s.enabled) return { ok: false, reason: "off" };
      const ownOn = s.own && prefsOf(post.chat_id).own;
      const rows = db
        .prepare("SELECT q.id, q.account, q.target, q.own, q.priority, t.enabled, t.can_send FROM share_queue q LEFT JOIN share_targets t ON t.account = q.account AND t.name = q.target WHERE q.post_id = ?")
        .all(postId)
        .map((r) => ({ ...r, usable: r.can_send !== 0 && (r.own ? ownOn : r.enabled === 1 && s.accounts.includes(r.account) && time >= pausedUntil(r.account)) }));
      const queued = rows.filter((r) => r.usable).length;
      if (!queued) return { ok: false, reason: "off" };
      db.exec("SAVEPOINT share_repeat");
      try {
        for (const r of rows) {
          const base = time + planDelay(s, PLAN_IDS[r.priority] ?? "free") * 1000;
          const due = r.usable ? spacedDue(postId, post.chat_id, post.ad_key, r.target, base) : null;
          db.prepare("UPDATE share_queue SET state = ?, error = ?, sent_count = 0, created_at = ?, due_at = ? WHERE id = ?").run(due != null ? "queued" : "skipped", due != null ? null : r.usable ? SAME_AD_ERROR : "guruh ro'yxatdan chiqqan", time, due ?? base, r.id);
        }
        db.prepare("UPDATE share_posts SET started_at = ?, stopped_at = NULL, card_done = 0 WHERE post_id = ?").run(time, postId);
        db.exec("RELEASE share_repeat");
      } catch (error) {
        db.exec("ROLLBACK TO share_repeat; RELEASE share_repeat");
        throw error;
      }
      return { ok: true, queued };
    },
    // O'sha e'lonning yuklari — o'z guruhimizga bot qayta joylashi uchun → { loads, post } | null
    sharedLoads(postId) {
      const row = db.prepare("SELECT id, shipper, sender, direct FROM posts WHERE id = ?").get(postId);
      if (!row?.direct) return null;
      return { loads: JSON.parse(row.direct), post: { id: row.id, source: `shipper:${row.shipper}`, shipper: row.shipper, sender: row.sender, link: null, postedAt: now() } };
    },

    // Botdagi holat xabarlari: hali yakunlanmagan e'lonlar. no — yuk beruvchining nechanchi e'loni (E'lon #3);
    // issues — chiqmagan / o'chirilgan guruhlar sababi bilan
    shareCards(postId = null) {
      expire(settings());
      const rows = postId != null
        ? db.prepare("SELECT * FROM share_posts WHERE post_id = ?").all(postId)
        : db.prepare("SELECT * FROM share_posts WHERE card_done = 0 AND COALESCE(started_at, created_at) > ? ORDER BY post_id").all(now() - 60 * MINUTE);
      return rows.map((post) => ({
        ...statusOf(post),
        no: db.prepare("SELECT message_id AS n FROM posts WHERE id = ?").get(post.post_id)?.n ?? post.post_id,
        cardId: post.card_id ?? null,
        issues: [
          ...db.prepare("SELECT target, error AS note FROM share_queue WHERE post_id = ? AND sent_count = 0 AND state IN ('skipped', 'failed') ORDER BY id").all(post.post_id),
          ...db.prepare("SELECT x.target, 'o''chirildi: ' || COALESCE(x.gone_note, 'sababi noma''lum') AS note FROM share_sends x JOIN share_queue q ON q.id = x.queue_id WHERE q.post_id = ? AND x.at >= ? AND x.gone_at IS NOT NULL ORDER BY x.id").all(post.post_id, post.started_at ?? post.created_at),
        ].map((r) => ({ target: r.target, note: r.note })),
      }));
    },
    saveShareCard(postId, { cardId, done } = {}) {
      db.prepare("UPDATE share_posts SET card_id = COALESCE(?, card_id), card_done = COALESCE(?, card_done) WHERE post_id = ?").run(cardId ?? null, done == null ? null : done ? 1 : 0, postId);
    },

    // Collector: yozilgan xabar joyidami — vaqti kelgan bittasi → { id, target, messageId } | null
    nextShareCheck(account) {
      const row = db.prepare("SELECT id, target, message_id FROM share_sends WHERE account = ? AND check_at <= ? AND remove = 0 ORDER BY check_at LIMIT 1").get(account, now());
      return row ? { id: row.id, target: row.target, messageId: row.message_id } : null;
    },
    // alive: true — turibdi, false — o'chirilgan, null — tekshirib bo'lmadi. reason — admin botining javobidan aniqlangan
    // sabab («yozish pullik», «odam qo'shish kerak») — guruh darhol o'chiriladi. → { disabled: guruh ro'yxatdan chiqdimi }
    finishShareCheck(id, { alive = null, reason = null } = {}) {
      const row = db.prepare("SELECT account, target, at, check_step FROM share_sends WHERE id = ?").get(id);
      if (!row) return { disabled: false };
      if (alive !== null) db.prepare("UPDATE share_sends SET checked_at = ? WHERE id = ?").run(now(), id);
      if (alive !== false) {
        const step = row.check_step + 1;
        const nextAt = SHARE_CHECKS_MS[step] == null ? null : Math.max(row.at + SHARE_CHECKS_MS[step], now());
        db.prepare("UPDATE share_sends SET check_step = ?, check_at = ? WHERE id = ?").run(alive === null && nextAt == null ? 0 : step, nextAt, id);
        if (alive && nextAt == null) db.prepare("UPDATE share_targets SET gone_count = 0 WHERE account = ? AND name = ?").run(row.account, row.target);
        return { disabled: false };
      }
      db.prepare("UPDATE share_sends SET check_at = NULL, gone_at = ?, gone_note = ? WHERE id = ?").run(now(), reason, id);
      db.prepare("UPDATE share_targets SET gone_count = gone_count + 1, note = ? WHERE account = ? AND name = ?").run(reason ?? "xabar guruhdan o'chirildi", row.account, row.target);
      const target = getTarget(row.account, row.target);
      const disabled = (target?.enabled === 1 || target?.hourly === 1) && (reason != null || target.gone_count >= GONE_LIMIT);
      if (disabled) {
        db.prepare("UPDATE share_targets SET enabled = 0, hourly = 0 WHERE account = ? AND name = ?").run(row.account, row.target);
        db.prepare("UPDATE share_queue SET state = 'skipped', error = ? WHERE account = ? AND target = ? AND state = 'queued'").run(reason ?? "guruh xabarlarni o'chiryapti", row.account, row.target);
      }
      return { disabled };
    },
    // Telegram akkauntni «spam» deb chekladi: until gacha yozilmaydi, navbatdagilari tashlanadi
    pauseShares(account, until) {
      db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(`share_paused:${account}`, String(until));
      db.prepare("UPDATE share_queue SET state = 'skipped', error = 'Telegram akkauntni chekladi' WHERE account = ? AND state = 'queued'").run(account);
    },
    sharePausedUntil: pausedUntil,
    // Collector: shu akkaunt guruhdan o'chirishi kerak bo'lgan bitta xabar → { id, target, messageId } | null
    nextShareRemoval(account) {
      const row = db.prepare("SELECT id, target, message_id FROM share_sends WHERE account = ? AND remove = 1 ORDER BY id LIMIT 1").get(account);
      return row ? { id: row.id, target: row.target, messageId: row.message_id } : null;
    },
    finishShareRemoval(id, ok) {
      db.prepare("UPDATE share_sends SET remove = ? WHERE id = ?").run(ok ? 2 : 3, id);
    },

    // Collector tekshirishi kerak bo'lgan guruh (yangi belgilangan, «qayta tekshir» bosilgan yoki bir sutkadan eski) → nom | null
    // Tarqatuvchi akkaunt hali a'zo bo'lmagan (belgilangan) guruhlar — sekin-asta qo'shiladi (2026-12-23, Azimjon: «faqat Sarvar
    // bo'lsin … sekin astalik bilan a'zo qil»): SHARE_JOIN.gapMs da bittadan, 24 soatda SHARE_JOIN.perDay tadan ko'p emas
    // (akkauntning hamma qo'shilishlari hisobga kiradi). Har guruhga bir marta; yopiq guruh — havolasiz, faqat qo'lda.
    // → { name } | { wait: true } (navbat bor, hozir emas — boshqa guruhlarga ham qo'shilmasin) | null (qo'shiladigani yo'q)
    claimShareJoin(account) {
      if (!uses(account)) return null;
      const row = db
        .prepare(
          `SELECT t.name FROM share_targets t WHERE t.account = ? AND t.enabled = 1 AND t.can_send = 0 AND t.name LIKE '@%'
             AND NOT EXISTS (SELECT 1 FROM tg_dialogs d WHERE d.account = t.account AND lower('@' || d.username) = lower(t.name))
             AND NOT EXISTS (SELECT 1 FROM reader_joins j WHERE j.account = t.account AND lower(j.name) = lower(t.name) AND NOT (j.state = 'claimed' AND j.at < ?))
           ORDER BY COALESCE(t.members, 0) DESC, t.name LIMIT 1`,
        )
        .get(account, now() - 60 * MINUTE);
      const recent = db.prepare("SELECT COUNT(*) AS n, MAX(at) AS last FROM reader_joins WHERE account = ? AND at > ?").get(account, now() - DAY);
      if (recent.n >= SHARE_JOIN.perDay || now() - (recent.last ?? 0) < SHARE_JOIN.gapMs) return { wait: true }; // boshqa (o'qish uchun) guruhlarga ham shu sur'atda
      if (!row) return null;
      db.prepare(
        `INSERT INTO reader_joins (name, account, state, at) VALUES (?, ?, 'claimed', ?)
         ON CONFLICT (name, account) DO UPDATE SET state = 'claimed', error = NULL, at = excluded.at`,
      ).run(row.name, account, now());
      return { name: row.name };
    },

    shareTargetToScan(account) {
      if (!uses(account)) return null;
      return (
        db
          .prepare("SELECT name FROM share_targets WHERE account = ? AND (rescan = 1 OR ((enabled = 1 OR hourly = 1) AND (scanned_at IS NULL OR scanned_at < ?))) ORDER BY rescan DESC, COALESCE(scanned_at, 0) LIMIT 1")
          .get(account, now() - DAY)?.name ?? null
      );
    },
    saveShareScan(account, name, { title = null, slowSec = null, canSend = null, note = null, members = null } = {}) {
      db.prepare("UPDATE share_targets SET title = COALESCE(?, title), slow_s = ?, can_send = ?, note = ?, members = COALESCE(?, members), scanned_at = ?, rescan = 0 WHERE account = ? AND name = ?").run(
        title,
        slowSec,
        canSend == null ? null : canSend ? 1 : 0,
        note,
        members,
        now(),
        account,
        name,
      );
    },

    // Oxirgi yuborishlar (boshqaruv markazi)
    shareHistory({ limit = 50 } = {}) {
      return db
        .prepare(
          `SELECT q.id, q.post_id, q.account, q.target, q.state, q.error, q.due_at, q.sent_at, q.created_at, q.times, q.sent_count, t.title, substr(q.text, 1, 140) AS text
           FROM share_queue q LEFT JOIN share_targets t ON t.account = q.account AND t.name = q.target ORDER BY q.id DESC LIMIT ?`,
        )
        .all(limit)
        .map((r) => ({ id: r.id, postId: r.post_id, account: r.account, target: r.target, title: r.title ?? null, state: r.state, error: r.error ?? null, dueAt: r.due_at, sentAt: r.sent_at ?? null, createdAt: r.created_at, times: r.times, sentCount: r.sent_count, text: r.text }));
    },

    // O'z akkauntlarimizning Telegram id lari: ular guruhga yozgan xabar (biz tarqatgan e'lon) qayta yig'ilmaydi
    ownSenderIds() {
      return new Set(db.prepare("SELECT user_id FROM tg_accounts WHERE user_id IS NOT NULL").all().map((r) => String(r.user_id)));
    },
  };
}

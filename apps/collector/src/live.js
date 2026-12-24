// Jonli rejim: guruhlardan yangi e'lonlarni olib, bazadagi navbatga qo'yadi.
// Bot (apps/bot) navbatdan olib tahlil qiladi va yuboradi — collector to'xtasa yoki bloklansa, bot ishlashda davom etadi.
//
// Uch yo'l (2026-11-09):
//   1) So'rab turish — «oxirgi ko'rganimdan keyingi xabarlarni ber». A'zo bo'lmasdan ham ishlaydi: ochiq guruh tarixini
//      hamma o'qiy oladi. Har guruhning O'Z NAVBATI bor: qancha ko'p yozsa, shuncha tez-tez so'raladi (pollIntervals).
//      Oldin hamma guruh bitta aylanishda so'ralardi — 27 guruhda bitta aylanish ~2,5 daqiqa, jim guruhga ham, kuniga
//      10 000 e'lon yozadigan guruhga ham bir xil.
//   2) «Yangisi bormi» (tops) — a'zo bo'lingan guruhlarning oxirgi xabar raqamini Telegram BITTA so'rovda beradi
//      (reader.tops → messages.getPeerDialogs). Har topsMs (15 s) da shu bitta so'rov; guruh faqat yangi xabar bo'lsa
//      o'qiladi. A'zo bo'lmagan guruhlar uchun ham ishlasa (ishga tushganda bir marta sinab ko'riladi) — ular ham shunday.
//   3) Jonli (update) — a'zo bo'lingan guruhdagi yangi xabarni Telegram ba'zan o'zi ~1 s da yuboradi. Katta guruhlarda
//      ko'pincha yubormaydi (09.11: @TutGruz'dan bitta ham kelmadi), shuning uchun bu faqat qo'shimcha tezlik.
//   Bir xabar bir necha yo'ldan kelsa ham bazaga bir marta yoziladi (posts: UNIQUE source + message_id).
// Kim a'zo — har membershipMs (10 daq) da bitta so'rov bilan tekshiriladi.
import { setTimeout as wait } from "node:timers/promises";
import { extractPhones, fastLook } from "@yuk/parser";
import { hourlyAdPhones } from "./hourlyAd.js";
import { removalReason } from "./shareCheck.js";
import { DEFAULT_DEDUPE_WINDOW_MS, telegramUsername } from "@yuk/shared";
import { MAIN_TG_ACCOUNT, isBulkSource } from "@yuk/store";
import { CLOSED_PROBE, MISSING_ERROR, PROBE, judgeClosed, judgeProbe } from "./probe.js";
import { cleanText } from "./samples.js";
import { normalizeSource } from "./sources.js";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// source — sources.js normalizeSource natijasi; bazadagi nomi "@guruh"
export const sourceLabel = (source) => (source.kind === "username" ? `@${source.value}` : source.value);

// Bitta guruhdan yangi xabarlarni olib, navbatga qo'yadi.
// reader: { latestId(source) → oxirgi xabar raqami, since(source, minId) → [{ id, text, date, sender }] (eskisidan yangisiga) }
// Birinchi marta: oxirgi `backfill` ta xabardan boshlaydi (0 — faqat bundan keyingi yangilaridan).
export async function pollSource(source, reader, store, { minLength = 20, backfill = 0, dedupeWindowMs = DEFAULT_DEDUPE_WINDOW_MS } = {}) {
  const label = sourceLabel(source);
  const counts = { added: 0, duplicate: 0, short: 0, started: false };
  let cursor = store.getCursor(label);

  if (cursor == null) {
    const latest = await reader.latestId(source);
    if (latest == null) return counts;
    // Guruhdagi xabar raqamlari ketma-ket: latest - backfill ≈ oxirgi backfill ta xabar
    cursor = Math.max(0, latest - backfill);
    store.setCursor(label, cursor);
    counts.started = true;
    if (backfill === 0) return counts;
  }

  // Matnsiz xabarlar (izohsiz rasm, «X guruhga qo'shildi») ham keladi — e'lon emas, lekin kursor ulardan ham o'tadi,
  // aks holda «yangisi bormi» guruhning oxirgi xabari rasm bo'lsa, uni har safar qayta o'qitardi
  const messages = await reader.since(source, cursor);
  for (const message of messages) {
    cursor = Math.max(cursor, message.id);
    // Bitta g'alati xabar (tahlil yoki yozishda xato) guruhni to'xtatib qo'ymasin: u tashlab ketiladi, kursor davom etadi —
    // aks holda har safar yana o'sha xabarga urilib, guruh umuman o'qilmay qolardi
    let result = null;
    try {
      result = addMessage(source, message, store, { minLength, dedupeWindowMs, via: "poll", media: reader.media });
    } catch (error) {
      counts.failed = (counts.failed ?? 0) + 1;
      console.error(`${label} #${message.id}: xabar tashlab ketildi — ${error.message}`);
      continue;
    }
    if (result === "short") counts.short++;
    else if (result === "media") counts.media = (counts.media ?? 0) + 1;
    else if (result) counts[result.status === "duplicate" ? "duplicate" : "added"]++;
    // null — bu xabar allaqachon bor (jonli kelgan yoki bot ham shu guruhdan olgan)
  }
  store.setCursor(label, cursor);
  return counts;
}

// O'z akkauntlarimizning Telegram id lari (store.ownSenderIds) — bir daqiqada bir yangilanadi
const ownIds = new WeakMap(); // store → { at, set }
function ownIdsOf(store) {
  if (!store?.ownSenderIds) return EMPTY_IDS;
  const hit = ownIds.get(store);
  if (hit && Date.now() - hit.at < 60_000) return hit.set;
  let set = EMPTY_IDS;
  try {
    set = store.ownSenderIds();
  } catch {
    // o'qib bo'lmadi — keyingi safar
  }
  ownIds.set(store, { at: Date.now(), set });
  return set;
}
const EMPTY_IDS = new Set();

// Bitta xabarni navbatga yozadi (so'rab olingan ham, jonli kelgan ham shu yerdan o'tadi).
// → { id, status } | "short" (e'lon uchun juda qisqa yoki matnsiz) | null (allaqachon bor)
// message.sender — yozgan odamning username'i (senderUsername), bo'lmasa null
// media — media.js createMediaQueue (reader.media): matnsiz ovozli xabar / dumaloq video matnga o'girilish navbatiga
// ketadi va keyin o'zi posts'ga yoziladi → "media"
export function addMessage(source, message, store, { minLength = 20, dedupeWindowMs = DEFAULT_DEDUPE_WINDOW_MS, via = null, media = null } = {}) {
  // O'z akkauntimiz yozgan xabar (biz tashqi guruhga tarqatgan e'lon — store shares.js) qayta yig'ilmaydi: aks holda u
  // haydovchilarga ikkinchi marta, «guruhdan kelgan e'lon» bo'lib borardi
  if (message.senderId != null && ownIdsOf(store).has(String(message.senderId))) return "short";
  const text = cleanText(message.text ?? "");
  const link = source.kind === "username" ? `https://t.me/${source.value}/${message.id}` : null;
  if (text.length < minLength) {
    if (message.media && media) return media.push({ source, label: sourceLabel(source), link, message, via, dedupeWindowMs }) ? "media" : "short";
    // Qisqa, lekin aniq yuk e'loni («Mebel bor», «Gilam bor 10 dona») — agar matn >= 7 belgi bo'lsa o'tkaziladi
    if (text.length < 7 || fastLook(text).chatter) return "short";
  }
  const sender = telegramUsername(message.sender);
  // Yopiq guruh (2026-11-20, Azimjon: bog'lanish yo'li — raqam, username, Telegram ID, forward; bo'lmasa haydovchiga
  // yuborilmaydi): profil raqami faqat yopiq guruh e'loniga yoziladi. Raqami ham, username'i ham yo'q, faqat ID — avval
  // media.js navbati botga «ko'rsatadi» (forward, darhol o'chiriladi), keyin navbatga yozadi: bot e'lonni ko'rganda
  // yozuvchini allaqachon taniydi va «💬 Lichkasi» tugmasini bera oladi
  const closed = source.kind === "id";
  const senderPhone = closed ? (message.senderPhone ?? null) : null;
  const fields = { source: sourceLabel(source), messageId: message.id, link, text, postedAt: message.date * 1000, via, sender, senderId: message.senderId ?? null, senderPhone };
  if (closed && media?.pushContact && !sender && message.senderId && !senderPhone && !extractPhones(text).length) {
    return media.pushContact({ source, label: fields.source, message, via, dedupeWindowMs, fields }) ? "media" : null;
  }
  return store.addPost(fields, { dedupeWindowMs });
}

// GramJS xabarining jo'natuvchisi (message.sender) → username yoki null.
// Faqat oddiy odam: guruhga kanal nomidan yozilgan (Channel), bot yoki o'chirilgan akkaunt — «lichka» emas.
// username bo'lmasa, Telegram'ning yangi «usernames» ro'yxatidan faol birinchisi (bir nechta username'li akkauntlar).
// Username'siz odamni id bo'yicha ochish (tg://user?id=) bot xabarida kafolatlanmagan — shuning uchun ular chiqmaydi.
export function senderUsername(sender) {
  if (sender?.className !== "User" || sender.bot || sender.deleted) return null;
  return telegramUsername(sender.username ?? sender.usernames?.find((u) => u.active)?.username);
}

// Telegram bilan aloqa "osilib" qoldi: jarayon o'zi to'xtaydi, boshqaruv markazi uni qayta ishga tushiradi
export class StalledError extends Error {}

// promise ms ichida tugamasa — xato. (Osilgan so'rov fonda qolib ketadi, lekin aylanish davom etadi)
export function withTimeout(promise, ms, message) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// 20000 → "20 s", 240000 → "4 daq"
export const durationText = (ms) => (ms < 90_000 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms / MINUTE)} daq`);

// --- Navbat: qaysi guruh qancha oraliqda so'raladi ---
//
// Kvadrat ildiz qoidasi: daqiqasiga budgetPerMin ta so'rovni guruhlarga shunday bo'lamizki, e'lonlarning o'rtacha
// kechikishi eng kam bo'lsin. Javobi: guruhning oralig'i ~ 1/√(daqiqadagi e'lonlar) — 4 barobar ko'p yozadigan guruh
// 2 barobar tez so'raladi. (Hammasiga teng — jim guruhlarga so'rov isrof; faqat e'lon soniga mutanosib — jim guruhning
// kamdan-kam e'loni juda kechikadi.) Har oraliqni 1/T deb qo'shsak, jami aynan budgetPerMin chiqadi.
// rates: Map(nomi → daqiqasiga e'lon | null — yangi guruh, faolligi hali bilinmaydi → defaultMs)
// floorPerMin — umuman yozmayotgan guruh ham «3 soatda bitta» deb olinadi (bo'lmasa oralig'i cheksiz bo'lardi)
// → Map(nomi → oraliq, ms), har biri minMs … maxMs
export function pollIntervals(rates, { budgetPerMin = 20, minMs = 20_000, maxMs = 10 * MINUTE, defaultMs = MINUTE, floorPerMin = 1 / 180 } = {}) {
  const out = new Map();
  const known = [];
  for (const [label, rate] of rates) {
    if (rate == null) out.set(label, defaultMs);
    else known.push([label, Math.sqrt(Math.max(rate, floorPerMin))]);
  }
  // Yangi guruhlar o'z ulushini (defaultMs da bir) oladi, qolgani — tarixi borlarga, lekin kamida chorak
  const budget = Math.max(budgetPerMin - (rates.size - known.length) * (MINUTE / defaultMs), budgetPerMin / 4);
  const sum = known.reduce((total, [, root]) => total + root, 0);
  for (const [label, root] of known) {
    const ms = (sum / (budget * root)) * MINUTE;
    out.set(label, Math.round(Math.min(maxMs, Math.max(minMs, ms))));
  }
  return out;
}

// Har guruh daqiqasiga nechta e'lon yozadi (bazadagi posts bo'yicha, takrorlari bilan — ularni ham o'qish kerak).
// Oxirgi 3 soat — kun vaqtiga moslashadi (kechasi hamma jim); lekin kunlik o'rtachaning yarmidan kam emas: collector
// o'chiq turgan bo'lsa, 3 soatlik hisob noto'g'ri «jim» chiqmasin. 15 daqiqadan yosh guruh — null (hali bilinmaydi).
const YOUNG_MS = 15 * MINUTE;
export function activityRates(labels, { activity = {}, createdAt = new Map(), time, recentMs = 3 * HOUR, dayMs = 24 * HOUR }) {
  const rates = new Map();
  for (const label of labels) {
    const age = time - (createdAt.get(label) ?? -Infinity);
    if (age < YOUNG_MS) {
      rates.set(label, null);
      continue;
    }
    const { recent = 0, day = 0 } = activity[label] ?? {};
    const recentRate = recent / (Math.min(age, recentMs) / MINUTE);
    const dayRate = day / (Math.min(age, dayMs) / MINUTE);
    rates.set(label, Math.max(recentRate, dayRate / 2));
  }
  return rates;
}

// Telegram «sekinroq» desa (FLOOD_WAIT_N) — necha soniya kutish kerak; boshqa xato — null
export function floodSeconds(error) {
  if (Number.isFinite(error?.seconds)) return error.seconds;
  const match = /FLOOD_WAIT_(\d+)/.exec(error?.errorMessage ?? error?.message ?? "");
  return match ? Number(match[1]) : null;
}

// Hamma guruhni kuzatadi. signal — to'xtatish uchun (Ctrl+C).
// sources — ro'yxat yoki har qadamda chaqiriladigan funksiya (boshqaruv markazida qo'shilgan guruh bir necha soniyada kuzatiladi)
// reader.membership / reader.tops / reader.listen bo'lmasa (testlardagi soxta o'quvchi) — hamma guruh o'z navbati bilan so'raladi.
//   intervalMs — yangi guruhning (faolligi hali bilinmaydi) oralig'i; budgetPerMin — daqiqasiga taxminan nechta so'rov;
//   minMs / maxMs — eng tez / eng siyrak; topsMs — «yangisi bormi» qanchada bir; safetyMs — «yangisi bormi» bilan
//   kuzatiladigan guruh ham shuncha vaqtda bir baribir o'qiladi; gapMs — Telegram'ga ikki so'rov orasidagi eng kam vaqt.
//
// Qo'riqchi (2026-11-06): Telegram ulanishi uzilganda GramJS so'rovi abadiy javob kutib qolgan, jarayon esa "tirik"
// ko'rinib turgan — boshqaruv markazi uni qayta ishga tushirmagan, e'lonlar yig'ilmagan. Endi:
//   pollTimeoutMs — bitta so'rov shundan uzoq cho'zilsa, xato deb hisoblanadi;
//   deadAfterMs — shuncha vaqt davomida so'rovlar faqat xato bersa (kamida 3 ta), StalledError tashlanadi
//   (cli.js chiqib ketadi → qayta ishga tushadi). Jim turgan vaqt (so'raladigan guruh yo'q) uzilish hisoblanmaydi.
export async function runLive({
  sources,
  reader,
  store,
  intervalMs = MINUTE,
  budgetPerMin = 20,
  minMs = 20_000,
  maxMs = 10 * MINUTE,
  // 2026-11-19: 15 s → 5 s («Bizga tezlik kerak»): javobda oxirgi xabarning o'zi ham keladi (checkTops), FLOOD_WAIT
  // bo'lsa handleFlood o'zi sekinlashtiradi. .env TOPS_SECONDS bilan o'zgartirsa bo'ladi
  topsMs = (Number(process.env.TOPS_SECONDS) || 5) * 1000,
  safetyMs = 10 * MINUTE,
  membershipMs = 10 * MINUTE,
  ratesMs = 5 * MINUTE,
  reportMs = 10 * MINUTE,
  joinGapMs = 5 * MINUTE,
  // 15 → 25 (2026-12-11, Azimjon: «25 tadan oralatib a'zo qil»)
  joinsPerDay = 25,
  probeGapMs = 30_000,
  // Qidiruvdan ommaviy qo'shilgan nomzodlar (store isBulkSource, 2026-12-11 — Azimjon: «3 ta akkaunt bilan yuk guruhlarini
  // qidirib, tekshiruvga qo'sh»): har biri asosiy akkauntdan bitta manzil so'rash (resolveUsername) oladi va sinovdan
  // o'tgach, o'quvchi akkauntlar a'zo bo'lguncha (kuniga 15 tadan) a'zo bo'lmagan guruh sifatida so'raladi. Yuztasi
  // birdan kirsa — 20-noyabrdagidek soatlab FLOOD. Shuning uchun 24 soatda ko'pi bilan bulkProbesPerDay ta, orasi
  // bulkProbeGapMs; hisob bazada (settings «bulk_probes») — qayta yoqilish uni nolga tushirmaydi
  // Odatda 0: nomzodni o'quvchi akkaunt avval a'zo bo'lib, o'zi tekshiradi (readerJoinNext, bulkJoins) — asosiy
  // akkauntdan manzil so'ralmaydi. > 0 — eski yo'l (asosiy akkaunt a'zo bo'lmasdan tekshiradi)
  bulkProbesPerDay = 0,
  bulkProbeGapMs = 10 * MINUTE,
  bulkJoins = true, // readerJoins akkaunti qidiruvdan topilgan nomzodlarga a'zo bo'lib, o'zi tekshiradi
  probeBackfillMs = 3 * HOUR,
  requireContact = true, // probe: faqat aloqasi bor yuk e'lonlari sanaladi (probe.js judgeProbe; .env REQUIRE_CONTACT)
  // Qo'shimcha akkaunt (accounts.js, 2026-11-13) faqat o'ziga biriktirilgan yopiq guruhlarni o'qiydi: foydalanuvchi
  // qo'shgan guruhlarni tekshirish (probe) va a'zo bo'lish navbati (joins) — faqat asosiy akkauntda
  probe = true,
  // Qaysi foydalanuvchi qo'shgan guruhlarni shu akkaunt tekshiradi: undefined — hammasini (eski chaqiruvlar, testlar);
  // null — asosiy o'qiydiganlarni (ochiq guruhlar); nom — shu akkauntga biriktirilgan yopiq guruhlarni (2026-11-13)
  probeAccount = undefined,
  joins = true,
  // Akkaunt guruhlarini avtomatik tekshirish (2026-11-13): scan — shu akkaunt nomi (accounts.js beradi; null — o'chiq).
  // Har scanGapMs da bitta hali manba bo'lmagan guruh shu akkaunt bilan «➕ Guruh qo'shish» tekshiruvidan (judgeProbe)
  // o'tadi; o'tgani — sinovga. scanExclude — o'zimizning kanal/guruhlar (.env CHANNEL_ID, REQUIRED_CHATS)
  scan = null,
  scanGapMs = 30_000,
  scanWaitMs = 0, // Auto scan oldidan guruhlar ro'yxati yangilanishini shuncha kutadi (accounts.js beradi — u ro'yxatni yangilaydi)
  scanExclude = [],
  // Tasdiqlangan guruhga qo'shilish (2026-11-20): shu akkaunt nomi (accounts.js beradi — .env TG_READERS dagilar); null — o'chiq
  shareAccount = null, // shu akkaunt nomi — e'lonlarni tashqi guruhlarga tarqatuvchi bo'lsa ishlaydi (store shares.js)
  readerJoins = null,
  // Hech bir o'quvchi a'zo bo'lmagan guruhga ham shu akkaunt qo'shiladi (accounts.js: TG_READERS dagi asosiy bo'lmaganlar;
  // asosiy 500 ta guruh chegarasiga yaqin). readers — TG_READERS ro'yxati
  coverJoins = false,
  readers = [],
  // Har aylanish boshida chaqiriladi (accounts.js: guruhlar ro'yxatini vaqti-vaqti bilan yangilash). Xatosi — o'zida
  tick = null,
  emptyText = "Kuzatiladigan guruh yo'q: boshqaruv markazining «Manbalar» bo'limidan qo'shing.",
  gapMs = 2_000,
  // Bir vaqtda nechta guruh o'qiladi (2026-11-19, tezlik: bitta so'rov Telegram'dan 2–3 s javob kutadi — ketma-ket
  // o'qishda daqiqasiga ~18 ta so'rovdan oshmasdi). 1 — avvalgidek ketma-ket (testlar)
  pollParallel = 1,
  fastNew = false,
  backfill = 0,
  log = console.log,
  signal,
  pollTimeoutMs = 90_000,
  deadAfterMs = 5 * MINUTE,
  now = Date.now,
  sleep: sleepFn,
}) {
  const sleep = sleepFn ?? ((ms) => wait(ms, undefined, { signal }).catch(() => {}));
  const current = typeof sources === "function" ? sources : () => sources;
  const timeoutText = `${pollTimeoutMs / 1000} s ichida javob kelmadi`;
  const call = (promise) => withTimeout(promise, pollTimeoutMs, timeoutText);
  const errorText = (error) => error?.errorMessage ?? error?.message ?? String(error);
  const IDLE_MS = 5_000; // hech narsa so'ralmayotganda ham ro'yxat va to'xtatish buyrug'i shuncha vaqtda bir tekshiriladi

  // --- Telegram'ga so'rovlar sur'ati ---
  let lastRequestAt = -Infinity;
  let pauseUntil = -Infinity; // FLOOD_WAIT: Telegram aytgan vaqtgacha hech narsa so'ralmaydi
  let slowUntil = -Infinity; // FLOOD_WAIT'dan keyin 1 soat so'rovlar ikki barobar kam
  let requests = 0;
  const timings = { poll: [], tops: [] }; // so'rovlarga javob vaqti (ms) — hisobot qatorida (report)
  // Navbatli: parallel o'qishda ham (pollParallel) so'rovlar orasida kamida gapMs
  let paceChain = Promise.resolve();
  function pace() {
    const turn = paceChain.then(async () => {
      const waitMs = Math.max(lastRequestAt + gapMs, pauseUntil) - now();
      if (waitMs > 0) await sleep(waitMs);
      lastRequestAt = now();
      requests++;
    });
    paceChain = turn.catch(() => {});
    return turn;
  }
  // → false (FLOOD emas) | "resolve" (faqat manzil so'rash cheklangan — boshqa so'rovlar davom etadi) | true (hammasi to'xtaydi)
  let resolveUntil = -Infinity;
  function handleFlood(error) {
    const seconds = floodSeconds(error);
    if (seconds == null) return false;
    if (error?.resolveFlood) {
      const until = now() + seconds * 1000;
      if (until - resolveUntil > MINUTE) {
        log(`Telegram guruh manzilini so'rashni chekladi (FLOOD_WAIT ${seconds} s): a'zo bo'lmagan guruhlar ${durationText(seconds * 1000)} dan keyin o'qiladi, qolganlari davom etadi`);
      }
      resolveUntil = until;
      return "resolve";
    }
    pauseUntil = now() + seconds * 1000;
    slowUntil = now() + HOUR;
    ratesAt = -Infinity; // oraliqlar qayta hisoblansin
    log(`Telegram «sekinroq» dedi (FLOOD_WAIT ${seconds} s): shuncha kutiladi, keyingi 1 soat so'rovlar ikki barobar kam`);
    return true;
  }

  // --- Qo'riqchi ---
  let failingSince = null;
  let failures = 0;
  const ok = () => {
    failingSince = null;
    failures = 0;
  };
  function failed() {
    failingSince ??= now();
    failures++;
    if (failures >= 3 && now() - failingSince >= deadAfterMs) {
      throw new StalledError(`Telegram bilan aloqa uzildi: ${Math.round(deadAfterMs / MINUTE)} daqiqa ichida birorta guruh o'qilmadi — collector qayta ishga tushadi`);
    }
  }

  // --- Guruhlar holati ---
  const state = new Map(); // nomi → { lastPoll, errors, retryAt }
  const stateOf = (label) => {
    if (!state.has(label)) state.set(label, { lastPoll: -Infinity, errors: 0, retryAt: -Infinity });
    return state.get(label);
  };
  let active = new Set(); // hozir kuzatilayotganlar (o'chirilgan guruhning jonli xabari olinmaydi)
  let rates = new Map();
  let intervals = new Map();
  let ratesAt = -Infinity;
  let ratesKey = "";
  const saved = new Map(); // bazaga yozilgan navbat (o'zgarmasa qayta yozilmaydi)

  function refreshRates(list) {
    ratesAt = now();
    const labels = list.map(sourceLabel);
    ratesKey = labels.join(",");
    const createdAt = new Map((store.listSources?.() ?? []).map((s) => [s.name, s.createdAt]));
    rates = activityRates(labels, { activity: store.sourceActivity?.() ?? {}, createdAt, time: now() });
    const budget = budgetPerMin * (now() < slowUntil ? 0.5 : 1);
    intervals = pollIntervals(rates, { budgetPerMin: budget, minMs, maxMs, defaultMs: intervalMs });
  }

  // --- A'zolik va «yangisi bormi» ---
  const joined = new Set();
  let membershipAt = -Infinity;
  let membershipKnown = false;
  const tops = new Map(); // nomi → { top, at }: Telegram aytgan oxirgi xabar raqami
  let topsAt = -Infinity;
  let topsBrokenUntil = -Infinity;
  let topsAll = reader.tops ? null : false; // a'zo bo'lmagan guruhlar uchun ham ishlaydimi; null — hali sinalmagan
  const covered = (label) => {
    const entry = tops.get(label);
    return entry != null && now() - entry.at <= Math.max(3 * topsMs, MINUTE);
  };

  // Kim a'zo: o'zgarsa — logga, holati — bazaga (boshqaruv markazining «Manbalar» bo'limi ko'rsatadi)
  async function checkMembership(list) {
    membershipAt = now();
    let map;
    await pace();
    try {
      map = await call(reader.membership(list));
    } catch (error) {
      if (!handleFlood(error)) log(`A'zolikni tekshirib bo'lmadi — ${errorText(error)}`);
      return;
    }
    ok();
    let changed = false;
    // So'rov yuborilgan guruh admini tasdiqlagan bo'lsa — endi a'zo: holati va bildirishnomasi
    const requested = new Set((store.listSources?.() ?? []).filter((s) => s.joinState === "requested").map((s) => s.name));
    const approved = [];
    for (const source of list) {
      const label = sourceLabel(source);
      const isJoined = map.get(source.value) === true;
      store.setSourceMembership?.(label, isJoined);
      if (isJoined && requested.has(label)) {
        store.setJoinState(label, "joined");
        approved.push(source);
      }
      if (isJoined === joined.has(label)) continue;
      changed = true;
      if (isJoined) joined.add(label);
      else joined.delete(label);
      if (membershipKnown) log(isJoined ? `${label}: akkaunt guruhga qo'shilgan — endi yangisi bo'lsa darhol o'qiladi` : `${label}: akkaunt guruhda yo'q — o'z navbati bilan so'raladi`);
    }
    if (!membershipKnown || changed) {
      const names = list.map(sourceLabel).filter((label) => joined.has(label));
      log(names.length ? `A'zo guruhlar (yangisi bo'lsa darhol o'qiladi): ${names.join(", ")}` : "Akkaunt kuzatilayotgan guruhlarning hech biriga a'zo emas");
    }
    membershipKnown = true;
    for (const source of approved) {
      const muted = await mute(source);
      log(`${sourceLabel(source)}: guruh admini a'zolik so'rovini tasdiqladi${muted ? ", bildirishnomasi o'chirildi" : ""}`);
    }
  }

  // --- A'zo bo'lish navbati (2026-11-09, «sekin qo'sh») ---
  // Boshqaruv markazida «A'zo bo'lish» bosilgan guruhlar (join_state = wanted) — joinGapMs (5 daq) da bittadan va
  // 24 soatda joinsPerDay (15) tadan ko'p emas: bir kunda ko'p guruhga qo'shilish Telegram'ga spam-akkauntdek ko'rinadi.
  // Eng faol guruh birinchi (foydasi ko'proq). Qo'shilgach — bildirishnomasi o'chiriladi (arxivga solinmaydi — u shunday tanladi).
  let nextJoinAt = now() + MINUTE;
  let joinsStopped = false; // akkaunt guruhlar limitiga yetdi — shu ishga tushishda boshqa urinilmaydi
  let limitNoticeAt = -Infinity;

  // → true (o'chirildi) / false
  async function mute(source) {
    if (!reader.mute) return false;
    await pace();
    try {
      await call(reader.mute(source));
      return true;
    } catch (error) {
      if (!handleFlood(error)) log(`${sourceLabel(source)}: bildirishnomani o'chirib bo'lmadi — ${errorText(error)}`);
      return false;
    }
  }

  async function joinNext(list) {
    nextJoinAt = now() + joinGapMs;
    const rows = (store.listSources?.() ?? []).filter((s) => s.joinState === "wanted");
    if (!rows.length) return;
    const byLabel = new Map(list.map((s) => [sourceLabel(s), s]));
    const todo = [];
    for (const row of rows) {
      if (joined.has(row.name)) store.setJoinState(row.name, "joined"); // o'zi qo'shilib bo'lgan — so'rov kerak emas
      else if (byLabel.has(row.name)) todo.push(byLabel.get(row.name)); // o'chirilgan manba yoqilguncha kutadi
    }
    if (!todo.length) return;
    if (store.joinsSince(now() - DAY) >= joinsPerDay) {
      if (now() - limitNoticeAt >= 6 * HOUR) {
        limitNoticeAt = now();
        log(`A'zo bo'lish: 24 soatda ${joinsPerDay} ta limit tugadi — navbatdagi ${todo.length} tasi keyinroq`);
      }
      nextJoinAt = now() + 30 * MINUTE;
      return;
    }
    todo.sort((a, b) => (rates.get(sourceLabel(b)) ?? 0) - (rates.get(sourceLabel(a)) ?? 0));
    const source = todo[0];
    const label = sourceLabel(source);
    const tail = todo.length > 1 ? `; navbatda yana ${todo.length - 1} ta, keyingisi ${durationText(joinGapMs)} dan keyin` : "";
    await pace();
    let result;
    try {
      result = await call(reader.join(source));
      ok();
    } catch (error) {
      const seconds = floodSeconds(error);
      if (seconds != null) {
        nextJoinAt = now() + seconds * 1000 + joinGapMs;
        log(`A'zo bo'lish: Telegram vaqtincha chekladi (FLOOD_WAIT ${seconds} s) — keyingisi ${durationText(nextJoinAt - now())} dan keyin`);
        return;
      }
      const code = errorText(error);
      if (/CHANNELS_TOO_MUCH/.test(code)) {
        joinsStopped = true;
        store.setJoinState(label, "error", { error: "Akkaunt guruhlar limitiga yetgan (500 ta, Premium'da 1000)" });
        log("A'zo bo'lish to'xtadi: akkaunt guruhlar limitiga yetgan (CHANNELS_TOO_MUCH)");
        return;
      }
      store.setJoinState(label, "error", { error: code });
      log(`${label}: a'zo bo'lib bo'lmadi — ${code}${tail}`);
      return;
    }
    store.setJoinState(label, result);
    if (result === "requested") {
      log(`${label}: guruhda a'zolikni admin tasdiqlaydi — so'rov yuborildi${tail}`);
      return;
    }
    joined.add(label);
    store.setSourceMembership?.(label, true);
    const muted = await mute(source);
    log(`${label}: akkaunt guruhga qo'shildi${muted ? ", bildirishnomasi o'chirildi" : ""}${tail}`);
  }

  // --- Tasdiqlangan guruhga qo'shilish (2026-11-20, Azimjon: «haydovchi guruh qo'shish qilinganida o'sha guruh tasdiqlansa
  // anashu asosiy accountlarni qo'shib qo'y o'sha guruhga. shunday qilib baribir a'zo qilib o'zi keladi») ---
  // Foydalanuvchi qo'shgan / Auto scan topgan ochiq guruh 24 soatlik sinovdan o'tdi (check_state ok) — .env TG_READERS dagi
  // har akkaunt unga bir marta qo'shiladi (store readerJoinCandidates; reader_joins jadvali). A'zo bo'lgach accounts.js
  // accountSources uni a'zo akkauntga beradi: yangi xabari «yangisi bormi» so'rovida keladi, manzil so'ralmaydi.
  // «A'zo bo'lish» navbati bilan bir xil ehtiyot: joinGapMs (5 daq) da bittadan, 24 soatda joinsPerDay (15) tadan ko'p emas
  // Egasi nomzod guruhga O'ZI a'zo bo'lgan (qo'lda): a'zo bo'lish so'rovi ham, kunlik limit ham kerak emas — akkaunt
  // uni darhol o'qib baholaydi (bulkProbe). 20 soniyada bittadan; navbat bo'sh bo'lmasa, guruhlar ro'yxati har 2 daqiqada
  // yangilanadi (yangi qo'shilgani ko'rinsin). → true (bittasi tekshirildi)
  let nextMemberProbeAt = now() + MINUTE;
  let memberRefreshAt = -Infinity;
  async function memberProbeNext() {
    nextMemberProbeAt = now() + 20_000;
    if (!store.claimMemberProbe || now() < pauseUntil) return false;
    const row = store.claimMemberProbe(readerJoins);
    if (!row) {
      if (store.bulkProbesWaiting?.() > 0 && now() - memberRefreshAt >= 2 * MINUTE) {
        memberRefreshAt = now();
        store.requestDialogsRefresh?.();
      }
      return false;
    }
    const source = { kind: "username", value: row.name.replace(/^@/, "") };
    await pace();
    if (signal?.aborted) return false;
    const muted = await mute(source).catch(() => false);
    await bulkProbe(row, source, "member", muted);
    return true;
  }

  let nextReaderJoinAt = Math.max(now() + 2 * MINUTE, store.sharePausedUntil?.(readerJoins) ?? 0); // spam cheklovida qo'shilmaydi ham
  async function readerJoinNext() {
    nextReaderJoinAt = now() + joinGapMs;
    if (!store.readerJoinCandidates || !reader.join || joinsStopped || now() < pauseUntil) return;
    if (store.readerJoinsSince(readerJoins, now() - DAY) >= joinsPerDay) {
      nextReaderJoinAt = now() + 30 * MINUTE;
      return;
    }
    // Tarqatuvchi akkaunt: avval e'lon yoziladigan guruhlar, juda sekin (store claimShareJoin); ular tugaguncha boshqasiga yo'q
    const share = store.claimShareJoin?.(readerJoins) ?? null;
    if (share?.wait) return;
    // Avval tasdiqlangan yangi guruh (hamma o'quvchi qo'shiladi), keyin — hech kim a'zo bo'lmagan guruh (bittasi qo'shiladi)
    const [approved] = share ? [] : store.readerJoinCandidates(readerJoins, { limit: 1 });
    let row = share ?? approved ?? (coverJoins && store.claimUncoveredJoin ? store.claimUncoveredJoin(readerJoins, readers) : null);
    // Keyin — yukni bo'lishish: shu akkaunt hali a'zo bo'lmagan eng gavjum guruh (store claimBalanceJoin). Asosiy akkaunt
    // qo'shilmaydi (u 500 guruh chegarasiga yaqin — coverJoins bilan bir qoida)
    const balance = !row && coverJoins && store.claimBalanceJoin ? store.claimBalanceJoin(readerJoins) : null;
    row ??= balance;
    // Oxirida — qidiruvdan topilgan nomzod (store claimBulkProbe): a'zo bo'ladi va shu zahoti o'zi tekshiradi
    const bulk = !row && bulkJoins && store.claimBulkProbe ? store.claimBulkProbe(readerJoins) : null;
    row ??= bulk;
    if (!row) return;
    const source = { kind: "username", value: row.name.replace(/^@/, "") };
    await pace();
    if (signal?.aborted) return store.releaseReaderJoin?.(row.name, readerJoins);
    try {
      const result = await call(reader.join(source));
      ok();
      store.finishReaderJoin(row.name, readerJoins, { state: result === "requested" ? "requested" : "joined" });
      store.requestDialogsRefresh?.(); // a'zolik tg_dialogs ga tushsin — guruh shu akkauntga o'tadi
      if (share && result !== "requested") store.rescanShareTarget(readerJoins, row.name); // endi yoza oladimi — darhol tekshirilsin
      const muted = result === "requested" ? false : await mute(source);
      if (bulk) return await bulkProbe(row, source, result, muted);
      log(`${row.name}: ${share ? "e'lon tarqatish uchun" : approved ? "tasdiqlangan guruh" : balance ? `gavjum guruh (soatiga ~${balance.perHour} xabar) — yukni bo'lishish uchun` : "hech bir o'quvchi a'zo emas edi"} — akkaunt ${result === "requested" ? "a'zolik so'rovini yubordi (admin tasdiqlaydi)" : `qo'shildi${muted ? ", bildirishnomasi o'chirildi" : ""}`}`);
    } catch (error) {
      const seconds = floodSeconds(error);
      if (seconds != null) {
        nextReaderJoinAt = now() + seconds * 1000 + joinGapMs;
        store.releaseReaderJoin?.(row.name, readerJoins);
        log(`Guruhga qo'shilish: Telegram vaqtincha chekladi (FLOOD_WAIT ${seconds} s)`);
        return;
      }
      const code = errorText(error);
      if (/CHANNELS_TOO_MUCH/.test(code)) joinsStopped = true;
      // Akkaunt guruhlar chegarasiga yetgan — nomzod aybdor emas: boshqa akkaunt oladi
      if (bulk && joinsStopped) {
        store.releaseReaderJoin?.(row.name, readerJoins);
        log(`Guruhga qo'shilish: akkaunt guruhlar chegarasiga yetdi (${code}) — nomzodlarni boshqa akkauntlar oladi`);
        return;
      }
      store.finishReaderJoin(row.name, readerJoins, { state: "error", error: code });
      if (bulk) store.finishProbe(row.name, { ok: false, note: `Guruhga a'zo bo'lib bo'lmadi (${code})`, stats: { error: code } });
      log(`${row.name}: guruhga qo'shilib bo'lmadi — ${code}`);
    }
  }

  // Qidiruvdan topilgan nomzod: akkaunt a'zo bo'ldi — oxirgi xabarlarini o'zi o'qib baholaydi (probeNext bilan bir xil
  // baho va natija: o'tsa — 24 soatlik sinov, oxirgi 3 soat navbatga). A'zolikni admin tasdiqlaydigan guruh — rad
  // (a'zo bo'lmasdan o'qish asosiy akkauntga tushardi)
  async function bulkProbe(row, source, result, muted) {
    if (result === "requested") {
      store.finishProbe(row.name, { ok: false, note: "Guruhda a'zolikni admin tasdiqlaydi — so'rov yuborildi", stats: { error: "INVITE_REQUEST_SENT" } });
      log(`${row.name}: qidiruvdan topilgan guruh — a'zolikni admin tasdiqlaydi, rad etildi`);
      return;
    }
    try {
      const messages = await call(reader.since(source, 0, PROBE.limit));
      const verdict = judgeProbe(messages, { now: now(), title: row.title ?? "", requireContact });
      let queued = 0;
      if (verdict.ok) {
        for (const message of messages) {
          if (message.date * 1000 < now() - probeBackfillMs) continue;
          const added = addMessage(source, message, store, { via: "poll", media: reader.media });
          if (added && added !== "short" && added.status === "new") queued++;
        }
        store.setCursor(sourceLabel(source), Math.max(...messages.map((m) => m.id)));
      }
      store.finishProbe(row.name, { ok: verdict.ok, note: verdict.note, stats: { ...verdict.stats, queued } });
      ok();
      log(`${row.name}: qidiruvdan topilgan guruh — ${result === "member" ? "akkaunt allaqachon a'zo (qo'lda qo'shilgan)" : "akkaunt a'zo bo'ldi"}${muted ? ", bildirishnomasi o'chirildi" : ""}; ${verdict.ok ? "sinovga olindi" : "rad etildi"} — ${verdict.note}`);
    } catch (error) {
      handleFlood(error); // Telegram «kuting» desa — to'xtab turadi; nomzod rad bo'lib ko'rinadi (qayta qo'shsa bo'ladi)
      store.finishProbe(row.name, { ok: false, note: `Guruhni o'qib bo'lmadi (${errorText(error)})`, stats: { error: errorText(error) } });
      log(`${row.name}: qidiruvdan topilgan guruhni o'qib bo'lmadi — ${errorText(error)}`);
    }
  }

  // --- E'lonlarni tashqi guruhlarga tarqatish (store shares.js; 2026-12-05) ---
  // Boshqaruv markazida belgilangan akkaunt shu bo'lsa: (1) yangi qo'shilgan / eskirgan guruhni tekshiradi (yoza oladimi,
  // sekin rejim) — 20 soniyada bittadan; (2) navbatdagi vaqti kelgan e'lonni yuboradi — store o'zi oraliqlarni saqlaydi
  // (guruh oralig'i, ikki yuborish orasi, sutkalik chegara). Telegram «kuting» desa — o'sha guruh kutadi, boshqalari davom etadi
  const SHARE_FORBIDDEN = /CHAT_WRITE_FORBIDDEN|USER_BANNED_IN_CHANNEL|CHAT_ADMIN_REQUIRED|CHANNEL_PRIVATE|CHAT_RESTRICTED|CHAT_SEND_PLAIN_FORBIDDEN|USER_NOT_PARTICIPANT|CHAT_GUEST_SEND_FORBIDDEN|PEER_ID_INVALID|CHANNEL_INVALID/;
  let nextShareAt = -Infinity;
  let nextShareScanAt = -Infinity;
  // Telegram akkauntni «spam» deb cheklagan. Tarqatuvchi akkauntimiz AVTOMATIK pauza qilinmaydi (2026-12-24, Azimjon: «avtomatik
  // pauzani olib tashla, men yoqsam bo'ldi ishlasin») — o'sha guruh o'tkazib yuboriladi, keyingisi davom etadi; faqat yangi
  // guruhlarga qo'shilish bir sutka kutadi. Foydalanuvchining o'z akkaunti esa avvalgidek bir sutka to'xtaydi
  const SHARE_SPAM = /PEER_FLOOD|USER_RESTRICTED|FROZEN/;
  // Spam cheklovi guruhlarda PEER_FLOOD emas, USER_BANNED_IN_CHANNEL bo'lib ham keladi (2026-12-24 hodisasi: reklama paytida 8 ta
  // guruh ketma-ket shunday dedi, @SpamBot — 3 kunlik cheklov). Bitta guruh — o'sha guruhning taqiqi; 10 daqiqada 3 xil guruh — akkaunt
  const bannedIn = new Map(); // guruh → vaqt
  const bannedEverywhere = (code, target) => {
    if (!/USER_BANNED_IN_CHANNEL/.test(code)) return false;
    bannedIn.set(target, now());
    for (const [name, at] of bannedIn) if (now() - at > 10 * MINUTE) bannedIn.delete(name);
    return bannedIn.size >= 3;
  };
  const oursNow = () => Boolean(store.shareSettings?.().accounts.includes(shareAccount));
  async function shareStep() {
    if (!shareAccount || !reader.sendText || !store.nextShare || now() < pauseUntil) return;
    if (reader.chatInfo && now() >= nextShareScanAt) {
      const name = store.shareTargetToScan(shareAccount);
      nextShareScanAt = now() + (name ? 20_000 : MINUTE);
      if (name) {
        await pace();
        if (signal?.aborted) return;
        try {
          const info = await call(reader.chatInfo(normalizeSource(name)));
          ok();
          store.saveShareScan(shareAccount, name, info);
          log(`Tarqatish: ${name} tekshirildi — ${info.canSend ? `yozsa bo'ladi${info.slowSec ? `, sekin rejim ${info.slowSec} s` : ""}` : `yozib bo'lmaydi (${info.note})`}`);
        } catch (error) {
          if (handleFlood(error)) return;
          store.saveShareScan(shareAccount, name, { canSend: false, note: `tekshirib bo'lmadi: ${errorText(error)}` });
          log(`Tarqatish: ${name} ni tekshirib bo'lmadi — ${errorText(error)}`);
        }
      }
    }
    if (now() < nextShareAt) return;
    nextShareAt = now() + 1_000; // oraliqlarni (5 s va h.k.) store o'zi saqlaydi
    // Avval — o'chirish (yuk egasi to'xtatdi): yuborishdan muhimroq, yopilgan yukka qo'ng'iroq bo'lmasin
    const removal = reader.deleteMessage && store.nextShareRemoval ? store.nextShareRemoval(shareAccount) : null;
    if (removal) {
      await pace();
      if (signal?.aborted) return;
      try {
        await call(reader.deleteMessage(normalizeSource(removal.target), removal.messageId));
        ok();
        store.finishShareRemoval(removal.id, true);
        log(`Tarqatish: ${removal.target} dan xabar o'chirildi (yuk egasi to'xtatdi)`);
      } catch (error) {
        if (handleFlood(error)) return;
        store.finishShareRemoval(removal.id, false);
        log(`Tarqatish: ${removal.target} dan xabarni o'chirib bo'lmadi — ${errorText(error)}`);
      }
      nextShareAt = now() + 2_000;
      return;
    }
    const hourly = store.planHourlyAd?.(shareAccount, hourlyAdPhones);
    if (hourly) log(`Soatlik e'lon: #${hourly.postId} (${hourly.source}) → ${hourly.groups} ta guruhga navbatga qo'yildi`);
    const job = store.nextShare(shareAccount);
    if (!job) return shareCheck();
    // pace() siz: yozishning o'z oralig'i bor; guruhlarni o'qish navbatini kutsa, 20 ta guruh 2 daqiqaga sig'maydi
    lastRequestAt = now();
    requests++;
    try {
      const messageId = await call(reader.sendText(normalizeSource(job.target), job.text));
      ok();
      store.finishShare(job.id, { ok: true, messageId });
      log(`Tarqatish: e'lon #${job.postId} → ${job.target}`);
    } catch (error) {
      const code = errorText(error);
      const seconds = floodSeconds(error) ?? (Number(/SLOWMODE_WAIT_(\d+)/.exec(code)?.[1]) || null);
      if (/SLOWMODE_WAIT/.test(code) && seconds) {
        store.finishShare(job.id, { retryAfterSec: seconds, error: `sekin rejim: ${seconds} s kutish` });
      } else if (seconds != null) {
        store.finishShare(job.id, { retryAfterSec: seconds, error: `Telegram chekladi: ${seconds} s` });
        handleFlood(error);
      } else if (SHARE_SPAM.test(code) || bannedEverywhere(code, job.target)) {
        store.finishShare(job.id, { error: code });
        const until = now() + DAY;
        nextReaderJoinAt = Math.max(nextReaderJoinAt, until);
        if (!oursNow()) {
          store.pauseShares?.(shareAccount, until);
          log(`⛔ Tarqatish to'xtatildi (24 soat): Telegram akkauntni spam deb chekladi — ${code}`);
        }
      } else if (/USER_BANNED_IN_CHANNEL/.test(code) && oursNow()) {
        // Akkaunt cheklovi ham shu xato bilan keladi: guruh «yozib bo'lmaydi» deb belgilansa, ro'yxat bir soatda bo'shab qolardi
        store.finishShare(job.id, { error: code });
      } else if (SHARE_FORBIDDEN.test(code)) {
        store.finishShare(job.id, { forbid: true, error: code });
      } else {
        store.finishShare(job.id, { error: code });
      }
      log(`Tarqatish: ${job.target} ga yuborilmadi — ${code}`);
    }
  }

  // Yozilgan xabar joyidami: admin boti o'chirgan bo'lsa — sababi uning javobidan (shareCheck.js); guruh ro'yxatdan chiqadi
  async function shareCheck() {
    const job = reader.checkMessage && store.nextShareCheck ? store.nextShareCheck(shareAccount) : null;
    if (!job) return;
    await pace();
    if (signal?.aborted) return;
    try {
      const { alive, reply } = await call(reader.checkMessage(normalizeSource(job.target), job.messageId));
      ok();
      const reason = alive ? null : removalReason(reply);
      const { disabled } = store.finishShareCheck(job.id, { alive, reason });
      if (!alive) log(`Tarqatish: ${job.target} xabarimizni o'chirdi — ${reason ?? "sababi noma'lum"}${disabled ? "; guruh ro'yxatdan chiqarildi" : ""}${reply ? ` (bot javobi: ${reply.slice(0, 120).replace(/\s+/g, " ")})` : ""}`);
    } catch (error) {
      if (handleFlood(error)) return;
      store.finishShareCheck(job.id, { alive: null });
      log(`Tarqatish: ${job.target} dagi xabarni tekshirib bo'lmadi — ${errorText(error)}`);
    }
  }

  // --- Foydalanuvchi qo'shgan guruh (probe.js; bot havolani qabul qilib, «probe» holatida qo'ygan) ---
  // Oxirgi 50 ta xabar BITTA so'rov bilan o'qiladi va baholanadi: yuk e'lonlari bor — sinov boshlanadi (manba yoqiladi,
  // oxirgi probeBackfillMs (3 soat — bot shundan eskisini baribir tashlaydi) dagi xabarlari darhol navbatga: qo'shgan odam
  // mos yuklarni kutib o'tirmaydi), yo'q — rad etiladi. Natijani bot qo'shgan odamga yozadi.
  // Har probeGapMs (30 s) da ko'pi bilan bitta: guruh nomini aniqlash (resolveUsername) Telegram'da qattiq cheklangan.
  // Telegram «bunday guruh yo'q» desa — darhol rad; boshqa xato — 1, 2 daqiqadan keyin qayta, uchinchisida rad.
  const probeTries = new Map(); // nomi → { tries, retryAt }
  // Oxirgi 24 soatdagi ommaviy nomzod tekshiruvlari vaqtlari (eskisidan yangisiga)
  const bulkProbeTimes = () => {
    try {
      const list = JSON.parse(store.getSetting?.("bulk_probes") ?? "[]");
      return Array.isArray(list) ? list.filter((t) => Number.isFinite(t) && t > now() - DAY && t <= now()) : [];
    } catch {
      return [];
    }
  };
  let nextProbeAt = -Infinity;
  async function probeNext() {
    if (!probe || !store.sourcesToProbe || !reader.since || now() < nextProbeAt || now() < pauseUntil) return;
    const bulkTimes = bulkProbeTimes();
    const bulkOpen = bulkTimes.length < bulkProbesPerDay && now() - (bulkTimes.at(-1) ?? -Infinity) >= bulkProbeGapMs;
    const row = store
      .sourcesToProbe({ limit: 20, ...(probeAccount === undefined ? {} : { account: probeAccount }) })
      .find((r) => now() >= (probeTries.get(r.name)?.retryAt ?? -Infinity) && (bulkOpen || !isBulkSource(r)));
    if (!row) return;
    nextProbeAt = now() + probeGapMs;
    // Har urinish sanaladi (qayta urinish ham — u ham manzil so'raydi)
    if (isBulkSource(row)) store.setSetting?.("bulk_probes", JSON.stringify([...bulkTimes, now()]));
    // Yopiq guruh (2026-11-13) — raqamli id, shu akkauntning dialoglaridan o'qiladi
    const source = /^-?\d+$/.test(row.name) ? { kind: "id", value: row.name } : { kind: "username", value: row.name.replace(/^@/, "") };
    const label = sourceLabel(source);
    await pace();
    if (signal?.aborted) return;
    try {
      // Yopiq guruh — o'z bahosi (probe.js judgeClosed: 100 xabar, gap orasidagi e'lon ham, nomi ham); o'tsa — sinovsiz
      const closed = source.kind === "id";
      const messages = await call(reader.since(source, 0, closed ? CLOSED_PROBE.limit : PROBE.limit));
      const verdict = closed
        ? judgeClosed(messages, { now: now(), title: row.title ?? "", channel: row.chat_type === "channel" || row.chatType === "channel" })
        : judgeProbe(messages, { now: now(), title: row.title ?? "", requireContact });
      let queued = 0;
      if (verdict.ok) {
        for (const message of messages) {
          if (message.date * 1000 < now() - probeBackfillMs) continue;
          const result = addMessage(source, message, store, { via: "poll", media: reader.media });
          if (result && result !== "short" && result.status === "new") queued++;
        }
        store.setCursor(label, Math.max(...messages.map((m) => m.id)));
      }
      store.finishProbe(label, { ok: verdict.ok, note: verdict.note, stats: { ...verdict.stats, queued } });
      probeTries.delete(label);
      ok();
      const tail = queued ? `; oxirgi ${Math.round(probeBackfillMs / HOUR)} soatdagi ${queued} ta e'lon navbatga qo'yildi` : "";
      const outcome = closed ? (verdict.ok ? "yopiq guruh — darhol qo'shildi" : "yopiq guruh — e'lon kam, baribir kuzatiladi") : verdict.ok ? "sinovga olindi" : "rad etildi";
      log(`${label}: foydalanuvchi qo'shgan guruh ${outcome} — ${verdict.note}${tail}`);
    } catch (error) {
      if (handleFlood(error)) return;
      const tries = (probeTries.get(label)?.tries ?? 0) + 1;
      const missing = MISSING_ERROR.test(errorText(error));
      if (missing || tries >= 3) {
        const note = missing ? "Bunday ochiq guruh yoki kanal topilmadi (yopiq bo'lishi mumkin)" : `Guruhni o'qib bo'lmadi (${errorText(error)})`;
        store.finishProbe(label, { ok: false, note, stats: { error: errorText(error) } });
        probeTries.delete(label);
        log(`${label}: foydalanuvchi qo'shgan guruh rad etildi — ${note}`);
        return;
      }
      const backoff = MINUTE * 2 ** (tries - 1);
      probeTries.set(label, { tries, retryAt: now() + backoff });
      log(`${label}: foydalanuvchi qo'shgan guruhni o'qib bo'lmadi — ${errorText(error)} (${durationText(backoff)} dan keyin qayta)`);
    }
  }

  // --- Akkaunt guruhlarini tekshirish «🔎 Auto scan» (store dialogsToScan; Azimjon: «"+ Guruh qo'shish" dagi tekshirish
  // algoritmidek», faqat boshqaruv markazida bosilganda, egasiga xabarsiz) — probeNext bilan bir xil baho (judgeProbe:
  // oxirgi 50 xabar, ≥ 3 aloqali yuk e'loni, 7 kundan jim emas), keyin o'sha 24 soatlik sinov (bot reviewTrial).
  // Guruh shu akkauntning o'zi bilan o'qiladi (yopig'i ham): id bo'yicha — telegram.js dialoglar keshidan,
  // resolveUsername so'ralmaydi. Ochiq guruh manbaga @username bilan (asosiy akkaunt a'zo bo'lmasdan o'qiydi),
  // yopig'i — id va shu akkaunt bilan qo'shiladi. Navbat tugaganda so'rov o'chadi (finishAccountScan).
  let nextScanAt = -Infinity;
  let scanBatch = { checked: 0, passed: 0 };
  async function scanNext() {
    if (!scan || !store.dialogsToScan || !reader.since || now() < nextScanAt || now() < pauseUntil) return;
    const me = store.listTgAccounts().find((a) => a.name === scan);
    const since = me?.scanRequestedAt ?? null;
    if (since == null) {
      nextScanAt = now() + 15_000; // so'rov yo'q — bazaga 15 soniyada bir qaraladi
      return;
    }
    // Avval guruhlar ro'yxati yangilansin (requestAccountScan so'radi; accounts.js tick ≤ 1 daqiqada oladi) — akkaunt
    // yaqinda qo'shilgan guruhlar ham tekshirilsin. Ro'yxat olinmasa ham scanWaitMs (3 daqiqa) dan keyin eskisi bilan
    if (store.dialogsRefreshRequest && (me.dialogsAt ?? -Infinity) < since && now() - since < scanWaitMs) {
      nextScanAt = now() + 5_000;
      return;
    }
    const [dialog] = store.dialogsToScan(scan, { limit: 1, since, exclude: scanExclude });
    if (!dialog) {
      // Qolganlari — faqat o'zimizning kanal/guruhlar (scanExclude): «navbatda» bo'lib ko'rinib turmasin
      for (const d of store.dialogsToScan(scan, { limit: 1000, since })) {
        store.finishDialogScan(d.peerId, { account: scan, state: "skipped", note: "O'zimizning kanal yoki guruh" });
      }
      store.finishAccountScan(scan);
      const summary = store.dialogScanSummary(scan);
      log(
        `Auto scan tugadi: shu safar ${scanBatch.passed} ta yuk guruhi topildi; jami ${summary.trial + summary.ok} ta yuk guruhi kuzatuvda`,
      );
      scanBatch = { checked: 0, passed: 0 };
      return;
    }
    nextScanAt = now() + scanGapMs;
    const peer = { kind: "id", value: dialog.peerId };
    const where = `«${dialog.title || dialog.peerId}»`;
    await pace();
    if (signal?.aborted) return;
    try {
      // Yopiq (username'siz) — judgeClosed, o'tsa sinovsiz doimiy; ochig'i — avvalgidek judgeProbe + 24 soat sinov
      const closed = !dialog.username;
      const messages = await call(reader.since(peer, 0, closed ? CLOSED_PROBE.limit : PROBE.limit));
      const verdict = closed
        ? judgeClosed(messages, { now: now(), title: dialog.title ?? "", channel: dialog.type === "kanal" })
        : judgeProbe(messages, { now: now(), title: dialog.title ?? "", requireContact });
      ok();
      scanBatch.checked++;
      if (!verdict.ok) {
        store.finishDialogScan(dialog.peerId, { account: scan, state: "rejected", note: verdict.note, stats: verdict.stats });
        log(`${where}: akkaunt guruhi tekshirildi — manbaga olinmadi: ${verdict.note}`);
        return;
      }
      // Manba nomi: ochig'i — @username (asosiy akkaunt o'qiydi), yopig'i — id (shu akkaunt o'qiydi; asosiy — NULL)
      const source = dialog.username ? { kind: "username", value: dialog.username } : peer;
      const label = sourceLabel(source);
      const account = dialog.username || scan === MAIN_TG_ACCOUNT ? null : scan;
      const owner = store.listTgAccounts().find((a) => a.name === scan)?.addedBy ?? null;
      const added = store.addScannedSource({
        name: label,
        account,
        title: dialog.title || null,
        chatType: dialog.type === "kanal" ? "channel" : "group",
        members: dialog.members,
        addedBy: owner,
        note: verdict.note,
        stats: verdict.stats,
      });
      let queued = 0;
      if (added) {
        for (const message of messages) {
          if (message.date * 1000 < now() - probeBackfillMs) continue;
          const result = addMessage(source, message, store, { via: "poll", media: reader.media });
          if (result && result !== "short" && result.status === "new") queued++;
        }
        store.setCursor(label, Math.max(...messages.map((m) => m.id)));
        scanBatch.passed++;
      }
      store.finishDialogScan(dialog.peerId, { account: scan, state: "passed", note: verdict.note, stats: { ...verdict.stats, queued } });
      const tail = queued ? `; oxirgi ${Math.round(probeBackfillMs / HOUR)} soatdagi ${queued} ta e'lon navbatga qo'yildi` : "";
      log(`${where}: akkaunt guruhi tekshirildi — ${added ? `${label} ${closed ? "darhol qo'shildi (yopiq)" : "sinovga olindi"}` : "allaqachon manba"}: ${verdict.note}${tail}`);
    } catch (error) {
      if (handleFlood(error)) return;
      scanBatch.checked++;
      store.finishDialogScan(dialog.peerId, { account: scan, state: "error", note: errorText(error) });
      log(`${where}: akkaunt guruhini o'qib bo'lmadi — ${errorText(error)} (1 kundan keyin qayta)`);
    }
  }

  // --- Yopiq guruhning taklif havolasi («➕ Guruh qo'shish», 2026-11-13): bot so'rovni yozadi (store invite_checks),
  // foydalanuvchi ulagan akkaunt shu yerda tekshiradi — qaysi guruh va u a'zomi. Qo'shish va javob — botda
  let nextInviteAt = -Infinity;
  async function inviteNext() {
    if (!scan || !store.inviteChecksFor || !reader.checkInvite || now() < nextInviteAt || now() < pauseUntil) return;
    const [check] = store.inviteChecksFor(scan);
    nextInviteAt = now() + (check ? 5_000 : 10_000);
    if (!check) return;
    await pace();
    if (signal?.aborted) return;
    try {
      const result = await call(reader.checkInvite(check.hash));
      ok();
      if (result.member) store.finishInviteCheck(check.id, { state: "found", account: scan, ...result });
      else store.finishInviteCheck(check.id, { state: "not_member", title: result.title });
      log(`Taklif havolasi (${check.chatId}): ${result.member ? `«${result.title}» ${result.peerId}` : "akkaunt a'zo emas"}`);
    } catch (error) {
      if (handleFlood(error)) return;
      const text = errorText(error);
      const invalid = /INVITE_HASH_(INVALID|EXPIRED)/.test(text);
      store.finishInviteCheck(check.id, { state: invalid ? "invalid" : "error", error: text });
      log(`Taklif havolasi (${check.chatId}) tekshirilmadi — ${text}`);
    }
  }

  async function checkTops(list) {
    topsAt = now();
    // Bir marta sinab ko'riladi: Telegram a'zo bo'lmagan guruhning ham oxirgi xabar raqamini beradimi
    // (bersa va u biz o'qiganimizdan kichik bo'lmasa — hamma guruh shu bitta so'rov bilan kuzatiladi)
    if (topsAll === null && membershipKnown) {
      const probe = list.find((s) => !joined.has(sourceLabel(s)) && store.getCursor(sourceLabel(s)) != null);
      if (probe) {
        await pace();
        try {
          const answer = await call(reader.tops([probe]));
          const top = answer.get(probe.value);
          topsAll = top != null && top >= store.getCursor(sourceLabel(probe));
          ok();
        } catch (error) {
          if (handleFlood(error)) return;
          topsAll = false;
        }
        log(
          topsAll
            ? "«Yangisi bormi»: Telegram a'zo bo'lmagan guruhlarning ham oxirgi xabar raqamini beryapti — hamma guruh bitta so'rov bilan kuzatiladi"
            : "«Yangisi bormi» faqat a'zo bo'lingan guruhlar uchun ishlaydi — qolganlari o'z navbati bilan so'raladi",
        );
      }
    }
    const candidates = list.filter((s) => topsAll === true || joined.has(sourceLabel(s)));
    if (!candidates.length) return;
    await pace();
    try {
      const startedAt = now();
      const answer = await call(reader.tops(candidates));
      timings.tops.push(now() - startedAt);
      ok();
      for (const source of candidates) {
        const top = answer.get(source.value);
        if (top != null) tops.set(sourceLabel(source), { top, at: now() });
        // Oxirgi xabar javobning o'zida keldi — so'rov navbatini kutmasdan darhol bazaga (2026-11-19: tezlik).
        // Orada boshqa xabar ham bo'lsa (top > kursor + 1) — kursor joyida qoladi, ularni so'rab turish o'qiydi
        // (bir xabar ikki yo'ldan kelsa ham UNIQUE source+message_id bitta qoldiradi)
        const message = answer.messages?.get(source.value);
        const label = sourceLabel(source);
        const cursor = store.getCursor(label);
        if (!message || cursor == null || message.id <= cursor) continue;
        try {
          addMessage(source, message, store, { via: "tops", media: reader.media });
          if (message.id === cursor + 1) store.setCursor(label, message.id);
        } catch (error) {
          log(`${label}: oxirgi xabarni yozib bo'lmadi — ${errorText(error)}`);
        }
      }
    } catch (error) {
      if (handleFlood(error)) return;
      topsBrokenUntil = now() + 10 * MINUTE;
      tops.clear();
      log(`«Yangisi bormi» tekshiruvi ishlamadi — ${errorText(error)}. 10 daqiqa hamma guruh o'z navbati bilan so'raladi`);
      failed();
    }
  }

  // --- Qaysi guruh navbatda ---
  // → { score } (hozir so'rash kerak; katta score — ko'proq kechikkan) yoki { at } (qachon navbati keladi)
  function planOf(source) {
    const label = sourceLabel(source);
    const s = stateOf(label);
    if (now() < s.retryAt) return { at: s.retryAt };
    const cursor = store.getCursor(label);
    if (cursor == null) return { score: Infinity }; // yangi guruh: darhol boshlanadi
    const interval = intervals.get(label) ?? intervalMs;
    const since = now() - s.lastPoll;
    if (covered(label)) {
      // Yangisi bor: jim guruh darhol o'qiladi (kam xarajat), faol guruh — o'z oralig'idan tez emas (so'rovlar me'yoridan oshmasin)
      // fastNew (2026-11-19, tezlik): yangisi bor guruh faol bo'lsa ham minMs dan kechikmaydi (budjet o'rniga tezlik)
      const rate = rates.get(label);
      const busy = !fastNew && rate != null && rate * (interval / MINUTE) >= 1;
      const spacing = busy ? interval : Math.min(interval, minMs);
      if (tops.get(label).top > cursor) return since >= spacing ? { score: since / spacing } : { at: s.lastPoll + spacing };
      return since >= safetyMs ? { score: since / safetyMs } : { at: s.lastPoll + safetyMs };
    }
    return since >= interval ? { score: since / interval } : { at: s.lastPoll + interval };
  }

  async function pollOne(source) {
    const label = sourceLabel(source);
    const s = stateOf(label);
    await pace();
    if (signal?.aborted) return;
    try {
      const startedAt = now();
      const c = await call(pollSource(source, reader, store, { backfill }));
      timings.poll.push(now() - startedAt);
      s.lastPoll = now();
      s.errors = 0;
      ok();
      if (c.started && backfill === 0) log(`${label}: kuzatish boshlandi`);
      else if (c.added || c.duplicate) log(`${label}: +${c.added} yangi e'lon${c.duplicate ? `, ${c.duplicate} takror` : ""}`);
    } catch (error) {
      s.lastPoll = now();
      const flood = handleFlood(error);
      if (flood === "resolve") s.retryAt = resolveUntil; // faqat shu guruh kutadi
      if (flood) return;
      // Bitta guruh xatosi (yopilgan, nomi o'zgargan) boshqalarini to'xtatmaydi; takrorlansa — tobora siyrakroq urinadi
      // (Telegram topilmagan nomni qayta-qayta qidirishni yoqtirmaydi)
      s.errors++;
      const backoff = Math.min(30 * MINUTE, Math.max(intervals.get(label) ?? intervalMs, MINUTE) * 2 ** (s.errors - 1));
      s.retryAt = now() + backoff;
      log(`${label}: o'qib bo'lmadi — ${errorText(error)}${s.errors > 1 ? ` (${s.errors}-marta, keyingisi ${durationText(backoff)} dan keyin)` : ""}`);
      failed();
    }
  }

  // Navbat o'zgarsa — bazaga (boshqaruv markazida «har 25 s» / «yangisi bo'lsa darhol»)
  function saveSchedule(list) {
    if (!store.setSourceSchedule) return;
    for (const source of list) {
      const label = sourceLabel(source);
      const next = { pollMs: intervals.get(label) ?? intervalMs, watch: covered(label) ? "tops" : "poll" };
      const prev = saved.get(label);
      if (prev?.pollMs === next.pollMs && prev?.watch === next.watch) continue;
      store.setSourceSchedule(label, next);
      saved.set(label, next);
    }
  }

  // Har reportMs da bitta qator: so'rovlar soni va navbat (birinchisi 2 daqiqada)
  let reportAt = now();
  let reportEvery = 2 * MINUTE;
  let reportRequests = 0;
  function report(list) {
    if (now() - reportAt < reportEvery) return;
    const minutes = (now() - reportAt) / MINUTE;
    const made = requests - reportRequests;
    reportAt = now();
    reportRequests = requests;
    reportEvery = reportMs;
    const watched = list.filter((s) => covered(sourceLabel(s))).length;
    const polled = list
      .filter((s) => !covered(sourceLabel(s)))
      .map((s) => [sourceLabel(s), intervals.get(sourceLabel(s)) ?? intervalMs])
      .sort((a, b) => a[1] - b[1]);
    const parts = [`Navbat: ${list.length} guruh, ${Math.round(minutes)} daqiqada ${made} ta so'rov (daqiqasiga ${(made / minutes).toFixed(1)})`];
    if (watched) parts.push(`yangisi bo'lsa darhol: ${watched} tasi`);
    if (polled.length) {
      const [fast, slow] = [polled[0], polled.at(-1)];
      parts.push(polled.length === 1 ? `${fast[0]} har ${durationText(fast[1])}` : `o'z navbati bilan: ${polled.length} tasi, ${fast[0]} har ${durationText(fast[1])} … ${slow[0]} har ${durationText(slow[1])}`);
    }
    const live = reader.liveStats?.();
    if (live) parts.push(`Telegram o'zi yuborgan xabarlar: ${live.matched} ta`);
    // Tashxis (2026-12-05, tezlik): so'rovlarga javob qancha vaqtda kelyapti va Telegram qanday update'lar yuboryapti
    // (katta guruhlarda UpdateChannelTooLong kelsa — «bu guruhda yangilik bor» degan tekin signal)
    const timeText = (list) => (list.length ? `${(list.reduce((a, b) => a + b, 0) / list.length / 1000).toFixed(1)} s (eng sekini ${(Math.max(...list) / 1000).toFixed(1)} s)` : "—");
    if (timings.poll.length || timings.tops.length) parts.push(`javob vaqti: o'qish ${timeText(timings.poll)}, «yangisi bormi» ${timeText(timings.tops)}`);
    timings.poll.length = 0;
    timings.tops.length = 0;
    const types = Object.entries(live?.types ?? {}).sort((a, b) => b[1] - a[1]).slice(0, 5);
    if (types.length) parts.push(`update turlari: ${types.map(([k, v]) => `${k.replace(/^Update/, "")} ${v}`).join(", ")}`);
    // Ovozli xabar / dumaloq video (media.js): jami — ishga tushgandan beri
    const media = reader.media?.stats();
    if (media && media.telegram + media.gemini + media.empty + media.failed > 0) {
      const done = media.telegram + media.gemini;
      parts.push(
        `🎤 ovozli/dumaloq: ${done} tasi matnga o'girildi (Telegram ${media.telegram}, Gemini ${media.gemini}` +
          `${done ? `, o'rtacha ${(media.totalMs / done / 1000).toFixed(1)} s` : ""}), ${media.empty} tasida gap yo'q, ${media.failed} ta xato${media.notAllowed ? `, ${media.notAllowed} tasi ochiq guruhdan — tekshirilmadi («🎤 Ovozli xabarlar» yoqilmagan)` : ""}`,
      );
    }
    log(parts.join("; "));
  }

  // Jonli xabar: darhol navbatga. Qavs ichida — guruhga yozilganidan bizga kelguncha o'tgan vaqt
  const onLive = (source, message) => {
    const label = sourceLabel(source);
    if (!active.has(label)) return;
    ok();
    try {
      const result = addMessage(source, message, store, { via: "live", media: reader.media });
      // Ketma-ket kelgan bo'lsa — kursor ham suriladi: «yangisi bormi» shu xabar uchun guruhni qayta o'qitmaydi
      // (oraliqda tushib qolgan xabar bo'lsa, kursor surilmaydi va so'rab turish uni topadi)
      if (store.getCursor(label) === message.id - 1) store.setCursor(label, message.id);
      if (result?.status === "new") log(`${label}: +1 yangi e'lon (jonli, ${Math.max(0, Math.round(now() / 1000 - message.date))} s)`);
    } catch (error) {
      log(`${label}: jonli xabarni yozib bo'lmadi — ${error.message}`);
    }
  };
  let stopListening = null;
  if (reader.listen) {
    try {
      stopListening = await call(reader.listen(onLive));
    } catch (error) {
      log(`Jonli tinglash yoqilmadi — ${errorText(error)}. Guruhlar so'rab turiladi`);
    }
  }

  let empty = false;
  const inflight = new Map(); // nomi → o'qilayotgan so'rov (pollParallel > 1)
  let topsRunning = null; // fondagi «yangisi bormi» (pollParallel > 1)
  try {
    while (!signal?.aborted) {
      if (tick) await tick();
      if (signal?.aborted) break;
      // Yangi (foydalanuvchi qo'shgan) guruhni ko'rib chiqish — kuzatiladigan guruh bo'lmasa ham
      await probeNext();
      if (signal?.aborted) break;
      await inviteNext();
      if (signal?.aborted) break;
      await scanNext();
      if (signal?.aborted) break;
      await shareStep();
      if (signal?.aborted) break;
      // Guruhga qo'shilish ham — kuzatiladigan guruh bo'lmasa ham (yangi o'quvchi akkaunt hali hech narsa o'qimaydi)
      if (readerJoins && bulkJoins && now() >= nextMemberProbeAt) await memberProbeNext();
      if (readerJoins && now() >= nextReaderJoinAt) await readerJoinNext();
      if (signal?.aborted) break;
      const list = current();
      active = new Set(list.map(sourceLabel));
      if (!list.length) {
        if (!empty) log(emptyText);
        empty = true;
        ok(); // kuzatadigan narsa yo'q — bu uzilish emas
        await sleep(IDLE_MS);
        continue;
      }
      empty = false;
      if (list.map(sourceLabel).join(",") !== ratesKey || now() - ratesAt >= ratesMs) {
        refreshRates(list);
        saveSchedule(list);
      }
      if (reader.membership && now() - membershipAt >= membershipMs) await checkMembership(list);
      if (reader.tops && now() - topsAt >= topsMs && now() >= topsBrokenUntil && !signal?.aborted) {
        // Fonda (2026-11-19): Telegram bu so'rovga sekin javob beradi (o'lchov: daqiqasiga ~50 s) — kutib tursak, shu
        // vaqtda hech bir guruh o'qilmasdi. Bittadan ortiq bir vaqtda emas
        if (pollParallel > 1) {
          if (!topsRunning) {
            topsRunning = checkTops(list)
              .then(() => saveSchedule(list))
              .catch((error) => log(`«Yangisi bormi» xatosi: ${errorText(error)}`))
              .finally(() => (topsRunning = null));
          }
        } else {
          await checkTops(list);
          saveSchedule(list);
        }
      }
      if (joins && reader.join && store.setJoinState && !joinsStopped && now() >= nextJoinAt && !signal?.aborted) await joinNext(list);
      report(list);
      if (signal?.aborted) break;

      let next = null;
      let nextScore = -Infinity;
      let wakeAt = now() + IDLE_MS;
      for (const source of list) {
        if (inflight.has(sourceLabel(source))) continue; // hozir o'qilyapti
        const plan = planOf(source);
        if (plan.score != null && plan.score > nextScore) [next, nextScore] = [source, plan.score];
        else if (plan.at != null) wakeAt = Math.min(wakeAt, plan.at);
      }
      if (reader.tops && (joined.size || topsAll)) wakeAt = Math.min(wakeAt, Math.max(topsAt + topsMs, topsBrokenUntil));
      if (next && pollParallel > 1) {
        const label = sourceLabel(next);
        inflight.set(label, pollOne(next).finally(() => inflight.delete(label)));
        if (inflight.size >= pollParallel) await Promise.race(inflight.values());
        else await paceChain; // keyingisini navbatdagi so'rov vaqti kelganda tanlaymiz (holat yangilangan bo'ladi)
      } else if (next) await pollOne(next);
      else if (inflight.size) await Promise.race([...inflight.values(), sleep(Math.max(200, wakeAt - now()))]);
      else await sleep(Math.max(200, wakeAt - now()));
    }
  } finally {
    await Promise.allSettled([...inflight.values(), topsRunning]);
    stopListening?.();
  }
}

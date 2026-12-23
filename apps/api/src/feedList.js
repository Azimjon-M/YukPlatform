// Ilova (YukApp) «📋 Yuklar» lentasi: bot haydovchiga asl matn bilan yuboradigan e'lonlarning AYNAN o'zi — so'nggi N daqiqa.
// Azimjon, 2026-11-24: «Ha qil! foydalanuvchilarga bu kerak!» — /pub/loads faqat qoidaviy parser to'liq tushungan
// e'lonlarni beradi (~45%), bot esa hamma e'lonni AI'siz yuboradi. Qoidalar bot pipeline.js fast() bilan bir xil:
//   takror (duplicate) — yo'q; yopiq guruh — bog'lanish yo'li bo'lsa va faqat Pro / guruhni qo'shganga;
//   «📌 Mening guruhlarim» — faqat tanlangan guruhlardan; «quruq gap» (fastLook chatter) — hech kimga;
//   «🚚 Transport» va «📍 Qayerdan» filtrlari. A'zolik tekshiruvi (kanal/guruh) web'dagidek — yo'q.
// Tahlil (fastLook) bir e'longa ~4 ms — so'rov paytida EMAS, oldindan, fonda qilinadi (warm): har 2 soniyada yangi kelganlari,
// server yonganda — oxirgi soatlar (eng yangisidan, bo'lak-bo'lak, server qotmaydi). Natija e'lon id bo'yicha xotirada.
// 2026-12-02, Azimjon: «17:00 larda chiqib ketganman, hozir kirdim, reload 3x berdim ham e'lonlar kelmadi … birdan paydo
// bo'lib qoldi … bizga tezlik kerak» — 2 soatdan keyin ilova 127 daqiqalik / 24 soatlik lentani so'radi, 5000 e'lon so'rov
// ichida tahlil qilindi (~45 s) va shu vaqt butun server javob bermadi (hamma so'rov 499). Endi so'rov faqat tayyor
// natijani o'qiydi; tayyor bo'lmaganiga ko'pi bilan BUDGET_MS sarflaydi va shu yergacha (eng yangilari) bilan javob
// beradi (partial: true) — qolganini fon tahlili bir necha soniyada yetkazadi.
import { extractPhones, fastLook } from "@yuk/parser";
import { allWanted, appProfileOf, feedMode, feedTakesAll, filtersWanted, isClosedSource, maxAllSources, planAllows, planDelayMs, rawWanted, scopeWanted } from "@yuk/shared";

const CACHE_MAX = 12_000;
const SCAN_LONG = 5000; // 1 soatdan uzun oyna (ilova: 24 soat) — shuncha eng yangi e'lon
const SCAN_SHORT = 1500;
const BUDGET_MS = 150; // bitta so'rov tayyor bo'lmagan e'lonlar tahliliga shuncha sarflaydi
const MIN_FRESH = 20; // …lekin kamida shuncha e'lon vaqtga qaramay tahlil qilinadi (eng yangilari har doim chiqadi)
const WARM_EVERY_MS = 2000;
const WARM_SLICE_MS = 25; // fon tahlili shuncha ishlab, navbatni boshqa so'rovlarga beradi
const WARM_RECENT_MIN = 3;

// warm: false — fon tahlili yo'q (testlar); clock — vaqt o'lchash (test)
export function createFeedList({ store, now = Date.now, warm = true, clock = () => performance.now(), minFresh = MIN_FRESH }) {
  const cache = new Map(); // post id → { look, load }

  function lookOf(post) {
    let hit = cache.get(post.id);
    if (hit) return hit;
    let look;
    try {
      look = fastLook(post.text ?? "", { voice: Boolean(post.media) });
    } catch {
      look = { chatter: false, origins: [], originUnknown: false, trucks: [] };
    }
    // Kartaning sarlavhasi (qayerdan → qayerga) — faqat qoidaviy parser yo'nalishni topgan bo'lsa (fastLook tahlilining o'zidan)
    let load = {};
    const first = look.parsed?.loads?.[0];
    if (first) load = { fromRegion: first.fromRegion ?? null, fromCity: first.fromCity ?? null, fromCountry: first.fromCountry ?? null, toRegion: first.toRegion ?? null, toCity: first.toCity ?? null, toCountry: first.toCountry ?? null };
    // Xotirada faqat kerakli maydonlar (tahlilning o'zi katta — saqlanmaydi)
    hit = { look: { chatter: look.chatter, origins: look.origins, originUnknown: look.originUnknown, trucks: look.trucks }, load };
    cache.set(post.id, hit);
    if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
    return hit;
  }

  // Fon tahlili: eng yangisidan boshlab, WARM_SLICE_MS ishlab — to'xtab (boshqa so'rovlar o'tsin) — davom etadi
  let warming = false;
  let warmedAll = false; // birinchi marta — uzun oyna (server endi yondi), keyin faqat oxirgi daqiqalar
  function warmUp() {
    if (warming) return;
    let posts;
    try {
      posts = warmedAll ? store.recentPostsSince(now() - WARM_RECENT_MIN * 60_000, SCAN_SHORT) : store.recentPostsSince(now() - 24 * 60 * 60_000, SCAN_LONG);
    } catch {
      return; // baza band / xato — keyingi safar
    }
    const todo = posts.filter((post) => !cache.has(post.id));
    warmedAll = true;
    if (!todo.length) return;
    warming = true;
    let i = 0;
    const step = () => {
      const started = clock();
      do lookOf(todo[i++]);
      while (i < todo.length && clock() - started < WARM_SLICE_MS);
      if (i < todo.length) setTimeout(step, 5).unref?.();
      else warming = false;
    };
    step();
  }
  if (warm) {
    setTimeout(warmUp, 0).unref?.();
    setInterval(warmUp, WARM_EVERY_MS).unref?.();
  }

  // Bot taniydigan ID (pipeline.js knownUser bilan bir xil): yopiq guruhda username'siz yozgan odam bilan bog'lanish yo'li
  const known = (id) => Boolean(store.getDriver?.(Number(id))) || Boolean(store.senderReachable?.(id));
  const closedContact = (post) =>
    extractPhones(post.text ?? "").length > 0 || Boolean(post.senderPhone) || Boolean(post.sender) || Boolean(post.senderId && known(post.senderId));

  // → { minutes, active, total, items: [{ id, load: {…yo'nalish, phones}, post: {source, link, postedAt, sender, senderId, media, text} }] }
  // Ilova pauzada (ilovadagi «⏸ Pauza» — botnikidan alohida, appActive) — lenta bo'sh; active ilovaga holatni bildiradi
  function list(driver, { minutes = 10, limit = 200 } = {}) {
    const active = driver.appActive !== false;
    if (!active) return { minutes, active, total: 0, items: [] };
    const profile = appProfileOf(driver); // ilova filtri — botning rolidan mustaqil (roles.js)
    const guruhlarim = feedMode(profile) === "guruhlarim";
    // «📣 Tanlangan guruhlardagi hamma xabarlar» (2026-12-04): o'sha guruhlarda nima yozilgan bo'lsa — hammasi; «yuk e'lonimi»,
    // aloqa va filtr tekshiruvlari yo'q (bot pipeline.js fast bilan bir qoida). Guruhlar soni — obuna bo'yicha
    const onlyAll = feedTakesAll(profile);
    const allLimit = maxAllSources(driver);
    const owners = new Map();
    const ownerOf = (source) => {
      if (!owners.has(source)) owners.set(source, store.sourceOwners?.(source) ?? []);
      return owners.get(source);
    };
    const items = [];
    const scanLimit = minutes > 60 ? SCAN_LONG : SCAN_SHORT;
    let spent = 0; // tayyor bo'lmagan e'lonlar tahliliga ketgan vaqt
    let freshCount = 0;
    let partial = false;
    // Obuna bo'yicha eng erta vaqt (bot bilan bir qoida): Max — darhol, Pro — e'lon guruhda chiqqanidan 10 s, Free — 20 s keyin.
    // Bildirishnoma (push.js) ham shu lentadan — u ham shu vaqtda ketadi
    const visibleBefore = now() - planDelayMs(driver);
    for (const post of store.recentPostsSince(now() - minutes * 60_000, scanLimit)) {
      if (post.postedAt > visibleBefore) continue;
      if (guruhlarim && !rawWanted(profile, post.source)) continue;
      const takesAll = allWanted(profile, post.source, allLimit); // 📣 shu guruhdan hammasi («Hamma guruhlar» bilan birga ham)
      if (onlyAll && !takesAll) continue;
      if (!scopeWanted(driver, profile, post.source, ownerOf)) continue; // «Hamma guruhlar» ichida tanlangan turlar
      const closed = isClosedSource(post.source);
      if (!takesAll && closed && !closedContact(post)) continue;
      // Obuna (roles.js): yopiq guruh — Max (hammasi) yoki Pro (o'ziniki); ovozli e'lon — faqat Pro/Max
      if (!planAllows(driver, { kind: "yuk", source: post.source, owners: closed ? ownerOf(post.source) : null, media: post.media })) continue;
      if (!cache.has(post.id)) {
        // Vaqt tugadi — shu yergacha (eng yangilari) bilan javob; eskirog'ini fon tahlili tayyorlaydi
        if (spent > BUDGET_MS && freshCount >= minFresh) {
          partial = true;
          break;
        }
        const started = clock();
        lookOf(post);
        spent += clock() - started;
        freshCount++;
      }
      const { look, load } = lookOf(post);
      if (!takesAll && (look.chatter || !filtersWanted(profile, look))) continue;
      const phones = extractPhones(post.text ?? "");
      if (!phones.length && closed && post.senderPhone) phones.push(post.senderPhone);
      items.push({
        id: post.id,
        load: { ...load, phones },
        post: {
          source: post.source,
          link: post.link ?? null,
          postedAt: post.postedAt,
          sender: post.sender ?? null,
          senderId: post.senderId ?? null,
          media: post.media ?? null,
          fromShipper: false,
          text: post.text ?? "",
        },
      });
    }
    return { minutes, active, total: items.length, items: items.slice(0, limit), ...(partial ? { partial: true } : {}) };
  }

  return { list, warmUp };
}

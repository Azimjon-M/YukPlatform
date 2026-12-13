// Haydovchilar serveri (apps/api public.js) bilan aloqa: kirish, token, so'rovlar.
// Server manzili: odatda shu sayt bilan bir joyda (/pub/...). Sayt boshqa joyda (Cloudflare Pages) bo'lsa —
// yig'ishda VITE_API_URL=https://... beriladi (apps/web/README.md).
import { initData } from "./telegram.js";

export const API_URL = (import.meta.env?.VITE_API_URL ?? "").replace(/\/+$/, "");
const TOKEN_KEY = "yuk-token";
// Guruh/kanal rasmi (tokensiz — <img>; server faqat kuzatiladigan manbalar uchun beradi)
export const sourceAvatarUrl = (name) => `${API_URL}/pub/avatar/source/${encodeURIComponent(name)}`;

export class ApiError extends Error {
  constructor(message, { status = 0, code = null, field = null } = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.field = field; // forma xatosi: qaysi maydon (masalan «📦 Yuk berish» da "phones") — sahifa o'sha joyni ko'rsatadi
    this.code = code; // "auth" — qayta kirish, "no_profile" — sozlamalar kerak, "offline" — server bilan aloqa yo'q,
    // "blocked" — boshqaruv markazidan bloklangan (App «Uzr, sizga xizmat ko'rsata olmaymiz!» ekranini ko'rsatadi)
  }
}

// Bloklangan javobi (403 "blocked") qaysi so'rovdan kelsa ham — App butun ilova o'rniga «Uzr...» ekranini qo'yadi
let blockedHandler = null;
export function onBlocked(handler) {
  blockedHandler = handler;
  return () => {
    if (blockedHandler === handler) blockedHandler = null;
  };
}

// Brauzer xotirasi: yopiq rejimda yoki taqiqlangan bo'lsa xato beradi — unda token faqat shu ochilishda yashaydi
let memoryToken = null;
export const tokenStore = {
  get() {
    try {
      return localStorage.getItem(TOKEN_KEY) ?? memoryToken;
    } catch {
      return memoryToken;
    }
  },
  set(token) {
    memoryToken = token;
    try {
      if (token) localStorage.setItem(TOKEN_KEY, token);
      else localStorage.removeItem(TOKEN_KEY);
    } catch {
      /* xotira yo'q — memoryToken yetadi */
    }
  },
};

// Manzildagi kirish tokeni — olib, manzildan o'chiramiz (ekranda, nusxa olinganda ko'rinmasin):
//   ?t=...      — botning pastki menyu tugmasi (Telegram u yerda initData bermaydi, bot shu odamning tokenini qo'yadi);
//                 boshqa parametrlar (?v=&r=&p=&s=) va Telegram'ning #tgWebApp... qismi qoladi
//   #token=...  — boshqaruv markazidagi «Web'da ochish» havolasi (http://localhost:3001/#token=...)
const TOKEN_RE = /^[\w.-]{20,512}$/;
export function takeTokenFromUrl(location = window.location, history = window.history) {
  const params = new URLSearchParams(location.search);
  const fromQuery = params.get("t");
  if (fromQuery !== null) {
    params.delete("t");
    const search = params.toString();
    history.replaceState(history.state ?? null, "", `${location.pathname}${search ? `?${search}` : ""}${location.hash}`);
    return TOKEN_RE.test(fromQuery) ? fromQuery : null;
  }
  const match = /(?:^#|&)token=([\w.-]+)/.exec(location.hash);
  if (!match) return null;
  history.replaceState(null, "", location.pathname + location.search);
  return match[1];
}

// Server bir necha soniya javob bermasa (qayta ishga tushirilyapti: 2026-11-16 da «saytimizda err» — tunnel 18:19:56 da
// qayta ochilgan payt) — ilova o'zi kutib, qayta uradi. 502/503 — nginx/API yo'q, 530 — Cloudflare tunnel ulanmagan:
// so'rov serverga yetib bormagan, qayta yuborish xavfsiz (POST ham). Tarmoq xatosida esa so'rov yetib borgan bo'lishi
// mumkin — faqat qayta yuborilsa zarari yo'q (GET/PUT/DELETE) so'rovlar. Jami ~20 s
export const RETRY_DELAYS_MS = [1500, 3000, 5000, 10000];
const NOT_REACHED = new Set([502, 503, 530]);
const SLOW_MS = 3000;
const IDEMPOTENT = new Set(["GET", "PUT", "DELETE"]);
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function request(method, path, options = {}) {
  const started = Date.now();
  const tries = []; // har urinish natijasi: status yoki "tarmoq" — sekin so'rov sababini bilish uchun
  try {
    for (let attempt = 0; ; attempt++) {
      try {
        const answer = await requestOnce(method, path, options);
        tries.push("ok");
        return answer;
      } catch (error) {
        tries.push(error instanceof ApiError ? (error.status ?? "tarmoq") : "xato");
        const retry =
          attempt < RETRY_DELAYS_MS.length &&
          error instanceof ApiError &&
          error.code === "offline" &&
          (NOT_REACHED.has(error.status) || (!error.status && IDEMPOTENT.has(method)));
        if (!retry) throw error;
        await pause(options.retryDelays?.[attempt] ?? RETRY_DELAYS_MS[attempt]);
      }
    }
  } finally {
    // Sekin so'rov (Azimjon, 2026-12-13: «kod yaratish juda uzoq aylanyapti», server esa 15 ms da javob beradi) — sababi
    // yo'lda: boshqaruv markazining «Xatolar» sahifasiga yoziladi (necha ms, necha urinish, har birining javobi)
    const ms = Date.now() - started;
    if (ms > SLOW_MS && !path.includes("client-error")) {
      reportClientError({ text: `Sekin so'rov: ${method} ${path.replace(/[A-Za-z0-9_-]{12,}/g, "…").slice(0, 80)} — ${ms} ms, ${tries.length} urinish (${tries.join(", ")})`, where: "slow" });
    }
  }
}

async function requestOnce(method, path, { body, token = tokenStore.get() } = {}) {
  const headers = { accept: "application/json", "ngrok-skip-browser-warning": "1" };
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  let response;
  try {
    response = await fetch(`${API_URL}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError("Server bilan aloqa yo'q. Internetni tekshiring va qayta urinib ko'ring.", { code: "offline" });
  }
  let json = null;
  try {
    json = await response.json();
  } catch {
    json = null;
  }
  if (response.ok && json) return json;
  // Ilova (nginx'dagi apps/web/dist) yangilangan, server esa hali eski kodda: yangi yo'l unda yo'q va u umumiy «Topilmadi»
  // deydi (2026-11-07 da «Chiqish» shunday bo'lgan). Ilova faqat o'zi biladigan yo'llarni so'raydi — demak, server eski
  if (response.status === 404 && json?.error === "Topilmadi" && !json.code) {
    throw new ApiError(
      "Server hali eski versiyada ishlayapti — bu amal server qayta ishga tushirilgach ishlaydi. Hech narsa o'zgarmadi.",
      { status: 404, code: "outdated" },
    );
  }
  if (json?.code === "blocked") blockedHandler?.(json.error);
  if (json?.error) throw new ApiError(json.error, { status: response.status, code: json.code ?? null, field: json.field ?? null });
  // JSON emas (server yo'q, tunnel o'chiq, statik hosting 404 qaytardi)
  throw new ApiError("Server hozir ishlamayapti. Birozdan keyin qayta urinib ko'ring.", { status: response.status, code: "offline" });
}

export const getConfig = () => request("GET", "/pub/config", { token: null });
// Android ilova: { android: { version, size, url } | null } (kirishsiz, AppCard.jsx)
export const getAppRelease = () => request("GET", "/pub/app", { token: null });

// Kirish: Telegram ichida — initData bilan; saytda — vidjet ma'lumoti bilan. → me (token saqlanadi)
export async function login({ widget } = {}) {
  const body = widget ? { widget } : { initData };
  const { token, me } = await request("POST", "/pub/auth", { body, token: null });
  tokenStore.set(token);
  return me;
}

// Ilova ochilganda, tartib bilan:
//   1) initData bor (inline / menyu tugmasi, havola) — har safar yangidan kiradi (initData 24 soat amal qiladi);
//   2) manzilda token (botning pastki menyu tugmasi ?t=, boshqaruv markazi #token=) — o'sha bilan;
//   3) avval saqlangan token bilan.
// → { me } | { me: null } (kirish kerak: saytda — kirish sahifasi, Telegram ichida — sozlamalar botga sendData bilan)
export async function resume() {
  const fromUrl = takeTokenFromUrl();
  if (initData) {
    try {
      return { me: await login() };
    } catch (error) {
      if (error.code !== "auth") throw error; // imzo o'tmadi — pastda token bilan urinib ko'ramiz
    }
  }
  if (fromUrl) tokenStore.set(fromUrl);
  if (!tokenStore.get()) return { me: null };
  try {
    return { me: await request("GET", "/pub/me") };
  } catch (error) {
    if (error.code === "auth") {
      tokenStore.set(null);
      return { me: null };
    }
    throw error;
  }
}

export const logout = () => tokenStore.set(null);
// Foydalanuvchining hozirgi holati (masalan, bot raqamni saqladimi)
export const getMe = () => request("GET", "/pub/me");
// Do'stlarni taklif qilish: havola, hisob, mukofot shartlari (InviteCard.jsx)
export const getInvite = () => request("GET", "/pub/me/invite");
// Ilovadagi kutilmagan xato (ErrorBoundary.jsx, main.jsx) — serverga, boshqaruv markazining «Xatolar» sahifasiga.
// Bir xil xato qayta-qayta yuborilmaydi; yuborib bo'lmasa — jim
const reported = new Set();
export function reportClientError({ text, stack = "", where = null }) {
  const key = `${where}|${text}`;
  if (!text || reported.has(key) || reported.size > 10) return;
  reported.add(key);
  const body = JSON.stringify({ text: String(text).slice(0, 500), stack: String(stack).slice(0, 4000), where, url: window.location.pathname + window.location.search.replace(/([?&](?:t|p)=)[^&]*/g, "$1…"), ua: navigator.userAgent });
  fetch(`${API_URL}/pub/client-error`, { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true }).catch(() => {});
}
// ⭐ Yulduzlar (StarsCard.jsx): balans, obuna olish, sovg'a (to — @username / telefon; bo'sh — kod), kodni ishlatish
export const getStars = () => request("GET", "/pub/me/stars");
export const buyWithStars = (plan, period) => request("POST", "/pub/me/stars/buy", { body: { plan, period } });
export const giftWithStars = (plan, period, to = "") => request("POST", "/pub/me/stars/gift", { body: { plan, period, to } });
export const sendStars = (amount) => request("POST", "/pub/me/stars/send", { body: { amount } });
export const redeemStarCode = (code) => request("POST", "/pub/me/stars/redeem", { body: { code } });
export const claimStarMission = (id) => request("POST", `/pub/me/stars/missions/${id}/claim`);
export const cancelStarGift = (code) => request("DELETE", `/pub/me/stars/gift/${encodeURIComponent(code)}`);
// role — "haydovchi" | "yuk_beruvchi": profil shu rol qoidalari bilan tekshiriladi
// «📌 Mening guruhlarim» uchun tanlasa bo'ladigan guruhlar → { sources: [{ name, title, members, perDay, mine }], chosen, max }
export const getFeedSources = () => request("GET", "/pub/me/feed-sources");

export const saveProfile = (profile, role) => request("PUT", "/pub/me/profile", { body: role ? { role, profile } : { profile } });
// Boshqa rolga o'tilsa, server eski rolning sozlamalarini saqlab qo'yadi; yangi rolda avval to'ldirilgani bo'lsa — me.profile da
export const setRole = (role) => request("PUT", "/pub/me/role", { body: { role } });
export const setActive = (active) => request("PATCH", "/pub/me", { body: { active } });
// Hisobdan chiqish — serverda (faqat tokenni o'chirish yetmaydi: Telegram'da bot odamni baribir taniydi):
// rol va sozlamalar yashiriladi, bot yubormaydi; qayta kirib rolni tanlasa — tiklanadi → me (role: null)
export const signOut = () => request("POST", "/pub/me/logout");
// Hisobni butunlay o'chirish (botdagi /ochirish → «Hammasini o'chirish» bilan bir xil) → { deleted: true }
export const deleteMe = () => request("DELETE", "/pub/me");
// Faqat o'z telefon raqamini o'chirish (sozlamalardagi «🗑 Raqamni o'chirish») → me (phone: null)
export const deletePhone = () => request("DELETE", "/pub/me/phone");

const query = (params) => new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ""));

// Haydovchining yo'nalishi (botdagi «📋 Mos yuklar» bilan bir xil): { from, hours } → { areas: [{ id, label, count }], any }.
// from yo'q — «Qayerdan?» tugmalari, bor — «Qayerga?» ("*" = hamma joydan)
export const getRoute = (params = {}) => request("GET", `/pub/me/route?${query(params)}`);
// "*" = istalgan joy → yangilangan me (bot ham yangi yuklarni shu yo'nalish bo'yicha yuboradi).
// notify — botdagi «🗺 Xaritadan tanlash» dan ochilgan: bot chatda «✅ Yo'nalish» va mos yuklar bilan javob beradi
export const saveRoute = (from, to, { notify = false } = {}) =>
  request("PUT", "/pub/me/route", { body: notify ? { from, to, notify: true } : { from, to } });

// «📦 Yuk berish» (yuk beruvchi): forma uchun — oxirgi raqamlar, 24 soatda nechta yuborgani, botdagi qoralama →
// { draft, phones, used, limit }
export const getLoadForm = () => request("GET", "/pub/me/load-form");
// Yukni yuborish → { ok, id, load }. Xato maydon — ApiError.field. fromDraft — botdagi qoralama tuzatib yuborildi
export const postLoad = (load, { fromDraft = false } = {}) => request("POST", "/pub/loads", { body: fromDraft ? { load, fromDraft: true } : { load } });
// «📣 Tarqatish guruhlari»: e'lon qaysi guruhlarga ketsin (saqlanadi) → { share }. targets: null — hammasi | [...];
// own — «mening nomimdan» roziligi; ownTargets — o'zi a'zo guruhlardan
export const saveShare = (prefs) => request("PUT", "/pub/me/share", { body: prefs });

// --- Admin («🛠 Boshqaruv»): server har safar admin ekanini tekshiradi, boshqalarga 403 ---
export const getAdminOverview = () => request("GET", "/pub/admin/overview");
// q — ism / @username / id; role — haydovchi | yuk_beruvchi | none
export const getAdminUsers = (params = {}) => request("GET", `/pub/admin/users?${query(params)}`);
// { active } yoki { role } (boshqa rolga o'tsa, uning sozlamalari saqlanib qoladi, yangi roldagisi bo'lsa — tiklanadi)
export const updateAdminUser = (chatId, body) => request("PATCH", `/pub/admin/users/${chatId}`, { body });

// Collector'ning Telegram akkauntlari va yangi akkaunt qo'shish (raqam → kod → 2FA parol; apps/api tgLogin.js)
// base: "/pub/admin/tg-accounts" (admin — hammasi) yoki "/pub/me/tg-accounts" (Sozlamalar — faqat o'zinikilar)
export function tgAccountsApi(base) {
  const login = (id) => `${base}/login/${encodeURIComponent(id)}`;
  return {
    get: () => request("GET", base),
    start: (name, phone) => request("POST", `${base}/login`, { body: { name, phone } }),
    startQr: (name) => request("POST", `${base}/login`, { body: { name, qr: true } }),
    code: (id, code) => request("POST", `${login(id)}/code`, { body: { code } }),
    resend: (id) => request("POST", `${login(id)}/resend`),
    password: (id, password) => request("POST", `${login(id)}/password`, { body: { password } }),
    cancel: (id) => request("DELETE", login(id)),
    // faqat /pub/me: shu sahifani boshqa qurilmada ochish uchun 1 soatlik token → { token, ttl }
    desktopLink: () => request("POST", `${base}/desktop-link`),
    // «🔎 Auto scan» — akkauntning hali manba bo'lmagan guruhlari tekshiriladi → { scan }
    scan: (name) => request("POST", `${base}/${encodeURIComponent(name)}/scan`),
  };
}
export const ADMIN_TG = tgAccountsApi("/pub/admin/tg-accounts");
export const MY_TG = tgAccountsApi("/pub/me/tg-accounts");

// Boshqaruv markazi API'si (Express). Faqat shu kompyuterdan ochiladi (127.0.0.1).
// Ma'lumot @yuk/store dan (bot va collector bilan bitta baza), jarayonlar processes.js dan.
// Javoblarda kalit va tokenlar hech qachon bo'lmaydi — faqat "yozilganmi" (true/false).
import { clientIp } from "./clientIp.js";
import { REQUIRED_MAX, resolveRequiredChat } from "./requiredChats.js";
import { readChats } from "./botMessage.js";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import express from "express";
import { PLAN_IDS, isAdmin, parseAdminIds } from "@yuk/shared";
import { MAIN_TG_ACCOUNT, MISSION_KINDS, PROMO_DIR, tunnelUrl } from "@yuk/store";
import { createAiTools } from "./ai.js";
import { createAvatars } from "./avatars.js";
import { COOKIE_NAME, createAdminAuth, requestToken } from "./adminAuth.js";
import { actionName, detailOf } from "./adminLog.js";
import { createErrorLog } from "./errorLog.js";
import { createLive, processMarks } from "./live.js";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
const SLOW_MS = 10_000; // API javobi bundan uzoq — «sekin» ogohlantirishi

// "@guruh", "guruh", "t.me/guruh", "https://t.me/guruh/123" → "@guruh"; "-100123…" (kanal / katta guruh) va
// "-123…" (kichik guruh) — collector akkauntlari a'zo bo'lgan guruhning raqami → o'zgarishsiz; boshqasi → null
export function normalizeSourceName(input) {
  const raw = String(input ?? "").trim();
  if (/^-\d{5,}$/.test(raw)) return raw;
  const link = raw.replace(/^https?:\/\//i, "").replace(/^(www\.)?(t\.me|telegram\.me)\//i, "");
  if (/^(\+|joinchat\/)/i.test(link)) return null; // yopiq guruh taklif havolasi
  const username = link.replace(/^@/, "").split(/[/?#]/)[0];
  return /^[A-Za-z][A-Za-z0-9_]{3,31}$/.test(username) ? `@${username}` : null;
}

// .env haqida faqat bor-yo'qligi; kanal, Mini App va haydovchilar web'i manzili maxfiy emas.
// tunnel — ishlab turgan tunnel bergan manzil (@yuk/store tunnelUrl): .env da MINIAPP_URL bo'lmasa, bot Mini App'ni shu bilan ochadi
export function configInfo(env, { publicUrl = null, tunnel = null } = {}) {
  return {
    botToken: Boolean(env.BOT_TOKEN),
    channel: env.CHANNEL_ID || null,
    // Bot yuklarni kanalga ham joylaydimi (apps/bot config.js: standart — yo'q)
    channelLoads: /^(1|ha|yes|true|on)$/i.test(env.CHANNEL_LOADS?.trim() ?? ""),
    miniappUrl: env.MINIAPP_URL || tunnel || null,
    miniappFromTunnel: !env.MINIAPP_URL && Boolean(tunnel),
    publicUrl,
    publicTunnel: tunnel || env.PUBLIC_URL || null,
    telegramApi: Boolean(env.TG_API_ID && env.TG_API_HASH),
    parser: {
      provider: env.PARSER_PROVIDER || "gemini",
      model: env.PARSER_MODEL || null,
      keys: {
        gemini: Boolean(env.GEMINI_API_KEY),
        onepro: Boolean(env.ONEPRO_API_KEY),
        groq: Boolean(env.GROQ_API_KEY),
        openrouter: Boolean(env.OPENROUTER_API_KEY),
        claude: Boolean(env.ANTHROPIC_API_KEY),
      },
    },
  };
}

const httpError = (status, message) => Object.assign(new Error(message), { status });

// Tunnel / nginx orqali kelgan so'rovda haqiqiy manzil sarlavhada boladi (Cloudflare — cf-connecting-ip, nginx — x-forwarded-for).
// Login urinishlarini shu manzil bo'yicha sanaymiz.
// (clientIp.js: cf-connecting-ip ga faqat so'rov tunneldan kelganda ishoniladi)

// HTTPS orqali keldimi (nginx/tunnel sarlavhasi yoki shu serverning o'zi) — cookie'ga Secure shunday qo'shiladi
const isHttps = (req) => req.secure || (req.get("x-forwarded-proto") ?? "").split(",")[0].trim() === "https";
const pick = (query, keys) => Object.fromEntries(keys.filter((k) => query[k] !== undefined && query[k] !== "").map((k) => [k, String(query[k])]));
const bool = (value, field) => {
  if (typeof value !== "boolean") throw httpError(400, `${field}: true yoki false bo'lishi kerak`);
  return value;
};

// AI kaliti: bo'sh joysiz, 10–300 belgi (Gemini "AIza…" ~39, 1pro "sk-…" ~46, Anthropic "sk-ant-…" ~100)
function validKey(value) {
  const key = typeof value === "string" ? value.trim() : "";
  if (key.length < 10 || key.length > 300 || /\s/.test(key)) throw httpError(400, "Kalit noto'g'ri ko'rinishda: uni to'liq nusxalab qo'ying");
  return key;
}

function validModels(value) {
  const ok = Array.isArray(value) && value.length > 0 && value.length <= 20 && value.every((m) => typeof m === "string" && /^[\w.\-/:]{2,80}$/.test(m));
  if (!ok) throw httpError(400, "Kamida bitta model tanlang");
  return [...new Set(value)];
}

const validLabel = (value) => (value == null || String(value).trim() === "" ? null : String(value).trim().slice(0, 60));

// ai — @yuk/parser bilan ishlaydigan yordamchilar (ai.js); secret — kalitlarni shifrlash kaliti (data/secret.key)
// sessions — haydovchilar web'i tokenlari (telegramAuth.js), publicUrl — o'sha web manzili (server.js beradi)
// live — jonli yangilanish (live.js); berilmasa shu yerda yaratiladi (bazadan + jarayonlardan belgilar)
// errors — xatolar jurnali (errorLog.js): server.js jarayon loglarini ham shunga beradi
// slowMs — API javobi shundan uzoq cho'zilsa, «Xatolar» ga ogohlantirish yoziladi
export const METRICS_TTL_MS = 60_000;

export function createApp({
  store,
  processes,
  env = process.env,
  adminDist = null,
  promoDir = PROMO_DIR, // aksiya rasmlari (data/promos) — sinovda vaqtinchalik papka
  receiptsDir = null, // to'lov cheklari (apps/collector/receipts) — «To'lovlar» da ko'rsatish uchun
  ai = createAiTools(),
  secret = null,
  sessions = null,
  publicUrl = null,
  live = null,
  auth = null,
  errors = createErrorLog(),
  slowMs = SLOW_MS,
  avatars = createAvatars({ token: env.BOT_TOKEN?.trim() }),
  telegramFetch = (...args) => fetch(...args), // majburiy a'zolik: getChat / getChatMember (sinovda soxtasi)
  appRelease = () => null, // joylangan Android ilova: { version, versionCode, size, builtAt } | null (server.js: readRelease)
  pushSender = () => null, // () → send(token, data) | null — Firebase ulangan bo'lsa (server.js); «Ilova» bo'limidan xabar yuborish
}) {
  const app = express();
  // Kirish: secret (data/secret.key) bo'lsa — parol bilan himoyalangan (.env ADMIN_PASS yoki panel orqali qo'yiladi).
  // Sinov/serverda maxsus berilmasa shu yerda ochiladi; secret bo'lmasa (eski qo'shimcha serverlar) — parolsiz, eski holicha.
  const guard = auth ?? (auth === null && secret ? createAdminAuth({ store, secret, env }) : null);
  if (guard?.enabled) guard.syncFromEnv();
  // SSE kadr izohi (live.js): Cloudflare quick-tunnel kichik kadrlarni saqlab qoladi. .env ADMIN_SSE_PAD=0 — o'chirish.
  const changes =
    live ??
    createLive({
      marks: () => ({ ...store.changeMarks(), ...processMarks(processes), errors: String(errors.seq()) }),
      tunnelPadBytes: env.ADMIN_SSE_PAD === undefined || env.ADMIN_SSE_PAD === "" ? 70_000 : Number(env.ADMIN_SSE_PAD) || 0,
    });
  app.locals.live = changes; // server.js to'xtaganda ochiq ulanishlarni yopadi
  app.locals.errors = errors;
  app.disable("x-powered-by");
  app.use(express.json({ limit: "100kb" }));

  const api = express.Router();

  // Sekin javob va kutmay uzilgan so'rov — «Xatolar» bo'limiga (server «osilib» qolganini shundan bilamiz).
  // Brauzer GET so'rovni 20 s da tashlab ketadi (apps/admin api.js) — server tomonda u «kutmay uzildi» bo'lib ko'rinadi.
  // /live — doim ochiq turadigan ulanish, u hisoblanmaydi.
  api.use((req, res, next) => {
    if (req.path === "/live") return next();
    const started = Date.now();
    res.on("close", () => {
      const seconds = ((Date.now() - started) / 1000).toFixed(1);
      const where = `${req.method} /api${req.path}`;
      if (!res.writableFinished) {
        errors.add({ source: "api", level: "warning", kind: "timeout", text: `${where}: brauzer javobni kutmay uzdi (${seconds} s)` });
      } else if (Date.now() - started > slowMs) {
        errors.add({ source: "api", level: "warning", kind: "slow", text: `${where}: javob ${seconds} s da berildi (sekin)` });
      }
    });
    next();
  });

  // Himoya: boshqa sayt brauzeringiz orqali localhost'ga so'rov yubora olmasin.
  // Host faqat localhost (DNS rebinding'ga qarshi); o'zgartiruvchi so'rovlarda maxsus sarlavha (CORS preflight'siz yuborib bo'lmaydi).
  api.use((req, res, next) => {
    const host = (req.headers.host ?? "").replace(/:\d+$/, "");
    if (!LOCAL_HOSTS.has(host)) return next(httpError(403, "Boshqaruv markazi faqat shu kompyuterdan ochiladi"));
    if (req.method !== "GET" && req.get("x-yuk-admin") !== "1") return next(httpError(403, "So'rov boshqaruv markazidan kelmadi"));
    next();
  });

  // --- Kirish (login) — adminAuth.js. Panel internetga chiqqani uchun /api endi parolsiz ochilmaydi:
  // brauzerda httpOnly cookie (yuk_admin), curl/sinovda «Authorization: Bearer <token>».
  // LOCAL_HOSTS va x-yuk-admin tekshiruvlari SHU YO'RIQDA oldin turadi (login so'rovi ham ularni o'tadi).
  // Cookie — httpOnly (JS o'qib bo'lmaydi), SameSite=Lax (boshqa sayt yubora olmaydi), HTTPS'da Secure
  const adminCookie = (res, req, value, maxAgeSec) =>
    res.setHeader("Set-Cookie", `${COOKIE_NAME}=${value ?? ""}; Path=/; Max-Age=${maxAgeSec}; HttpOnly; SameSite=Lax${isHttps(req) ? "; Secure" : ""}`);
  // /api/login, /api/setup, /api/session — kirishgacha ham ishlaydi
  if (guard?.enabled) {
    api.post("/login", (req, res) => {
      const answer = guard.login({ username: req.body?.username ?? req.body?.login, password: req.body?.password, remember: Boolean(req.body?.remember), ip: clientIp(req) });
      if (answer.error) return res.status(answer.status).json({ error: answer.error });
      adminCookie(res, req, answer.token, Math.round((answer.expiresAt - Date.now()) / 1000));
      store.addAdminLog?.({ login: answer.login, role: answer.role, action: "Panelga kirdi", method: "POST", path: "/login", status: 200, ip: clientIp(req) });
      res.json({ ok: true, login: answer.login, role: answer.role, expiresAt: answer.expiresAt, remember: answer.remember });
    });

    // Parol hali qo'yilmagan birinchi ishga tushirishda: sahifa birinchi parolni o'zi qo'yadi (shundan keyin yopiladi)
    api.post("/setup", (req, res) => {
      const answer = guard.setup({ username: req.body?.username ?? req.body?.login, password: req.body?.password, repeat: req.body?.repeat, ip: clientIp(req) });
      if (answer.error) return res.status(answer.status).json({ error: answer.error });
      adminCookie(res, req, answer.token, Math.round((answer.expiresAt - Date.now()) / 1000));
      res.json({ ok: true, login: guard.currentLogin(), expiresAt: answer.expiresAt, remember: true });
    });

    // Kirgan holat: parol qo'yilganmi, sessiya qachongacha, parolni almashtirish mumkinmi
    api.get("/session", (req, res) => {
      const token = requestToken(req, guard.cookieName);
      const active = token ? guard.verify(token) : null;
      // login — faqat kirgan holatda (tashqaridagi odam uni bilib qo'ymasligi uchun)
      // role: owner (egasi) | admin (egasi tayinlagan) — «Adminlar» sahifasi faqat egasiga ko'rinadi
      const mine = active?.role === "admin" ? active.user : guard.currentLogin();
      res.json({ signedIn: Boolean(active), user: active?.user ?? null, login: active ? mine : null, role: active?.role ?? null, name: active?.name ?? null, ...guard.status(), expiresAt: active?.expiresAt ?? null });
    });

    // «Chiqish» — cookie o'chiriladi (token bekor qilinmaydi, 12 soatda o'zi tugaydi; parol almashtirilsa ham eski token ishlayveradi)
    api.post("/logout", (req, res) => {
      adminCookie(res, req, "", 0);
      res.json({ ok: true });
    });

    // Qolgan barcha /api so'rovi — sessiya bilan. /live (SSE) ham: EventSource cookie yuboradi, sarlavha qo'sha olmaydi.
    // Parol HALI qo'yilmagan bo'lsa (yangi o'rnatish, sinov) — eshik ochiq qoladi: birinchi parolni qo'yish
    // uchun sahifa ochilishi kerak. Parol qo'yilishi bilan hamma so'rov sessiyaga bog'lanadi.
    api.use((req, res, next) => {
      if (!guard.status().configured) return next();
      const token = requestToken(req, guard.cookieName);
      const active = token ? guard.verify(token) : null;
      if (!active) return next(httpError(401, "Kirish muddati tugagan — qaytadan kiring"));
      // Kim ishlayapti: egasi yoki tayinlangan admin (ish jurnali va «faqat egasi» tekshiruvi uchun)
      req.admin = { login: active.user ?? guard.currentLogin(), role: active.role ?? "owner", id: active.adminId ?? null };
      next();
    });

    // Ish jurnali: har bir o'zgartiruvchi so'rov (GET emas) tugagach — kim, nima, natija (store admins.js admin_log).
    // Mazmun parol / kalitlarsiz yoziladi (adminLog.js detailOf). Jurnalga yozishdagi xato so'rovni buzmaydi.
    api.use((req, res, next) => {
      if (req.method === "GET" || !req.admin) return next();
      const who = req.admin;
      const path = req.path;
      res.on("finish", () => {
        try {
          store.addAdminLog?.({ login: who.login, role: who.role, action: actionName(req.method, path), method: req.method, path, detail: detailOf(req.body), status: res.statusCode, ip: clientIp(req) });
        } catch (error) {
          console.error(`Ish jurnali: ${error.message}`);
        }
      });
      next();
    });

    // Parol almashsa eski tokenlar yaroqsiz bo'ladi (boshqa joyda ochiq qolgan yoki o'g'irlangan sessiya uziladi) —
    // almashtirgan odamning o'ziga yangi cookie beriladi, u kirgan holda qoladi
    const keepSignedIn = (req, res) => {
      const fresh = guard.renew(requestToken(req, guard.cookieName));
      if (fresh) adminCookie(res, req, fresh.token, Math.round((fresh.expiresAt - Date.now()) / 1000));
    };
    // Quyidagi ikkitasi 2026-12-04 gacha sessiya tekshiruvidan OLDIN turardi: kirmagan odam ham «eski parol» ni cheksiz
    // sinab, topsa — login va parolni almashtirib, panelni egallab olishi mumkin edi. Endi faqat kirgan odam uchun
    // Parolni almashtirish — faqat kirgan odam (eski parolni bilgan holda)
    api.post("/password", (req, res) => {
      const answer = req.admin?.role === "admin"
        ? guard.changeAdminPassword({ adminId: req.admin.id, oldPassword: req.body?.oldPassword, password: req.body?.password, repeat: req.body?.repeat, ip: clientIp(req) })
        : guard.change({ oldPassword: req.body?.oldPassword, password: req.body?.password, repeat: req.body?.repeat, ip: clientIp(req) });
      if (answer.error) return res.status(answer.status).json({ error: answer.error });
      keepSignedIn(req, res);
      res.json({ ok: true });
    });

    // Login va/yoki parolni almashtirish (Azimjon: «username va parolli bo'lishligi kerak»).
    // Eski parol tasdiqlanadi — sessiya bo'lsa ham shart: eshik oldida ketma-ket o'tirgan odam parolni
    // o'zgartirib yubormasin. Sessiyani uzmaymiz (kirgan holat saqlanadi).
    api.post("/account", (req, res) => {
      // Tayinlangan admin faqat o'z parolini almashtiradi; loginini egasi beradi
      if (req.admin?.role === "admin") {
        const wanted = String(req.body?.username ?? req.body?.login ?? "").trim().toLowerCase();
        if (wanted && wanted !== req.admin.login) return res.status(403).json({ error: "Loginni faqat egasi o'zgartira oladi" });
        const mine = guard.changeAdminPassword({ adminId: req.admin.id, oldPassword: req.body?.oldPassword, password: req.body?.password, repeat: req.body?.repeat, ip: clientIp(req) });
        if (mine.error) return res.status(mine.status).json({ error: mine.error });
        keepSignedIn(req, res);
        return res.json({ ok: true, login: mine.login });
      }
      const answer = guard.account({
        login: req.body?.username ?? req.body?.login,
        oldPassword: req.body?.oldPassword,
        password: req.body?.password,
        repeat: req.body?.repeat,
        ip: clientIp(req),
      });
      if (answer.error) return res.status(answer.status).json({ error: answer.error });
      keepSignedIn(req, res);
      res.json({ ok: true, login: answer.login });
    });

  }

  // --- Adminlar (Azimjon, 2026-12-12: «Men loyihaga adminlar tayinlashim mumkin … qilgan ishlari logda saqlansin»).
  // Faqat EGASI: tayinlangan admin bu bo'limni ko'rmaydi va o'zgartira olmaydi (o'ziga huquq bera olmasin, izini o'chira olmasin)
  const ownerOnly = (req, res, next) => (req.admin?.role === "admin" ? next(httpError(403, "Bu bo'lim faqat egasi uchun")) : next());
  const adminId = (req) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) throw httpError(400, "Admin raqami noto'g'ri");
    return id;
  };
  api.get("/admins", ownerOnly, (req, res) => res.json({ items: store.listAdmins(), owner: guard?.enabled ? guard.currentLogin() : null, ownerStats: store.ownerLogStats() }));
  api.post("/admins", ownerOnly, (req, res) => {
    if (!guard?.enabled) throw httpError(503, "Kirish tizimi yoqilmagan");
    const answer = guard.createAdmin({ login: req.body?.login ?? req.body?.username, name: req.body?.name, password: req.body?.password });
    if (answer.error) return res.status(answer.status).json({ error: answer.error });
    res.status(201).json({ admin: answer.admin });
  });
  api.patch("/admins/:id", ownerOnly, (req, res) => {
    const id = adminId(req);
    const { name, active, password } = req.body ?? {};
    if (name === undefined && active === undefined && password === undefined) throw httpError(400, "O'zgartiriladigan narsa yo'q");
    if (password !== undefined) {
      if (!guard?.enabled) throw httpError(503, "Kirish tizimi yoqilmagan");
      const answer = guard.resetAdminPassword(id, password);
      if (answer.error) return res.status(answer.status).json({ error: answer.error });
    }
    const admin = store.updateAdmin(id, { name, active: active === undefined ? undefined : bool(active, "active") });
    if (!admin) throw httpError(404, "Admin topilmadi");
    res.json({ admin });
  });
  // Login va parolni ko'rsatish (accordion ochilganda): /admins/owner/secret — egasining o'zi. Har ko'rish jurnalga yoziladi
  api.get("/admins/:id/secret", ownerOnly, (req, res) => {
    if (!guard?.enabled) throw httpError(503, "Kirish tizimi yoqilmagan");
    const answer = guard.reveal(req.params.id === "owner" ? null : adminId(req));
    if (!answer) throw httpError(404, "Admin topilmadi");
    store.addAdminLog?.({ login: req.admin?.login ?? guard.currentLogin(), role: "owner", action: `Parolni ko'rdi: ${answer.login}`, method: "GET", path: req.path, status: 200, ip: clientIp(req) });
    res.json(answer);
  });
  api.delete("/admins/:id", ownerOnly, (req, res) => {
    if (!store.removeAdmin(adminId(req))) throw httpError(404, "Admin topilmadi");
    res.json({ ok: true });
  });
  // Ish jurnali: ?login=…&before=<id>&limit=…
  api.get("/admin-log", ownerOnly, (req, res) => res.json(store.adminLog({ login: req.query.login || null, role: req.query.role || null, before: req.query.before || null, limit: req.query.limit || 100 })));

  // Jonli yangilanish: ochiq sahifaga «drivers o'zgardi» kabi xabarlar (SSE, live.js). Ma'lumotning o'zi — oddiy GET'larda
  api.get("/live", (req, res) => changes.handler(req, res));

  // Ko'rsatkichlar og'ir (store.metrics, ~0,5–1,5 s) — METRICS_TTL_MS ichida qayta ishlatiladi (store admin.js)
  api.get("/overview", (req, res) => {
    const metrics = store.metrics({ maxAgeMs: METRICS_TTL_MS, background: true });
    const release = appRelease();
    const time = Date.now();
    const outdated = release
      ? Object.entries(metrics.app?.versions ?? {}).reduce((sum, [ver, n]) => (Number(ver) > 0 && Number(ver) < release.versionCode ? sum + n : sum), 0)
      : 0;
    res.json({
      metrics: {
        ...metrics,
        app: {
          ...(metrics.app ?? {}),
          outdated,
          latest: release
            ? {
                version: release.version,
                versionCode: release.versionCode,
                builtAt: release.builtAt ?? null,
                deadlineAt: release.deadlineAt ?? null,
                remainingMs: release.deadlineAt ? Math.max(0, release.deadlineAt - time) : 0,
                mandatory: release.deadlineAt ? release.deadlineAt <= time : false,
              }
            : null,
        },
      },
      processes: processes.list(),
      config: configInfo(env, { publicUrl, tunnel: tunnelUrl(store) }),
      errors: errors.summary(), // yon paneldagi «Xatolar» soni uchun
    });
  });

  // --- Xatolar jurnali (errorLog.js): jarayonlar loglaridagi va API'ning o'z xatolari ---
  // ignored — «E'tiborsiz qoldirilganlar» (endi ko'rsatilmaydi, faqat sanaladi; «Qaytarish» bilan qaytadi)
  api.get("/errors", (req, res) => res.json({ items: errors.list(), ignored: errors.ignoredList() }));
  api.delete("/errors", (req, res) => {
    errors.clear();
    res.json({ ok: true });
  });
  // Bitta xato: «O'chirish» (yana chiqsa — qaytadi). Allaqachon yo'q bo'lsa ham ok (sahifa baribir yangilanadi)
  api.delete("/errors/:id", (req, res) => {
    res.json({ ok: true, removed: errors.remove(req.params.id) });
  });
  // «E'tiborsiz qoldirish»: shu xato endi ko'rsatilmaydi (yana chiqsa ham)
  api.post("/errors/:id/ignore", (req, res) => {
    const rule = errors.ignore(req.params.id);
    if (!rule) return res.status(404).json({ error: "Bu xato jurnalda yo'q — sahifani yangilang" });
    res.json({ ok: true, rule });
  });
  // «Qaytarish»: { key } — e'tiborsiz qoldirilgan xato yana ko'rsatiladi
  api.post("/errors/unignore", (req, res) => {
    const key = typeof req.body?.key === "string" ? req.body.key : "";
    if (!errors.unignore(key)) return res.status(404).json({ error: "Bunday e'tiborsiz xato yo'q — sahifani yangilang" });
    res.json({ ok: true });
  });

  // --- Yuklar va navbat ---
  api.get("/loads", (req, res) => {
    res.json(store.listLoads(pick(req.query, ["from", "to", "truckClass", "bodyType", "q", "hours", "limit", "offset"])));
  });

  api.get("/posts", (req, res) => {
    res.json(store.listPosts(pick(req.query, ["status", "q", "limit", "offset"])));
  });

  // Xato bilan tugagan hamma e'lonlarni o'chirish (qayta navbatga qo'yish yo'q — vaqti o'tgan e'lon kerak emas)
  api.delete("/posts/failed", (req, res) => res.json(store.clearFailed()));

  // --- Haydovchilar ---
  // idleSince — avtomatik pauza soati qachondan (bot idle.js birinchi tekshiruvi): sahifa «qachon pauza bo'ladi» ni
  // @yuk/shared idleState bilan hisoblaydi
  // Ro'yxatlardagi kichik rasmlar (avatars.js): yo'q bo'lsa 404 — ilova bosh harflarni ko'rsatadi
  api.get("/avatar/:kind/:key", async (req, res) => {
    const { kind, key } = req.params;
    const data = kind === "user" ? await avatars.user(key) : kind === "source" ? await avatars.source(key) : null;
    if (!data) return res.status(404).set("cache-control", "private, max-age=3600").end();
    res.set({ "content-type": "image/jpeg", "cache-control": "private, max-age=86400" }).send(data);
  });

  api.get("/drivers", (req, res) => res.json({ items: store.listDrivers({ maxAgeMs: 10_000 }), idleSince: Number(store.getSetting("idle_since")) || null }));

  // «Batafsil» (akkordeon): saqlangan sozlamalar (ikkala rol), tarix, oxirgi yuborilgan yuklar
  api.get("/drivers/:chatId", (req, res) => {
    const details = store.driverDetails(Number(req.params.chatId));
    if (!details) throw httpError(404, "Haydovchi topilmadi");
    // Mini App'dan ulagan Telegram akkauntlari — «🔎 Auto scan» shu yerdan ham (2026-11-13)
    const tgAccounts = (store.tgAccountsOf?.(Number(req.params.chatId)) ?? [])
      .map((a) => ({ ...a, scan: store.dialogScanSummary(a.name) }));
    res.json({ ...details, tgAccounts });
  });

  // Butunlay o'chirish — odam shaxsiy ma'lumotini o'chirishni talab qilsa (o'zi botda o'chirsa ham ma'lumot qoladi):
  // foydalanuvchi, unga yuborilganlar ro'yxati va tarixi. Qaytarib bo'lmaydi
  api.delete("/drivers/:chatId", (req, res) => {
    if (!store.purgeDriver(Number(req.params.chatId))) throw httpError(404, "Haydovchi topilmadi");
    res.json({ ok: true });
  });

  // { blocked } — bloklash / blokdan chiqarish (Azimjon, 2026-11-09). Blok shu odamning Telegram id, username va raqamiga
  // qo'yiladi (store.banDriver): boshqa akkaunt o'sha username yoki raqam bilan kelsa ham bloklangan. Bot va web unga
  // «Uzr, sizga xizmat ko'rsata olmaymiz!» deydi, yuk yuborilmaydi. Adminni bloklab bo'lmaydi (avval admin huquqini olish).
  // { isAdmin } — Mini App'dagi «🛠 Boshqaruv» huquqi. Admin belgisi FAQAT shu yerdan (localhost) qo'yiladi —
  // internetdagi ilova serveri buni qila olmaydi. Faol / pauza — bu yerdan emas (Azimjon, 2026-11-09: «buni faqat
  // foydalanuvchi hal qiladi»): o'zi botda ⏸ / ▶️, yoki 48 soat kirmasa bot o'zi pauza qiladi (apps/bot idle.js).
  api.patch("/drivers/:chatId", (req, res) => {
    const chatId = Number(req.params.chatId);
    const body = req.body ?? {};
    const driver = store.getDriver(chatId);
    if (!driver) throw httpError(404, "Haydovchi topilmadi");
    if ("active" in body) throw httpError(400, "Faol / pauzani faqat foydalanuvchining o'zi o'zgartiradi (botda ⏸ Pauza / ▶️ Davom ettirish)");
    if ("blocked" in body) {
      const blocked = bool(body.blocked, "blocked");
      if (blocked && isAdmin(driver, parseAdminIds(env.ADMIN_IDS))) throw httpError(409, "Adminni bloklab bo'lmaydi — avval admin huquqini oling");
      const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 500) || null : null;
      if (blocked) {
        store.banDriver(chatId, { reason });
        store.addBotNotice?.(chatId, "banned");
      } else {
        store.unbanDriver(chatId);
        store.addBotNotice?.(chatId, "unbanned");
      }
      res.json({ ...store.getDriver(chatId), banned: store.banOf(store.getDriver(chatId)) });
      return;
    }
    if ("plan" in body) {
      // Obuna: free | pro | max (roles.js planAllows, 2026-11-27). Faqat boshqaruv markazidan
      if (!PLAN_IDS.includes(body.plan)) throw httpError(400, `plan: ${PLAN_IDS.join(" | ")}`);
      // days — necha kunga (berilmasa yoki 0 — muddatsiz)
      const days = Number(body.days) > 0 ? Math.min(3660, Math.round(Number(body.days))) : null;
      res.json(store.saveDriver(chatId, { plan: body.plan, planUntil: days ? Date.now() + days * 86_400_000 : null, planDays: days, why: "admin" }));
      return;
    }
    if (!("isAdmin" in body)) throw httpError(400, "isAdmin, plan yoki blocked kerak");
    if (body.isAdmin === true && store.banOf(driver)) throw httpError(409, "Bloklangan foydalanuvchini admin qilib bo'lmaydi — avval blokdan chiqaring");
    res.json(store.saveDriver(chatId, { isAdmin: bool(body.isAdmin, "isAdmin"), why: "admin" })); // tarixda: «boshqaruv markazidan»
  });

  // Haydovchilar web'ini shu haydovchi nomidan ochish (sinash uchun, Telegram'ga kirmasdan).
  // Token manzilning ?t= qismida (avval #token= edi): nginx «bo'shqina» kelsa /admin'ga yo'naltiradi,
  // manzilda biror parametr bo'lsa — yo'naltirmaydi (# qismi nginx'ga ko'rinmaydi). 12 soat amal qiladi.
  api.post("/drivers/:chatId/web-link", (req, res) => {
    if (!sessions || !publicUrl) throw httpError(503, "Haydovchilar web'i ishga tushmagan");
    const chatId = Number(req.params.chatId);
    if (!store.getDriver(chatId)) throw httpError(404, "Haydovchi topilmadi");
    res.json({ url: `${publicUrl}/?t=${sessions.issue(chatId, { ttl: 12 * 60 * 60 })}` });
  });

  // --- Obuna narxlari va to'lovlar (2026-11-27; @yuk/store plans.js) ---
  // Narx / muddat / rekvizit — sayt (yuk.gtpro.uz), Mini App va yordamchi akkaunt shu sozlamadan o'qiydi.
  // To'lov cheklarini yordamchi qabul qiladi (apps/collector opsResponder.js); qarorni egasi Telegram'da (/tolov N ha|yoq)
  // yoki shu yerda beradi — foydalanuvchiga xabarni baribir yordamchi yozadi (store.paymentNotices, ≤ 1 daqiqa)
  // Tahrir uchun — odatdagi narxlar (chegirmasiz); discount — hozir amal qilayotgan chegirma bo'lsa, amaldagi narxlar
  api.get("/plan-settings", (req, res) => {
    const now = store.planSettings();
    res.json({ ...(store.planSettingsBase?.() ?? now), discount: now.discount ? { title: now.discount.title, until: now.discount.until, prices: now.prices, week: now.week, year: now.year } : null });
  });
  api.put("/plan-settings", (req, res) => res.json(store.setPlanSettings(req.body ?? {})));

  // --- Aksiyalar va chegirmalar (2026-12-10; @yuk/store promos.js) ---
  // Server faqat rejani bazaga yozadi; vaqti kelganda xabarni BOT yuboradi (apps/bot/src/promos.js, har 30 s tekshiradi) —
  // bot alohida jarayon, shuning uchun bu yerda Telegram'ga hech narsa yuborilmaydi. Chegirma narxi esa store.planSettings()
  // ichida hisoblanadi: sayt, Mini App va yordamchi akkaunt uni o'zi ko'radi.
  const promoView = () => ({ items: store.listPromos(), codes: store.listPromoCodes(), base: store.planSettingsBase(), days: store.planSettingsBase().days });
  const promoOf = (req) => {
    const promo = store.getPromo(Number(req.params.id));
    if (!promo) throw httpError(404, "Aksiya topilmadi");
    return promo;
  };
  const dropPromoImage = (promo) => promo.image && rmSync(path.join(promoDir, promo.image), { force: true });
  api.get("/promos", (req, res) => res.json(promoView()));
  api.post("/promos", (req, res) => {
    const saved = store.savePromo(req.body ?? {});
    if (!saved.ok) throw httpError(400, saved.error);
    res.status(201).json({ ...promoView(), id: saved.promo.id });
  });
  api.put("/promos/:id", (req, res) => {
    const saved = store.savePromo(req.body ?? {}, promoOf(req).id);
    if (!saved.ok) throw httpError(400, saved.error);
    res.json({ ...promoView(), id: saved.promo.id });
  });
  // { on: false } — to'xtatish (chegirma narxi darhol odatdagiga qaytadi, yuborilmaganlarga yuborilmaydi); true — davom
  api.patch("/promos/:id", (req, res) => {
    store.setPromoStatus(promoOf(req).id, bool(req.body?.on, "on"));
    res.json(promoView());
  });
  api.delete("/promos/:id", (req, res) => {
    const promo = promoOf(req);
    dropPromoImage(promo);
    store.deletePromo(promo.id);
    res.json(promoView());
  });
  // Bot keyingi aylanishda (≤ 30 s) adminlarga sinov nusxasini yuboradi
  api.post("/promos/:id/test", (req, res) => {
    store.askPromoTest(promoOf(req).id);
    res.json({ ok: true, admins: store.promoTesters().length });
  });
  // Promokodlar: kodni foydalanuvchi yordamchi akkauntga yozadi — faqat unga, bitta to'lovga arzon narx
  api.post("/promo-codes", (req, res) => {
    const saved = store.savePromoCode(req.body ?? {});
    if (!saved.ok) throw httpError(400, saved.error);
    res.status(201).json(promoView());
  });
  api.patch("/promo-codes/:id", (req, res) => {
    if (!store.setPromoCodeStatus(Number(req.params.id), bool(req.body?.on, "on"))) throw httpError(404, "Promokod topilmadi");
    res.json(promoView());
  });
  api.delete("/promo-codes/:id", (req, res) => {
    if (!store.deletePromoCode(Number(req.params.id))) throw httpError(404, "Promokod topilmadi");
    res.json(promoView());
  });
  // Rasm: so'rov tanasi — faylning o'zi (JSON emas), shuning uchun express.raw. Turi sarlavhadan emas, fayl boshidagi
  // «imzo» baytlaridan aniqlanadi (boshqa narsa rasm deb yuklanmasin). Telegram rasm chegarasi 10 MB, bizda 5 MB.
  api.put("/promos/:id/image", express.raw({ type: () => true, limit: "5mb" }), (req, res) => {
    const promo = promoOf(req);
    const body = Buffer.isBuffer(req.body) ? req.body : null;
    const ext = !body || body.length < 12 ? null
      : body[0] === 0xff && body[1] === 0xd8 ? "jpg"
      : body.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? "png"
      : body.subarray(0, 4).toString("latin1") === "RIFF" && body.subarray(8, 12).toString("latin1") === "WEBP" ? "webp"
      : null;
    if (!ext) throw httpError(400, "Rasm JPG, PNG yoki WEBP bo'lishi kerak");
    mkdirSync(promoDir, { recursive: true });
    dropPromoImage(promo);
    const name = `${promo.id}-${Date.now().toString(36)}.${ext}`; // har safar yangi nom — brauzer eskisini keshdan ko'rsatmaydi
    writeFileSync(path.join(promoDir, name), body);
    store.setPromoImage(promo.id, name);
    res.json(promoView());
  });
  api.delete("/promos/:id/image", (req, res) => {
    const promo = promoOf(req);
    dropPromoImage(promo);
    store.setPromoImage(promo.id, null);
    res.json(promoView());
  });
  api.get("/promos/:id/image", (req, res) => {
    const promo = promoOf(req);
    const file = promo.image ? path.join(promoDir, path.basename(promo.image)) : null;
    if (!file || !existsSync(file)) throw httpError(404, "Rasm yo'q");
    res.set("cache-control", "private, max-age=3600").sendFile(file);
  });

  // Do'stlarni taklif qilish (referrals.js): shartlar (nechta do'stga necha kun Pro) va eng ko'p taklif qilganlar
  api.get("/invite-settings", (req, res) => res.json(store.inviteSettings()));
  api.put("/invite-settings", (req, res) => res.json(store.setInviteSettings(req.body ?? {})));
  // ⭐ Yulduzlar: narxlar (necha yulduzga qaysi obuna) va jami; qo'lda berish / ayirish
  // Yulduz hisob-kitobi tekshiruvi (har yozuv o'z asosi bilan) + oxirgi zaxira nusxa (2026-12-13)
  api.get("/star-audit", (req, res) => {
    const read = (key) => {
      try {
        return JSON.parse(store.getSetting(key) ?? "null");
      } catch {
        return null;
      }
    };
    const backup = read("backup_last");
    const failed = read("backup_error");
    res.json({ audit: store.starAudit(), backup, backupError: failed && (!backup || failed.at > backup.at) ? failed : null });
  });
  api.get("/star-settings", (req, res) => res.json({ ...store.starSettings(), totals: store.starTotals() }));
  api.put("/star-settings", (req, res) => res.json({ ...store.setStarSettings(req.body ?? {}), totals: store.starTotals() }));
  // «Yulduzlar» sahifasi: sozlamalar, missiyalar, kimda nechta, oxirgi harakatlar
  const starsView = () => ({
    settings: store.starSettings(), totals: store.starTotals(), kinds: MISSION_KINDS,
    missions: store.listMissions(), holders: store.starHolders(), log: store.starLog(),
  });
  api.get("/stars", (req, res) => res.json(starsView()));
  api.post("/star-missions", (req, res) => {
    const saved = store.saveMission(req.body ?? {});
    if (saved.error) throw httpError(400, saved.error);
    res.json(starsView());
  });
  api.patch("/star-missions/:id", (req, res) => {
    if (!store.setMissionOn(Number(req.params.id), bool(req.body?.on, "on"))) throw httpError(404, "Missiya topilmadi");
    res.json(starsView());
  });
  api.delete("/star-missions/:id", (req, res) => {
    if (!store.deleteMission(Number(req.params.id))) throw httpError(404, "Missiya topilmadi");
    res.json(starsView());
  });
  // «/stars/grant» (bitta odamga to'g'ridan-to'g'ri yulduz berish) 2026-12-13 da olib tashlandi — o'rniga yulduz promokodi (promos.js)
  api.post("/drivers/:chatId/stars", (req, res) => {
    const chatId = Number(req.params.chatId);
    const amount = Math.round(Number(req.body?.amount));
    if (!Number.isFinite(amount) || amount === 0 || Math.abs(amount) > 100000) throw httpError(400, "Yulduz soni noto'g'ri");
    if (amount < 0 && store.starBalance(chatId) + amount < 0) throw httpError(400, "Hisobida buncha yulduz yo'q");
    const balance = store.addStars(chatId, amount, "admin", null, { type: "earn", why: "admin" });
    if (balance == null) throw httpError(404, "Foydalanuvchi topilmadi");
    res.json({ ok: true, balance });
  });
  api.get("/inviters", (req, res) => res.json({ totals: store.inviteTotals(), items: store.listInviters({ limit: 100 }) }));
  const SHARE_GAP_SEC = 5;
  // «📣 E'lonlarni tashqi guruhlarga tarqatish» (store shares.js). Ikki bosqichli boshqaruv (Azimjon, 2026-12-05): ulangan
  // akkauntlar — har biri «shu akkauntdan foydalanish» tugmasi bilan; foydalanilayotgan akkaunt ostida — u a'zo bo'lgan
  // guruhlar, har biri «shu guruhga jo'natilsin» tugmasi bilan. Yuboradigan — collector (o'sha akkaunt jarayoni)
  const shareView = () => {
    const settings = store.shareSettings();
    return {
      settings,
      ourGroup: store.shareOurGroup?.() ?? null, // xabar oxiridagi guruhimiz (o'zgarmas) — belgining yonida ko'rsatiladi
      bot: store.getSetting?.("bot_username") ?? null,
      accounts: (store.listTgAccounts?.() ?? []).map((a) => {
        const use = settings.accounts.includes(a.name);
        return { name: a.name, username: a.username ?? null, firstName: a.firstName ?? null, status: a.status ?? null, use, groups: use ? store.shareGroups(a.name) : [] };
      }),
      history: store.shareHistory({ limit: 40 }),
      hourly: settings.accounts[0] ? store.hourlyAdView(settings.accounts[0]) : null, // «🕐 Soatlik e'lon» (store hourlyAds.js)
    };
  };
  const shareAccount = (req) => {
    const name = String(req.body?.account ?? "");
    if (!(store.listTgAccounts?.() ?? []).some((a) => a.name === name)) throw httpError(400, "Bunday Telegram akkaunt ulanmagan");
    return name;
  };
  api.get("/share", (req, res) => res.json(shareView()));

  // --- «📱 Ilova» bo'limi (2026-12-05, Azimjon: «ilovalar uchun alohida boshqaruv … holatlarini yozib borsin, boshqarsin») ---
  // Kim ilovada, qaysi qurilma va versiyada, pauzadami, bildirishnoma oladimi; amallar: qurilmani chiqarish, pauza,
  // bildirishnomani o'chirish, xabar yuborish. Hodisalar (kirdi / chiqdi / pauza …) — user_events (app_*)
  const DAY_MS = 24 * 60 * 60 * 1000;
  const appView = () => {
    const users = store.appUsers();
    const release = appRelease();
    const versions = {};
    for (const u of users) for (const d of u.devices) if (d.active) versions[d.version ?? 0] = (versions[d.version ?? 0] ?? 0) + 1;
    const withDevice = users.filter((u) => u.activeDevices > 0);
    return {
      release: release ? { version: release.version, versionCode: release.versionCode, size: release.size ?? null, builtAt: release.builtAt ?? null } : null,
      pushReady: Boolean(pushSender()),
      stats: {
        users: withDevice.length,
        online: withDevice.filter((u) => u.online).length,
        today: withDevice.filter((u) => u.seenAt && Date.now() - u.seenAt < DAY_MS).length,
        devices: withDevice.reduce((n, u) => n + u.activeDevices, 0),
        push: withDevice.filter((u) => u.pushTokens > 0).length,
        paused: withDevice.filter((u) => !u.appActive).length,
        outdated: release ? withDevice.filter((u) => u.version && u.version < release.versionCode).length : 0,
        versions,
      },
      users,
      events: store.appEvents({ limit: 80 }),
    };
  };
  const appUser = (req) => {
    const chatId = Number(req.params.chatId);
    if (!store.getDriver(chatId)) throw httpError(404, "Foydalanuvchi topilmadi");
    return chatId;
  };
  // { title, message } → FCM xabari (ilova «yuklar» kanalida ko'rsatadi; bosilsa ilova ochiladi)
  const noticeOf = (body) => {
    const title = String(body?.title ?? "").trim().slice(0, 80);
    const message = String(body?.message ?? "").trim().slice(0, 300);
    if (!title || !message) throw httpError(400, "Sarlavha va matnni yozing");
    return { title, message, channelId: "yuklar", categoryId: "", body: JSON.stringify({ type: "notice" }) };
  };
  async function pushToUser(chatId, data) {
    const send = pushSender();
    if (!send) throw httpError(503, "Bildirishnoma xizmati ulanmagan (Firebase kaliti yo'q)");
    let sent = 0;
    for (const token of store.pushTokensOf?.(chatId) ?? []) {
      const result = await send(token, data).catch(() => "error");
      if (result === "gone") store.dropPushToken?.(token);
      else if (result !== "error") sent++;
    }
    return sent;
  }
  api.get("/app", (req, res) => res.json(appView()));
  // Ilova pauzasi (lenta va bildirishnoma) — bot pauzasidan alohida
  api.patch("/app/users/:chatId", (req, res) => {
    const chatId = appUser(req);
    const appActive = bool(req.body?.appActive, "appActive");
    store.saveDriver(chatId, { appActive });
    store.logEvent(chatId, appActive ? "app_resumed" : "app_paused", { by: "admin" });
    res.json(appView());
  });
  // Bitta qurilmani chiqarish (o'sha telefondagi ilova kirish ekraniga qaytadi)
  api.delete("/app/users/:chatId/devices/:id", (req, res) => {
    const chatId = appUser(req);
    if (!store.revokeAppDevice(chatId, String(req.params.id), { by: "admin" })) throw httpError(404, "Qurilma topilmadi yoki allaqachon chiqarilgan");
    res.json(appView());
  });
  // Hamma qurilmadan chiqarish + bildirishnoma tokenlari
  api.delete("/app/users/:chatId/devices", (req, res) => {
    const chatId = appUser(req);
    store.revokeAppDevicesOf(chatId, { by: "admin" });
    store.dropPushTokensOf?.(chatId);
    res.json(appView());
  });
  // Faqat bildirishnomani o'chirish (telefon tokenlari o'chadi; ilova qayta ochilganda yana ulanadi)
  api.delete("/app/users/:chatId/push", (req, res) => {
    const chatId = appUser(req);
    store.dropPushTokensOf?.(chatId);
    store.logEvent(chatId, "app_push_off", { by: "admin" });
    res.json(appView());
  });
  // Bitta foydalanuvchiga xabar (bildirishnoma)
  api.post("/app/users/:chatId/push", async (req, res) => {
    const chatId = appUser(req);
    const sent = await pushToUser(chatId, noticeOf(req.body));
    if (!sent) throw httpError(409, "Bu foydalanuvchida bildirishnoma yoqilmagan (telefon tokeni yo'q)");
    store.logEvent(chatId, "app_notice", { title: String(req.body?.title ?? "").slice(0, 80), by: "admin" });
    res.json({ ...appView(), sent });
  });
  // Hamma ilova foydalanuvchilariga xabar (faol qurilmasi va tokeni borlar)
  api.post("/app/push", async (req, res) => {
    const data = noticeOf(req.body);
    let users = 0;
    for (const u of store.appUsers()) {
      if (!u.activeDevices || !u.pushTokens || u.deleted) continue;
      if (await pushToUser(u.chatId, data)) users++;
    }
    res.json({ ...appView(), sentUsers: users });
  });
  api.put("/share/settings", (req, res) => {
    // Ketma-ket ikki xabar orasi o'zgarmas (Azimjon, 2026-12-24: «5 soniyadan o'zgarmasin») — so'rovdagi qiymat olinmaydi
    store.setShareSettings({ ...(req.body ?? {}), gapSec: SHARE_GAP_SEC });
    res.json(shareView());
  });
  // «🕐 Soatlik e'lon»: sozlama, hozir yuborish, pauza, bitta e'lonni guruhlardan olish
  api.put("/share/hourly", (req, res) => {
    const used = store.shareSettings().accounts[0];
    const picked = used ? store.hourlyGroupCount(used) : 0;
    const max = Number(req.body?.maxGroups);
    if (max >= 1 && picked > max) throw httpError(400, `Hozir ${picked} ta guruh tanlangan — avval tanlovni ${max} tagacha kamaytiring`);
    if (!store.setHourlyAd(req.body ?? {})) throw httpError(400, "Boshlanish soati tugash soatidan oldin bo'lsin");
    if (req.body?.enabled === true && used) store.setSharePause(used, null); // yoqildi — pauza ham olinadi
    res.json(shareView());
  });
  api.put("/share/hourly/groups", (req, res) => {
    const result = store.setHourlyGroups(shareAccount(req), req.body?.groups);
    if (result.unknown) throw httpError(400, `${result.unknown} — akkaunt bu guruhga a'zo emas yoki bu o'z guruhimiz`);
    if (result.foreign) throw httpError(400, `${result.foreign} — filtrdan o'tgan yuk guruhi emas`);
    if (!result.ok) throw httpError(400, `1 dan ${result.max} tagacha guruh tanlang`);
    res.json(shareView());
  });
  api.post("/share/hourly/run", (req, res) => {
    const result = store.runHourlyAdNow(shareAccount(req));
    if (result.off) throw httpError(409, "Avval tarqatishni va shu akkauntni yoqing");
    if (!result.ok) throw httpError(409, "Tarqatish pauzada — avval «Pauzani olish»ni bosing");
    res.json(shareView());
  });
  api.delete("/share/hourly/ads/:id", (req, res) => {
    if (store.removeHourlyAd(Number(req.params.id)) == null) throw httpError(404, "Bunday soatlik e'lon yo'q");
    res.json(shareView());
  });
  api.post("/share/hourly/ads/:id/check", (req, res) => {
    const count = store.checkHourlyAd(Number(req.params.id));
    if (count == null) throw httpError(404, "Bunday e'lon yo'q");
    if (!count) throw httpError(409, "Bu e'londan guruhlarda turgan xabar yo'q");
    res.json(shareView());
  });
  api.post("/share/hourly/scan", (req, res) => {
    store.scanHourlyGroups(shareAccount(req), { all: req.body?.all === true });
    res.json(shareView());
  });
  // hours: 1–168 — shuncha to'xtatish; 0 — davom ettirish. Hamma tarqatishga tegishli (yuk beruvchilarniki ham)
  api.post("/share/pause", (req, res) => {
    const account = shareAccount(req);
    const hours = Number(req.body?.hours);
    if (!Number.isFinite(hours) || hours < 0 || hours > 168) throw httpError(400, "Pauza 0 dan 168 soatgacha bo'lsin");
    store.setSharePause(account, hours ? Date.now() + hours * 3_600_000 : null);
    res.json(shareView());
  });
  api.put("/share/accounts", (req, res) => {
    store.setShareAccount(shareAccount(req), bool(req.body?.use, "use"));
    res.json(shareView());
  });
  api.put("/share/targets", (req, res) => {
    const minPlan = PLAN_IDS.includes(req.body?.minPlan) ? req.body.minPlan : undefined;
    const saved = store.saveShareTarget(shareAccount(req), String(req.body?.name ?? "").trim(), {
      enabled: req.body?.enabled,
      gapMin: req.body?.gapMin,
      minPlan,
      title: typeof req.body?.title === "string" ? req.body.title.slice(0, 120) : undefined,
    });
    if (!saved) throw httpError(400, "Guruh nomi noto'g'ri — @nomi yoki -100… ko'rinishida bo'lsin");
    res.json(shareView());
  });
  api.post("/share/targets/rescan", (req, res) => {
    if (!store.rescanShareTarget(shareAccount(req), String(req.body?.name ?? ""))) throw httpError(404, "Guruh topilmadi");
    res.json(shareView());
  });
  api.get("/payments", (req, res) => res.json({ items: store.listPayments({ limit: 100 }) }));
  api.post("/payments/:id/decide", (req, res) => {
    const ok = bool(req.body?.ok, "ok");
    // ban: true (faqat rad etishda) — pul tushmagan: obuna bekor + akkaunt bloklanadi (admin bloklanmaydi). Hal qilingan
    // (hatto tasdiqlangan) to'lovda ham ishlaydi — pul tushmagani keyin bilinishi mumkin
    const ban = !ok && req.body?.ban === true;
    const id = Number(req.params.id);
    const before = store.getPayment(id);
    if (!before) throw httpError(404, "To'lov topilmadi");
    const reason = typeof req.body?.reason === "string" && req.body.reason.trim() ? req.body.reason.trim() : ban ? "to'lov tushmagan" : null;
    const done = store.decidePayment(id, ok, reason);
    if (!done && !ban) throw httpError(409, "To'lov allaqachon hal qilingan");
    let banned = false;
    if (ban) {
      const user = store.getDriver(before.chatId);
      for (const other of store.listPayments({ status: "open", chatId: before.chatId })) store.decidePayment(other.id, false, reason);
      if (user && user.plan !== "free") store.saveDriver(before.chatId, { plan: "free", why: "admin" });
      // Yulduz xaridi tasdiqlangan bo'lsa — balansda qolgan o'sha yulduzlar ham qaytarib olinadi
      if (before.stars != null) store.revokeStarPayment?.(id, before.chatId);
      if (user && !isAdmin(user, parseAdminIds(env.ADMIN_IDS))) {
        store.banDriver(before.chatId, { reason });
        banned = true;
      }
      // Avval tasdiqlangan to'lov — yordamchi foydalanuvchiga qayta yozishi uchun holat «rad etilgan» ga o'tadi
      if (!done) store.db.prepare("UPDATE payments SET status = 'rejected', reason = ?, decided_at = ? WHERE id = ?").run(reason, Date.now(), id);
    }
    res.json({ ...store.getPayment(id), banned });
  });
  api.get("/payments/:id/receipt", (req, res) => {
    const payment = store.getPayment(Number(req.params.id));
    const file = payment?.receipt && receiptsDir ? path.resolve(path.dirname(path.dirname(path.dirname(receiptsDir))), payment.receipt) : null;
    // Faqat cheklar papkasi ichidagi fayl
    if (!file || !file.startsWith(receiptsDir + path.sep) || !existsSync(file)) throw httpError(404, "Chek fayli yo'q");
    res.set("cache-control", "private, max-age=3600").sendFile(file);
  });

  // --- Manbalar (collector kuzatadigan guruhlar; o'zgarish keyingi aylanishda kuchga kiradi) ---
  // Foydalanuvchi qo'shgan manbada (bot «➕ Guruh qo'shish», 2026-11-10): addedByUser — kim (ism, username), trial —
  // sinov boshlanganidan beri nechta yuk e'loni (store.trialStats; faqat sinovdagilarda)
  api.get("/sources", (req, res) => {
    const stats = store.sourceStats({ maxAgeMs: METRICS_TTL_MS, background: true }); // og'ir (posts 24 soat, ~2 s) — eskisi darhol, yangisi fonda
    const empty = { posts: 0, duplicates: 0, loads: 0, deliveries: 0, lastPostAt: null, live: 0, delaySec: null };
    // Oxirgi 7 tugagan kun (source_days; server fonda to'ldiradi): days — har kun { posts, uniq, loads, deliveries } yoki null
    const dialogMembers = store.dialogMembers?.() ?? new Map();
    const week = store.sourceDays?.({ days: 7 }) ?? { days: [], ready: 0, sources: {} };
    const blankDays = week.days.map((day, i) => (i >= week.days.length - week.ready ? { day, posts: 0, uniq: 0, loads: 0, deliveries: 0 } : null));
    const userOf = (chatId) => {
      if (chatId == null) return null;
      const user = store.getDriver(chatId);
      return { chatId, name: user?.name ?? null, username: user?.username ?? null };
    };
    res.json({
      items: store.listSources().map((s) => ({
        ...s,
        stats: stats[s.name] ?? empty,
        days: week.sources[s.name] ?? blankDays,
        members: s.members ?? dialogMembers.get(s.name.toLowerCase()) ?? null,
        addedByUser: userOf(s.addedBy),
        trial: s.checkState === "trial" && store.trialStats ? store.trialStats(s.name, s.checkAt) : null,
      })),
    });
  });

  // Raqamli id (yopiq guruh) — collector yozgan akkauntlar guruhlari ro'yxatidan (tg_dialogs): qaysi akkaunt o'qiydi
  // va guruh nomi. account berilsa — o'sha akkaunt a'zo bo'lishi shart; berilmasa — asosiy, u a'zo bo'lmasa — a'zo bo'lgani.
  // Ro'yxat hali umuman yo'q bo'lsa (yangi collector ishlamagan) — avvalgidek asosiy akkauntga
  api.post("/sources", (req, res) => {
    const name = normalizeSourceName(req.body?.name);
    if (!name) throw httpError(400, "Guruh manzili tushunarsiz. Masalan: @guruh_nomi yoki https://t.me/guruh_nomi (yopiq guruh havolasi ishlamaydi)");
    const note = typeof req.body?.note === "string" ? req.body.note.slice(0, 200) : null;
    const options = { note };
    if (name.startsWith("-")) {
      const wanted = typeof req.body?.account === "string" && req.body.account ? req.body.account : null;
      const dialogs = store.findTgDialog?.(name) ?? [];
      const dialog = wanted ? dialogs.find((d) => d.account === wanted) : dialogs[0];
      if (wanted && !dialog) throw httpError(400, `«${wanted}» akkaunti bu guruhga a'zo emas (yoki ro'yxati eskirgan — «Ro'yxatni yangilash» ni bosing)`);
      const known = (store.listTgAccounts?.() ?? []).some((a) => a.dialogsAt != null);
      if (!dialog && known) {
        throw httpError(400, "Bu id hech bir akkauntning guruhlari ro'yxatida yo'q: avval akkauntni guruhga qo'shing, keyin «Ro'yxatni yangilash» ni bosing");
      }
      if (dialog) {
        Object.assign(options, {
          account: dialog.account === MAIN_TG_ACCOUNT ? null : dialog.account,
          title: dialog.title || null,
          chatType: dialog.type === "kanal" ? "channel" : "group",
          members: dialog.members,
        });
      }
    }
    // 2026-11-27 (Azimjon: «bizda shartlarimizga tushishi kerak emasmi?»): qo'lda qo'shilgani ham foydalanuvchinikidek
    // tekshiriladi — collector oxirgi xabarlarini ko'radi (probe.js), ochig'i keyin 24 soatlik sinov; o'tmasa o'chiriladi
    const added = store.addUserSource({
      name,
      chatId: null,
      title: options.title ?? null,
      members: options.members ?? null,
      chatType: options.chatType ?? null,
      account: options.account ?? null,
      note: note ?? "boshqaruv markazi qo'shdi",
    });
    res.status(added ? 201 : 200).json({ name, added, account: options.account ?? null });
  });

  // --- Majburiy a'zolik (requiredChats.js): bot faqat shu kanal/guruh a'zolariga ishlaydi; ilovaga kirish ham ---
  // source: "dashboard" — shu yerda o'zgartirilgan; "env" — hali .env REQUIRED_CHATS dagisi (birinchi o'zgarishda ko'chadi)
  const envChats = () => readChats(env.REQUIRED_CHATS).map((ref) => ({ ref, id: null, title: ref, type: null, url: ref.startsWith("@") ? `https://t.me/${ref.slice(1)}` : null, addedAt: null }));
  const requiredView = () => {
    const saved = store.requiredChats();
    return { items: saved ?? envChats(), source: saved ? "dashboard" : "env", max: REQUIRED_MAX };
  };
  api.get("/required-chats", (req, res) => res.json(requiredView()));
  api.post("/required-chats", async (req, res) => {
    const list = store.requiredChats() ?? envChats();
    if (list.length >= REQUIRED_MAX) throw httpError(400, `Ko'pi bilan ${REQUIRED_MAX} ta kanal/guruh`);
    const chat = await resolveRequiredChat(env.BOT_TOKEN?.trim(), req.body?.link, { fetchImpl: telegramFetch });
    const same = (c) => c.ref.toLowerCase() === chat.ref.toLowerCase() || (c.id != null && c.id === chat.id);
    if (list.some(same)) throw httpError(400, `«${chat.title}» ro'yxatda allaqachon bor`);
    store.setRequiredChats([...list, { ...chat, addedAt: Date.now() }]);
    res.status(201).json(requiredView());
  });
  api.delete("/required-chats/:ref", (req, res) => {
    const list = store.requiredChats() ?? envChats();
    const next = list.filter((c) => c.ref.toLowerCase() !== String(req.params.ref).toLowerCase());
    if (next.length === list.length) throw httpError(404, "Bunday kanal/guruh ro'yxatda yo'q");
    store.setRequiredChats(next);
    res.json(requiredView());
  });

  // --- Collector'ning Telegram akkauntlari (tgAccounts.js, 2026-11-13) ---
  // Kirish (kod, 2FA) — faqat egasi o'zi: Mini App (public.js /pub/admin/tg-accounts/login) yoki serverda terminalda;
  // bu yerda faqat holat va a'zo bo'lgan guruhlar ro'yxati.
  // dialogs[].added — shu guruh allaqachon manba bo'lsa, uning nomi (id yoki @username bo'yicha)
  api.get("/tg-accounts", (req, res) => {
    const sources = store.listSources();
    const byName = new Map(sources.map((s) => [s.name.toLowerCase(), s.name]));
    const perAccount = {};
    for (const s of sources) perAccount[s.account ?? MAIN_TG_ACCOUNT] = (perAccount[s.account ?? MAIN_TG_ACCOUNT] ?? 0) + 1;
    const collector = processes.list().find((p) => p.name === "collector") ?? null;
    res.json({
      accounts: (store.listTgAccounts?.() ?? []).map((a) => ({ ...a, sources: perAccount[a.name] ?? 0, scan: store.dialogScanSummary?.(a.name) ?? null })),
      dialogs: (store.tgDialogs?.() ?? []).map((d) => ({
        ...d,
        added: byName.get(d.peerId) ?? (d.username ? (byName.get(`@${d.username.toLowerCase()}`) ?? null) : null),
      })),
      // Manbaga biriktirilgan, lekin bazada yo'q akkaunt (sessiyasi o'chirilgan) — sahifa ogohlantiradi
      orphans: Object.keys(perAccount).filter((name) => name !== MAIN_TG_ACCOUNT && !(store.listTgAccounts?.() ?? []).some((a) => a.name === name)),
      refreshRequestedAt: store.dialogsRefreshRequest?.() ?? null,
      collector: collector ? { status: collector.status } : null,
    });
  });

  // «🔎 Auto scan» (2026-11-13): shu akkauntning hali manba bo'lmagan guruh/kanallari «➕ Guruh qo'shish» tekshiruvidan
  // o'tadi (collector live.js scanNext, 30 soniyada bittadan, shu akkaunt bilan); o'tgani — 24 soatlik sinovga.
  // Akkaunt egasiga xabar yuborilmaydi. Navbat tugaguncha qayta bosish — shunchaki davom etadi
  api.post("/tg-accounts/:name/scan", (req, res) => {
    const account = (store.listTgAccounts?.() ?? []).find((a) => a.name === req.params.name);
    if (!account) throw httpError(404, "Bunday akkaunt yo'q");
    if (account.status !== "ok") throw httpError(409, "Akkaunt hozir ishlamayapti — u ulangach tekshiriladi");
    if (!account.scanRequestedAt) store.requestAccountScan(account.name);
    res.json({ scan: store.dialogScanSummary(account.name) });
  });

  // «Ro'yxatni yangilash»: ishlab turgan collector har akkaunt guruhlarini 1 daqiqa ichida qayta oladi
  api.post("/tg-accounts/refresh", (req, res) => {
    res.json({ requestedAt: store.requestDialogsRefresh() });
  });

  // A'zo bo'lish navbati: collector 5 daqiqada bittadan, kuniga ko'pi bilan 15 ta qo'shiladi (apps/collector live.js)
  // join-all — kuzatilayotgan, akkaunt a'zo bo'lmagan va hali navbatda / so'rovda bo'lmagan hamma guruh
  // Sinovdagi foydalanuvchi manbasi kirmaydi: kuniga 15 talik a'zolik limiti sinovdan o'tmagan guruhga ketmasin.
  // Qo'shimcha akkaunt o'qiydigan yopiq guruh ham kirmaydi (unga akkauntni odam qo'shadi)
  api.post("/sources/join-all", (req, res) => {
    const names = store
      .listSources()
      .filter((s) => s.enabled && !s.account && s.joined !== true && !["wanted", "requested", "joined"].includes(s.joinState) && !["probe", "trial"].includes(s.checkState))
      .map((s) => s.name);
    for (const name of names) store.requestJoin(name);
    res.json({ queued: names.length });
  });

  api.post("/sources/:name/join", (req, res) => {
    const state = store.requestJoin(req.params.name);
    if (!state) throw httpError(404, "Manba topilmadi");
    if (state === "account") throw httpError(409, "Bu yopiq guruhni qo'shimcha akkaunt o'qiydi (u guruhga a'zo) — asosiy akkaunt a'zo bo'lmaydi");
    res.json({ state });
  });

  api.delete("/sources/:name/join", (req, res) => {
    if (!store.cancelJoin(req.params.name)) throw httpError(409, "Bu guruh navbatda emas (collector allaqachon urinib bo'lgan bo'lishi mumkin)");
    res.json({ ok: true });
  });

  // { enabled } — kuzatish; { voice } — ochiq guruhning ovozli xabarlari matnga o'giriladimi (yopiq guruhga 409: u doim tekshiriladi)
  api.patch("/sources/:name", (req, res) => {
    const body = req.body ?? {};
    if (!("enabled" in body) && !("voice" in body)) throw httpError(400, "enabled yoki voice kerak");
    if ("voice" in body) {
      if (!String(req.params.name).startsWith("@")) throw httpError(409, "Yopiq guruhning ovozli xabarlari doim tekshiriladi");
      if (!store.setSourceVoice(req.params.name, bool(body.voice, "voice"))) throw httpError(404, "Manba topilmadi");
    }
    if ("enabled" in body && !store.setSourceEnabled(req.params.name, bool(body.enabled, "enabled"))) throw httpError(404, "Manba topilmadi");
    res.json({ ok: true });
  });

  api.delete("/sources/:name", (req, res) => {
    if (!store.removeSource(req.params.name)) throw httpError(404, "Manba topilmadi");
    res.json({ ok: true });
  });

  // --- AI kalitlari (bot har 15 s da qayta o'qiydi — qayta ishga tushirish shart emas) ---
  // Kalitning o'zi hech qachon javobga qo'shilmaydi: faqat "…a1B2"
  const access = () => ({ secret, env });
  const validProvider = (id) => {
    if (!ai.has(id)) throw httpError(400, "Noma'lum AI provayderi");
    return id;
  };
  async function modelsOr400(provider, key) {
    try {
      return await ai.listModels(provider, key);
    } catch (error) {
      throw httpError(400, ai.describe(provider, error));
    }
  }
  function storedKey(id) {
    const key = store.getAiKey(Number(id), access());
    if (!key) throw httpError(404, "Kalit topilmadi");
    if (!key.apiKey) throw httpError(400, key.problem);
    return key;
  }

  api.get("/ai", (req, res) => {
    res.json({ keys: store.listAiKeys(access()), providers: ai.providers, parallel: Number(env.PARSER_PARALLEL) || 8 });
  });

  // Kalitni tekshirish va modellar ro'yxati (bepul limitdan so'rov sarflamaydi)
  api.post("/ai/models", async (req, res) => {
    res.json({ models: await modelsOr400(validProvider(req.body?.provider), validKey(req.body?.key)) });
  });

  api.post("/ai/keys", async (req, res) => {
    const provider = validProvider(req.body?.provider);
    const key = validKey(req.body?.key);
    const models = validModels(req.body?.models);
    if (store.findAiKey(provider, key, access())) throw httpError(409, "Bu kalit allaqachon qo'shilgan — yangi modelni o'sha kalitning o'ziga qo'shing");
    await modelsOr400(provider, key); // kalit haqiqatan ishlayaptimi
    const id = store.addAiKey({ provider, label: validLabel(req.body?.label), apiKey: key, models }, secret);
    res.status(201).json({ id });
  });

  api.patch("/ai/keys/:id", (req, res) => {
    const body = req.body ?? {};
    const fields = {};
    if ("label" in body) fields.label = validLabel(body.label);
    if ("enabled" in body) fields.enabled = bool(body.enabled, "enabled");
    if ("models" in body) fields.models = validModels(body.models);
    if (!store.updateAiKey(Number(req.params.id), fields)) throw httpError(404, "Kalit topilmadi");
    res.json({ ok: true });
  });

  api.delete("/ai/keys/:id", (req, res) => {
    if (!store.removeAiKey(Number(req.params.id))) throw httpError(404, "Kalit topilmadi");
    res.json({ ok: true });
  });

  // Saqlangan kalit bilan modellar ro'yxati — yana model qo'shish uchun
  api.get("/ai/keys/:id/models", async (req, res) => {
    const key = storedKey(req.params.id);
    res.json({ models: await modelsOr400(key.provider, key.apiKey) });
  });

  function keyModel(req) {
    const key = storedKey(req.params.id);
    const model = String(req.body?.model ?? "");
    if (!key.models.some((m) => m.model === model)) throw httpError(400, "Bu model shu kalitga qo'shilmagan");
    return { key, model };
  }

  // Bitta haqiqiy so'rov bilan sinov (bepul limitdan 1 ta so'rov sarflanadi).
  // Muvaffaqiyatli bo'lsa — model ishlayapti: «dam olyapti» bekor qilinadi, bot uni darhol qayta ishlatadi
  api.post("/ai/keys/:id/test", async (req, res) => {
    const { key, model } = keyModel(req);
    let result;
    try {
      result = await ai.test(key.provider, model, key.apiKey);
    } catch (error) {
      result = { ok: false, model, error: ai.describe(key.provider, error), loads: [] };
    }
    if (result.ok) store.wakeAiSlot(`${key.id}:${model}`);
    res.json({ ...result, woke: Boolean(result.ok) });
  });

  // «Muammoli» belgisini qo'lda olib tashlash (xatolar hisobi noldan boshlanadi)
  api.post("/ai/keys/:id/reset", (req, res) => {
    const { key, model } = keyModel(req);
    store.resetAiSlotHealth(`${key.id}:${model}`);
    res.json({ ok: true });
  });

  // --- Jarayonlar: bot va collector ---
  api.get("/processes", (req, res) => res.json({ items: processes.list() }));

  api.post("/processes/:name/:action", async (req, res) => {
    const { name, action } = req.params;
    if (!["start", "stop", "restart"].includes(action)) throw httpError(404, "Noma'lum amal");
    res.json(await processes[action](name));
  });

  api.get("/processes/:name/logs", (req, res) => res.json(processes.logs(req.params.name, Number(req.query.after) || 0)));

  api.use((req, res, next) => next(httpError(404, "Topilmadi")));
  app.use("/api", api);

  // Tayyor boshqaruv markazi (npm run admin:build) — shu server orqali: http://localhost:3000/admin
  if (adminDist && existsSync(path.join(adminDist, "index.html"))) {
    const page = path.join(adminDist, "index.html");
    app.get("/", (req, res) => res.redirect("/admin/"));
    // assets/ — nomida xesh bor (har build'da yangi nom): brauzer bir marta yuklab, qayta so'ramaydi (2026-12-14)
    app.use("/admin/assets", express.static(path.join(adminDist, "assets"), { index: false, immutable: true, maxAge: "365d" }));
    app.use("/admin", express.static(adminDist, { index: false }));
    // /admin/yuklar kabi sahifalar — bitta index.html, sahifani React o'zi tanlaydi
    app.get(/^\/admin(\/.*)?$/, (req, res) => res.sendFile(page));
  } else {
    app.get(/^\/(admin(\/.*)?)?$/, (req, res) =>
      res.status(503).type("text").send("Boshqaruv markazi hali yig'ilmagan. YukPlatform papkasida: npm start (yoki npm run admin:build)"),
    );
  }

  // eslint-disable-next-line no-unused-vars
  app.use((error, req, res, next) => {
    // express.json buzilgan JSON uchun 400 beradi (error.status) — bu brauzer xatosi, server emas
    const status = error.status ?? error.statusCode ?? 500;
    if (status >= 500) {
      console.error(error);
      errors.add({ source: "api", level: "error", kind: "server", text: `${req.method} ${req.originalUrl.split("?")[0]}: ${error.message}`, details: error.stack });
    }
    res.status(status).json({ error: status >= 500 ? `Server xatosi: ${error.message}` : error.message });
  });

  return app;
}

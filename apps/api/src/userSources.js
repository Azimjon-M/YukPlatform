// Ilova / Mini App uchun «➕ Guruh qo'shish» (GET/POST /pub/me/sources).
// Botdagi userSources.js qoidalari bilan bir xil: ochiq (@nom, t.me/nom) — Bot API getChat bilan, yopiq (t.me/+…, t.me/c/…) —
// foydalanuvchi ulagan Telegram akkaunti orqali tekshiriladi va store.addUserSource / addInviteCheck ga yoziladi.
// Collector tekshiruvni (probe → trial → ok/failed) bajaradi; bot foydalanuvchiga yakuniy natijani yozadi.
import { SOURCE_RULES, parseSourceLink } from "@yuk/shared";

const HOUR = 60 * 60 * 1000;
const httpError = (status, message, code = null) => Object.assign(new Error(message), { status, code });
const dateText = (time) => new Date(time).toLocaleDateString("ru-RU", { timeZone: "Asia/Tashkent", day: "2-digit", month: "2-digit" });
const timeText = (time) => new Date(time).toLocaleTimeString("ru-RU", { timeZone: "Asia/Tashkent", hour: "2-digit", minute: "2-digit" });
const untilText = (time) => `${dateText(time)} ${timeText(time)}`;
const labelOf = (s) => (s.title ? `${s.title} (${s.name})` : s.name);
const kindWord = (chatType) => (chatType === "channel" ? "kanal" : chatType === "group" ? "guruh" : "guruh/kanal");

// Telegram Bot API (getChat, getChatMemberCount) — grammy'siz yengil chaqiruv
export function createBotChatApi(token, { fetchImpl = fetch, timeoutMs = 10_000 } = {}) {
  if (!token) return null;
  async function ask(method, body) {
    const response = await fetchImpl(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const json = await response.json().catch(() => null);
    if (!json?.ok) {
      throw Object.assign(new Error(json?.description || `Telegram HTTP ${response.status}`), { error_code: json?.error_code ?? response.status });
    }
    return json.result;
  }
  return {
    getChat: (chatId) => ask("getChat", { chat_id: chatId }),
    getChatMemberCount: (chatId) => ask("getChatMemberCount", { chat_id: chatId }),
  };
}

export function sourceListItem(source, trialStats) {
  return {
    name: source.name,
    title: source.title ?? null,
    chatType: source.chatType ?? null,
    enabled: Boolean(source.enabled),
    checkState: source.checkState ?? null,
    checkAt: source.checkAt ?? null,
    checkUntil: source.checkUntil ?? null,
    checkNote: source.checkNote ?? null,
    loads: source.checkState === "trial" ? (trialStats?.(source.name, source.checkAt)?.loads ?? 0) : null,
    createdAt: source.createdAt ?? null,
  };
}

export function listUserSources(store, chatId, { rules = SOURCE_RULES } = {}) {
  const counts = store.userSourceCounts(chatId);
  const accounts = store.tgAccountsOf?.(chatId) ?? [];
  return {
    sources: store.userSourcesOf(chatId, { limit: 20 }).map((s) => sourceListItem(s, (name, at) => store.trialStats(name, at))),
    counts: {
      checking: counts.checking,
      today: counts.today,
      checkingMax: rules.checkingMax,
      perDay: rules.perDay,
    },
    rules: {
      minLoads: rules.minLoads,
      trialHours: Math.round(rules.trialMs / HOUR),
    },
    hasAccount: accounts.length > 0,
  };
}

// chatApi — getChat/getChatMemberCount; ours — bizning kanal/guruhlar; list — qaytariladigan ro'yxat yangilangan holati
export function createPublicSourceIntake({ chatApi = null, store, log = () => {}, now = Date.now, ours = [], rules = SOURCE_RULES }) {
  const own = new Set(ours.filter(Boolean).map((name) => String(name).replace(/^@/, "").toLowerCase()));
  const trialOf = (name, at) => store.trialStats(name, at);
  const okAccounts = (chatId) =>
    (store.tgAccountsOf?.(chatId) ?? (store.listTgAccounts?.() ?? []).filter((a) => a.addedBy === Number(chatId))).filter((a) => a.status === "ok").map((a) => a.name);

  function checkLimits(chatId) {
    const counts = store.userSourceCounts(chatId);
    if (counts.checking >= rules.checkingMax) {
      throw httpError(429, `Sizda ${counts.checking} ta guruh tekshirilyapti — natijasini kuting, keyin yana qo'shasiz`, "limit");
    }
    if (counts.today >= rules.perDay) {
      throw httpError(429, `Bugun ${counts.today} ta guruh yubordingiz — ertaga yana qo'shishingiz mumkin`, "limit");
    }
    if (counts.all >= rules.allPerDay) {
      throw httpError(429, "Bugun juda ko'p guruh qo'shildi — ertaga qayta urinib ko'ring", "limit");
    }
  }

  async function describe(source) {
    if (!chatApi || (source.chatType && source.title)) return source;
    try {
      const chat = await chatApi.getChat(source.name);
      if (chat.type === "private") return source;
      return { ...source, title: source.title ?? chat.title ?? null, chatType: source.chatType ?? (chat.type === "channel" ? "channel" : "group") };
    } catch {
      return source;
    }
  }

  function existingMessage(source, chatId) {
    const title = labelOf(source);
    const what = kindWord(source.chatType);
    if (source.checkState === "failed") {
      const again = source.checkAt + rules.retryAfterMs;
      if (now() >= again) return { retry: true };
      const why = source.checkNote ? `: ${source.checkNote}` : "";
      throw httpError(409, `Bu ${what} avval ham yuborilgan (${title}) va qo'shilmadi${why}. ${dateText(again)} dan keyin qayta yuborishingiz mumkin`, "rejected");
    }
    const mine = source.addedBy === chatId;
    const head = mine ? `Bu ${what}ni siz allaqachon yuborgansiz: ${title}.` : `Bu ${what} bizda avvaldan mavjud: ${title}.`;
    if (source.checkState === "probe") return { message: `${head} Hozir tekshirilyapti.` };
    if (source.checkState === "trial") {
      const trial = trialOf(source.name, source.checkAt);
      return { message: `${head} Sinovda: ${trial?.loads ?? 0}/${rules.minLoads} yuk e'loni, ${untilText(source.checkUntil)} gacha.` };
    }
    if (!source.enabled) return { message: `${head} Hozir kuzatuvdan o'chirib qo'yilgan.` };
    return { message: `${head} Undagi mos e'lonlar sizga ham keladi.` };
  }

  async function handleExisting(existing, chatId) {
    if (existing.autoScan) {
      if (existing.checkState === "failed") return null;
      store.claimScannedSource(existing.name, chatId);
      const full = await describe(existing);
      const title = labelOf(full);
      let message;
      if (full.checkState === "trial") {
        const trial = trialOf(full.name, full.checkAt);
        message = `✅ ${title} qo'shildi! Sinovda: ${trial?.loads ?? 0}/${rules.minLoads} yuk e'loni, ${untilText(full.checkUntil)} gacha.`;
      } else if (!full.enabled) {
        message = `✅ ${title} qo'shildi. Hozir kuzatuvdan vaqtincha o'chirib qo'yilgan.`;
      } else {
        message = `✅ ${title} qo'shildi! Undagi mos e'lonlar sizga ham keladi.`;
      }
      return { kind: "claimed", message, source: sourceListItem(full, trialOf), ...listUserSources(store, chatId, { rules }) };
    }
    const res = existingMessage(existing, chatId);
    if (res.retry) return null;
    const full = await describe(existing);
    return { kind: "exists", message: existingMessage(full, chatId).message, source: sourceListItem(full, trialOf), ...listUserSources(store, chatId, { rules }) };
  }

  async function addPrivate(chatId, { peerId, account, title, chatType, members }) {
    const existing = store.findSource(peerId);
    if (existing) {
      const reply = await handleExisting({ ...existing, title: existing.title ?? title, chatType: existing.chatType ?? chatType }, chatId);
      if (reply) return reply;
    }
    checkLimits(chatId);
    const source = { name: peerId, title, members, chatType, account };
    if (!store.addUserSource({ ...source, chatId })) throw httpError(502, "Hozir tekshirib bo'lmadi — qayta urinib ko'ring", "later");
    log(`Ilova: foydalanuvchi ${chatId} yopiq guruh qo'shdi: ${peerId} «${title ?? ""}» (${account})`);
    const saved = store.findSource(peerId) ?? { ...source, checkState: "probe", enabled: false, createdAt: now() };
    return {
      ok: true,
      kind: "probe",
      message: `🔎 ${labelOf(source)} qabul qilindi. Oxirgi xabarlarini ko'rib chiqyapmiz — 1–2 daqiqada javob beramiz.`,
      source: sourceListItem(saved, trialOf),
      ...listUserSources(store, chatId, { rules }),
    };
  }

  async function submitPrivate(chatId, { peerId, invite }) {
    const accounts = okAccounts(chatId);
    if (!accounts.length) {
      throw httpError(
        409,
        "Bu yopiq guruh havolasi. Yopiq guruhni qo'shish uchun avval «📡 Telegram akkaunt bog'lash» da shu guruhga a'zo akkauntingizni ulang.",
        "private",
      );
    }
    if (invite) {
      checkLimits(chatId);
      store.addInviteCheck({ chatId, hash: invite, accounts });
      log(`Ilova: foydalanuvchi ${chatId} yopiq guruh taklif havolasini yubordi (${accounts.join(", ")})`);
      return {
        ok: true,
        kind: "queued",
        message: "🔎 Havola qabul qilindi — ulangan akkauntingiz orqali qaysi guruh ekanini aniqlayapmiz, 1 daqiqada natija chiqadi.",
        source: null,
        ...listUserSources(store, chatId, { rules }),
      };
    }
    for (const account of accounts) {
      const dialog = store.tgDialogs({ account }).find((d) => d.peerId === peerId);
      if (dialog) {
        return addPrivate(chatId, { peerId, account, title: dialog.title || null, chatType: dialog.type === "kanal" ? "channel" : "group", members: dialog.members });
      }
    }
    throw httpError(
      409,
      "Ulangan Telegram akkauntingiz bu guruhga a'zo emas. Akkauntni guruhga qo'shing (yoki qo'shilganiga 30 daqiqa bo'lmagan bo'lsa — biroz kuting), keyin qayta yuboring.",
      "not_member",
    );
  }

  async function submit(chatId, rawLink) {
    const trimmed = String(rawLink ?? "").trim();
    if (!trimmed) throw httpError(400, "Guruh yoki kanal havolasini kiriting", "invalid");
    const parsed = parseSourceLink(trimmed);
    if (!parsed || parsed.error === "invalid") {
      throw httpError(400, "Havola tushunarsiz. Masalan: https://t.me/guruh_nomi yoki @guruh_nomi", "invalid");
    }
    if (parsed.error === "bot") {
      throw httpError(400, "Bu botning manzili. Yuk e'lonlari chiqadigan guruh yoki kanal havolasini kiriting", "bot");
    }
    if (parsed.peerId || parsed.invite) return submitPrivate(chatId, parsed);

    const { username } = parsed;
    if (own.has(username.toLowerCase())) throw httpError(400, "Bu bizning o'z kanalimiz yoki guruhimiz — boshqa yuk guruhini yuboring", "ours");

    const existing = store.findSource(username);
    if (existing) {
      const reply = await handleExisting(existing, chatId);
      if (reply) return { ok: true, ...reply };
    }
    checkLimits(chatId);

    if (!chatApi) throw httpError(503, "Bot sozlanmagan — serverni tekshiring", "unavailable");
    let chat;
    try {
      chat = await chatApi.getChat(`@${username}`);
    } catch (error) {
      if (error.error_code === 400) throw httpError(400, `@${username} topilmadi. Havolani tekshirib, qayta yuboring`, "not_found");
      log(`Ilova: guruh tekshirilmadi (@${username}): ${error.message}`);
      throw httpError(502, "Hozir tekshirib bo'lmadi — birozdan so'ng qayta urinib ko'ring", "later");
    }
    if (chat.type === "private") throw httpError(400, `@${username} — guruh emas, odamning manzili. Guruh yoki kanal havolasini kiriting`, "person");
    if (!chat.username) throw httpError(409, "Bu yopiq guruh — avval unga a'zo Telegram akkauntingizni ulang", "private");
    if (own.has(chat.username.toLowerCase())) throw httpError(400, "Bu bizning o'z kanalimiz yoki guruhimiz — boshqa yuk guruhini yuboring", "ours");

    const members = await chatApi.getChatMemberCount(chat.id).catch(() => null);
    const name = `@${chat.username}`;
    const source = { name, title: chat.title ?? null, members, chatType: chat.type === "channel" ? "channel" : "group" };
    if (!store.addUserSource({ ...source, chatId })) {
      const current = store.findSource(name);
      if (!current) throw httpError(502, "Hozir tekshirib bo'lmadi — qayta urinib ko'ring", "later");
      return { ok: true, ...(await handleExisting({ ...current, title: source.title, chatType: source.chatType }, chatId)) };
    }
    log(`Ilova: foydalanuvchi ${chatId} guruh qo'shdi: ${name} (${source.chatType}, ${members ?? "?"} a'zo)`);
    const saved = store.findSource(name) ?? { ...source, checkState: "probe", enabled: false, createdAt: now() };
    return {
      ok: true,
      kind: "probe",
      message: `🔎 ${labelOf(source)} qabul qilindi. Oxirgi xabarlarini ko'rib chiqyapmiz — 1–2 daqiqada javob beramiz.`,
      source: sourceListItem(saved, trialOf),
      ...listUserSources(store, chatId, { rules }),
    };
  }

  return { submit, list: (chatId) => listUserSources(store, chatId, { rules }) };
}

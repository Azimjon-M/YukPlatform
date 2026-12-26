// Yordamchi (operator) Telegram akkaunti (2026-11-17, Azimjon: «menda yangi Telegram account bor … uni loyihamizga
// qo'shamiz … U accountdan sen foydalan masalan menga nmadur jo'natishing guruh va kanallarni rivojlantirishing real
// testlar o'tkazib ko'rishing mumkin bo'ladi. Terminal orqali no'mer va ko'd (ikki bosqichli parolham) so'rattirsang bo'ladi»).
//
// Collector'dan ALOHIDA: sessiya apps/collector/ops/<nom>.session (sessions/ da emas — collector uni o'zi olib ishlatmasin:
// bitta sessiya ikki joyda bir vaqtda ishlasa, Telegram uni AUTH_KEY_DUPLICATED bilan bekor qiladi). Har buyruq ulanadi,
// ishini qiladi va uziladi; bir vaqtda faqat bittasi (lock). Har bir yuborilgan narsa data/ops.log ga yoziladi.
//
//   npm run ops -- login                 raqam → kod → (bo'lsa) 2FA parol, terminalda (parol ko'rinmaydi)
//   npm run ops -- whoami
//   npm run ops -- chats                 guruh/kanallar, qayerda admin ekani bilan
//   npm run ops -- people [n]            oxirgi shaxsiy suhbatlar, qaysi biri javobsiz qolgani bilan
//   npm run ops -- send <kimga> <matn>   kimga: @username, me (Saqlanganlar), -100… (guruh/kanal id)
//   npm run ops -- read <kimga> [n]      oxirgi n ta xabar (standart 10) — tugmalari bilan (bot sinovi uchun)
//   npm run ops -- press <kimga> <xabar id> <tugma matni>   inline tugmani bosish (bot sinovi)
//   npm run ops -- logout
//   npm run ops -- listen                doimiy ulanib turadi (2026-11-17, Azimjon: «men yozishim bilan o'qiy oladigan va javob
//                                        beradigan bo'l»): shaxsiy xabar kelishi bilan «o'qildi» qiladi va ops/<nom>.inbox.jsonl
//                                        ga yozadi (Claude uni kuzatadi); u ishlab turganda send/read/press o'zi ulanmaydi —
//                                        buyruqni ops/<nom>.outbox/ orqali shu ulanishga topshiradi (bitta sessiya — bitta ulanish)
// --name <nom> — boshqa operator akkaunt (standart: operator)
import { existsSync } from "node:fs";
import { appendFile, mkdir, open, readFile, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { readdir } from "node:fs/promises";
import { Api } from "telegram";
import { NewMessage } from "telegram/events/index.js";
import { authErrorAction } from "./authErrors.js";
import { ask } from "./prompt.js";
import { opsProcessAlive } from "./opsAlive.js";
import { createGroupResponder } from "./opsGroup.js";
import { createResponder } from "./opsResponder.js";
import { createMentionReplier } from "./opsMentions.js";
import { contextOf } from "./opsContext.js";
import { TELEGRAM_ID, handledIds, mediaText, missedMessages } from "./opsInbox.js";
import { audioOf } from "./opsVoice.js";
import { createClient, sendLoginCode, signInWithCode, signInWithPassword } from "./telegram.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const OPS_DIR = path.resolve(HERE, "../ops");
// To'lov cheklari (2026-11-27, obuna sotib olish): foydalanuvchi yordamchiga yuborgan rasm / PDF — <id>/<xabar raqami>.<kengaytma>.
// Gitga kirmaydi (.gitignore); qabulxona Claude'i faqat O'SHA odamning papkasini o'qiy oladi (opsResponder.js receptionDeny)
export const RECEIPTS_DIR = path.resolve(HERE, "../receipts");
const RECEIPT_MAX_BYTES = 10 * 1024 * 1024;
const RECEIPTS_PER_DAY = 5;
const RECEIPT_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };

// Shaxsiy xabardagi rasm yoki PDF → fayl yo'li (loyiha papkasiga nisbatan) | null (chek emas, juda katta, kunlik limit)
async function saveReceipt(client, m, fromId) {
  const ext = m.photo ? "jpg" : RECEIPT_TYPES[m.document?.mimeType];
  if (!ext) return null;
  if (Number(m.document?.size ?? 0) > RECEIPT_MAX_BYTES) return null;
  const dir = path.join(RECEIPTS_DIR, String(fromId).replace(/\D/g, ""));
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const today = [];
  for (const f of await readdir(dir).catch(() => [])) {
    const info = await stat(path.join(dir, f)).catch(() => null);
    if (info && Date.now() - info.mtimeMs < 24 * 60 * 60 * 1000) today.push(f);
  }
  if (today.length >= RECEIPTS_PER_DAY) return null;
  const data = await client.downloadMedia(m, {});
  if (!data?.length || data.length > RECEIPT_MAX_BYTES) return null;
  const file = path.join(dir, `${m.id}.${ext}`);
  await writeFile(file, data, { mode: 0o600 });
  return path.relative(ROOT, file);
}
const ROOT = path.resolve(HERE, "../../..");
export const OPS_LOG = path.join(ROOT, "data", "ops.log");
const NAME = /^[a-z][a-z0-9_-]{1,19}$/;

export const opsSessionFile = (name) => path.join(OPS_DIR, `${name}.session`);
const pidFile = (name) => path.join(OPS_DIR, `${name}.listen.pid`);
const inboxFile = (name) => path.join(OPS_DIR, `${name}.inbox.jsonl`);
// Oxirgi marta Telegram javob bergan payt (fayl vaqti) — /data/ops/yuk-watchdog.sh kuzatadi: eskirsa, qayta yoqadi
const aliveFile = (name) => path.join(OPS_DIR, `${name}.alive`);
const outboxDir = (name) => path.join(OPS_DIR, `${name}.outbox`);
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Tinglovchi (listen) ishlayaptimi — pid fayli bor va jarayon tirik
async function listenerAlive(name) {
  try {
    const pid = Number((await readFile(pidFile(name), "utf8")).trim());
    return opsProcessAlive(pid) ? pid : null;
  } catch {
    return null;
  }
}

// Tinglovchi ishlab turganda buyruq unga topshiriladi (outbox) va javobi kutiladi (60 s)
async function viaListener(name, command, args) {
  const id = `${Date.now()}-${process.pid}`;
  await mkdir(outboxDir(name), { recursive: true, mode: 0o700 });
  await writeFile(path.join(outboxDir(name), `${id}.json`), JSON.stringify({ command, args }), { mode: 0o600 });
  const answer = path.join(outboxDir(name), `${id}.out.json`);
  for (let waited = 0; waited < 60_000; waited += 300) {
    if (existsSync(answer)) {
      const result = JSON.parse(await readFile(answer, "utf8"));
      await unlink(answer).catch(() => {});
      if (!result.ok) throw new Error(result.error);
      return result.output;
    }
    await pause(300);
  }
  throw new Error("Tinglovchi 60 s ichida javob bermadi");
}

// Yuborilgan har bir narsa — kim, kimga, qisqa matn (keyin «nima qilindi?» ni ko'rish uchun)
async function audit(line) {
  await mkdir(path.dirname(OPS_LOG), { recursive: true });
  await appendFile(OPS_LOG, `${new Date().toISOString()} ${line}\n`);
}

// Bir vaqtda bitta buyruq: ikki ulanish bitta sessiya bilan — Telegram uchun shubhali
async function withLock(name, fn) {
  await mkdir(OPS_DIR, { recursive: true, mode: 0o700 });
  const lock = path.join(OPS_DIR, `${name}.lock`);
  let handle;
  // Lock ichida egasining PID'i; egasi o'lgan bo'lsa (kill -9, server o'chdi) — eski lock olib tashlanadi,
  // aks holda supervisor ostidagi listen hech qachon qayta ko'tarilmasdi
  const take = async () => {
    handle = await open(lock, "wx");
    await handle.write(String(process.pid));
  };
  try {
    await take();
  } catch {
    const owner = Number((await readFile(lock, "utf8").catch(() => "")).trim());
    if (owner && !opsProcessAlive(owner)) {
      await unlink(lock).catch(() => {});
      return withLock(name, fn);
    }
    throw new Error(`«${name}» akkaunti hozir boshqa buyruqda band (${lock}). Tugashini kuting yoki, osilib qolgan bo'lsa, faylni o'chiring.`);
  }
  try {
    return await fn();
  } finally {
    await handle.close();
    await unlink(lock).catch(() => {});
  }
}

async function connect(name) {
  const file = opsSessionFile(name);
  if (!existsSync(file)) throw new Error(`Avval kiring: npm run ops -- login${name === "operator" ? "" : ` --name ${name}`}`);
  return createClient((await readFile(file, "utf8")).trim());
}

const titleOf = (user) => [user.firstName, user.lastName].filter(Boolean).join(" ") + (user.username ? ` (@${user.username})` : "");

// Terminalda: raqam → kod → 2FA. Kod va parolni faqat akkaunt egasi o'zi yozadi
async function cmdLogin(name) {
  const client = await createClient("");
  try {
    const phoneNumber = await ask("Telefon raqam (+998...): ");
    let sent;
    try {
      sent = await sendLoginCode(client, phoneNumber);
    } catch (error) {
      throw new Error(authErrorAction(error).message);
    }
    const where = { app: "Telegram ilovasidagi «Telegram» chatiga", sms: "SMS bilan", call: "qo'ng'iroq bilan" }[sent.via] ?? sent.via;
    console.log(`Kod yuborildi: ${where}.`);
    let result = null;
    for (let i = 0; i < 3 && !result; i++) {
      const code = await ask("Telegram yuborgan kod: ");
      try {
        result = await signInWithCode(client, { phoneNumber, phoneCodeHash: sent.phoneCodeHash, code });
      } catch (error) {
        const action = authErrorAction(error, i);
        if (!action.retry) throw new Error(action.message);
        console.error(action.message);
      }
    }
    if (!result) throw new Error("Kod uch marta noto'g'ri — qaytadan boshlang");
    for (let i = 0; result.password && i < 3; i++) {
      const password = await ask(`2FA parol${result.hint ? ` (eslatma: ${result.hint})` : ""}: `, { hidden: true });
      try {
        result = await signInWithPassword(client, password);
      } catch (error) {
        const action = authErrorAction(error, i);
        if (!action.retry) throw new Error(action.message);
        console.error(action.message);
      }
    }
    if (!result.user) throw new Error("Parol uch marta noto'g'ri — qaytadan boshlang");
    await mkdir(OPS_DIR, { recursive: true, mode: 0o700 });
    await writeFile(opsSessionFile(name), client.session.save(), { encoding: "utf8", mode: 0o600 });
    console.log(`\nKirildi: ${titleOf(result.user)}${result.user.premium ? " ⭐ Premium" : ""}`);
    console.log(`Sessiya: ${path.relative(ROOT, opsSessionFile(name))} (gitga tushmaydi; collector uni ishlatmaydi)`);
    await audit(`[${name}] login ${result.user.id}`);
  } finally {
    await client.disconnect().catch(() => {});
  }
}

// «me», «@username», «-100…» yoki raqamli id → Telegram obyekti
async function peerOf(client, to) {
  const value = String(to ?? "").trim();
  if (!value) throw new Error("Kimga? Masalan: @Yuk_Ekspert_agent, me yoki -100…");
  if (value === "me") return "me";
  if (/^-?\d+$/.test(value)) {
    for await (const dialog of client.iterDialogs({})) if (String(dialog.id) === value) return dialog.entity;
    throw new Error(`id ${value} topilmadi: akkaunt bu chatda yo'q`);
  }
  return client.getEntity(value);
}

// Xabar → bitta qator (+ tugmalari): «#123 15:04 Ism: matn [tugma1] [tugma2]»
function messageLine(m) {
  const time = new Date(m.date * 1000).toLocaleTimeString("ru-RU", { timeZone: "Asia/Tashkent", hour: "2-digit", minute: "2-digit" });
  const who = m.out ? "men" : m.sender?.username ? `@${m.sender.username}` : (m.sender?.firstName ?? m.sender?.title ?? "?");
  const media = m.media && !m.message ? `[${m.media.className.replace("MessageMedia", "")}]` : "";
  const buttons = (m.replyMarkup?.rows ?? []).flatMap((r) => r.buttons.map((b) => `[${b.text}]`)).join(" ");
  return `#${m.id} ${time} ${who}: ${(m.message ?? "").replace(/\s+/g, " ").slice(0, 300)}${media}${buttons ? `  ${buttons}` : ""}`;
}

// `api` orqali ham bajarilmaydigan metodlar: akkauntni, sessiyalarni, 2FA ni, raqamni yoki egalik qilinayotgan
// kanal/guruhni yo'qotishga olib keladiganlar, pul to'lovlari
const API_DENY = [
  /^auth\./,
  /^account\.(DeleteAccount|UpdatePasswordSettings|GetPasswordSettings|ResetAuthorization|ResetWebAuthorization|ResetWebAuthorizations|ChangePhone|SendChangePhoneCode|SetAccountTTL|ResetPassword|DeclinePasswordReset|ConfirmPhone|SendConfirmPhoneCode|ChangeAuthorizationSettings|InvalidateSignInCodes|UpdateDeviceLocked|AcceptAuthorization)$/,
  /^channels\.(DeleteChannel|EditCreator|DeleteHistory)$/,
  /^messages\.(DeleteChat|DeleteHistory|DeletePhoneCallHistory)$/,
  /^payments\./,
  /^stickers\./,
  /^upload\./,
];

// Bitta buyruq (to'g'ridan-to'g'ri ulanishda ham, tinglovchi ichida ham) → chiqadigan matn
async function runCommand(client, name, command, rest) {
  const out = [];
  if (command === "whoami") {
    const me = await client.getMe();
    out.push(`${titleOf(me)} · id ${me.id}${me.premium ? " · ⭐ Premium" : ""}`);
  } else if (command === "chats") {
    for await (const d of client.iterDialogs({})) {
      if (!d.isGroup && !d.isChannel) continue;
      const e = d.entity;
      const role = e.creator ? "egasi" : e.adminRights ? "admin" : "a'zo";
      out.push(`${d.isChannel && !d.isGroup ? "kanal" : "guruh"} | ${role.padEnd(5)} | ${e.username ? `@${e.username}` : d.id} | ${d.title}`);
    }
  } else if (command === "people") {
    // people [n] — oxirgi shaxsiy suhbatlar: kim, oxirgi xabar kimniki, javobsizmi («o'qildi» qilinmaydi)
    const n = Math.min(Number(rest[0]) || 10, 50);
    // Butun ro'yxat: yuzlab faol guruh shaxsiy suhbatlarni birinchi 100 tadan pastga surib yuboradi
    let position = 0;
    for await (const d of client.iterDialogs({})) {
      position += 1;
      if (!d.isUser || d.entity?.bot || d.entity?.self || String(d.entity?.id) === TELEGRAM_ID) continue;
      if (out.length >= n) break;
      const m = d.message;
      const at = m ? new Date(m.date * 1000).toISOString() : "";
      out.push(`${position}-o'rin | ${d.entity.id} | ${titleOf(d.entity)} | ${m?.out ? "javob berilgan" : "JAVOBSIZ"} | o'qilmagan: ${d.unreadCount} | ${at} | ${(m?.message ?? "").slice(0, 150).replace(/\s+/g, " ")}`);
    }
  } else if (command === "send") {
    const [to, ...words] = rest;
    const text = words.join(" ").trim();
    if (!text) throw new Error("Matn yo'q: npm run ops -- send @kimga Salom");
    const sent = await client.sendMessage(await peerOf(client, to), { message: text });
    out.push(`Yuborildi: #${sent.id} → ${to}`);
    await audit(`[${name}] send ${to} #${sent.id}: ${text.slice(0, 200).replace(/\s+/g, " ")}`);
  } else if (command === "read") {
    const [to, n = "10"] = rest;
    const peer = await peerOf(client, to);
    const messages = await client.getMessages(peer, { limit: Math.min(Number(n) || 10, 100) });
    for (const m of [...messages].reverse()) out.push(messageLine(m));
    await client.markAsRead(peer).catch(() => {}); // yozgan odamga «o'qildi» ko'rinsin
  } else if (command === "press") {
    const [to, id, ...words] = rest;
    const wanted = words.join(" ").trim();
    const peer = await peerOf(client, to);
    const [message] = await client.getMessages(peer, { ids: [Number(id)] });
    const button = (message?.replyMarkup?.rows ?? []).flatMap((r) => r.buttons).find((b) => b.text === wanted || b.text.includes(wanted));
    if (!button) throw new Error(`#${id} xabarda «${wanted}» tugmasi yo'q`);
    if (button instanceof Api.KeyboardButtonCallback) {
      const answer = await client.invoke(new Api.messages.GetBotCallbackAnswer({ peer, msgId: message.id, data: button.data }));
      out.push(`Bosildi: [${button.text}]${answer.message ? ` → «${answer.message}»` : ""}`);
    } else if (button.url) {
      out.push(`Bu havola tugmasi: ${button.url}`);
    } else {
      // Oddiy (reply) klaviatura tugmasi — uning matni xabar bo'lib yuboriladi
      await client.sendMessage(peer, { message: button.text });
      out.push(`Yuborildi: «${button.text}»`);
    }
    await audit(`[${name}] press ${to} #${id} [${button.text}]`);
  } else if (command === "reply" || command === "edit") {
    // reply <kimga> <xabar id> <matn> · edit <kimga> <o'z xabarim id> <yangi matn>
    const [to, id, ...words] = rest;
    const text = words.join(" ").trim();
    if (!text || !Number(id)) throw new Error(`${command} <kimga> <xabar id> <matn>`);
    const peer = await peerOf(client, to);
    if (command === "reply") {
      const sent = await client.sendMessage(peer, { message: text, replyTo: Number(id) });
      out.push(`Yuborildi: #${sent.id} (↪ #${id}) → ${to}`);
    } else {
      await client.editMessage(peer, { message: Number(id), text });
      out.push(`Tahrirlandi: #${id}`);
    }
    await audit(`[${name}] ${command} ${to} #${id}: ${text.slice(0, 200).replace(/\s+/g, " ")}`);
  } else if (command === "delete") {
    const [to, ...ids] = rest;
    const list = ids.map(Number).filter(Boolean);
    if (!list.length) throw new Error("delete <kimga> <xabar id> [id …]");
    await client.deleteMessages(await peerOf(client, to), list, { revoke: true });
    out.push(`O'chirildi: ${list.map((i) => `#${i}`).join(" ")}`);
    await audit(`[${name}] delete ${to} ${list.join(",")}`);
  } else if (command === "join") {
    // join @guruh | https://t.me/+HASH | https://t.me/joinchat/HASH
    const target = String(rest[0] ?? "").trim();
    const hash = target.match(/(?:t\.me\/(?:\+|joinchat\/))([\w-]+)/)?.[1];
    if (hash) await client.invoke(new Api.messages.ImportChatInvite({ hash }));
    else await client.invoke(new Api.channels.JoinChannel({ channel: await client.getEntity(target) }));
    out.push(`Qo'shildi: ${target}`);
    await audit(`[${name}] join ${target}`);
  } else if (command === "leave") {
    const entity = await peerOf(client, rest[0]);
    if (entity.creator) throw new Error("Bu chatning egasi shu akkaunt — tashlab chiqilmaydi (egasiz qolib ketadi)");
    if (entity.className === "Chat") await client.invoke(new Api.messages.DeleteChatUser({ chatId: entity.id, userId: "me" }));
    else await client.invoke(new Api.channels.LeaveChannel({ channel: entity }));
    out.push(`Chiqildi: ${rest[0]}`);
    await audit(`[${name}] leave ${rest[0]}`);
  } else if (command === "members") {
    const [to, n = "50"] = rest;
    const users = await client.getParticipants(await peerOf(client, to), { limit: Math.min(Number(n) || 50, 200) });
    for (const u of users) out.push(`${u.id} ${titleOf(u)}${u.bot ? " [bot]" : ""}`);
  } else if (command === "api") {
    // Har qanday Telegram API metodi (2026-11-18, Azimjon: «Telegramni accountni to'laqonli boshqara olgin»):
    //   api channels.EditTitle '{"channel":"@guruh","title":"Yangi nom"}'
    // peer/channel/user maydonlariga @username yoki id yozsa bo'ladi — GramJS o'zi aylantiradi.
    const [method, json = "{}"] = rest.length > 2 ? [rest[0], rest.slice(1).join(" ")] : rest;
    if (!/^[a-z]+\.[A-Z]\w+$/.test(method ?? "")) throw new Error("api <bo'lim.Metod> [json], masalan: api account.UpdateProfile '{\"about\":\"…\"}'");
    if (API_DENY.some((re) => re.test(method))) throw new Error(`${method} — taqiqlangan (akkaunt/kanalni yo'qotish xavfi). Buni faqat egasi o'zi qiladi.`);
    const [ns, fn] = method.split(".");
    const Ctor = Api[ns]?.[fn];
    if (typeof Ctor !== "function") throw new Error(`Bunday metod yo'q: ${method}`);
    // {"_":"ReactionEmoji","emoticon":"👍"} → new Api.ReactionEmoji(…) (ichma-ich TL obyektlar uchun)
    const tl = (v) => {
      if (Array.isArray(v)) return v.map(tl);
      if (!v || typeof v !== "object") return v;
      const fields = Object.fromEntries(Object.entries(v).filter(([k]) => k !== "_").map(([k, x]) => [k, tl(x)]));
      if (!v._) return fields;
      const [a, b] = String(v._).split(".");
      const C = b ? Api[a]?.[b] : Api[a];
      if (typeof C !== "function") throw new Error(`Bunday tip yo'q: ${v._}`);
      return new C(fields);
    };
    const result = await client.invoke(new Ctor(tl(JSON.parse(json))));
    const text = JSON.stringify(result, (k, v) => (typeof v === "bigint" ? String(v) : k === "originalArgs" || k === "fileReference" || k === "bytes" ? undefined : v));
    out.push(text.length > 3500 ? `${text.slice(0, 3500)}… (${text.length} belgi)` : text);
    await audit(`[${name}] api ${method} ${json.slice(0, 200).replace(/\s+/g, " ")}`);
  } else if (command === "search") {
    // search <so'z> [n] — ochiq guruh/kanallarni nomi bo'yicha qidirish (contacts.Search; 2026-11-20, Azimjon: «o'zimizdagi bor
    // public guruhlardan tashqari guruh/kanallarni top va qo'sh»). Har qator — JSON: username, title, a'zolar, turi
    const [n, ...words] = /^\d+$/.test(rest.at(-1) ?? "") ? [Number(rest.at(-1)), ...rest.slice(0, -1)] : [30, ...rest];
    const q = words.join(" ").trim();
    if (!q) throw new Error("search <so'z> [n]");
    const result = await client.invoke(new Api.contacts.Search({ q, limit: Math.min(n, 100) }));
    for (const c of result.chats ?? []) {
      if (!c.username) continue;
      out.push(JSON.stringify({ username: c.username, title: c.title, members: c.participantsCount ?? null, type: c.broadcast ? "kanal" : "guruh" }));
    }
    await audit(`[${name}] search «${q}» → ${out.length}`);
  } else if (command === "probe") {
    // probe <@guruh> [n] — oxirgi n xabar JSON qatorlarda {d: unix vaqt, t: matn} (yuk guruhimi — Claude o'z modelida tekshiradi)
    const [to, n = "50"] = rest;
    // @nom — avval xotiradagi keshdan (shu jarayonda «search» topgan guruh): getInputEntity resolveUsername'siz ishlaydi,
    // keshda bo'lmasa — o'zi so'raydi. Manzil so'rash Telegram'da qattiq cheklangan (2026-11-20 FLOOD), yuzlab nomzodni
    // tekshirishda shu muhim (2026-12-11). s — yozgan odamning @username'i (aloqa bormi — judgeProbe hasContact)
    const peer = /^@?[A-Za-z]\w{3,}$/.test(String(to ?? "")) ? await client.getInputEntity(String(to)) : await peerOf(client, to);
    const messages = await client.getMessages(peer, { limit: Math.min(Number(n) || 50, 100) });
    for (const m of messages) {
      if (m.message) out.push(JSON.stringify({ i: m.id, d: m.date, t: m.message.slice(0, 800), s: m.sender?.username ?? null }));
    }
    if (!out.length) out.push(JSON.stringify({ d: null, t: null }));
  } else if (command === "download") {
    // download <kimdan> <xabar id> — ovozli xabar / dumaloq video / fayl ops/<nom>.media/ ga yoziladi (2026-11-20: Azimjon
    // @YukExperti'ga yuborgan ovozli e'lonlarni Claude bot yo'lidan o'tkazib sinashi uchun). Faqat shu papkaga — boshqa joyga
    // yozilmaydi; papka gitignored (ichida odamlarning ovozi)
    const [to, id] = rest;
    if (!Number(id)) throw new Error("download <kimdan> <xabar id>");
    const peer = await peerOf(client, to);
    const [message] = await client.getMessages(peer, { ids: [Number(id)] });
    if (!message?.media) throw new Error(`#${id} xabarda fayl yo'q`);
    const doc = message.media.document;
    const mime = doc?.mimeType ?? "application/octet-stream";
    const round = (doc?.attributes ?? []).some((a) => a.className === "DocumentAttributeVideo" && a.roundMessage);
    const voice = (doc?.attributes ?? []).some((a) => a.className === "DocumentAttributeAudio" && a.voice);
    const ext = mime.includes("ogg") ? "ogg" : mime.includes("mp4") ? "mp4" : mime.includes("mpeg") ? "mp3" : "bin";
    const dir = path.join(OPS_DIR, `${name}.media`);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const file = path.join(dir, `${String(to).replace(/[^\w-]/g, "")}_${Number(id)}.${ext}`);
    const data = await client.downloadMedia(message, {});
    await writeFile(file, data, { mode: 0o600 });
    out.push(`Yozildi: ${file} · ${voice ? "ovozli" : round ? "dumaloq video" : "fayl"} · ${mime} · ${data.length} bayt`);
    await audit(`[${name}] download ${to} #${id} (${data.length} bayt)`);
  } else if (command === "logout") {
    await client.invoke(new Api.auth.LogOut());
    await unlink(opsSessionFile(name)).catch(() => {});
    out.push("Chiqildi, sessiya o'chirildi");
    await audit(`[${name}] logout`);
  } else {
    throw new Error(`Noma'lum buyruq: ${command}`);
  }
  return out.join("\n");
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { name: { type: "string", default: "operator" } } });
  const name = values.name.trim().toLowerCase();
  if (!NAME.test(name)) throw new Error(`Nom yaroqsiz: ${values.name}`);
  const [command, ...rest] = positionals;
  if (command === "login") return withLock(name, () => cmdLogin(name));
  if (!command) {
    console.log("Buyruqlar: login | listen | whoami | chats | send <kimga> <matn> | read <kimga> [n] | press <kimga> <xabar id> <tugma> | reply|edit <kimga> <id> <matn> | delete <kimga> <id…> | join <@|havola> | leave <kimga> | members <kimga> [n] | api <bo'lim.Metod> [json] | logout");
    return;
  }
  if (command === "listen") return withLock(name, () => listen(name));
  // Telegram'ga ulanmaydi — faqat bazadan, faqat SHU foydalanuvchining o'z ma'lumoti (operator qabulxonasi uchun)
  if (command === "userinfo") return console.log(await userInfo(rest[0]));
  // Tinglovchi ishlab turibdi — o'sha ulanish orqali (ikkinchi ulanish ochilmaydi)
  if (command !== "logout" && (await listenerAlive(name))) {
    console.log(await viaListener(name, command, rest));
    return;
  }
  return withLock(name, async () => {
    const client = await connect(name);
    try {
      console.log(await runCommand(client, name, command, rest));
    } finally {
      await client.disconnect().catch(() => {});
    }
  });
}

// Bitta foydalanuvchi haqida qisqa ma'lumot (botdagi holati, oxirgi yuborilgan yuklar, tarix). Boshqa odamlarning
// ma'lumoti chiqmaydi: yuklarning telefon raqamlari ham, ularni yuborganlarning ismi ham yo'q.
async function userInfo(raw) {
  const chatId = Number(raw);
  if (!Number.isSafeInteger(chatId) || chatId <= 0) throw new Error("userinfo <telegram id>");
  const { openStore } = await import("@yuk/store");
  const store = openStore();
  const d = store.getDriver(chatId);
  if (!d) return `Foydalanuvchi ${chatId} botda yo'q (botga hali /start bosmagan).`;
  const time = (ms) => (ms ? new Date(ms).toLocaleString("ru-RU", { timeZone: "Asia/Tashkent" }) : "—");
  const details = store.driverDetails(chatId, { events: 15, sent: 10 }) ?? {};
  const strip = (load) => {
    if (!load) return null;
    const { phones, ...rest } = load; // yukdagi telefonlar — uchinchi shaxslarniki
    return rest;
  };
  return JSON.stringify(
    {
      chatId,
      username: d.username,
      role: d.role,
      profile: d.profile,
      active: d.active,
      pausedAt: time(d.pausedAt),
      pausedBy: d.pausedBy,
      plan: d.plan, // free | pro | max (muddati o'tgan bo'lsa — free)
      planUntil: time(d.planUntil), // obuna qachongacha («—» — muddatsiz yoki Free)
      tgAccountLinked: d.autoPro,
      payments: (store.listPayments?.({ chatId, limit: 5 }) ?? []).map((p) => ({ id: p.id, plan: p.plan, amount: p.amount, status: p.status, at: time(p.createdAt), reason: p.reason })),
      phoneShared: Boolean(d.phone),
      registered: time(d.createdAt),
      lastSeen: `${time(d.seenAt)} (${d.seenVia ?? "?"})`,
      deletedAt: time(d.deletedAt),
      subscription: { ok: d.subOk, missing: d.subMissing, checked: time(d.subCheckedAt) },
      events: (details.events ?? []).map((e) => ({ type: e.type, at: time(e.at), detail: e.detail })),
      deliveries: (details.deliveries ?? []).map((x) => ({ ok: x.ok, error: x.error, at: time(x.at), kind: x.kind, load: strip(x.load) })),
      rawDeliveries: (details.rawDeliveries ?? []).map((x) => ({ ok: x.ok, error: x.error, at: time(x.at) })),
    },
    null,
    1,
  );
}

// Doimiy ulanish: shaxsiy xabar kelishi bilan — «o'qildi» + inbox (Claude kuzatadi) + stdout; outbox buyruqlarini bajaradi
async function listen(name) {
  const client = await connect(name);
  await writeFile(pidFile(name), String(process.pid), { mode: 0o600 });
  const stop = async () => {
    // disconnect osilib qolsa ham jarayon tugasin — aks holda supervisor uni qayta yoqmaydi
    setTimeout(() => process.exit(1), 5_000);
    await unlink(pidFile(name)).catch(() => {});
    // process.exit withLock'ning finally'sini o'tkazib yuboradi — lockni shu yerda bo'shatamiz
    await unlink(path.join(OPS_DIR, `${name}.lock`)).catch(() => {});
    await client.disconnect().catch(() => {});
    process.exit(0);
  };
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
  // Egasi yozsa — Claude o'zi javob beradi (opsResponder.js). OPS_OWNER_ID bo'lmasa — faqat inbox
  const ownerId = process.env.OPS_OWNER_ID?.trim();
  // Guruhlar (opsGroup.js): faqat ops/<nom>.groups.json dagilar, faqat egasi belgilangan bo'lsa
  const groups = ownerId ? createGroupResponder({ client, name, ownerId, opsDir: OPS_DIR, audit }) : null;
  const groupTitles = groups ? await groups.load().catch((e) => (console.error(`Guruhlar yuklanmadi: ${e.message}`), [])) : [];
  // Obunalar (2026-11-27): yordamchi foydalanuvchining obunasini (limitlar) va to'lovlarni bazadan ko'radi / yozadi
  let store = null;
  let transcribe = null; // ovozli xabar → matn (opsVoice.js); ulanmasa — yozib yuborish so'raladi
  if (ownerId) {
    try {
      const { loadSecret, openStore } = await import("@yuk/store");
      store = openStore();
      const secret = loadSecret();
      const { createVoiceTranscriber } = await import("@yuk/parser");
      transcribe = createVoiceTranscriber({ connections: () => store.aiConnections({ secret, env: process.env }), log: console.error, label: "Yordamchiga ovozli xabar", maxTries: 3 });
    } catch (error) {
      console.error(store ? `Ovozli xabarlar o'girilmaydi: ${error.message}` : `Baza ochilmadi — obuna va to'lovlar ishlamaydi: ${error.message}`);
    }
  }
  const responder = ownerId
    ? createResponder({ client, name, ownerId, opsDir: OPS_DIR, root: ROOT, audit, groups, store, receiptsDir: RECEIPTS_DIR, transcribe })
    : null;
  responder?.start?.();
  const mentions = store ? createMentionReplier({ client, store, audit: (line) => audit(`[${name}] ${line}`) }) : null;
  // YukApp shaxsiy chatida Sarvarga kelgan xabarlarni o'qib javob berish (har 2,5 s)
  if (responder && store) {
    const self = await client.getMe().catch(() => null);
    const agentId = Number(self?.id);
    if (Number.isSafeInteger(agentId)) {
      setInterval(() => {
        try {
          const cursor = Number(store.getSetting("app_agent_cursor") || 0);
          for (const msg of store.incomingDirectMessagesAfter?.(agentId, cursor, 10) ?? []) {
            store.setSetting("app_agent_cursor", String(msg.id));
            responder.handleAppMessage({ ...msg, agentId });
          }
        } catch (err) {
          console.error(`Ilova chat tekshiruvi xatosi: ${err.message}`);
        }
      }, 2_500).unref();
    }
  }
  const seen = new Set(); // shu ishga tushishda ko'rilgan shaxsiy xabarlar: bitta xabarga ikki marta javob bo'lmasin
  async function receive(m) {
    if (seen.has(m.id)) return;
    seen.add(m.id);
    if (seen.size > 5000) seen.delete(seen.values().next().value);
    try {
      const sender = await m.getSender();
      const entry = {
        at: new Date(m.date * 1000).toISOString(),
        fromId: String(m.senderId),
        from: sender?.username ? `@${sender.username}` : [sender?.firstName, sender?.lastName].filter(Boolean).join(" ") || String(m.senderId),
        bot: Boolean(sender?.bot),
        id: m.id,
        text: m.message || (audioOf(m) ? "" : mediaText(m)) || "",
        media: m.media && !m.message ? m.media.className.replace("MessageMedia", "") : null,
        ...(m.replyTo || m.fwdFrom ? await contextOf(client, m) : {}), // reply / forward (opsContext.js)
      };
      const audio = audioOf(m);
      if (audio) {
        entry.audio = audio;
        // enumerable emas — inbox fayliga yozilmaydi
        Object.defineProperty(entry, "download", { value: () => client.downloadMedia(m, {}) });
      }
      const inputChat = await m.getInputChat();
      await client.markAsRead(inputChat).catch(() => {});
      // To'lov cheki bo'lishi mumkin (rasm / PDF) — egasidan boshqa odamniki saqlanadi
      if (responder && !entry.bot && entry.fromId !== ownerId && m.media) {
        entry.receipt = await saveReceipt(client, m, entry.fromId).catch((e) => (console.error(`Chek saqlanmadi: ${e.message}`), null));
        if (entry.receipt && !m.message) entry.text = ""; // faylning o'zi ochiladi — «[Fayl yubordi]» izohi kerak emas
      }
      await appendFile(inboxFile(name), `${JSON.stringify(entry)}\n`, { mode: 0o600 });
      console.log(JSON.stringify(entry));
      if (entry.fromId !== TELEGRAM_ID) await responder?.handle(entry, inputChat);
    } catch (error) {
      console.error(`Xabarni yozib bo'lmadi: ${error.message}`);
    }
  }
  client.addEventHandler(async (event) => {
    const m = event.message;
    if (event.isGroup && !m.out && m.mentioned && mentions) mentions(m).catch((e) => console.error(`Guruhdagi murojaat xatosi: ${e.message}`));
    if (event.isGroup && !m.out && groups) {
      return groups.handle(m).catch((e) => console.error(`Guruh xabari xatosi: ${e.message}`));
    }
    if (!event.isPrivate || m.out) return;
    await receive(m);
  }, new NewMessage({ incoming: true }));
  // Qayta ishga tushganda va har 3 daqiqada: aloqa uzilgan paytda kelgan (o'qilmay qolgan) xabarlarga ham javob beriladi
  const handled = handledIds(await readFile(inboxFile(name), "utf8").catch(() => ""));
  const catchUp = async () => {
    try {
      for (const m of await missedMessages(client, { handled: new Set([...handled, ...seen]), ownerId })) {
        if (seen.has(m.id)) continue;
        console.error(`O'tkazib yuborilgan xabar topildi: #${m.id}`);
        await receive(m);
      }
    } catch (error) {
      console.error(`O'tkazib yuborilgan xabarlarni tekshirib bo'lmadi: ${error.message}`);
    }
  };
  if (responder) {
    let checking = catchUp().finally(() => (checking = null));
    setInterval(() => (checking ??= catchUp().finally(() => (checking = null))), 3 * 60_000).unref();
  }
  console.log(JSON.stringify({ listening: true, pid: process.pid, autoReplyTo: responder?.ownerId ?? null, groups: groupTitles }));
  // Ulanish osilib qolsa (logda «Error: TIMEOUT», xabarlar kelmay qoladi) — 3 marta ketma-ket javob bo'lmasa jarayon
  // chiqib ketadi, supervisor qayta ishga tushiradi (autorestart). Har 2 daqiqada tekshiradi.
  let misses = 0;
  const beat = () => writeFile(aliveFile(name), new Date().toISOString(), { mode: 0o600 }).catch(() => {});
  await beat();
  setInterval(async () => {
    try {
      await Promise.race([client.invoke(new Api.updates.GetState()), pause(30_000).then(() => { throw new Error("30 s javob yo'q"); })]);
      misses = 0;
      await beat();
    } catch (error) {
      misses += 1;
      console.error(`Ulanish tekshiruvi (${misses}/3): ${error.message}`);
      if (misses >= 3) { await audit(`[${name}] listen health-check failed — restart`); await stop(); }
    }
  }, 120_000).unref();
  await audit(`[${name}] listen start`);
  // Outbox: boshqa jarayon (npm run ops -- send …) yozgan buyruqlar
  await mkdir(outboxDir(name), { recursive: true, mode: 0o700 });
  for (;;) {
    const files = (await readdir(outboxDir(name)).catch(() => [])).filter((f) => f.endsWith(".json") && !f.endsWith(".out.json")).sort();
    for (const file of files) {
      const full = path.join(outboxDir(name), file);
      let result;
      try {
        const { command, args } = JSON.parse(await readFile(full, "utf8"));
        if (command === "listen" || command === "login") throw new Error(`${command} — tinglovchi orqali emas`);
        result = { ok: true, output: await runCommand(client, name, command, args ?? []) };
      } catch (error) {
        result = { ok: false, error: error.message };
      }
      await unlink(full).catch(() => {});
      await writeFile(full.replace(/\.json$/, ".out.json"), JSON.stringify(result), { mode: 0o600 });
    }
    await pause(300);
  }
}

// GramJS uzilgandan keyin ham taymerlar qoladi — jarayon o'zi tugamasligi mumkin
main()
  .then(() => process.exit(process.exitCode ?? 0))
  .catch((error) => {
    console.error(`Xato: ${error.message}`);
    process.exit(1);
  });

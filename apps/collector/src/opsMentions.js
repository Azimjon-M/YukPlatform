// Tarqatish guruhlarida Sarvarga murojaat (javob yoki @belgi) — «lichkaga yozing» (2026-12-24, Azimjon: «guruhlardan otmetka
// qilib javob yo'llansa ham javob bersin»). Tayyor matn — AI'siz. Guruh spam demasin: bir odamga 12 soatda bir marta,
// bitta guruhda daqiqada bitta, sutkada jami DAILY ta. Botlar, kanallar va nomsiz adminlarga javob yo'q.
const PERSON_MS = 12 * 60 * 60_000;
const GROUP_MS = 60_000;
const DAY = 24 * 60 * 60_000;
export const MENTION_DAILY = 80;

export const mentionText = (kind, agent) =>
  kind === "ad"
    ? `Assalomu alaykum! Yuk egasi men emasman — egasining raqami e'londa (📞). Savolingiz bo'lsa, lichkaga yozing: @${agent}`
    : `Assalomu alaykum! Lichkaga yozing — yuk topish yoki yukingizni tarqatishda yordam beraman: @${agent}`;

export function createMentionReplier({ client, store, audit = async () => {}, now = Date.now }) {
  const people = new Map();
  const groups = new Map();
  let sent = [];
  let agent = null;
  // m — GramJS guruh xabari → javob yozildimi
  return async function handle(m) {
    if (m.out || !m.mentioned || !store?.isShareGroup) return false;
    const chat = await m.getChat();
    const target = chat?.username ? `@${chat.username}` : null;
    if (!target || !store.isShareGroup(target)) return false;
    const sender = await m.getSender().catch(() => null);
    if (sender?.className !== "User" || sender.bot || sender.deleted) return false;
    const time = now();
    const who = String(m.senderId);
    sent = sent.filter((t) => time - t < DAY);
    if (time - (people.get(who) ?? -Infinity) < PERSON_MS || time - (groups.get(target) ?? -Infinity) < GROUP_MS || sent.length >= MENTION_DAILY) return false;
    // Yuborishdan oldin belgilanadi: ketma-ket kelgan ikki xabarga ikki javob ketmasin
    people.set(who, time);
    groups.set(target, time);
    sent.push(time);
    agent ??= (await client.getMe()).username;
    const replyTo = m.replyTo?.replyToMsgId ?? null;
    await client.sendMessage(await m.getInputChat(), { message: mentionText(replyTo ? store.shareMessageKind(target, replyTo) : null, agent), replyTo: m.id });
    await audit(`group mention → ${target}`);
    return true;
  };
}

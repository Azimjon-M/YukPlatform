// Yordamchi (Sarvar) akkauntiga kelgan ovozli xabar (2026-12-24, Azimjon: «Sarvarga audio formatdagi ma'lumotni o'qiydigan
// qilsak yoki … "Iltimos yozsangiz men eshita olmayman" degan bildirishnoma»): matnga o'giriladi va oddiy savoldek javob
// oladi; o'girib bo'lmasa — yozib yuborish so'raladi. O'girish — @yuk/parser createVoiceTranscriber (bot va ilova bilan bir xil).
export const VOICE_LIMITS = { seconds: 180, bytes: 19 * 1024 * 1024 }; // Gemini inline chegarasi 20 MB
export const VOICE_TEXT = {
  failed: "🎤 Kechirasiz, ovozli xabaringizni eshita olmadim. Iltimos, yozib yuboring.",
  empty: "🎤 Ovozli xabaringizda gapni ajrata olmadim. Iltimos, yozib yuboring.",
  long: "🎤 Ovozli xabaringiz juda uzun (3 daqiqagacha eshita olaman). Iltimos, qisqaroq ayting yoki yozib yuboring.",
};

// GramJS xabari → { kind: "voice" | "round" | "audio", mime, size, duration } | null (ovoz emas)
export function audioOf(message) {
  const doc = message?.media?.document;
  if (!doc) return null;
  const attr = (name) => (doc.attributes ?? []).find((a) => a.className === name);
  const audio = attr("DocumentAttributeAudio");
  const video = attr("DocumentAttributeVideo");
  const mime = doc.mimeType || "";
  const kind = audio?.voice ? "voice" : video?.roundMessage ? "round" : audio || mime.startsWith("audio/") ? "audio" : null;
  if (!kind) return null;
  return { kind, mime: mime || (kind === "round" ? "video/mp4" : "audio/ogg"), size: Number(doc.size ?? 0), duration: Number((audio ?? video)?.duration ?? 0) };
}

// → { text } | { problem: "failed" | "empty" | "long" }. Hech qachon xato tashlamaydi
export async function hearVoice({ audio, download, transcribe, log = console.error }) {
  if (audio.duration > VOICE_LIMITS.seconds || audio.size > VOICE_LIMITS.bytes) return { problem: "long" };
  if (!transcribe || !download) return { problem: "failed" };
  try {
    const data = await download();
    if (!data?.length) return { problem: "failed" };
    const text = await transcribe(data, audio.mime);
    if (text == null) return { problem: "failed" }; // hamma ulanish band yoki limit tugagan
    return text.trim() ? { text: text.trim() } : { problem: "empty" };
  } catch (error) {
    log(`Ovozli xabar o'girilmadi: ${error.message}`);
    return { problem: "failed" };
  }
}

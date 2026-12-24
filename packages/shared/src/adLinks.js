// Guruhlarga yoziladigan e'londa @username va havola bo'lmaydi (2026-12-24, Azimjon: «bularni reklama deb o'ylashadi va bloklashadi»)
const LINK = String.raw`\[[^\]]*\]\([^)]*\)|(?:https?|tg):\/\/\S+|@\s?[a-z_]\w{2,}(?:\.\w+)*|(?<![\p{L}\d@.-])(?:www\.)?(?:[a-z0-9-]+\.)+(?:uz|com|ru|net|org|me|info|io|kz|xyz|site|online|link|app|shop|pro|dog)(?![\p{L}\d])(?:\/\S*)?`;
export const hasAdLink = (text) => new RegExp(LINK, "iu").test(text ?? "");
// Belgini olib tashlaydi; undan boshqa ma'nosi qolmagan qator («Guruhimiz — @x») butunlay tushadi
export function stripAdLinks(text) {
  if (!hasAdLink(text)) return text;
  return String(text)
    .split("\n")
    .flatMap((line) => {
      if (!hasAdLink(line)) return [line];
      const rest = line.replace(new RegExp(LINK, "giu"), " ").replace(/\s{2,}/g, " ").replace(/[\s—–:|,-]+$/u, "").trim();
      return /\d/.test(rest) || (rest.match(/\p{L}{2,}/gu) ?? []).length >= 3 ? [rest] : [];
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

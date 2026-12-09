// Android ilova (YukApp) — eng so'nggi APK. Serverda yig'iladi (/data/ops/yukapp-release.sh) va shu papkaga qo'yiladi:
//   data/apk/latest.json        { version, versionCode, file, size, sha256, builtAt }
//   data/apk/<file>             yuk-ekspert-<versiya>.apk
// Botdagi /ilovalar va Mini App «⚙️ Sozlamalar → 📱 Ilova» shu yerdan yuklab oladi (Telegram botga 25 MB dan katta fayl
// sig'maydi — Azimjon, 2026-11-25). Fayl har so'rovda o'qiladi: yangi versiya qo'yilsa, server qayta yoqilmaydi.
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

export const APK_PATH = "/pub/app/android"; // yuklab olish manzili (kirishsiz)
export const UPDATE_GRACE_MS = 24 * 60 * 60 * 1000; // yangi versiya chiqqach 24 soatlik o'tish davri (tog'li/aloqa past hududlar uchun)

export function readRelease(dir) {
  try {
    const info = JSON.parse(readFileSync(path.join(dir, "latest.json"), "utf8"));
    const file = path.basename(String(info.file ?? "")); // faqat shu papkadagi fayl
    const apkPath = path.join(dir, file);
    if (!/\.apk$/i.test(file) || !existsSync(apkPath)) return null;
    const parsedBuilt = info.builtAt ? Date.parse(info.builtAt) : NaN;
    const releasedAt = Number.isFinite(Number(info.releasedAt))
      ? Number(info.releasedAt)
      : Number.isFinite(parsedBuilt)
        ? parsedBuilt
        : Math.round(statSync(apkPath).mtimeMs);
    return {
      version: String(info.version ?? ""),
      versionCode: Number(info.versionCode) || 0,
      file,
      size: Number(info.size) || 0,
      sha256: typeof info.sha256 === "string" ? info.sha256 : null,
      builtAt: info.builtAt ?? new Date(releasedAt).toISOString(),
      releasedAt,
      graceMs: UPDATE_GRACE_MS,
      deadlineAt: releasedAt + UPDATE_GRACE_MS,
    };
  } catch {
    return null;
  }
}

// 24 soatlik o'tish davri holati: deadlineAt o'tmaguncha ilova ishlayveradi (grace), o'tgach — majburiy (426)
export function releaseUpdateState(apk, appVersionCode, time = Date.now()) {
  const code = Number(appVersionCode) || 0;
  if (!apk || !code || code >= apk.versionCode) {
    return { outdated: false, mandatory: false, remainingMs: 0, deadlineAt: null };
  }
  const releasedAt = Number(apk.releasedAt) || 0;
  const deadlineAt = releasedAt > 0 ? releasedAt + (Number(apk.graceMs) || UPDATE_GRACE_MS) : 0;
  const remainingMs = Math.max(0, deadlineAt - time);
  return { outdated: true, mandatory: remainingMs === 0, remainingMs, deadlineAt: deadlineAt || null };
}

// «24.6 MB»
export const sizeText = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

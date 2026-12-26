// Lock / pid faylidagi raqam HAQIQATAN operator (ops.js) jarayonimi (2026-12-26 hodisasi): konteyner qayta yonganda
// PID'lar boshidan beriladi — eski Sarvarning 15-raqami «npm start»ga tegdi, lock «band» ko'rinib, Sarvar 13 soat ko'tarilmadi
import { readFileSync } from "node:fs";

const readCmdline = (pid) => readFileSync(`/proc/${pid}/cmdline`, "utf8");

export function opsProcessAlive(pid, { self = process.pid, kill = process.kill.bind(process), cmdline = readCmdline } = {}) {
  // O'zimizning raqam — eski fayldan qolgan: biz hali hech narsa yozmaganmiz
  if (!Number.isInteger(pid) || pid <= 0 || pid === self) return false;
  try {
    kill(pid, 0);
  } catch (e) {
    if (e.code !== "EPERM") return false;
  }
  try {
    return cmdline(pid).split("\0").some((arg) => /(^|\/)ops\.js$/.test(arg));
  } catch (e) {
    // Jarayon shu orada tugagan bo'lsa — o'lik; /proc umuman o'qilmasa — ehtiyot uchun tirik deb hisoblanadi
    return e.code !== "ENOENT" && e.code !== "ESRCH";
  }
}

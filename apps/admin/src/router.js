// Kichik router: sahifalar ro'yxati va manzil ↔ sahifa. React qismi — router.jsx.
// Hamma sahifalar /admin ostida; server har qanday /admin/... uchun bitta index.html beradi.
export const BASE = "/admin";

export const ROUTES = [
  { path: "/", id: "overview", title: "Bosh sahifa" },
  { path: "/yuklar", id: "loads", title: "Yuklar" },
  { path: "/elonlar", id: "queue", title: "E'lonlar" }, // 2026-11-20 gacha «Navbat» (/navbat)
  {
    // 2026-12-10 gacha «Haydovchilar» (/haydovchilar). Endi bitta bo'lim, ichida rol bo'yicha ikkita kichik bo'lim;
    // «Foydalanuvchilar»ning o'zi — hammasi (rol tanlamaganlar ham shu yerda ko'rinadi).
    path: "/foydalanuvchilar",
    id: "drivers",
    title: "Foydalanuvchilar",
    children: [
      { path: "/foydalanuvchilar/haydovchilar", role: "haydovchi", title: "Haydovchilar" },
      { path: "/foydalanuvchilar/yuk-beruvchilar", role: "yuk_beruvchi", title: "Yuk beruvchilar" },
    ],
  },
  { path: "/ilova", id: "app", title: "Ilova" }, // Android ilova foydalanuvchilari va qurilmalari (2026-12-05)
  { path: "/tranzaksiyalar", id: "payments", title: "Tranzaksiyalar" }, // obuna va yulduz to'lovlari, cheklar (2026-12-13)
  { path: "/obuna", id: "plans", title: "Obuna sozlamalari" },
  { path: "/yulduzchalar", id: "stars", title: "Yulduzlar" }, // missiyalar, yulduz sovg'a qilish, narxlar (2026-12-12)
  { path: "/chegirmalar", id: "promos", title: "Chegirmalar" }, // aksiyalar: rejalashtirilgan xabar, sovg'a obuna, chegirma (2026-12-10)
  { path: "/manbalar", id: "sources", title: "Manbalar" },
  { path: "/azolik", id: "required", title: "A'zolik" },
  { path: "/jarayonlar", id: "processes", title: "Jarayonlar" },
  { path: "/ai", id: "ai", title: "AI" },
  { path: "/xatolar", id: "errors", title: "Xatolar" },
  { path: "/adminlar", id: "admins", title: "Adminlar", ownerOnly: true }, // faqat egasi ko'radi: adminlar va ish jurnali (2026-12-12)
];

// "/admin/yuklar/" → "/yuklar"; "/admin" → "/"; boshqa joy → null
export function pathInApp(pathname, base = BASE) {
  let clean = pathname || "/";
  try {
    clean = decodeURI(clean);
  } catch {
    // buzilgan %-kod — o'zini qoldiramiz
  }
  clean = clean.replace(/\/{2,}/g, "/");
  if (clean !== base && !clean.startsWith(`${base}/`)) return null;
  const rest = clean.slice(base.length).replace(/\/+$/, "");
  return rest || "/";
}

// Eski manzillar (saqlab qo'yilgan havolalar ishlayversin)
const ALIASES = { "/navbat": "/elonlar", "/haydovchilar": "/foydalanuvchilar/haydovchilar" };

const realPath = (pathname, base) => {
  const path = pathInApp(pathname, base);
  return ALIASES[path] ?? path;
};

// Manzil → sahifa (topilmasa null). Kichik bo'lim manzili ham o'z bo'limining sahifasini beradi.
export function routeFor(pathname, base = BASE) {
  const real = realPath(pathname, base);
  return ROUTES.find((r) => r.path === real || r.children?.some((c) => c.path === real)) ?? null;
}

// Manzil → kichik bo'lim ({ path, role, title }); bo'limning o'zida yoki boshqa sahifada — null
export function childFor(pathname, base = BASE) {
  const real = realPath(pathname, base);
  for (const route of ROUTES) {
    const child = route.children?.find((c) => c.path === real);
    if (child) return child;
  }
  return null;
}

// "/yuklar" → "/admin/yuklar", "/" → "/admin/"
export function hrefFor(path, base = BASE) {
  return path === "/" ? `${base}/` : `${base}${path}`;
}

// Havolani o'zimiz ochamizmi (pushState) yoki brauzerga qo'yamizmi (yangi oyna, Ctrl+bosish)
export function shouldIntercept(event) {
  return !(event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);
}

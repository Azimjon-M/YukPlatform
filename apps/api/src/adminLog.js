// Boshqaruv markazida qilingan ishlar jurnali (store admins.js admin_log): har bir o'zgartiruvchi so'rov (GET emas)
// tugagach bitta qator — kim, nima qildi, natija. Bu fayl — so'rovni o'zbekcha nomga aylantirish va mazmunini
// xavfsiz (parol / kalitlarsiz) qisqartirish. Sof funksiyalar — sinovi test/adminLog.test.js da.

// [usul, yo'l andozasi, nomi] — birinchi mos kelgani olinadi. Ro'yxatda yo'q so'rov «POST /yo'l» ko'rinishida yoziladi.
const ACTIONS = [
  ["POST", /^\/password$/, "O'z parolini almashtirdi"],
  ["POST", /^\/account$/, "Login yoki parolini almashtirdi"],
  ["POST", /^\/admins$/, "Yangi admin qo'shdi"],
  ["PATCH", /^\/admins\/\d+$/, "Adminni o'zgartirdi"],
  ["DELETE", /^\/admins\/\d+$/, "Adminni o'chirdi"],
  ["DELETE", /^\/drivers\/[^/]+$/, "Foydalanuvchini butunlay o'chirdi"],
  ["PATCH", /^\/drivers\/[^/]+$/, "Foydalanuvchini o'zgartirdi (rol / obuna / admin / blok)"],
  ["POST", /^\/drivers\/[^/]+\/web-link$/, "Foydalanuvchi nomidan kirish havolasini oldi"],
  ["POST", /^\/drivers\/[^/]+\/stars$/, "Foydalanuvchiga yulduzcha berdi / oldi"],
  ["POST", /^\/stars\/grant$/, "Yulduzcha sovg'a qildi"],
  ["PUT", /^\/plan-settings$/, "Obuna narxlari va sozlamalarini o'zgartirdi"],
  ["PUT", /^\/invite-settings$/, "Taklif sozlamalarini o'zgartirdi"],
  ["PUT", /^\/star-settings$/, "Yulduzcha narxlarini o'zgartirdi"],
  ["POST", /^\/star-missions$/, "Yulduzcha missiyasi qo'shdi"],
  ["PATCH", /^\/star-missions\/[^/]+$/, "Yulduzcha missiyasini o'zgartirdi"],
  ["DELETE", /^\/star-missions\/[^/]+$/, "Yulduzcha missiyasini o'chirdi"],
  ["POST", /^\/payments\/[^/]+\/decide$/, "To'lov bo'yicha qaror qildi"],
  ["POST", /^\/promos$/, "Aksiya yaratdi"],
  ["PUT", /^\/promos\/[^/]+$/, "Aksiyani tahrirladi"],
  ["PATCH", /^\/promos\/[^/]+$/, "Aksiyani yoqdi / to'xtatdi"],
  ["DELETE", /^\/promos\/[^/]+$/, "Aksiyani o'chirdi"],
  ["POST", /^\/promos\/[^/]+\/test$/, "Aksiyani sinov uchun yubordi"],
  ["PUT", /^\/promos\/[^/]+\/image$/, "Aksiya rasmini qo'ydi"],
  ["DELETE", /^\/promos\/[^/]+\/image$/, "Aksiya rasmini o'chirdi"],
  ["POST", /^\/promo-codes$/, "Promokod yaratdi"],
  ["PATCH", /^\/promo-codes\/[^/]+$/, "Promokodni yoqdi / to'xtatdi"],
  ["DELETE", /^\/promo-codes\/[^/]+$/, "Promokodni o'chirdi"],
  ["POST", /^\/sources$/, "Manba (guruh / kanal) qo'shdi"],
  ["PATCH", /^\/sources\/[^/]+$/, "Manbani o'zgartirdi"],
  ["DELETE", /^\/sources\/[^/]+$/, "Manbani o'chirdi"],
  ["POST", /^\/sources\/join-all$/, "Hamma manbaga a'zo bo'lishni so'radi"],
  ["POST", /^\/sources\/[^/]+\/join$/, "Manbaga a'zo bo'lishni so'radi"],
  ["DELETE", /^\/sources\/[^/]+\/join$/, "Manbaga a'zo bo'lishni bekor qildi"],
  ["POST", /^\/required-chats$/, "Majburiy a'zolikka chat qo'shdi"],
  ["DELETE", /^\/required-chats\/[^/]+$/, "Majburiy a'zolikdan chatni olib tashladi"],
  ["POST", /^\/tg-accounts\//, "Telegram akkauntini yangiladi / skanerladi"],
  ["PUT", /^\/share\//, "E'lon ulashish sozlamalarini o'zgartirdi"],
  ["POST", /^\/share\//, "Ulashish guruhlarini qayta tekshirdi"],
  ["POST", /^\/ai\/keys$/, "AI kaliti qo'shdi"],
  ["PATCH", /^\/ai\/keys\/[^/]+$/, "AI ulanishini o'zgartirdi"],
  ["DELETE", /^\/ai\/keys\/[^/]+$/, "AI kalitini o'chirdi"],
  ["POST", /^\/ai\//, "AI kalitini tekshirdi / sinadi"],
  ["POST", /^\/processes\/[^/]+\/[^/]+$/, "Jarayonni boshqardi (ishga tushirish / to'xtatish / restart)"],
  ["PATCH", /^\/app\/users\/[^/]+$/, "Ilova foydalanuvchisini o'zgartirdi"],
  ["DELETE", /^\/app\/users\//, "Ilova qurilmasi / bildirishnomasini o'chirdi"],
  ["POST", /^\/app\//, "Ilovaga bildirishnoma yubordi"],
  ["DELETE", /^\/posts\/failed$/, "Xato e'lonlarni tozaladi"],
  ["DELETE", /^\/errors/, "Xatolar jurnalini tozaladi"],
  ["POST", /^\/errors\//, "Xatoni e'tiborsiz qoldirdi / qaytardi"],
];

export function actionName(method, path) {
  const clean = String(path ?? "").split("?")[0];
  return ACTIONS.find(([m, re]) => m === method && re.test(clean))?.[2] ?? `${method} ${clean}`;
}

// Jurnalga yozilmaydigan maydonlar: parol, kalit, token va shunga o'xshashlar — qiymati «•••» bo'ladi
const SECRET_FIELD = /pass|parol|key|kalit|token|secret|repeat|session/i;
const short = (value) => {
  if (typeof value === "string") return value.length > 80 ? `${value.slice(0, 80)}…` : value;
  if (Array.isArray(value)) return value.length > 8 ? [...value.slice(0, 8).map(short), `…(${value.length})`] : value.map(short);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).slice(0, 20).map(([k, v]) => [k, SECRET_FIELD.test(k) ? "•••" : short(v)]));
  return value;
};

// So'rov mazmuni → jurnal uchun qisqa matn (≤ 500 belgi); fayl (rasm) → «(fayl)», bo'sh → null
export function detailOf(body) {
  if (body == null) return null;
  if (Buffer.isBuffer(body)) return "(fayl)";
  if (typeof body !== "object" || !Object.keys(body).length) return null;
  const text = JSON.stringify(short(body));
  return text.length > 500 ? `${text.slice(0, 500)}…` : text;
}

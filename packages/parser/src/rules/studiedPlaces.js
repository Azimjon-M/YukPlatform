// E'lonlardan o'rganilgan joy nomlari va yozilishlari (2026-12-05, Azimjon: «yuklarni o'rgan: nima deyilyapti, qanday
// xatolar bor, qaysi so'zga o'xshayapti — va uni algoritmga tushuntir»). Manba: 10 kunlik 358 ming takrorsiz e'lon.
// Usul: lug'at tanimagan so'z viloyat nomidan KEYIN kelgan holatlar sanaldi («Surxondaryo Oltinsoydan», Targo shablonidagi
// «Кашкадарья, Касан тумани») — so'z deyarli har doim (90–100%) bitta viloyat nomidan keyin kelsa, u o'sha viloyatdagi joy.
// Har biri qo'lda ko'rib chiqilgan; oddiy so'zlar (bozor, zavod, «jahon», «lola», «olmos», «azot» …) kiritilmagan.
// Asosiy turlari: ruscha yozilish (Kasan, Gijduvan, Chartak, Jambay), o / a almashishi (Nishan, Alat, Bagat),
// qisqa og'zaki shakl (Sharxon = Shahrixon, Urgit = Urgut, Begavot = Bekobod), lug'atda yo'q tuman va qishloqlar.
// [yozilishi, viloyat, shahar]. learnedPlaces.js dan alohida — u skript bilan qayta yoziladi, bu ro'yxat esa qo'lda.
export const STUDIED_PLACES = [
  // Qashqadaryo
  ["kasan", "qashqadaryo", "Koson"], ["kason", "qashqadaryo", "Koson"], ["kitab", "qashqadaryo", "Kitob"], ["nishan", "qashqadaryo", "Nishon"],
  ["chirakchi", "qashqadaryo", "Chiroqchi"], ["yakkabag", "qashqadaryo", "Yakkabog'"], ["dexkanabad", "qashqadaryo", "Dehqonobod"],
  ["yerqo'rg'on", "qashqadaryo", "Yerqo'rg'on"], ["yerqorgon", "qashqadaryo", "Yerqo'rg'on"], ["erqurgon", "qashqadaryo", "Yerqo'rg'on"], ["erkurgon", "qashqadaryo", "Yerqo'rg'on"],
  ["kokdala", "qashqadaryo", "Ko'kdala"], ["kasb", "qashqadaryo", "Kasbi"], ["kasbiy", "qashqadaryo", "Kasbi"],
  ["po'lati", "qashqadaryo", "Po'lati"], ["pulati", "qashqadaryo", "Po'lati"], ["pulate", "qashqadaryo", "Po'lati"],
  ["jenov", "qashqadaryo", "Jeynov"], ["jeynov", "qashqadaryo", "Jeynov"], ["yettitom", "qashqadaryo", "Yettitom"], ["yetitom", "qashqadaryo", "Yettitom"], ["yittitom", "qashqadaryo", "Yettitom"],
  ["cho'lota", "qashqadaryo", "Cho'lota"], ["chulota", "qashqadaryo", "Cho'lota"], ["poshton", "qashqadaryo", "Poshton"], ["guvalak", "qashqadaryo", "G'uvalak"],
  ["beshkin", "qashqadaryo", "Beshkent"], ["varganza", "qashqadaryo", "Varganza"],
  // Buxoro
  ["gijduvan", "buxoro", "G'ijduvon"], ["karakul", "buxoro", "Qorako'l"], ["alat", "buxoro", "Olot"], ["vabkent", "buxoro", "Vobkent"], ["shafirkan", "buxoro", "Shofirkon"],
  // Surxondaryo
  ["oltinsoy", "surxondaryo", "Oltinsoy"], ["altinsay", "surxondaryo", "Oltinsoy"], ["sariasiya", "surxondaryo", "Sariosiyo"], ["saraosiyo", "surxondaryo", "Sariosiyo"],
  ["jarkurgan", "surxondaryo", "Jarqo'rg'on"], ["djarkurgan", "surxondaryo", "Jarqo'rg'on"], ["kumkurgan", "surxondaryo", "Qumqo'rg'on"], ["baysun", "surxondaryo", "Boysun"],
  ["muzrabad", "surxondaryo", "Muzrabot"], ["muzrobot", "surxondaryo", "Muzrabot"],
  // Navoiy
  ["nurata", "navoiy", "Nurota"], ["xatirchi", "navoiy", "Xatirchi"], ["tamdi", "navoiy", "Tomdi"],
  // Samarqand
  ["narpay", "samarqand", "Narpay"], ["jambay", "samarqand", "Jomboy"], ["djambay", "samarqand", "Jomboy"], ["tayloq", "samarqand", "Toyloq"], ["taylak", "samarqand", "Toyloq"],
  ["ishtixan", "samarqand", "Ishtixon"], ["nurabad", "samarqand", "Nurobod"], ["koshrabad", "samarqand", "Qo'shrabot"], ["akdarya", "samarqand", "Oqdaryo"],
  ["pasdarg'om", "samarqand", "Pastdarg'om"], ["pasdargom", "samarqand", "Pastdarg'om"], ["charxin", "samarqand", "Charxin"], ["sochak", "samarqand", "So'chak"],
  ["urgit", "samarqand", "Urgut"], ["urguti", "samarqand", "Urgut"], ["bog'zog'on", "samarqand", "Bog'izag'on"], ["bogzogon", "samarqand", "Bog'izag'on"],
  ["loyish", "samarqand", "Loyish"], ["loeish", "samarqand", "Loyish"], ["motret", "samarqand", "Motrid"],
  // Namangan
  ["chartak", "namangan", "Chortoq"], ["uchkurgan", "namangan", "Uchqo'rg'on"], ["yangikurgan", "namangan", "Yangiqo'rg'on"], ["narin", "namangan", "Norin"],
  ["mingbuloq", "namangan", "Mingbuloq"], ["mingbulak", "namangan", "Mingbuloq"], ["rovuston", "namangan", "Rovuston"],
  // Farg'ona
  ["beshbola", "fargona", "Beshbola"], ["altiarik", "fargona", "Oltiariq"], ["yazyavan", "fargona", "Yozyovon"], ["bagdad", "fargona", "Bog'dod"],
  ["uchkuprik", "fargona", "Uchko'prik"], ["tashlak", "fargona", "Toshloq"], ["qumtepa", "fargona", "Marg'ilon"],
  // Andijon
  ["shaxrixan", "andijon", "Shahrixon"], ["sharxon", "andijon", "Shahrixon"], ["jalalkuduk", "andijon", "Jalaquduq"], ["djalalkuduk", "andijon", "Jalaquduq"],
  ["bulakbashi", "andijon", "Buloqboshi"], ["xodjaabad", "andijon", "Xo'jaobod"], ["xujabod", "andijon", "Xo'jaobod"], ["xojabot", "andijon", "Xo'jaobod"], ["xojobod", "andijon", "Xo'jaobod"], ["xo'jobod", "andijon", "Xo'jaobod"],
  ["izbosqon", "andijon", "Izboskan"], ["izbosgan", "andijon", "Izboskan"], ["izbaskan", "andijon", "Izboskan"], ["altinkul", "andijon", "Oltinko'l"],
  // Jizzax
  ["farish", "jizzax", "Forish"], ["forij", "jizzax", "Forish"], ["forsh", "jizzax", "Forish"], ["zaamin", "jizzax", "Zomin"], ["gallyaaral", "jizzax", "G'allaorol"], ["galyaral", "jizzax", "G'allaorol"],
  ["dashtobod", "jizzax", "Dashtobod"],
  // Xorazm
  ["gurlen", "xorazm", "Gurlan"], ["shavat", "xorazm", "Shovot"], ["xazarasp", "xorazm", "Hazorasp"], ["bagat", "xorazm", "Bog'ot"], ["koshkupir", "xorazm", "Qo'shko'pir"],
  ["tuproqqal'a", "xorazm", "Tuproqqal'a"], ["tuprokkala", "xorazm", "Tuproqqal'a"], ["sarimoy", "xorazm", "Sarimoy"], ["urgenj", "xorazm", "Urganch"],
  // Qoraqalpog'iston
  ["ellikqal'a", "qoraqalpogiston", "Ellikqal'a"], ["ellikkala", "qoraqalpogiston", "Ellikqal'a"], ["amudaryo", "qoraqalpogiston", "Amudaryo"],
  ["qo'ng'irod", "qoraqalpogiston", "Qo'ng'irot"], ["kunrot", "qoraqalpogiston", "Qo'ng'irot"], ["jaslik", "qoraqalpogiston", "Jasliq"],
  // Toshkent shahri va viloyati
  ["qo'yliq", "toshkent_sh", "Toshkent"], ["koylik", "toshkent_sh", "Toshkent"], ["jomiy", "toshkent_sh", "Toshkent"], ["o'rikzor", "toshkent_sh", "Toshkent"], ["urikzor", "toshkent_sh", "Toshkent"],
  ["sitiy", "toshkent_sh", "Toshkent"],
  ["xasanboy", "toshkent", "Hasanboy"], ["o'rtasaroy", "toshkent", "O'rtasaroy"], ["urtasaroy", "toshkent", "O'rtasaroy"], ["bo'stonliq", "toshkent", "Bo'stonliq"], ["bustonliq", "toshkent", "Bo'stonliq"],
  ["yallama", "toshkent", "Yallama"], ["kiles", "toshkent", "Keles"], ["kelis", "toshkent", "Keles"], ["begavot", "toshkent", "Bekobod"], ["angerin", "toshkent", "Angren"],
  ["buka", "toshkent", "Bo'ka"], ["bukka", "toshkent", "Bo'ka"],
];

// Oddiy so'zga o'xshaydigan qisqa shakllar: faqat yo'nalish qo'shimchasi bilan («bukadan», «kasbga») yoki «A - B» qatorida joy
// («4 ta buqa bor» — ho'kiz, Bo'ka emas; «kasb» — hunar)
export const STUDIED_NEED_SUFFIX = ["buka", "bukka", "kasb", "narin", "alat", "bagat", "sochak", "kelis", "kiles", "forsh"];

// «⭐ Yulduzlarim» sahifasi (2026-12-12, Azimjon: «alohida Yulduzlarim sahifa … nechta yulduz, sotib olishlar
// va qanday ko'paytirsa bo'ladi»). Account'ning o'ng tepasidagi «⭐ N +» dan ochiladi (App.jsx): yulduz soni —
// sahifa boshiga, «+» — «Yulduz ko'paytirish» bo'limiga suradi (focus="earn").
// Bo'limlar: balans → 🛒 Yulduzga obuna (o'ziga / sovg'a: 16 belgili kod yoki @username, telefon) + Promokod →
// ➕ Yulduz ko'paytirish (missiyalar + do'stlarni taklif qilish) → 🧾 Tarix. Hisob-kitob serverda (@yuk/store stars.js).
import { useEffect, useState } from "react";
import { buyWithStars, cancelStarGift, claimStarMission, giftWithStars, redeemStarCode, sendStars } from "./api.js";
import { InviteCard } from "./InviteCard.jsx";
import { confirmAction, openLink } from "./telegram.js";
import { Section } from "./ui.jsx";
import { historyTime, historyWhat, offerName, buyAmounts, buyBlockText, buyUrl, sumText } from "./stars.js";

export const EARN_ID = "yulduz-yigish";

// Tugma ichidagi loader: amal ketayotganda aylanuvchi belgi va matn (Azimjon, 2026-12-13: «qotib qolmasdan loader qo'shsak»)
function Wait({ text }) {
  return (
    <span className="btn-wait" role="status">
      <span className="spin" />
      {text}
    </span>
  );
}

// Sovg'a olinganda chiqadigan tabrik oynasi (Azimjon, 2026-12-13: «modalga o'xshash animatsiya … kimdan, nima qabul qildingiz»).
// prize — store.redeemStarGift javobi: { stars, balance, from, fromUsername, starCode?, promo? } yoki { plan, days, until, from, fromUsername }
export function GiftModal({ prize, onClose }) {
  if (!prize) return null;
  const isStars = prize.stars > 0;
  const who = prize.promo ? null : prize.from;
  const user = prize.fromUsername && who !== `@${prize.fromUsername}` ? `@${prize.fromUsername}` : null;
  const until = prize.until ? new Date(prize.until).toLocaleDateString("uz-UZ", { day: "numeric", month: "long", year: "numeric" }) : null;
  return (
    <div className="gift-modal" role="dialog" aria-modal="true" aria-label="Sovg'a qabul qilindi" onClick={onClose}>
      <div className="gift-card" onClick={(e) => e.stopPropagation()}>
        <div className="gift-burst" aria-hidden="true">
          {Array.from({ length: 12 }, (_, i) => (
            <span key={i} style={{ "--i": i }}>
              {isStars ? "⭐" : i % 2 ? "✨" : "🎉"}
            </span>
          ))}
        </div>
        <div className="gift-icon" aria-hidden="true">
          🎁
        </div>
        <h3>Tabriklaymiz!</h3>
        <p className="gift-from">
          {prize.promo ? (
            <>
              <b>{prize.promo}</b> promokodi qabul qilindi
            </>
          ) : who ? (
            <>
              <b>{who}</b>
              {user && <span> ({user})</span>} sizga sovg'a yubordi
            </>
          ) : (
            "Sizga sovg'a yuborildi"
          )}
        </p>
        <p className="gift-what">{isStars ? `+${prize.stars} ⭐` : `${prize.plan === "max" ? "💎 Max" : "⭐ Pro"} · ${prize.days} kun`}</p>
        <p className="hint">
          {isStars ? `Yulduzlar hisobingizga tushdi. Balansingiz: ${prize.balance} ⭐` : prize.waits ? `Navbatga qo'shildi: hozirgi kattaroq obunangiz tugagach boshlanadi${until ? ` va ${until} gacha ishlaydi` : ""}.` : until ? `Obunangiz ${until} gacha yoqildi.` : "Obunangiz yoqildi."}
        </p>
        <button type="button" className="primary gift-ok" onClick={onClose}>
          Zo'r, rahmat!
        </button>
      </div>
    </div>
  );
}

const PLAN_NAME = { pro: "⭐ Pro", max: "💎 Max" };
const PERIOD_NAME = { week: "1 hafta", month: "1 oy", year: "1 yil" };

export function StarsPage({ stars, setStars, focus, onMe }) {
  const [gift, setGift] = useState(null); // sovg'a qilinayotgan taklif
  const [pick, setPick] = useState(null); // tanlangan taklif kaliti "pro:month" (bo'sh — birinchi yetadigani)
  const [code, setCode] = useState("");
  const [sendAmount, setSendAmount] = useState("");
  const [busy, setBusy] = useState(null); // ishlayotgan amal kaliti ("send", "kod", "gift", "buy:pro:week", "cancel:KOD") | null — tugmada loader
  const [note, setNote] = useState(null); // { ok, text }
  const [prize, setPrize] = useState(null); // hozirgina olingan sovg'a (redeem javobi) — tabrik oynasida ko'rsatiladi
  const [copied, setCopied] = useState(null);
  useEffect(() => {
    // Effekt hech narsa qaytarmasin: Telegram Android'da window.scrollTo qiymat qaytaradi — React uni «tozalash
    // funksiyasi» deb chaqirib, sahifadan chiqishda yiqilardi («l is not a function», 2026-12-12)
    if (focus.to !== "earn") {
      window.scrollTo(0, 0);
      return undefined;
    }
    const timer = setTimeout(() => {
      const el = document.getElementById(EARN_ID);
      if (!el) return;
      el.scrollIntoView({ behavior: "smooth", block: "start" });
      el.classList.add("flash");
      setTimeout(() => el.classList.remove("flash"), 1200);
    }, 120);
    return () => clearTimeout(timer);
  }, [focus]);

  // at — natija xabari qaysi bo'limda chiqadi: "obuna" | "kod" | "jonat"
  async function run(work, done, at = "obuna", key = at) {
    if (busy) return;
    setBusy(key);
    setNote(null);
    try {
      const answer = await work();
      setStars(answer.stars);
      if (answer.me) onMe?.(answer.me);
      setNote({ ok: true, text: done(answer.result), at });
      return answer.result;
    } catch (error) {
      setNote({ ok: false, text: error.message, at });
    } finally {
      setBusy(null);
    }
  }
  async function buy(offer) {
    if (!(await confirmAction(`${offerName(offer)} — ${offer.stars} ⭐. Olasizmi?`))) return;
    await run(() => buyWithStars(offer.plan, offer.period), (r) => (r.waits ? `✅ ${offerName(offer)} navbatga qo'shildi — hozirgi kattaroq obunangiz tugagach boshlanadi. Qoldi: ${r.balance} ⭐` : `✅ ${offerName(offer)} yoqildi. Qoldi: ${r.balance} ⭐`), "obuna", `buy:${offer.plan}:${offer.period}`);
  }
  // Obunani sovg'a qilish — faqat kod orqali (Azimjon, 2026-12-13: «@username va telefon joyini olib tashla, faqat kod yaratish qolsin»)
  async function sendGift() {
    const made = await run(() => giftWithStars(gift.plan, gift.period), () => "🎁 Sovg'a kodi tayyor. Do'stingizga yuboring.", "obuna", "gift");
    if (made) setGift(null);
  }
  // Yulduzning o'zini boshqa foydalanuvchiga jo'natish (kamida 10 ⭐; qabul qiluvchi bizda ro'yxatda bo'lishi kerak)
  const sendMin = stars.send?.min ?? 10;
  // Yulduz jo'natish — kod orqali (Azimjon, 2026-12-13): yulduz yechiladi, bir martalik kod chiqadi; do'st uni «Sovg'ani olish» ga kiritadi
  async function sendTo(event) {
    event.preventDefault();
    const amount = Math.round(Number(sendAmount));
    if (!(amount >= sendMin)) return;
    if (!(await confirmAction(`${amount} ⭐ uchun kod yaratilsinmi? Yulduz hisobingizdan yechiladi; kod ishlatilmasa, bekor qilib qaytarib olasiz.`))) return;
    const made = await run(() => sendStars(amount), (r) => `✅ ${r.stars} ⭐ lik kod tayyor. Uni do'stingizga yuboring. Qoldi: ${r.balance} ⭐`, "jonat", "send");
    if (made) setSendAmount("");
  }
  async function redeem(event) {
    event.preventDefault();
    if (!code.trim()) return;
    const got = await run(() => redeemStarCode(code), (r) => r.stars ? `🎁 ${r.starCode ? "Kod" : "Promokod"} qabul qilindi: +${r.stars} ⭐${r.from ? ` (${r.from} dan)` : ""}` : `🎁 Sovg'a qabul qilindi — ${r.plan === "max" ? "Max" : "Pro"} (${r.days} kun)${r.from ? `, ${r.from} dan` : ""}.`, "kod", "kod");
    if (got) {
      setCode("");
      setPrize(got); // tabrik oynasi (GiftModal)
    }
  }
  async function cancel(g) {
    if (!(await confirmAction("Kodni bekor qilasizmi? Yulduzlar qaytadi."))) return;
    await run(() => cancelStarGift(g.code), (r) => `↩️ Kod bekor qilindi — ${r.stars} ⭐ qaytarildi.`, g.plan === "stars" ? "jonat" : "obuna", `cancel:${g.code}`);
  }
  // «Havolani ochish» missiyasi: havola ochiladi va yulduz beriladi
  async function openMission(m, event) {
    openLink(m.url, event);
    await run(() => claimStarMission(m.id), (r) => `🎉 Missiya bajarildi — +${r.stars} ⭐`);
  }
  async function copy(g) {
    try {
      await navigator.clipboard.writeText(g.text);
      setCopied(g.code);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      /* nusxa olinmadi — kod ekranda turibdi */
    }
  }
  const open = stars.gifts.filter((g) => g.state === "open");
  const shareUrl = (g) => `https://t.me/share/url?url=${encodeURIComponent(g.link ?? "")}&text=${encodeURIComponent(`🎁 Sizga Yuk Ekspertda ${g.plan === "stars" ? `${g.stars} ⭐ yulduz` : "sovg'a"}! Havolani bosing yoki botga kodni yozing: ${g.text}`)}`;
  // Ishlatilmagan kod kartasi: kod, «Yuborish», «Nusxa», «Bekor qilish» (obuna sovg'asi ham, yulduz kodi ham)
  const codeBox = (g) => (
          <div className="plan-box" key={g.code}>
            <p className="hint">
              🔑 {g.plan === "stars" ? `${g.stars} ⭐ lik kod` : `Sovg'a kodi — ${g.plan === "max" ? "Max" : "Pro"} (${g.days} kun)`}, bir marta ishlaydi:
            </p>
            <p className="hint star-code">{g.text}</p>
            <div className="account-actions">
              {g.link && (
                <a className="secondary plan-action" href={shareUrl(g)} target="_blank" rel="noopener noreferrer" onClick={(e) => openLink(shareUrl(g), e)}>
                  📤 Yuborish
                </a>
              )}
              <button type="button" className="secondary plan-action" onClick={() => copy(g)}>
                {copied === g.code ? "✅ Nusxa olindi" : "📋 Nusxa"}
              </button>
              <button type="button" className="secondary" disabled={busy} onClick={() => cancel(g)}>
                {busy === `cancel:${g.code}` ? <Wait text="Bekor qilinyapti…" /> : "↩️ Bekor qilish"}
              </button>
            </div>
          </div>
  );
  // Tanlangan taklif: o'zi bosgani; bo'lmasa — yulduzi yetadigan birinchisi, u ham bo'lmasa — birinchi taklif
  const offerKey = (x) => `${x.plan}:${x.period}`;
  const picked = stars.offers.find((x) => offerKey(x) === pick) ?? stars.offers.find((x) => stars.balance >= x.stars) ?? stars.offers[0] ?? null;
  const pickLack = picked ? picked.stars - stars.balance : 0;
  const offerPlans = [...new Set(stars.offers.map((x) => x.plan))];
  const missions = stars.missions ?? [];
  const noteAt = (at) => note?.at === at && <p className={note.ok ? "hint star-note" : "hint star-note star-error"}>{note.text}</p>;

  return (
    <>
      <GiftModal prize={prize} onClose={() => setPrize(null)} />
      {/* Balans bu yerda ko'rsatilmaydi — o'ng tepada doim turadi (Azimjon, 2026-12-12). Faqat yangi mukofot xabari qoladi. */}
      {(stars.earned ?? []).length > 0 && (
        <div className="star-hero">
          {stars.earned.map((e) => (
            <span className="hint" key={e.id}>
              🎉 Missiya bajarildi: {e.title} — <b>+{e.stars} ⭐</b>
            </span>
          ))}
        </div>
      )}

      {/* Bir-biriga jo'natish — sahifaning tepasida, darhol ko'rinsin (Azimjon, 2026-12-12: «Mini App dagi Yulduz
          sahifasiga ham qo'sh» — pastda edi, ko'rinmagan) */}

      {/* Naqdga sotib olish (Azimjon, 2026-12-12): to'lov yordamchi chatida — chek tasdiqlangach yulduz shu hisobga tushadi */}
      {stars.buy && (
        <Section id="yulduz-sotib" title="💳 Yulduz sotib olish" hint={`1 ⭐ = ${sumText(stars.buy.price)}`}>
          {stars.buy.can ? (
            <>
              <div className="invite-actions star-buy">
                {buyAmounts(stars.buy).map((n) => (
                  <a key={n} className="secondary plan-action" href={buyUrl(stars.buy, n)} target="_blank" rel="noopener noreferrer" onClick={(e) => openLink(buyUrl(stars.buy, n), e)}>
                    {n} ⭐ · {sumText(n * stars.buy.price)}
                  </a>
                ))}
              </div>
              <p className="hint">Paketni tanlang — yordamchimiz @{stars.buy.support} chati ochiladi: to'lab, chek rasmini o'sha yerga yuborasiz. To'lov tasdiqlangach yulduzlar shu yerga tushadi.</p>
              <p className="hint invite-warn">⚠️ <b>Aynan paket summasini to'lang.</b> Boshqa summa tushsa, farqi qaytariladi, lekin bu vaqt oladi.</p>
            </>
          ) : (
            <p className="hint">🔒 {buyBlockText(stars.buy)}</p>
          )}
        </Section>
      )}

      <Section id="yulduz-xarid" title="🛒 Yulduzga obuna" hint={stars.offers.length ? "Obunani o'zingizga olasiz yoki do'stingizga sovg'a qilasiz." : "Yulduzga obuna almashtirish hozircha yoqilmagan — yig'ib turing."}>
        {/* Ixcham tanlov (Azimjon, 2026-12-13: «bo'yi juda ko'p — minimallashtir»): har obuna bir qator, muddatlar — tugmachalar;
            tanlangani ostida bitta «Olish / Sovg'a» qatori */}
        {offerPlans.map((plan) => (
          <div className="star-pick-row" key={plan}>
            <b className="star-pick-plan">{PLAN_NAME[plan] ?? plan}</b>
            <div className="star-pick-chips">
              {stars.offers
                .filter((o) => o.plan === plan)
                .map((o) => (
                  <button
                    key={o.period}
                    type="button"
                    className={`star-chip${picked === o ? " on" : ""}${stars.balance < o.stars ? " lack" : ""}`}
                    aria-pressed={picked === o}
                    onClick={() => {
                      setPick(offerKey(o));
                      setGift(null);
                    }}
                  >
                    <span>{PERIOD_NAME[o.period] ?? `${o.days} kun`}</span>
                    <small>{o.stars} ⭐</small>
                  </button>
                ))}
            </div>
          </div>
        ))}
        {picked && (
          <div className="star-pick-go">
            <p className="star-pick-sum">
              <b>{offerName(picked)}</b> · {picked.stars} ⭐{pickLack > 0 && <small className="hint"> — yana {pickLack} ⭐ kerak</small>}
            </p>
            <span className="star-offer-actions">
              <button type="button" className="primary star-go" disabled={busy || pickLack > 0} onClick={() => buy(picked)}>
                {busy === `buy:${picked.plan}:${picked.period}` ? <Wait text="Olinyapti…" /> : "Olish"}
              </button>
              <button type="button" className="secondary plan-action" disabled={busy || pickLack > 0} onClick={() => setGift(gift ? null : picked)}>
                🎁 Sovg'a
              </button>
            </span>
          </div>
        )}
        {gift && (
          <div className="plan-box">
            <p className="hint">
              🎁 <b>{offerName(gift)}</b> — {gift.stars} ⭐. Bir martalik 16 belgili kod yaratiladi, uni do'stingizga yuborasiz. Kod ishlatilmasa, bekor qilib
              yulduzni qaytarib olasiz.
            </p>
            <div className="account-actions">
              <button type="button" className="secondary plan-action" disabled={busy} onClick={sendGift}>
                {busy === "gift" ? <Wait text="Kod yaratilyapti…" /> : "🔑 Kod yaratish"}
              </button>
              <button type="button" className="secondary" disabled={busy} onClick={() => setGift(null)}>
                Bekor qilish
              </button>
            </div>
          </div>
        )}
        {open.filter((g) => g.plan !== "stars").map(codeBox)}
        {noteAt("obuna")}
      </Section>

      {/* Promokod / sovg'a kodi — alohida bo'lim (Azimjon, 2026-12-13) */}
      <Section id="yulduz-kod" title="🎁 Sovg'ani olish" hint="Sizga promokod yoki sovg'a kodi berishganmi? Shu yerga kiriting.">
        <form onSubmit={redeem}>
          <label className="ctrl star-ctrl">
            <span className="ctrl-label">Promokod</span>
            <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="ABCD-EFGH-JKLM-NPQR" autoCapitalize="characters" autoCorrect="off" />
          </label>
          <div className="account-actions">
            <button type="submit" className="secondary plan-action" disabled={busy || !code.trim()}>
              {busy === "kod" ? <Wait text="Tekshirilyapti…" /> : "🎁 Sovg'ani olish"}
            </button>
          </div>
        </form>
        {noteAt("kod")}
      </Section>

      {/* Asosiy yo'l — do'st taklif qilish (Azimjon, 2026-12-12: «default qilib do'stni qo'shish … haqida bo'lsin»);
          missiyalar — uning ostida. Taklif dasturi o'chirilgan bo'lsa InviteCard hech narsa chizmaydi */}
      <Section id={EARN_ID} title="➕ Yulduz ko'paytirish">
        <InviteCard />
        {missions.length > 0 && <p className="star-sub">🎯 Qo'shimcha missiyalar</p>}
        {missions.map((m) => (
          <div className={`star-mission${m.done ? " done" : ""}`} key={m.id}>
            <span>
              <b>{m.title}</b>
              {m.text && <small className="hint">{m.text}</small>}
              {!m.done && m.need != null && (
                <small className="hint">
                  {m.have} / {m.need}
                </small>
              )}
            </span>
            {m.done ? (
              <span className="star-mission-side">✅ +{m.stars} ⭐</span>
            ) : m.kind === "link" && m.url ? (
              <a className="secondary plan-action star-mission-side" href={m.url} target="_blank" rel="noopener noreferrer" onClick={(e) => openMission(m, e)}>
                Bajarish · +{m.stars} ⭐
              </a>
            ) : (
              <span className="star-mission-side">+{m.stars} ⭐</span>
            )}
          </div>
        ))}
      </Section>

      {stars.send && (
        <Section id="yulduz-jonat" title="📤 Yulduz jo'natish" hint="Nechta yulduz jo'natishni yozing — bir martalik kod chiqadi. Do'stingiz uni «Sovg'ani olish» ga kiritadi.">
          <form className="star-send" onSubmit={sendTo}>
            <label className="ctrl">
              <span className="ctrl-label">
                Nechta <em className={sendAmount !== "" && Number(sendAmount) < sendMin ? "ctrl-bad" : "ctrl-opt"}>eng kami {sendMin} ⭐</em>
              </span>
              <input type="number" inputMode="numeric" min={sendMin} max={stars.balance} value={sendAmount} onChange={(e) => setSendAmount(e.target.value)} placeholder={`masalan: ${sendMin}`} />
            </label>
            <button type="submit" className="primary star-send-btn" disabled={busy || !(Number(sendAmount) >= sendMin) || Number(sendAmount) > stars.balance}>
              {busy === "send" ? <Wait text="Kod yaratilyapti…" /> : "🔑 Kod yaratish"}
            </button>
          </form>
          {open.filter((g) => g.plan === "stars").map(codeBox)}
          <p className="hint">Kodni kim birinchi kiritsa, yulduz o'shanga tushadi — faqat o'sha odamga yuboring. Ishlatilmagan kodni bekor qilsangiz, yulduz qaytadi. Kuniga {stars.send.perDay} marta va jami {stars.send.starsPerDay} ⭐ gacha.</p>
          {noteAt("jonat")}
        </Section>
      )}
      <Section id="yulduz-tarix" title="🧾 Tarix" hint={stars.history.length ? null : "Hali harakat yo'q."}>
        {/* Oxirgi 15 ta harakat, o'z ichida suriladi — sahifa cho'zilib ketmaydi (Azimjon, 2026-12-13) */}
        {stars.history.length > 0 && (
          <div className="star-history-list">
            {stars.history.slice(0, 15).map((h) => (
              <div className="star-history" key={h.id}>
                <span className="star-history-text">
                  {historyWhat(h)}
                  <small>{historyTime(h)}</small>
                </span>
                <b className={h.amount > 0 ? "plus" : "minus"}>
                  {h.amount > 0 ? "+" : "−"}
                  {Math.abs(h.amount)} ⭐
                </b>
              </div>
            ))}
          </div>
        )}
      </Section>
    </>
  );
}

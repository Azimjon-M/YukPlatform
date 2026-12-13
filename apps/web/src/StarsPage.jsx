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
import { historyLine, offerName, buyAmounts, buyBlockText, buyUrl, sumText } from "./stars.js";

export const EARN_ID = "yulduz-yigish";

export function StarsPage({ stars, setStars, focus, onMe }) {
  const [gift, setGift] = useState(null); // sovg'a qilinayotgan taklif
  const [to, setTo] = useState("");
  const [code, setCode] = useState("");
  const [sendTarget, setSendTarget] = useState("");
  const [sendAmount, setSendAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null); // { ok, text }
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
  async function run(work, done, at = "obuna") {
    if (busy) return;
    setBusy(true);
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
      setBusy(false);
    }
  }
  async function buy(offer) {
    if (!(await confirmAction(`${offerName(offer)} — ${offer.stars} ⭐. Olasizmi?`))) return;
    await run(() => buyWithStars(offer.plan, offer.period), (r) => `✅ ${offerName(offer)} yoqildi. Qoldi: ${r.balance} ⭐`);
  }
  async function sendGift() {
    const target = to.trim();
    const made = await run(
      () => giftWithStars(gift.plan, gift.period, target),
      (r) => (r.code ? "🎁 Sovg'a kodi tayyor — pastda. Do'stingizga yuboring." : `✅ ${r.to ?? "Do'stingiz"}ga ${offerName(gift)} sovg'a qilindi.`),
    );
    if (made) {
      setGift(null);
      setTo("");
    }
  }
  // Yulduzning o'zini boshqa foydalanuvchiga jo'natish (kamida 10 ⭐; qabul qiluvchi bizda ro'yxatda bo'lishi kerak)
  const sendMin = stars.send?.min ?? 10;
  async function sendTo(event) {
    event.preventDefault();
    const amount = Math.round(Number(sendAmount));
    const target = sendTarget.trim();
    if (!target || !(amount >= sendMin)) return;
    if (!(await confirmAction(`${target} ga ${amount} ⭐ jo'natasizmi? Qaytarib bo'lmaydi.`))) return;
    const sent = await run(() => sendStars(target, amount), (r) => `✅ ${r.to ?? target} ga ${r.stars} ⭐ jo'natildi. Qoldi: ${r.balance} ⭐`, "jonat");
    if (sent) {
      setSendTarget("");
      setSendAmount("");
    }
  }
  async function redeem(event) {
    event.preventDefault();
    if (!code.trim()) return;
    const got = await run(() => redeemStarCode(code), (r) => r.stars ? `🎁 Promokod qabul qilindi: +${r.stars} ⭐` : `🎁 Sovg'a qabul qilindi — ${r.plan === "max" ? "Max" : "Pro"} (${r.days} kun)${r.from ? `, ${r.from} dan` : ""}.`, "kod");
    if (got) setCode("");
  }
  async function cancel(g) {
    if (!(await confirmAction("Kodni bekor qilasizmi? Yulduzlar qaytadi."))) return;
    await run(() => cancelStarGift(g.code), (r) => `↩️ Kod bekor qilindi — ${r.stars} ⭐ qaytarildi.`);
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
  const shareUrl = (g) => `https://t.me/share/url?url=${encodeURIComponent(g.link ?? "")}&text=${encodeURIComponent(`🎁 Sizga Yuk Ekspertda sovg'a! Havolani bosing yoki botga kodni yozing: ${g.text}`)}`;
  const missions = stars.missions ?? [];
  const noteAt = (at) => note?.at === at && <p className={note.ok ? "hint star-note" : "hint star-note star-error"}>{note.text}</p>;

  return (
    <>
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
        {stars.offers.map((o) => {
          const lack = stars.balance < o.stars;
          return (
            <div className="star-offer" key={`${o.plan}:${o.period}`}>
              <span>
                <b>{offerName(o)}</b> · {o.stars} ⭐{lack && <small className="hint"> — yana {o.stars - stars.balance} ⭐ kerak</small>}
              </span>
              <span className="star-offer-actions">
                <button type="button" className="secondary plan-action" disabled={busy || lack} onClick={() => buy(o)}>
                  Olish
                </button>
                <button type="button" className="secondary plan-action" disabled={busy || lack} onClick={() => setGift(gift === o ? null : o)}>
                  🎁 Sovg'a
                </button>
              </span>
            </div>
          );
        })}
        {gift && (
          <div className="plan-box">
            <p className="hint">
              🎁 <b>{offerName(gift)}</b> — kimga? @username yoki telefon raqamini yozing. Bo'sh qoldirsangiz — 16 belgili kod beriladi, uni do'stingizga
              yuborasiz.
            </p>
            <label className="ctrl star-ctrl">
              <span className="ctrl-label">Kimga</span>
              <input value={to} onChange={(e) => setTo(e.target.value)} placeholder="@username yoki telefon" autoCapitalize="none" autoCorrect="off" />
            </label>
            <div className="account-actions">
              <button type="button" className="secondary plan-action" disabled={busy} onClick={sendGift}>
                {to.trim() ? "🎁 Sovg'a qilish" : "🔑 Kod olish"}
              </button>
              <button type="button" className="secondary" disabled={busy} onClick={() => setGift(null)}>
                Bekor qilish
              </button>
            </div>
          </div>
        )}
        {open.map((g) => (
          <div className="plan-box" key={g.code}>
            <p className="hint">
              🔑 Sovg'a kodi — {g.plan === "max" ? "Max" : "Pro"} ({g.days} kun), bir marta ishlaydi:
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
                ↩️ Bekor qilish
              </button>
            </div>
          </div>
        ))}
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
              🎁 Sovg'ani olish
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
        <Section id="yulduz-jonat" title="📤 Yulduz jo'natish" hint={`Boshqa foydalanuvchiga — kamida ${sendMin} ⭐.`}>
          <form className="star-send" onSubmit={sendTo}>
            <label className="ctrl">
              <span className="ctrl-label">Kimga</span>
              <input value={sendTarget} onChange={(e) => setSendTarget(e.target.value)} placeholder="@username yoki telefon raqami" autoCapitalize="none" autoCorrect="off" />
            </label>
            <label className="ctrl">
              <span className="ctrl-label">
                Nechta <em className={sendAmount !== "" && Number(sendAmount) < sendMin ? "ctrl-bad" : "ctrl-opt"}>eng kami {sendMin} ⭐</em>
              </span>
              <input type="number" inputMode="numeric" min={sendMin} max={stars.balance} value={sendAmount} onChange={(e) => setSendAmount(e.target.value)} placeholder={`masalan: ${sendMin}`} />
            </label>
            <button type="submit" className="primary star-send-btn" disabled={busy || !sendTarget.trim() || !(Number(sendAmount) >= sendMin) || Number(sendAmount) > stars.balance}>
              📤 Jo'natish
            </button>
          </form>
          <p className="hint">U bizning foydalanuvchimiz bo'lishi kerak (botga kirgan). Kuniga {stars.send.perDay} marta va jami {stars.send.starsPerDay} ⭐ gacha. Jo'natilgan yulduz qaytarilmaydi.</p>
          {noteAt("jonat")}
        </Section>
      )}
      <Section id="yulduz-tarix" title="🧾 Tarix" hint={stars.history.length ? null : "Hali harakat yo'q."}>
        {stars.history.map((h) => (
          <div className="star-history" key={h.id}>
            <span>{historyLine(h)}</span>
            <b className={h.amount > 0 ? "plus" : "minus"}>
              {h.amount > 0 ? "+" : "−"}
              {Math.abs(h.amount)} ⭐
            </b>
          </div>
        ))}
      </Section>
    </>
  );
}

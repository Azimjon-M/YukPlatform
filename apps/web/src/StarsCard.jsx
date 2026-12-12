// Account → «⭐ Yulduzchalar» (2026-12-12; hisob-kitob serverda — @yuk/store stars.js, /pub/me/stars).
// Yulduzcha do'st taklif qilib yig'iladi (InviteCard); bu yerda: balans, yulduzchaga obuna (o'ziga yoki sovg'a —
// 16 belgili kod yoki @username / telefon bo'yicha), o'z kodlari va «Promokod» (sovg'a kodini kiritish).
// Server eski bo'lsa (yo'l yo'q) — bo'lim ko'rinmaydi.
import { useEffect, useState } from "react";
import { buyWithStars, cancelStarGift, getStars, giftWithStars, redeemStarCode } from "./api.js";
import { confirmAction, openLink } from "./telegram.js";
import { Section } from "./ui.jsx";
import { offerName, starHint } from "./stars.js";

export function StarsCard({ onMe }) {
  const [stars, setStars] = useState(null);
  const [gift, setGift] = useState(null); // sovg'a qilinayotgan taklif
  const [to, setTo] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null); // { ok, text }
  const [copied, setCopied] = useState(null);
  useEffect(() => {
    let alive = true;
    getStars()
      .then((data) => alive && setStars(data))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  if (!stars) return null;

  async function run(work, done) {
    if (busy) return;
    setBusy(true);
    setNote(null);
    try {
      const answer = await work();
      setStars(answer.stars);
      if (answer.me) onMe?.(answer.me);
      setNote({ ok: true, text: done(answer.result) });
      return answer.result;
    } catch (error) {
      setNote({ ok: false, text: error.message });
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
  async function redeem(event) {
    event.preventDefault();
    if (!code.trim()) return;
    const got = await run(() => redeemStarCode(code), (r) => `🎁 Sovg'a qabul qilindi — ${r.plan === "max" ? "Max" : "Pro"} (${r.days} kun)${r.from ? `, ${r.from} dan` : ""}.`);
    if (got) setCode("");
  }
  async function cancel(g) {
    if (!(await confirmAction("Kodni bekor qilasizmi? Yulduzchalar qaytadi."))) return;
    await run(() => cancelStarGift(g.code), (r) => `↩️ Kod bekor qilindi — ${r.stars} ⭐ qaytarildi.`);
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

  return (
    <Section id="yulduz" title="⭐ Yulduzchalar" hint={starHint(stars)}>
      <div className="plan-box">
        <p className="hint">
          Sizda: <b>{stars.balance} ⭐</b>
        </p>
      </div>
      {stars.offers.map((o) => {
        const lack = stars.balance < o.stars;
        return (
          <div className="star-offer" key={`${o.plan}:${o.period}`}>
            <span>
              <b>{offerName(o)}</b> · {o.stars} ⭐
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
          <label className="field">
            <span>Kimga</span>
            <input value={to} onChange={(e) => setTo(e.target.value)} placeholder="@username yoki 90 123 45 67" autoCapitalize="none" autoCorrect="off" />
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
      <form onSubmit={redeem}>
        <label className="field">
          <span>Promokod</span>
          <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="ABCD-EFGH-JKLM-NPQR" autoCapitalize="characters" autoCorrect="off" />
        </label>
        <div className="account-actions">
          <button type="submit" className="secondary plan-action" disabled={busy || !code.trim()}>
            🎁 Sovg'ani olish
          </button>
        </div>
      </form>
      {note && <p className={note.ok ? "hint" : "hint star-error"}>{note.text}</p>}
    </Section>
  );
}

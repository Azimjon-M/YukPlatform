// Tasdiq kutayotgan to'lov — istalgan sahifada o'zi ochiladigan modal (Azimjon, 2026-12-12: «tasdiqlash juda noqulay
// joylashgan … umumiy dashboardni modalida so'ralsa yaxshi bo'lar edi»). Chek rasmi shu yerda ko'rinadi; qaror ham shu yerda.
// «Keyinroq» — shu to'lov sahifa yangilanguncha qayta so'ralmaydi (ro'yxatda «Tranzaksiyalar» sahifasida turadi; u yerdagi «Ko'rib chiqish» qayta ochadi).
import { useEffect, useRef, useState } from "react";
import { PLANS } from "@yuk/shared";
import { get, post } from "./api.js";
import { formatDateTime, formatNumber } from "./format.js";
import { useApi } from "./hooks.js";
import { Button, useToast } from "./ui.jsx";

const planName = (plan) => [PLANS[plan]?.icon, PLANS[plan]?.name ?? plan].filter(Boolean).join(" ");
const who = (p) => [p.name, p.username ? `@${p.username}` : null].filter(Boolean).join(" ") || `id ${p.chatId}`;
const sum = (n) => `${formatNumber(n)} so'm`;

// To'lov hal qilindi (modalda yoki ro'yxatda) — to'lov ko'rsatadigan hamma joy shu hodisada darhol qayta yuklaydi
export const PAYMENTS_EVENT = "yuk:payments";
// «Tranzaksiyalar» ro'yxatidagi «Ko'rib chiqish»: shu to'lov («Keyinroq» bosilgan bo'lsa ham) oynada birinchi bo'lib ochiladi
export const PAYMENT_OPEN_EVENT = "yuk:payment-open";

export function PaymentPrompt() {
  const notify = useToast();
  const payments = useApi(() => get("/api/payments"), [], { live: ["drivers"], interval: 30_000 });
  const [later, setLater] = useState(() => new Set());
  const [mode, setMode] = useState(null); // null | "reject" | "ban"
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [noImage, setNoImage] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    const reload = () => payments.reload();
    window.addEventListener(PAYMENTS_EVENT, reload);
    return () => window.removeEventListener(PAYMENTS_EVENT, reload);
  }, [payments.reload]);

  const [first, setFirst] = useState(null); // ro'yxatdan «Ko'rib chiqish» bosilgan to'lov — navbatda birinchi
  useEffect(() => {
    const open = (event) => {
      const want = Number(event.detail);
      setLater((set) => {
        const next = new Set(set);
        next.delete(want);
        return next;
      });
      setFirst(want);
    };
    window.addEventListener(PAYMENT_OPEN_EVENT, open);
    return () => window.removeEventListener(PAYMENT_OPEN_EVENT, open);
  }, []);
  const waiting = (payments.data?.items ?? []).filter((p) => (p.status === "held" || p.status === "asked") && !later.has(p.id));
  const payment = waiting.find((p) => p.id === first) ?? waiting[0] ?? null;
  const id = payment?.id ?? null;

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (id != null && !dialog.open) dialog.showModal();
    else if (id == null && dialog.open) dialog.close();
  }, [id]);
  useEffect(() => {
    setMode(null);
    setReason("");
    setNoImage(false);
  }, [id]);

  const skip = () => !busy && id != null && setLater((set) => new Set(set).add(id));

  // Qaror darhol ko'rinadi: oyna shu zahoti yopiladi (keyingi to'lov bo'lsa — u chiqadi), so'rov orqada ketadi.
  // Server rad etsa — oyna qaytadi va xato ko'rsatiladi. Ro'yxatlar PAYMENTS_EVENT orqali darhol yangilanadi.
  async function decide(ok, ban = false) {
    const target = id;
    setLater((set) => new Set(set).add(target));
    setBusy(true);
    try {
      const result = await post(`/api/payments/${target}/decide`, { ok, ban, reason: ok ? null : reason.trim() || (ban ? "to'lov tushmagan" : null) });
      notify(
        ok ? "Tasdiqlandi — yordamchi foydalanuvchiga 1 daqiqa ichida yozadi" : ban ? (result.banned ? "Bekor qilindi, akkaunt bloklandi" : "Bekor qilindi (admin — bloklanmadi)") : "Rad etildi — foydalanuvchiga xabar boradi",
        ok ? "good" : "neutral",
      );
      window.dispatchEvent(new Event(PAYMENTS_EVENT));
    } catch (e) {
      setLater((set) => {
        const next = new Set(set);
        next.delete(target);
        return next;
      });
      notify(e.message, "critical");
    } finally {
      setBusy(false);
    }
  }

  const short = payment && payment.amount != null && payment.price ? payment.amount < payment.price : false;
  return (
    <dialog
      ref={ref}
      className="modal pay-modal"
      onCancel={(e) => {
        e.preventDefault();
        skip();
      }}
      onClick={(e) => e.target === ref.current && skip()}
    >
      {payment && (
        <div className="modal-body">
          <h2 className="modal-title">
            💳 To'lovni tasdiqlaysizmi?
            {waiting.length > 1 && <span className="pay-count"> · yana {waiting.length - 1} ta kutmoqda</span>}
          </h2>
          <div className="pay-grid">
            <dl className="pay-facts">
              <dt>Kim</dt>
              <dd>
                <b>{who(payment)}</b>
                <span className="muted small"> · id {payment.chatId}</span>
              </dd>
              <dt>Nima uchun</dt>
              <dd>
                <b>{payment.stars != null ? `⭐ ${payment.stars} yulduz` : `${planName(payment.plan)} — ${payment.days} kun`}</b>
              </dd>
              <dt>To'lagan</dt>
              <dd>
                <b className={short ? "text-critical" : ""}>{payment.amount != null ? sum(payment.amount) : "summa o'qilmadi"}</b>
                {payment.price ? <span className="muted small"> · narxi {sum(payment.price)}{short ? " — KAM" : ""}</span> : null}
                {payment.over > 0 && <div className="text-critical small"><b>⚠️ {sum(payment.over)} ORTIQCHA</b> — tasdiqlasangiz, shu pulni qaytarib bering</div>}
                {payment.short > 0 && <div className="text-critical small"><b>⚠️ {sum(payment.short)} KAM</b> — yetmaganini so'rang yoki rad etib, pulini qaytaring</div>}
              </dd>
              {payment.paidAt && (
                <>
                  <dt>Chekdagi vaqt</dt>
                  <dd>{payment.paidAt}</dd>
                </>
              )}
              {payment.txn && (
                <>
                  <dt>Tranzaksiya</dt>
                  <dd className="pay-mono">{payment.txn}</dd>
                </>
              )}
              <dt>Yuborilgan</dt>
              <dd>{formatDateTime(payment.createdAt)}</dd>
              {payment.promoCode && (
                <>
                  <dt>Promokod</dt>
                  <dd>🎟 {payment.promoCode}</dd>
                </>
              )}
              {payment.note && (
                <>
                  <dt>Yordamchi</dt>
                  <dd className="muted">{payment.note}</dd>
                </>
              )}
            </dl>
            {payment.receipt && (
              <a className="pay-receipt" href={`/api/payments/${payment.id}/receipt`} target="_blank" rel="noreferrer" title="Kattalashtirish">
                {noImage ? <span>🧾 Chekni ochish</span> : <img src={`/api/payments/${payment.id}/receipt`} alt="Chek" onError={() => setNoImage(true)} />}
              </a>
            )}
          </div>
          <p className="pay-state">
            {payment.status === "held"
              ? `Obuna allaqachon yoqilgan. ${payment.holdUntil ? `${formatDateTime(payment.holdUntil)} gacha tasdiqlamasangiz — bekor bo'ladi.` : ""}`
              : payment.stars != null
                ? "Yulduz hali berilmagan — tasdiqlasangiz hisobiga tushadi."
                : "Obuna hali berilmagan — tasdiqlasangiz yoqiladi."}{" "}
            Bank ilovangizda shu vaqtda shu summa tushganini tekshiring.
          </p>

          {mode ? (
            <div className="pay-reason">
              <label>
                <span>{mode === "ban" ? "Pul tushmagan: to'lov bekor qilinadi va akkaunt BLOKLANADI. Sabab (foydalanuvchiga yoziladi):" : "Rad etish sababi (foydalanuvchiga yoziladi, ixtiyoriy):"}</span>
                <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder={mode === "ban" ? "to'lov tushmagan" : "masalan: chekdagi karta bizniki emas"} autoFocus />
              </label>
              <div className="pay-actions">
                <Button onClick={() => setMode(null)} disabled={busy}>
                  Ortga
                </Button>
                <Button variant="danger" onClick={() => decide(false, mode === "ban")} busy={busy}>
                  {mode === "ban" ? "⛔ Bloklash" : "❌ Rad etish"}
                </Button>
              </div>
            </div>
          ) : (
            <>
              <div className="pay-actions">
                <Button variant="primary" className="pay-yes" onClick={() => decide(true)} busy={busy}>
                  ✅ Tasdiqlash
                </Button>
                <Button variant="danger" onClick={() => setMode("reject")} disabled={busy}>
                  ❌ Rad etish
                </Button>
              </div>
              <div className="pay-more">
                <button type="button" className="link-button danger-text" onClick={() => setMode("ban")} disabled={busy}>
                  ⛔ Pul tushmagan — bloklash
                </button>
                <button type="button" className="link-button" onClick={skip} disabled={busy}>
                  Keyinroq
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </dialog>
  );
}

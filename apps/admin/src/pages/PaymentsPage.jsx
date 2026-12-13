// «Tranzaksiyalar» sahifasi (Azimjon, 2026-12-13: «to'lovlarni tasdiqlash obunalar bo'limida bo'lishi noto'g'ri — ular yulduzga
// ham tegishli»): hamma to'lovlar (obuna va yulduz xaridi) bitta ro'yxatda, holat va tur bo'yicha filtr bilan.
// Kutayotgan to'lov bo'yicha qaror — global oynada (PaymentPrompt.jsx): bu yerdagi «Ko'rib chiqish» o'sha oynani ochadi.
import { useEffect, useState } from "react";
import { PLANS } from "@yuk/shared";
import { get, post } from "../api.js";
import { formatDateTime, formatNumber } from "../format.js";
import { useApi } from "../hooks.js";
import { PAYMENTS_EVENT, PAYMENT_OPEN_EVENT } from "../PaymentPrompt.jsx";
import { Async, Badge, Button, Card, Empty, PageHeader, Tabs, useTitle, useToast } from "../ui.jsx";

const STATUS = {
  held: { tone: "info", icon: "⏳", label: "Yoqilgan — tasdiq kutilmoqda" },
  asked: { tone: "info", icon: "❓", label: "Berilmagan — tasdiq kutilmoqda" },
  confirmed: { tone: "good", icon: "✓", label: "Tasdiqlangan" },
  rejected: { tone: "critical", icon: "✖", label: "Rad etilgan" },
  lapsed: { tone: "critical", icon: "⌛", label: "Muddatida tasdiqlanmadi — qaytarilgan" },
};
const planName = (plan) => [PLANS[plan]?.icon, PLANS[plan]?.name ?? plan].filter(Boolean).join(" ");
const who = (p) => [p.name, p.username ? `@${p.username}` : null].filter(Boolean).join(" ") || `id ${p.chatId}`;
const isWaiting = (p) => p.status === "held" || p.status === "asked";

function PaymentRow({ payment, onChanged }) {
  const notify = useToast();
  const [busy, setBusy] = useState(false);
  const status = STATUS[payment.status] ?? { tone: "neutral", label: payment.status };
  async function decide(ok, ban = false) {
    const reason = ok
      ? null
      : window.prompt(ban ? "Pul tushmagan: obuna bekor qilinadi va akkaunt BLOKLANADI. Sabab (foydalanuvchiga yoziladi):" : "Rad etish sababi (foydalanuvchiga yoziladi, ixtiyoriy):", ban ? "to'lov tushmagan" : "");
    if (!ok && reason === null) return;
    setBusy(true);
    try {
      const result = await post(`/api/payments/${payment.id}/decide`, { ok, ban, reason: reason || null });
      notify(
        ok ? "Tasdiqlandi — yordamchi foydalanuvchiga 1 daqiqa ichida yozadi" : ban ? (result.banned ? "Obuna bekor qilindi, akkaunt bloklandi" : "Obuna bekor qilindi (admin — bloklanmadi)") : "Rad etildi — obuna qaytarildi",
        ok ? "good" : "neutral",
      );
      onChanged();
      window.dispatchEvent(new Event(PAYMENTS_EVENT));
    } catch (e) {
      notify(e.message, "critical");
    } finally {
      setBusy(false);
    }
  }
  return (
    <li className="payment-row">
      <div className="payment-main">
        <strong>
          #{payment.id} · {payment.stars != null ? `⭐ ${payment.stars} yulduz` : planName(payment.plan)} · {who(payment)}
        </strong>
        <span className="muted small">
          {payment.amount != null ? `${formatNumber(payment.amount)} so'm` : "summa o'qilmadi"}
          {payment.price ? ` (narx ${formatNumber(payment.price)})` : ""}
          {payment.over > 0 ? ` · ⚠️ ${formatNumber(payment.over)} so'm ortiqcha — qaytarish kerak` : ""}
          {payment.short > 0 ? ` · ⚠️ ${formatNumber(payment.short)} so'm kam` : ""} · {payment.stars != null ? "yulduz xaridi" : `${payment.days} kun`} · {formatDateTime(payment.createdAt)}
          {payment.status === "held" && payment.holdUntil ? ` · ${formatDateTime(payment.holdUntil)} gacha tasdiqlash kerak` : ""}
        </span>
        {(payment.paidAt || payment.txn) && (
          <span className="small">
            {payment.paidAt ? `Chekdagi vaqt: ${payment.paidAt}` : ""}
            {payment.paidAt && payment.txn ? " · " : ""}
            {payment.txn ? `Tranzaksiya: ${payment.txn}` : ""}
          </span>
        )}
        {payment.promoCode && <span className="muted small">🎟 Promokod: {payment.promoCode}</span>}
        {payment.note && <span className="muted small">Yordamchi: {payment.note}</span>}
        {payment.reason && <span className="small text-critical">Sabab: {payment.reason}</span>}
      </div>
      <div className="payment-side">
        <Badge tone={status.tone} icon={status.icon}>
          {status.label}
        </Badge>
        {payment.receipt && (
          <a className="small" href={`/api/payments/${payment.id}/receipt`} target="_blank" rel="noreferrer">
            🧾 Chekni ko'rish
          </a>
        )}
        {/* Kutayotgan to'lov — qaror global oynada (PaymentPrompt): chek rasmi va sabab maydoni o'sha yerda */}
        {(payment.status === "held" || payment.status === "asked") && (
          <Button variant="primary" onClick={() => window.dispatchEvent(new CustomEvent(PAYMENT_OPEN_EVENT, { detail: payment.id }))}>
            Ko'rib chiqish
          </Button>
        )}
        {payment.status === "lapsed" && (
          <Button variant="primary" onClick={() => decide(true)} busy={busy}>
            Baribir tasdiqlash
          </Button>
        )}
        {payment.status !== "rejected" && (
          <Button variant="ghost" className="danger-text" onClick={() => decide(false, true)} disabled={busy} title="Bank hisobingizda bu to'lov yo'q: obuna bekor qilinadi va akkaunt loyihadan bloklanadi">
            ⛔ Pul tushmagan — bloklash
          </Button>
        )}
      </div>
    </li>
  );
}

const STATE_TABS = [
  ["all", "Hammasi", () => true],
  ["wait", "Kutmoqda", isWaiting],
  ["ok", "Tasdiqlangan", (p) => p.status === "confirmed"],
  ["no", "Rad etilgan", (p) => p.status === "rejected" || p.status === "lapsed"],
];
const KIND_TABS = [
  ["all", "Hamma tur", () => true],
  ["plan", "⭐ Obuna", (p) => p.stars == null],
  ["stars", "✨ Yulduz", (p) => p.stars != null],
];

export function PaymentsPage() {
  useTitle("Tranzaksiyalar");
  const payments = useApi(() => get("/api/payments"), [], { live: ["drivers"] });
  const [state, setState] = useState("all");
  const [kind, setKind] = useState("all");
  // Global oynada yoki shu ro'yxatda qaror qilinsa — kutmasdan darhol yangilanadi
  useEffect(() => {
    const reload = () => payments.reload();
    window.addEventListener(PAYMENTS_EVENT, reload);
    return () => window.removeEventListener(PAYMENTS_EVENT, reload);
  }, [payments.reload]);
  const items = payments.data?.items ?? [];
  const byKind = items.filter(KIND_TABS.find((t) => t[0] === kind)[2]);
  const shown = byKind.filter(STATE_TABS.find((t) => t[0] === state)[2]);
  const waiting = items.filter(isWaiting).length;
  const income = items.filter((p) => p.status === "confirmed").reduce((sum, p) => sum + (p.amount ?? 0), 0);
  return (
    <>
      <PageHeader title="Tranzaksiyalar" subtitle="Obuna va yulduz uchun kelgan to'lovlar: cheklar, holati va qarorlar" />
      <div className="stack">
        <Card title="💳 To'lovlar" actions={<span className="muted small">{waiting ? `${waiting} tasi tasdiq kutmoqda` : `oxirgi ${formatNumber(items.length)} ta`}</span>}>
          <p className="muted small">
            Foydalanuvchi chekni yordamchi akkauntga (Sarvar) yuboradi. Bank kirimi mos kelsa — to'lov o'zi tasdiqlanadi; aks holda tasdiq oynasi
            istalgan sahifada o'zi ochiladi. «Keyinroq» bosilgan to'lovni shu yerdan «Ko'rib chiqish» bilan qayta ochasiz. Tasdiqlangan to'lovlar
            jami: <b>{formatNumber(income)} so'm</b> (ro'yxatdagi oxirgi {formatNumber(items.length)} ta ichida).
          </p>
          <div className="payment-filters">
            <Tabs label="Holat" value={state} onChange={setState} tabs={STATE_TABS.map(([id, label, test]) => ({ id, label, count: byKind.filter(test).length }))} />
            <Tabs label="Tur" value={kind} onChange={setKind} tabs={KIND_TABS.map(([id, label, test]) => ({ id, label, count: items.filter(test).length }))} />
          </div>
          <Async state={payments}>
            {() =>
              shown.length > 0 ? (
              <ul className="payments">
                {shown.map((p) => (
                  <PaymentRow key={`${p.id}:${p.status}`} payment={p} onChanged={() => payments.reload()} />
                ))}
              </ul>
            ) : (
              <Empty>{items.length ? "Bu filtrda to'lov yo'q." : "Hali to'lov yo'q."}</Empty>
              )
            }
          </Async>
        </Card>
      </div>
    </>
  );
}

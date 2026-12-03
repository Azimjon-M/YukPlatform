// «🎁 Do'stlarni taklif qilish» (2026-12-03): shartlar (nechta do'stga necha kun Pro, xarid mukofoti, oylik chegara)
// va eng ko'p taklif qilganlar. Hisob-kitob — @yuk/store referrals.js; foydalanuvchi havolasini botda /taklif dan oladi.
import { useState } from "react";
import { get, put } from "../api.js";
import { formatNumber } from "../format.js";
import { useApi } from "../hooks.js";
import { Button, Card, Field, useToast } from "../ui.jsx";

const who = (p) => [p.name, p.username ? `@${p.username}` : null].filter(Boolean).join(" ") || `id ${p.chatId}`;

function Num({ label, value, onChange, unit, min = 0, note }) {
  return (
    <Field label={label}>
      <span className="with-unit">
        <input type="number" min={min} step="1" inputMode="numeric" value={value} onChange={onChange} />
        <span className="unit">{unit}</span>
      </span>
      {note && <span className="muted small">{note}</span>}
    </Field>
  );
}

function InviteForm({ initial, onSaved }) {
  const notify = useToast();
  const [form, setForm] = useState(initial);
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  async function save(event) {
    event.preventDefault();
    setBusy(true);
    try {
      const saved = await put("/api/invite-settings", { enabled: form.enabled, per: Number(form.per), days: Number(form.days), buyDays: Number(form.buyDays), monthLimit: Number(form.monthLimit) });
      notify("Saqlandi — yangi shartlar shu paytdan boshlab ishlaydi", "good");
      onSaved(saved);
    } catch (e) {
      notify(e.message, "critical");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="plan-settings" onSubmit={save}>
      <Num label="Nechta do'st a'zo bo'lsa" value={form.per} onChange={set("per")} unit="ta" min={1} />
      <Num label="…necha kun Pro beriladi" value={form.days} onChange={set("days")} unit="kun" min={1} />
      <Num label="Do'sti obuna sotib olsa" value={form.buyDays} onChange={set("buyDays")} unit="kun" note="har do'st uchun bir marta · 0 — berilmaydi" />
      <Num label="A'zolik mukofoti chegarasi (30 kunda)" value={form.monthLimit} onChange={set("monthLimit")} unit="kun" note="soxta akkauntlardan himoya · 0 — cheklovsiz" />
      <label className="check field-wide">
        <input type="checkbox" checked={form.enabled} onChange={(e) => setForm((f) => ({ ...f, enabled: e.target.checked }))} /> Taklif dasturi yoqilgan
      </label>
      <div className="field-wide">
        <Button type="submit" variant="primary" disabled={busy}>
          Saqlash
        </Button>
      </div>
    </form>
  );
}

export function InviteCard({ collapsible = true }) {
  const settings = useApi(() => get("/api/invite-settings"), []);
  const inviters = useApi(() => get("/api/inviters"), [], { live: ["drivers"] });
  const totals = inviters.data?.totals;
  const items = inviters.data?.items ?? [];
  const hint = totals ? `${formatNumber(totals.invited)} ta taklif · ${formatNumber(totals.joined)} tasi a'zo bo'ldi` : null;
  return (
    <Card title="🎁 Do'stlarni taklif qilish" collapsible={collapsible} {...(collapsible ? { hint } : { actions: <span className="muted small">{hint}</span> })}>
      <p className="muted small">
        Har foydalanuvchining o'z havolasi bor (botda /taklif). Havola bilan botga <b>birinchi marta</b> kirgan odam kanal va guruhga a'zo bo'lsa — taklif
        qiluvchining hisobiga yoziladi; yetarlicha yig'ilsa, Pro o'zi beriladi va bot xabar yozadi. Mukofot berilguncha chiqib ketgan odam hisobdan
        chiqadi. Taklif qilingan odamning to'lovi tasdiqlansa — taklif qiluvchiga qo'shimcha kun (bir marta).
      </p>
      {settings.data && <InviteForm key={JSON.stringify(settings.data)} initial={settings.data} onSaved={() => settings.reload()} />}
      {items.length > 0 ? (
        <ul className="payments">
          {items.map((p) => (
            <li key={p.chatId}>
              <b>{who(p)}</b>{" "}
              <span className="muted small">
                — kirganlar: {p.invited} · a'zo: {p.joined} · sotib olgan: {p.bought} · olgan mukofoti: {p.earnedDays} kun
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">Hali hech kim taklif qilmagan.</p>
      )}
    </Card>
  );
}

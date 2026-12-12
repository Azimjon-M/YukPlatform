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
      const saved = await put("/api/invite-settings", {
        enabled: form.enabled, mode: form.mode,
        joinStars: Number(form.joinStars), buyStars: Number(form.buyStars), monthStars: Number(form.monthStars), needPhone: form.needPhone !== false,
        per: Number(form.per), days: Number(form.days), buyDays: Number(form.buyDays), monthLimit: Number(form.monthLimit),
      });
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
      <Field label="Mukofot turi">
        <select value={form.mode} onChange={set("mode")}>
          <option value="stars">⭐ Yulduzcha (foydalanuvchi o'zi obunaga almashtiradi)</option>
          <option value="days">Pro kunlari (eski usul — o'zi beriladi)</option>
        </select>
      </Field>
      {form.mode === "stars" ? (
        <>
          <Num label="Har a'zo bo'lgan do'st uchun" value={form.joinStars} onChange={set("joinStars")} unit="⭐" note="kanal va guruhga a'zo bo'lgach · 0 — berilmaydi" />
          <Num label="Do'sti obuna sotib olsa" value={form.buyStars} onChange={set("buyStars")} unit="⭐" note="har do'st uchun bir marta · 0 — berilmaydi" />
          <Num label="A'zolik yulduzchalari chegarasi (30 kunda)" value={form.monthStars} onChange={set("monthStars")} unit="⭐" note="soxta akkauntlardan himoya · 0 — cheklovsiz" />
        </>
      ) : (
        <>
          <Num label="Nechta do'st a'zo bo'lsa" value={form.per} onChange={set("per")} unit="ta" min={1} />
          <Num label="…necha kun Pro beriladi" value={form.days} onChange={set("days")} unit="kun" min={1} />
          <Num label="Do'sti obuna sotib olsa" value={form.buyDays} onChange={set("buyDays")} unit="kun" note="har do'st uchun bir marta · 0 — berilmaydi" />
          <Num label="A'zolik mukofoti chegarasi (30 kunda)" value={form.monthLimit} onChange={set("monthLimit")} unit="kun" note="soxta akkauntlardan himoya · 0 — cheklovsiz" />
        </>
      )}
      <label className="check field-wide">
        <input type="checkbox" checked={form.needPhone !== false} onChange={(e) => setForm((f) => ({ ...f, needPhone: e.target.checked }))} /> Do'st telefon raqamini
        ulashgan bo'lsagina sanalsin (bitta raqam — bir marta; soxta akkauntlardan himoya)
      </label>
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

// ⭐ Yulduzcha narxlari: necha yulduzchaga qaysi obuna (0 — sotilmaydi) va sovg'a kodining muddati
const STAR_FIELDS = [
  ["pro", "week", "⭐ Pro — 1 hafta"], ["pro", "month", "⭐ Pro — 1 oy"], ["pro", "year", "⭐ Pro — 1 yil"],
  ["max", "week", "💎 Max — 1 hafta"], ["max", "month", "💎 Max — 1 oy"], // Max yillik yo'q (Azimjon, 2026-12-12)
];
function StarForm({ initial, onSaved }) {
  const notify = useToast();
  const [prices, setPrices] = useState(initial.prices);
  const [giftDays, setGiftDays] = useState(initial.giftDays);
  const [cash, setCash] = useState({ price: initial.cash?.price ?? 0, packs: (initial.cash?.packs ?? [10, 30, 100]).join(", ") });
  const [busy, setBusy] = useState(false);
  async function save(event) {
    event.preventDefault();
    setBusy(true);
    try {
      const clean = { pro: {}, max: {} };
      for (const [plan, period] of STAR_FIELDS) clean[plan][period] = Number(prices[plan][period]) || 0;
      onSaved(await put("/api/star-settings", { prices: clean, giftDays: Number(giftDays), cash: { price: Number(cash.price) || 0, packs: cash.packs } }));
      notify("Saqlandi — yangi narxlar shu paytdan boshlab ishlaydi", "good");
    } catch (e) {
      notify(e.message, "critical");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="plan-settings" onSubmit={save}>
      {STAR_FIELDS.map(([plan, period, label]) => (
        <Num key={plan + period} label={label} value={prices[plan][period]} unit="⭐" note="0 — sotilmaydi"
          onChange={(e) => setPrices((p) => ({ ...p, [plan]: { ...p[plan], [period]: e.target.value } }))} />
      ))}
      {/* Naqdga sotish (2026-12-12): foydalanuvchi yordamchiga (Sarvar) to'lab chek yuboradi; tasdiqlangach yulduzcha tushadi */}
      <Num label="1 ⭐ narxi (pulga sotish)" value={cash.price} unit="so'm" note="0 — pulga sotilmaydi"
        onChange={(e) => setCash((c) => ({ ...c, price: e.target.value }))} />
      <Field label="Sotiladigan paketlar (⭐)">
        <input value={cash.packs} onChange={(e) => setCash((c) => ({ ...c, packs: e.target.value }))} placeholder="10, 30, 100" />
        <span className="muted small">
          {Number(cash.price) > 0
            ? String(cash.packs).split(/[^\d]+/).filter(Boolean).map((n) => `${n} ⭐ = ${formatNumber(Number(n) * Number(cash.price))} so'm`).join(" · ")
            : "faqat shu miqdorlar sotiladi (vergul bilan)"}
        </span>
      </Field>
      <Num label="Sovg'a kodi muddati" value={giftDays} onChange={(e) => setGiftDays(e.target.value)} unit="kun" min={1} note="ishlatilmasa — yulduzchalar egasiga qaytadi" />
      <div className="field-wide">
        <Button type="submit" variant="primary" disabled={busy}>
          Saqlash
        </Button>
      </div>
    </form>
  );
}

export function StarsCard() {
  const settings = useApi(() => get("/api/star-settings"), []);
  const t = settings.data?.totals;
  const hint = t ? `${formatNumber(t.held)} ⭐ foydalanuvchilarda · ${formatNumber(t.codes)} ta sovg'a kodi (${formatNumber(t.used)} tasi ishlatilgan)` : null;
  return (
    <Card title="⭐ Yulduzcha narxlari" actions={<span className="muted small">{hint}</span>}>
      <p className="muted small">
        Foydalanuvchi yulduzchani do'st taklif qilib yig'adi (pastdagi «Do'stlarni taklif qilish») va shu narxlar bo'yicha obunaga almashtiradi: o'ziga
        oladi yoki sovg'a qiladi — 16 belgili bir martalik kod bilan yoki @username / telefon bo'yicha. Botda — /yulduz, Mini App'da — «Hisobim»ning o'ng tepasidagi «⭐ N +».
      </p>
      {settings.data && <StarForm key={JSON.stringify(settings.data.prices) + settings.data.giftDays} initial={settings.data} onSaved={() => settings.reload()} />}
    </Card>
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
        qiluvchining hisobiga yoziladi va u mukofot oladi (yulduzcha yoki Pro kunlari — pastda tanlanadi), bot xabar yozadi. Mukofot berilguncha chiqib
        ketgan odam hisobdan chiqadi. Taklif qilingan odamning to'lovi tasdiqlansa — taklif qiluvchiga qo'shimcha mukofot (bir marta).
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

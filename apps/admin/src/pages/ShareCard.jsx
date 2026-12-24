// «📣 E'lonlarni tashqi guruhlarga tarqatish» (2026-12-05): yuk beruvchining o'z e'loni avval bizning foydalanuvchilarga
// ketadi, keyin (belgilangan vaqtdan so'ng) shu yerda yoqilgan guruhlarga — tanlangan Telegram akkaunt(lar) nomidan.
// Ikki bosqich (Azimjon): 1) ulangan akkauntlar — har birida «shu akkauntdan foydalanish» tugmasi; 2) foydalanilayotgan
// akkaunt ostida u a'zo bo'lgan guruhlar — har birida «shu guruhga jo'natilsin» tugmasi. Guruh qo'shish: akkauntni o'sha
// guruhga a'zo qilish kifoya — ro'yxatda o'zi paydo bo'ladi (collector 30 daqiqada yangilaydi); yozsa bo'ladimi va «sekin
// rejim»ni collector o'zi tekshiradi. Hisob-kitob — @yuk/store shares.js.
import { useState } from "react";
import { foldText } from "@yuk/shared";
import { get, post, put } from "../api.js";
import { formatDateTime, formatNumber } from "../format.js";
import { useApi } from "../hooks.js";
import { HourlyAdCard } from "./HourlyAdCard.jsx";
import { Badge, Button, Card, Field, TimeAgo, Toggle, useToast } from "../ui.jsx";

const who = (a) => [a.firstName, a.username ? `@${a.username}` : null].filter(Boolean).join(" ") || a.name;
const minutes = (sec) => Math.max(1, Math.round(sec / 60));

// Bitta sozlama qatori: chapda nomi va izohi, o'ngda son + birlik
function Row({ label, note, value, onChange, unit, min = 0 }) {
  return (
    <label className="share-set">
      <span className="share-set-text">
        <b>{label}</b>
        {note && <span className="muted small">{note}</span>}
      </span>
      <span className="with-unit">
        <input type="number" min={min} step="1" inputMode="numeric" value={value} onChange={onChange} />
        <span className="unit">{unit}</span>
      </span>
    </label>
  );
}

// Bosh tugma: darhol saqlanadi (alohida «Saqlash» bosish shart emas)
function MasterSwitch({ settings: s, summary, onSaved }) {
  const notify = useToast();
  const [busy, setBusy] = useState(false);
  const toggle = async (enabled) => {
    setBusy(true);
    try {
      onSaved(await put("/api/share/settings", { enabled }));
      notify(enabled ? "Tarqatish yoqildi" : "Tarqatish o'chirildi", "good");
    } catch (e) {
      notify(e.message, "critical");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={`share-master ${s.enabled ? "on" : ""}`}>
      <Toggle checked={s.enabled} busy={busy} hideLabel ariaLabel="Tarqatish yoqilgan" onChange={toggle} />
      <div className="share-main">
        <b>{s.enabled ? "✅ Tarqatish yoqilgan" : "⏸ Tarqatish o'chiq"}</b>
        <div className="muted small">{s.enabled ? summary : "Hech qaysi akkaunt hech qayerga yubormaydi. Pastda akkaunt va guruhlarni belgilab, keyin yoqing."}</div>
      </div>
    </div>
  );
}

function SettingsForm({ settings: s, onSaved }) {
  const notify = useToast();
  const [form, setForm] = useState({
    ...s,
    proDelaySec: s.proDelaySec ?? 30,
    maxDelaySec: s.maxDelaySec ?? 0,
    freeMaxTargets: s.freeMaxTargets ?? 5,
    proMaxTargets: s.proMaxTargets ?? 20,
  });
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const changed =
    Number(form.delaySec) !== s.delaySec ||
    Number(form.proDelaySec) !== (s.proDelaySec ?? 30) ||
    Number(form.maxDelaySec) !== (s.maxDelaySec ?? 0) ||
    Number(form.freeMaxTargets) !== (s.freeMaxTargets ?? 5) ||
    Number(form.proMaxTargets) !== (s.proMaxTargets ?? 20) ||
    Number(form.perDay) !== s.perDay ||
    Number(form.defaultGapMin) !== s.defaultGapMin ||
    form.footer !== s.footer ||
    Boolean(form.own ?? true) !== Boolean(s.own ?? true);
  async function save(event) {
    event.preventDefault();
    setBusy(true);
    try {
      const saved = await put("/api/share/settings", {
        delaySec: Number(form.delaySec),
        proDelaySec: Number(form.proDelaySec),
        maxDelaySec: Number(form.maxDelaySec),
        freeMaxTargets: Number(form.freeMaxTargets),
        proMaxTargets: Number(form.proMaxTargets),
        perDay: Number(form.perDay),
        defaultGapMin: Number(form.defaultGapMin),
        footer: form.footer,
        own: Boolean(form.own ?? true),
      });
      notify("Saqlandi", "good");
      onSaved(saved);
    } catch (e) {
      notify(e.message, "critical");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="share-settings" onSubmit={save}>
      <section>
        <h5>⏱ Obuna bo'yicha tashqi tarqatish</h5>
        <Row label="Free kechikishi" note="E'lon avval o'zimiznikilarda turadi, keyin ochiq guruhlarga (120 s = 2 daq)" value={form.delaySec} onChange={set("delaySec")} unit="soniya" />
        <Row label="⭐ Pro kechikishi" note="Pro yuk beruvchi e'loni tashqariga qancha vaqtda chiqsin" value={form.proDelaySec} onChange={set("proDelaySec")} unit="soniya" />
        <Row label="💎 Max kechikishi" note="Max darhol (0 soniya) va navbatda birinchi o'rinda" value={form.maxDelaySec} onChange={set("maxDelaySec")} unit="soniya" />
        <Row label="Free guruhlar soni" note="Free foydalanuvchi uchun bitta e'lon ko'pi bilan nechta guruhga ketsin (0 — tashqariga chiqmaydi)" value={form.freeMaxTargets} onChange={set("freeMaxTargets")} unit="ta guruh" />
        <Row label="⭐ Pro guruhlar soni" note="Pro foydalanuvchi uchun ko'pi bilan nechta guruhga ketsin (Max da cheklovsiz)" value={form.proMaxTargets} onChange={set("proMaxTargets")} unit="ta guruh" />
        <Row
          label="Bir guruhga ikki e'lon orasi"
          note="Har e'lon har guruhga bir marta yoziladi; bu — bitta guruhga ketma-ket ikki XIL e'lon orasidagi eng kam vaqt. O'zgartirilsa hamma guruhga qo'llanadi (keyin biror guruhda alohida o'zgartirsa bo'ladi). Guruhning o'zida Telegram cheklovi (sekin rejim) bo'lsa — o'sha ustun: e'lon cheklov tugashi bilan ketadi"
          value={form.defaultGapMin}
          onChange={set("defaultGapMin")}
          unit="daqiqa"
          min={1}
        />
      </section>
      <section>
        <h5>🛡 Akkaunt bloklanmasligi uchun</h5>
        <div className="share-set">
          <span className="share-set-text">
            <b>Ketma-ket ikki xabar orasi</b>
            <span className="muted small">O'zgarmas</span>
          </span>
          <b>🔒 5 soniya</b>
        </div>
        <Row label="Bitta akkaunt 24 soatda" note="Shundan oshsa, ertagacha to'xtaydi" value={form.perDay} onChange={set("perDay")} unit="ta xabar" min={1} />
      </section>
      <section>
        <h5>👤 Foydalanuvchining o'z guruhlari</h5>
        <label className="check">
          <input type="checkbox" checked={Boolean(form.own ?? true)} onChange={(e) => setForm((f) => ({ ...f, own: e.target.checked }))} /> Foydalanuvchi o'zi bog'lagan Telegram akkaunti nomidan o'zi a'zo guruhlarga yozdira olsin
        </label>
        <p className="muted small">Faqat o'zi rozilik bersa. Xabar havolasiz ketadi; chegaralar o'zgarmas: Free 3 / Pro 10 / Max 20 ta guruh, guruhlar orasi 45 soniya, sutkada 60 ta xabar.</p>
      </section>
      <section>
        <h5>✍️ Xabar matni</h5>
        <label className="check">
          <input type="checkbox" checked={form.footer} onChange={(e) => setForm((f) => ({ ...f, footer: e.target.checked }))} /> Oxirida «✅ Yuk Ekspert orqali berildi» yozilsin
        </label>
        <p className="muted small">🔒 @username va havolalar guruhga ketadigan xabardan har doim olib tashlanadi — guruhlar ularni reklama deb bloklaydi.</p>
      </section>
      <div>
        <Button type="submit" variant="primary" disabled={busy || !changed}>
          {changed ? "Saqlash" : "Saqlangan"}
        </Button>
      </div>
    </form>
  );
}

function GroupRow({ group, onChange }) {
  const notify = useToast();
  const [gap, setGap] = useState(String(minutes(group.gapSec)));
  const [busy, setBusy] = useState(false);
  const run = async (action) => {
    setBusy(true);
    try {
      onChange(await action());
    } catch (e) {
      notify(e.message, "critical");
    } finally {
      setBusy(false);
    }
  };
  const save = (body) => put("/api/share/targets", { account: group.account, name: group.name, title: group.title ?? undefined, ...body });
  const state = !group.enabled ? null : group.canSend === false ? (
    <Badge tone="critical" icon="⛔" title={group.note ?? ""}>
      Yozib bo'lmaydi{group.note ? ` — ${group.note}` : ""}
    </Badge>
  ) : group.canSend == null ? (
    <Badge icon="⏳">Tekshirilmoqda…</Badge>
  ) : (
    <Badge tone="good" icon="✅">
      Yozsa bo'ladi{group.slowSec ? ` · sekin rejim ${minutes(group.slowSec)} daq` : ""}
    </Badge>
  );
  return (
    <li>
      <div className="share-row">
        <Toggle checked={group.enabled} busy={busy} hideLabel ariaLabel="Shu guruhga jo'natilsin" onChange={(on) => run(() => save({ enabled: on, ...(!group.enabled && on && !group.minPlan ? { minPlan: group.closed ? "pro" : "free" } : !group.enabled && on && group.closed && group.minPlan === "free" ? { minPlan: "pro" } : {}) }))} />
        <div className="share-main">
          <b>{group.title ?? group.name}</b>{" "}
          <span className="muted small">
            {group.name}
            {group.members ? ` · ${formatNumber(group.members)} a'zo` : ""}
            {group.member === false ? " · akkaunt endi a'zo emas" : ""}
          </span>
          {group.enabled && (
            <div className="muted small">
              {state} · bugun {group.sentDay} ta{group.queued ? ` · navbatda ${group.queued}` : ""}
              {group.lastSentAt ? (
                <>
                  {" "}
                  · oxirgisi <TimeAgo ts={group.lastSentAt} />
                </>
              ) : null}
              {group.waitUntil && group.waitUntil > Date.now() ? ` · Telegram kutishni so'radi: ${formatDateTime(group.waitUntil)} gacha` : ""}
            </div>
          )}
        </div>
        {group.enabled && (
          <>
            <select
              aria-label="Obuna darajasi"
              className="share-plan-select"
              value={group.minPlan ?? "free"}
              disabled={busy}
              onChange={(e) => run(() => save({ minPlan: e.target.value }))}
              title="Qaysi obunadan boshlab tarqatiladi"
            >
              <option value="free">Free+</option>
              <option value="pro">⭐ Pro+</option>
              <option value="max">💎 Max</option>
            </select>
            <span className="with-unit share-gap" title="Shu guruhga ikki e'lon orasidagi eng kam vaqt">
              <input type="number" min="1" step="1" inputMode="numeric" value={gap} onChange={(e) => setGap(e.target.value)} onBlur={() => Number(gap) !== minutes(group.gapSec) && run(() => save({ gapMin: Number(gap) }))} />
              <span className="unit">daq</span>
            </span>
            <Button disabled={busy} onClick={() => run(() => post("/api/share/targets/rescan", { account: group.account, name: group.name }))} title="Collector guruhni qayta tekshiradi: yozsa bo'ladimi, sekin rejim">
              🔎
            </Button>
          </>
        )}
      </div>
    </li>
  );
}

// 1-bosqich: akkaunt («shu akkauntdan foydalanish»); yoqilgan bo'lsa — 2-bosqich: uning guruhlari
function AccountBlock({ account: raw, onChange }) {
  // Server eski bo'lsa (hali qayta ishga tushmagan) guruhlar ro'yxati kelmaydi — sahifa yiqilmasin
  const account = { ...raw, groups: Array.isArray(raw.groups) ? raw.groups : [] };
  const notify = useToast();
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState(false); // akkordeon: guruhlar ro'yxati yopiq turadi (sahifa uzayib ketmasin)
  const toggle = async (use) => {
    setBusy(true);
    try {
      onChange(await put("/api/share/accounts", { account: account.name, use }));
      if (use) setOpen(true); // yoqilganda guruhlari darhol ko'rinsin
    } catch (e) {
      notify(e.message, "critical");
    } finally {
      setBusy(false);
    }
  };
  const q = foldText(search.trim());
  const on = account.groups.filter((g) => g.enabled);
  const off = account.groups.filter((g) => !g.enabled && (!q || foldText(`${g.title ?? ""} ${g.name}`).includes(q)));
  const shown = all || q ? off : off.slice(0, 8);
  return (
    <div className="share-account">
      <div className="share-row">
        <Toggle checked={account.use} busy={busy} hideLabel ariaLabel="Shu akkauntdan foydalanish" onChange={toggle} />
        <button type="button" className="share-main share-head" aria-expanded={open} disabled={!account.use} onClick={() => setOpen((v) => !v)}>
          <b>{who(account)}</b> <span className="muted small">({account.name})</span>{" "}
          {account.status && account.status !== "ok" ? <Badge tone="critical">ulanmagan</Badge> : null}
          <div className="muted small">{account.use ? `Foydalanilyapti · ${on.length} ta guruhga jo'natiladi · jami ${account.groups.length} ta guruhda a'zo` : "Bu akkauntdan e'lon tarqatilmaydi"}</div>
        </button>
        {account.use && (
          <Button onClick={() => setOpen((v) => !v)} title={open ? "Guruhlarni yig'ish" : "Guruhlarni ko'rsatish"}>
            {open ? "▲ Yig'ish" : "▼ Guruhlar"}
          </Button>
        )}
      </div>
      {account.use && open && (
        <div className="share-groups">
          {on.length > 0 && (
            <ul className="payments share-list">
              {on.map((g) => (
                <GroupRow key={`${g.name}:${g.gapSec}`} group={g} onChange={onChange} />
              ))}
            </ul>
          )}
          {account.groups.length === 0 ? (
            <p className="muted small">Bu akkauntning guruhlari hali o'qilmagan — collector ulangach 30 daqiqagacha kuting.</p>
          ) : (
            <>
              <input type="search" placeholder="Boshqa guruhlar: nomi yoki @username bo'yicha qidirish" value={search} onChange={(e) => setSearch(e.target.value)} />
              <ul className="payments share-list">
                {shown.map((g) => (
                  <GroupRow key={`${g.name}:${g.gapSec}`} group={g} onChange={onChange} />
                ))}
              </ul>
              {!q && off.length > 8 && (
                <Button onClick={() => setAll((v) => !v)}>{all ? "Yig'ish" : `Hammasini ko'rsatish (yana ${off.length - 8} ta)`}</Button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

const STATE_TEXT = { queued: "⏳ navbatda", sent: "✅ yuborildi", failed: "⚠️ yuborilmadi", skipped: "➖ o'tkazib yuborildi" };

export function ShareCard() {
  const state = useApi(() => get("/api/share"), [], { interval: 20_000 });
  const [fresh, setFresh] = useState(null); // tugma bosilgandagi javob — keyingi avtomatik yangilanishgacha
  const [freshFor, setFreshFor] = useState(null);
  const data = fresh && freshFor === state.data ? fresh : state.data;
  const update = (next) => {
    setFresh(next);
    setFreshFor(state.data);
  };
  if (!data) return null;
  const s = data.settings;
  // Server eski bo'lsa (yangi kod bilan hali qayta ishga tushmagan) — javob boshqa ko'rinishda: blok ko'rsatilmaydi
  if (!Array.isArray(data.accounts) || !Array.isArray(s?.accounts)) return null;
  const used = data.accounts.filter((a) => a.use);
  const groups = used.reduce((n, a) => n + (a.groups ?? []).filter((g) => g.enabled).length, 0);
  const main = used[0] ?? null;
  const hint = `${s.enabled ? "yoqilgan" : "o'chiq"} · ${used.length} ta akkaunt · ${groups} ta guruh`;
  return (
    <>
    {data.hourly && main && <HourlyAdCard key={JSON.stringify(data.hourly.settings)} hourly={data.hourly} who={who(main)} shareOn={s.enabled} groups={(main.groups ?? []).filter((g) => g.enabled)} onChange={update} />}
    <Card title="📣 E'lonlarni guruhlarga tarqatish" collapsible hint={hint}>
      <MasterSwitch settings={s} summary={`${used.length} ta akkauntdan ${groups} ta guruhga yuboriladi`} onSaved={update} />

      <ol className="share-steps">
        <li>
          <b>E'lon beriladi</b> — yuk beruvchi ilova, Mini App yoki botda yozadi. Avval o'z foydalanuvchilarimiz oladi.
        </li>
        <li>
          <b>Obunaga qarab tarqatish</b> — yuk beruvchi guruhlarni o'zi tanlaydi yoki «hammasi»ni qoldiradi: Free ({s.delaySec} s dan keyin, ko'pi bilan {s.freeMaxTargets ?? 5} ta guruh), ⭐ Pro ({s.proDelaySec ?? 30} s dan keyin, {s.proMaxTargets ?? 20} ta), 💎 Max ({s.maxDelaySec ?? 0} s — darhol, cheklovsiz, navbatda 1-o'rinda). Bizning akkaunt a'zo bo'lmagan guruhiga — o'zi bog'lagan akkaunti nomidan.
        </li>
        <li>
          <b>Yangi guruh qo'shish</b> — akkauntni o'sha guruhga a'zo qiling: 30 daqiqagacha u akkaunt ostidagi ro'yxatda chiqadi, tugmasini yoqasiz. Yozsa bo'ladimi — tizim o'zi tekshiradi.
        </li>
      </ol>

      <h4>👤 Akkauntlar va guruhlar</h4>
      {data.accounts.length ? (
        data.accounts.map((a) => <AccountBlock key={a.name} account={a} onChange={update} />)
      ) : (
        <p className="muted small">Ulangan Telegram akkaunt yo'q — yuqoridagi «📡 Telegram akkauntlari» dan qo'shing.</p>
      )}

      <details className="share-more">
        <summary>⚙️ Sozlamalar (vaqt, chegaralar, matn)</summary>
        <SettingsForm key={JSON.stringify(s)} settings={s} onSaved={update} />
      </details>

      {(data.history ?? []).length > 0 && (
        <details className="share-more">
          <summary>🕘 Oxirgi yuborishlar ({(data.history ?? []).length})</summary>
          <ul className="payments">
            {(data.history ?? []).slice(0, 20).map((h) => (
              <li key={h.id}>
                <span className="muted small">{formatDateTime(h.sentAt ?? h.createdAt)}</span> {STATE_TEXT[h.state] ?? h.state}
 → <b>{h.title ?? h.target}</b> <span className="muted small">({h.account})</span>
                {h.error ? <span className="muted small"> — {h.error}</span> : null}
                <div className="muted small">{h.text}</div>
              </li>
            ))}
          </ul>
        </details>
      )}
    </Card>
    </>
  );
}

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
import { Badge, Button, Card, Field, TimeAgo, Toggle, useToast } from "../ui.jsx";

const who = (a) => [a.firstName, a.username ? `@${a.username}` : null].filter(Boolean).join(" ") || a.name;
const minutes = (sec) => Math.max(1, Math.round(sec / 60));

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

function SettingsForm({ settings: s, onSaved }) {
  const notify = useToast();
  const [form, setForm] = useState({ ...s, delayMin: Math.round(s.delaySec / 60) });
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  async function save(event) {
    event.preventDefault();
    setBusy(true);
    try {
      const saved = await put("/api/share/settings", {
        enabled: form.enabled,
        delaySec: Number(form.delayMin) * 60,
        maxAgeMin: Number(form.maxAgeMin),
        gapSec: Number(form.gapSec),
        perDay: Number(form.perDay),
        defaultGapMin: Number(form.defaultGapMin),
        footer: form.footer,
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
    <form className="plan-settings" onSubmit={save}>
      <label className="check field-wide">
        <input type="checkbox" checked={form.enabled} onChange={(e) => setForm((f) => ({ ...f, enabled: e.target.checked }))} /> <b>Tarqatish yoqilgan</b> (umumiy tugma — o'chiq bo'lsa hech
        qaysi akkaunt yubormaydi)
      </label>
      <Num label="E'lon berilgach, tashqariga" value={form.delayMin} onChange={set("delayMin")} unit="daqiqadan keyin" note="avval o'z foydalanuvchilarimiz oladi" />
      <Num label="Yangi guruhning oralig'i" value={form.defaultGapMin} onChange={set("defaultGapMin")} unit="daqiqa" min={1} note="bir guruhga ikki e'lon orasi (har guruhda alohida o'zgartirsa bo'ladi)" />
      <Num label="Ikki yuborish orasi" value={form.gapSec} onChange={set("gapSec")} unit="soniya" min={5} note="bir akkaunt ketma-ket yozib, spamga o'xshamasin" />
      <Num label="Bir akkauntdan sutkada" value={form.perDay} onChange={set("perDay")} unit="ta xabar" min={1} />
      <Num label="Shundan eski e'lon yuborilmaydi" value={form.maxAgeMin} onChange={set("maxAgeMin")} unit="daqiqa" min={5} />
      <label className="check field-wide">
        <input type="checkbox" checked={form.footer} onChange={(e) => setForm((f) => ({ ...f, footer: e.target.checked }))} /> Oxirida «✅ Yuk Ekspert orqali berildi — @bot» yozilsin
      </label>
      <div className="field-wide">
        <Button type="submit" variant="primary" disabled={busy}>
          Saqlash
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
        <Toggle checked={group.enabled} busy={busy} hideLabel ariaLabel="Shu guruhga jo'natilsin" onChange={(on) => run(() => save({ enabled: on }))} />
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
  const hint = `${s.enabled ? "yoqilgan" : "o'chiq"} · ${used.length} ta akkaunt · ${groups} ta guruh`;
  return (
    <Card title="📣 E'lonlarni guruhlarga tarqatish" collapsible hint={hint}>
      <p className="muted small">
        Yuk beruvchining o'zi bergan e'lon (ilova, Mini App, bot) avval bizning foydalanuvchilarga boradi, keyin belgilangan vaqtdan so'ng pastda yoqilgan guruhlarga yoziladi. Yangi guruh
        qo'shish: akkauntni o'sha guruhga a'zo qiling — u shu akkaunt ostidagi ro'yxatda paydo bo'ladi (30 daqiqagacha) — va tugmasini yoqing. Yozsa bo'ladimi — collector o'zi tekshiradi.
      </p>
      <SettingsForm key={JSON.stringify(s)} settings={s} onSaved={update} />

      <h4>Akkauntlar va guruhlar</h4>
      {data.accounts.length ? (
        data.accounts.map((a) => <AccountBlock key={a.name} account={a} onChange={update} />)
      ) : (
        <p className="muted small">Ulangan Telegram akkaunt yo'q — yuqoridagi «📡 Telegram akkauntlari» dan qo'shing.</p>
      )}

      {(data.history ?? []).length > 0 && (
        <>
          <h4>Oxirgi yuborishlar</h4>
          <ul className="payments">
            {(data.history ?? []).slice(0, 20).map((h) => (
              <li key={h.id}>
                <span className="muted small">{formatDateTime(h.sentAt ?? h.createdAt)}</span> {STATE_TEXT[h.state] ?? h.state} → <b>{h.title ?? h.target}</b> <span className="muted small">({h.account})</span>
                {h.error ? <span className="muted small"> — {h.error}</span> : null}
                <div className="muted small">{h.text}</div>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

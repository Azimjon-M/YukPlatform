// «📣 E'lonlarni tashqi guruhlarga tarqatish» (2026-12-05): yuk beruvchining o'z e'loni avval bizning foydalanuvchilarga
// ketadi, keyin (belgilangan vaqtdan so'ng) shu yerda tanlangan guruhlarga — alohida Telegram akkaunt nomidan.
// Guruh qo'shish: akkaunt a'zo bo'lgan guruhlar ro'yxatidan belgilash kifoya (ro'yxatni collector 30 daqiqada yangilaydi);
// collector har guruhni o'zi tekshiradi (yozsa bo'ladimi, sekin rejim). Hisob-kitob — @yuk/store shares.js.
import { useState } from "react";
import { foldText } from "@yuk/shared";
import { del, get, post, put } from "../api.js";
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

function SettingsForm({ data, onSaved }) {
  const notify = useToast();
  const s = data.settings;
  const [form, setForm] = useState({ ...s, delayMin: Math.round(s.delaySec / 60) });
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  async function save(event) {
    event.preventDefault();
    setBusy(true);
    try {
      const saved = await put("/api/share/settings", {
        enabled: form.enabled,
        account: form.account || null,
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
      <Field label="Qaysi akkaunt nomidan">
        <select value={form.account ?? ""} onChange={set("account")}>
          <option value="">— tanlanmagan —</option>
          {data.accounts.map((a) => (
            <option key={a.name} value={a.name}>
              {who(a)} ({a.name}){a.status && a.status !== "ok" ? " — ishlamayapti" : ""}
            </option>
          ))}
        </select>
        <span className="muted small">Guruhlarni o'qiydigan akkauntlardan boshqasi bo'lsin: chiqarib yuborilsa, o'qish ham to'xtamasin. Akkaunt «📡 Telegram akkauntlari» da ulanadi.</span>
      </Field>
      <Num label="E'lon berilgach, tashqariga" value={form.delayMin} onChange={set("delayMin")} unit="daqiqadan keyin" note="avval o'z foydalanuvchilarimiz oladi" />
      <Num label="Yangi guruhning oralig'i" value={form.defaultGapMin} onChange={set("defaultGapMin")} unit="daqiqa" min={1} note="bir guruhga ikki e'lon orasi (har guruhda alohida o'zgartirsa bo'ladi)" />
      <Num label="Ikki yuborish orasi" value={form.gapSec} onChange={set("gapSec")} unit="soniya" min={5} note="akkaunt ketma-ket yozib, spamga o'xshamasin" />
      <Num label="Sutkada jami" value={form.perDay} onChange={set("perDay")} unit="ta xabar" min={1} />
      <Num label="Shundan eski e'lon yuborilmaydi" value={form.maxAgeMin} onChange={set("maxAgeMin")} unit="daqiqa" min={5} />
      <label className="check field-wide">
        <input type="checkbox" checked={form.footer} onChange={(e) => setForm((f) => ({ ...f, footer: e.target.checked }))} /> Oxirida «✅ Yuk Ekspert orqali berildi — @bot» yozilsin
      </label>
      <label className="check field-wide">
        <input type="checkbox" checked={form.enabled} onChange={(e) => setForm((f) => ({ ...f, enabled: e.target.checked }))} /> <b>Tarqatish yoqilgan</b>
      </label>
      <div className="field-wide">
        <Button type="submit" variant="primary" disabled={busy}>
          Saqlash
        </Button>
      </div>
    </form>
  );
}

function TargetRow({ target, onChange }) {
  const notify = useToast();
  const [gap, setGap] = useState(String(minutes(target.gapSec)));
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
  const state =
    target.canSend === false ? (
      <Badge tone="critical" icon="⛔" title={target.note ?? ""}>
        Yozib bo'lmaydi{target.note ? ` — ${target.note}` : ""}
      </Badge>
    ) : target.canSend == null ? (
      <Badge icon="⏳">Tekshirilmoqda…</Badge>
    ) : (
      <Badge tone="good" icon="✅">
        Yozsa bo'ladi{target.slowSec ? ` · sekin rejim ${minutes(target.slowSec)} daq` : ""}
      </Badge>
    );
  return (
    <li>
      <div className="share-row">
        <Toggle checked={target.enabled} busy={busy} hideLabel ariaLabel="Shu guruhga yuborilsin" onChange={(on) => run(() => put("/api/share/targets", { name: target.name, enabled: on }))} />
        <div className="share-main">
          <b>{target.title ?? target.name}</b> <span className="muted small">{target.name}{target.members ? ` · ${formatNumber(target.members)} a'zo` : ""}</span>
          <div className="muted small">
            {state} · bugun {target.sentDay} ta{target.queued ? ` · navbatda ${target.queued}` : ""}
            {target.lastSentAt ? (
              <>
                {" "}
                · oxirgisi <TimeAgo ts={target.lastSentAt} />
              </>
            ) : null}
            {target.waitUntil && target.waitUntil > Date.now() ? ` · Telegram kutishni so'radi: ${formatDateTime(target.waitUntil)} gacha` : ""}
          </div>
        </div>
        <span className="with-unit share-gap" title="Shu guruhga ikki e'lon orasidagi eng kam vaqt">
          <input type="number" min="1" step="1" inputMode="numeric" value={gap} onChange={(e) => setGap(e.target.value)} onBlur={() => Number(gap) !== minutes(target.gapSec) && run(() => put("/api/share/targets", { name: target.name, gapMin: Number(gap) }))} />
          <span className="unit">daq</span>
        </span>
        <Button disabled={busy} onClick={() => run(() => post("/api/share/targets/rescan", { name: target.name }))} title="Collector guruhni qayta tekshiradi: yozsa bo'ladimi, sekin rejim">
          🔎
        </Button>
        <Button disabled={busy} onClick={() => run(() => del(`/api/share/targets?name=${encodeURIComponent(target.name)}`))} title="Ro'yxatdan olib tashlash">
          ✕
        </Button>
      </div>
    </li>
  );
}

const STATE_TEXT = { queued: "⏳ navbatda", sent: "✅ yuborildi", failed: "⚠️ yuborilmadi", skipped: "➖ o'tkazib yuborildi" };

export function ShareCard() {
  const notify = useToast();
  const state = useApi(() => get("/api/share"), [], { interval: 20_000 });
  const [fresh, setFresh] = useState(null);
  const [search, setSearch] = useState("");
  const data = fresh ?? state.data;
  const update = (next) => setFresh(next);
  if (!data) return null;
  const s = data.settings;
  const active = data.targets.filter((t) => t.enabled).length;
  const hint = s.enabled ? `yoqilgan · ${active} ta guruh` : "o'chiq";
  const q = foldText(search.trim());
  const free = data.candidates.filter((c) => !c.chosen && (!q || foldText(`${c.title ?? ""} ${c.name}`).includes(q)));
  const add = async (c) => {
    try {
      update(await put("/api/share/targets", { name: c.name, title: c.title ?? undefined, enabled: true }));
    } catch (e) {
      notify(e.message, "critical");
    }
  };
  return (
    <Card title="📣 E'lonlarni guruhlarga tarqatish" collapsible hint={hint}>
      <p className="muted small">
        Yuk beruvchining o'zi bergan e'lon (ilova, Mini App, bot) avval bizning foydalanuvchilarga boradi, keyin belgilangan vaqtdan so'ng pastda yoqilgan guruhlarga yoziladi. Guruh
        qo'shish uchun: tanlangan akkauntni o'sha guruhga a'zo qiling — u pastdagi ro'yxatda paydo bo'ladi (30 daqiqagacha) — va «➕» ni bosing. Yozsa bo'ladimi — collector o'zi
        tekshiradi.
      </p>
      <SettingsForm key={JSON.stringify(s)} data={data} onSaved={update} />

      <h4>Yuboriladigan guruhlar ({data.targets.length})</h4>
      {data.targets.length ? (
        <ul className="payments share-list">
          {data.targets.map((t) => (
            <TargetRow key={`${t.name}:${t.gapSec}`} target={t} onChange={update} />
          ))}
        </ul>
      ) : (
        <p className="muted small">Hali guruh tanlanmagan.</p>
      )}

      <h4>Akkaunt a'zo bo'lgan guruhlar — qo'shish</h4>
      {!s.account ? (
        <p className="muted small">Avval yuqorida akkauntni tanlab saqlang.</p>
      ) : (
        <>
          <input type="search" placeholder="Guruh nomi yoki @username bo'yicha qidirish" value={search} onChange={(e) => setSearch(e.target.value)} />
          {free.length ? (
            <ul className="payments share-list">
              {free.slice(0, 40).map((c) => (
                <li key={c.name}>
                  <div className="share-row">
                    <Button onClick={() => add(c)}>➕</Button>
                    <div className="share-main">
                      <b>{c.title ?? c.name}</b> <span className="muted small">{c.name}{c.members ? ` · ${formatNumber(c.members)} a'zo` : ""}</span>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted small">{data.candidates.length ? "Mos guruh topilmadi (yoki hammasi qo'shilgan)." : "Bu akkauntning guruhlari hali o'qilmagan — collector ulangach 30 daqiqagacha kuting."}</p>
          )}
          {free.length > 40 && <p className="muted small">Yana {free.length - 40} ta — qidiruvdan foydalaning.</p>}
        </>
      )}

      {data.history.length > 0 && (
        <>
          <h4>Oxirgi yuborishlar</h4>
          <ul className="payments">
            {data.history.slice(0, 20).map((h) => (
              <li key={h.id}>
                <span className="muted small">{formatDateTime(h.sentAt ?? h.createdAt)}</span> {STATE_TEXT[h.state] ?? h.state} → <b>{h.title ?? h.target}</b>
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

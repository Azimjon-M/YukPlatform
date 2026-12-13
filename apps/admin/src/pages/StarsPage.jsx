// «⭐ Yulduzlar» sahifasi (2026-12-12, Azimjon: «Dashboard sidebariga Yulduz sahifasini qo'sh … yulduz sovg'a
// qilinadigan va yulduz yig'ish uchun missiyalar kiritadigan bo'lsin»). Hisob-kitob — @yuk/store stars.js.
//   🎯 Missiyalar — foydalanuvchi bajarsa yulduz oladi (har missiya har odamga bir marta; tizim o'zi tekshiradi)
//   🎟 Yulduz promokodlari — kod yozgan har kishiga N yulduz (to'g'ridan-to'g'ri sovg'a qilish 2026-12-13 da olib tashlandi)
//   ⭐ Narxlar — necha yulduzga qaysi obuna (InviteCard.jsx StarsCard)
//   Kimda nechta va oxirgi harakatlar
import { useState } from "react";
import { del, get, patch, post } from "../api.js";
import { formatDateTime, formatNumber } from "../format.js";
import { useApi } from "../hooks.js";
import { Async, Button, Card, ConfirmDialog, Field, PageHeader, TimeAgo, Toggle, useToast } from "../ui.jsx";
import { InviteCard, StarsCard } from "./InviteCard.jsx";
import { CodeForm, CodeRow } from "./PromosPage.jsx";

const who = (p) => [p.name, p.username ? `@${p.username}` : null].filter(Boolean).join(" ") || `id ${p.chatId}`;
const KIND_TEXT = {
  invite_join: "do'sti a'zo bo'ldi", invite_buy: "do'sti obuna oldi", mission: "missiya", buy: "obuna oldi",
  gift_code: "sovg'a kodi yaratdi", gift_direct: "obuna sovg'a qildi", send: "boshqa foydalanuvchiga jo'natdi", receive: "boshqa foydalanuvchidan oldi", refund: "kod qaytarildi", admin: "boshqaruv markazidan", promo: "promokod bilan oldi", cash: "pulga sotib oldi", cash_back: "to'lov bekor — qaytarib olindi",
};
const EMPTY = { id: null, kind: "phone", title: "", text: "", stars: 1, target: 3, url: "" };

function MissionForm({ kinds, initial, onDone, onCancel }) {
  const notify = useToast();
  const [form, setForm] = useState(initial);
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const kind = kinds[form.kind] ?? {};
  async function save(event) {
    event.preventDefault();
    setBusy(true);
    try {
      onDone(await post("/api/star-missions", { ...form, stars: Number(form.stars), target: Number(form.target) }));
      notify(form.id ? "Missiya saqlandi" : "Missiya qo'shildi — foydalanuvchilarga darhol ko'rinadi", "good");
    } catch (e) {
      notify(e.message, "critical");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="plan-settings" onSubmit={save}>
      <Field label="Nima qilishi kerak">
        <select value={form.kind} onChange={set("kind")}>
          {Object.entries(kinds).map(([id, k]) => (
            <option key={id} value={id}>
              {k.title}
            </option>
          ))}
        </select>
        <span className="muted small">{kind.auto === false ? "tekshirib bo'lmaydi — havolani ochgan odamga beriladi" : "tizim o'zi tekshiradi"}</span>
      </Field>
      <Field label="Mukofot">
        <span className="with-unit">
          <input type="number" min="1" step="1" inputMode="numeric" value={form.stars} onChange={set("stars")} />
          <span className="unit">⭐</span>
        </span>
      </Field>
      <Field label="Nomi (foydalanuvchi ko'radi)" className="field-wide">
        <input value={form.title} onChange={set("title")} maxLength={80} placeholder="Masalan: Telefon raqamingizni ulashing" />
      </Field>
      <Field label="Izoh (ixtiyoriy)" className="field-wide">
        <input value={form.text} onChange={set("text")} maxLength={300} placeholder="Qisqa tushuntirish" />
      </Field>
      {kind.target && (
        <Field label="Nechta do'st">
          <span className="with-unit">
            <input type="number" min="1" step="1" inputMode="numeric" value={form.target} onChange={set("target")} />
            <span className="unit">ta</span>
          </span>
        </Field>
      )}
      {kind.url && (
        <Field label="Havola" className="field-wide">
          <input value={form.url} onChange={set("url")} placeholder="https://…" />
        </Field>
      )}
      <div className="field-wide">
        <Button type="submit" variant="primary" disabled={busy}>
          {form.id ? "Saqlash" : "➕ Missiya qo'shish"}
        </Button>{" "}
        {onCancel && (
          <Button type="button" onClick={onCancel} disabled={busy}>
            Bekor qilish
          </Button>
        )}
      </div>
    </form>
  );
}

function Missions({ data, onData }) {
  const notify = useToast();
  const [editing, setEditing] = useState(null); // missiya | null
  const [removing, setRemoving] = useState(null);
  const [busy, setBusy] = useState(false);
  async function act(work, text) {
    setBusy(true);
    try {
      onData(await work());
      if (text) notify(text, "good");
    } catch (e) {
      notify(e.message, "critical");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card title="🎯 Missiyalar" actions={<span className="muted small">{data.missions.length} ta</span>}>
      <p className="muted small">
        Foydalanuvchi missiyani bajarsa, yulduz oladi — har missiya har odamga <b>bir marta</b>. Mini App'dagi «⭐ Yulduzlarim» sahifasida va botda
        /yulduz da ko'rinadi. Shartni avvaldan bajarib qo'ygan odam ham (masalan, raqamini allaqachon ulashgan) yulduzni oladi.
      </p>
      {data.missions.length > 0 ? (
        <ul className="payments">
          {data.missions.map((m) => (
            <li key={m.id}>
              <Toggle checked={m.on} disabled={busy} hideLabel ariaLabel="Yoqilgan" onChange={(on) => act(() => patch(`/api/star-missions/${m.id}`, { on }))} />{" "}
              <b>{m.title}</b> — +{m.stars} ⭐{" "}
              <span className="muted small">
                · {data.kinds[m.kind]?.title ?? m.kind}
                {m.target ? ` (${m.target} ta)` : ""} · {formatNumber(m.done)} kishi bajardi{m.on ? "" : " · o'chirilgan"}
              </span>{" "}
              <Button onClick={() => setEditing({ ...EMPTY, ...m, target: m.target ?? 3, url: m.url ?? "" })} disabled={busy}>
                Tahrirlash
              </Button>{" "}
              <Button variant="danger" onClick={() => setRemoving(m)} disabled={busy}>
                O'chirish
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">Hali missiya yo'q — pastdan qo'shing.</p>
      )}
      <MissionForm
        key={editing?.id ?? `new-${data.missions.length}`}
        kinds={data.kinds}
        initial={editing ?? EMPTY}
        onCancel={editing ? () => setEditing(null) : null}
        onDone={(fresh) => {
          setEditing(null);
          onData(fresh);
        }}
      />
      <ConfirmDialog
        open={Boolean(removing)}
        title="Missiyani o'chirasizmi?"
        confirmLabel="O'chirish"
        busy={busy}
        onCancel={() => setRemoving(null)}
        onConfirm={() => act(() => del(`/api/star-missions/${removing.id}`), "Missiya o'chirildi").then(() => setRemoving(null))}
      >
        «{removing?.title}» foydalanuvchilarga ko'rinmay qoladi. Shu paytgacha berilgan yulduzlar qaytarib olinmaydi.
      </ConfirmDialog>
    </Card>
  );
}

// 🎟 Yulduz promokodlari (2026-12-13, Azimjon: «to'g'ridan-to'g'ri yulduz sovg'a qilish bo'lmasin, o'rniga promokod orqali —
// Chegirmalar sahifasidagi promokod formasi kabi»): shakl va qator — PromosPage.jsx dagi bilan bir xil
function StarCodes() {
  const state = useApi(() => get("/api/promos"), [], { live: ["promos"], liveGapMs: 2000 });
  const codes = (state.data?.codes ?? []).filter((c) => c.stars);
  return (
    <Card title={`🎟 Yulduz promokodlari (${codes.length})`}>
      <CodeForm base={state.data?.base} onDone={state.reload} starsOnly />
      {codes.length > 0 && (
        <ul className="rows">
          {codes.map((code) => (
            <CodeRow key={code.id} code={code} onChanged={state.reload} />
          ))}
        </ul>
      )}
    </Card>
  );
}

// Hisob-kitob tekshiruvi (2026-12-13): yaratilgan yulduz = hisoblarda + kodlarda + sarflangan; har yozuvning asosi bor.
// Server har so'rovda qayta hisoblaydi (yozuvlar oz); Sarvar ham har 30 daqiqada tekshirib, nomuvofiqlikni egasiga yozadi.
const MADE = [["cash", "Naqdga sotilgan"], ["promo", "Promokod"], ["invite_join", "Do'st a'zo bo'ldi"], ["invite_buy", "Do'st obuna oldi"], ["mission", "Missiya"], ["admin", "Qo'lda berilgan"]];
function AuditCard() {
  const state = useApi(() => get("/api/star-audit"), [], { live: ["drivers"], liveGapMs: 15_000 });
  const a = state.data?.audit;
  const b = state.data?.backup;
  const made = a ? MADE.reduce((sum, [k]) => sum + (a.created[k] ?? 0), 0) : 0;
  const stale = b?.at ? Date.now() - b.at > 50 * 60 * 60 * 1000 : true;
  return (
    <Card title="🧮 Hisob-kitob tekshiruvi" collapsible defaultOpen={Boolean(a && !a.ok)} hint={!a ? "…" : a.ok ? "✓ hammasi joyida" : `🚨 ${a.problems.length} ta nomuvofiqlik`}>
      <Async state={state}>
        {() => (
          <>
            <p className="muted small">
              Har bir yulduz yozuvi o'z asosi bilan solishtiriladi: naqd — tasdiqlangan to'lov, promokod — faollashtirish, taklif — hisobga olingan
              do'st, kod — yaratilgan kod. Asosi topilmagan yulduz shu yerda va Sarvar xabarida chiqadi (har 30 daqiqada tekshiriladi).
            </p>
            <ul className="audit-lines">
              {MADE.filter(([k]) => a.created[k] || k === "cash").map(([k, label]) => (
                <li key={k}>
                  <span>{label}</span>
                  <b>+{formatNumber(a.created[k])} ⭐</b>
                  {a.day[k] > 0 && <span className="muted small">oxirgi 24 soatda +{formatNumber(a.day[k])}</span>}
                </li>
              ))}
              <li className="audit-total">
                <span>Jami yaratilgan</span>
                <b>{formatNumber(made)} ⭐</b>
              </li>
              <li>
                <span>Sarflangan (obunaga)</span>
                <b>−{formatNumber(a.spent)} ⭐</b>
              </li>
              <li>
                <span>Kodlarda kutmoqda</span>
                <b>{formatNumber(a.inCodes)} ⭐</b>
              </li>
              <li className="audit-total">
                <span>Foydalanuvchilarda</span>
                <b>{formatNumber(a.held)} ⭐</b>
                <span className={made - a.spent - a.inCodes === a.held ? "muted small" : "small text-critical"}>
                  {made - a.spent - a.inCodes === a.held ? "✓ hisob to'g'ri" : `⚠️ farq ${formatNumber(a.held - (made - a.spent - a.inCodes))} ⭐`}
                </span>
              </li>
            </ul>
            {a.problems.length > 0 && (
              <ul className="audit-problems">
                {a.problems.map((p, i) => (
                  <li key={i} className="small text-critical">
                    {p.text}
                  </li>
                ))}
              </ul>
            )}
            <p className={stale ? "small text-critical" : "muted small"}>
              💾 Zaxira nusxa:{" "}
              {b?.at
                ? `${formatDateTime(b.at)} — ${b.file}, ${b.tables} ta jadval, ${formatNumber(b.rows)} qator (${b.kept} ta kunlik nusxa saqlanmoqda)`
                : "hali olinmagan"}
              {state.data?.backupError ? ` · oxirgi urinishda xato: ${state.data.backupError.text}` : ""}
            </p>
            <p className="muted small">
              Nusxa serverning o'zida (data/backups) turadi: foydalanuvchilar, to'lovlar, yulduzlar, promokodlar, sozlamalar. E'lonlar nusxalanmaydi.
            </p>
          </>
        )}
      </Async>
    </Card>
  );
}

export function StarsPage() {
  const state = useApi(() => get("/api/stars"), [], { live: ["drivers"], liveGapMs: 5000 });
  const onData = () => state.reload(); // javob bir xil ko'rinishda keladi, lekin jonli yangilanish bilan adashmasin — qayta so'raymiz
  const t = state.data?.totals;
  return (
    <>
      <PageHeader
        title="Yulduzlar"
        subtitle={t ? `${formatNumber(t.held)} ⭐ foydalanuvchilarda · jami ${formatNumber(t.earned)} ⭐ berilgan · ${formatNumber(t.codes)} ta sovg'a kodi` : "Missiyalar, sovg'a va narxlar"}
      />
      <Async state={state}>
        {(data) => (
          <div className="stack">
            <AuditCard />
            <Missions data={data} onData={onData} />
            <StarCodes />
            <StarsCard />
            <InviteCard />
            <Card title="Kimda nechta" collapsible hint={`${data.holders.length} kishi`}>
              {data.holders.length ? (
                <ul className="payments">
                  {data.holders.map((h) => (
                    <li key={h.chatId}>
                      <b>{who(h)}</b> — {formatNumber(h.balance)} ⭐
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted small">Hali hech kimda yulduz yo'q.</p>
              )}
            </Card>
            <Card title="Oxirgi harakatlar" collapsible hint={`${data.log.length} ta`}>
              {data.log.length ? (
                <ul className="payments">
                  {data.log.map((x) => (
                    <li key={x.id}>
                      <b>{x.amount > 0 ? `+${x.amount}` : x.amount} ⭐</b> {who(x)}{" "}
                      <span className="muted small">
                        — {KIND_TEXT[x.kind] ?? x.kind} · <TimeAgo ts={x.at} />
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted small">Hali harakat yo'q.</p>
              )}
            </Card>
          </div>
        )}
      </Async>
    </>
  );
}

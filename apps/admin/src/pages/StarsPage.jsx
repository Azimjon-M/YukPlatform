// «⭐ Yulduzchalar» sahifasi (2026-12-12, Azimjon: «Dashboard sidebariga Yulduzcha sahifasini qo'sh … yulduzcha sovg'a
// qilinadigan va yulduzcha yig'ish uchun missiyalar kiritadigan bo'lsin»). Hisob-kitob — @yuk/store stars.js.
//   🎯 Missiyalar — foydalanuvchi bajarsa yulduzcha oladi (har missiya har odamga bir marta; tizim o'zi tekshiradi)
//   🎁 Yulduzcha sovg'a qilish — bitta odamga (id / @username / telefon), izoh bilan; manfiy son — ayirish
//   ⭐ Narxlar — necha yulduzchaga qaysi obuna (InviteCard.jsx StarsCard)
//   Kimda nechta va oxirgi harakatlar
import { useState } from "react";
import { del, get, patch, post } from "../api.js";
import { formatNumber } from "../format.js";
import { useApi } from "../hooks.js";
import { Async, Button, Card, ConfirmDialog, Field, PageHeader, TimeAgo, Toggle, useToast } from "../ui.jsx";
import { InviteCard, StarsCard } from "./InviteCard.jsx";

const who = (p) => [p.name, p.username ? `@${p.username}` : null].filter(Boolean).join(" ") || `id ${p.chatId}`;
const KIND_TEXT = {
  invite_join: "do'sti a'zo bo'ldi", invite_buy: "do'sti obuna oldi", mission: "missiya", buy: "obuna oldi",
  gift_code: "sovg'a kodi yaratdi", gift_direct: "obuna sovg'a qildi", send: "boshqa foydalanuvchiga jo'natdi", receive: "boshqa foydalanuvchidan oldi", refund: "kod qaytarildi", admin: "boshqaruv markazidan", cash: "pulga sotib oldi", cash_back: "to'lov bekor — qaytarib olindi",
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
        Foydalanuvchi missiyani bajarsa, yulduzcha oladi — har missiya har odamga <b>bir marta</b>. Mini App'dagi «⭐ Yulduzchalarim» sahifasida va botda
        /yulduz da ko'rinadi. Shartni avvaldan bajarib qo'ygan odam ham (masalan, raqamini allaqachon ulashgan) yulduzchani oladi.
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
        «{removing?.title}» foydalanuvchilarga ko'rinmay qoladi. Shu paytgacha berilgan yulduzchalar qaytarib olinmaydi.
      </ConfirmDialog>
    </Card>
  );
}

function Grant({ onData }) {
  const notify = useToast();
  const [form, setForm] = useState({ to: "", amount: 5, note: "" });
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  async function send(event) {
    event.preventDefault();
    setBusy(true);
    try {
      const fresh = await post("/api/stars/grant", { to: form.to, amount: Number(form.amount), note: form.note });
      onData(fresh);
      notify(`${fresh.granted.amount > 0 ? "Berildi" : "Ayirildi"}: ${Math.abs(fresh.granted.amount)} ⭐ — endi hisobida ${fresh.granted.balance} ⭐. Bot unga xabar yozadi.`, "good");
      setForm((f) => ({ ...f, to: "", note: "" }));
    } catch (e) {
      notify(e.message, "critical");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card title="🎁 Yulduzcha sovg'a qilish">
      <p className="muted small">Bitta foydalanuvchiga yulduzcha berasiz — bot unga «🎁 Sizga +N ⭐ sovg'a qilindi» deb yozadi (izohingiz bilan). Manfiy son yozsangiz — ayiriladi.</p>
      <form className="plan-settings" onSubmit={send}>
        <Field label="Kimga">
          <input value={form.to} onChange={set("to")} placeholder="@username, telefon yoki Telegram id" required />
        </Field>
        <Field label="Nechta">
          <span className="with-unit">
            <input type="number" step="1" inputMode="numeric" value={form.amount} onChange={set("amount")} required />
            <span className="unit">⭐</span>
          </span>
        </Field>
        <Field label="Izoh (ixtiyoriy, foydalanuvchi ko'radi)" className="field-wide">
          <input value={form.note} onChange={set("note")} maxLength={200} placeholder="Masalan: konkurs g'olibi" />
        </Field>
        <div className="field-wide">
          <Button type="submit" variant="primary" disabled={busy}>
            Yuborish
          </Button>
        </div>
      </form>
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
        title="Yulduzchalar"
        subtitle={t ? `${formatNumber(t.held)} ⭐ foydalanuvchilarda · jami ${formatNumber(t.earned)} ⭐ berilgan · ${formatNumber(t.codes)} ta sovg'a kodi` : "Missiyalar, sovg'a va narxlar"}
      />
      <Async state={state}>
        {(data) => (
          <div className="stack">
            <Missions data={data} onData={onData} />
            <Grant onData={onData} />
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
                <p className="muted small">Hali hech kimda yulduzcha yo'q.</p>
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

// 👥 Adminlar (Azimjon, 2026-12-12: «Men loyihaga adminlar tayinlashim mumkin. Ularning username va paroli va ular
// qilgan ishlar logda saqlansin»). Faqat egasi ko'radi. Har adminning o'z logini va paroli bor; parol bazada
// hisoblangan holda turadi — uni keyin ko'rib bo'lmaydi, faqat yangisini qo'yish mumkin.
// Pastda — ish jurnali: panelda qilingan har bir o'zgartirish (egasiniki ham), yangi → eski.
import { useState } from "react";
import { del, get, patch, post } from "../api.js";
import { formatDateTime } from "../format.js";
import { useApi } from "../hooks.js";
import { Async, Badge, Button, Card, Empty, Field, PageHeader, useTitle, useToast } from "../ui.jsx";

function AddAdmin({ onAdded }) {
  const notify = useToast();
  const [form, setForm] = useState({ login: "", name: "", password: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await post("/api/admins", { login: form.login.trim(), name: form.name.trim() || null, password: form.password });
      notify(`Admin qo'shildi: ${form.login.trim()} — login va parolni o'ziga bering`, "good");
      setForm({ login: "", name: "", password: "" });
      onAdded();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="➕ Admin tayinlash">
      <form className="add-source admin-add" onSubmit={submit}>
        <Field label="Login">
          <input value={form.login} onChange={set("login")} placeholder="sardor" autoComplete="off" spellCheck="false" required minLength={3} maxLength={40} />
        </Field>
        <Field label="Kimligi (ixtiyoriy)">
          <input value={form.name} onChange={set("name")} placeholder="Sardor, operator" autoComplete="off" maxLength={80} />
        </Field>
        <Field label="Parol (kamida 8 belgi)">
          <input type="text" value={form.password} onChange={set("password")} autoComplete="off" spellCheck="false" required minLength={8} />
        </Field>
        <Button type="submit" variant="primary" busy={busy} disabled={!form.login.trim() || form.password.length < 8}>
          Qo'shish
        </Button>
      </form>
      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}
      <p className="muted small">
        Admin panelning hamma bo'limida ishlay oladi, faqat shu «Adminlar» sahifasini ko'rmaydi va sizning hisobingizni o'zgartira olmaydi. Parol keyin
        ko'rinmaydi — hozir yozib oling. Har bir ishi pastdagi jurnalga yoziladi.
      </p>
    </Card>
  );
}

function AdminRow({ admin, onChanged, onPick, picked }) {
  const notify = useToast();
  const [busy, setBusy] = useState(false);
  const run = async (work, done) => {
    setBusy(true);
    try {
      await work();
      if (done) notify(done, "good");
      onChanged();
    } catch (e) {
      notify(e.message, "critical");
    } finally {
      setBusy(false);
    }
  };
  const toggle = () =>
    run(() => patch(`/api/admins/${admin.id}`, { active: !admin.active }), admin.active ? "To'xtatildi — endi kira olmaydi, ochiq sessiyasi uzildi" : "Qayta yoqildi");
  const newPassword = () => {
    const password = window.prompt(`«${admin.login}» uchun yangi parol (kamida 8 belgi):`);
    if (password == null) return;
    run(() => patch(`/api/admins/${admin.id}`, { password }), "Parol almashtirildi — eski sessiyalari uzildi");
  };
  const remove = () => {
    if (!window.confirm(`«${admin.login}» adminlikdan olinsinmi? Qilgan ishlari jurnalda qoladi.`)) return;
    run(() => del(`/api/admins/${admin.id}`), "Admin olib tashlandi");
  };
  return (
    <li className={`row-item admin-row ${admin.active ? "" : "is-off"}`}>
      <div className="row-main">
        <strong>
          {admin.login} {admin.active ? <Badge tone="good">Faol</Badge> : <Badge tone="neutral">To'xtatilgan</Badge>}
        </strong>
        <div className="muted small">
          {admin.name ? `${admin.name} · ` : ""}tayinlangan: {formatDateTime(admin.createdAt)} · oxirgi kirish: {admin.lastLoginAt ? formatDateTime(admin.lastLoginAt) : "hali kirmagan"} ·{" "}
          {admin.actions} ta ish{admin.lastActionAt ? ` (oxirgisi ${formatDateTime(admin.lastActionAt)})` : ""}
        </div>
      </div>
      <div className="admin-actions">
        <Button onClick={() => onPick(picked ? null : admin.login)}>{picked ? "Hamma ishlar" : "Ishlari"}</Button>
        <Button onClick={newPassword} disabled={busy}>
          Yangi parol
        </Button>
        <Button onClick={toggle} busy={busy}>
          {admin.active ? "To'xtatish" : "Yoqish"}
        </Button>
        <Button variant="danger" onClick={remove} disabled={busy}>
          O'chirish
        </Button>
      </div>
    </li>
  );
}

// Egasining o'zi — ro'yxat boshida (Azimjon, 2026-12-12: «men o'zimni ham ko'rishni istayman»). Uni to'xtatib yoki
// o'chirib bo'lmaydi; login va parol — yon paneldagi «Hisob» da
function OwnerRow({ login, stats, onPick, picked }) {
  return (
    <li className="row-item admin-row">
      <div className="row-main">
        <strong>
          {login} <Badge tone="good">👑 Egasi (siz)</Badge>
        </strong>
        <div className="muted small">
          oxirgi kirish: {stats?.lastLoginAt ? formatDateTime(stats.lastLoginAt) : "jurnalda yo'q"} · {stats?.actions ?? 0} ta ish
          {stats?.lastActionAt ? ` (oxirgisi ${formatDateTime(stats.lastActionAt)})` : ""} · login va parol — «Hisob» da
        </div>
      </div>
      <div className="admin-actions">
        <Button onClick={() => onPick(picked ? null : OWNER)}>{picked ? "Hamma ishlar" : "Ishlarim"}</Button>
      </div>
    </li>
  );
}
const OWNER = { owner: true }; // jurnal filtri: faqat egasining ishlari

function LogCard({ login: pickedWho, onClear }) {
  const ownerOnly = pickedWho === OWNER;
  const login = ownerOnly ? null : pickedWho;
  const who = ownerOnly ? { role: "owner" } : { login: login ?? "" };
  const [older, setOlder] = useState([]);
  const [more, setMore] = useState(null);
  const [busy, setBusy] = useState(false);
  const state = useApi(() => get("/api/admin-log", { ...who, limit: 100 }).then((data) => (setOlder([]), setMore(null), data)), [pickedWho], { interval: 30_000 });

  async function loadMore(lastId) {
    setBusy(true);
    try {
      const next = await get("/api/admin-log", { ...who, limit: 100, before: lastId });
      setOlder((list) => [...list, ...next.items]);
      setMore(next.more);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title={ownerOnly ? "📜 Ish jurnali — siz" : login ? `📜 Ish jurnali — ${login}` : "📜 Ish jurnali — hamma"} actions={pickedWho ? <Button onClick={onClear}>Hammasini ko'rsatish</Button> : null}>
      <Async state={state}>
        {(data) => {
          const items = [...data.items, ...older];
          const hasMore = more ?? data.more;
          if (!items.length) return <Empty title="Jurnal bo'sh">Panelda biror narsa o'zgartirilsa, shu yerda ko'rinadi.</Empty>;
          return (
            <>
              <div className="table-scroll">
                <table className="admin-log">
                  <thead>
                    <tr>
                      <th>Vaqt</th>
                      <th>Kim</th>
                      <th>Nima qildi</th>
                      <th>Natija</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((row) => (
                      <tr key={row.id} className={row.status >= 400 ? "is-failed" : ""}>
                        <td className="nowrap">{formatDateTime(row.at)}</td>
                        <td className="nowrap">
                          {row.login}
                          {row.role === "owner" ? " 👑" : ""}
                        </td>
                        <td>
                          {row.action}
                          {row.detail || row.path ? (
                            <div className="muted small admin-log-detail">
                              {row.method} {row.path}
                              {row.detail ? ` · ${row.detail}` : ""}
                            </div>
                          ) : null}
                        </td>
                        <td className="nowrap" title={row.ip ? `IP: ${row.ip}` : undefined}>
                          {row.status >= 400 ? `✖ bajarilmadi (${row.status})` : "✓"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {hasMore && (
                <p>
                  <Button busy={busy} onClick={() => loadMore(items.at(-1).id)}>
                    Eskilarini ko'rsatish
                  </Button>
                </p>
              )}
            </>
          );
        }}
      </Async>
    </Card>
  );
}

export function AdminsPage() {
  useTitle("Adminlar");
  const state = useApi(() => get("/api/admins"), []);
  const [picked, setPicked] = useState(null);

  return (
    <>
      <PageHeader title="👥 Adminlar" subtitle="Panelga kira oladigan odamlar va ular qilgan ishlar. Bu sahifani faqat siz (egasi) ko'rasiz." />
      <div className="stack">
        <Async state={state}>
          {(data) => (
            <>
              <AddAdmin onAdded={() => state.reload()} />
              <Card title={`Panelga kira oladiganlar (${data.items.length + 1})`}>
                <ul className="rows">
                  <OwnerRow login={data.owner ?? "—"} stats={data.ownerStats} onPick={setPicked} picked={picked === OWNER} />
                  {data.items.map((admin) => (
                    <AdminRow key={admin.id} admin={admin} onChanged={() => state.reload()} onPick={setPicked} picked={picked === admin.login} />
                  ))}
                </ul>
                {data.items.length === 0 && <p className="muted small">Hali admin tayinlanmagan — hozir panelga faqat siz kirasiz.</p>}
              </Card>
            </>
          )}
        </Async>
        <LogCard login={picked} onClear={() => setPicked(null)} />
      </div>
    </>
  );
}

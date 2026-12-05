// «📱 Ilova» bo'limi (2026-12-05, Azimjon: «ilovalar uchun alohida boshqaruv bo'limi … foydalanuvchilarning ilovadagi
// holatlarini yozib borsin, boshqarsin»). Android ilovani ishlatayotganlar: qaysi qurilma va versiyada, oxirgi marta qachon
// ko'ringan, pauzadami, bildirishnoma oladimi. Amallar: qurilmani chiqarish, hammasidan chiqarish, ilova pauzasi,
// bildirishnomani o'chirish, xabar yuborish (bittasiga yoki hammaga). Pastda — hodisalar jurnali (kirdi, chiqdi, pauza …).
// Ma'lumot — /api/app (store appDevices.js appUsers / appEvents).
import { useState } from "react";
import { foldText } from "@yuk/shared";
import { del, get, patch, post } from "../api.js";
import { eventView, formatDateTime, formatNumber } from "../format.js";
import { useApi } from "../hooks.js";
import { Async, Badge, Button, Card, ConfirmDialog, Empty, ExpandRow, Field, PageHeader, TimeAgo, Toggle, useTitle, useToast } from "../ui.jsx";

const who = (u) => [u.name, u.username ? `@${u.username}` : null].filter(Boolean).join(" ") || `id ${u.chatId}`;
const FILTERS = [
  { id: "all", label: "Hammasi", test: () => true },
  { id: "online", label: "Hozir ilovada", test: (u) => u.online },
  { id: "paused", label: "Pauzada", test: (u) => u.activeDevices > 0 && !u.appActive },
  { id: "nopush", label: "Bildirishnomasiz", test: (u) => u.activeDevices > 0 && !u.pushTokens },
  { id: "old", label: "Eski versiya", test: (u, release) => Boolean(release && u.activeDevices > 0 && u.version && u.version < release.versionCode) },
  { id: "left", label: "Chiqib ketgan", test: (u) => u.activeDevices === 0 },
];

function Stat({ label, value, tone }) {
  return (
    <div className={`stat ${tone ? `stat-${tone}` : ""}`}>
      <span className="stat-value">{formatNumber(value)}</span>
      <span className="stat-label">{label}</span>
    </div>
  );
}

// Xabar (bildirishnoma) yuborish formasi: bitta foydalanuvchiga (chatId) yoki hammaga
function NoticeForm({ chatId = null, disabled, onSent }) {
  const notify = useToast();
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      const data = await post(chatId ? `/api/app/users/${chatId}/push` : "/api/app/push", { title, message });
      notify(chatId ? "Xabar yuborildi" : `Xabar ${data.sentUsers} ta foydalanuvchiga yuborildi`, "good");
      setTitle("");
      setMessage("");
      onSent(data);
    } catch (e) {
      notify(e.message, "critical");
    } finally {
      setBusy(false);
      setConfirm(false);
    }
  };
  const ready = title.trim() && message.trim() && !disabled;
  return (
    <div className="app-notice">
      <Field label="Sarlavha">
        <input type="text" maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Masalan: Yangi imkoniyat" />
      </Field>
      <Field label="Matn">
        <textarea rows={2} maxLength={300} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Telefonga bildirishnoma bo'lib boradi" />
      </Field>
      <Button variant="primary" disabled={!ready} busy={busy} onClick={() => (chatId ? send() : setConfirm(true))}>
        📣 {chatId ? "Shu foydalanuvchiga yuborish" : "Hammaga yuborish"}
      </Button>
      {disabled && <span className="muted small"> Bildirishnoma xizmati ulanmagan (Firebase kaliti yo'q).</span>}
      <ConfirmDialog open={confirm} title="Hamma ilova foydalanuvchilariga yuborilsinmi?" confirmLabel="Yuborish" tone="primary" busy={busy} onConfirm={send} onCancel={() => setConfirm(false)}>
        «{title}» — bildirishnomasi yoqilgan har bir telefonga boradi. Qaytarib bo'lmaydi.
      </ConfirmDialog>
    </div>
  );
}

function UserRow({ user, release, pushReady, onChange }) {
  const notify = useToast();
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(null); // { text, action } — tasdiqlash oynasi
  const run = async (action) => {
    setBusy(true);
    try {
      onChange(await action());
    } catch (e) {
      notify(e.message, "critical");
    } finally {
      setBusy(false);
      setAsk(null);
    }
  };
  const old = Boolean(release && user.version && user.version < release.versionCode);
  const state = user.activeDevices === 0 ? (
    <Badge icon="🚪">Chiqib ketgan</Badge>
  ) : user.online ? (
    <Badge tone="good" icon="●">Hozir ilovada</Badge>
  ) : !user.appActive ? (
    <Badge tone="warning" icon="⏸">Pauzada</Badge>
  ) : (
    <Badge icon="📱">Ilovada</Badge>
  );
  const sub = [
    user.activeDevices ? `${user.activeDevices} ta qurilma` : null,
    user.version ? `versiya kodi ${user.version}${old ? " (eski)" : ""}` : null,
    user.pushTokens ? "🔔 bildirishnoma bor" : user.activeDevices ? "🔕 bildirishnomasiz" : null,
    !user.hasFilter && user.activeDevices ? "filtr tanlanmagan" : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <ExpandRow
      title={
        <>
          {who(user)} {user.plan !== "free" && <span className={`pro-mark ${user.plan === "max" ? "is-max" : ""}`}>{user.plan === "max" ? "MAX" : "PRO"}</span>}
        </>
      }
      sub={sub || "qurilma yo'q"}
      side={
        <span className="app-side">
          {state}
          {user.seenAt ? (
            <span className="muted small">
              <TimeAgo ts={user.seenAt} />
            </span>
          ) : null}
        </span>
      }
    >
      <div className="app-user">
        <div className="app-toggles">
          <Toggle checked={user.appActive} busy={busy} label="Ilova yoqilgan (lenta va bildirishnoma keladi)" onChange={(on) => run(() => patch(`/api/app/users/${user.chatId}`, { appActive: on }))} />
        </div>

        <h5>Qurilmalar</h5>
        {user.devices.length ? (
          <ul className="payments">
            {user.devices.map((d) => (
              <li key={d.id}>
                <div className="share-row">
                  <div className="share-main">
                    <b>{d.name || "Noma'lum qurilma"}</b>{" "}
                    {d.revokedAt ? <Badge icon="🚪">chiqarilgan</Badge> : d.online ? <Badge tone="good" icon="●">hozir ilovada</Badge> : d.active ? <Badge tone="good">faol</Badge> : <Badge>muddati o'tgan</Badge>}
                    <div className="muted small">
                      kirgan: {formatDateTime(d.createdAt)} · oxirgi marta: {formatDateTime(d.seenAt)}
                      {d.version ? ` · versiya kodi ${d.version}` : ""}
                      {d.revokedAt ? ` · chiqarilgan: ${formatDateTime(d.revokedAt)}` : ""}
                    </div>
                  </div>
                  {d.active && (
                    <Button disabled={busy} onClick={() => setAsk({ text: `«${d.name || "qurilma"}» dagi ilova hisobdan chiqadi.`, action: () => del(`/api/app/users/${user.chatId}/devices/${encodeURIComponent(d.id)}`) })}>
                      🚪 Chiqarish
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted small">Qurilma yozuvi yo'q (faqat bildirishnoma tokeni qolgan).</p>
        )}

        <div className="app-actions">
          {user.activeDevices > 0 && (
            <Button disabled={busy} onClick={() => setAsk({ text: "Foydalanuvchi hamma telefonida ilovadan chiqadi va bildirishnoma kelmaydi. Qayta kirishi mumkin.", action: () => del(`/api/app/users/${user.chatId}/devices`) })}>
              🚪 Hamma qurilmadan chiqarish
            </Button>
          )}
          {user.pushTokens > 0 && (
            <Button disabled={busy} onClick={() => setAsk({ text: "Telefon tokenlari o'chadi — bildirishnoma kelmaydi. Ilova qayta ochilganda o'zi yana ulanadi.", action: () => del(`/api/app/users/${user.chatId}/push`) })}>
              🔕 Bildirishnomani o'chirish
            </Button>
          )}
        </div>

        {user.pushTokens > 0 && (
          <details className="share-more">
            <summary>📣 Shu foydalanuvchiga xabar yuborish</summary>
            <NoticeForm chatId={user.chatId} disabled={!pushReady} onSent={onChange} />
          </details>
        )}
      </div>
      <ConfirmDialog open={Boolean(ask)} title="Tasdiqlaysizmi?" confirmLabel="Ha" busy={busy} onConfirm={() => run(ask.action)} onCancel={() => setAsk(null)}>
        {ask?.text}
      </ConfirmDialog>
    </ExpandRow>
  );
}

export function AppPage() {
  useTitle("Ilova");
  const state = useApi(() => get("/api/app"), [], { interval: 20_000 });
  const [fresh, setFresh] = useState(null);
  const [freshFor, setFreshFor] = useState(null);
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const data = fresh && freshFor === state.data ? fresh : state.data;
  const update = (next) => {
    setFresh(next);
    setFreshFor(state.data);
  };
  const s = data?.stats;
  const release = data?.release ?? null;
  const q = foldText(search.trim());
  const test = FILTERS.find((f) => f.id === filter)?.test ?? (() => true);
  const users = (data?.users ?? []).filter((u) => test(u, release) && (!q || foldText(`${u.name ?? ""} ${u.username ?? ""} ${u.chatId}`).includes(q)));
  const versions = Object.entries(s?.versions ?? {}).sort((a, b) => Number(b[0]) - Number(a[0]));
  return (
    <>
      <PageHeader
        title="Ilova"
        subtitle={
          release
            ? `Joylangan versiya: ${release.version} (kod ${release.versionCode})${release.builtAt ? ` · ${formatDateTime(Date.parse(release.builtAt))}` : ""}`
            : "Android ilova foydalanuvchilari, qurilmalari va bildirishnomalar"
        }
        actions={
          <Button onClick={state.reload} busy={state.loading && state.data != null}>
            Yangilash
          </Button>
        }
      />
      <Async state={{ ...state, data }}>
        {() => (
          <div className="stack">
            <div className="stats">
              <Stat label="ilovada" value={s.users} />
              <Stat label="hozir onlayn" value={s.online} tone={s.online ? "good" : null} />
              <Stat label="bugun kirgan" value={s.today} />
              <Stat label="qurilma" value={s.devices} />
              <Stat label="bildirishnomali" value={s.push} />
              <Stat label="pauzada" value={s.paused} />
              <Stat label="eski versiyada" value={s.outdated} tone={s.outdated ? "critical" : null} />
            </div>
            {versions.length > 0 && (
              <p className="muted small">
                Versiyalar (faol qurilmalar): {versions.map(([code, n]) => `${code === "0" ? "noma'lum" : `kod ${code}`} — ${n} ta`).join(" · ")}
              </p>
            )}

            <Card title={`Foydalanuvchilar (${users.length})`}>
              <div className="app-filters">
                <input type="search" className="search" placeholder="Ism, @username yoki id bo'yicha qidirish" value={search} onChange={(e) => setSearch(e.target.value)} />
                <div className="chips">
                  {FILTERS.map((f) => (
                    <button key={f.id} type="button" className={`chip ${filter === f.id ? "is-active" : ""}`} onClick={() => setFilter(f.id)}>
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>
              {users.length ? (
                <ul className="rows">
                  {users.map((u) => (
                    <UserRow key={u.chatId} user={u} release={release} pushReady={data.pushReady} onChange={update} />
                  ))}
                </ul>
              ) : (
                <Empty title="Mos foydalanuvchi yo'q">Filtr yoki qidiruvni o'zgartiring.</Empty>
              )}
            </Card>

            <Card title="📣 Hammaga xabar yuborish" collapsible hint={`${s.push} ta foydalanuvchida bildirishnoma yoqilgan`}>
              <p className="muted small">Xabar telefonga bildirishnoma bo'lib boradi (ilova yopiq bo'lsa ham). Bosilsa — ilova ochiladi.</p>
              <NoticeForm disabled={!data.pushReady} onSent={update} />
            </Card>

            <Card title="🕘 Hodisalar jurnali" collapsible defaultOpen hint={`oxirgi ${data.events.length} ta`}>
              {data.events.length ? (
                <ul className="payments">
                  {data.events.map((e) => {
                    const view = eventView(e);
                    return (
                      <li key={e.id}>
                        <span className="muted small">{formatDateTime(e.at)}</span> {view.icon} <b>{who(e)}</b> — {view.text}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="muted small">Hali yozuv yo'q — hodisalar shu bo'lim qo'shilgandan boshlab yoziladi (kirdi, chiqdi, pauza, xabar).</p>
              )}
            </Card>
          </div>
        )}
      </Async>
    </>
  );
}

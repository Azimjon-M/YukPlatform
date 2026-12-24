// Soatlik e'lon qaysi guruhlarga chiqsin: akkaunt a'zo bo'lgan hamma guruhlardan maksimumgacha tanlanadi (2026-12-24, Azimjon:
// «huddi filterdagidek … goh boshqa 10 talikka jo'natsam»). Yuk beruvchilar e'loni ro'yxatiga (📣 Tarqatish) ta'sir qilmaydi.
import { useState } from "react";
import { formatNumber } from "../format.js";
import { nextPick, pickList, PICK_PAGE, PICK_VIEWS } from "../hourlyPick.js";
import { Avatar, avatarUrl, Button, TimeAgo } from "../ui.jsx";

export function HourlyGroups({ groups, max, busy, onSave }) {
  const saved = groups.filter((g) => g.hourly).map((g) => g.name);
  const [picked, setPicked] = useState(() => new Set(saved));
  const [view, setView] = useState("all");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PICK_PAGE);
  const list = pickList(groups, { view, query, picked });
  const full = picked.size >= max;
  const changed = picked.size !== saved.length || saved.some((n) => !picked.has(n));
  const toggle = (name) =>
    setPicked((old) => {
      const next = new Set(old);
      if (!next.delete(name) && next.size < max) next.add(name);
      return next;
    });
  const show = (next) => {
    setView(next);
    setLimit(PICK_PAGE);
  };
  return (
    <details className="share-more" open>
      <summary>
        👥 Qaysi guruhlarga ({picked.size} / {max})
      </summary>
      <div className="hourly-pick">
        <input
          type="search"
          aria-label="Guruh qidirish"
          placeholder="Guruh nomi yoki @username"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setLimit(PICK_PAGE);
          }}
        />
        <div className="chips">
          {PICK_VIEWS.map(([id, label]) => (
            <button key={id} type="button" className={`chip ${view === id ? "is-active" : ""}`} aria-pressed={view === id} onClick={() => show(id)}>
              {label} <span className="chip-count">{pickList(groups, { view: id, picked }).length}</span>
            </button>
          ))}
        </div>
        {list.length === 0 && <p className="muted small">{query ? "Bunday guruh topilmadi." : "Bu bo'limda guruh yo'q."}</p>}
        <ul className="hourly-pick-list">
          {list.slice(0, limit).map((g) => {
            const on = picked.has(g.name);
            const off = busy || (!on && full);
            return (
              <li key={g.name}>
                <label className={`hourly-pick-row ${off ? "is-off" : ""}`}>
                  <input type="checkbox" checked={on} disabled={off} onChange={() => toggle(g.name)} />
                  <Avatar src={avatarUrl("source", g.name)} text={(g.title ?? g.name).replace(/^@/, "").slice(0, 2).toUpperCase()} badge={g.closed ? "🔒" : null} className="avatar-sm" />
                  <span className="hourly-pick-text">
                    <b>{g.title ?? g.name}</b>
                    <span className="muted small">
                      {" "}
                      {g.closed ? "yopiq guruh" : g.name}
                      {g.members ? ` · ${formatNumber(g.members)} a'zo` : ""}
                      {g.lastSentAt ? (
                        <>
                          {" "}
                          · oxirgi e'lonimiz <TimeAgo ts={g.lastSentAt} />
                        </>
                      ) : null}
                      {g.canSend === false ? ` · ⛔ yozib bo'lmaydi${g.note === "USER_BANNED_IN_CHANNEL" ? " (taqiqlagan)" : ""}` : ""}
                    </span>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
        {list.length > limit && <Button onClick={() => setLimit((n) => n + PICK_PAGE)}>Yana ko'rsatish ({list.length - limit} ta)</Button>}
        <div className="hourly-pick-bar">
          <Button variant="primary" disabled={busy || !changed || !picked.size} onClick={() => onSave([...picked])}>
            {changed ? `Saqlash (${picked.size} ta)` : "Saqlangan"}
          </Button>
          <Button
            disabled={busy}
            title="Hozir tanlanmagan guruhlardan — avval hali yozilmaganlari"
            onClick={() => {
              setPicked(new Set(nextPick(groups, picked, max)));
              setQuery("");
              show("picked");
            }}
          >
            🔀 Boshqa {max} tasi
          </Button>
          {picked.size > 0 && (
            <Button disabled={busy} onClick={() => setPicked(new Set())}>
              Tozalash
            </Button>
          )}
          {full && <span className="muted small">Maksimum {max} ta. Boshqasini tanlash uchun birini oling.</span>}
        </div>
      </div>
    </details>
  );
}

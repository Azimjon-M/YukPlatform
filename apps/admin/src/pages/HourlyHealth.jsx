// Guruhlar holati: qayerda yozib bo'lmaydi va nega, qayerda «sekin rejim» bor, shu paytgacha nechta xabarimiz o'tgan.
// Ma'lumot ikki joydan: Telegram'dagi guruh sozlamasi (collector tekshiradi) va o'z urinishlarimiz natijasi (30 kun).
import { useState } from "react";
import { groupHealth, pickList, PICK_PAGE } from "../hourlyPick.js";
import { Badge, Button, TimeAgo } from "../ui.jsx";

const VIEWS = [
  ["picked", "Tanlangan"],
  ["all", "Hammasi"],
  ["blocked", "⛔ Yozib bo'lmaydi"],
  ["slow", "⏱ Cheklovi bor"],
  ["ok", "✅ Yozsa bo'ladi"],
  ["unknown", "❔ Tekshirilmagan"],
];
const SCAN_SEC = 20;

export function HourlyHealth({ groups, results, scanning, busy, onScan }) {
  const [view, setView] = useState("picked");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PICK_PAGE);
  const rows = pickList(groups).map((g) => ({ g, result: results[g.name], health: groupHealth(g, results[g.name]) }));
  const inView = (id) => rows.filter((r) => id === "all" || (id === "picked" ? r.g.hourly : r.health.id === id));
  const found = new Set(pickList(groups, { query }).map((g) => g.name));
  const list = inView(view).filter((r) => found.has(r.g.name));
  const left = scanning.length;
  return (
    <details className="share-more">
      <summary>
        🩺 Guruhlar holati va cheklovlari (⛔ {inView("blocked").length} · ⏱ {inView("slow").length})
      </summary>
      <div className="hourly-pick">
        <div className="hourly-actions">
          <Button disabled={busy} onClick={() => onScan(false)}>
            🔎 Tanlanganlarni tekshirish
          </Button>
          <Button disabled={busy} onClick={() => onScan(true)}>
            🔎 Hammasini tekshirish ({groups.length} ta, ~{Math.ceil((groups.length * SCAN_SEC) / 60)} daqiqa)
          </Button>
        </div>
        {left > 0 && <p className="muted small">⏳ Tekshirilmoqda: yana {left} ta guruh, taxminan {Math.ceil((left * SCAN_SEC) / 60)} daqiqa. Tekshiruv guruhga hech narsa yozmaydi.</p>}
        <input type="search" aria-label="Holatdan qidirish" placeholder="Guruh nomi yoki @username" value={query} onChange={(e) => setQuery(e.target.value)} />
        <div className="chips">
          {VIEWS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`chip ${view === id ? "is-active" : ""}`}
              aria-pressed={view === id}
              onClick={() => {
                setView(id);
                setLimit(PICK_PAGE);
              }}
            >
              {label} <span className="chip-count">{inView(id).length}</span>
            </button>
          ))}
        </div>
        {list.length === 0 && <p className="muted small">Bu bo'limda guruh yo'q.</p>}
        <ul className="hourly-rows">
          {list.slice(0, limit).map(({ g, result, health }) => (
            <li key={g.name}>
              <div>
                <b>{g.title ?? g.name}</b> {g.name.startsWith("@") && <span className="muted small">{g.name}</span>}
                <div>
                  <Badge tone={health.tone} icon={health.icon} title={g.note ?? result?.last?.note ?? ""}>
                    {health.text}
                  </Badge>
                </div>
                <span className="muted small">
                  {result ? `30 kunda: ${result.sent} ta yuborildi, ${result.failed} ta rad etildi, ${result.gone} tasini guruh o'chirdi` : "Bu guruhga hali yozmaganmiz"}
                  {g.scannedAt ? (
                    <>
                      {" "}
                      · tekshirildi <TimeAgo ts={g.scannedAt} />
                    </>
                  ) : null}
                </span>
              </div>
            </li>
          ))}
        </ul>
        {list.length > limit && <Button onClick={() => setLimit((n) => n + PICK_PAGE)}>Yana ko'rsatish ({list.length - limit} ta)</Button>}
      </div>
    </details>
  );
}

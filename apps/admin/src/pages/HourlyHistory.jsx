// Soatlik e'lonlar tarixi (2026-12-24, Azimjon: «qaysi e'lon qanday guruhlarga … aniq jo'natilganmi yo'qmi … bosib real test
// o'tkazaman»): har e'lon — guruhma-guruh natija, yozgan xabarimizga havola va turganini Telegram'dan qayta so'rash.
import { useState } from "react";
import { formatDateTime } from "../format.js";
import { sendStatus } from "../hourlyPick.js";
import { Badge, Button } from "../ui.jsx";

const PAGE = 5;
const count = (ad, ...states) => ad.groups.filter((g) => states.includes(g.state)).length;

const KINDS = { soatlik: "🕐 soatlik e'lon", yuk: "📦 yuk beruvchining e'loni", boshqa: "boshqa xabar" };

export function HourlyHistory({ ads, day, who, busy, onCheck, onRemove }) {
  const [limit, setLimit] = useState(PAGE);
  return (
    <details className="share-more" open>
      <summary>🕘 Tarix: qaysi e'lon qaysi guruhga tarqatildi ({ads.length})</summary>
      {day && (
        <p className="small">
          <b>{who}</b> oxirgi 24 soatda {day.groups} ta guruhga {day.messages} ta xabar yubordi
          {day.lastAt ? `, oxirgisi ${formatDateTime(day.lastAt)}` : ""}. Unga yozganlar: <b>{day.people} kishi</b>.
        </p>
      )}
      {ads.length === 0 && <p className="muted small">Hali e'lon qo'yilmagan.</p>}
      {ads.slice(0, limit).map((ad) => {
        const standing = count(ad, "sent");
        const confirmed = ad.groups.filter((g) => g.state === "sent" && g.checkedAt).length;
        return (
          <article key={ad.id} className="hourly-ad">
            <div>
              <b>{formatDateTime(ad.at)}</b>{" "}
              <span className="muted small">
                · {KINDS[ad.kind]} · {ad.groups.length} ta guruhdan {count(ad, "sent", "gone", "removing", "removed")} tasiga yuborildi
                {confirmed ? `, ${confirmed} tasida turgani tasdiqlandi` : ""}
                {count(ad, "queued") ? `, ${count(ad, "queued")} tasi navbatda` : ""}
              </span>
            </div>
            <div className="hourly-ad-text">{ad.text?.replace(/\n{2,}/g, "\n") ?? "(matni bazadan o'chgan)"}</div>
            {ad.link && (
              <a href={ad.link} target="_blank" rel="noreferrer">
                📄 Asl e'lon ({ad.source})
              </a>
            )}
            <ul className="hourly-rows">
              {ad.groups.map((g) => {
                const st = sendStatus(g);
                return (
                  <li key={`${g.name}:${g.messageId}`}>
                    <div>
                      <b>{g.title ?? g.name}</b> {g.title && g.name.startsWith("@") && <span className="muted small">{g.name}</span>}
                      <div>
                        <Badge tone={st.tone} icon={st.icon} title={g.note ?? ""}>
                          {st.text}
                        </Badge>
                      </div>
                      <span className="muted small">
                        {g.sentAt ? `${who} tarqatdi: ${formatDateTime(g.sentAt)}` : ""}
                        {g.goneAt ? ` · o'chgani bilindi: ${formatDateTime(g.goneAt)}` : g.checkedAt ? ` · tekshirildi: ${formatDateTime(g.checkedAt)}` : ""}
                      </span>
                    </div>
                    {g.state === "sent" && g.url && (
                      <a className="btn btn-secondary" href={g.url} target="_blank" rel="noreferrer">
                        💬 Xabarimizni ochish
                      </a>
                    )}
                  </li>
                );
              })}
            </ul>
            {(standing > 0 || count(ad, "queued") > 0) && (
              <div className="hourly-actions">
                {standing > 0 && (
                  <Button disabled={busy} onClick={() => onCheck(ad)}>
                    🔎 Turibdimi, tekshirish
                  </Button>
                )}
                {ad.kind === "soatlik" && (
                  <Button disabled={busy} onClick={() => onRemove(ad)}>
                    🗑 Guruhlardan olish
                  </Button>
                )}
              </div>
            )}
          </article>
        );
      })}
      {ads.length > limit && <Button onClick={() => setLimit((n) => n + PAGE)}>Oldingilari ({ads.length - limit} ta)</Button>}
    </details>
  );
}

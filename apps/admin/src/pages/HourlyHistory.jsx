// Tarqatish tarixi (2026-12-24, Azimjon: «list qil, unda asosiy e'lon bo'lsin, batafsili ochilsa keyin kimdan olingani, qaysi
// guruhlarga, sana nechida jo'natilgani»): ro'yxatda faqat e'lon, vaqti va natija; qolgan hammasi qator bosilganda ochiladi.
import { useState } from "react";
import { formatDateTime } from "../format.js";
import { adFrom, adSummary, sendStatus } from "../hourlyPick.js";
import { Badge, Button } from "../ui.jsx";

const PAGE = 10;
const KINDS = { soatlik: "Soatlik e'lon", yuk: "Yuk beruvchining e'loni", reklama: "Reklama (xato yuborilgan)", boshqa: "Boshqa e'lon" };

function GroupRow({ g }) {
  const st = sendStatus(g);
  return (
    <li>
      <span aria-hidden="true">{st.icon}</span>
      <div>
        <b>{g.title ?? g.name}</b>
        <span className="muted small">
          {g.sentAt ? `${formatDateTime(g.sentAt)} · ` : ""}
          {st.text}
        </span>
      </div>
      {g.state === "sent" && g.url && (
        <a href={g.url} target="_blank" rel="noreferrer" aria-label={`Xabarni ochish: ${g.title ?? g.name}`}>
          Ochish
        </a>
      )}
    </li>
  );
}

function AdDetails({ ad, sum, who, busy, onCheck, onRemove }) {
  const from = adFrom(ad.from);
  return (
    <div className="history-body">
      <div className="history-text">{ad.text ?? sum.title}</div>
      <dl>
        <dt>Kimdan olingan</dt>
        <dd>{from ? from.url ? <a href={from.url} target="_blank" rel="noreferrer">{from.text}</a> : from.text : "ma'lumot yo'q"}</dd>
        {ad.postedAt && (
          <>
            <dt>E'lon berilgan</dt>
            <dd>
              {formatDateTime(ad.postedAt)}
              {ad.link && (
                <>
                  {" · "}
                  <a href={ad.link} target="_blank" rel="noreferrer">
                    asl e'lon
                  </a>
                </>
              )}
            </dd>
          </>
        )}
        <dt>Tarqatilgan</dt>
        <dd>{sum.firstAt ? `${formatDateTime(sum.firstAt)}${sum.lastAt - sum.firstAt >= 60_000 ? ` — ${formatDateTime(sum.lastAt)}` : ""} · ${who}` : "hali yuborilmagan"}</dd>
        <dt>Turi</dt>
        <dd>{KINDS[ad.kind] ?? KINDS.boshqa}</dd>
      </dl>
      {sum.out.length > 0 && (
        <>
          <h5>
            Yuborilgan guruhlar: {sum.out.length} ta
            <span className="muted small">
              {" "}
              (turgani aniq: {sum.sure}, o'chgan: {sum.out.length - sum.on}
              {sum.on > sum.sure ? `, noma'lum: ${sum.on - sum.sure}` : ""})
            </span>
          </h5>
          <ul className="history-groups">
            {sum.out.map((g) => (
              <GroupRow key={`${g.name}:${g.messageId}`} g={g} />
            ))}
          </ul>
        </>
      )}
      {sum.rest.length > 0 && (
        <details className="history-rest">
          <summary>{sum.queued ? `Navbatda va yuborilmagan guruhlar: ${sum.rest.length} ta` : `Yuborilmagan guruhlar: ${sum.rest.length} ta`}</summary>
          <ul className="history-groups">
            {sum.rest.map((g) => (
              <GroupRow key={g.name} g={g} />
            ))}
          </ul>
        </details>
      )}
      {(sum.on > 0 || sum.queued > 0) && (
        <div className="hourly-actions">
          {sum.on > 0 && (
            <Button disabled={busy} onClick={() => onCheck(ad)}>
              Turibdimi, tekshirish
            </Button>
          )}
          {ad.kind === "soatlik" && (
            <Button disabled={busy} onClick={() => onRemove(ad)}>
              Guruhlardan olish
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function AdRow({ ad, ...rest }) {
  const [open, setOpen] = useState(false);
  const sum = adSummary(ad);
  return (
    <li>
      <details className="history-ad" onToggle={(e) => e.target === e.currentTarget && setOpen(e.currentTarget.open)}>
        <summary>
          <span className="history-title">{sum.title}</span>
          <span className="history-meta">
            <span className="muted small">{formatDateTime(ad.at)}</span>
            <Badge tone={sum.result.tone}>{sum.result.text}</Badge>
          </span>
        </summary>
        {open && <AdDetails ad={ad} sum={sum} {...rest} />}
      </details>
    </li>
  );
}

export function HourlyHistory({ ads, day, who, busy, onCheck, onRemove }) {
  const [limit, setLimit] = useState(PAGE);
  return (
    <details className="share-more" open>
      <summary>Tarix ({ads.length})</summary>
      {day && (
        <p className="muted small">
          24 soatda: {day.messages} ta xabar, {day.groups} ta guruh. {who}ga yozganlar: {day.people} kishi.
        </p>
      )}
      {ads.length === 0 && <p className="muted small">Hali e'lon tarqatilmagan.</p>}
      <ul className="history-list">
        {ads.slice(0, limit).map((ad) => (
          <AdRow key={ad.id} ad={ad} who={who} busy={busy} onCheck={onCheck} onRemove={onRemove} />
        ))}
      </ul>
      {ads.length > limit && <Button onClick={() => setLimit((n) => n + PAGE)}>Oldingilari ({ads.length - limit} ta)</Button>}
    </details>
  );
}

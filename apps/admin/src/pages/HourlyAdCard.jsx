// «🕐 Soatlik e'lon» (2026-12-24, Azimjon: «dashboardga qo'shsang, to'liq boshqarib bo'lsin»): ochiq guruhdagi yangi yuk e'loni
// belgilangan oraliqda boshqa guruhlarga aynan qo'yiladi. Qoidalar — @yuk/store hourlyAds.js; yuboradigan — collector.
import { useState } from "react";
import { del, post, put } from "../api.js";
import { formatDateTime } from "../format.js";
import { HourlyHealth } from "./HourlyHealth.jsx";
import { HourlyHistory } from "./HourlyHistory.jsx";
import { HourlyGroups } from "./HourlyGroups.jsx";
import { Button, Card, ConfirmDialog, Toggle, useToast } from "../ui.jsx";

const FIELDS = [
  ["everyHours", "Necha soatda bir marta", "Har safar bitta e'lon", "soat", 1, 24],
  ["fromHour", "Boshlanish", "Toshkent vaqti", ":00 dan", 0, 23],
  ["toHour", "Tugash", "Shu soatdan keyin yangi e'lon qo'yilmaydi", ":00 gacha", 1, 24],
  ["maxGroups", "Ko'pi bilan nechta guruh", "Pastdagi ro'yxatdan shuncha yoki kamroq guruh tanlaysiz", "ta guruh", 1, 50],
  ["minGroups", "Egasi o'zi nechta guruhga qo'ygan bo'lsin", "Kam bo'lsa — olinmaydi: egasi keng tarqatishni xohlagani ko'rinsin", "ta guruh", 1, 20],
];
export function HourlyAdCard({ hourly, who, shareOn, groups, onChange }) {
  const notify = useToast();
  const { settings: s, pausedUntil, nextAt, searching, ads } = hourly;
  const account = hourly.account;
  const [form, setForm] = useState(s);
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(null); // { title, text, label, run }
  const changed = FIELDS.some(([key]) => Number(form[key]) !== s[key]);
  const run = async (action, message) => {
    setBusy(true);
    try {
      onChange(await action());
      if (message) notify(message, "good");
    } catch (e) {
      notify(e.message, "critical");
    } finally {
      setBusy(false);
      setAsk(null);
    }
  };
  const chosen = groups.filter((g) => g.hourly);
  const ready = chosen.filter((g) => g.canSend !== false).length;
  const status = !shareOn
    ? "Pastdagi umumiy tarqatish o'chiq — e'lon chiqmaydi"
    : searching && !pausedUntil
      ? "🔎 Mos e'lon qidirilmoqda (ko'pi bilan 10 daqiqa)…"
      : !s.enabled
        ? "Jadval bo'yicha e'lon qo'yilmaydi"
        : `Keyingisi: ${nextAt ? formatDateTime(nextAt) : "—"}`;
  return (
    <Card title="🕐 Soatlik e'lon" collapsible defaultOpen hint={`${s.enabled ? "yoqilgan" : "o'chiq"}${pausedUntil ? " · ⏸ pauzada" : ""}`}>
      <div className={`share-master ${s.enabled ? "on" : ""}`}>
        <Toggle checked={s.enabled} busy={busy} hideLabel ariaLabel="Soatlik e'lon yoqilgan" onChange={(enabled) => run(() => put("/api/share/hourly", { enabled }), enabled ? "Soatlik e'lon yoqildi" : "Soatlik e'lon o'chirildi")} />
        <div className="share-main">
          <b>{s.enabled ? "✅ Yoqilgan" : "⏸ O'chiq"}</b>
          <div className="muted small">
            {status} · {who} · {chosen.length} ta guruh tanlangan{ready < chosen.length ? `, ${chosen.length - ready} tasiga hozir yozib bo'lmaydi` : ""}
          </div>
        </div>
      </div>
      <p className="muted small">Ochiq guruhdagi yangi, raqami bor yuk e'loni o'z matnida boshqa guruhlarga qo'yiladi. @username yoki havolasi bor e'lon olinmaydi. Guruhlar orasi 🔒 5 soniya.</p>

      {pausedUntil && (
        <div className="hourly-pause">
          <b>⏸ Tarqatish pauzada: {formatDateTime(pausedUntil)} gacha</b>
          <div className="muted small">Yuk beruvchilarning e'lonlari ham kutadi. Muddati tugasa yoki pauza olinsa, davom etadi.</div>
        </div>
      )}
      <div className="hourly-actions">
        <Button variant="primary" disabled={busy || !shareOn || Boolean(pausedUntil) || searching} onClick={() => run(() => post("/api/share/hourly/run", { account }), "Mos e'lon qidirilyapti")}>
          ▶️ Hozir bitta yuborish
        </Button>
        {pausedUntil ? (
          <Button
            disabled={busy}
            onClick={() =>
              setAsk({
                title: "Pauza olinsinmi?",
                text: "Telegram cheklovi hali turgan bo'lsa, yangi urinishlar uni uzaytirishi yoki akkauntni bloklashi mumkin.",
                label: "Ha, davom ettirish",
                run: () => run(() => post("/api/share/pause", { account, hours: 0 }), "Tarqatish davom etadi"),
              })
            }
          >
            Pauzani olish
          </Button>
        ) : (
          <Button disabled={busy} onClick={() => run(() => post("/api/share/pause", { account, hours: 24 }), "Hamma tarqatish 24 soatga to'xtadi")}>
            ⏸ 24 soat to'xtatish
          </Button>
        )}
      </div>

      <details className="share-more">
        <summary>⚙️ Sozlamalar</summary>
        <form
          className="share-settings"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => put("/api/share/hourly", Object.fromEntries(FIELDS.map(([key]) => [key, Number(form[key])]))), "Saqlandi");
          }}
        >
          <section>
            {FIELDS.map(([key, label, note, unit, min, max]) => (
              <label key={key} className="share-set">
                <span className="share-set-text">
                  <b>{label}</b>
                  <span className="muted small">{note}</span>
                </span>
                <span className="with-unit">
                  <input type="number" required min={min} max={max} step="1" inputMode="numeric" value={form[key]} onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))} />
                  <span className="unit">{unit}</span>
                </span>
              </label>
            ))}
          </section>
          <div>
            <Button type="submit" variant="primary" disabled={busy || !changed}>
              {changed ? "Saqlash" : "Saqlangan"}
            </Button>
          </div>
        </form>
      </details>

      <HourlyGroups
        key={chosen.map((g) => g.name).join()}
        groups={groups.filter((g) => g.member !== false && g.freight !== false && g.name.toLowerCase() !== hourly.ownGroup)} // filtrdan o'tmagan guruhlar tanlovda yo'q
        results={hourly.results ?? {}}
        max={s.maxGroups}
        busy={busy}
        onSave={(names) => run(() => put("/api/share/hourly/groups", { account, groups: names }), `${names.length} ta guruh saqlandi`)}
      />

      <HourlyHistory
        ads={ads}
        day={hourly.day}
        who={who}
        busy={busy}
        onCheck={(ad) => run(() => post(`/api/share/hourly/ads/${ad.id}/check`), "Telegram'dan so'ralyapti — natija yarim daqiqada chiqadi")}
        onRemove={(ad) =>
          setAsk({
            title: "E'lon hamma guruhdan olinsinmi?",
            text: "Guruhlardagi xabarlarimiz o'chiriladi, navbatdagisi yuborilmaydi. 48 soatdan eski xabarni Telegram o'chirtirmaydi.",
            label: "Ha, olib tashlash",
            run: () => run(() => del(`/api/share/hourly/ads/${ad.id}`), "E'lon olib tashlanmoqda"),
          })
        }
      />

      <HourlyHealth
        groups={groups.filter((g) => g.member !== false && g.name.toLowerCase() !== hourly.ownGroup)}
        results={hourly.results ?? {}}
        scanning={hourly.scanning ?? []}
        busy={busy}
        onScan={(all) => run(() => post("/api/share/hourly/scan", { account, all }), "Tekshirish boshlandi")}
      />

      <ConfirmDialog open={Boolean(ask)} title={ask?.title} confirmLabel={ask?.label} busy={busy} onConfirm={() => ask.run()} onCancel={() => setAsk(null)}>
        {ask?.text}
      </ConfirmDialog>
    </Card>
  );
}

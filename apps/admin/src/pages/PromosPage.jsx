// «Chegirmalar» (2026-12-10): rejalashtirilgan aksiyalar — bot xabari (sarlavha + matn + 1 ta rasm), sovg'a obuna va
// vaqtinchalik chegirma narxi. Bu sahifa faqat rejani yozadi: vaqti kelganda xabarni bot o'zi yuboradi (≤ 30 soniya ichida),
// chegirma narxini esa sayt, Mini App va yordamchi akkaunt o'zi ko'radi (@yuk/store promos.js).
import { useRef, useState } from "react";
import { del, get, patch, post, put } from "../api.js";
import { formatDateTime, formatNumber } from "../format.js";
import { useApi } from "../hooks.js";
import { CopyButton } from "../ErrorScreen.jsx";
import { Async, Badge, Button, Card, ConfirmDialog, Empty, ExpandRow, Field, PageHeader, useTitle, useToast } from "../ui.jsx";

const TITLE_MAX = 120;
const TEXT_MAX = 850;
const KINDS = [
  { id: "gift", icon: "🎁", label: "Sovg'a obuna", hint: "Xabar bilan birga Pro yoki Max obuna sovg'a qilinadi" },
  { id: "discount", icon: "🔥", label: "Chegirma", hint: "Belgilangan vaqt oralig'ida obuna narxi tushadi — sayt, Mini App va yordamchi shu narxni qabul qiladi" },
  { id: "notice", icon: "📣", label: "Faqat xabar", hint: "Hech narsa o'zgarmaydi — faqat e'lon yuboriladi (yangilik, tanlov, eslatma)" },
];
const AUDIENCES = [
  { id: "all", label: "Hammaga" },
  { id: "haydovchi", label: "Faqat haydovchilarga" },
  { id: "yuk_beruvchi", label: "Faqat yuk beruvchilarga" },
];
const STATES = {
  wait: { tone: "info", icon: "🕒", label: "Kutilmoqda" },
  run: { tone: "good", icon: "●", label: "Amalda" },
  done: { tone: "neutral", icon: "✓", label: "Tugagan" },
  off: { tone: "critical", icon: "⏸", label: "To'xtatilgan" },
};
const PRICE_FIELDS = [
  { key: "weekPro", group: "week", plan: "pro", label: "⭐ Pro — haftalik" },
  { key: "pro", group: "prices", plan: "pro", label: "⭐ Pro — oylik" },
  { key: "yearPro", group: "year", plan: "pro", label: "⭐ Pro — yillik" },
  { key: "weekMax", group: "week", plan: "max", label: "💎 Max — haftalik" },
  { key: "max", group: "prices", plan: "max", label: "💎 Max — oylik" },
];
const PLAN_LABEL = { pro: "⭐ Pro", max: "💎 Max" };
const GIFT_DAYS = [3, 7, 14, 30];
const NO_PRICES = { pro: "", weekPro: "", yearPro: "", max: "", weekMax: "" };

// Dinamik narx tanlagich (chegirma va promokod): avval qaysi obuna / muddat arzonlashishi tanlanadi — faqat tanlanganining
// narx maydoni chiqadi. Odatdagi narxi belgilanmagan obuna tanlanmaydi. value — { pro, weekPro, max, weekMax } (matn)
function PricePicker({ base, value, onChange }) {
  const [open, setOpen] = useState(() => new Set(PRICE_FIELDS.filter((p) => value[p.key] !== "" && value[p.key] != null).map((p) => p.key)));
  const toggle = (key) => {
    const next = new Set(open);
    if (next.has(key)) {
      next.delete(key);
      onChange({ ...value, [key]: "" }); // olib tashlangan obuna narxi o'zgarmaydi
    } else next.add(key);
    setOpen(next);
  };
  return (
    <>
      <div className="field-wide">
        <span className="field-label">Qaysi obunaga? (bir nechtasini tanlash mumkin)</span>
        <div className="chips promo-picks">
          {PRICE_FIELDS.map((p) => {
            const normal = base?.[p.group]?.[p.plan] || 0;
            return (
              <button key={p.key} type="button" aria-pressed={open.has(p.key)} disabled={!normal} title={normal ? `odatda ${formatNumber(normal)} so'm` : "Odatdagi narxi belgilanmagan («Obuna sozlamalari»)"} className={`chip ${open.has(p.key) ? "is-active" : ""}`} onClick={() => toggle(p.key)}>
                {p.label}
              </button>
            );
          })}
        </div>
      </div>
      {PRICE_FIELDS.filter((p) => open.has(p.key)).map((p) => {
        const normal = base?.[p.group]?.[p.plan] || 0;
        const n = Number(value[p.key]) || 0;
        const off = n > 0 && n < normal ? Math.round((1 - n / normal) * 100) : null;
        return (
          <Field key={p.key} label={`${p.label} *`}>
            <span className="with-unit">
              <input type="number" min="1" max={normal - 1} step="1000" inputMode="numeric" required value={value[p.key]} onChange={(e) => onChange({ ...value, [p.key]: e.target.value })} placeholder={String(Math.round((normal * 0.6) / 1000) * 1000)} />
              <span className="unit">so'm</span>
            </span>
            <span className="muted small">
              odatda {formatNumber(normal)} so'm{off != null ? ` · −${off}%` : n >= normal ? " · odatdagidan arzon bo'lishi kerak" : ""}
            </span>
          </Field>
        );
      })}
      {open.size === 0 && <p className="muted small field-wide">Kamida bitta obunani tanlang — narx maydoni shunda chiqadi.</p>}
    </>
  );
}
const pricesBody = (v) => ({ prices: { pro: Number(v.pro) || 0, max: Number(v.max) || 0 }, week: { pro: Number(v.weekPro) || 0, max: Number(v.weekMax) || 0 }, year: { pro: Number(v.yearPro) || 0, max: 0 } });

const kindOf = (id) => KINDS.find((k) => k.id === id) ?? KINDS[2];

// <input type="datetime-local"> qiymati ↔ vaqt (ms). Brauzer shu kompyuterning vaqt mintaqasida ko'rsatadi
const pad = (n) => String(n).padStart(2, "0");
const toInput = (ms) => {
  if (ms == null) return "";
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const fromInput = (text) => (text ? new Date(text).getTime() : null);

const blank = () => ({ kind: "gift", title: "", text: "", audience: "all", startAt: toInput(Date.now() + 10 * 60_000), endAt: "", giftDays: 7, giftPlan: "pro", onlyNew: false, ...NO_PRICES });
const formOf = (promo) => ({
  kind: promo.kind,
  title: promo.title,
  text: promo.text,
  audience: promo.audience,
  onlyNew: promo.onlyNew === true,
  startAt: toInput(promo.startAt),
  endAt: toInput(promo.endAt),
  giftDays: promo.giftDays ?? 7,
  giftPlan: promo.giftPlan ?? "pro",
  pro: promo.prices?.prices.pro || "",
  weekPro: promo.prices?.week.pro || "",
  max: promo.prices?.prices.max || "",
  weekMax: promo.prices?.week.max || "",
  yearPro: promo.prices?.year?.pro || "",
});

// Rasm — JSON emas, faylning o'zi yuboriladi (server: express.raw)
async function uploadImage(id, file) {
  const response = await fetch(`/api/promos/${id}/image`, { method: "PUT", headers: { "x-yuk-admin": "1", "content-type": file.type || "application/octet-stream" }, body: file });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.error ?? "Rasm yuklanmadi");
  return body;
}

// Telegram'da qanday ko'rinishi (taxminan)
function Preview({ title, text, image, gift }) {
  return (
    <div className="promo-preview" aria-label="Xabar ko'rinishi">
      {image && <img src={image} alt="" />}
      <div className="promo-preview-text">
        <b>{title || "Sarlavha"}</b>
        {"\n\n"}
        {text || "Matn"}
        {gift ? `\n\n🎁 ${PLAN_LABEL[gift] ?? PLAN_LABEL.pro} obunangiz … gacha faol.` : ""}
      </div>
    </div>
  );
}

function PromoForm({ editing, base, onDone, onCancel }) {
  const notify = useToast();
  const [form, setForm] = useState(() => (editing ? formOf(editing) : blank()));
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const kind = kindOf(form.kind);
  const localImage = file ? URL.createObjectURL(file) : editing?.image ? `/api/promos/${editing.id}/image?v=${editing.image}` : null;

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    try {
      const body = {
        kind: form.kind,
        title: form.title,
        text: form.text,
        audience: form.audience,
        onlyNew: form.onlyNew,
        startAt: fromInput(form.startAt),
        endAt: fromInput(form.endAt),
        giftDays: Number(form.giftDays),
        giftPlan: form.giftPlan,
        prices: pricesBody(form),
      };
      const saved = editing ? await put(`/api/promos/${editing.id}`, body) : await post("/api/promos", body);
      if (file) await uploadImage(saved.id, file);
      notify(editing ? "Saqlandi" : "Aksiya rejalashtirildi — vaqti kelganda bot o'zi yuboradi", "good");
      onDone();
    } catch (e) {
      notify(e.message, "critical");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="promo-form" onSubmit={save}>
      <div className="chips" role="radiogroup" aria-label="Aksiya turi">
        {KINDS.map((k) => (
          <button key={k.id} type="button" role="radio" aria-checked={k.id === form.kind} className={`chip ${k.id === form.kind ? "is-active" : ""}`} onClick={() => setForm((f) => ({ ...f, kind: k.id }))}>
            {k.icon} {k.label}
          </button>
        ))}
      </div>
      <p className="muted small">{kind.hint}. Xabar faqat raqamini ulashgan foydalanuvchilarga boradi.</p>

      <div className="promo-grid">
        <div className="promo-fields">
          <Field label={`Sarlavha * (${form.title.length}/${TITLE_MAX})`} className="field-wide">
            <input type="text" required maxLength={TITLE_MAX} value={form.title} onChange={set("title")} placeholder="Masalan: 🎁 Sizga 1 haftalik Pro sovg'a!" />
          </Field>
          <Field label={`Matn * (${form.text.length}/${TEXT_MAX})`} className="field-wide">
            <textarea rows="6" required maxLength={TEXT_MAX} value={form.text} onChange={set("text")} placeholder="Foydalanuvchiga nima deyiladi…" />
          </Field>
          <Field label="Rasm (ixtiyoriy, 1 ta — JPG / PNG / WEBP, 5 MB gacha)" className="field-wide">
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </Field>
          <Field label="Boshlanish *">
            <input type="datetime-local" required value={form.startAt} onChange={set("startAt")} />
          </Field>
          <Field label={form.kind === "discount" ? "Tugash *" : "Tugash (ixtiyoriy)"}>
            <input type="datetime-local" required={form.kind === "discount"} value={form.endAt} min={form.startAt} onChange={set("endAt")} />
          </Field>
          <Field label="Kimga">
            <select value={form.audience} onChange={set("audience")}>
              {AUDIENCES.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>
          </Field>
          <label className="field-wide promo-check">
            <input type="checkbox" checked={form.onlyNew} onChange={(e) => setForm((f) => ({ ...f, onlyNew: e.target.checked }))} />
            <span>
              <b>Faqat yangi foydalanuvchilarga</b> — raqamini «Boshlanish»dan keyin ulashganlar oladi (eski foydalanuvchilarga bormaydi). Tugash belgilanmasa, o'zingiz to'xtatmaguningizcha ishlaydi.
            </span>
          </label>
          {form.kind === "gift" && (
            <>
              <div className="field-wide">
                <span className="field-label">Qaysi obuna sovg'a qilinadi?</span>
                <div className="chips promo-picks" role="radiogroup" aria-label="Sovg'a obuna">
                  {["pro", "max"].map((plan) => (
                    <button key={plan} type="button" role="radio" aria-checked={form.giftPlan === plan} className={`chip ${form.giftPlan === plan ? "is-active" : ""}`} onClick={() => setForm((f) => ({ ...f, giftPlan: plan }))}>
                      {PLAN_LABEL[plan]}
                    </button>
                  ))}
                </div>
              </div>
              <div className="field-wide">
                <span className="field-label">Necha kunga?</span>
                <div className="chips promo-picks">
                  {GIFT_DAYS.map((d) => (
                    <button key={d} type="button" aria-pressed={Number(form.giftDays) === d} className={`chip ${Number(form.giftDays) === d ? "is-active" : ""}`} onClick={() => setForm((f) => ({ ...f, giftDays: d }))}>
                      {d} kun
                    </button>
                  ))}
                  <span className="with-unit promo-days">
                    <input type="number" min="1" max="366" required aria-label="Boshqa muddat (kun)" value={form.giftDays} onChange={set("giftDays")} />
                    <span className="unit">kun</span>
                  </span>
                </div>
              </div>
              <p className="muted small field-wide">
                {form.giftPlan === "max"
                  ? `Free va Pro'dagilar ${form.giftDays || "…"} kunga 💎 Max oladi. Sovg'a alohida turadi: Pro'si bor odamning Pro muddati o'zgarmaydi — sovg'a tugagach o'z Pro'si davom etadi. Max'i borlarga ustiga ${form.giftDays || "…"} kun qo'shiladi.`
                  : `Free'dagilar ${form.giftDays || "…"} kunga ⭐ Pro oladi. Pro yoki Max'i bor odamga o'z obunasining ustiga ${form.giftDays || "…"} kun qo'shiladi.`}
              </p>
            </>
          )}
          {form.kind === "discount" && <PricePicker base={base} value={form} onChange={(v) => setForm((f) => ({ ...f, ...v }))} />}
          <p className="muted small field-wide">
            {form.kind === "discount"
              ? "Chegirma «Boshlanish»dan «Tugash»gacha amal qiladi; tanlanmagan obunaning narxi o'zgarmaydi. Xabar boshlanishda yuboriladi, tugaguncha raqamini endi ulashganlar ham oladi."
              : form.endAt
                ? "Tugash vaqtigacha raqamini endi ulashgan (yangi mos bo'lgan) foydalanuvchilar ham oladi."
                : form.onlyNew
                  ? "Har bir yangi foydalanuvchi raqamini ulashgan zahoti (30 soniya ichida) oladi."
                  : "Tugash belgilanmasa — boshlanish paytidagi mos foydalanuvchilarga bir marta yuboriladi va tugaydi."}
          </p>
        </div>
        <Preview title={form.title} text={form.text} image={localImage} gift={form.kind === "gift" ? form.giftPlan : null} />
      </div>

      <div className="promo-actions">
        <Button type="submit" variant="primary" busy={busy}>
          {editing ? "Saqlash" : "Rejalashtirish"}
        </Button>
        {editing && (
          <Button type="button" onClick={onCancel} disabled={busy}>
            Bekor qilish
          </Button>
        )}
      </div>
    </form>
  );
}

const CODE_STATES = { ...STATES, full: { tone: "neutral", icon: "✓", label: "Soni to'lgan" } };

// Promokod: foydalanuvchi kodni yordamchi akkauntga (@YukExperti) yozadi — faqat unga, bitta to'lovga narx arzonlashadi
// starsOnly — «Yulduzlar» sahifasidagi shakl: tur tanlovi yo'q, kod faqat yulduz beradi (2026-12-13)
export function CodeForm({ base, onDone, starsOnly = false }) {
  const notify = useToast();
  // kind: price — narxni arzonlashtiradi; gift — obunaning o'zini bepul beradi (masalan «1 kishiga 30 kun Max»)
  const empty = { kind: starsOnly ? "stars" : "price", stars: 10, giftPlan: "pro", giftDays: 30, code: "", note: "", startAt: "", endAt: "", maxUses: "", pro: "", weekPro: "", yearPro: "", max: "", weekMax: "" };
  const [form, setForm] = useState(empty);
  const [pickerKey, setPickerKey] = useState(0); // saqlangach tanlovlar ham tozalanadi
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState(null); // hozirgina yaratilgan kod — nusxalash tugmasi bilan ko'rsatiladi (Azimjon, 2026-12-13)
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  async function save(event) {
    event.preventDefault();
    setBusy(true);
    try {
      const created = form.code;
      await post("/api/promo-codes", {
        code: form.code,
        note: form.note,
        startAt: fromInput(form.startAt),
        endAt: fromInput(form.endAt),
        maxUses: form.maxUses === "" ? null : Number(form.maxUses),
        ...(form.kind === "stars" ? { stars: Number(form.stars) } : form.kind === "gift" ? { giftPlan: form.giftPlan, giftDays: Number(form.giftDays) } : { prices: pricesBody(form) }),
      });
      notify(form.kind === "stars" ? "Promokod yaratildi — foydalanuvchi uni Mini App'dagi «Yulduzlarim» sahifasida yoki yordamchi akkauntga yozadi" : "Promokod yaratildi — yordamchi akkaunt uni darhol qabul qiladi", "good");
      setMade(created);
      setForm(empty);
      setPickerKey((k) => k + 1);
      onDone();
    } catch (e) {
      notify(e.message, "critical");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="promo-form" onSubmit={save}>
      {!starsOnly && (
        <div className="chips" role="radiogroup" aria-label="Promokod turi">
          {[["price", "💸 Chegirma narxi"], ["gift", "🎁 Sovg'a obuna (bepul)"]].map(([kind, label]) => (
            <button key={kind} type="button" role="radio" aria-checked={form.kind === kind} className={`chip ${form.kind === kind ? "is-active" : ""}`} onClick={() => setForm((f) => ({ ...f, kind }))}>
              {label}
            </button>
          ))}
        </div>
      )}
      <p className="muted small">
        {form.kind === "stars"
          ? "Foydalanuvchi kodni Mini App'dagi «Yulduzlarim» sahifasiga (yoki botda /kod, yoki yordamchi akkauntga) yozadi — yulduz shu zahoti hisobiga tushadi. Har kishi bir marta ishlata oladi. Bitta odamga bermoqchi bo'lsangiz «Nechta odamga» ga 1 yozing."
          : form.kind === "gift"
          ? "Foydalanuvchi kodni yordamchi akkauntga yozadi — obuna unga shu zahoti bepul beriladi, to'lov kerak emas. Har kishi bir marta ishlata oladi. Bitta odamga bermoqchi bo'lsangiz «Nechta odamga» ga 1 yozing."
          : "Foydalanuvchi kodni yordamchi akkauntga yozadi — narx faqat unga va bitta to'lovga arzonlashadi. Har kishi bir kodni bir marta ishlata oladi; to'lovi rad etilsa, kod yana ishlaydi."}
      </p>
      <div className="promo-fields">
        <Field label="Kod * (lotin harflari, raqam)">
          <input type="text" required minLength={3} maxLength={24} value={form.code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase().replace(/\s+/g, "") }))} placeholder="YANGI2027" />
        </Field>
        <Field label="Izoh (faqat sizga ko'rinadi)">
          <input type="text" maxLength={200} value={form.note} onChange={set("note")} placeholder="Masalan: Instagram obunachilari uchun" />
        </Field>
        <Field label="Nechta odamga (bo'sh — cheklanmagan)">
          <input type="number" min="1" inputMode="numeric" value={form.maxUses} onChange={set("maxUses")} placeholder="cheklanmagan" />
        </Field>
        <Field label="Boshlanish (bo'sh — hozirdan)">
          <input type="datetime-local" value={form.startAt} onChange={set("startAt")} />
        </Field>
        <Field label="Tugash (bo'sh — muddatsiz)">
          <input type="datetime-local" value={form.endAt} min={form.startAt} onChange={set("endAt")} />
        </Field>
        {form.kind === "stars" ? (
          <Field label="Nechta yulduz (har kishiga)">
            <span className="with-unit">
              <input type="number" min="1" max="100000" required inputMode="numeric" value={form.stars} onChange={set("stars")} />
              <span className="unit">⭐</span>
            </span>
          </Field>
        ) : form.kind === "gift" ? (
          <>
            <Field label="Qaysi obuna">
              <div className="chips" role="radiogroup" aria-label="Sovg'a obunasi">
                {["pro", "max"].map((plan) => (
                  <button key={plan} type="button" role="radio" aria-checked={form.giftPlan === plan} className={`chip ${form.giftPlan === plan ? "is-active" : ""}`} onClick={() => setForm((f) => ({ ...f, giftPlan: plan }))}>
                    {PLAN_LABEL[plan]}
                  </button>
                ))}
              </div>
            </Field>
            <Field label="Necha kunga (1–366)">
              <input type="number" min="1" max="366" required inputMode="numeric" value={form.giftDays} onChange={set("giftDays")} />
            </Field>
          </>
        ) : (
          <PricePicker key={pickerKey} base={base} value={form} onChange={(v) => setForm((f) => ({ ...f, ...v }))} />
        )}
      </div>
      <div className="promo-actions">
        <Button type="submit" variant="primary" busy={busy}>
          Promokod yaratish
        </Button>
      </div>
      {made && (
        <div className="promo-actions" role="status">
          <span>
            ✅ Yaratildi: <code>{made}</code>
          </span>
          <CopyButton text={made} label="📋 Kodni nusxalash" />
        </div>
      )}
    </form>
  );
}

export function CodeRow({ code, onChanged }) {
  const notify = useToast();
  const [busy, setBusy] = useState(null);
  const [asking, setAsking] = useState(false);
  const state = CODE_STATES[code.state] ?? STATES.done;
  const cut = code.stars
    ? [`⭐ ${formatNumber(code.stars)} yulduz (har kishiga)`]
    : code.giftDays
    ? [`🎁 Sovg'a: ${code.giftDays} kun ${PLAN_LABEL[code.giftPlan] ?? PLAN_LABEL.pro}`]
    : PRICE_FIELDS.filter((p) => code.prices[p.group][p.plan] > 0).map((p) => `${p.label}: ${formatNumber(code.prices[p.group][p.plan])} so'm`);
  const when = [code.startAt > Date.now() ? `${formatDateTime(code.startAt)} dan` : null, code.endAt ? `${formatDateTime(code.endAt)} gacha` : "muddatsiz"].filter(Boolean).join(" ");
  async function run(name, action, done) {
    setBusy(name);
    try {
      await action();
      notify(done, "good");
      onChanged();
    } catch (e) {
      notify(e.message, "critical");
    } finally {
      setBusy(null);
    }
  }
  return (
    <ExpandRow
      lead={<span className="promo-icon">🎟</span>}
      title={<code>{code.code}</code>}
      sub={`${cut.join(" · ")} · ${when}`}
      side={
        <Badge tone={state.tone} icon={state.icon}>
          {state.label}
        </Badge>
      }
    >
      <div className="promo-info">
        {code.note && (
          <p>
            <b>Izoh:</b> {code.note}
          </p>
        )}
        <p>
          <b>{code.giftDays || code.stars ? "Beradi" : "Narx"}:</b> {cut.join(" · ")}
        </p>
        <p>
          <b>Faollashtirdi:</b> {formatNumber(code.activated)}
          {code.maxUses ? ` / ${formatNumber(code.maxUses)}` : ""} kishi
          {code.giftDays || code.stars ? null : (
            <>
              {" "}· <b>shu kod bilan to'ladi:</b> {formatNumber(code.paid)} kishi
            </>
          )}
        </p>
        <div className="promo-actions">
          <CopyButton text={code.code} label="📋 Kodni nusxalash" />
          {code.status === "on" ? (
            <Button busy={busy === "off"} onClick={() => run("off", () => patch(`/api/promo-codes/${code.id}`, { on: false }), "To'xtatildi — kod endi qabul qilinmaydi")}>
              ⏸ To'xtatish
            </Button>
          ) : (
            <Button busy={busy === "on"} onClick={() => run("on", () => patch(`/api/promo-codes/${code.id}`, { on: true }), "Yoqildi")}>
              ▶️ Yoqish
            </Button>
          )}
          <Button variant="danger" onClick={() => setAsking(true)}>
            🗑 O'chirish
          </Button>
        </div>
      </div>
      <ConfirmDialog
        open={asking}
        title="Promokodni o'chirasizmi?"
        confirmLabel="O'chirish"
        busy={busy === "del"}
        onCancel={() => setAsking(false)}
        onConfirm={() => run("del", () => del(`/api/promo-codes/${code.id}`), "O'chirildi").then(() => setAsking(false))}
      >
        <p>«{code.code}» endi qabul qilinmaydi; uni faollashtirib, hali to'lamaganlar odatdagi narxda to'laydi. Qabul qilingan to'lovlar o'zgarmaydi.</p>
      </ConfirmDialog>
    </ExpandRow>
  );
}

function PromoRow({ promo, onEdit, onChanged }) {
  const notify = useToast();
  const [busy, setBusy] = useState(null);
  const [asking, setAsking] = useState(false);
  const kind = kindOf(promo.kind);
  const state = STATES[promo.state] ?? STATES.done;
  const audience = AUDIENCES.find((a) => a.id === promo.audience)?.label ?? "Hammaga";

  async function run(name, action, done) {
    setBusy(name);
    try {
      const result = await action();
      if (done) notify(typeof done === "function" ? done(result) : done, "good");
      onChanged();
    } catch (e) {
      notify(e.message, "critical");
    } finally {
      setBusy(null);
    }
  }
  const cut = promo.prices ? PRICE_FIELDS.filter((p) => promo.prices[p.group][p.plan] > 0).map((p) => `${p.label}: ${formatNumber(promo.prices[p.group][p.plan])} so'm`) : [];
  const when = promo.endAt ? `${formatDateTime(promo.startAt)} → ${formatDateTime(promo.endAt)}` : formatDateTime(promo.startAt);

  return (
    <ExpandRow
      lead={<span className="promo-icon">{kind.icon}</span>}
      title={promo.title}
      sub={`${kind.label} · ${when}`}
      side={
        <Badge tone={state.tone} icon={state.icon}>
          {state.label}
        </Badge>
      }
    >
      <div className="promo-grid">
        <div className="promo-info">
          <p>
            <b>Kimga:</b> {audience} ({promo.onlyNew ? "faqat yangi — raqamini boshlanishdan keyin ulashganlar" : "raqamini ulashganlar"})
          </p>
          {promo.kind === "gift" && (
            <p>
              <b>Sovg'a:</b> {promo.giftDays} kun {PLAN_LABEL[promo.giftPlan] ?? PLAN_LABEL.pro}
            </p>
          )}
          {cut.length > 0 && (
            <p>
              <b>Chegirmali narx:</b> {cut.join(" · ")}
            </p>
          )}
          <p>
            <b>Yuborildi:</b> {formatNumber(promo.sent)} kishiga
            {promo.failed > 0 && ` · ${formatNumber(promo.failed)} kishiga yetmadi (botni bloklagan)`}
            {promo.waiting > 0 && ` · ${formatNumber(promo.waiting)} kishi ${promo.state === "wait" ? "oladi" : "navbatda"}`}
          </p>
          <div className="promo-actions">
            <Button busy={busy === "test"} onClick={() => run("test", () => post(`/api/promos/${promo.id}/test`), (r) => (r.admins ? `Sinov nusxasi ${r.admins} ta adminga 30 soniya ichida keladi` : "Admin yo'q — avval o'zingizni «Foydalanuvchilar»da admin qiling"))}>
              🧪 O'zimga sinab yuborish
            </Button>
            {promo.state === "wait" && <Button onClick={() => onEdit(promo)}>✏️ Tahrirlash</Button>}
            {(promo.state === "wait" || promo.state === "run") && (
              <Button busy={busy === "off"} onClick={() => run("off", () => patch(`/api/promos/${promo.id}`, { on: false }), "To'xtatildi")}>
                ⏸ To'xtatish
              </Button>
            )}
            {promo.state === "off" && (
              <Button busy={busy === "on"} onClick={() => run("on", () => patch(`/api/promos/${promo.id}`, { on: true }), "Davom ettirildi")}>
                ▶️ Davom ettirish
              </Button>
            )}
            <Button variant="danger" onClick={() => setAsking(true)}>
              🗑 O'chirish
            </Button>
          </div>
        </div>
        <Preview title={promo.title} text={promo.text} image={promo.image ? `/api/promos/${promo.id}/image?v=${promo.image}` : null} gift={promo.kind === "gift" ? promo.giftPlan : null} />
      </div>
      <ConfirmDialog
        open={asking}
        title="Aksiyani o'chirasizmi?"
        confirmLabel="O'chirish"
        busy={busy === "del"}
        onCancel={() => setAsking(false)}
        onConfirm={() => run("del", () => del(`/api/promos/${promo.id}`), "O'chirildi").then(() => setAsking(false))}
      >
        <p>
          «{promo.title}» ro'yxatdan o'chadi. {promo.kind === "discount" && promo.state === "run" ? "Chegirma narxi darhol odatdagiga qaytadi. " : ""}
          Yuborilgan xabarlar va berilgan sovg'alar qoladi.
        </p>
      </ConfirmDialog>
    </ExpandRow>
  );
}

export function PromosPage() {
  useTitle("Chegirmalar");
  const state = useApi(() => get("/api/promos"), [], { live: ["promos"], liveGapMs: 2000 });
  const [editing, setEditing] = useState(null);
  const [formKey, setFormKey] = useState(0);
  const finish = () => {
    setEditing(null);
    setFormKey((k) => k + 1); // forma tozalanadi
    state.reload();
  };

  return (
    <>
      <PageHeader title="Chegirmalar va aksiyalar" subtitle="Belgilangan kuni bot o'zi yuboradigan xabar, sovg'a obuna, vaqtinchalik chegirma narxi va promokodlar" />
      <Async state={state}>
        {(data) => (
          <div className="stack">
            <Card title={`Aksiyalar (${data.items.length})`}>
              {data.items.length === 0 ? (
                <Empty title="Hali aksiya yo'q">Yuqoridagi formadan birinchisini rejalashtiring.</Empty>
              ) : (
                <ul className="rows">
                  {data.items.map((promo) => (
                    <PromoRow
                      key={promo.id}
                      promo={promo}
                      onChanged={state.reload}
                      onEdit={(p) => {
                        setEditing(p);
                        window.scrollTo({ top: 0, behavior: "smooth" });
                      }}
                    />
                  ))}
                </ul>
              )}
            </Card>
            <Card title={editing ? `✏️ Tahrirlash: ${editing.title}` : "➕ Yangi aksiya"}>
              <PromoForm key={`${formKey}:${editing?.id ?? "new"}`} editing={editing} base={data.base} onDone={finish} onCancel={finish} />
            </Card>
            <Card title={`🎟 Promokodlar (${(data.codes ?? []).filter((c) => !c.stars).length})`}>
              <CodeForm base={data.base} onDone={state.reload} />
              <p className="muted small">Yulduz beradigan promokodlar — «Yulduzlar» sahifasida.</p>
              {(data.codes ?? []).filter((c) => !c.stars).length > 0 && (
                <ul className="rows">
                  {(data.codes ?? []).filter((c) => !c.stars).map((code) => (
                    <CodeRow key={code.id} code={code} onChanged={state.reload} />
                  ))}
                </ul>
              )}
            </Card>
          </div>
        )}
      </Async>
    </>
  );
}

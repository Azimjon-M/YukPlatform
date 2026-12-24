// Haydovchilar (2026-11-27): Telegram Desktop / Web uslubidagi ikki ustunli ko'rinish (chapda — qidiruv, bo'limlar va
// foydalanuvchilar ro'yxati; o'ngda — tanlangan foydalanuvchi profili, Admin / Obuna / Ban (sababi bilan) boshqaruvi,
// olgan yuklari, sozlamalari va tarixi). Tor ekranda (telefonda) Telegram'dagidek ro'yxatdan profilga o'tiladi («← Orqaga»).
import { useEffect, useId, useRef, useState } from "react";
import { BLOCKED_TEXT, PLANS, PLAN_IDS, banText, formatContactPhone } from "@yuk/shared";
import { get, patch } from "../api.js";
import {
  DRIVER_FILTERS,
  activityView,
  avatarTone,
  deliveriesView,
  driverLine,
  driverMatches,
  driverPill,
  driverShown,
  isRegistered,
  formatDateTime,
  formatNumber,
  initials,
  isProDriver,
} from "../format.js";
import { useApi, useNow, usePaged } from "../hooks.js";
import { usePathname } from "../navigation.jsx";
import { childFor } from "../router.js";
import { Async, Avatar, Badge, Button, ConfirmDialog, Empty, PageHeader, PagedPager, TimeAgo, avatarUrl, useTitle, useToast } from "../ui.jsx";
import { DriverDetails, OpenWebButton } from "./DriverDetails.jsx";

const BAN_BY = { id: "Telegram ID", username: "username", phone: "telefon raqami" };
const BAN_PRESETS = [
  "To'lov tushmagan / soxta chek",
  "Qoidabuzarlik / spam",
  "Noto'g'ri yoki yolg'on e'lon",
  "Boshqa foydalanuvchilarga noqulaylik",
];
const PLAN_DURATIONS = [
  { days: 7, label: "7 kun" },
  { days: 30, label: "30 kun" },
  { days: 90, label: "90 kun" },
  { days: 365, label: "1 yil" },
  { days: 0, label: "Muddatsiz" },
];
const PLAN_NOTES = {
  free: "Ochiq guruhlarning matnli e'lonlari, 30 tagacha guruh",
  pro: "Ovozli e'lonlar va o'z yopiq guruhlari, 100 tagacha guruh",
  max: "Hamma yopiq guruhlar, 300 tagacha guruh, e'lon birinchi bo'lib",
};

// Umumiy Telegram uslubidagi modal oyna (Esc va orqa fon bosilganda yopiladi)
function Modal({ open, title, busy = false, onClose, children }) {
  const ref = useRef(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);
  const close = () => !busy && onClose();
  return (
    <dialog
      ref={ref}
      className="modal tg-modal"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => e.target === ref.current && close()}
    >
      {open && (
        <div className="modal-body">
          <div className="tg-modal-head">
            <h2 id={titleId} className="modal-title">
              {title}
            </h2>
            <button type="button" className="tg-icon-close" onClick={close} disabled={busy} aria-label="Yopish">
              ✕
            </button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}

// «⭐ Obuna berish» oynasi: Free / Pro / Max tanlash va muddati (7 / 30 / 90 / 365 kun / muddatsiz)
function PlanModal({ open, driver, onClose, onSaved }) {
  const notify = useToast();
  const [plan, setPlan] = useState("free");
  const [days, setDays] = useState(30);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || !driver) return;
    const current = PLANS[driver.plan] ? driver.plan : "free";
    setPlan(current);
    setDays(current === "free" ? 30 : driver.planUntil ? 30 : 0);
  }, [open, driver]);

  if (!driver) return null;
  const name = driver.name || (driver.username ? `@${driver.username}` : `id ${driver.chatId}`);

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const span = plan === "free" ? 0 : Number(days) || 0;
      await patch(`/api/drivers/${driver.chatId}`, { plan, days: span });
      const label = [PLANS[plan]?.icon, PLANS[plan]?.name ?? plan].filter(Boolean).join(" ");
      notify(`${name}: ${label}${plan !== "free" ? (span ? ` (${span} kunga)` : " (muddatsiz)") : ""}`);
      onClose();
      onSaved();
    } catch (err) {
      notify(err.message, "critical");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} title="Obuna berish" busy={busy} onClose={onClose}>
      <form className="tg-modal-form" onSubmit={save}>
        <div className="tg-modal-user">
          <Avatar src={avatarUrl("user", driver.chatId)} text={initials(driver)} tone={avatarTone(driver.chatId)} className="avatar-sm" />
          <div>
            <strong>{name}</strong>
            <div className="muted small">
              Hozirgi obuna: {[PLANS[driver.plan]?.icon, PLANS[driver.plan]?.name ?? "Free"].filter(Boolean).join(" ")}
              {driver.plan !== "free" && (driver.planUntil ? ` (${formatDateTime(driver.planUntil)} gacha)` : " (muddatsiz)")}
            </div>
          </div>
        </div>
        <div className="tg-plan-grid" role="radiogroup" aria-label="Obuna turi">
          {PLAN_IDS.map((id) => {
            const p = PLANS[id];
            const active = plan === id;
            return (
              <button key={id} type="button" role="radio" aria-checked={active} className={`tg-plan-option ${active ? "is-active" : ""}`} onClick={() => setPlan(id)} disabled={busy}>
                <span className="tg-plan-title">
                  {p.icon || "🆓"} {p.name}
                </span>
                <span className="tg-plan-desc">{PLAN_NOTES[id]}</span>
              </button>
            );
          })}
        </div>
        {plan !== "free" && (
          <div className="tg-duration-block">
            <span className="field-label">Amal qilish muddati</span>
            <div className="tg-duration-chips">
              {PLAN_DURATIONS.map((d) => (
                <button key={d.days} type="button" className={`chip ${days === d.days ? "is-active" : ""}`} onClick={() => setDays(d.days)} disabled={busy}>
                  {d.label}
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="modal-actions">
          <Button onClick={onClose} disabled={busy}>
            Bekor qilish
          </Button>
          <Button type="submit" variant="primary" busy={busy}>
            Saqlash
          </Button>
        </div>
      </form>
    </Modal>
  );
}

// «🚫 Ban qilish» oynasi: sabab (tavfsif) kiritiladi — foydalanuvchiga botda darhol va har kirganda ko'rsatiladi
function BanModal({ open, driver, onClose, onSaved }) {
  const notify = useToast();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || !driver) return;
    setReason(driver.banned?.reason ?? "");
  }, [open, driver]);

  if (!driver) return null;
  const editing = driver.banned != null;
  const name = driver.name || (driver.username ? `@${driver.username}` : `id ${driver.chatId}`);
  const keys = [
    `ID ${driver.chatId}`,
    driver.username ? `@${driver.username}` : null,
    driver.phone ? formatContactPhone(driver.phone) : null,
  ].filter(Boolean);
  const cleanReason = reason.trim();

  async function submit(e) {
    e.preventDefault();
    if (!cleanReason) return;
    setBusy(true);
    try {
      await patch(`/api/drivers/${driver.chatId}`, { blocked: true, reason: cleanReason });
      notify(editing ? `${name}: ban sababi yangilandi` : `${name} bloklandi — botda xabar yuborildi`);
      onClose();
      onSaved();
    } catch (err) {
      notify(err.message, "critical");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} title={editing ? "Ban sababini tahrirlash" : "Foydalanuvchini bloklash (Ban)"} busy={busy} onClose={onClose}>
      <form className="tg-modal-form" onSubmit={submit}>
        <div className="tg-modal-user">
          <Avatar src={avatarUrl("user", driver.chatId)} text={initials(driver)} tone={avatarTone(driver.chatId)} className="avatar-sm" />
          <div>
            <strong>{name}</strong>
            <div className="muted small">Bloklanadi: {keys.join(" · ")}</div>
          </div>
        </div>
        <div className="tg-duration-block">
          <span className="field-label">Tez tanlash</span>
          <div className="tg-duration-chips">
            {BAN_PRESETS.map((preset) => (
              <button key={preset} type="button" className={`chip ${cleanReason === preset ? "is-active" : ""}`} onClick={() => setReason(preset)} disabled={busy}>
                {preset}
              </button>
            ))}
          </div>
        </div>
        <label className="field tg-ban-field">
          <span className="field-label">Ban qilish tavsifi (sababi) *</span>
          <textarea
            rows={3}
            maxLength={500}
            required
            autoFocus
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Masalan: Soxta to'lov cheki yuborgani uchun..."
            disabled={busy}
          />
          <span className="muted small">{cleanReason.length}/500 · Bot va ilovaga har kirganda shu sabab chiqadi.</span>
        </label>
        <div className="tg-ban-preview">
          <span className="tg-ban-preview-label">Foydalanuvchiga ko'rinadigan xabar:</span>
          <div className="tg-ban-preview-msg">⛔ {banText(cleanReason || "…")}</div>
        </div>
        <div className="modal-actions">
          <Button onClick={onClose} disabled={busy}>
            Bekor qilish
          </Button>
          <Button type="submit" variant="danger" busy={busy} disabled={!cleanReason}>
            {editing ? "Sababni saqlash" : "🚫 Ha, Ban qilish"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

// Olgan yuklari: bugun / jami, oxirgisi (yo'nalishi bilan), yetmagan bo'lsa — sababi
function Deliveries({ driver, now }) {
  const d = deliveriesView(driver);
  if (!d.total && !d.failed && !d.raw.total) return <span className="muted small">Hali {d.noun} olmagan</span>;
  return (
    <div className="tg-deliveries">
      {(d.total > 0 || d.failed > 0) && (
        <div>
          Bugun <strong>{formatNumber(d.today)}</strong> · jami {formatNumber(d.total)}
          {d.called > 0 && (
            <span className="muted" title="Shuncha yukda «📞 Telefon qilish» tugmasini bosgan">
              {" "}
              · 📞 {formatNumber(d.called)}
            </span>
          )}
        </div>
      )}
      {d.raw.total > 0 && (
        <div title="«⚡ Tezkor» / «📌 Mening guruhlarim»: AI'siz, e'lonning asl matni bilan darhol yuborilganlar">
          ⚡ Asl matn: bugun <strong>{formatNumber(d.raw.today)}</strong> · jami {formatNumber(d.raw.total)}
          {d.raw.called > 0 && <span className="muted"> · 📞 {formatNumber(d.raw.called)}</span>}
        </div>
      )}
      {d.lastAt != null && (
        <div className="muted small">
          Oxirgisi <TimeAgo ts={d.lastAt} now={now} />
          {d.lastRoute && `: ${d.lastRoute}`}
        </div>
      )}
      {d.failed > 0 && (
        <div className={`small ${d.failing ? "text-critical" : "muted"}`} title={driver.deliveries?.lastError ?? undefined}>
          ⚠ {formatNumber(d.failed)} tasi yetmadi{d.error && ` — ${d.error}`}
          {d.failing && d.errorAt != null && (
            <>
              {" "}
              (<TimeAgo ts={d.errorAt} now={now} />)
            </>
          )}
        </div>
      )}
    </div>
  );
}

// Chap ro'yxatdagi bitta foydalanuvchi (Telegram chat ro'yxati qatori)
function TelegramDriverRow({ driver, selected, onSelect, now, idleSince }) {
  const shown = driverShown(driver);
  const pill = driverPill(driver, idleSince, now);
  const activity = activityView(driver, now);
  const todayCount = (driver.deliveries?.today ?? 0) + (driver.deliveries?.raw?.today ?? 0);
  const sub = driver.banned
    ? `🚫 ${driver.banned.reason || "Bloklangan"}`
    : driverLine(driver);

  return (
    <li className={["tg-item", selected ? "is-selected" : "", shown.deleted ? "is-deleted" : "", driver.banned ? "is-banned" : ""].filter(Boolean).join(" ")}>
      <button type="button" className="tg-row" onClick={onSelect} aria-current={selected ? "true" : undefined}>
        <Avatar
          src={avatarUrl("user", driver.chatId)}
          text={initials(driver)}
          online={activity.online}
          tone={avatarTone(driver.chatId)}
          className="tg-avatar"
        />
        <span className="tg-row-main">
          <span className="tg-row-top">
            <strong className="tg-row-name">{driver.name || "Ismsiz"}</strong>
            {isProDriver(driver) && (
              <span className={`pro-mark ${driver.plan === "max" ? "is-max" : ""}`}>
                {driver.plan === "max" ? "MAX" : "PRO"}
              </span>
            )}
            {driver.isAdmin && <span className="admin-mark">admin</span>}
            {driver.banned && <span className="ban-mark">BAN</span>}
          </span>
          <span className={`tg-row-sub ${driver.banned ? "is-ban" : ""}`}>{sub}</span>
        </span>
        <span className="tg-row-side">
          <span className={`tg-row-time ${activity.online ? "is-online" : ""}`}>
            {activity.online ? "online" : <TimeAgo ts={activity.at} now={now} />}
          </span>
          <span className="tg-row-meta">
            <span className={`tg-status-pill tone-${pill.tone}`} title={pill.label}>
              {pill.icon} {pill.label}
            </span>
            {todayCount > 0 && (
              <span className="tg-unread" title={`Bugun ${formatNumber(todayCount)} ta yuk yuborilgan`}>
                {formatNumber(todayCount)}
              </span>
            )}
          </span>
        </span>
      </button>
    </li>
  );
}

// O'ng ustun: Telegram foydalanuvchi profili + Admin / Obuna / Bloklash boshqaruvi + Batafsil
function DriverProfile({ driver, now, idleSince, onChanged, onPurged, onBack }) {
  const notify = useToast();
  const [adminBusy, setAdminBusy] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  const [banOpen, setBanOpen] = useState(false);
  const [unbanOpen, setUnbanOpen] = useState(false);
  const [unbanBusy, setUnbanBusy] = useState(false);

  const shown = driverShown(driver);
  const activity = activityView(driver, now);
  const pill = driverPill(driver, idleSince, now);
  const name = driver.name || (driver.username ? `@${driver.username}` : `id ${driver.chatId}`);
  const ban = driver.banned;
  const otherBan = ban && ban.chatId != null && ban.chatId !== driver.chatId;
  const banKey = ban?.by === "username" ? `@${ban.value}` : ban?.by === "phone" ? formatContactPhone(ban.value) : null;

  async function toggleAdmin() {
    const next = !driver.isAdmin;
    setAdminBusy(true);
    try {
      await patch(`/api/drivers/${driver.chatId}`, { isAdmin: next });
      notify(next ? `${name} admin qilindi — botda «🛠 Boshqaruv» chiqadi` : `${name} dan admin huquqi olindi`);
      onChanged();
    } catch (e) {
      notify(e.message, "critical");
    } finally {
      setAdminBusy(false);
    }
  }

  async function confirmUnban() {
    setUnbanBusy(true);
    try {
      await patch(`/api/drivers/${driver.chatId}`, { blocked: false });
      notify(`${name} blokdan chiqarildi — bot va ilovadan yana foydalana oladi`);
      setUnbanOpen(false);
      onChanged();
    } catch (e) {
      notify(e.message, "critical");
    } finally {
      setUnbanBusy(false);
    }
  }

  const planLabel = [PLANS[driver.plan]?.icon, PLANS[driver.plan]?.name ?? "Free"].filter(Boolean).join(" ");
  const planSub = driver.plan === "free" ? "Obuna berish" : driver.planUntil ? `${formatDateTime(driver.planUntil)} gacha` : "Muddatsiz";

  return (
    <div className="tg-profile">
      {/* Telefonda ro'yxatga qaytish satri */}
      <div className="tg-mobile-bar">
        <button type="button" className="tg-back-btn" onClick={onBack}>
          ← Haydovchilar
        </button>
        <span className="tg-mobile-title">{name}</span>
      </div>

      {/* Telegram profil sarlavhasi: katta avatar, ism, belgilar, oxirgi faollik */}
      <div className="tg-hero">
        <Avatar
          src={avatarUrl("user", driver.chatId)}
          text={initials(driver)}
          online={activity.online}
          tone={avatarTone(driver.chatId)}
          className="tg-hero-avatar"
        />
        <div className="tg-hero-info">
          <div className="tg-hero-title">
            <h2>{driver.name || "Ismsiz"}</h2>
            {isProDriver(driver) && (
              <span className={`pro-mark ${driver.plan === "max" ? "is-max" : ""}`}>
                {driver.plan === "max" ? "MAX" : "PRO"}
              </span>
            )}
            {driver.isAdmin && <span className="admin-mark">admin</span>}
            <Badge tone={pill.tone} icon={pill.icon}>
              {pill.label}
            </Badge>
          </div>
          <div className={`tg-hero-seen ${activity.online ? "is-online" : ""}`}>
            {activity.online ? (
              "online"
            ) : (
              <>
                oxirgi faollik: <TimeAgo ts={activity.at} now={now} />
                {activity.via ? ` · ${activity.via}` : ""}
              </>
            )}
          </div>
          <div className="tg-hero-ids small">
            {driver.username && (
              <a href={`https://t.me/${encodeURIComponent(driver.username)}`} target="_blank" rel="noopener noreferrer">
                @{driver.username}
              </a>
            )}
            <span className="muted">ID: {driver.chatId}</span>
            {shown.phone && (
              <a href={`tel:${shown.phone}`} className="phone">
                {formatContactPhone(shown.phone)}
              </a>
            )}
          </div>
        </div>
      </div>

      {/* Bloklangan (Ban) bo'lsa — sababi va boshqarish tugmalari */}
      {ban && (
        <div className="tg-ban-card" role="status">
          <div className="tg-ban-head">
            <strong>🚫 Accountingiz Ban qilingan</strong>
            <span className="muted small">
              <TimeAgo ts={ban.at} now={now} />
              {otherBan && banKey && ` · ${BAN_BY[ban.by]} bo'yicha: ${banKey}`}
            </span>
          </div>
          <p className="tg-ban-reason">
            {ban.reason ? (
              <>
                <strong>Sabab:</strong> {ban.reason}
              </>
            ) : (
              <span className="muted">Sabab ko'rsatilmagan — foydalanuvchi «{BLOCKED_TEXT}» matnini ko'radi.</span>
            )}
          </p>
          <p className="tg-ban-shown small muted">Bot va ilovada ko'rinadi: «{banText(ban)}»</p>
          <div className="tg-ban-actions">
            <Button onClick={() => setBanOpen(true)}>✏️ Sababni tahrirlash</Button>
            <Button variant="primary" onClick={() => setUnbanOpen(true)}>
              🔓 Blokdan chiqarish
            </Button>
          </div>
        </div>
      )}

      {/* Majburiy a'zolik ogohlantirishi */}
      {driver.subOk === false && (
        <div className="tg-alert-row">
          <Badge tone="critical" icon="🔒">
            Majburiy kanal/guruhga a'zo emas
          </Badge>
          {driver.subMissing?.length > 0 && <span className="muted small">{driver.subMissing.join(", ")}</span>}
        </div>
      )}

      {/* Telegram profil tugmalari qatori: Admin · Obuna · Bloklash · Web'da ochish */}
      <div className="tg-action-grid">
        {!shown.deleted && (
          <button
            type="button"
            className={`tg-action-btn ${driver.isAdmin ? "is-active" : ""}`}
            onClick={toggleAdmin}
            disabled={adminBusy || (Boolean(ban) && !driver.isAdmin)}
            title={ban && !driver.isAdmin ? "Bloklangan foydalanuvchini admin qilib bo'lmaydi" : "Mini App va botda «🛠 Boshqaruv» huquqi"}
          >
            <span className="tg-action-icon">{adminBusy ? "⏳" : "🛡"}</span>
            <strong>Admin</strong>
            <span>{driver.isAdmin ? "Yoqiq · olish" : "Berish"}</span>
          </button>
        )}
        {!shown.deleted && (
          <button
            type="button"
            className={`tg-action-btn ${isProDriver(driver) ? `is-plan-${driver.plan}` : ""}`}
            onClick={() => setPlanOpen(true)}
            title="Free, Pro yoki Max obunasini va muddatini belgilash"
          >
            <span className="tg-action-icon">{PLANS[driver.plan]?.icon || "⭐"}</span>
            <strong>{planLabel}</strong>
            <span>{planSub}</span>
          </button>
        )}
        <button
          type="button"
          className={`tg-action-btn ${ban ? "is-unban" : "is-danger"}`}
          onClick={() => (ban ? setUnbanOpen(true) : setBanOpen(true))}
          disabled={driver.isAdmin && !ban}
          title={driver.isAdmin && !ban ? "Adminni bloklab bo'lmaydi — avval admin huquqini oling" : ban ? "Blokdan chiqarish" : "Sabab bilan bloklash (Ban)"}
        >
          <span className="tg-action-icon">{ban ? "🔓" : "🚫"}</span>
          <strong>{ban ? "Blokdan ochish" : "Bloklash"}</strong>
          <span>{ban ? "Hozir Ban'da" : "Ban + tavsifi"}</span>
        </button>
        {!shown.deleted && (
          <OpenWebButton driver={driver} className="tg-action-btn tg-action-web">
            <span className="tg-action-icon">🌐</span>
            <strong>Web'da ochish</strong>
            <span>12 soatlik kirish</span>
          </OpenWebButton>
        )}
      </div>

      {/* Olgan yuklari qisqacha */}
      <div className="tg-section-card">
        <h4>📦 Olgan yuklari</h4>
        <Deliveries driver={driver} now={now} />
      </div>

      {/* Batafsil: Ma'lumot, Sozlamalar, Telegram akkauntlar, Oxirgi yuklar, Tarix, Butunlay o'chirish */}
      <DriverDetails driver={driver} now={now} onPurged={onPurged} idleSince={idleSince} hideOpenWeb />

      {/* Modallar: Obuna berish, Ban qilish (tavfsifi bilan), Blokdan chiqarish */}
      <PlanModal open={planOpen} driver={driver} onClose={() => setPlanOpen(false)} onSaved={onChanged} />
      <BanModal open={banOpen} driver={driver} onClose={() => setBanOpen(false)} onSaved={onChanged} />
      <ConfirmDialog
        open={unbanOpen}
        busy={unbanBusy}
        tone="primary"
        title="Blokdan chiqarasizmi?"
        confirmLabel="Ha, blokdan chiqarish"
        onConfirm={confirmUnban}
        onCancel={() => setUnbanOpen(false)}
      >
        <p>
          <b>{name}</b> botdan va ilovadan yana foydalana oladi, mos yuklar yana boradi (agar pauzada bo'lmasa).
        </p>
      </ConfirmDialog>
    </div>
  );
}

function Stat({ label, value, tone }) {
  return (
    <div className={`stat ${tone ? `stat-${tone}` : ""}`}>
      <span className="stat-value">{formatNumber(value)}</span>
      <span className="stat-label">{label}</span>
    </div>
  );
}

// Bo'lim «Foydalanuvchilar» (2026-12-10): o'zi — hammasi; kichik bo'limlari — faqat haydovchilar / faqat yuk beruvchilar.
// Rol driverShown() dan olinadi: hisobdan chiqqan yoki hisobini o'chirgan odam oxirgi roli bo'yicha o'z bo'limida qoladi.
const SCOPES = {
  all: { title: "Foydalanuvchilar", hint: "Botdagi haydovchilar va yuk beruvchilar", empty: "Foydalanuvchilar yo'q", emptyText: "Kimdir botga /start yozganda shu yerda paydo bo'ladi.", sent: "bugun yuk" },
  haydovchi: { title: "Haydovchilar", hint: "Yuk qidirayotgan haydovchilar", empty: "Haydovchilar yo'q", emptyText: "Haydovchi botga /start yozib, mashinasi va yo'nalishini tanlaganda shu yerda paydo bo'ladi.", sent: "bugun yuk" },
  yuk_beruvchi: { title: "Yuk beruvchilar", hint: "Yuk e'loni beradigan foydalanuvchilar", empty: "Yuk beruvchilar yo'q", emptyText: "Kimdir botda «Menda yuk bor» rolini tanlaganda shu yerda paydo bo'ladi.", sent: "bugun yuborildi" },
};

export function DriversPage() {
  const role = childFor(usePathname())?.role ?? null;
  const scope = SCOPES[role ?? "all"];
  useTitle(scope.title);
  const now = useNow(15_000);
  // live — bot bazaga yozishi bilan darhol yangilanadi; interval — SSE tunnelda to'xtab qolsa ham
  // (Cloudflare tunnel SSE'ni ba'zan ushlab qoladi) son 20 soniyada o'zi yangilanib, qotib qolmaydi.
  const state = useApi(() => get("/api/drivers"), [], { live: ["drivers"], interval: 20_000 });
  const [selectedId, setSelectedId] = useState(null);
  const [mobileDetail, setMobileDetail] = useState(false);
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");

  const everyone = state.data?.items ?? [];
  const items = role ? everyone.filter((d) => driverShown(d).role === role) : everyone;
  const registered = items.filter(isRegistered);
  const shippers = registered.filter((d) => d.role === "yuk_beruvchi");
  const sentToday = items.reduce((sum, d) => sum + (d.deliveries?.today ?? 0) + (d.deliveries?.raw?.today ?? 0), 0);
  const counts = Object.fromEntries(DRIVER_FILTERS.map((f) => [f.id, items.filter((d) => f.test(d, now)).length]));
  const current = DRIVER_FILTERS.find((f) => f.id === filter) ?? DRIVER_FILTERS[0];
  const shown = items.filter((d) => current.test(d, now) && driverMatches(d, query));
  const paged = usePaged(shown, `${role}|${filter}|${query}`, 30);

  // Tanlangan foydalanuvchi joriy ro'yxatda bo'lsa o'shani, aks holda desktopda filtrdagi birinchisini ko'rsatamiz
  const activeDriver = shown.find((d) => d.chatId === selectedId) ?? shown[0] ?? null;
  const mobileOpen = Boolean(mobileDetail && selectedId != null && activeDriver?.chatId === selectedId);

  return (
    <>
      <PageHeader
        title={scope.title}
        subtitle={
          !state.data
            ? scope.hint
            : role
              ? `${formatNumber(registered.length)} ro'yxatdan o'tgan · ${formatNumber(items.length - registered.length)} ro'yxatsiz yoki chiqqan`
              : `${formatNumber(registered.length - shippers.length)} haydovchi · ${formatNumber(shippers.length)} yuk beruvchi · ${formatNumber(items.length - registered.length)} ro'yxatsiz`
        }
        actions={
          <Button onClick={state.reload} busy={state.loading && state.data != null}>
            Yangilash
          </Button>
        }
      />
      <Async state={state}>
        {(data) =>
          items.length === 0 ? (
            <Empty title={scope.empty}>{scope.emptyText}</Empty>
          ) : (
            <div className="stack">
              <div className="stats">
                <Stat label="jami" value={items.length} />
                <Stat label="faol" value={counts.active} tone={counts.active ? "good" : null} />
                <Stat label="onlayn" value={counts.online} tone={counts.online ? "good" : null} />
                <Stat label={scope.sent} value={sentToday} />
              </div>

              <div className={`tg-shell ${mobileOpen ? "is-detail-open" : ""}`}>
                {/* Chap panel: Telegram qidiruv + papka tablar + foydalanuvchilar ro'yxati */}
                <section className="tg-list-pane" aria-label="Foydalanuvchilar ro'yxati">
                  <div className="tg-list-head">
                    <div className="tg-search-wrap">
                      <input
                        type="search"
                        className="search tg-search"
                        placeholder="Qidirish: ism, @username, raqam, ID"
                        aria-label="Foydalanuvchini qidirish"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                      />
                      {query && (
                        <button type="button" className="tg-search-clear" onClick={() => setQuery("")} aria-label="Qidiruvni tozalash">
                          ✕
                        </button>
                      )}
                    </div>
                    <div className="tg-tabs" role="tablist" aria-label="Filtr">
                      {DRIVER_FILTERS.map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          role="tab"
                          aria-selected={f.id === filter}
                          className={`tg-tab ${f.id === filter ? "is-active" : ""}`}
                          onClick={() => setFilter(f.id)}
                        >
                          <span>{f.label}</span>
                          <span className="tg-tab-count">{formatNumber(counts[f.id])}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {shown.length === 0 ? (
                    <div className="tg-empty-list">
                      <Empty title="Hech kim topilmadi">Boshqa filtrni tanlang yoki qidiruvni o'zgartiring.</Empty>
                    </div>
                  ) : (
                    <>
                      <div className="tg-list-meta muted small" ref={paged.ref}>
                        {formatNumber(shown.length)} ta foydalanuvchi
                      </div>
                      <ul className="tg-list">
                        {paged.items.map((d) => (
                          <TelegramDriverRow
                            key={d.chatId}
                            driver={d}
                            selected={activeDriver?.chatId === d.chatId}
                            onSelect={() => {
                              setSelectedId(d.chatId);
                              setMobileDetail(true);
                            }}
                            now={now}
                            idleSince={data.idleSince}
                          />
                        ))}
                      </ul>
                      <div className="tg-pager-wrap">
                        <PagedPager paged={paged} />
                      </div>
                    </>
                  )}
                </section>

                {/* O'ng panel: tanlangan foydalanuvchining Telegram profili */}
                <section className="tg-detail-pane" aria-label="Foydalanuvchi profili">
                  {activeDriver ? (
                    <DriverProfile
                      key={activeDriver.chatId}
                      driver={activeDriver}
                      now={now}
                      idleSince={data.idleSince}
                      onChanged={state.reload}
                      onPurged={() => {
                        setSelectedId(null);
                        setMobileDetail(false);
                        state.reload();
                      }}
                      onBack={() => setMobileDetail(false)}
                    />
                  ) : (
                    <div className="tg-empty-detail">
                      <Empty title="Foydalanuvchi tanlanmagan">Ro'yxatdan foydalanuvchini tanlang.</Empty>
                    </div>
                  )}
                </section>
              </div>
            </div>
          )
        }
      </Async>
    </>
  );
}

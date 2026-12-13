// Sozlamalar eng tepasida («🔄 Rol» ustida): «⭐ Obuna» — joriy tarif, muddati, imkoniyatlari, obuna olish va batafsil (sayt).
import { PLANS, maxFeedSources, planOf } from "@yuk/shared";
import { PLANS_SITE_URL, buyUrl, formatPlanUntil } from "./feedGroups.js";
import { openExternal, openLink } from "./telegram.js";
import { Section } from "./ui.jsx";

const PLAN_SUMMARY = {
  free: "Ochiq guruhlardagi matnli e'lonlar · 30 ta guruh · yuk berish: kuniga 10 ta (tashqi guruhlarga 2 daq keyin).",
  pro: "Ovozli e'lonlar + o'z yopiq guruhlaringiz · 100 ta guruh (~20 s) · yuk berish: kuniga 30 ta, 20 ta guruhga 30 s da tarqatish.",
  max: "Hamma ochiq va yopiq guruhlar · 300 ta guruh (10 s ichida) · yuk berish: kuniga 100 ta, barcha/tanlangan guruhlarga darhol.",
};

export function PlanCard({ me }) {
  const plan = planOf(me);
  const meta = PLANS[plan];
  const paid = plan !== "free";
  const untilText = paid ? formatPlanUntil(me?.planUntil) : null;
  const maxSources = me?.maxSources ?? maxFeedSources(me);
  const nextPlan = plan === "pro" ? "max" : "pro";
  const nextUrl = buyUrl(nextPlan);
  const renewUrl = buyUrl(plan);
  const hasExpiry = typeof me?.planUntil === "number" && me.planUntil > 0;

  return (
    <Section
      id="obuna"
      title="⭐ Obuna"
      action={
        <a
          className="section-info"
          href={PLANS_SITE_URL}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Obunalar haqida batafsil — saytda"
          title="Batafsil — saytda"
          onClick={(e) => openLink(PLANS_SITE_URL, e)}
        >
          ℹ️ Batafsil
        </a>
      }
    >
      <div className={`plan-box${paid ? " is-paid" : ""}`}>
        <div className="plan-row">
          <strong className="plan-name">
            {meta.icon ? `${meta.icon} ` : ""}
            {meta.name}
          </strong>
          {paid ? (
            <span className="plan-badge">{untilText ?? "Faol"}</span>
          ) : (
            <span className="plan-badge is-free">Bepul</span>
          )}
        </div>
        <p className="hint">{PLAN_SUMMARY[plan]}</p>
        {paid && <p className="hint">Guruh tanlash limiti: {maxSources} ta · 24/7 yordamchi.</p>}
        {/* Navbatdagi obuna (2026-12-13): kattasi tugagach kichigi qolgan kunlari bilan davom etadi */}
        {paid && me?.planNext && (
          <p className="hint">
            ⏭ Keyin: <b>{PLANS[me.planNext.plan]?.icon ?? ""} {PLANS[me.planNext.plan]?.name ?? me.planNext.plan}</b>
            {me.planNext.until ? ` — ${formatPlanUntil(me.planNext.until) ?? ""}` : " — muddatsiz"}. Hozirgi obuna tugagach o'zi boshlanadi.
          </p>
        )}
      </div>

      {plan === "free" && (
        <>
          <div className="account-actions">
            <a
              className="secondary plan-action"
              href={nextUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => openLink(nextUrl, e)}
            >
              ⭐ Obuna olish
            </a>
          </div>
          <p className="hint">
            Pro — ovozli e'lonlar va o'z yopiq guruhlaringiz; Max — hamma yopiq guruhlar.{" "}
            <button type="button" className="link-inline" onClick={() => openExternal(PLANS_SITE_URL)}>
              Narxlar va shartlar saytda →
            </button>
          </p>
        </>
      )}

      {plan === "pro" && (
        <div className="account-actions">
          <a
            className="secondary plan-action"
            href={nextUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => openLink(nextUrl, e)}
          >
            💎 Max'ga o'tish
          </a>
          {hasExpiry && (
            <a
              className="secondary plan-action"
              href={renewUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => openLink(renewUrl, e)}
            >
              🔄 Uzaytirish
            </a>
          )}
        </div>
      )}

      {plan === "max" && hasExpiry && (
        <div className="account-actions">
          <a
            className="secondary plan-action"
            href={renewUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => openLink(renewUrl, e)}
          >
            🔄 Obunani uzaytirish
          </a>
        </div>
      )}
    </Section>
  );
}

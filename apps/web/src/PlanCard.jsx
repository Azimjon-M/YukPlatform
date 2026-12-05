// Sozlamalar eng tepasida («🔄 Rol» ustida): «⭐ Obuna» — joriy tarif, muddati, imkoniyatlari, obuna olish va batafsil (sayt).
import { PLANS, maxFeedSources, planOf } from "@yuk/shared";
import { PLANS_SITE_URL, buyUrl, formatPlanUntil } from "./feedGroups.js";
import { openExternal, openLink } from "./telegram.js";
import { Section } from "./ui.jsx";

const PLAN_SUMMARY = {
  free: "Ochiq guruhlardagi matnli e'lonlar · 30 tagacha guruh tanlash · e'lon ~30 soniyada.",
  pro: "Ovozli e'lonlar + o'z Telegram akkauntingizdagi yopiq guruhlar · 100 tagacha guruh · e'lon ~20 soniyada (Free'dan 10 soniya oldin).",
  max: "Barcha ochiq va yopiq guruhlar · ovozli e'lonlar · 300 tagacha guruh · e'lon birinchi bo'lib sizda (odatda 10 soniya ichida).",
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

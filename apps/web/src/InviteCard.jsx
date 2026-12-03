// Sozlamalarda «🎁 Do'stlarni taklif qilish» (2026-12-03): shaxsiy havola, hisob va mukofot shartlari (/pub/me/invite;
// hisob-kitob serverda — @yuk/store referrals.js). Havola bot orqali ishlaydi: t.me/<bot>?start=ref_…
// Dastur o'chirilgan yoki server eski bo'lsa — bo'lim ko'rinmaydi.
import { useEffect, useState } from "react";
import { getInvite } from "./api.js";
import { openLink } from "./telegram.js";
import { Section } from "./ui.jsx";

const SHARE_TEXT = "Yuk Ekspert — yuk e'lonlari bir joyda, sizga mosini o'zi yuboradi. Shu havola orqali kiring 👇";

export function InviteCard() {
  const [invite, setInvite] = useState(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let alive = true;
    getInvite()
      .then((data) => alive && setInvite(data))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  if (!invite?.enabled || !invite.link) return null;
  const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(invite.link)}&text=${encodeURIComponent(SHARE_TEXT)}`;
  async function copy() {
    try {
      await navigator.clipboard.writeText(invite.link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* nusxa olinmadi — havola ekranda turibdi, qo'lda belgilab olsa bo'ladi */
    }
  }
  return (
    <Section
      id="taklif"
      title="🎁 Do'stlarni taklif qiling"
      hint={`Har ${invite.per} ta do'stingiz botga birinchi marta kirib, kanal va guruhimizga a'zo bo'lsa — sizga ${invite.days} kun Pro bepul.${invite.buyDays > 0 ? ` Do'stingiz obuna sotib olsa — yana ${invite.buyDays} kun (har do'st uchun bir marta).` : ""}`}
    >
      <div className="plan-box">
        <p className="hint" style={{ wordBreak: "break-all", userSelect: "all" }}>
          {invite.link}
        </p>
        <p className="hint">
          👥 Kirganlar: <b>{invite.invited}</b> · a'zo bo'lganlar: <b>{invite.joined}</b>
          {invite.earnedDays > 0 && (
            <>
              {" "}
              · olganingiz: <b>{invite.earnedDays} kun</b>
            </>
          )}
        </p>
        <p className="hint">{invite.waiting ? "⏳ Mukofotingiz navbatda — tez orada beriladi." : `🎯 Keyingi mukofotgacha: yana ${invite.left} ta do'st`}</p>
      </div>
      <div className="account-actions">
        <a className="secondary plan-action" href={shareUrl} target="_blank" rel="noopener noreferrer" onClick={(e) => openLink(shareUrl, e)}>
          📤 Do'stlarga yuborish
        </a>
        <button type="button" className="secondary plan-action" onClick={copy}>
          {copied ? "✅ Nusxa olindi" : "📋 Nusxa olish"}
        </button>
      </div>
    </Section>
  );
}

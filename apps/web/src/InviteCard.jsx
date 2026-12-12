// Sozlamalarda «🎁 Do'stlarni taklif qilish» (2026-12-03): shaxsiy havola, hisob va mukofot shartlari (/pub/me/invite;
// hisob-kitob serverda — @yuk/store referrals.js). Havola bot orqali ishlaydi: t.me/<bot>?start=ref_…
// Dastur o'chirilgan yoki server eski bo'lsa — bo'lim ko'rinmaydi.
import { useEffect, useState } from "react";
import { getInvite } from "./api.js";
import { openLink } from "./telegram.js";
import { inviteHint } from "./stars.js";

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
  if (!invite) return null;
  if (!invite.enabled || !invite.link) return <p className="hint">Do'stlarni taklif qilish hozircha yoqilmagan.</p>;
  const stars = invite.mode === "stars";
  // Do'stga boradigan matnda ham shart aytiladi — u nima qilishi kerakligini bilsin
  const shareText = invite.needPhone ? `${SHARE_TEXT}\n\nKirgach: kanal va guruhimizga a'zo bo'ling va «📱 Raqam ulashish» ni bosing.` : SHARE_TEXT;
  const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(invite.link)}&text=${encodeURIComponent(shareText)}`;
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
    <div id="taklif">
      <p className="star-sub">🎁 Do'stingizni taklif qiling</p>
      <p className="hint">{inviteHint(invite)}</p>
      {/* Xavfsizlik sharti alohida va ko'zga tashlanadigan qatorda (Azimjon, 2026-12-12: «do'st kontakt jo'natishini ham
          ogohlantir — kontakt jo'natishi shart») */}
      {invite.needPhone && (
        <p className="hint invite-warn">
          ⚠️ <b>Muhim:</b> do'stingiz botda <b>telefon raqamini (kontaktini) ham ulashishi shart</b>. Ulashmaguncha u hisobga olinmaydi va yulduzcha berilmaydi.
        </p>
      )}
      {/* Havola — alohida, bir qatorda (sig'masa «…»); tugmalar qisqa: bir qatorga sig'adi (Azimjon, 2026-12-12) */}
      <p className="invite-link" title={invite.link}>
        {invite.link}
      </p>
      {/* Hisob — havola ostida bir qator oddiy yozuv, kataklarsiz (Azimjon, 2026-12-12) */}
      <p className="invite-stats">
        Kirganlar: <b>{invite.invited}</b> · A'zo bo'lganlar: <b>{invite.joined}</b>
        {!stars && invite.earnedDays > 0 && (
          <>
            {" "}· Olingan kun: <b>{invite.earnedDays}</b>
          </>
        )}
      </p>
      <div className="invite-actions">
        <a className="secondary plan-action" href={shareUrl} target="_blank" rel="noopener noreferrer" onClick={(e) => openLink(shareUrl, e)}>
          📤 Yuborish
        </a>
        <button type="button" className="secondary plan-action" onClick={copy}>
          {copied ? "✅ Olindi" : "📋 Nusxalash"}
        </button>
      </div>
      {!stars && <p className="hint">{invite.waiting ? "⏳ Mukofotingiz navbatda — tez orada beriladi." : `🎯 Keyingi mukofotgacha: yana ${invite.left} ta do'st`}</p>}
    </div>
  );
}

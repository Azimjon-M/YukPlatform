// «Obuna sozlamalari» sahifasi (2026-11-27): tarif narxlari, muddatlar, to'lov rekvizitlari va cheklar ro'yxati.
import { PageHeader, useTitle } from "../ui.jsx";
import { InviteCard, StarsCard } from "./InviteCard.jsx";
import { PlansCard } from "./PlansCard.jsx";

export function PlansPage() {
  useTitle("Obuna sozlamalari");
  return (
    <>
      <PageHeader
        title="Obuna sozlamalari"
        subtitle="Tarif narxlari, amal qilish muddati, to'lov rekvizitlari va kelgan cheklar"
      />
      <div className="stack">
        <PlansCard collapsible={false} />
        <StarsCard />
        <InviteCard collapsible={false} />
      </div>
    </>
  );
}

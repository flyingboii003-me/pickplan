import { PageHeader } from "@/components/layout/page-header";
import { ShipmentSelector } from "@/components/pickplan/shipment-selector";

export default function ShipmentPage() {
  return (
    <>
      <PageHeader
        title="Picking Plan"
        description="Tentukan single-shipment atau multi-shipment untuk diproses."
        breadcrumbs={[{ label: "Outbound Process" }, { label: "Picking Plan" }]}
      />
      <ShipmentSelector />
    </>
  );
}

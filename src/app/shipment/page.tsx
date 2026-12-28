import { PageHeader } from "@/components/layout/page-header";
import { ShipmentSelector } from "@/components/pickplan/shipment-selector";

export default function ShipmentPage() {
  return (
    <>
      <PageHeader
        title="Pilih Shipment"
        description="Tentukan single-shipment atau multi-shipment untuk diproses."
        breadcrumbs={[{ label: "Operasional" }, { label: "Pilih Shipment" }]}
      />
      <ShipmentSelector />
    </>
  );
}

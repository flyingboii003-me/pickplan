import { PageHeader } from "@/components/layout/page-header";
import { MasterLotWorkspace } from "@/components/inventory/master-lot-workspace";

export default function MasterLotsPage() {
  return (
    <>
      <PageHeader
        title="Master Lot"
        description="Daftar seluruh nomor Lot beserta Production Date dan Expiry Date yang telah terdaftar untuk pengisian otomatis saat proses GR."
        breadcrumbs={[{ label: "Inventory" }, { label: "Master Lot" }]}
      />
      <MasterLotWorkspace />
    </>
  );
}

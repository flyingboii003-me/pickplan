import { PageHeader } from "@/components/layout/page-header";
import { PickplanWorkspace } from "@/components/pickplan/pickplan-workspace";

export default function HomePage() {
  return (
    <>
      <PageHeader
        title="Impor & Validasi"
        description="Masukkan data WMS Inventory dan Plan Outbound untuk divalidasi."
        breadcrumbs={[{ label: "Data Support" }, { label: "Impor & Validasi" }]}
      />
      <PickplanWorkspace />
    </>
  );
}

import { PageHeader } from "@/components/layout/page-header";
import { PickplanWorkspace } from "@/components/pickplan/pickplan-workspace";
import { Badge } from "@/components/ui";

export default function HomePage() {
  return (
    <>
      <PageHeader
        title="Impor & Validasi"
        description="Masukkan data WMS Inventory dan Plan Outbound untuk divalidasi."
        breadcrumbs={[{ label: "Operasional" }, { label: "Impor & Validasi" }]}
        actions={<Badge variant="default">Fase 1</Badge>}
      />
      <PickplanWorkspace />
    </>
  );
}

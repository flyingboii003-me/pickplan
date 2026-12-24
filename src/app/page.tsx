import { PageHeader } from "@/components/layout/page-header";
import { PickplanWorkspace } from "@/components/pickplan/pickplan-workspace";
import { Badge } from "@/components/ui";

export default function HomePage() {
  return (
    <main className="mx-auto min-h-screen max-w-6xl px-4 py-8 sm:px-6">
      <div className="space-y-6">
        <PageHeader
          title="Pickplan"
          description="Impor dan validasi data WMS Inventory serta Plan Outbound."
          actions={<Badge variant="default">Fase 1: Impor & Validasi</Badge>}
        />
        <PickplanWorkspace />
      </div>
    </main>
  );
}

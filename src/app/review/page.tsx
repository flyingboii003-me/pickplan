import { PageHeader } from "@/components/layout/page-header";
import { ReviewWorkspace } from "@/components/pickplan/review-workspace";
import { Badge } from "@/components/ui";

export default function ReviewPage() {
  return (
    <>
      <div className="print:hidden">
        <PageHeader
          title="Review & PDF"
          description="Tinjau dan sesuaikan alokasi picking sebelum mencetak Picking List PDF."
          breadcrumbs={[{ label: "Operasional" }, { label: "Review & PDF" }]}
          actions={<Badge variant="default">Fase 4</Badge>}
        />
      </div>
      <ReviewWorkspace />
    </>
  );
}

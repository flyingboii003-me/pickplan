import { PageHeader } from "@/components/layout/page-header";
import { ReviewList } from "@/components/pickplan/review-list";

export default function ReviewPage() {
  return (
    <>
      <PageHeader
        title="Review & PDF"
        description="Pilih hasil rekomendasi picking yang sudah disimpan untuk ditinjau dan dicetak ke PDF."
        breadcrumbs={[{ label: "Operasional" }, { label: "Review & PDF" }]}
      />
      <ReviewList />
    </>
  );
}

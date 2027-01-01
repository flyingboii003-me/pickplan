import { PageHeader } from "@/components/layout/page-header";
import { ReviewList } from "@/components/pickplan/review-list";

export default function ReviewPage() {
  return (
    <>
      <PageHeader
        title="Review Picking"
        description="Pilih hasil rekomendasi picking yang sudah disimpan untuk ditinjau dan dicetak ke PDF."
        breadcrumbs={[{ label: "Outbound Process" }, { label: "Review Picking" }]}
      />
      <ReviewList />
    </>
  );
}

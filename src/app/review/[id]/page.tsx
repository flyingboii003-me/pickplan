import { PageHeader } from "@/components/layout/page-header";
import { ReviewWorkspace } from "@/components/pickplan/review-workspace";

interface ReviewDetailPageProps {
  params: Promise<{ id: string }>;
}

export default async function ReviewDetailPage({
  params,
}: ReviewDetailPageProps) {
  const { id } = await params;

  return (
    <>
      <div className="print:hidden">
        <PageHeader
          title="Review Picking"
          description="Tinjau dan sesuaikan lokasi serta qty sebelum mencetak Picking List PDF."
          breadcrumbs={[
            { label: "Outbound Process" },
            { label: "Review Picking" },
            { label: "Detail" },
          ]}
        />
      </div>
      <ReviewWorkspace reviewId={id} />
    </>
  );
}

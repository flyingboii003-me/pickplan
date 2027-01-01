import { PageHeader } from "@/components/layout/page-header";
import { PutawayWorkspace } from "@/components/inbound/putaway-workspace";

export default function InboundPutawayPage() {
  return (
    <>
      <div className="print:hidden">
        <PageHeader
          title="Putaway"
          description="Atur lokasi putaway secara manual per pallet dan cetak Putaway Form dengan header berulang di setiap halaman."
          breadcrumbs={[
            { label: "Inbound Process" },
            { label: "Putaway" },
          ]}
        />
      </div>
      <PutawayWorkspace />
    </>
  );
}

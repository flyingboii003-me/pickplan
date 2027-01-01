import { PageHeader } from "@/components/layout/page-header";
import { GrWorkspace } from "@/components/inbound/gr-workspace";

export default function InboundGrPage() {
  return (
    <>
      <div className="print:hidden">
        <PageHeader
          title="GR (Goods Received)"
          description="Isi detail lot barang inbound, konfirmasi penerimaan barang, dan cetak Unloading Sheet atau Putaway Form."
          breadcrumbs={[
            { label: "Inbound Process" },
            { label: "GR (Goods Received)" },
          ]}
        />
      </div>
      <GrWorkspace />
    </>
  );
}

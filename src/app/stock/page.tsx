import { PageHeader } from "@/components/layout/page-header";
import { StockTable } from "@/components/pickplan/stock-table";

export default function StockPage() {
  return (
    <>
      <PageHeader
        title="Stock"
        description="Lihat seluruh stok dari data WMS Inventory yang telah diimpor."
        breadcrumbs={[{ label: "Operasional" }, { label: "Stock" }]}
      />
      <StockTable />
    </>
  );
}

import { PageHeader } from "@/components/layout/page-header";
import { StockTable } from "@/components/pickplan/stock-table";

export default function StockPage() {
  return (
    <>
      <PageHeader
        title="Stock WMS"
        description="Lihat seluruh stok aktif dari data Stock WMS yang telah diimpor maupun hasil Putaway."
        breadcrumbs={[{ label: "Inventory" }, { label: "Stock WMS" }]}
      />
      <StockTable />
    </>
  );
}

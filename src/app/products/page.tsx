import { PageHeader } from "@/components/layout/page-header";
import { MasterProductWorkspace } from "@/components/inventory/master-product-workspace";

export default function MasterProductsPage() {
  return (
    <>
      <PageHeader
        title="Master Product"
        description="Daftar seluruh SKU dan item yang terdaftar pada Stock WMS aktif beserta SKU Unit Qty (UPP), jumlah lokasi, dan total ketersediaan stok."
        breadcrumbs={[{ label: "Inventory" }, { label: "Master Product" }]}
      />
      <MasterProductWorkspace />
    </>
  );
}

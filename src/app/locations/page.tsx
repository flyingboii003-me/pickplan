import { PageHeader } from "@/components/layout/page-header";
import { MasterLocationWorkspace } from "@/components/inventory/master-location-workspace";

export default function MasterLocationsPage() {
  return (
    <>
      <PageHeader
        title="Master Lokasi"
        description="Daftar lokasi yang terdaftar pada WMS utama. Tambahkan lokasi secara manual atau impor copy-paste dari Excel."
        breadcrumbs={[{ label: "Inventory" }, { label: "Master Lokasi" }]}
      />
      <MasterLocationWorkspace />
    </>
  );
}

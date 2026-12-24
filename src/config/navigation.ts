import {
  ClipboardCheck,
  FileSpreadsheet,
  History,
  ListChecks,
  Route,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  title: string;
  href: string;
  icon: LucideIcon;
  badge?: string;
  disabled?: boolean;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export const navigation: NavGroup[] = [
  {
    label: "Operasional",
    items: [
      {
        title: "Impor & Validasi",
        href: "/",
        icon: FileSpreadsheet,
      },
      {
        title: "Pilih Shipment",
        href: "/shipment",
        icon: ListChecks,
        badge: "Fase 2",
        disabled: true,
      },
      {
        title: "Rekomendasi Picking",
        href: "/rekomendasi",
        icon: Route,
        badge: "Fase 3",
        disabled: true,
      },
      {
        title: "Review & PDF",
        href: "/review",
        icon: ClipboardCheck,
        badge: "Fase 4",
        disabled: true,
      },
    ],
  },
  {
    label: "Riwayat",
    items: [
      {
        title: "Riwayat Picking",
        href: "/riwayat",
        icon: History,
        badge: "Fase 5",
        disabled: true,
      },
    ],
  },
];

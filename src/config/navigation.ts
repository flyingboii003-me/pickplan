import {
  ClipboardCheck,
  FileSpreadsheet,
  Package,
  History,
  ListChecks,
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
        title: "Stock",
        href: "/stock",
        icon: Package,
      },
      {
        title: "Pilih Shipment",
        href: "/shipment",
        icon: ListChecks,
      },
      {
        title: "Review & PDF",
        href: "/review",
        icon: ClipboardCheck,
        badge: "Fase 4",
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

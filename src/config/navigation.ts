import {
  ClipboardCheck,
  FileSpreadsheet,
  Package,
  ListChecks,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  title: string;
  href: string;
  icon: LucideIcon;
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
      },
    ],
  },
];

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
    label: "Data Support",
    items: [
      {
        title: "Impor & Validasi",
        href: "/",
        icon: FileSpreadsheet,
      },
    ],
  },
  {
    label: "Inventory",
    items: [
      {
        title: "Stock",
        href: "/stock",
        icon: Package,
      },
    ],
  },
  {
    label: "Outbound Process",
    items: [
      {
        title: "Picking Plan",
        href: "/shipment",
        icon: ListChecks,
      },
      {
        title: "Review Picking",
        href: "/review",
        icon: ClipboardCheck,
      },
    ],
  },
];

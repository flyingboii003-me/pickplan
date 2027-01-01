import type {
  PlanOutboundRow,
  ShipmentItemDemand,
  ShipmentMode,
  ShipmentSummary,
} from "@/types";

export interface ShipmentSelectionValidation {
  isValid: boolean;
  errorMessage: string | null;
  customerNo: string | null;
  customerName: string | null;
}

export interface AggregatedSkuDemand {
  productNo: string;
  totalQty: number;
  byShipment: ShipmentItemDemand[];
}

export function groupOutboundShipments(rows: PlanOutboundRow[]): ShipmentSummary[] {
  const shipmentMap = new Map<string, ShipmentSummary>();

  for (const row of rows) {
    const contactOrderNo = row.contactOrderNo.trim();
    const customerNo = row.customerNo.trim();
    const customerName = row.customerName.trim();
    const productNo = row.productNo.trim();

    if (!contactOrderNo || !productNo || !Number.isFinite(row.qty) || row.qty <= 0) {
      continue;
    }

    const existing = shipmentMap.get(contactOrderNo);
    if (!existing) {
      shipmentMap.set(contactOrderNo, {
        contactOrderNo,
        customerNo,
        customerName,
        skuCount: 1,
        totalQty: row.qty,
        items: [{ contactOrderNo, productNo, qty: row.qty }],
      });
      continue;
    }

    existing.totalQty += row.qty;
    const existingItem = existing.items.find((item) => item.productNo === productNo);
    if (existingItem) {
      existingItem.qty += row.qty;
    } else {
      existing.items.push({ contactOrderNo, productNo, qty: row.qty });
      existing.skuCount = existing.items.length;
    }
  }

  return Array.from(shipmentMap.values());
}

export function validateShipmentSelection(
  selectedShipments: ShipmentSummary[],
  mode: ShipmentMode,
): ShipmentSelectionValidation {
  if (selectedShipments.length === 0) {
    return {
      isValid: false,
      errorMessage: "Pilih minimal satu shipment.",
      customerNo: null,
      customerName: null,
    };
  }

  if (mode === "single" && selectedShipments.length > 1) {
    return {
      isValid: false,
      errorMessage: "Mode single-shipment hanya dapat memilih satu Contact Order No.",
      customerNo: null,
      customerName: null,
    };
  }

  const distinctCustomers = new Set(
    selectedShipments.map((shipment) => shipment.customerNo.trim()),
  );

  if (distinctCustomers.size > 1) {
    return {
      isValid: false,
      errorMessage:
        "Multi-shipment hanya dapat menggabungkan shipment dengan Customer No yang sama.",
      customerNo: null,
      customerName: null,
    };
  }

  const first = selectedShipments[0];
  return {
    isValid: true,
    errorMessage: null,
    customerNo: first.customerNo,
    customerName: first.customerName,
  };
}

export function aggregateShipmentDemand(
  selectedShipments: ShipmentSummary[],
): AggregatedSkuDemand[] {
  const demandMap = new Map<string, AggregatedSkuDemand>();

  for (const shipment of selectedShipments) {
    for (const item of shipment.items) {
      const existing = demandMap.get(item.productNo);
      if (existing) {
        existing.totalQty += item.qty;
        existing.byShipment.push({
          contactOrderNo: shipment.contactOrderNo,
          productNo: item.productNo,
          qty: item.qty,
        });
      } else {
        demandMap.set(item.productNo, {
          productNo: item.productNo,
          totalQty: item.qty,
          byShipment: [
            {
              contactOrderNo: shipment.contactOrderNo,
              productNo: item.productNo,
              qty: item.qty,
            },
          ],
        });
      }
    }
  }

  return Array.from(demandMap.values());
}

export const COMPLETED_SHIPMENT_RETENTION_MS = 3 * 24 * 60 * 60 * 1000;

export function getShipmentDeleteAfterIso(pickedAtIso: string): string {
  const pickedMs = Date.parse(pickedAtIso);
  const baseMs = Number.isFinite(pickedMs) ? pickedMs : Date.now();
  return new Date(baseMs + COMPLETED_SHIPMENT_RETENTION_MS).toISOString();
}

export function isCompletedShipmentExpired(
  pickedAtIso: string,
  nowMs: number = Date.now(),
): boolean {
  const pickedMs = Date.parse(pickedAtIso);
  if (!Number.isFinite(pickedMs)) return false;
  return nowMs - pickedMs >= COMPLETED_SHIPMENT_RETENTION_MS;
}

export function formatShipmentRetentionCountdown(
  deleteAfterIso: string,
  nowMs: number = Date.now(),
): string {
  const deleteMs = Date.parse(deleteAfterIso);
  if (!Number.isFinite(deleteMs)) return "Hapus otomatis 3 hari";
  const remainingMs = deleteMs - nowMs;
  if (remainingMs <= 0) return "Segera dihapus";

  const totalMinutes = Math.ceil(remainingMs / 60_000);
  const days = Math.floor(totalMinutes / (24 * 60));
  const hours = Math.floor((totalMinutes % (24 * 60)) / 60);
  const minutes = totalMinutes % 60;

  if (days >= 1) {
    return hours > 0
      ? `Hapus dlm ${days} hari ${hours} jam`
      : `Hapus dlm ${days} hari`;
  }
  if (hours >= 1) {
    return `Hapus dlm ${hours} jam`;
  }
  return `Hapus dlm ${Math.max(1, minutes)} menit`;
}

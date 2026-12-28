import type { AggregatedSkuDemand } from "@/modules/shipment/shipment-planner";
import type {
  EligibleStockGroup,
  ParsedLocation,
  PickingAllocation,
  StockSourceDetail,
} from "@/types";
import type { GlobalExactPickingResult } from "./exact-solver";
import { compareAllocationByStagingProximity } from "./allocation-grouping";

export interface ReviewAllocationRow extends PickingAllocation {
  rowId: string;
}

export interface SavedReviewSnapshot {
  key: string;
  savedAt: string;
  customerNo: string;
  customerName: string;
  selectedOrderNos: string[];
  demandSnapshot: AggregatedSkuDemand[];
  eligibleGroupsSnapshot: EligibleStockGroup[];
  recommendation: GlobalExactPickingResult;
}

export interface EligibleLocationOption {
  locationNo: string;
  location: ParsedLocation;
  totalAvailableQty: number;
  remainingQty: number;
  sources: StockSourceDetail[];
  group: EligibleStockGroup;
}

export interface ReviewRowValidationError {
  rowId: string;
  message: string;
  maxAllowedQty: number;
}

export interface ReviewSkuReconciliation {
  productNo: string;
  productName: string;
  requiredQty: number;
  allocatedQty: number;
  shortageQty: number;
  overageQty: number;
}

export interface ReviewDraftSummary {
  totalQty: number;
  locationCount: number;
  shipmentCount: number;
  rowCount: number;
  rowErrors: Map<string, ReviewRowValidationError>;
  hasErrors: boolean;
  skuReconciliation: ReviewSkuReconciliation[];
}

export interface ReviewShipmentGroup {
  contactOrderNo: string;
  rows: ReviewAllocationRow[];
  totalQty: number;
  locationCount: number;
}

function makeSkuLocationKey(productNo: string, locationNo: string): string {
  return `${productNo}::${locationNo}`;
}

function compareEligibleGroupsByStagingProximity(
  left: EligibleStockGroup,
  right: EligibleStockGroup,
): number {
  const leftAlloc: PickingAllocation = {
    contactOrderNo: "",
    productNo: left.productNo,
    productName: left.productName,
    locationNo: left.locationNo,
    location: left.location,
    qty: left.availableQty,
    sources: left.sources,
  };
  const rightAlloc: PickingAllocation = {
    contactOrderNo: "",
    productNo: right.productNo,
    productName: right.productName,
    locationNo: right.locationNo,
    location: right.location,
    qty: right.availableQty,
    sources: right.sources,
  };
  return compareAllocationByStagingProximity(leftAlloc, rightAlloc);
}

export function createReviewDraftRows(
  allocations: readonly PickingAllocation[],
): ReviewAllocationRow[] {
  return allocations.map((allocation, index) => ({
    ...allocation,
    sources: allocation.sources.map((source) => ({ ...source })),
    rowId: `review-row-${index + 1}`,
  }));
}

export function buildEligibleStockPool(
  eligibleGroups: readonly EligibleStockGroup[],
): Map<string, EligibleStockGroup[]> {
  const pool = new Map<string, EligibleStockGroup[]>();

  for (const group of eligibleGroups) {
    if (!Number.isFinite(group.availableQty) || group.availableQty <= 0) {
      continue;
    }
    const list = pool.get(group.productNo);
    if (list) {
      list.push(group);
    } else {
      pool.set(group.productNo, [group]);
    }
  }

  for (const list of pool.values()) {
    list.sort(compareEligibleGroupsByStagingProximity);
  }

  return pool;
}

export function getUsedQtyBySkuLocation(
  rows: readonly ReviewAllocationRow[],
  excludeRowId?: string,
): Map<string, number> {
  const used = new Map<string, number>();

  for (const row of rows) {
    if (excludeRowId && row.rowId === excludeRowId) continue;
    const validQty = Number.isFinite(row.qty) && row.qty > 0 ? row.qty : 0;
    const key = makeSkuLocationKey(row.productNo, row.locationNo);
    used.set(key, (used.get(key) ?? 0) + validQty);
  }

  return used;
}

export function getEligibleLocationOptions(
  stockPool: Map<string, EligibleStockGroup[]>,
  productNo: string,
  rows: readonly ReviewAllocationRow[],
  excludeRowId?: string,
): EligibleLocationOption[] {
  const groups = stockPool.get(productNo) ?? [];
  const used = getUsedQtyBySkuLocation(rows, excludeRowId);

  return groups.map((group) => {
    const usedQty = used.get(makeSkuLocationKey(productNo, group.locationNo)) ?? 0;
    const remainingQty = Math.max(0, group.availableQty - usedQty);

    return {
      locationNo: group.locationNo,
      location: group.location,
      totalAvailableQty: group.availableQty,
      remainingQty,
      sources: group.sources,
      group,
    };
  });
}

export function changeReviewRowLocation(
  rows: readonly ReviewAllocationRow[],
  rowId: string,
  newLocationNo: string,
  stockPool: Map<string, EligibleStockGroup[]>,
): ReviewAllocationRow[] {
  const target = rows.find((row) => row.rowId === rowId);
  if (!target) return [...rows];

  const options = getEligibleLocationOptions(
    stockPool,
    target.productNo,
    rows,
    rowId,
  );
  const nextOption = options.find((option) => option.locationNo === newLocationNo);
  if (!nextOption) return [...rows];

  const clampedQty =
    nextOption.remainingQty <= 0
      ? 0
      : target.qty > 0
        ? Math.min(target.qty, nextOption.remainingQty)
        : Math.min(1, nextOption.remainingQty);

  return rows.map((row) =>
    row.rowId === rowId
      ? {
          ...row,
          locationNo: nextOption.locationNo,
          location: nextOption.location,
          qty: clampedQty,
          sources: nextOption.sources.map((source) => ({ ...source })),
        }
      : row,
  );
}

export function updateReviewRowQty(
  rows: readonly ReviewAllocationRow[],
  rowId: string,
  nextQty: number,
): ReviewAllocationRow[] {
  return rows.map((row) =>
    row.rowId === rowId
      ? {
          ...row,
          qty: Number.isFinite(nextQty) ? nextQty : 0,
        }
      : row,
  );
}

export function removeReviewRow(
  rows: readonly ReviewAllocationRow[],
  rowId: string,
): ReviewAllocationRow[] {
  return rows.filter((row) => row.rowId !== rowId);
}

export function addReviewRow(
  rows: readonly ReviewAllocationRow[],
  input: {
    rowId: string;
    contactOrderNo: string;
    productNo: string;
    locationNo: string;
    qty: number;
  },
  stockPool: Map<string, EligibleStockGroup[]>,
  productNameByNo?: Map<string, string>,
): { rows: ReviewAllocationRow[]; error: string | null } {
  const contactOrderNo = input.contactOrderNo.trim();
  const productNo = input.productNo.trim();
  const locationNo = input.locationNo.trim();

  if (!contactOrderNo || !productNo || !locationNo) {
    return {
      rows: [...rows],
      error: "Pilih shipment, SKU, dan lokasi eligible terlebih dahulu.",
    };
  }

  const options = getEligibleLocationOptions(stockPool, productNo, rows);
  const option = options.find((item) => item.locationNo === locationNo);
  if (!option) {
    return {
      rows: [...rows],
      error: "Lokasi tidak termasuk stok eligible untuk SKU tersebut.",
    };
  }

  if (option.remainingQty <= 0) {
    return {
      rows: [...rows],
      error: `Sisa stok di ${locationNo} sudah habis dipakai baris lain.`,
    };
  }

  if (!Number.isInteger(input.qty) || input.qty <= 0) {
    return {
      rows: [...rows],
      error: "Qty harus berupa angka bulat lebih dari 0.",
    };
  }

  if (input.qty > option.remainingQty) {
    return {
      rows: [...rows],
      error: `Qty melebihi sisa stok di ${locationNo} (maks. ${option.remainingQty} karton).`,
    };
  }

  const nextRow: ReviewAllocationRow = {
    rowId: input.rowId,
    contactOrderNo,
    productNo,
    productName:
      option.group.productName ||
      productNameByNo?.get(productNo) ||
      "Nama barang tidak tersedia",
    locationNo: option.locationNo,
    location: option.location,
    qty: input.qty,
    sources: option.sources.map((source) => ({ ...source })),
  };

  return {
    rows: [...rows, nextRow],
    error: null,
  };
}

export function groupReviewRowsByShipment(
  rows: readonly ReviewAllocationRow[],
): ReviewShipmentGroup[] {
  if (rows.length === 0) return [];

  const grouped = new Map<string, ReviewAllocationRow[]>();
  for (const row of rows) {
    const list = grouped.get(row.contactOrderNo);
    if (list) {
      list.push(row);
    } else {
      grouped.set(row.contactOrderNo, [row]);
    }
  }

  return [...grouped.entries()]
    .sort(([orderA], [orderB]) =>
      orderA.localeCompare(orderB, undefined, {
        numeric: true,
        sensitivity: "base",
      }),
    )
    .map(([contactOrderNo, items]) => {
      const sortedRows = items
        .map((row, index) => ({ row, index }))
        .sort(
          (a, b) =>
            compareAllocationByStagingProximity(a.row, b.row) ||
            a.index - b.index,
        )
        .map(({ row }) => row);

      const uniqueLocations = new Set(sortedRows.map((item) => item.locationNo));
      const totalQty = sortedRows.reduce(
        (sum, item) => sum + (Number.isFinite(item.qty) && item.qty > 0 ? item.qty : 0),
        0,
      );

      return {
        contactOrderNo,
        rows: sortedRows,
        totalQty,
        locationCount: uniqueLocations.size,
      };
    });
}

export function summarizeReviewDraft(
  rows: readonly ReviewAllocationRow[],
  demandSnapshot: readonly AggregatedSkuDemand[],
  stockPool: Map<string, EligibleStockGroup[]>,
  productNameByNo?: Map<string, string>,
): ReviewDraftSummary {
  const rowErrors = new Map<string, ReviewRowValidationError>();
  const totalUsedBySkuLocation = getUsedQtyBySkuLocation(rows);
  const allocatedByProduct = new Map<string, number>();
  const uniqueLocations = new Set<string>();
  const uniqueShipments = new Set<string>();

  let totalQty = 0;

  for (const row of rows) {
    const validQty = Number.isFinite(row.qty) && row.qty > 0 ? row.qty : 0;
    totalQty += validQty;
    uniqueLocations.add(row.locationNo);
    uniqueShipments.add(row.contactOrderNo);
    allocatedByProduct.set(
      row.productNo,
      (allocatedByProduct.get(row.productNo) ?? 0) + validQty,
    );

    const groups = stockPool.get(row.productNo) ?? [];
    const matchedGroup = groups.find((group) => group.locationNo === row.locationNo);
    if (!matchedGroup) {
      rowErrors.set(row.rowId, {
        rowId: row.rowId,
        message: "Lokasi bukan stok eligible untuk SKU ini.",
        maxAllowedQty: 0,
      });
      continue;
    }

    const skuLocKey = makeSkuLocationKey(row.productNo, row.locationNo);
    const totalUsed = totalUsedBySkuLocation.get(skuLocKey) ?? 0;
    const usedByOthers = Math.max(0, totalUsed - validQty);
    const maxAllowedQty = Math.max(0, matchedGroup.availableQty - usedByOthers);

    if (!Number.isInteger(row.qty) || row.qty <= 0) {
      rowErrors.set(row.rowId, {
        rowId: row.rowId,
        message:
          maxAllowedQty > 0
            ? `Qty harus angka bulat 1-${maxAllowedQty}.`
            : "Sisa stok lokasi ini sudah habis.",
        maxAllowedQty,
      });
      continue;
    }

    if (row.qty > maxAllowedQty) {
      rowErrors.set(row.rowId, {
        rowId: row.rowId,
        message: `Melebihi sisa stok lokasi (maks. ${maxAllowedQty} karton).`,
        maxAllowedQty,
      });
    }
  }

  const productOrder: string[] = [];
  const requiredByProduct = new Map<string, number>();

  for (const item of demandSnapshot) {
    if (!requiredByProduct.has(item.productNo)) {
      productOrder.push(item.productNo);
    }
    requiredByProduct.set(item.productNo, item.totalQty);
  }

  for (const productNo of allocatedByProduct.keys()) {
    if (!requiredByProduct.has(productNo)) {
      productOrder.push(productNo);
      requiredByProduct.set(productNo, 0);
    }
  }

  const skuReconciliation: ReviewSkuReconciliation[] = productOrder.map(
    (productNo) => {
      const requiredQty = requiredByProduct.get(productNo) ?? 0;
      const allocatedQty = allocatedByProduct.get(productNo) ?? 0;
      const matchingRow = rows.find((row) => row.productNo === productNo);
      const matchingGroup = stockPool.get(productNo)?.[0];

      return {
        productNo,
        productName:
          matchingRow?.productName ||
          matchingGroup?.productName ||
          productNameByNo?.get(productNo) ||
          "Nama barang tidak tersedia",
        requiredQty,
        allocatedQty,
        shortageQty: Math.max(0, requiredQty - allocatedQty),
        overageQty: Math.max(0, allocatedQty - requiredQty),
      };
    },
  );

  return {
    totalQty,
    locationCount: uniqueLocations.size,
    shipmentCount: uniqueShipments.size,
    rowCount: rows.length,
    rowErrors,
    hasErrors: rowErrors.size > 0,
    skuReconciliation,
  };
}

export function isReviewDraftModified(
  draftRows: readonly ReviewAllocationRow[],
  originalAllocations: readonly PickingAllocation[],
): boolean {
  if (draftRows.length !== originalAllocations.length) return true;

  const normalize = (items: readonly PickingAllocation[]) =>
    items
      .map(
        (item) =>
          `${item.contactOrderNo}|${item.productNo}|${item.locationNo}|${item.qty}`,
      )
      .sort();

  const left = normalize(draftRows);
  const right = normalize(originalAllocations);

  return left.some((value, index) => value !== right[index]);
}

export type PrintLevelScope = "level-1" | "level-2-plus" | "combined";

export function isLevelOneOrStagingLocation(location: ParsedLocation): boolean {
  return location.locationType === "staging" || location.level === 1;
}

export function isLevelTwoOrAboveLocation(location: ParsedLocation): boolean {
  return location.locationType === "rack" && (location.level ?? 0) >= 2;
}

export function filterAndSortRowsForPrint(
  rows: readonly ReviewAllocationRow[],
  scope: PrintLevelScope,
): ReviewAllocationRow[] {
  const filtered = rows.filter((row) => {
    if (scope === "combined") return true;
    if (scope === "level-1") return isLevelOneOrStagingLocation(row.location);
    return isLevelTwoOrAboveLocation(row.location);
  });

  return filtered
    .map((row, index) => ({ row, index }))
    .sort(
      (a, b) =>
        compareAllocationByStagingProximity(a.row, b.row) ||
        a.row.contactOrderNo.localeCompare(b.row.contactOrderNo, undefined, {
          numeric: true,
          sensitivity: "base",
        }) ||
        a.index - b.index,
    )
    .map(({ row }) => row);
}


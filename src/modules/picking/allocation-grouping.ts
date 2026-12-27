import type { PickingAllocation } from "@/types";

export const PICKING_LOCATION_ROUTE = [
  "NK", "NL", "NM", "NN", "NO", "NP", "NQ", "NR", "NS", "NT",
  "LN", "KN", "JN", "IN", "HN", "GN", "FN", "EN", "DN",
] as const;

const PICKING_LOCATION_ROUTE_ORDER = new Map<string, number>(
  PICKING_LOCATION_ROUTE.map((zone, index) => [zone, index]),
);

const STAGING_AREA_ORDER: Record<"A" | "B" | "C", number> = {
  A: 0,
  B: 1,
  C: 2,
};

export interface ShipmentAllocationGroup {
  contactOrderNo: string;
  allocations: PickingAllocation[];
  totalQty: number;
  locationCount: number;
}

function getStagingAreaRank(allocation: PickingAllocation): number {
  const area =
    allocation.location.stagingArea ??
    (/^STG-([ABC])-/i.exec(allocation.locationNo)?.[1]?.toUpperCase() as
      | "A"
      | "B"
      | "C"
      | undefined);
  return area ? STAGING_AREA_ORDER[area] : Number.MAX_SAFE_INTEGER;
}

function getStagingPositionNumber(allocation: PickingAllocation): number {
  const pos = allocation.location.stagingPosition
    ? Number(allocation.location.stagingPosition)
    : Number.NaN;
  return Number.isFinite(pos) ? pos : Number.MAX_SAFE_INTEGER;
}

export function compareAllocationByStagingProximity(
  left: PickingAllocation,
  right: PickingAllocation,
): number {
  const leftIsStaging = left.location.locationType === "staging";
  const rightIsStaging = right.location.locationType === "staging";

  if (leftIsStaging !== rightIsStaging) {
    return leftIsStaging ? -1 : 1;
  }

  if (leftIsStaging && rightIsStaging) {
    const areaDiff = getStagingAreaRank(left) - getStagingAreaRank(right);
    if (areaDiff !== 0) return areaDiff;

    const posDiff =
      getStagingPositionNumber(left) - getStagingPositionNumber(right);
    if (posDiff !== 0) return posDiff;
  } else {
    const zoneOrderLeft =
      PICKING_LOCATION_ROUTE_ORDER.get(left.location.zone) ??
      Number.MAX_SAFE_INTEGER;
    const zoneOrderRight =
      PICKING_LOCATION_ROUTE_ORDER.get(right.location.zone) ??
      Number.MAX_SAFE_INTEGER;
    if (zoneOrderLeft !== zoneOrderRight) {
      return zoneOrderLeft - zoneOrderRight;
    }

    const positionLeft =
      left.location.rackingPosition ?? Number.MAX_SAFE_INTEGER;
    const positionRight =
      right.location.rackingPosition ?? Number.MAX_SAFE_INTEGER;
    if (positionLeft !== positionRight) {
      return positionLeft - positionRight;
    }

    const levelLeft = left.location.level ?? Number.MAX_SAFE_INTEGER;
    const levelRight = right.location.level ?? Number.MAX_SAFE_INTEGER;
    if (levelLeft !== levelRight) {
      return levelLeft - levelRight;
    }
  }

  const locationOrder = left.locationNo.localeCompare(
    right.locationNo,
    undefined,
    { numeric: true, sensitivity: "base" },
  );
  if (locationOrder !== 0) return locationOrder;

  return left.productNo.localeCompare(right.productNo, undefined, {
    numeric: true,
    sensitivity: "base",
  });
}

export function groupAllocationsByShipment(
  allocations: readonly PickingAllocation[],
): ShipmentAllocationGroup[] {
  if (allocations.length === 0) return [];

  const grouped = new Map<string, PickingAllocation[]>();
  for (const allocation of allocations) {
    const list = grouped.get(allocation.contactOrderNo);
    if (list) {
      list.push(allocation);
    } else {
      grouped.set(allocation.contactOrderNo, [allocation]);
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
      const sortedItems = items
        .map((allocation, index) => ({ allocation, index }))
        .sort(
          (a, b) =>
            compareAllocationByStagingProximity(a.allocation, b.allocation) ||
            a.index - b.index,
        )
        .map(({ allocation }) => allocation);

      const uniqueLocations = new Set(
        sortedItems.map((item) => item.locationNo),
      );
      const totalQty = sortedItems.reduce((sum, item) => sum + item.qty, 0);

      return {
        contactOrderNo,
        allocations: sortedItems,
        totalQty,
        locationCount: uniqueLocations.size,
      };
    });
}

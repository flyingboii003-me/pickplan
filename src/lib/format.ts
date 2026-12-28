const DATE_TIME_FORMAT: Intl.DateTimeFormatOptions = {
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
};

export function formatNumber(value: number): string {
  return value.toLocaleString("id-ID");
}

export function formatDateTime(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString("id-ID", DATE_TIME_FORMAT);
}

export function buildProductNameMap(
  wmsRows: readonly { data: { productNo: string; productName: string } }[],
): Map<string, string> {
  const names = new Map<string, string>();
  for (const row of wmsRows) {
    const productNo = row.data.productNo.trim();
    const productName = row.data.productName.trim();
    if (productNo && productName && !names.has(productNo)) {
      names.set(productNo, productName);
    }
  }
  return names;
}

export function getLocationTypeLabel(
  locationType: "rack" | "staging",
  isDeep: boolean,
): string {
  if (locationType === "staging") return "Staging";
  if (isDeep) return "Double-Deep";
  return "Rak";
}

export function getLocationTypeNote(
  locationType: "rack" | "staging",
  isDeep: boolean,
): string | null {
  if (locationType === "staging" || isDeep) {
    return getLocationTypeLabel(locationType, isDeep);
  }
  return null;
}

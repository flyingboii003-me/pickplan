import type { ParsedLocation } from "@/types";

const LOCATION_PATTERN = /^([A-Za-z]+)-(\d+)-(\d+)$/;

export function parseLocationNo(locationNo: string): ParsedLocation | null {
  const trimmed = locationNo.trim();
  const match = LOCATION_PATTERN.exec(trimmed);

  if (!match) {
    return null;
  }

  const zone = match[1].toUpperCase();
  const rackingPosition = Number(match[2]);
  const level = Number(match[3]);

  if (!Number.isInteger(rackingPosition) || !Number.isInteger(level)) {
    return null;
  }

  return {
    raw: trimmed,
    zone,
    rackingPosition,
    level,
  };
}

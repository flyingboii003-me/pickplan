import type { ParsedLocation } from "@/types";

const LOCATION_PATTERN = /^([A-Za-z]+)-(\d+)-(\d+)(D?)$/i;
const STAGING_PATTERN = /^STG-([ABC])-(\d{3})$/i;

const DOUBLE_DEEP_ZONES = new Set([
  "NL",
  "NM",
  "NP",
  "NQ",
  "NT",
  "IN",
  "JN",
]);

function isDoubleDeepRack(zone: string, level: number): boolean {
  return DOUBLE_DEEP_ZONES.has(zone) || (zone === "KN" && level === 5);
}

export function parseLocationNo(locationNo: string): ParsedLocation | null {
  const trimmed = locationNo.trim();
  const stagingMatch = STAGING_PATTERN.exec(trimmed);

  if (stagingMatch) {
    const stagingArea = stagingMatch[1].toUpperCase() as "A" | "B" | "C";

    return {
      raw: trimmed,
      locationType: "staging",
      zone: "STG",
      rackingPosition: null,
      level: null,
      stagingArea,
      stagingPosition: stagingMatch[2],
      isDoubleDeep: false,
      isDeep: false,
    };
  }

  const match = LOCATION_PATTERN.exec(trimmed);

  if (!match) {
    return null;
  }

  const zone = match[1].toUpperCase();
  const rackingPosition = Number(match[2]);
  const level = Number(match[3]);
  const isDeep = match[4].toUpperCase() === "D";
  const isDoubleDeep = isDoubleDeepRack(zone, level);

  if (!Number.isInteger(rackingPosition) || !Number.isInteger(level)) {
    return null;
  }

  if (isDeep && !isDoubleDeep) {
    return null;
  }

  return {
    raw: trimmed,
    locationType: "rack",
    rackingPosition,
    level,
    zone,
    stagingPosition: null,
    isDoubleDeep,
    isDeep,
  };
}

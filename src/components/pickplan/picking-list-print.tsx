"use client";

import { formatNumber } from "@/lib/format";
import type { PrintLevelScope, ReviewAllocationRow } from "@/modules/picking";

interface PickingListPrintProps {
  scope: PrintLevelScope;
  referenceCode?: string;
  customerNo: string;
  customerName: string;
  selectedOrderNos: readonly string[];
  clusterZones: readonly string[];
  mainPairIndex: number;
  rows: readonly ReviewAllocationRow[];
  printedAt: string;
}

function getScopeLabel(
  scope: PrintLevelScope,
  hasStagingRows: boolean,
): string {
  if (scope === "level-1") {
    return hasStagingRows ? "Rak Level 1 & Staging" : "Rak Level 1";
  }
  if (scope === "level-2-plus") {
    return "Rak Level 2 ke Atas";
  }
  return "Gabungan (Level 1, Staging & Level 2+)";
}

export function PickingListPrint({
  scope,
  referenceCode,
  customerNo,
  customerName,
  selectedOrderNos,
  clusterZones,
  mainPairIndex,
  rows,
  printedAt,
}: PickingListPrintProps) {
  const hasStagingRows = rows.some(
    (row) => row.location.locationType === "staging",
  );
  const scopeLabel = getScopeLabel(scope, hasStagingRows);
  const totalQty = rows.reduce(
    (sum, row) => sum + (Number.isFinite(row.qty) && row.qty > 0 ? row.qty : 0),
    0,
  );
  const uniqueLocations = new Set(rows.map((row) => row.locationNo));
  const includedShipments = [
    ...new Set(rows.map((row) => row.contactOrderNo)),
  ].sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }),
  );
  const displayShipments =
    includedShipments.length > 0 ? includedShipments : selectedOrderNos;

  return (
    <section
      aria-label="Dokumen Cetak Picking List"
      className="picking-list-print hidden bg-white text-black print:block"
    >
      <div className="mb-4 border-b-2 border-black pb-3">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-black">
              Picking List — {scopeLabel}
            </h1>
            <p className="mt-0.5 text-xs text-neutral-700">
              Dokumen operasional picking outbound gudang (urut lokasi terdekat
              staging)
            </p>
          </div>
          <div className="text-right text-xs text-neutral-800">
            {referenceCode && (
              <p className="mb-0.5 font-mono font-bold text-black">
                {referenceCode}
              </p>
            )}
            <p>Tanggal cetak: {printedAt}</p>
            <p className="mt-0.5 font-mono">
              Cluster: Pair {mainPairIndex} ({clusterZones.join(", ")})
            </p>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-3 gap-x-4 gap-y-1 text-xs">
          <div>
            <span className="font-semibold">Customer: </span>
            <span>
              {customerName || "—"} ({customerNo || "—"})
            </span>
          </div>
          <div className="col-span-2">
            <span className="font-semibold">Shipment: </span>
            <span className="font-mono">{displayShipments.join(", ")}</span>
          </div>
          <div>
            <span className="font-semibold">Total Lokasi: </span>
            <span className="tabular-nums">{uniqueLocations.size}</span>
          </div>
          <div>
            <span className="font-semibold">Total Karton: </span>
            <span className="tabular-nums">
              {formatNumber(totalQty)} karton
            </span>
          </div>
          <div>
            <span className="font-semibold">Total Item: </span>
            <span className="tabular-nums">{rows.length} baris</span>
          </div>
        </div>
      </div>

      <table className="picking-print-table w-full border-collapse text-left text-[11px] text-black">
        <thead>
          <tr className="border-y border-black bg-neutral-100">
            <th className="w-8 border border-black px-1.5 py-1.5 text-center font-semibold">
              No
            </th>
            <th className="w-28 border border-black px-1.5 py-1.5 font-semibold">
              Nomor Shipment
            </th>
            <th className="w-24 border border-black px-1.5 py-1.5 font-semibold">
              Lokasi
            </th>
            <th className="w-24 border border-black px-1.5 py-1.5 font-semibold">
              Nomor SKU
            </th>
            <th className="border border-black px-1.5 py-1.5 font-semibold">
              Nama Item
            </th>
            <th className="w-16 border border-black px-1.5 py-1.5 text-right font-semibold">
              Qty (Karton)
            </th>
            <th className="w-12 border border-black px-1.5 py-1.5 text-center font-semibold">
              Ceklis
            </th>
            <th className="w-28 border border-black px-1.5 py-1.5 font-semibold">
              Relokasi
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={row.rowId} className="break-inside-avoid">
              <td className="border border-black px-1.5 py-2 text-center tabular-nums">
                {index + 1}
              </td>
              <td className="border border-black px-1.5 py-2 font-mono">
                {row.contactOrderNo}
              </td>
              <td className="border border-black px-1.5 py-2 font-mono font-semibold">
                {row.locationNo}
              </td>
              <td className="border border-black px-1.5 py-2 font-mono">
                {row.productNo}
              </td>
              <td className="border border-black px-1.5 py-2">
                {row.productName}
              </td>
              <td className="border border-black px-1.5 py-2 text-right font-semibold tabular-nums">
                {formatNumber(row.qty)}
              </td>
              <td className="border border-black px-1.5 py-2 text-center">
                <span
                  aria-hidden="true"
                  className="inline-block h-3.5 w-3.5 border border-black"
                />
              </td>
              <td className="border border-black px-1.5 py-2">&nbsp;</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-6 grid grid-cols-2 gap-8 break-inside-avoid pt-2 text-xs text-black">
        <div className="border border-black p-3">
          <p className="font-semibold">Nama Picker</p>
          <div className="mt-10 border-b border-black" />
          <p className="mt-1 text-[10px] text-neutral-600">
            Tulis nama lengkap picker
          </p>
        </div>
        <div className="border border-black p-3">
          <p className="font-semibold">Tanda Tangan &amp; Waktu Selesai</p>
          <div className="mt-10 border-b border-black" />
          <p className="mt-1 text-[10px] text-neutral-600">
            Tanggal / Jam selesai: ______________________
          </p>
        </div>
      </div>
    </section>
  );
}

"use client";

import { useMemo } from "react";
import { usePickplan } from "@/components/pickplan/pickplan-provider";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui";
import { parseLocationNo } from "@/modules/validation";

const quantityFormatter = new Intl.NumberFormat("id-ID", {
  maximumFractionDigits: 2,
});

function formatQuantity(value: number | undefined): string {
  return typeof value === "number" && Number.isFinite(value)
    ? quantityFormatter.format(value)
    : "—";
}

export function StockTable() {
  const { wmsRows } = usePickplan();

  const rows = useMemo(
    () =>
      wmsRows.map((entry, index) => {
        const parsedLocation = parseLocationNo(entry.data.locationNo);
        return {
          key: entry.rowNumber,
          number: index + 1,
          location: entry.data.locationNo || "—",
          zone: entry.data.zoneNo || parsedLocation?.zone || "—",
          productNo: entry.data.productNo || "—",
          productName: entry.data.productName || "—",
          availableQty: entry.data.availableQty,
          piPlanQty: entry.data.piPlanQty,
          remainQty: entry.data.remainQty,
        };
      }),
    [wmsRows],
  );

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <div>
          <CardTitle>Daftar Stock</CardTitle>
          <CardDescription>Seluruh baris WMS Inventory yang telah diimpor.</CardDescription>
        </div>
        <span className="shrink-0 rounded-md bg-muted px-2.5 py-1 text-xs font-semibold text-muted-foreground">
          {rows.length.toLocaleString("id-ID")} baris
        </span>
      </CardHeader>

      <CardContent>
        {rows.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border bg-muted/20 px-4 py-12 text-center">
            <p className="text-sm font-medium text-foreground">Belum ada data stock</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Impor WMS Inventory terlebih dahulu untuk melihat daftar stock.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="data-table w-full border-collapse text-left text-xs">
              <thead className="border-b border-border bg-muted/60 text-muted-foreground">
                <tr>
                  <th scope="col" className="px-3 py-3 text-center">Nomor</th>
                  <th scope="col" className="px-3 py-3">Lokasi</th>
                  <th scope="col" className="px-3 py-3">Zona</th>
                  <th scope="col" className="px-3 py-3">Part Number</th>
                  <th scope="col" className="min-w-56 px-3 py-3">Nama Barang</th>
                  <th scope="col" className="px-3 py-3 text-right">Available Quantity</th>
                  <th scope="col" className="px-3 py-3 text-right">PI Plan Qty</th>
                  <th scope="col" className="px-3 py-3 text-right">Remain Quantity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border bg-card">
                {rows.map((row) => (
                  <tr key={row.key} className="hover:bg-muted/30">
                    <td className="whitespace-nowrap px-3 py-3 text-center text-muted-foreground">
                      {row.number.toLocaleString("id-ID")}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 font-mono text-foreground">
                      {row.location}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">{row.zone}</td>
                    <td className="whitespace-nowrap px-3 py-3 font-medium text-foreground">
                      {row.productNo}
                    </td>
                    <td className="min-w-56 px-3 py-3 text-foreground">{row.productName}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-mono tabular-nums">
                      {formatQuantity(row.availableQty)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-mono tabular-nums">
                      {formatQuantity(row.piPlanQty)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-mono tabular-nums">
                      {formatQuantity(row.remainQty)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

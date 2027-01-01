"use client";

import { useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Loader2,
  RefreshCw,
  X,
} from "lucide-react";
import { usePickplan } from "@/components/pickplan/pickplan-provider";
import { Button, Card, CardContent, CardHeader, CardTitle } from "@/components/ui";
import { formatNumber } from "@/lib/format";
import { parseLocationNo } from "@/modules/validation";
import type { WmsInventoryRow } from "@/types";

const quantityFormatter = new Intl.NumberFormat("id-ID", {
  maximumFractionDigits: 2,
});

type SortKey =
  | "number"
  | "location"
  | "zone"
  | "productNo"
  | "productName"
  | "availableQty"
  | "piPlanQty"
  | "remainQty";

type StockRow = {
  key: number;
  number: number;
  location: string;
  zone: string;
  productNo: string;
  productName: string;
  availableQty?: number;
  piPlanQty?: number;
  remainQty?: number;
  data: WmsInventoryRow;
};

const detailFields: { label: string; key: keyof WmsInventoryRow; numeric?: boolean }[] = [
  { label: "Location No", key: "locationNo" },
  { label: "Zone No", key: "zoneNo" },
  { label: "Product No", key: "productNo" },
  { label: "Product Name", key: "productName" },
  { label: "Available Qty", key: "availableQty", numeric: true },
  { label: "PI Plan Qty", key: "piPlanQty", numeric: true },
  { label: "Remain Qty", key: "remainQty", numeric: true },
  { label: "PW Plan Qty", key: "pwPlanQty", numeric: true },
  { label: "Product Grade", key: "productGrade" },
  { label: "Product State", key: "productState" },
  { label: "Inven No", key: "invenNo" },
  { label: "Lot No", key: "lotNo" },
  { label: "Pallet No", key: "palletNo" },
  { label: "Remark", key: "remark" },
  { label: "Production Date", key: "productionDate" },
  { label: "Expiry Date", key: "expiryDate" },
];

function formatQuantity(value: number | undefined): string {
  return typeof value === "number" && Number.isFinite(value)
    ? quantityFormatter.format(value)
    : "—";
}

function displayValue(value: string | number | undefined): string {
  if (typeof value === "number") return formatQuantity(value);
  return value?.trim() || "—";
}

export function StockTable() {
  const {
    effectiveWmsRows,
    stockSearchQuery,
    hasHydratedWorkspace,
    workspaceError,
    refreshWorkspace,
  } = usePickplan();
  const [sortKey, setSortKey] = useState<SortKey>("number");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");
  const [pageState, setPageState] = useState({ query: "", page: 1 });
  const [pageSize, setPageSize] = useState(10);
  const [selectedRow, setSelectedRow] = useState<StockRow | null>(null);

  const rows = useMemo<StockRow[]>(
    () =>
      effectiveWmsRows.map((entry, index) => {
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
          data: entry.data,
        };
      }),
    [effectiveWmsRows],
  );

  const filteredRows = useMemo(() => {
    const query = stockSearchQuery.trim().toLocaleLowerCase("id-ID");
    if (!query) return rows;

    return rows.filter((row) =>
      Object.values(row.data).some((value) =>
        String(value ?? "").toLocaleLowerCase("id-ID").includes(query),
      ),
    );
  }, [rows, stockSearchQuery]);

  const sortedRows = useMemo(() => {
    const sorted = [...filteredRows].sort((a, b) => {
      const left = a[sortKey];
      const right = b[sortKey];
      let comparison = 0;

      if (typeof left === "number" && typeof right === "number") {
        comparison = left - right;
      } else {
        comparison = String(left ?? "").localeCompare(String(right ?? ""), "id-ID", {
          numeric: true,
          sensitivity: "base",
        });
      }

      return sortDirection === "asc" ? comparison : -comparison;
    });
    return sorted;
  }, [filteredRows, sortKey, sortDirection]);

  const totalPages = Math.max(1, Math.ceil(sortedRows.length / pageSize));
  const currentPage = pageState.query === stockSearchQuery
    ? Math.min(pageState.page, totalPages)
    : 1;
  const paginatedRows = sortedRows.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  function changePage(page: number) {
    setPageState({ query: stockSearchQuery, page });
  }

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDirection((current) => (current === "asc" ? "desc" : "asc"));
      return;
    }
    setSortKey(key);
    setSortDirection("asc");
  }

  function renderSortButton(label: string, key: SortKey, alignRight = false) {
    const active = sortKey === key;
    const SortIcon = active
      ? sortDirection === "asc"
        ? ArrowUp
        : ArrowDown
      : ArrowUpDown;

    return (
      <button
        type="button"
        onClick={() => toggleSort(key)}
        className={`inline-flex items-center gap-1.5 hover:text-foreground ${alignRight ? "ml-auto" : ""}`}
        aria-label={`Urutkan berdasarkan ${label}`}
        aria-sort={active ? (sortDirection === "asc" ? "ascending" : "descending") : "none"}
      >
        {label}
        <SortIcon className="h-3 w-3" />
      </button>
    );
  }

  return (
    <>
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-3">
          <CardTitle>Daftar Stock</CardTitle>
          <span className="shrink-0 rounded-md bg-muted px-2.5 py-1 text-xs font-semibold text-muted-foreground">
            {formatNumber(filteredRows.length)} dari {formatNumber(rows.length)} baris
          </span>
        </CardHeader>

        <CardContent className="space-y-4">
          {workspaceError && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-xs font-medium text-destructive"
            >
              <span>{workspaceError}</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void refreshWorkspace()}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Muat Ulang
              </Button>
            </div>
          )}
          {!hasHydratedWorkspace ? (
            <div className="flex items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-muted/20 px-4 py-12 text-xs text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Memuat data stock dari Firebase...
            </div>
          ) : rows.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border bg-muted/20 px-4 py-12 text-center">
              <p className="text-sm font-medium text-foreground">Belum ada data stock</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Impor WMS Inventory terlebih dahulu untuk melihat daftar stock.
              </p>
            </div>
          ) : filteredRows.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border bg-muted/20 px-4 py-12 text-center">
              <p className="text-sm font-medium text-foreground">Stock tidak ditemukan</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Tidak ada data yang cocok dengan kata kunci pencarian.
              </p>
            </div>
          ) : (
            <>
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="data-table w-full border-collapse text-left text-xs">
                  <thead className="border-b border-border bg-muted/60 text-muted-foreground">
                    <tr>
                      <th scope="col" className="px-3 py-3 text-center">
                        {renderSortButton("Nomor", "number")}
                      </th>
                      <th scope="col" className="px-3 py-3">{renderSortButton("Lokasi", "location")}</th>
                      <th scope="col" className="px-3 py-3">{renderSortButton("Zona", "zone")}</th>
                      <th scope="col" className="px-3 py-3">{renderSortButton("Part Number", "productNo")}</th>
                      <th scope="col" className="min-w-56 px-3 py-3">{renderSortButton("Nama Barang", "productName")}</th>
                      <th scope="col" className="px-3 py-3 text-right">{renderSortButton("Available Quantity", "availableQty", true)}</th>
                      <th scope="col" className="px-3 py-3 text-right">{renderSortButton("PI Plan Qty", "piPlanQty", true)}</th>
                      <th scope="col" className="px-3 py-3 text-right">{renderSortButton("Remain Quantity", "remainQty", true)}</th>
                      <th scope="col" className="px-3 py-3 text-center">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border bg-card">
                    {paginatedRows.map((row, index) => (
                      <tr key={row.key} className="hover:bg-muted/30">
                        <td className="whitespace-nowrap px-3 py-3 text-center text-muted-foreground">
                          {formatNumber((currentPage - 1) * pageSize + index + 1)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 font-mono text-foreground">{row.location}</td>
                        <td className="whitespace-nowrap px-3 py-3">{row.zone}</td>
                        <td className="whitespace-nowrap px-3 py-3 font-medium text-foreground">{row.productNo}</td>
                        <td className="min-w-56 px-3 py-3 text-foreground">{row.productName}</td>
                        <td className="whitespace-nowrap px-3 py-3 text-right font-mono tabular-nums">{formatQuantity(row.availableQty)}</td>
                        <td
                          className={`whitespace-nowrap px-3 py-3 text-right font-mono tabular-nums ${
                            typeof row.piPlanQty === "number" &&
                            Number.isFinite(row.piPlanQty) &&
                            row.piPlanQty > 0
                              ? "font-bold text-destructive"
                              : "text-foreground"
                          }`}
                        >
                          {formatQuantity(row.piPlanQty)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-right font-mono tabular-nums">{formatQuantity(row.remainQty)}</td>
                        <td className="whitespace-nowrap px-3 py-2 text-center">
                          <Button type="button" variant="outline" size="sm" onClick={() => setSelectedRow(row)}>
                            Detail
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="mt-4 flex flex-col gap-3 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-2">
                  <span>Baris per halaman</span>
                  <select
                    value={pageSize}
                    onChange={(event) => {
                      setPageSize(Number(event.target.value));
                      setPageState({ query: stockSearchQuery, page: 1 });
                    }}
                    className="h-8 rounded-md border border-border bg-background px-2 text-foreground"
                    aria-label="Jumlah baris per halaman"
                  >
                    {[10, 25, 50].map((size) => (
                      <option key={size} value={size}>{size}</option>
                    ))}
                  </select>
                  <span>
                    Menampilkan {formatNumber((currentPage - 1) * pageSize + 1)}–
                    {formatNumber(Math.min(currentPage * pageSize, sortedRows.length))} dari{" "}
                    {formatNumber(sortedRows.length)}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    onClick={() => changePage(Math.max(1, currentPage - 1))}
                    disabled={currentPage === 1}
                    aria-label="Halaman sebelumnya"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  <span className="min-w-20 text-center">
                    Halaman {currentPage} dari {totalPages}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    onClick={() => changePage(Math.min(totalPages, currentPage + 1))}
                    disabled={currentPage === totalPages}
                    aria-label="Halaman berikutnya"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {selectedRow && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setSelectedRow(null);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="stock-detail-title"
            className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-border bg-card shadow-modal"
          >
            <div className="sticky top-0 flex items-start justify-between border-b border-border bg-card px-5 py-4">
              <div>
                <h2 id="stock-detail-title" className="text-base font-semibold text-foreground">
                  Detail Stock
                </h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  {selectedRow.data.productNo || "—"} · {selectedRow.data.locationNo || "—"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRow(null)}
                className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label="Tutup detail"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-2">
              {detailFields.map((field) => (
                <div key={field.key} className="min-w-0 rounded-lg border border-border bg-muted/20 px-3 py-2.5">
                  <p className="text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {field.label}
                  </p>
                  <p
                    className={`mt-1 break-words text-sm ${
                      field.key === "piPlanQty" &&
                      typeof selectedRow.data.piPlanQty === "number" &&
                      Number.isFinite(selectedRow.data.piPlanQty) &&
                      selectedRow.data.piPlanQty > 0
                        ? "font-mono font-bold tabular-nums text-destructive"
                        : field.key === "piPlanQty"
                          ? "font-mono font-medium tabular-nums text-foreground"
                          : "font-medium text-foreground"
                    }`}
                  >
                    {displayValue(selectedRow.data[field.key] as string | number | undefined)}
                  </p>
                </div>
              ))}
            </div>

            <div className="flex justify-end border-t border-border px-5 py-3">
              <Button type="button" variant="outline" onClick={() => setSelectedRow(null)}>
                Tutup
              </Button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}

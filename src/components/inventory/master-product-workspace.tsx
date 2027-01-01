"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Boxes,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileSpreadsheet,
  RotateCcw,
  Search,
} from "lucide-react";
import { usePickplan } from "@/components/pickplan/pickplan-provider";
import {
  Badge,
  Button,
  buttonVariants,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
} from "@/components/ui";
import { formatNumber } from "@/lib/format";
import { buildMasterProducts } from "@/modules/inventory";

const PAGE_SIZE_OPTIONS = [25, 50, 100] as const;

function formatSkuUnitQty(value?: number): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 4,
  }).format(value);
}

export function MasterProductWorkspace() {
  const router = useRouter();
  const { wmsRows, wmsUppMap, hasHydratedWorkspace, setStockSearchQuery } =
    usePickplan();

  const [searchQuery, setSearchQuery] = useState("");
  const [gradeFilter, setGradeFilter] = useState("");
  const [zoneFilter, setZoneFilter] = useState("");
  const [pageSize, setPageSize] = useState<number>(50);
  const [page, setPage] = useState(1);

  const products = useMemo(
    () => buildMasterProducts(wmsRows, wmsUppMap),
    [wmsRows, wmsUppMap],
  );

  const distinctGrades = useMemo(() => {
    const set = new Set<string>();
    for (const item of products) {
      for (const grade of item.grades) set.add(grade);
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [products]);

  const distinctZones = useMemo(() => {
    const set = new Set<string>();
    for (const item of products) {
      for (const zone of item.zones) set.add(zone);
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [products]);

  const productsWithUppCount = useMemo(
    () => products.filter((item) => item.skuUnitQty !== undefined).length,
    [products],
  );

  const totalAvailableQty = useMemo(
    () => products.reduce((sum, item) => sum + item.totalAvailableQty, 0),
    [products],
  );

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((item) => {
      if (gradeFilter && !item.grades.includes(gradeFilter)) return false;
      if (zoneFilter && !item.zones.includes(zoneFilter)) return false;
      if (q) {
        const hit =
          item.productNo.toLowerCase().includes(q) ||
          item.productName.toLowerCase().includes(q) ||
          item.grades.some((g) => g.toLowerCase().includes(q)) ||
          item.states.some((s) => s.toLowerCase().includes(q)) ||
          item.zones.some((z) => z.toLowerCase().includes(q));
        if (!hit) return false;
      }
      return true;
    });
  }, [products, searchQuery, gradeFilter, zoneFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageRows = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredProducts.slice(start, start + pageSize);
  }, [filteredProducts, safePage, pageSize]);

  const hasFilters = Boolean(searchQuery.trim() || gradeFilter || zoneFilter);

  function resetFilters() {
    setSearchQuery("");
    setGradeFilter("");
    setZoneFilter("");
    setPage(1);
  }

  function handleOpenStock(productNo: string) {
    setStockSearchQuery(productNo);
    router.push("/stock");
  }

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardContent className="flex items-center justify-between py-4">
            <div>
              <p className="text-xs font-medium text-muted-foreground">
                Total SKU / Product
              </p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">
                {formatNumber(products.length)}
              </p>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Boxes className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center justify-between py-4">
            <div>
              <p className="text-xs font-medium text-muted-foreground">
                SKU dengan UPP
              </p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">
                {formatNumber(productsWithUppCount)}
              </p>
            </div>
            <Badge variant="info">SKU Unit Qty</Badge>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center justify-between py-4">
            <div>
              <p className="text-xs font-medium text-muted-foreground">
                Total Available Qty
              </p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">
                {formatNumber(totalAvailableQty)}
              </p>
            </div>
            <Badge variant="success">Stock WMS</Badge>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="gap-3 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <CardTitle className="text-base">
              Daftar SKU &amp; Item Stock WMS
            </CardTitle>
            <CardDescription>
              Ringkasan seluruh SKU unik yang terdaftar pada data Stock WMS
              aktif beserta SKU Unit Qty (UPP), jumlah lokasi, dan total stok.
            </CardDescription>
          </div>
          <Link
            href="/stock"
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            Buka Stock WMS
          </Link>
        </CardHeader>

        <CardContent className="space-y-4 pt-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchQuery}
                onChange={(event) => {
                  setSearchQuery(event.target.value);
                  setPage(1);
                }}
                placeholder="Cari Product No, Product Name, Grade, State, atau Zone..."
                className="h-8 pl-8 text-xs"
              />
            </div>

            {distinctGrades.length > 0 && (
              <select
                value={gradeFilter}
                onChange={(event) => {
                  setGradeFilter(event.target.value);
                  setPage(1);
                }}
                aria-label="Filter Grade"
                className="h-8 rounded-md border border-input bg-card px-2.5 text-xs text-foreground"
              >
                <option value="">Semua Grade</option>
                {distinctGrades.map((grade) => (
                  <option key={grade} value={grade}>
                    {grade}
                  </option>
                ))}
              </select>
            )}

            {distinctZones.length > 0 && (
              <select
                value={zoneFilter}
                onChange={(event) => {
                  setZoneFilter(event.target.value);
                  setPage(1);
                }}
                aria-label="Filter Zone"
                className="h-8 rounded-md border border-input bg-card px-2.5 font-mono text-xs text-foreground"
              >
                <option value="">Semua Zone</option>
                {distinctZones.map((zone) => (
                  <option key={zone} value={zone}>
                    {zone}
                  </option>
                ))}
              </select>
            )}

            <select
              value={pageSize}
              onChange={(event) => {
                setPageSize(Number(event.target.value));
                setPage(1);
              }}
              aria-label="Jumlah baris per halaman"
              className="h-8 rounded-md border border-input bg-card px-2.5 text-xs text-foreground"
            >
              {PAGE_SIZE_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {option} / halaman
                </option>
              ))}
            </select>

            {hasFilters && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={resetFilters}
                className="h-8 px-2.5 text-xs text-muted-foreground"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset
              </Button>
            )}
          </div>

          {!hasHydratedWorkspace ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              Memuat data Master Product...
            </div>
          ) : products.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-border py-12 text-center">
              <FileSpreadsheet className="h-8 w-8 text-muted-foreground/70" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-foreground">
                  Belum ada data Stock WMS
                </p>
                <p className="text-xs text-muted-foreground">
                  Impor file Stock WMS di halaman Impor &amp; Validasi agar
                  seluruh SKU dan Item tampil otomatis di Master Product.
                </p>
              </div>
              <Link href="/" className={buttonVariants({ size: "sm" })}>
                Ke Impor &amp; Validasi
              </Link>
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border py-10 text-center text-xs text-muted-foreground">
              Tidak ada SKU atau item yang cocok dengan filter pencarian.
            </div>
          ) : (
            <>
              <div className="overflow-hidden rounded-lg border border-border">
                <div className="overflow-x-auto">
                  <table className="data-table w-full border-collapse text-left text-xs">
                    <thead className="border-b border-border bg-muted/50">
                      <tr>
                        <th className="w-12 px-3 py-2.5 text-center">No</th>
                        <th className="px-4 py-2.5">Product No</th>
                        <th className="px-4 py-2.5">Product Name</th>
                        <th className="px-4 py-2.5 text-right">SKU Unit Qty</th>
                        <th className="px-4 py-2.5">Grade</th>
                        <th className="px-4 py-2.5">State</th>
                        <th className="px-4 py-2.5 text-right">Lokasi</th>
                        <th className="px-4 py-2.5 text-right">Lot</th>
                        <th className="px-4 py-2.5 text-right">
                          Available Qty
                        </th>
                        <th className="w-24 px-4 py-2.5 text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {pageRows.map((item, idx) => (
                        <tr
                          key={item.productNo}
                          className="transition-colors hover:bg-muted/30"
                        >
                          <td className="px-3 py-2.5 text-center font-mono text-2xs text-muted-foreground tabular-nums">
                            {(safePage - 1) * pageSize + idx + 1}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 font-mono font-semibold text-foreground">
                            {item.productNo}
                          </td>
                          <td className="min-w-[220px] max-w-[360px] px-4 py-2.5 text-foreground">
                            {item.productName || "—"}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums text-foreground">
                            {formatSkuUnitQty(item.skuUnitQty)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5">
                            {item.grades.length > 0 ? (
                              <div className="flex flex-wrap gap-1">
                                {item.grades.map((grade) => (
                                  <Badge key={grade} variant="outline">
                                    {grade}
                                  </Badge>
                                ))}
                              </div>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-muted-foreground">
                            {item.states.length > 0
                              ? item.states.join(", ")
                              : "—"}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums text-muted-foreground">
                            {formatNumber(item.locationCount)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums text-muted-foreground">
                            {formatNumber(item.lotCount)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-foreground">
                            {formatNumber(item.totalAvailableQty)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => handleOpenStock(item.productNo)}
                              className="inline-flex items-center gap-1 rounded px-2 py-1 text-2xs font-medium text-primary hover:bg-primary/10"
                              aria-label={`Lihat stok ${item.productNo}`}
                            >
                              Stok
                              <ExternalLink className="h-3 w-3" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span className="tabular-nums">
                  Menampilkan{" "}
                  <strong className="text-foreground">
                    {(safePage - 1) * pageSize + 1}–
                    {Math.min(safePage * pageSize, filteredProducts.length)}
                  </strong>{" "}
                  dari{" "}
                  <strong className="text-foreground">
                    {formatNumber(filteredProducts.length)}
                  </strong>{" "}
                  SKU
                </span>
                {totalPages > 1 && (
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 w-7 p-0"
                      disabled={safePage <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      aria-label="Halaman sebelumnya"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </Button>
                    <span className="px-2 font-mono tabular-nums text-foreground">
                      {safePage} / {totalPages}
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 w-7 p-0"
                      disabled={safePage >= totalPages}
                      onClick={() =>
                        setPage((p) => Math.min(totalPages, p + 1))
                      }
                      aria-label="Halaman berikutnya"
                    >
                      <ChevronRight className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                )}
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

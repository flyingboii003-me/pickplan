"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Plus, RotateCcw, Search, X } from "lucide-react";
import { Badge, Button } from "@/components/ui";
import { formatNumber, getLocationTypeLabel } from "@/lib/format";
import {
  ELIGIBLE_PRODUCT_GRADE,
  ELIGIBLE_PRODUCT_STATE,
} from "@/modules/inventory";
import {
  getEligibleLocationOptions,
  type EligibleLocationOption,
  type ReviewAllocationRow,
} from "@/modules/picking";
import type { EligibleStockGroup } from "@/types";

export interface AllocationModalSkuOption {
  productNo: string;
  productName: string;
  shortageQty: number;
  planQty?: number;
}

export interface AllocationSelectionItem {
  locationNo: string;
  qty: number;
}

interface AllocationEditorModalProps {
  mode: "edit" | "add";
  contactOrderNo: string;
  initialRow?: ReviewAllocationRow;
  skuOptions: readonly AllocationModalSkuOption[];
  allRows: readonly ReviewAllocationRow[];
  stockPool: Map<string, EligibleStockGroup[]>;
  onClose: () => void;
  onConfirm: (payload: {
    contactOrderNo: string;
    productNo: string;
    selections: AllocationSelectionItem[];
  }) => string | null;
}

function getSourceFieldSummary(
  option: EligibleLocationOption,
  field: "lotNo" | "invenNo" | "palletNo" | "productionDate" | "expiryDate",
): string {
  const values = [
    ...new Set(
      option.sources
        .map((source) => source[field]?.trim())
        .filter((value): value is string => Boolean(value)),
    ),
  ];
  return values.length > 0 ? values.join(", ") : "—";
}

function formatSkuUnitQty(value?: number): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 4,
  }).format(value);
}

function ReadOnlyField({
  label,
  value,
  alignRight = false,
  mono = false,
  highlight = false,
  className = "",
}: {
  label: string;
  value: string;
  alignRight?: boolean;
  mono?: boolean;
  highlight?: boolean;
  className?: string;
}) {
  return (
    <div className={`flex items-center gap-2 ${className}`}>
      <span className="w-28 shrink-0 text-xs font-medium text-muted-foreground">
        {label}
      </span>
      <div
        className={`flex h-8 min-w-0 flex-1 items-center rounded-md border px-2.5 text-xs ${
          highlight
            ? "border-primary/40 bg-primary/10 font-bold text-primary"
            : "border-border bg-muted/60 font-medium text-foreground"
        } ${alignRight ? "justify-end tabular-nums" : ""} ${mono ? "font-mono" : ""}`}
      >
        <span className="truncate">{value}</span>
      </div>
    </div>
  );
}

export function AllocationEditorModal({
  mode,
  contactOrderNo,
  initialRow,
  skuOptions,
  allRows,
  stockPool,
  onClose,
  onConfirm,
}: AllocationEditorModalProps) {
  const [selectedProductNo, setSelectedProductNo] = useState(
    initialRow?.productNo ?? skuOptions[0]?.productNo ?? "",
  );
  const [selectedQtyMap, setSelectedQtyMap] = useState<Record<string, string>>(
    () => {
      if (mode === "edit" && initialRow && initialRow.qty > 0) {
        return { [initialRow.locationNo]: String(initialRow.qty) };
      }
      return {};
    },
  );
  const [lotFilterInput, setLotFilterInput] = useState("");
  const [locationFilterInput, setLocationFilterInput] = useState("");
  const [appliedLotFilter, setAppliedLotFilter] = useState("");
  const [appliedLocationFilter, setAppliedLocationFilter] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const activeSku = useMemo(
    () =>
      skuOptions.find((item) => item.productNo === selectedProductNo) ??
      (initialRow
        ? {
            productNo: initialRow.productNo,
            productName: initialRow.productName,
            shortageQty: 0,
            planQty: initialRow.qty,
          }
        : null),
    [skuOptions, selectedProductNo, initialRow],
  );

  const locationOptions = useMemo(() => {
    if (!selectedProductNo) return [];
    return getEligibleLocationOptions(
      stockPool,
      selectedProductNo,
      allRows,
      mode === "edit" ? initialRow?.rowId : undefined,
    );
  }, [stockPool, selectedProductNo, allRows, mode, initialRow]);

  const filteredOptions = useMemo(() => {
    const lotQuery = appliedLotFilter.trim().toLowerCase();
    const locQuery = appliedLocationFilter.trim().toLowerCase();
    return locationOptions.filter((option) => {
      if (locQuery && !option.locationNo.toLowerCase().includes(locQuery)) {
        return false;
      }
      if (lotQuery) {
        const lotSummary = getSourceFieldSummary(option, "lotNo").toLowerCase();
        if (!lotSummary.includes(lotQuery)) return false;
      }
      return true;
    });
  }, [locationOptions, appliedLotFilter, appliedLocationFilter]);

  const optionByLocationNo = useMemo(
    () => new Map(locationOptions.map((option) => [option.locationNo, option])),
    [locationOptions],
  );

  const totalAvailableFiltered = useMemo(
    () =>
      filteredOptions.reduce(
        (sum, option) => sum + Math.max(0, option.remainingQty),
        0,
      ),
    [filteredOptions],
  );

  const selectedEntries = useMemo(() => {
    const entries: Array<{
      locationNo: string;
      qtyText: string;
      parsedQty: number;
      maxQty: number;
    }> = [];
    for (const [locationNo, qtyText] of Object.entries(selectedQtyMap)) {
      const option = optionByLocationNo.get(locationNo);
      if (!option) continue;
      const parsedQty = Number(qtyText);
      entries.push({
        locationNo,
        qtyText,
        parsedQty: Number.isFinite(parsedQty) ? parsedQty : 0,
        maxQty: option.remainingQty,
      });
    }
    return entries;
  }, [selectedQtyMap, optionByLocationNo]);

  const selectedPlanQty = useMemo(
    () =>
      selectedEntries.reduce(
        (sum, entry) =>
          sum + (Number.isFinite(entry.parsedQty) && entry.parsedQty > 0 ? entry.parsedQty : 0),
        0,
      ),
    [selectedEntries],
  );

  const alreadyPickedQty = useMemo(() => {
    if (!selectedProductNo) return 0;
    return allRows.reduce((sum, row) => {
      if (row.contactOrderNo !== contactOrderNo) return sum;
      if (row.productNo !== selectedProductNo) return sum;
      if (mode === "edit" && initialRow && row.rowId === initialRow.rowId) {
        return sum;
      }
      return sum + (Number.isFinite(row.qty) && row.qty > 0 ? row.qty : 0);
    }, 0);
  }, [allRows, contactOrderNo, selectedProductNo, mode, initialRow]);

  const totalSelectedQty = alreadyPickedQty + selectedPlanQty;

  const planQty = useMemo(() => {
    if (activeSku?.planQty && activeSku.planQty > 0) return activeSku.planQty;
    if (activeSku?.shortageQty && activeSku.shortageQty > 0) return activeSku.shortageQty;
    return initialRow?.qty ?? 0;
  }, [activeSku, initialRow]);

  const hasActiveFilter = Boolean(
    appliedLotFilter.trim() || appliedLocationFilter.trim(),
  );

  function handleApplySearch() {
    setAppliedLotFilter(lotFilterInput);
    setAppliedLocationFilter(locationFilterInput);
  }

  function handleClearSearch() {
    setLotFilterInput("");
    setLocationFilterInput("");
    setAppliedLotFilter("");
    setAppliedLocationFilter("");
  }

  function handleSkuChange(nextProductNo: string) {
    setSelectedProductNo(nextProductNo);
    setSelectedQtyMap({});
    setError(null);
  }

  function handleToggleRow(option: EligibleLocationOption) {
    if (option.remainingQty <= 0 && !(option.locationNo in selectedQtyMap)) {
      return;
    }

    setError(null);
    setSelectedQtyMap((prev) => {
      if (option.locationNo in prev) {
        const next = { ...prev };
        delete next[option.locationNo];
        return next;
      }

      const currentSelectedTotal = Object.entries(prev).reduce((sum, [, value]) => {
        const n = Number(value);
        return sum + (Number.isFinite(n) && n > 0 ? n : 0);
      }, 0);
      const remainingNeed =
        planQty > 0
          ? Math.max(1, planQty - alreadyPickedQty - currentSelectedTotal)
          : option.remainingQty;
      const defaultQty = Math.max(
        1,
        Math.min(option.remainingQty, remainingNeed),
      );

      return {
        ...prev,
        [option.locationNo]: String(defaultQty),
      };
    });
  }

  function handleQtyChange(option: EligibleLocationOption, rawValue: string) {
    setError(null);
    if (rawValue === "") {
      setSelectedQtyMap((prev) => ({ ...prev, [option.locationNo]: "" }));
      return;
    }
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed)) return;

    setSelectedQtyMap((prev) => ({
      ...prev,
      [option.locationNo]: String(Math.floor(parsed)),
    }));
  }

  function handleSubmit() {
    if (!selectedProductNo) {
      setError("Pilih SKU terlebih dahulu.");
      return;
    }
    if (selectedEntries.length === 0) {
      setError("Centang minimal satu lokasi stok eligible.");
      return;
    }

    const selections: AllocationSelectionItem[] = [];
    for (const entry of selectedEntries) {
      if (entry.maxQty <= 0) {
        setError(`Sisa stok di ${entry.locationNo} sudah habis.`);
        return;
      }
      if (!Number.isInteger(entry.parsedQty) || entry.parsedQty <= 0) {
        setError(`Pick Qty di ${entry.locationNo} harus berupa angka bulat lebih dari 0.`);
        return;
      }
      if (entry.parsedQty > entry.maxQty) {
        setError(
          `Pick Qty di ${entry.locationNo} melebihi sisa stok (maks. ${formatNumber(entry.maxQty)} karton).`,
        );
        return;
      }
      selections.push({
        locationNo: entry.locationNo,
        qty: entry.parsedQty,
      });
    }

    const submitError = onConfirm({
      contactOrderNo,
      productNo: selectedProductNo,
      selections,
    });

    if (submitError) {
      setError(submitError);
      return;
    }

    onClose();
  }

  const allVisibleSelectableChecked =
    filteredOptions.some((opt) => opt.remainingQty > 0) &&
    filteredOptions
      .filter((opt) => opt.remainingQty > 0)
      .every((opt) => opt.locationNo in selectedQtyMap);

  function handleToggleAllVisible() {
    const selectable = filteredOptions.filter((opt) => opt.remainingQty > 0);
    if (selectable.length === 0) return;

    setError(null);
    if (allVisibleSelectableChecked) {
      setSelectedQtyMap((prev) => {
        const next = { ...prev };
        for (const opt of selectable) {
          delete next[opt.locationNo];
        }
        return next;
      });
      return;
    }

    setSelectedQtyMap((prev) => {
      const next = { ...prev };
      for (const opt of selectable) {
        if (!(opt.locationNo in next)) {
          next[opt.locationNo] = String(opt.remainingQty);
        }
      }
      return next;
    });
  }

  const qtyDiff = planQty > 0 ? totalSelectedQty - planQty : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-5 print:hidden"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="allocation-editor-title"
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-border bg-card shadow-modal"
      >
        <div className="flex items-center justify-between gap-3 border-b border-border bg-muted/40 px-5 py-3.5">
          <div className="min-w-0">
            <h2
              id="allocation-editor-title"
              className="text-sm font-bold tracking-tight text-foreground sm:text-base"
            >
              {mode === "edit" ? "Manual Picking Plan — Ubah Lokasi & Qty" : "Manual Picking Plan — Tambah Alokasi"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <div className="grid gap-2.5 rounded-lg border border-border bg-background p-3.5 lg:grid-cols-2 lg:gap-x-6">
            <div className="flex items-center gap-2 lg:col-span-2">
              <span className="w-28 shrink-0 text-xs font-medium text-muted-foreground">
                Product No
              </span>
              <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[minmax(0,220px)_1fr]">
                {mode === "edit" && activeSku ? (
                  <div className="flex h-8 items-center rounded-md border border-border bg-muted/60 px-2.5 font-mono text-xs font-semibold text-foreground">
                    <span className="truncate">{activeSku.productNo}</span>
                  </div>
                ) : (
                  <select
                    value={selectedProductNo}
                    onChange={(event) => handleSkuChange(event.target.value)}
                    aria-label="Pilih Product No"
                    className="h-8 w-full rounded-md border border-input bg-card px-2 font-mono text-xs text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
                  >
                    {skuOptions.map((sku) => (
                      <option key={sku.productNo} value={sku.productNo}>
                        {sku.productNo}
                      </option>
                    ))}
                  </select>
                )}
                <div className="flex h-8 items-center rounded-md border border-border bg-muted/60 px-2.5 text-xs font-medium text-foreground">
                  <span className="truncate">
                    {activeSku?.productName || "—"}
                  </span>
                </div>
              </div>
            </div>

            <ReadOnlyField
              label="Product Grade"
              value={ELIGIBLE_PRODUCT_GRADE}
            />
            <ReadOnlyField
              label="Product State"
              value={ELIGIBLE_PRODUCT_STATE}
            />

            <div className="flex items-center gap-2">
              <label
                htmlFor="modal-lot-filter"
                className="w-28 shrink-0 text-xs font-medium text-muted-foreground"
              >
                Lot No
              </label>
              <input
                id="modal-lot-filter"
                type="text"
                value={lotFilterInput}
                onChange={(event) => setLotFilterInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    handleApplySearch();
                  }
                }}
                placeholder="Filter Lot No..."
                className="h-8 min-w-0 flex-1 rounded-md border border-input bg-card px-2.5 font-mono text-xs text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
              />
            </div>

            <ReadOnlyField
              label="Shipment"
              value={contactOrderNo}
              mono
            />

            <ReadOnlyField
              label="Plan Qty"
              value={`${formatNumber(planQty)} krt`}
              alignRight
              mono
            />

            <div className="flex items-center gap-2">
              <label
                htmlFor="modal-location-filter"
                className="w-28 shrink-0 text-xs font-medium text-muted-foreground"
              >
                Location No
              </label>
              <div className="flex min-w-0 flex-1 items-center gap-1.5">
                <input
                  id="modal-location-filter"
                  type="text"
                  value={locationFilterInput}
                  onChange={(event) => setLocationFilterInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      handleApplySearch();
                    }
                  }}
                  placeholder="Contoh: NK-01, STG-A..."
                  className="h-8 min-w-0 flex-1 rounded-md border border-input bg-card px-2.5 font-mono text-xs text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleApplySearch}
                  className="h-8 shrink-0 px-2.5 text-xs"
                >
                  <Search className="h-3.5 w-3.5" />
                  Cari
                </Button>
                {hasActiveFilter && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={handleClearSearch}
                    aria-label="Reset filter"
                    className="h-8 w-8 shrink-0 p-0 text-muted-foreground hover:text-foreground"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
            </div>

            <ReadOnlyField
              label="Selected Qty"
              value={`${formatNumber(totalSelectedQty)} krt`}
              alignRight
              mono
              highlight={totalSelectedQty > 0}
            />

            {planQty > 0 && (
              <div className="flex flex-wrap items-center gap-2 lg:justify-end">
                {alreadyPickedQty > 0 && (
                  <span className="text-2xs text-muted-foreground tabular-nums">
                    Sudah dipick {formatNumber(alreadyPickedQty)} + pilihan ini{" "}
                    {formatNumber(selectedPlanQty)} krt
                  </span>
                )}
                {qtyDiff === 0 ? (
                  <Badge variant="success">Sesuai Plan Qty</Badge>
                ) : qtyDiff < 0 ? (
                  <Badge variant="warning">
                    Kurang {formatNumber(Math.abs(qtyDiff))} krt
                  </Badge>
                ) : (
                  <Badge variant="destructive">
                    Lebih +{formatNumber(qtyDiff)} krt
                  </Badge>
                )}
              </div>
            )}

            {planQty > 0 && qtyDiff !== 0 && (
              <div
                role="alert"
                className={`flex items-start gap-2 rounded-md border px-3 py-2 text-xs font-medium lg:col-span-2 ${
                  qtyDiff > 0
                    ? "border-destructive/30 bg-destructive/10 text-destructive"
                    : "border-warning/40 bg-warning/10 text-foreground"
                }`}
              >
                <AlertTriangle
                  className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                    qtyDiff > 0 ? "text-destructive" : "text-warning"
                  }`}
                />
                <span>
                  {qtyDiff > 0
                    ? `Peringatan: total qty picking untuk SKU ${selectedProductNo} (${formatNumber(totalSelectedQty)} krt) melampaui permintaan shipment (${formatNumber(planQty)} krt) sebanyak ${formatNumber(qtyDiff)} krt.`
                    : `Peringatan: total qty picking untuk SKU ${selectedProductNo} (${formatNumber(totalSelectedQty)} krt) masih kurang ${formatNumber(Math.abs(qtyDiff))} krt dari permintaan shipment (${formatNumber(planQty)} krt).`}
                </span>
              </div>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="text-xs font-bold text-primary">
                  Inventory List
                </h3>
                <span className="text-2xs text-muted-foreground tabular-nums">
                  {filteredOptions.length} lokasi · Total sisa{" "}
                  <strong className="text-foreground">
                    {formatNumber(totalAvailableFiltered)}
                  </strong>{" "}
                  krt
                </span>
              </div>
              <span className="text-2xs text-muted-foreground tabular-nums">
                Terpilih:{" "}
                <strong className="text-primary">
                  {selectedEntries.length} lokasi
                </strong>{" "}
                ({formatNumber(selectedPlanQty)} krt)
              </span>
            </div>

            {filteredOptions.length > 0 ? (
              <div className="overflow-hidden rounded-lg border border-border">
                <div className="max-h-[42vh] overflow-auto">
                  <table className="data-table w-full border-collapse text-left text-xs">
                    <thead className="sticky top-0 z-10 border-b border-border bg-muted text-muted-foreground">
                      <tr>
                        <th className="w-9 px-2 py-2 text-center">No</th>
                        <th className="w-9 px-2 py-2 text-center">
                          <input
                            type="checkbox"
                            checked={allVisibleSelectableChecked}
                            onChange={handleToggleAllVisible}
                            aria-label="Pilih semua lokasi tersedia"
                            className="h-3.5 w-3.5 rounded"
                          />
                        </th>
                        <th className="px-2.5 py-2 text-center">Level</th>
                        <th className="px-2.5 py-2">Location No</th>
                        <th className="px-2.5 py-2">Product No</th>
                        <th className="whitespace-nowrap px-2.5 py-2 text-right">
                          SKU Unit Qty
                        </th>
                        <th className="px-2.5 py-2 text-right">Sisa Qty</th>
                        <th className="px-2.5 py-2 text-right">PI Plan Qty</th>
                        <th className="bg-primary/15 px-2.5 py-2 text-right text-primary">
                          Pick Qty
                        </th>
                        <th className="whitespace-nowrap px-2.5 py-2">
                          Production Date
                        </th>
                        <th className="whitespace-nowrap px-2.5 py-2">
                          Expiry Date
                        </th>
                        <th className="px-2.5 py-2">Inven No</th>
                        <th className="px-2.5 py-2">Pallet No</th>
                        <th className="px-2.5 py-2">Product Grade</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {filteredOptions.map((option, index) => {
                        const isChecked = option.locationNo in selectedQtyMap;
                        const isUnavailable = option.remainingQty <= 0 && !isChecked;
                        const pickQtyValue = selectedQtyMap[option.locationNo] ?? "";
                        const numericPickQty = Number(pickQtyValue);
                        const isRowInvalid =
                          isChecked &&
                          (!Number.isInteger(numericPickQty) ||
                            numericPickQty <= 0 ||
                            numericPickQty > option.remainingQty);
                        const levelDisplay =
                          option.location.locationType === "staging"
                            ? "0"
                            : String(option.location.level ?? "—");
                        const typeLabel = getLocationTypeLabel(
                          option.location.locationType,
                          option.location.isDeep,
                        );

                        return (
                          <tr
                            key={option.locationNo}
                            onClick={() => handleToggleRow(option)}
                            className={`transition-colors ${
                              isUnavailable
                                ? "cursor-not-allowed bg-muted/40 opacity-55"
                                : isChecked
                                  ? "cursor-pointer bg-primary/5"
                                  : index % 2 === 1
                                    ? "cursor-pointer bg-success/5 hover:bg-muted/40"
                                    : "cursor-pointer bg-card hover:bg-muted/40"
                            }`}
                          >
                            <td className="px-2 py-2 text-center font-mono text-2xs text-muted-foreground tabular-nums">
                              {index + 1}
                            </td>
                            <td
                              className="px-2 py-2 text-center"
                              onClick={(event) => event.stopPropagation()}
                            >
                              <input
                                type="checkbox"
                                checked={isChecked}
                                disabled={isUnavailable}
                                onChange={() => handleToggleRow(option)}
                                aria-label={`Pilih lokasi ${option.locationNo}`}
                                className="h-3.5 w-3.5 rounded"
                              />
                            </td>
                            <td className="px-2.5 py-2 text-center font-mono tabular-nums text-foreground">
                              {levelDisplay}
                            </td>
                            <td className="whitespace-nowrap px-2.5 py-2">
                              <span className="font-mono font-semibold text-foreground">
                                {option.locationNo}
                              </span>
                              <span className="ml-1.5 text-2xs text-muted-foreground">
                                {typeLabel}
                              </span>
                            </td>
                            <td className="whitespace-nowrap px-2.5 py-2 font-mono text-muted-foreground">
                              {selectedProductNo}
                            </td>
                            <td className="whitespace-nowrap px-2.5 py-2 text-right font-mono tabular-nums text-foreground">
                              {formatSkuUnitQty(option.group.skuUnitQty)}
                            </td>
                            <td className="whitespace-nowrap px-2.5 py-2 text-right font-mono font-semibold tabular-nums text-foreground">
                              {option.remainingQty <= 0
                                ? "Habis"
                                : formatNumber(option.remainingQty)}
                            </td>
                            <td
                              className={`whitespace-nowrap px-2.5 py-2 text-right font-mono tabular-nums ${
                                Math.max(0, option.totalAvailableQty - option.remainingQty) > 0
                                  ? "font-bold text-destructive"
                                  : "text-foreground"
                              }`}
                            >
                              {formatNumber(
                                Math.max(0, option.totalAvailableQty - option.remainingQty),
                              )}
                            </td>
                            <td
                              className={`whitespace-nowrap px-2 py-1.5 text-right ${
                                isChecked ? "bg-primary/15" : "bg-primary/8"
                              }`}
                              onClick={(event) => event.stopPropagation()}
                            >
                              {isChecked ? (
                                <input
                                  type="number"
                                  min={1}
                                  max={option.remainingQty > 0 ? option.remainingQty : undefined}
                                  step={1}
                                  value={pickQtyValue}
                                  onChange={(event) =>
                                    handleQtyChange(option, event.target.value)
                                  }
                                  aria-label={`Pick Qty ${option.locationNo}`}
                                  className={`h-7 w-20 rounded border bg-card px-2 text-right font-mono text-xs font-bold outline-none tabular-nums focus-visible:ring-2 ${
                                    isRowInvalid
                                      ? "border-destructive text-destructive focus-visible:ring-destructive/30"
                                      : "border-primary/50 text-primary focus-visible:ring-ring/30"
                                  }`}
                                />
                              ) : (
                                <span className="font-mono text-2xs text-muted-foreground/80 tabular-nums">
                                  0
                                </span>
                              )}
                            </td>
                            <td className="whitespace-nowrap px-2.5 py-2 font-mono text-muted-foreground">
                              {getSourceFieldSummary(option, "productionDate")}
                            </td>
                            <td className="whitespace-nowrap px-2.5 py-2 font-mono text-muted-foreground">
                              {getSourceFieldSummary(option, "expiryDate")}
                            </td>
                            <td className="whitespace-nowrap px-2.5 py-2 font-mono text-muted-foreground">
                              {getSourceFieldSummary(option, "invenNo")}
                            </td>
                            <td className="whitespace-nowrap px-2.5 py-2 font-mono text-muted-foreground">
                              {getSourceFieldSummary(option, "palletNo")}
                            </td>
                            <td className="whitespace-nowrap px-2.5 py-2 text-muted-foreground">
                              {ELIGIBLE_PRODUCT_GRADE}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-xs text-muted-foreground">
                Tidak ada lokasi stok eligible yang cocok dengan filter.
              </div>
            )}
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive"
            >
              {error}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/30 px-5 py-3">
          <div className="text-xs text-muted-foreground tabular-nums">
            <strong className="text-foreground">
              {selectedEntries.length}
            </strong>{" "}
            lokasi dipilih · Pilihan ini{" "}
            <strong className="text-primary">
              {formatNumber(selectedPlanQty)} krt
            </strong>
            {alreadyPickedQty > 0 && (
              <>
                {" "}
                · Total shipment{" "}
                <strong
                  className={
                    planQty > 0 && qtyDiff > 0
                      ? "text-destructive"
                      : "text-foreground"
                  }
                >
                  {formatNumber(totalSelectedQty)} krt
                </strong>
              </>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              Batal
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleSubmit}
              disabled={selectedEntries.length === 0}
            >
              <Plus className="h-3.5 w-3.5" />
              {mode === "edit" ? "Simpan Perubahan" : "Tambahkan"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

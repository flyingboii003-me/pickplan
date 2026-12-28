"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, Minus, Plus, X } from "lucide-react";
import { Button } from "@/components/ui";
import {
  getEligibleLocationOptions,
  type ReviewAllocationRow,
} from "@/modules/picking";
import type { EligibleStockGroup } from "@/types";

export interface AllocationModalSkuOption {
  productNo: string;
  productName: string;
  shortageQty: number;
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
    locationNo: string;
    qty: number;
  }) => string | null;
}

function getLocationKindLabel(isStaging: boolean, isDeep: boolean): string {
  if (isStaging) return "Staging";
  if (isDeep) return "Double-Deep";
  return "Rak";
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
  const [selectedLocationNo, setSelectedLocationNo] = useState(
    initialRow?.locationNo ?? "",
  );
  const [qtyText, setQtyText] = useState(
    initialRow ? String(initialRow.qty > 0 ? initialRow.qty : 1) : "1",
  );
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

  const effectiveLocationNo = useMemo(() => {
    if (
      selectedLocationNo &&
      locationOptions.some(
        (opt) =>
          opt.locationNo === selectedLocationNo &&
          (opt.remainingQty > 0 || opt.locationNo === initialRow?.locationNo),
      )
    ) {
      return selectedLocationNo;
    }
    return (
      locationOptions.find((opt) => opt.remainingQty > 0)?.locationNo ??
      locationOptions[0]?.locationNo ??
      ""
    );
  }, [selectedLocationNo, locationOptions, initialRow]);

  const activeLocation = useMemo(
    () =>
      locationOptions.find((opt) => opt.locationNo === effectiveLocationNo) ??
      null,
    [locationOptions, effectiveLocationNo],
  );

  const maxQty = activeLocation?.remainingQty ?? 0;
  const parsedQty = Number(qtyText);

  function clampQtyValue(next: number) {
    if (maxQty <= 0) {
      setQtyText("0");
      return;
    }
    setQtyText(String(Math.max(1, Math.min(maxQty, Math.floor(next)))));
    setError(null);
  }

  function handleSelectLocation(locationNo: string, remainingQty: number) {
    setSelectedLocationNo(locationNo);
    setError(null);
    if (remainingQty <= 0) {
      setQtyText("0");
      return;
    }
    const current = Number(qtyText);
    if (!Number.isInteger(current) || current < 1) {
      setQtyText("1");
    } else if (current > remainingQty) {
      setQtyText(String(remainingQty));
    }
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedProductNo) {
      setError("Pilih SKU terlebih dahulu.");
      return;
    }
    if (!effectiveLocationNo || !activeLocation) {
      setError("Pilih lokasi stok eligible terlebih dahulu.");
      return;
    }
    if (maxQty <= 0) {
      setError("Sisa stok di lokasi ini sudah habis.");
      return;
    }
    if (!Number.isInteger(parsedQty) || parsedQty <= 0) {
      setError("Qty harus berupa angka bulat lebih dari 0.");
      return;
    }
    if (parsedQty > maxQty) {
      setError(`Qty melebihi sisa stok lokasi (maks. ${maxQty} karton).`);
      return;
    }

    const submitError = onConfirm({
      contactOrderNo,
      productNo: selectedProductNo,
      locationNo: effectiveLocationNo,
      qty: parsedQty,
    });

    if (submitError) {
      setError(submitError);
      return;
    }

    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 print:hidden"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="allocation-editor-title"
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-lg overflow-hidden rounded-xl border border-border bg-card shadow-modal"
      >
        <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
          <div className="min-w-0">
            <h2
              id="allocation-editor-title"
              className="text-base font-bold tracking-tight text-foreground"
            >
              {mode === "edit" ? "Ubah Lokasi & Qty" : "Tambah Item Alokasi"}
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Shipment{" "}
              <span className="font-mono font-semibold text-foreground">
                {contactOrderNo}
              </span>
              {activeSku && mode === "edit" && (
                <>
                  {" · "}
                  <span className="font-mono font-semibold text-foreground">
                    {activeSku.productNo}
                  </span>
                </>
              )}
            </p>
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

        <form onSubmit={handleSubmit} className="space-y-5 px-5 py-4">
          {mode === "edit" && activeSku ? (
            <div className="rounded-lg border border-border bg-muted/40 px-3.5 py-2.5">
              <p className="font-mono text-xs font-bold text-foreground">
                {activeSku.productNo}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {activeSku.productName}
              </p>
            </div>
          ) : (
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-foreground">
                1. Pilih SKU
              </span>
              <select
                value={selectedProductNo}
                onChange={(event) => {
                  setSelectedProductNo(event.target.value);
                  setSelectedLocationNo("");
                  setQtyText("1");
                  setError(null);
                }}
                className="h-10 w-full rounded-lg border border-input bg-background px-3 font-mono text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {skuOptions.map((sku) => (
                  <option key={sku.productNo} value={sku.productNo}>
                    {sku.productNo} — {sku.productName}
                  </option>
                ))}
              </select>
            </label>
          )}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-foreground">
                {mode === "edit" ? "1. Pilih Lokasi Eligible" : "2. Pilih Lokasi Eligible"}
              </span>
              <span className="text-2xs text-muted-foreground">
                Urut terdekat staging
              </span>
            </div>

            {locationOptions.length > 0 ? (
              <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                {locationOptions.map((option) => {
                  const isSelected = option.locationNo === effectiveLocationNo;
                  const isUnavailable = option.remainingQty <= 0;
                  const kind = getLocationKindLabel(
                    option.location.locationType === "staging",
                    option.location.isDeep,
                  );

                  return (
                    <button
                      key={option.locationNo}
                      type="button"
                      disabled={isUnavailable}
                      onClick={() =>
                        handleSelectLocation(
                          option.locationNo,
                          option.remainingQty,
                        )
                      }
                      className={`flex w-full items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-left transition-colors ${
                        isSelected
                          ? "border-primary bg-primary/5 ring-1 ring-primary"
                          : isUnavailable
                            ? "cursor-not-allowed border-border/60 bg-muted/30 opacity-55"
                            : "border-border bg-background hover:border-primary/40 hover:bg-muted/30"
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                            isSelected
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-border bg-card"
                          }`}
                        >
                          {isSelected && <Check className="h-3 w-3" />}
                        </span>
                        <div className="min-w-0">
                          <p className="font-mono text-xs font-bold text-foreground">
                            {option.locationNo}
                          </p>
                          <p className="text-2xs text-muted-foreground">{kind}</p>
                        </div>
                      </div>
                      <span className="shrink-0 text-right font-mono text-xs font-semibold text-foreground tabular-nums">
                        {isUnavailable
                          ? "Habis"
                          : `Sisa ${option.remainingQty} krt`}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
                Tidak ada stok eligible untuk SKU ini.
              </p>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-foreground">
                {mode === "edit" ? "2. Qty Picking (Karton)" : "3. Qty Picking (Karton)"}
              </span>
              <span className="text-2xs text-muted-foreground tabular-nums">
                Maks. {maxQty} krt
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center rounded-lg border border-input bg-background p-0.5">
                <button
                  type="button"
                  disabled={maxQty <= 0 || parsedQty <= 1}
                  onClick={() => clampQtyValue((Number.isFinite(parsedQty) ? parsedQty : 1) - 1)}
                  aria-label="Kurangi qty"
                  className="flex h-8 w-8 items-center justify-center rounded-md text-foreground transition-colors hover:bg-muted disabled:opacity-40"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <input
                  type="number"
                  min={1}
                  max={maxQty > 0 ? maxQty : undefined}
                  step={1}
                  value={qtyText}
                  onChange={(event) => {
                    setQtyText(event.target.value);
                    setError(null);
                  }}
                  aria-label="Qty picking dalam karton"
                  className="h-8 w-20 bg-transparent text-center font-mono text-sm font-bold text-foreground outline-none tabular-nums"
                />
                <button
                  type="button"
                  disabled={maxQty <= 0 || parsedQty >= maxQty}
                  onClick={() => clampQtyValue((Number.isFinite(parsedQty) ? parsedQty : 0) + 1)}
                  aria-label="Tambah qty"
                  className="flex h-8 w-8 items-center justify-center rounded-md text-foreground transition-colors hover:bg-muted disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>

              {maxQty > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {activeSku && activeSku.shortageQty > 0 && activeSku.shortageQty <= maxQty && (
                    <button
                      type="button"
                      onClick={() => clampQtyValue(activeSku.shortageQty)}
                      className="rounded-md border border-border bg-muted/50 px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                    >
                      Kurang ({activeSku.shortageQty})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => clampQtyValue(maxQty)}
                    className="rounded-md border border-border bg-muted/50 px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                  >
                    Maks ({maxQty})
                  </button>
                </div>
              )}
            </div>
          </div>

          {error && (
            <p role="alert" className="text-xs font-medium text-destructive">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-border pt-4">
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              Batal
            </Button>
            <Button type="submit" size="sm" disabled={maxQty <= 0 || !activeLocation}>
              {mode === "edit" ? "Simpan Perubahan" : "Tambahkan Item"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

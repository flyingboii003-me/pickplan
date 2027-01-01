"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  FileSpreadsheet,
  Lock,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Trash2,
  X,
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
import { formatFirestoreErrorMessage } from "@/lib/firebase";
import { formatNumber } from "@/lib/format";
import {
  aggregateInboundPlanSkus,
  buildInboundPalletDraftLines,
  getInboundStatusLabel,
} from "@/modules/inbound";
import { normalizeLotKey } from "@/modules/persistence";
import type {
  InboundGrPalletLine,
  InboundPlanRecord,
  MasterLotRecord,
} from "@/types";
import { PutawayFormPrint } from "./putaway-form-print";
import { UnloadingSheetPrint } from "./unloading-sheet-print";

function formatUpp(value?: number): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 4,
  }).format(value);
}

function getStatusBadgeVariant(
  status: InboundPlanRecord["status"],
): "secondary" | "info" | "success" {
  if (status === "putaway_completed") return "success";
  if (status === "gr_completed") return "info";
  return "secondary";
}

function DeleteRoConfirmModal({
  roNo,
  palletCount,
  isDeleting,
  onCancel,
  onConfirm,
}: {
  roNo: string;
  palletCount: number;
  isDeleting: boolean;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
}) {
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !isDeleting) onCancel();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isDeleting, onCancel]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={() => {
        if (!isDeleting) onCancel();
      }}
      role="presentation"
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="delete-ro-confirm-title"
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-md overflow-hidden rounded-xl border border-border bg-card shadow-modal"
      >
        <div className="space-y-4 p-5">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-destructive/10 text-destructive">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <h2
                id="delete-ro-confirm-title"
                className="text-sm font-bold text-foreground"
              >
                Yakin ingin menghapus RO ini?
              </h2>
              <p className="text-xs leading-relaxed text-muted-foreground">
                Plan Inbound{" "}
                <strong className="font-mono text-foreground">{roNo}</strong>{" "}
                beserta {formatNumber(palletCount)} baris pallet dan data
                GR/Putaway terkait akan dihapus permanen dari database.
              </p>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-border pt-3.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onCancel}
              disabled={isDeleting}
            >
              Tidak, Batal
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={() => void onConfirm()}
              disabled={isDeleting}
            >
              <Trash2 className="h-3.5 w-3.5" />
              {isDeleting ? "Menghapus..." : "Ya, Hapus RO"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function QuickCreateLotModal({
  initialLotNo,
  initialProductionDate,
  initialExpiryDate,
  onClose,
  onCreate,
}: {
  initialLotNo: string;
  initialProductionDate: string;
  initialExpiryDate: string;
  onClose: () => void;
  onCreate: (record: MasterLotRecord) => Promise<void>;
}) {
  const [lotNo, setLotNo] = useState(initialLotNo.trim().toUpperCase());
  const [productionDate, setProductionDate] = useState(initialProductionDate);
  const [expiryDate, setExpiryDate] = useState(initialExpiryDate);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !isSaving) onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isSaving, onClose]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    const cleanLot = lotNo.trim().toUpperCase();
    const cleanProd = productionDate.trim();
    const cleanExp = expiryDate.trim();

    if (!cleanLot) {
      setError("Nomor Lot wajib diisi.");
      return;
    }
    if (cleanLot.length > 80) {
      setError("Nomor Lot maksimal 80 karakter.");
      return;
    }
    if (cleanProd && cleanExp && cleanExp < cleanProd) {
      setError("Expiry Date tidak boleh lebih awal dari Production Date.");
      return;
    }

    setIsSaving(true);
    try {
      await onCreate({
        lotNo: cleanLot,
        productionDate: cleanProd,
        expiryDate: cleanExp,
      });
    } catch (saveError) {
      setError(
        formatFirestoreErrorMessage(
          saveError,
          "Gagal menyimpan Lot baru ke Master Lot.",
        ),
      );
      setIsSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={() => {
        if (!isSaving) onClose();
      }}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="quick-create-lot-title"
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-md overflow-hidden rounded-xl border border-border bg-card shadow-modal"
      >
        <div className="flex items-center justify-between border-b border-border bg-muted/40 px-5 py-3.5">
          <div>
            <h2
              id="quick-create-lot-title"
              className="text-sm font-bold text-foreground"
            >
              Lot Belum Terdaftar — Buat Lot Baru
            </h2>
            <p className="mt-0.5 text-2xs text-muted-foreground">
              Data akan disimpan ke Master Lot agar otomatis terisi di proses GR
              berikutnya.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            aria-label="Tutup"
            className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <div className="space-y-1.5">
            <label
              htmlFor="quick-lot-no-input"
              className="text-xs font-semibold text-foreground"
            >
              Lot No
            </label>
            <Input
              id="quick-lot-no-input"
              value={lotNo}
              onChange={(event) => {
                setLotNo(event.target.value.toUpperCase());
                setError(null);
              }}
              maxLength={80}
              className="font-mono uppercase"
              placeholder="Contoh: L240518A"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="quick-lot-prod-input"
                className="text-xs font-semibold text-foreground"
              >
                Production Date
              </label>
              <Input
                id="quick-lot-prod-input"
                type="date"
                value={productionDate}
                onChange={(event) => {
                  setProductionDate(event.target.value);
                  setError(null);
                }}
                autoFocus
                className="font-mono text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="quick-lot-exp-input"
                className="text-xs font-semibold text-foreground"
              >
                Expiry Date
              </label>
              <Input
                id="quick-lot-exp-input"
                type="date"
                value={expiryDate}
                onChange={(event) => {
                  setExpiryDate(event.target.value);
                  setError(null);
                }}
                className="font-mono text-xs"
              />
            </div>
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive"
            >
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-border pt-4">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onClose}
              disabled={isSaving}
            >
              Batal
            </Button>
            <Button type="submit" size="sm" disabled={isSaving}>
              <Check className="h-3.5 w-3.5" />
              {isSaving ? "Menyimpan..." : "Simpan ke Master Lot"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

function GrPlanEditor({
  plan,
  initialEdit,
  wmsUppMap,
  masterLotMap,
  onUpsertMasterLot,
  onSave,
  onDelete,
  onClose,
  onPrint,
}: {
  plan: InboundPlanRecord;
  initialEdit: boolean;
  wmsUppMap: ReadonlyMap<string, number>;
  masterLotMap: ReadonlyMap<string, MasterLotRecord>;
  onUpsertMasterLot: (record: MasterLotRecord) => Promise<void>;
  onSave: (payload: {
    grLines: InboundGrPalletLine[];
    markCompleted: boolean;
  }) => Promise<void>;
  onDelete: () => Promise<void>;
  onClose: () => void;
  onPrint: (docType: "unloading" | "putaway", lines: InboundGrPalletLine[]) => void;
}) {
  const isConfirmed =
    plan.status === "gr_completed" || plan.status === "putaway_completed";
  const [isEditing, setIsEditing] = useState<boolean>(
    () => !isConfirmed || initialEdit,
  );
  const isLocked = isConfirmed && !isEditing;

  const [lines, setLines] = useState<InboundGrPalletLine[]>(() => {
    if (plan.grLines.length > 0) return plan.grLines.map((line) => ({ ...line }));
    return buildInboundPalletDraftLines(
      plan.rows.map((entry) => entry.data),
      wmsUppMap,
    );
  });
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [createLotModal, setCreateLotModal] = useState<{
    palletId: string;
    lotNo: string;
    productionDate: string;
    expiryDate: string;
  } | null>(null);
  const dismissedLotByRowRef = useRef(new Map<string, string>());
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const skuOptions = useMemo(
    () =>
      aggregateInboundPlanSkus(
        plan.rows.map((entry) => entry.data),
        wmsUppMap,
      ),
    [plan.rows, wmsUppMap],
  );

  const totalPalletQty = useMemo(
    () => lines.reduce((sum, line) => sum + (Number.isFinite(line.qty) ? line.qty : 0), 0),
    [lines],
  );
  const receivedCount = useMemo(
    () => lines.filter((line) => line.received).length,
    [lines],
  );
  const allReceivedChecked = lines.length > 0 && receivedCount === lines.length;

  function resetToSavedLines() {
    if (plan.grLines.length > 0) {
      setLines(plan.grLines.map((line) => ({ ...line })));
    } else {
      setLines(
        buildInboundPalletDraftLines(
          plan.rows.map((entry) => entry.data),
          wmsUppMap,
        ),
      );
    }
    setFeedback(null);
    setCreateLotModal(null);
  }

  function updateLine<K extends keyof InboundGrPalletLine>(
    palletId: string,
    key: K,
    value: InboundGrPalletLine[K],
  ) {
    setLines((prev) =>
      prev.map((line) =>
        line.palletId === palletId ? { ...line, [key]: value } : line,
      ),
    );
  }

  function handleLotNoChange(palletId: string, rawValue: string) {
    const key = normalizeLotKey(rawValue);
    const registered = key ? masterLotMap.get(key) : undefined;
    if (dismissedLotByRowRef.current.get(palletId) !== key) {
      dismissedLotByRowRef.current.delete(palletId);
    }
    setLines((prev) =>
      prev.map((line) => {
        if (line.palletId !== palletId) return line;
        if (registered) {
          return {
            ...line,
            lotNo: registered.lotNo,
            productionDate: registered.productionDate,
            expiryDate: registered.expiryDate,
          };
        }
        return {
          ...line,
          lotNo: rawValue,
        };
      }),
    );
  }

  function promptCreateLotIfUnknown(line: InboundGrPalletLine, force = false) {
    if (isLocked) return;
    const key = normalizeLotKey(line.lotNo);
    if (!key) return;
    const registered = masterLotMap.get(key);
    if (registered) {
      setLines((prev) =>
        prev.map((item) =>
          item.palletId === line.palletId
            ? {
                ...item,
                lotNo: registered.lotNo,
                productionDate: registered.productionDate,
                expiryDate: registered.expiryDate,
              }
            : item,
        ),
      );
      return;
    }
    if (!force && dismissedLotByRowRef.current.get(line.palletId) === key) {
      return;
    }
    setCreateLotModal({
      palletId: line.palletId,
      lotNo: key,
      productionDate: line.productionDate,
      expiryDate: line.expiryDate,
    });
  }

  async function handleSaveNewMasterLot(record: MasterLotRecord) {
    const targetPalletId = createLotModal?.palletId ?? null;
    const prevKey = createLotModal ? normalizeLotKey(createLotModal.lotNo) : "";
    const newKey = normalizeLotKey(record.lotNo);
    await onUpsertMasterLot(record);
    setLines((prev) =>
      prev.map((item) => {
        const itemKey = normalizeLotKey(item.lotNo);
        if (
          item.palletId === targetPalletId ||
          (prevKey && itemKey === prevKey) ||
          itemKey === newKey
        ) {
          return {
            ...item,
            lotNo: record.lotNo,
            productionDate: record.productionDate,
            expiryDate: record.expiryDate,
          };
        }
        return item;
      }),
    );
    if (targetPalletId) {
      dismissedLotByRowRef.current.delete(targetPalletId);
    }
    setCreateLotModal(null);
    setFeedback({
      type: "success",
      text: `Lot ${record.lotNo} disimpan ke Master Lot dan tanggal diterapkan otomatis.`,
    });
  }

  function handleToggleAllReceived() {
    const nextValue = !allReceivedChecked;
    setLines((prev) => prev.map((line) => ({ ...line, received: nextValue })));
  }

  function handleCopyLotDown(sourceLine: InboundGrPalletLine) {
    setLines((prev) =>
      prev.map((line) =>
        line.productNo === sourceLine.productNo && line.palletId !== sourceLine.palletId
          ? {
              ...line,
              lotNo: sourceLine.lotNo,
              productionDate: sourceLine.productionDate,
              expiryDate: sourceLine.expiryDate,
            }
          : line,
      ),
    );
    setFeedback({
      type: "success",
      text: `Lot No, Production Date & Expiry Date disalin ke semua pallet SKU ${sourceLine.productNo}.`,
    });
  }

  function handleAddLine() {
    const firstSku = skuOptions[0];
    if (!firstSku) return;
    const nextId = `pal-custom-${Date.now()}-${lines.length + 1}`;
    setLines((prev) => [
      ...prev,
      {
        palletId: nextId,
        productNo: firstSku.productNo,
        productName: firstSku.productName,
        qty: firstSku.upp ?? 1,
        upp: firstSku.upp,
        lotNo: "",
        productionDate: "",
        expiryDate: "",
        palletNo: "",
        remark: "",
        received: false,
        locationNo: "",
      },
    ]);
  }

  function handleRemoveLine(palletId: string) {
    setLines((prev) => prev.filter((line) => line.palletId !== palletId));
  }

  function handleResetByUpp() {
    const rebuilt = buildInboundPalletDraftLines(
      plan.rows.map((entry) => entry.data),
      wmsUppMap,
    );
    setLines(rebuilt);
    setFeedback({
      type: "success",
      text: "Pembagian pallet di-reset ulang mengikuti UPP (SKU Unit Qty).",
    });
  }

  async function handlePersist(markCompleted: boolean) {
    setFeedback(null);
    if (lines.length === 0) {
      setFeedback({
        type: "error",
        text: "Minimal harus ada 1 baris pallet sebelum menyimpan GR.",
      });
      return;
    }

    const sanitizedLines = lines.map((line) => ({
      ...line,
      qty: Number.isFinite(line.qty) && line.qty > 0 ? Math.round(line.qty) : 0,
      lotNo: line.lotNo.trim(),
      productionDate: line.productionDate.trim(),
      expiryDate: line.expiryDate.trim(),
      palletNo: line.palletNo.trim(),
      remark: line.remark.trim(),
      received: markCompleted ? true : line.received,
    }));

    const invalidQty = sanitizedLines.some((line) => line.qty <= 0);
    if (invalidQty) {
      setFeedback({
        type: "error",
        text: "Pastikan seluruh Qty pallet berupa angka lebih dari 0.",
      });
      return;
    }

    setIsSaving(true);
    try {
      await onSave({
        grLines: sanitizedLines,
        markCompleted,
      });
      setLines(sanitizedLines);
      if (isConfirmed) {
        setIsEditing(false);
      }
      setFeedback({
        type: "success",
        text: markCompleted
          ? `GR selesai untuk RO ${plan.roNo}. Barang ditandai sudah diterima dan siap ke proses Putaway.`
          : `Draft GR untuk RO ${plan.roNo} berhasil disimpan.`,
      });
    } catch (error) {
      setFeedback({
        type: "error",
        text: formatFirestoreErrorMessage(
          error,
          "Gagal menyimpan data GR ke Firebase.",
        ),
      });
    } finally {
      setIsSaving(false);
    }
  }

  async function handleDeletePlan() {
    setIsDeleting(true);
    setFeedback(null);
    try {
      await onDelete();
      setDeleteConfirmOpen(false);
    } catch (error) {
      setFeedback({
        type: "error",
        text: formatFirestoreErrorMessage(
          error,
          "Gagal menghapus Plan Inbound.",
        ),
      });
      setIsDeleting(false);
      setDeleteConfirmOpen(false);
    }
  }

  const qtyDiff = totalPalletQty - plan.totalQty;

  return (
    <Card>
      <CardHeader className="gap-3 border-b border-border pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle className="font-mono text-base">{plan.roNo}</CardTitle>
            <Badge variant={getStatusBadgeVariant(plan.status)}>
              {getInboundStatusLabel(plan.status)}
            </Badge>
            {isLocked && (
              <Badge variant="outline" className="gap-1">
                <Lock className="h-3 w-3" />
                GR Terkonfirmasi (Terkunci)
              </Badge>
            )}
          </div>
          <CardDescription>
            {plan.customerName || "—"}
            {plan.customerNo ? ` (${plan.customerNo})` : ""} · {plan.skuCount} SKU ·{" "}
            {formatNumber(plan.totalQty)} karton plan · {lines.length} baris pallet
          </CardDescription>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isLocked && (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setIsEditing(true);
                setFeedback(null);
              }}
            >
              <Pencil className="h-3.5 w-3.5" />
              Ubah GR
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onPrint("unloading", lines)}
          >
            <Printer className="h-3.5 w-3.5" />
            Print Unloading Sheet
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onPrint("putaway", lines)}
          >
            <Printer className="h-3.5 w-3.5" />
            Print Putaway Form
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setDeleteConfirmOpen(true)}
            disabled={isDeleting || isSaving}
            className="text-destructive hover:bg-destructive/10 hover:text-destructive"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Hapus RO
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onClose}
            disabled={isDeleting || isSaving}
          >
            <X className="h-3.5 w-3.5" />
            Tutup
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-5 pt-5">
        {isLocked && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3.5 py-2.5 text-xs text-muted-foreground">
            <span className="flex items-center gap-2">
              <Lock className="h-3.5 w-3.5 shrink-0 text-primary" />
              Data GR RO ini sudah dikonfirmasi sehingga dikunci agar tidak berubah
              tidak sengaja. Klik tombol <strong className="text-foreground">Ubah GR</strong>{" "}
              jika perlu melakukan revisi.
            </span>
          </div>
        )}

        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <strong className="text-foreground">Detail Pallet &amp; Lot GR</strong>
              <span className="tabular-nums">
                ({lines.length} pallet · Total {formatNumber(totalPalletQty)} krt ·{" "}
                Diterima {receivedCount}/{lines.length})
              </span>
              {qtyDiff !== 0 && (
                <Badge variant={qtyDiff > 0 ? "warning" : "destructive"}>
                  Selisih Plan: {qtyDiff > 0 ? "+" : ""}
                  {formatNumber(qtyDiff)} krt
                </Badge>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleResetByUpp}
                disabled={isLocked}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Split UPP
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleAddLine}
                disabled={isLocked || skuOptions.length === 0}
              >
                <Plus className="h-3.5 w-3.5" />
                Tambah Baris Pallet
              </Button>
            </div>
          </div>

          <div className="overflow-hidden rounded-lg border border-border">
            <div className="overflow-x-auto">
              <table className="data-table w-full border-collapse text-left text-xs">
                <thead className="border-b border-border bg-muted/60">
                  <tr>
                    <th className="w-9 px-2 py-2 text-center">No</th>
                    <th className="w-10 px-2 py-2 text-center">
                      <input
                        type="checkbox"
                        checked={allReceivedChecked}
                        onChange={handleToggleAllReceived}
                        disabled={isLocked}
                        title="Tandai semua diterima"
                        aria-label="Tandai semua pallet diterima"
                        className="h-3.5 w-3.5 rounded disabled:cursor-not-allowed disabled:opacity-60"
                      />
                    </th>
                    <th className="px-2.5 py-2">Product No</th>
                    <th className="px-2.5 py-2">Product Name</th>
                    <th className="px-2.5 py-2 text-right">UPP</th>
                    <th className="px-2.5 py-2 text-right">Qty</th>
                    <th className="px-2.5 py-2">Lot No</th>
                    <th className="px-2.5 py-2">Production Date</th>
                    <th className="px-2.5 py-2">Expiry Date</th>
                    <th className="px-2.5 py-2">Pallet No</th>
                    <th className="px-2.5 py-2">Catatan</th>
                    <th className="w-20 px-2 py-2 text-center">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {lines.map((line, index) => (
                    <tr
                      key={line.palletId}
                      className={line.received ? "bg-success/5" : "bg-card"}
                    >
                      <td className="px-2 py-1.5 text-center font-mono text-2xs text-muted-foreground tabular-nums">
                        {index + 1}
                      </td>
                      <td className="px-2 py-1.5 text-center">
                        <input
                          type="checkbox"
                          checked={line.received}
                          disabled={isLocked}
                          onChange={(event) =>
                            updateLine(
                              line.palletId,
                              "received",
                              event.target.checked,
                            )
                          }
                          aria-label={`Barang diterima baris ${index + 1}`}
                          className="h-3.5 w-3.5 rounded disabled:cursor-not-allowed disabled:opacity-60"
                        />
                      </td>
                      <td className="whitespace-nowrap px-2 py-1.5">
                        <select
                          value={line.productNo}
                          disabled={isLocked}
                          onChange={(event) => {
                            const sku = skuOptions.find(
                              (opt) => opt.productNo === event.target.value,
                            );
                            if (!sku) return;
                            setLines((prev) =>
                              prev.map((item) =>
                                item.palletId === line.palletId
                                  ? {
                                      ...item,
                                      productNo: sku.productNo,
                                      productName: sku.productName,
                                      upp: sku.upp,
                                    }
                                  : item,
                              ),
                            );
                          }}
                          className="h-7 rounded border border-input bg-background px-1.5 font-mono text-xs text-foreground disabled:cursor-not-allowed disabled:bg-muted/60 disabled:opacity-80"
                        >
                          {skuOptions.map((sku) => (
                            <option key={sku.productNo} value={sku.productNo}>
                              {sku.productNo}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="max-w-[190px] truncate px-2 py-1.5 text-foreground">
                        {line.productName}
                      </td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-right font-mono text-muted-foreground tabular-nums">
                        {formatUpp(line.upp)}
                      </td>
                      <td className="px-2 py-1.5 text-right">
                        <input
                          type="number"
                          min={1}
                          step={1}
                          disabled={isLocked}
                          value={line.qty > 0 ? line.qty : ""}
                          onChange={(event) =>
                            updateLine(
                              line.palletId,
                              "qty",
                              Number(event.target.value) || 0,
                            )
                          }
                          className="h-7 w-16 rounded border border-input bg-background px-1.5 text-right font-mono text-xs tabular-nums text-foreground disabled:cursor-not-allowed disabled:bg-muted/60 disabled:opacity-80"
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        {(() => {
                          const lotKey = normalizeLotKey(line.lotNo);
                          const isRegistered = Boolean(
                            lotKey && masterLotMap.get(lotKey),
                          );
                          const isUnregistered = Boolean(lotKey && !isRegistered);
                          return (
                            <div className="flex items-center gap-1">
                              <input
                                type="text"
                                disabled={isLocked}
                                value={line.lotNo}
                                onChange={(event) =>
                                  handleLotNoChange(
                                    line.palletId,
                                    event.target.value,
                                  )
                                }
                                onBlur={() => promptCreateLotIfUnknown(line)}
                                onKeyDown={(event) => {
                                  if (event.key === "Enter") {
                                    event.preventDefault();
                                    promptCreateLotIfUnknown(line, true);
                                  }
                                }}
                                placeholder="Lot No"
                                title={
                                  isLocked
                                    ? "GR terkunci"
                                    : isRegistered
                                      ? "Lot terdaftar di Master Lot (tanggal terisi otomatis)"
                                      : isUnregistered
                                        ? "Lot belum terdaftar — klik + atau Enter untuk membuat Lot baru"
                                        : "Ketik Lot No"
                                }
                                className={`h-7 w-28 rounded border bg-background px-1.5 font-mono text-xs text-foreground disabled:cursor-not-allowed disabled:bg-muted/60 disabled:opacity-80 ${
                                  isRegistered
                                    ? "border-success/60"
                                    : isUnregistered
                                      ? "border-warning/70"
                                      : "border-input"
                                }`}
                              />
                              {isUnregistered && !isLocked && (
                                <button
                                  type="button"
                                  onMouseDown={(event) =>
                                    event.preventDefault()
                                  }
                                  onClick={() =>
                                    promptCreateLotIfUnknown(line, true)
                                  }
                                  title="Daftarkan ke Master Lot"
                                  aria-label={`Daftarkan Lot ${line.lotNo} ke Master Lot`}
                                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-warning/50 bg-warning/10 text-warning hover:bg-warning/20"
                                >
                                  <Plus className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="date"
                          disabled={isLocked}
                          value={line.productionDate}
                          onChange={(event) =>
                            updateLine(
                              line.palletId,
                              "productionDate",
                              event.target.value,
                            )
                          }
                          className="h-7 rounded border border-input bg-background px-1.5 font-mono text-xs text-foreground disabled:cursor-not-allowed disabled:bg-muted/60 disabled:opacity-80"
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="date"
                          disabled={isLocked}
                          value={line.expiryDate}
                          onChange={(event) =>
                            updateLine(
                              line.palletId,
                              "expiryDate",
                              event.target.value,
                            )
                          }
                          className="h-7 rounded border border-input bg-background px-1.5 font-mono text-xs text-foreground disabled:cursor-not-allowed disabled:bg-muted/60 disabled:opacity-80"
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="text"
                          disabled={isLocked}
                          value={line.palletNo}
                          onChange={(event) =>
                            updateLine(
                              line.palletId,
                              "palletNo",
                              event.target.value,
                            )
                          }
                          placeholder="PLT-001"
                          className="h-7 w-24 rounded border border-input bg-background px-1.5 font-mono text-xs text-foreground disabled:cursor-not-allowed disabled:bg-muted/60 disabled:opacity-80"
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="text"
                          disabled={isLocked}
                          value={line.remark}
                          onChange={(event) =>
                            updateLine(line.palletId, "remark", event.target.value)
                          }
                          placeholder="Catatan khusus..."
                          className="h-7 w-32 rounded border border-input bg-background px-1.5 text-xs text-foreground disabled:cursor-not-allowed disabled:bg-muted/60 disabled:opacity-80"
                        />
                      </td>
                      <td className="px-2 py-1.5 text-center">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleCopyLotDown(line)}
                            disabled={isLocked}
                            title="Salin Lot & tanggal ke semua pallet SKU ini"
                            aria-label="Salin Lot & tanggal ke semua pallet SKU ini"
                            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveLine(line.palletId)}
                            title="Hapus baris pallet"
                            aria-label="Hapus baris pallet"
                            disabled={isLocked || lines.length <= 1}
                            className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {feedback && (
          <p
            role={feedback.type === "error" ? "alert" : "status"}
            className={`rounded-md border px-3 py-2 text-xs font-medium ${
              feedback.type === "error"
                ? "border-destructive/30 bg-destructive/10 text-destructive"
                : "border-success/30 bg-success/10 text-success"
            }`}
          >
            {feedback.text}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
          <p className="text-xs text-muted-foreground">
            {isLocked ? (
              <>
                GR sudah dikonfirmasi dan dikunci. Gunakan tombol{" "}
                <strong>Ubah GR</strong> jika ingin memperbaiki detail pallet atau
                Lot No.
              </>
            ) : (
              <>
                Klik <strong>Salin</strong> pada baris pallet untuk menerapkan Lot
                No, Production Date, dan Expiry Date ke seluruh pallet SKU yang
                sama.
              </>
            )}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {isLocked ? (
              <Button
                type="button"
                onClick={() => {
                  setIsEditing(true);
                  setFeedback(null);
                }}
              >
                <Pencil className="h-4 w-4" />
                Ubah GR
              </Button>
            ) : isConfirmed ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    resetToSavedLines();
                    setIsEditing(false);
                  }}
                  disabled={isSaving}
                >
                  Batal Ubah
                </Button>
                <Button
                  type="button"
                  onClick={() => handlePersist(true)}
                  disabled={isSaving}
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {isSaving ? "Menyimpan..." : "Simpan Perubahan GR"}
                </Button>
              </>
            ) : (
              <>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => handlePersist(false)}
                  disabled={isSaving}
                >
                  <Save className="h-4 w-4" />
                  {isSaving ? "Menyimpan..." : "Simpan Draft GR"}
                </Button>
                <Button
                  type="button"
                  onClick={() => handlePersist(true)}
                  disabled={isSaving}
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Konfirmasi Barang Diterima (GR Selesai)
                </Button>
              </>
            )}
          </div>
        </div>
      </CardContent>

      {deleteConfirmOpen && (
        <DeleteRoConfirmModal
          roNo={plan.roNo}
          palletCount={lines.length}
          isDeleting={isDeleting}
          onCancel={() => setDeleteConfirmOpen(false)}
          onConfirm={handleDeletePlan}
        />
      )}

      {createLotModal && (
        <QuickCreateLotModal
          initialLotNo={createLotModal.lotNo}
          initialProductionDate={createLotModal.productionDate}
          initialExpiryDate={createLotModal.expiryDate}
          onClose={() => {
            dismissedLotByRowRef.current.set(
              createLotModal.palletId,
              normalizeLotKey(createLotModal.lotNo),
            );
            setCreateLotModal(null);
          }}
          onCreate={handleSaveNewMasterLot}
        />
      )}
    </Card>
  );
}

export function GrWorkspace() {
  const {
    inboundPlans,
    wmsUppMap,
    masterLotMap,
    hasHydratedWorkspace,
    saveInboundGr,
    deleteInboundPlan,
    upsertMasterLots,
  } = usePickplan();
  const [selectedPlan, setSelectedPlan] = useState<{
    id: string;
    edit: boolean;
  } | null>(null);
  const [successAlert, setSuccessAlert] = useState<{
    title: string;
    message: string;
  } | null>(null);
  const [printState, setPrintState] = useState<{
    docType: "unloading" | "putaway";
    plan: InboundPlanRecord;
  } | null>(null);

  useEffect(() => {
    if (!successAlert) return;
    const timer = window.setTimeout(() => setSuccessAlert(null), 6000);
    return () => window.clearTimeout(timer);
  }, [successAlert]);

  const activePlan = useMemo(() => {
    if (!selectedPlan) return null;
    return inboundPlans.find((plan) => plan.id === selectedPlan.id) ?? null;
  }, [inboundPlans, selectedPlan]);

  function triggerPrint(
    docType: "unloading" | "putaway",
    plan: InboundPlanRecord,
    lines: InboundGrPalletLine[],
  ) {
    setPrintState({
      docType,
      plan: {
        ...plan,
        grLines: lines,
      },
    });
    window.setTimeout(() => {
      window.print();
    }, 120);
  }

  return (
    <>
      <div className="space-y-6 print:hidden">
        {!hasHydratedWorkspace ? (
          <Card>
            <CardContent className="py-10 text-center text-sm text-muted-foreground">
              Memuat data Plan Inbound...
            </CardContent>
          </Card>
        ) : inboundPlans.length === 0 ? (
          <Card>
            <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
              <FileSpreadsheet className="h-9 w-9 text-muted-foreground/70" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-foreground">
                  Belum ada Plan Inbound
                </p>
                <p className="text-xs text-muted-foreground">
                  Silakan impor file Excel Plan Inbound terlebih dahulu di halaman
                  Impor &amp; Validasi.
                </p>
              </div>
              <Link href="/" className={buttonVariants({ size: "sm" })}>
                Ke Impor &amp; Validasi
              </Link>
            </CardContent>
          </Card>
        ) : (
          <>
            <Card>
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <ClipboardCheck className="h-4 w-4 text-primary" />
                      Daftar Plan Inbound (RO)
                    </CardTitle>
                    <CardDescription>
                      Pilih nomor RO untuk mengisi detail lot GR atau mencetak
                      Unloading Sheet dan Putaway Form.
                    </CardDescription>
                  </div>
                  <Link
                    href="/inbound/putaway"
                    className={buttonVariants({ variant: "outline", size: "sm" })}
                  >
                    Lanjut ke Putaway
                  </Link>
                </div>
              </CardHeader>
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <table className="data-table w-full border-collapse text-left text-xs">
                    <thead className="border-y border-border bg-muted/50">
                      <tr>
                        <th className="px-4 py-2.5">RO No</th>
                        <th className="px-4 py-2.5">Customer</th>
                        <th className="px-4 py-2.5 text-right">SKU</th>
                        <th className="px-4 py-2.5 text-right">Total Qty</th>
                        <th className="px-4 py-2.5 text-right">Pallet</th>
                        <th className="px-4 py-2.5">Status</th>
                        <th className="px-4 py-2.5 text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {inboundPlans.map((plan) => {
                        const isActive = activePlan?.id === plan.id;
                        const isConfirmed =
                          plan.status === "gr_completed" ||
                          plan.status === "putaway_completed";
                        return (
                          <tr
                            key={plan.id}
                            onClick={() =>
                              setSelectedPlan({ id: plan.id, edit: !isConfirmed })
                            }
                            className={`cursor-pointer transition-colors ${
                              isActive
                                ? "bg-primary/8"
                                : "hover:bg-muted/40"
                            }`}
                          >
                            <td className="whitespace-nowrap px-4 py-2.5 font-mono font-semibold text-foreground">
                              {plan.roNo}
                            </td>
                            <td className="px-4 py-2.5 text-foreground">
                              {plan.customerName || "—"}
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums">
                              {plan.skuCount}
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono font-semibold tabular-nums">
                              {formatNumber(plan.totalQty)}
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums">
                              {plan.palletCount}
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5">
                              <Badge variant={getStatusBadgeVariant(plan.status)}>
                                {getInboundStatusLabel(plan.status)}
                              </Badge>
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5 text-right">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                {isConfirmed && (
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="h-7 px-2.5 text-xs"
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      setSelectedPlan({ id: plan.id, edit: true });
                                    }}
                                  >
                                    <Pencil className="h-3 w-3" />
                                    Ubah
                                  </Button>
                                )}
                                <Button
                                  type="button"
                                  variant={isActive ? "default" : "outline"}
                                  size="sm"
                                  className="h-7 px-2.5 text-xs"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    setSelectedPlan({
                                      id: plan.id,
                                      edit: !isConfirmed,
                                    });
                                  }}
                                >
                                  {isActive
                                    ? "Dipilih"
                                    : isConfirmed
                                      ? "Lihat GR"
                                      : "Buka GR"}
                                </Button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>

            {activePlan && (
              <GrPlanEditor
                key={`${activePlan.id}-${activePlan.updatedAt}-${selectedPlan?.edit ? "edit" : "view"}`}
                plan={activePlan}
                initialEdit={Boolean(selectedPlan?.edit)}
                wmsUppMap={wmsUppMap}
                masterLotMap={masterLotMap}
                onUpsertMasterLot={async (record) => {
                  await upsertMasterLots([record]);
                }}
                onSave={async (payload) => {
                  await saveInboundGr(activePlan.id, payload);
                  if (
                    activePlan.status === "gr_completed" ||
                    activePlan.status === "putaway_completed"
                  ) {
                    setSelectedPlan({ id: activePlan.id, edit: false });
                  }
                  setSuccessAlert({
                    title: payload.markCompleted
                      ? activePlan.status === "gr_completed" ||
                        activePlan.status === "putaway_completed"
                        ? "Perubahan GR Berhasil Disimpan"
                        : "GR Berhasil Diselesaikan"
                      : "Draft GR Berhasil Disimpan",
                    message: payload.markCompleted
                      ? `RO ${activePlan.roNo} telah disimpan dan berstatus barang diterima (${formatNumber(payload.grLines.length)} pallet).`
                      : `Perubahan draft GR untuk RO ${activePlan.roNo} berhasil disimpan ke database.`,
                  });
                }}
                onDelete={async () => {
                  await deleteInboundPlan(activePlan.id);
                  setSelectedPlan(null);
                }}
                onClose={() => setSelectedPlan(null)}
                onPrint={(docType, lines) =>
                  triggerPrint(docType, activePlan, lines)
                }
              />
            )}
          </>
        )}
      </div>

      {successAlert && (
        <div
          role="alert"
          className="fixed bottom-5 right-5 z-[80] flex max-w-sm items-start gap-3 rounded-xl border border-success/40 bg-card px-4 py-3.5 shadow-modal print:hidden"
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-success/15 text-success">
            <CheckCircle2 className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1 space-y-0.5">
            <p className="text-xs font-bold text-foreground">
              {successAlert.title}
            </p>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {successAlert.message}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSuccessAlert(null)}
            aria-label="Tutup notifikasi"
            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {printState?.docType === "unloading" && (
        <UnloadingSheetPrint plan={printState.plan} wmsUppMap={wmsUppMap} />
      )}
      {printState?.docType === "putaway" && (
        <PutawayFormPrint plan={printState.plan} wmsUppMap={wmsUppMap} />
      )}
    </>
  );
}

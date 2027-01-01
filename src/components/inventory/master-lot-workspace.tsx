"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import { usePickplan } from "@/components/pickplan/pickplan-provider";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
} from "@/components/ui";
import { formatFirestoreErrorMessage } from "@/lib/firebase";
import { formatNumber } from "@/lib/format";
import type { MasterLotRecord } from "@/types";

const PAGE_SIZE = 50;

const LOT_MAX_LENGTHS = {
  lotNo: 80,
  productionDate: 40,
  expiryDate: 40,
} as const;

function formatDateLabel(raw: string): string {
  const value = raw.trim();
  if (!value) return "—";
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!isoMatch) return value;
  return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
}

function ManualLotModal({
  initialRecord,
  existingLotNos,
  onClose,
  onSave,
}: {
  initialRecord: MasterLotRecord | null;
  existingLotNos: ReadonlySet<string>;
  onClose: () => void;
  onSave: (record: MasterLotRecord) => Promise<void>;
}) {
  const isEdit = Boolean(initialRecord);
  const [lotNo, setLotNo] = useState(initialRecord?.lotNo ?? "");
  const [productionDate, setProductionDate] = useState(
    initialRecord?.productionDate ?? "",
  );
  const [expiryDate, setExpiryDate] = useState(initialRecord?.expiryDate ?? "");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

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
    if (cleanLot.length > LOT_MAX_LENGTHS.lotNo) {
      setError(`Nomor Lot maksimal ${LOT_MAX_LENGTHS.lotNo} karakter.`);
      return;
    }
    if (cleanProd.length > LOT_MAX_LENGTHS.productionDate) {
      setError(
        `Production Date maksimal ${LOT_MAX_LENGTHS.productionDate} karakter.`,
      );
      return;
    }
    if (cleanExp.length > LOT_MAX_LENGTHS.expiryDate) {
      setError(`Expiry Date maksimal ${LOT_MAX_LENGTHS.expiryDate} karakter.`);
      return;
    }
    if (cleanProd && cleanExp && cleanExp < cleanProd) {
      setError("Expiry Date tidak boleh lebih awal dari Production Date.");
      return;
    }
    if (!isEdit && existingLotNos.has(cleanLot)) {
      setError(
        `Lot No "${cleanLot}" sudah terdaftar di Master Lot. Gunakan tombol Ubah untuk memperbarui.`,
      );
      return;
    }

    setIsSaving(true);
    try {
      await onSave({
        lotNo: cleanLot,
        productionDate: cleanProd,
        expiryDate: cleanExp,
      });
      onClose();
    } catch (saveError) {
      setError(
        formatFirestoreErrorMessage(
          saveError,
          "Gagal menyimpan Master Lot ke Firebase.",
        ),
      );
      setIsSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="manual-lot-title"
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-md overflow-hidden rounded-xl border border-border bg-card shadow-modal"
      >
        <div className="flex items-center justify-between border-b border-border bg-muted/40 px-5 py-3.5">
          <h2
            id="manual-lot-title"
            className="text-sm font-bold text-foreground"
          >
            {isEdit ? "Ubah Master Lot" : "Tambah Lot Baru"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <div className="space-y-1.5">
            <label
              htmlFor="master-lot-no-input"
              className="text-xs font-semibold text-foreground"
            >
              Lot No
            </label>
            <Input
              id="master-lot-no-input"
              value={lotNo}
              onChange={(event) => {
                setLotNo(event.target.value.toUpperCase());
                setError(null);
              }}
              placeholder="Contoh: L240518A"
              disabled={isEdit}
              maxLength={LOT_MAX_LENGTHS.lotNo}
              className="font-mono uppercase"
              autoFocus={!isEdit}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="master-lot-prod-input"
                className="text-xs font-semibold text-foreground"
              >
                Production Date
              </label>
              <Input
                id="master-lot-prod-input"
                type="date"
                value={productionDate}
                onChange={(event) => {
                  setProductionDate(event.target.value);
                  setError(null);
                }}
                autoFocus={isEdit}
                className="font-mono text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="master-lot-exp-input"
                className="text-xs font-semibold text-foreground"
              >
                Expiry Date
              </label>
              <Input
                id="master-lot-exp-input"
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
              {isSaving
                ? "Menyimpan..."
                : isEdit
                  ? "Simpan Perubahan"
                  : "Simpan Lot"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

function DeleteLotConfirmModal({
  lotNo,
  isDeleting,
  onCancel,
  onConfirm,
}: {
  lotNo: string;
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
        aria-labelledby="delete-lot-title"
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-sm overflow-hidden rounded-xl border border-border bg-card shadow-modal"
      >
        <div className="space-y-3 p-5">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-destructive/10 text-destructive">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <h2
                id="delete-lot-title"
                className="text-sm font-bold text-foreground"
              >
                Hapus Master Lot?
              </h2>
              <p className="text-xs text-muted-foreground">
                Yakin ingin menghapus lot{" "}
                <strong className="font-mono text-foreground">{lotNo}</strong>{" "}
                dari Master Lot? Data GR yang sudah tersimpan tidak akan ikut
                terhapus.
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
              Batal
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={() => void onConfirm()}
              disabled={isDeleting}
            >
              <Trash2 className="h-3.5 w-3.5" />
              {isDeleting ? "Menghapus..." : "Ya, Hapus"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function MasterLotWorkspace() {
  const {
    masterLots,
    hasHydratedWorkspace,
    upsertMasterLots,
    deleteMasterLot,
  } = usePickplan();

  const [searchQuery, setSearchQuery] = useState("");
  const [page, setPage] = useState(1);
  const [manualModalState, setManualModalState] = useState<{
    open: boolean;
    record: MasterLotRecord | null;
  }>({ open: false, record: null });
  const [pendingDeleteLotNo, setPendingDeleteLotNo] = useState<string | null>(
    null,
  );
  const [isDeleting, setIsDeleting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const existingLotNos = useMemo(
    () => new Set(masterLots.map((item) => item.lotNo)),
    [masterLots],
  );

  const completeDatesCount = useMemo(
    () =>
      masterLots.filter(
        (item) => item.productionDate.trim() && item.expiryDate.trim(),
      ).length,
    [masterLots],
  );

  const withExpiryCount = useMemo(
    () => masterLots.filter((item) => item.expiryDate.trim()).length,
    [masterLots],
  );

  const filteredLots = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return masterLots;
    return masterLots.filter(
      (item) =>
        item.lotNo.toLowerCase().includes(q) ||
        item.productionDate.toLowerCase().includes(q) ||
        item.expiryDate.toLowerCase().includes(q),
    );
  }, [masterLots, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredLots.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredLots.slice(start, start + PAGE_SIZE);
  }, [filteredLots, safePage]);

  async function handleSaveLot(record: MasterLotRecord) {
    const summary = await upsertMasterLots([record]);
    setFeedback({
      type: "success",
      text:
        summary.updatedCount > 0
          ? `Lot ${record.lotNo} berhasil diperbarui di Master Lot.`
          : `Lot ${record.lotNo} berhasil ditambahkan ke Master Lot.`,
    });
  }

  async function handleConfirmDelete() {
    if (!pendingDeleteLotNo) return;
    setFeedback(null);
    setIsDeleting(true);
    try {
      await deleteMasterLot(pendingDeleteLotNo);
      setFeedback({
        type: "success",
        text: `Lot ${pendingDeleteLotNo} berhasil dihapus dari Master Lot.`,
      });
      setPendingDeleteLotNo(null);
    } catch (error) {
      setFeedback({
        type: "error",
        text: formatFirestoreErrorMessage(
          error,
          "Gagal menghapus lot dari Firebase.",
        ),
      });
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardContent className="flex items-center justify-between py-4">
            <div>
              <p className="text-xs font-medium text-muted-foreground">
                Total Lot Terdaftar
              </p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">
                {formatNumber(masterLots.length)}
              </p>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Tag className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center justify-between py-4">
            <div>
              <p className="text-xs font-medium text-muted-foreground">
                Tanggal Lengkap
              </p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">
                {formatNumber(completeDatesCount)}
              </p>
            </div>
            <Badge variant="success">Prod &amp; Exp</Badge>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center justify-between py-4">
            <div>
              <p className="text-xs font-medium text-muted-foreground">
                Memiliki Expiry Date
              </p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">
                {formatNumber(withExpiryCount)}
              </p>
            </div>
            <Badge variant="info">Aktif</Badge>
          </CardContent>
        </Card>
      </div>

      {feedback && (
        <p
          role={feedback.type === "error" ? "alert" : "status"}
          className={`rounded-lg border px-4 py-2.5 text-xs font-medium ${
            feedback.type === "error"
              ? "border-destructive/30 bg-destructive/10 text-destructive"
              : "border-success/30 bg-success/10 text-success"
          }`}
        >
          {feedback.text}
        </p>
      )}

      <Card>
        <CardHeader className="gap-3 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <CardTitle className="text-base">Daftar Master Lot</CardTitle>
            <CardDescription>
              Lot yang tersimpan akan mengisi Production Date dan Expiry Date
              secara otomatis saat diketik di halaman GR (Goods Received).
            </CardDescription>
          </div>
          <Button
            type="button"
            size="sm"
            onClick={() => setManualModalState({ open: true, record: null })}
          >
            <Plus className="h-4 w-4" />
            Tambah Lot Baru
          </Button>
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
                placeholder="Cari Lot No, Production Date, atau Expiry Date..."
                className="h-8 pl-8 text-xs"
              />
            </div>

            {searchQuery.trim() && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSearchQuery("");
                  setPage(1);
                }}
                className="h-8 px-2.5 text-xs text-muted-foreground"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset
              </Button>
            )}
          </div>

          {!hasHydratedWorkspace ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              Memuat data Master Lot...
            </div>
          ) : masterLots.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-border py-12 text-center">
              <Tag className="h-8 w-8 text-muted-foreground/70" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-foreground">
                  Belum ada Master Lot
                </p>
                <p className="text-xs text-muted-foreground">
                  Tambahkan Lot secara manual di sini, atau buat otomatis saat
                  mengisi nomor Lot baru di halaman GR (Goods Received).
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={() =>
                  setManualModalState({ open: true, record: null })
                }
              >
                <Plus className="h-3.5 w-3.5" />
                Tambah Lot Baru
              </Button>
            </div>
          ) : filteredLots.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border py-10 text-center text-xs text-muted-foreground">
              Tidak ada lot yang cocok dengan pencarian.
            </div>
          ) : (
            <>
              <div className="overflow-hidden rounded-lg border border-border">
                <div className="overflow-x-auto">
                  <table className="data-table w-full border-collapse text-left text-xs">
                    <thead className="border-b border-border bg-muted/50">
                      <tr>
                        <th className="w-12 px-3 py-2.5 text-center">No</th>
                        <th className="px-4 py-2.5">Lot No</th>
                        <th className="px-4 py-2.5">Production Date</th>
                        <th className="px-4 py-2.5">Expiry Date</th>
                        <th className="w-28 px-4 py-2.5 text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {pageRows.map((item, idx) => (
                        <tr
                          key={item.lotNo}
                          className="transition-colors hover:bg-muted/30"
                        >
                          <td className="px-3 py-2.5 text-center font-mono text-2xs text-muted-foreground tabular-nums">
                            {(safePage - 1) * PAGE_SIZE + idx + 1}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 font-mono font-semibold text-foreground">
                            {item.lotNo}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 font-mono text-muted-foreground tabular-nums">
                            {formatDateLabel(item.productionDate)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 font-mono text-foreground tabular-nums">
                            {formatDateLabel(item.expiryDate)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  setManualModalState({
                                    open: true,
                                    record: item,
                                  })
                                }
                                aria-label={`Ubah ${item.lotNo}`}
                                className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setPendingDeleteLotNo(item.lotNo)
                                }
                                aria-label={`Hapus ${item.lotNo}`}
                                className="rounded p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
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

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span className="tabular-nums">
                  Menampilkan{" "}
                  <strong className="text-foreground">
                    {(safePage - 1) * PAGE_SIZE + 1}–
                    {Math.min(safePage * PAGE_SIZE, filteredLots.length)}
                  </strong>{" "}
                  dari{" "}
                  <strong className="text-foreground">
                    {formatNumber(filteredLots.length)}
                  </strong>{" "}
                  lot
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

      {manualModalState.open && (
        <ManualLotModal
          initialRecord={manualModalState.record}
          existingLotNos={existingLotNos}
          onClose={() => setManualModalState({ open: false, record: null })}
          onSave={handleSaveLot}
        />
      )}

      {pendingDeleteLotNo && (
        <DeleteLotConfirmModal
          lotNo={pendingDeleteLotNo}
          isDeleting={isDeleting}
          onCancel={() => setPendingDeleteLotNo(null)}
          onConfirm={handleConfirmDelete}
        />
      )}
    </div>
  );
}

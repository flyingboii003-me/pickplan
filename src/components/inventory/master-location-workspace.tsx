"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  Copy,
  MapPin,
  Pencil,
  Plus,
  RotateCcw,
  Search,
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
  Textarea,
} from "@/components/ui";
import { formatFirestoreErrorMessage } from "@/lib/firebase";
import { formatNumber } from "@/lib/format";
import {
  importMasterLocationsFromText,
  MASTER_LOCATION_REQUIRED_COLUMNS,
} from "@/modules/import";
import {
  MASTER_LOCATION_MAX_LENGTHS,
  parseLocationNo,
  validateMasterLocationImport,
} from "@/modules/validation";
import type { MasterLocationRecord } from "@/types";

const PAGE_SIZE = 50;
const SAMPLE_TSV = [
  "Location No\tLocation Type\tZone No",
  "NK-01-01\tRack\tNK",
  "NL-02-03D\tDouble-Deep\tNL",
  "STG-A-001\tStaging\tSTG",
].join("\n");

const DEFAULT_TYPE_SUGGESTIONS = [
  "Rack",
  "Double-Deep",
  "Staging",
  "Bulk",
  "Receiving",
  "Floor",
];

function ManualLocationModal({
  initialRecord,
  existingLocationNos,
  typeSuggestions,
  onClose,
  onSave,
}: {
  initialRecord: MasterLocationRecord | null;
  existingLocationNos: ReadonlySet<string>;
  typeSuggestions: readonly string[];
  onClose: () => void;
  onSave: (record: MasterLocationRecord) => Promise<void>;
}) {
  const isEdit = Boolean(initialRecord);
  const [locationNo, setLocationNo] = useState(initialRecord?.locationNo ?? "");
  const [locationType, setLocationType] = useState(
    initialRecord?.locationType ?? "",
  );
  const [zoneNo, setZoneNo] = useState(initialRecord?.zoneNo ?? "");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  function handleLocationNoChange(raw: string) {
    const upper = raw.toUpperCase();
    setLocationNo(upper);
    setError(null);
    if (!zoneNo.trim()) {
      const parsed = parseLocationNo(upper);
      if (parsed?.zone) {
        setZoneNo(parsed.zone);
      }
    }
    if (!locationType.trim()) {
      const parsed = parseLocationNo(upper);
      if (parsed) {
        if (parsed.locationType === "staging") setLocationType("Staging");
        else if (parsed.isDeep) setLocationType("Double-Deep");
        else setLocationType("Rack");
      }
    }
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    const cleanLoc = locationNo.trim().toUpperCase();
    const cleanType = locationType.trim();
    const cleanZone = zoneNo.trim().toUpperCase();

    if (!cleanLoc) {
      setError("Location No wajib diisi.");
      return;
    }
    if (cleanLoc.length > MASTER_LOCATION_MAX_LENGTHS.locationNo) {
      setError(
        `Location No maksimal ${MASTER_LOCATION_MAX_LENGTHS.locationNo} karakter.`,
      );
      return;
    }
    if (!cleanType) {
      setError("Location Type wajib diisi.");
      return;
    }
    if (cleanType.length > MASTER_LOCATION_MAX_LENGTHS.locationType) {
      setError(
        `Location Type maksimal ${MASTER_LOCATION_MAX_LENGTHS.locationType} karakter.`,
      );
      return;
    }
    if (!cleanZone) {
      setError("Zone No wajib diisi.");
      return;
    }
    if (cleanZone.length > MASTER_LOCATION_MAX_LENGTHS.zoneNo) {
      setError(`Zone No maksimal ${MASTER_LOCATION_MAX_LENGTHS.zoneNo} karakter.`);
      return;
    }
    if (!isEdit && existingLocationNos.has(cleanLoc)) {
      setError(
        `Location No "${cleanLoc}" sudah terdaftar di Master Lokasi. Gunakan tombol Ubah untuk memperbarui.`,
      );
      return;
    }

    setIsSaving(true);
    try {
      await onSave({
        locationNo: cleanLoc,
        locationType: cleanType,
        zoneNo: cleanZone,
      });
      onClose();
    } catch (saveError) {
      setError(
        formatFirestoreErrorMessage(
          saveError,
          "Gagal menyimpan lokasi ke Firebase.",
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
        aria-labelledby="manual-location-title"
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-md overflow-hidden rounded-xl border border-border bg-card shadow-modal"
      >
        <div className="flex items-center justify-between border-b border-border bg-muted/40 px-5 py-3.5">
          <h2
            id="manual-location-title"
            className="text-sm font-bold text-foreground"
          >
            {isEdit ? "Ubah Lokasi" : "Tambah Lokasi Manual"}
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
              htmlFor="loc-no-input"
              className="text-xs font-semibold text-foreground"
            >
              Location No
            </label>
            <Input
              id="loc-no-input"
              value={locationNo}
              onChange={(event) => handleLocationNoChange(event.target.value)}
              placeholder="Contoh: NK-01-01"
              disabled={isEdit}
              className="font-mono uppercase"
              autoFocus={!isEdit}
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="loc-type-input"
              className="text-xs font-semibold text-foreground"
            >
              Location Type
            </label>
            <Input
              id="loc-type-input"
              list="master-location-type-options"
              value={locationType}
              onChange={(event) => {
                setLocationType(event.target.value);
                setError(null);
              }}
              placeholder="Contoh: Rack, Double-Deep, Staging"
            />
            <datalist id="master-location-type-options">
              {typeSuggestions.map((opt) => (
                <option key={opt} value={opt} />
              ))}
            </datalist>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="loc-zone-input"
              className="text-xs font-semibold text-foreground"
            >
              Zone No
            </label>
            <Input
              id="loc-zone-input"
              value={zoneNo}
              onChange={(event) => {
                setZoneNo(event.target.value.toUpperCase());
                setError(null);
              }}
              placeholder="Contoh: NK, NL, STG"
              className="font-mono uppercase"
            />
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
              {isSaving ? "Menyimpan..." : isEdit ? "Simpan Perubahan" : "Simpan Lokasi"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

function PasteImportLocationModal({
  existingLocationNos,
  onClose,
  onImport,
}: {
  existingLocationNos: ReadonlySet<string>;
  onClose: () => void;
  onImport: (records: readonly MasterLocationRecord[]) => Promise<void>;
}) {
  const [pasteText, setPasteText] = useState("");
  const [copiedHeader, setCopiedHeader] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const parsed = useMemo(() => {
    if (!pasteText.trim()) return null;
    const importResult = importMasterLocationsFromText(pasteText);
    const validation = validateMasterLocationImport(importResult);
    const uniqueRecords = new Map<string, MasterLocationRecord>();
    for (const row of importResult.rows) {
      if (row.data.locationNo && row.data.locationType && row.data.zoneNo) {
        uniqueRecords.set(row.data.locationNo, row.data);
      }
    }
    let newCount = 0;
    let updateCount = 0;
    for (const locNo of uniqueRecords.keys()) {
      if (existingLocationNos.has(locNo)) updateCount += 1;
      else newCount += 1;
    }
    return {
      importResult,
      validation,
      uniqueList: Array.from(uniqueRecords.values()),
      newCount,
      updateCount,
    };
  }, [pasteText, existingLocationNos]);

  async function handleCopyHeader() {
    try {
      await navigator.clipboard.writeText(
        MASTER_LOCATION_REQUIRED_COLUMNS.join("\t"),
      );
      setCopiedHeader(true);
      window.setTimeout(() => setCopiedHeader(false), 1800);
    } catch {
      // ignore clipboard errors inside restricted frames
    }
  }

  async function handleCommit() {
    if (!parsed || parsed.validation.hasErrors || parsed.uniqueList.length === 0) {
      return;
    }
    setSaveError(null);
    setIsSaving(true);
    try {
      await onImport(parsed.uniqueList);
      onClose();
    } catch (error) {
      setSaveError(
        formatFirestoreErrorMessage(
          error,
          "Gagal mengimpor Master Lokasi ke Firebase.",
        ),
      );
      setIsSaving(false);
    }
  }

  const canCommit =
    Boolean(parsed) &&
    !parsed?.validation.hasErrors &&
    (parsed?.uniqueList.length ?? 0) > 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-5"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="paste-location-title"
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-border bg-card shadow-modal"
      >
        <div className="flex items-center justify-between border-b border-border bg-muted/40 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <ClipboardPaste className="h-4 w-4 text-primary" />
            <h2
              id="paste-location-title"
              className="text-sm font-bold text-foreground sm:text-base"
            >
              Impor Copy-Paste Excel — Master Lokasi
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 px-3.5 py-2.5 text-xs">
            <div>
              <span className="font-semibold text-foreground">
                Header wajib:{" "}
              </span>
              <span className="font-mono text-primary">
                {MASTER_LOCATION_REQUIRED_COLUMNS.join(" | ")}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 px-2.5 text-xs"
                onClick={handleCopyHeader}
              >
                {copiedHeader ? (
                  <Check className="h-3.5 w-3.5 text-success" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedHeader ? "Disalin" : "Salin Header"}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-2.5 text-xs"
                onClick={() => setPasteText(SAMPLE_TSV)}
              >
                Contoh Format
              </Button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="master-location-paste"
              className="text-xs font-semibold text-foreground"
            >
              Tempel (Ctrl+V) tabel dari Excel di sini
            </label>
            <Textarea
              id="master-location-paste"
              value={pasteText}
              onChange={(event) => {
                setPasteText(event.target.value);
                setSaveError(null);
              }}
              placeholder={SAMPLE_TSV}
              rows={7}
              className="font-mono text-xs"
            />
          </div>

          {parsed && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Badge
                  variant={parsed.validation.hasErrors ? "destructive" : "success"}
                >
                  {parsed.validation.hasErrors
                    ? "Validasi Gagal"
                    : "Siap Diimpor"}
                </Badge>
                <span className="text-muted-foreground tabular-nums">
                  {parsed.uniqueList.length} lokasi unik ·{" "}
                  <strong className="text-foreground">
                    {parsed.newCount} baru
                  </strong>{" "}
                  ·{" "}
                  <strong className="text-foreground">
                    {parsed.updateCount} perbarui
                  </strong>
                </span>
              </div>

              {parsed.validation.issues.length > 0 && (
                <div className="max-h-36 space-y-1.5 overflow-y-auto rounded-lg border border-border bg-background p-3">
                  {parsed.validation.issues.slice(0, 20).map((issue, idx) => (
                    <div
                      key={`${issue.code}-${issue.rowNumber ?? idx}`}
                      className={`flex items-start gap-2 text-xs ${
                        issue.severity === "error"
                          ? "text-destructive"
                          : "text-warning"
                      }`}
                    >
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{issue.message}</span>
                    </div>
                  ))}
                  {parsed.validation.issues.length > 20 && (
                    <p className="text-2xs text-muted-foreground">
                      +{parsed.validation.issues.length - 20} catatan lainnya...
                    </p>
                  )}
                </div>
              )}

              {parsed.uniqueList.length > 0 && !parsed.validation.hasErrors && (
                <div className="overflow-hidden rounded-lg border border-border">
                  <div className="max-h-48 overflow-auto">
                    <table className="data-table w-full border-collapse text-left text-xs">
                      <thead className="sticky top-0 border-b border-border bg-muted">
                        <tr>
                          <th className="w-10 px-3 py-1.5 text-center">No</th>
                          <th className="px-3 py-1.5">Location No</th>
                          <th className="px-3 py-1.5">Location Type</th>
                          <th className="px-3 py-1.5">Zone No</th>
                          <th className="px-3 py-1.5">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {parsed.uniqueList.slice(0, 25).map((item, idx) => {
                          const exists = existingLocationNos.has(item.locationNo);
                          return (
                            <tr key={item.locationNo}>
                              <td className="px-3 py-1.5 text-center font-mono text-2xs text-muted-foreground tabular-nums">
                                {idx + 1}
                              </td>
                              <td className="px-3 py-1.5 font-mono font-semibold">
                                {item.locationNo}
                              </td>
                              <td className="px-3 py-1.5">{item.locationType}</td>
                              <td className="px-3 py-1.5 font-mono">
                                {item.zoneNo}
                              </td>
                              <td className="px-3 py-1.5">
                                <Badge variant={exists ? "info" : "success"}>
                                  {exists ? "Perbarui" : "Baru"}
                                </Badge>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  {parsed.uniqueList.length > 25 && (
                    <div className="border-t border-border bg-muted/30 px-3 py-1.5 text-2xs text-muted-foreground">
                      Menampilkan 25 dari {parsed.uniqueList.length} lokasi yang
                      akan disimpan.
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {saveError && (
            <p
              role="alert"
              className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive"
            >
              {saveError}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border bg-muted/30 px-5 py-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClose}
            disabled={isSaving}
          >
            Batal
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={handleCommit}
            disabled={!canCommit || isSaving}
          >
            <Check className="h-3.5 w-3.5" />
            {isSaving
              ? "Menyimpan..."
              : `Simpan ${parsed?.uniqueList.length ?? 0} Lokasi`}
          </Button>
        </div>
      </div>
    </div>
  );
}

export function MasterLocationWorkspace() {
  const {
    masterLocations,
    hasHydratedWorkspace,
    upsertMasterLocations,
    deleteMasterLocation,
  } = usePickplan();

  const [searchQuery, setSearchQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [zoneFilter, setZoneFilter] = useState("");
  const [page, setPage] = useState(1);
  const [manualModalState, setManualModalState] = useState<{
    open: boolean;
    record: MasterLocationRecord | null;
  }>({ open: false, record: null });
  const [pasteModalOpen, setPasteModalOpen] = useState(false);
  const [deletingLocationNo, setDeletingLocationNo] = useState<string | null>(
    null,
  );
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const existingLocationNos = useMemo(
    () => new Set(masterLocations.map((item) => item.locationNo)),
    [masterLocations],
  );

  const distinctTypes = useMemo(() => {
    const set = new Set<string>();
    for (const item of masterLocations) {
      if (item.locationType) set.add(item.locationType);
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [masterLocations]);

  const distinctZones = useMemo(() => {
    const set = new Set<string>();
    for (const item of masterLocations) {
      if (item.zoneNo) set.add(item.zoneNo);
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [masterLocations]);

  const typeSuggestions = useMemo(() => {
    const merged = new Set<string>([...distinctTypes, ...DEFAULT_TYPE_SUGGESTIONS]);
    return [...merged].sort((a, b) => a.localeCompare(b));
  }, [distinctTypes]);

  const filteredLocations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return masterLocations.filter((item) => {
      if (typeFilter && item.locationType !== typeFilter) return false;
      if (zoneFilter && item.zoneNo !== zoneFilter) return false;
      if (q) {
        const hit =
          item.locationNo.toLowerCase().includes(q) ||
          item.locationType.toLowerCase().includes(q) ||
          item.zoneNo.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [masterLocations, searchQuery, typeFilter, zoneFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredLocations.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredLocations.slice(start, start + PAGE_SIZE);
  }, [filteredLocations, safePage]);

  const hasFilters = Boolean(searchQuery.trim() || typeFilter || zoneFilter);

  function resetFilters() {
    setSearchQuery("");
    setTypeFilter("");
    setZoneFilter("");
    setPage(1);
  }

  async function handleSaveManual(record: MasterLocationRecord) {
    const summary = await upsertMasterLocations([record]);
    setFeedback({
      type: "success",
      text:
        summary.updatedCount > 0
          ? `Lokasi ${record.locationNo} berhasil diperbarui.`
          : `Lokasi ${record.locationNo} berhasil ditambahkan ke Master Lokasi.`,
    });
  }

  async function handlePasteImport(records: readonly MasterLocationRecord[]) {
    const summary = await upsertMasterLocations(records);
    setPage(1);
    setFeedback({
      type: "success",
      text: `Impor selesai: ${formatNumber(summary.addedCount)} lokasi baru, ${formatNumber(summary.updatedCount)} diperbarui (total ${formatNumber(summary.totalCount)} lokasi).`,
    });
  }

  async function handleDelete(locationNo: string) {
    setFeedback(null);
    setDeletingLocationNo(locationNo);
    try {
      await deleteMasterLocation(locationNo);
      setFeedback({
        type: "success",
        text: `Lokasi ${locationNo} berhasil dihapus dari Master Lokasi.`,
      });
    } catch (error) {
      setFeedback({
        type: "error",
        text: formatFirestoreErrorMessage(
          error,
          "Gagal menghapus lokasi dari Firebase.",
        ),
      });
    } finally {
      setDeletingLocationNo(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardContent className="flex items-center justify-between py-4">
            <div>
              <p className="text-xs font-medium text-muted-foreground">
                Total Lokasi
              </p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">
                {formatNumber(masterLocations.length)}
              </p>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <MapPin className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center justify-between py-4">
            <div>
              <p className="text-xs font-medium text-muted-foreground">
                Total Zone No
              </p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">
                {formatNumber(distinctZones.length)}
              </p>
            </div>
            <Badge variant="info">Zona Aktif</Badge>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center justify-between py-4">
            <div>
              <p className="text-xs font-medium text-muted-foreground">
                Location Type
              </p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">
                {formatNumber(distinctTypes.length)}
              </p>
            </div>
            <Badge variant="secondary">Kategori</Badge>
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
            <CardTitle className="text-base">
              Daftar Lokasi Terdaftar WMS
            </CardTitle>
            <CardDescription>
              Kelola data master lokasi untuk referensi gudang dan saran lokasi
              saat proses Putaway.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setPasteModalOpen(true)}
            >
              <ClipboardPaste className="h-4 w-4" />
              Impor Copy-Paste Excel
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => setManualModalState({ open: true, record: null })}
            >
              <Plus className="h-4 w-4" />
              Tambah Lokasi Manual
            </Button>
          </div>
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
                placeholder="Cari Location No, Location Type, atau Zone No..."
                className="h-8 pl-8 text-xs"
              />
            </div>

            <select
              value={typeFilter}
              onChange={(event) => {
                setTypeFilter(event.target.value);
                setPage(1);
              }}
              aria-label="Filter Location Type"
              className="h-8 rounded-md border border-input bg-card px-2.5 text-xs text-foreground"
            >
              <option value="">Semua Location Type</option>
              {distinctTypes.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>

            <select
              value={zoneFilter}
              onChange={(event) => {
                setZoneFilter(event.target.value);
                setPage(1);
              }}
              aria-label="Filter Zone No"
              className="h-8 rounded-md border border-input bg-card px-2.5 font-mono text-xs text-foreground"
            >
              <option value="">Semua Zone No</option>
              {distinctZones.map((zone) => (
                <option key={zone} value={zone}>
                  {zone}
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
              Memuat data Master Lokasi...
            </div>
          ) : masterLocations.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-border py-12 text-center">
              <MapPin className="h-8 w-8 text-muted-foreground/70" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-foreground">
                  Belum ada Master Lokasi
                </p>
                <p className="text-xs text-muted-foreground">
                  Tambahkan lokasi secara manual atau tempel (copy-paste) data
                  dari Excel dengan header{" "}
                  <span className="font-mono">
                    Location No, Location Type, Zone No
                  </span>
                  .
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setPasteModalOpen(true)}
                >
                  <ClipboardPaste className="h-3.5 w-3.5" />
                  Impor Copy-Paste Excel
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() =>
                    setManualModalState({ open: true, record: null })
                  }
                >
                  <Plus className="h-3.5 w-3.5" />
                  Tambah Lokasi Manual
                </Button>
              </div>
            </div>
          ) : filteredLocations.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border py-10 text-center text-xs text-muted-foreground">
              Tidak ada lokasi yang cocok dengan filter pencarian.
            </div>
          ) : (
            <>
              <div className="overflow-hidden rounded-lg border border-border">
                <div className="overflow-x-auto">
                  <table className="data-table w-full border-collapse text-left text-xs">
                    <thead className="border-b border-border bg-muted/50">
                      <tr>
                        <th className="w-12 px-3 py-2.5 text-center">No</th>
                        <th className="px-4 py-2.5">Location No</th>
                        <th className="px-4 py-2.5">Location Type</th>
                        <th className="px-4 py-2.5">Zone No</th>
                        <th className="w-28 px-4 py-2.5 text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {pageRows.map((item, idx) => (
                        <tr
                          key={item.locationNo}
                          className="transition-colors hover:bg-muted/30"
                        >
                          <td className="px-3 py-2.5 text-center font-mono text-2xs text-muted-foreground tabular-nums">
                            {(safePage - 1) * PAGE_SIZE + idx + 1}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 font-mono font-semibold text-foreground">
                            {item.locationNo}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5">
                            <Badge variant="outline">{item.locationType}</Badge>
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 font-mono text-muted-foreground">
                            {item.zoneNo}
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
                                aria-label={`Ubah ${item.locationNo}`}
                                className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete(item.locationNo)}
                                disabled={deletingLocationNo === item.locationNo}
                                aria-label={`Hapus ${item.locationNo}`}
                                className="rounded p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-40"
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
                    {Math.min(safePage * PAGE_SIZE, filteredLocations.length)}
                  </strong>{" "}
                  dari{" "}
                  <strong className="text-foreground">
                    {formatNumber(filteredLocations.length)}
                  </strong>{" "}
                  lokasi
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
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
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
        <ManualLocationModal
          initialRecord={manualModalState.record}
          existingLocationNos={existingLocationNos}
          typeSuggestions={typeSuggestions}
          onClose={() => setManualModalState({ open: false, record: null })}
          onSave={handleSaveManual}
        />
      )}

      {pasteModalOpen && (
        <PasteImportLocationModal
          existingLocationNos={existingLocationNos}
          onClose={() => setPasteModalOpen(false)}
          onImport={handlePasteImport}
        />
      )}
    </div>
  );
}

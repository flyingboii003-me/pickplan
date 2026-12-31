"use client";

import { useRef, useState } from "react";
import { ClipboardPaste, Download, Trash2, Upload } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Textarea,
} from "@/components/ui";
import {
  downloadTemplateWorkbook,
  type IndexedImportRow,
  type TabularImportResult,
} from "@/modules/import";
import type { DatasetValidationResult } from "@/modules/validation";
import { ValidationSummary } from "./validation-summary";

export interface PreviewColumn<T> {
  header: string;
  render: (row: T) => React.ReactNode;
  alignRight?: boolean;
}

interface DataImportPanelProps<T> {
  title: string;
  requiredColumns: readonly string[];
  previewColumns: readonly PreviewColumn<T>[];
  pastePlaceholder: string;
  downloadTemplateColumns?: readonly string[];
  initialRows?: IndexedImportRow<T>[];
  initialValidation?: DatasetValidationResult | null;
  statusMessage?: string | null;
  saveError?: string | null;
  isSaving?: boolean;
  controls?: React.ReactNode;
  importFromBuffer: (buffer: ArrayBuffer) => TabularImportResult<T>;
  importFromText: (text: string) => TabularImportResult<T>;
  validateResult: (result: TabularImportResult<T>) => DatasetValidationResult;
  onDataChange: (
    rows: IndexedImportRow<T>[],
    validation: DatasetValidationResult | null,
    fileName: string | null,
  ) => void;
}

type InputMode = "file" | "paste";

export function DataImportPanel<T>({
  title,
  requiredColumns,
  previewColumns,
  pastePlaceholder,
  downloadTemplateColumns,
  initialRows = [],
  initialValidation = null,
  statusMessage = null,
  saveError = null,
  isSaving = false,
  controls = null,
  importFromBuffer,
  importFromText,
  validateResult,
  onDataChange,
}: DataImportPanelProps<T>) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<InputMode>("file");
  const [pastedText, setPastedText] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [localRows, setLocalRows] = useState<IndexedImportRow<T>[] | null>(null);
  const [localValidation, setLocalValidation] = useState<DatasetValidationResult | null>(null);
  const [hasLocalOverride, setHasLocalOverride] = useState(false);
  const [readError, setReadError] = useState<string | null>(null);

  const rows = hasLocalOverride ? (localRows ?? []) : initialRows;
  const validation = hasLocalOverride ? localValidation : initialValidation;

  function applyImport(result: TabularImportResult<T>, sourceFileName: string | null) {
    const nextValidation = validateResult(result);
    setLocalRows(result.rows);
    setLocalValidation(nextValidation);
    setHasLocalOverride(true);
    setReadError(null);
    onDataChange(result.rows, nextValidation, sourceFileName);
  }

  function handleDownloadTemplate() {
    if (!downloadTemplateColumns) return;
    const slug = title.trim().toLowerCase().replace(/\s+/g, "-");
    downloadTemplateWorkbook(downloadTemplateColumns, title, `template-${slug}.xlsx`);
  }

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    try {
      const buffer = await file.arrayBuffer();
      setFileName(file.name);
      applyImport(importFromBuffer(buffer), file.name);
    } catch {
      setReadError("File tidak dapat dibaca. Gunakan format .xlsx, .xls, atau .csv.");
      setLocalRows([]);
      setLocalValidation(null);
      setHasLocalOverride(true);
      onDataChange([], null, file.name);
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  }

  function handleProcessPaste() {
    setFileName(null);
    applyImport(importFromText(pastedText), "Copy-Paste");
  }

  function handleClearInput() {
    setPastedText("");
    setFileName(null);
    setLocalRows(null);
    setLocalValidation(null);
    setHasLocalOverride(false);
    setReadError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  const previewRows = rows.slice(0, 5);

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <div>
          <CardTitle>{title}</CardTitle>
          <CardDescription>Kolom wajib: {requiredColumns.join(", ")}</CardDescription>
        </div>
        {validation && (
          <Badge variant={validation.hasErrors ? "destructive" : "success"}>
            {validation.totalRows} baris
          </Badge>
        )}
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-lg border border-border bg-muted p-0.5">
            <button
              type="button"
              disabled={isSaving}
              onClick={() => setMode("file")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                mode === "file"
                  ? "bg-card text-foreground shadow-card"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Upload className="h-3.5 w-3.5" />
              Unggah File
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={() => setMode("paste")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                mode === "paste"
                  ? "bg-card text-foreground shadow-card"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <ClipboardPaste className="h-3.5 w-3.5" />
              Copy-Paste
            </button>
          </div>

          <div className="flex items-center gap-2">
            {downloadTemplateColumns && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleDownloadTemplate}
                disabled={isSaving}
              >
                <Download className="h-3.5 w-3.5" />
                Unduh Template
              </Button>
            )}
            {(hasLocalOverride || pastedText || fileName) && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleClearInput}
                disabled={isSaving}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Bersihkan Input
              </Button>
            )}
          </div>
        </div>

        {mode === "file" ? (
          <div className="flex flex-col gap-2 rounded-lg border border-dashed border-border bg-muted/30 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-xs text-muted-foreground">
              {fileName ? (
                <span className="font-medium text-foreground">{fileName}</span>
              ) : (
                <span>Format .xlsx, .xls, atau .csv</span>
              )}
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleFileChange}
              disabled={isSaving}
              className="hidden"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isSaving}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="h-3.5 w-3.5" />
              {isSaving ? "Menyimpan..." : "Pilih File"}
            </Button>
          </div>
        ) : (
          <div className="space-y-2.5">
            <Textarea
              label={`Data ${title}`}
              hint="Sertakan baris header kolom di baris pertama."
              placeholder={pastePlaceholder}
              value={pastedText}
              onChange={(event) => setPastedText(event.target.value)}
              disabled={isSaving}
              className="font-mono text-xs"
            />
            <Button
              type="button"
              size="sm"
              onClick={handleProcessPaste}
              disabled={isSaving || !pastedText.trim()}
            >
              {isSaving ? "Menyimpan..." : "Proses & Simpan"}
            </Button>
          </div>
        )}

        {controls}

        {statusMessage && (
          <div
            role="status"
            className="rounded-lg border border-primary/25 bg-primary/5 px-3 py-2 text-xs text-foreground"
          >
            {statusMessage}
          </div>
        )}

        {saveError && (
          <div
            role="alert"
            className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive"
          >
            {saveError}
          </div>
        )}

        {readError && (
          <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {readError}
          </div>
        )}

        {validation && <ValidationSummary validation={validation} />}

        {previewRows.length > 0 && (
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="data-table w-full border-collapse text-left text-xs">
              <thead className="border-b border-border bg-muted/60 text-muted-foreground">
                <tr>
                  <th className="px-3 py-2">Baris</th>
                  {previewColumns.map((col) => (
                    <th
                      key={col.header}
                      className={`px-3 py-2 ${col.alignRight ? "text-right" : ""}`}
                    >
                      {col.header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border bg-card">
                {previewRows.map((entry) => (
                  <tr key={entry.rowNumber} className="hover:bg-muted/30">
                    <td className="px-3 py-2 text-muted-foreground">{entry.rowNumber}</td>
                    {previewColumns.map((col) => (
                      <td
                        key={col.header}
                        className={`px-3 py-2 ${col.alignRight ? "text-right font-mono" : ""}`}
                      >
                        {col.render(entry.data)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length > previewRows.length && (
              <div className="border-t border-border bg-muted/30 px-3 py-1.5 text-2xs text-muted-foreground">
                Menampilkan {previewRows.length} dari {rows.length} baris.
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

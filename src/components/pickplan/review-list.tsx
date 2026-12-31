"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Loader2, Trash2, UploadCloud } from "lucide-react";
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui";
import { formatDateTime, formatNumber } from "@/lib/format";
import { usePickplan } from "./pickplan-provider";

function getErrorMessage(error: unknown, fallback: string): string {
  if (!(error instanceof Error) || !error.message) return fallback;
  if (error.message.startsWith('{"error":')) {
    try {
      const parsed = JSON.parse(error.message) as { error?: string };
      return parsed.error || fallback;
    } catch {
      return fallback;
    }
  }
  return error.message;
}

export function ReviewList() {
  const {
    savedReviewSummaries,
    hasHydratedReviews,
    workspaceError,
    legacyLocalReviewsCount,
    deleteSavedReview,
    migrateLegacyLocalReviews,
  } = usePickplan();

  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isMigrating, setIsMigrating] = useState(false);
  const [migrationMessage, setMigrationMessage] = useState<string | null>(null);

  async function handleDelete(reviewId: string) {
    setActionError(null);
    setDeletingId(reviewId);
    try {
      await deleteSavedReview(reviewId);
    } catch (error) {
      setActionError(
        getErrorMessage(error, "Gagal menghapus rekomendasi picking dari Firebase."),
      );
    } finally {
      setDeletingId(null);
    }
  }

  async function handleMigrateLegacy() {
    setActionError(null);
    setMigrationMessage(null);
    setIsMigrating(true);
    try {
      const count = await migrateLegacyLocalReviews();
      setMigrationMessage(
        `${count} rekomendasi lama berhasil dipindahkan ke Firebase Firestore.`,
      );
    } catch (error) {
      setActionError(
        getErrorMessage(
          error,
          "Gagal memindahkan rekomendasi lama ke Firebase Firestore.",
        ),
      );
    } finally {
      setIsMigrating(false);
    }
  }

  const migrationBanner =
    legacyLocalReviewsCount > 0 ? (
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/25 bg-primary/5 px-4 py-3 text-xs">
        <div className="space-y-0.5">
          <p className="font-semibold text-foreground">
            Ditemukan {legacyLocalReviewsCount} rekomendasi lama di browser ini
          </p>
          <p className="text-muted-foreground">
            Pindahkan ke Firebase Firestore agar dapat diakses bersama oleh seluruh tim.
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={isMigrating}
          onClick={() => void handleMigrateLegacy()}
        >
          {isMigrating ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <UploadCloud className="h-3.5 w-3.5" />
          )}
          {isMigrating ? "Memindahkan..." : "Pindahkan ke Firebase"}
        </Button>
      </div>
    ) : null;

  const feedbackBanner = (
    <>
      {(actionError || workspaceError) && (
        <div
          role="alert"
          className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs font-medium text-destructive"
        >
          {actionError || workspaceError}
        </div>
      )}
      {migrationMessage && (
        <div
          role="status"
          className="mb-4 rounded-lg border border-success/30 bg-success/10 px-3.5 py-2.5 text-xs font-medium text-foreground"
        >
          {migrationMessage}
        </div>
      )}
    </>
  );

  if (!hasHydratedReviews) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-muted-foreground">
          Memuat daftar review tersimpan...
        </CardContent>
      </Card>
    );
  }

  if (savedReviewSummaries.length === 0) {
    return (
      <div className="space-y-4">
        {migrationBanner}
        {feedbackBanner}
        <Card>
          <CardHeader>
            <CardTitle>Belum Ada Rekomendasi Tersimpan</CardTitle>
            <CardDescription>
              Buat rekomendasi picking di halaman Pilih Shipment lalu tekan{" "}
              <strong className="font-semibold text-foreground">
                Simpan untuk Review
              </strong>{" "}
              agar muncul di daftar ini.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Link href="/shipment">
              <Button variant="outline" size="sm">
                <ArrowLeft className="h-3.5 w-3.5" />
                Ke Pilih Shipment
              </Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {migrationBanner}
      {feedbackBanner}
      <Card>
        <CardHeader className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Daftar Rekomendasi Tersimpan</CardTitle>
            <CardDescription>
              {savedReviewSummaries.length} rekomendasi siap ditinjau dan dicetak ke PDF.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="data-table w-full border-collapse text-left text-xs">
              <thead className="border-b border-border bg-muted/60 text-muted-foreground">
                <tr>
                  <th className="w-12 px-3 py-2.5 text-center">No</th>
                  <th className="px-3 py-2.5">Kode Rekomendasi</th>
                  <th className="px-3 py-2.5">Tanggal Simpan</th>
                  <th className="px-3 py-2.5">Kode Customer</th>
                  <th className="px-3 py-2.5">Nama Customer</th>
                  <th className="px-3 py-2.5 text-right">Total Qty</th>
                  <th className="px-3 py-2.5 text-right">Total Shipment</th>
                  <th className="w-40 px-3 py-2.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border bg-card">
                {savedReviewSummaries.map((summary, index) => {
                  const isDeleting = deletingId === summary.id;

                  return (
                    <tr key={summary.id} className="hover:bg-muted/30">
                      <td className="px-3 py-3 text-center font-medium text-muted-foreground tabular-nums">
                        {index + 1}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 font-mono font-semibold text-foreground">
                        {summary.referenceCode || "—"}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-muted-foreground tabular-nums">
                        {formatDateTime(summary.savedAt)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 font-mono font-semibold text-foreground">
                        {summary.customerNo || "—"}
                      </td>
                      <td className="px-3 py-3 font-medium text-foreground">
                        {summary.customerName || "—"}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right font-mono font-semibold text-foreground tabular-nums">
                        {formatNumber(summary.totalQty)} krt
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-semibold text-foreground tabular-nums">
                        {summary.shipmentCount}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center justify-end gap-1.5">
                          <Link href={`/review/${summary.id}`}>
                            <Button type="button" size="sm" variant="default">
                              Review
                              <ArrowRight className="h-3.5 w-3.5" />
                            </Button>
                          </Link>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={isDeleting}
                            onClick={() => void handleDelete(summary.id)}
                            aria-label={`Hapus review ${summary.referenceCode || summary.customerName || summary.customerNo}`}
                            className="h-8 w-8 p-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                          >
                            {isDeleting ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="h-3.5 w-3.5" />
                            )}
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
    </div>
  );
}

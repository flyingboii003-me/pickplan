"use client";

import Link from "next/link";
import { ArrowLeft, ArrowRight, Trash2 } from "lucide-react";
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui";
import {
  getSavedReviewShipmentCount,
  getSavedReviewTotalQty,
} from "@/modules/picking";
import { usePickplan } from "./pickplan-provider";

function formatSavedDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function ReviewList() {
  const { savedReviews, hasHydratedReviews, deleteSavedReview } = usePickplan();

  if (!hasHydratedReviews) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-muted-foreground">
          Memuat daftar review tersimpan...
        </CardContent>
      </Card>
    );
  }

  if (savedReviews.length === 0) {
    return (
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
    );
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle>Daftar Rekomendasi Tersimpan</CardTitle>
          <CardDescription>
            {savedReviews.length} rekomendasi siap ditinjau dan dicetak ke PDF.
          </CardDescription>
        </div>
      </CardHeader>
      <CardContent>
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="data-table w-full border-collapse text-left text-xs">
            <thead className="border-b border-border bg-muted/60 text-muted-foreground">
              <tr>
                <th className="w-12 px-3 py-2.5 text-center">No</th>
                <th className="px-3 py-2.5">Tanggal Simpan</th>
                <th className="px-3 py-2.5">Kode Customer</th>
                <th className="px-3 py-2.5">Nama Customer</th>
                <th className="px-3 py-2.5 text-right">Total Qty</th>
                <th className="px-3 py-2.5 text-right">Total Shipment</th>
                <th className="w-40 px-3 py-2.5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border bg-card">
              {savedReviews.map((record, index) => {
                const totalQty = getSavedReviewTotalQty(record);
                const totalShipment = getSavedReviewShipmentCount(record);

                return (
                  <tr key={record.id} className="hover:bg-muted/30">
                    <td className="px-3 py-3 text-center font-medium text-muted-foreground tabular-nums">
                      {index + 1}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-muted-foreground tabular-nums">
                      {formatSavedDate(record.snapshot.savedAt)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 font-mono font-semibold text-foreground">
                      {record.snapshot.customerNo || "—"}
                    </td>
                    <td className="px-3 py-3 font-medium text-foreground">
                      {record.snapshot.customerName || "—"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-mono font-semibold text-foreground tabular-nums">
                      {totalQty.toLocaleString("id-ID")} krt
                    </td>
                    <td className="px-3 py-3 text-right font-mono font-semibold text-foreground tabular-nums">
                      {totalShipment}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center justify-end gap-1.5">
                        <Link href={`/review/${record.id}`}>
                          <Button type="button" size="sm" variant="default">
                            Review
                            <ArrowRight className="h-3.5 w-3.5" />
                          </Button>
                        </Link>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => deleteSavedReview(record.id)}
                          aria-label={`Hapus review ${record.snapshot.customerName || record.snapshot.customerNo}`}
                          className="h-8 w-8 p-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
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
  );
}

"use client";

import { Badge, Card, CardContent, CardHeader, CardTitle } from "@/components/ui";
import type { ReviewSkuReconciliation } from "@/modules/picking";

interface ReviewReconciliationCardProps {
  items: readonly ReviewSkuReconciliation[];
}

export function ReviewReconciliationCard({
  items,
}: ReviewReconciliationCardProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Rekonsiliasi Kebutuhan SKU</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="data-table w-full border-collapse text-left text-xs">
            <thead className="border-b border-border bg-muted/60 text-muted-foreground">
              <tr>
                <th className="px-3.5 py-2.5">Part Number / Nama Barang</th>
                <th className="px-3.5 py-2.5 text-right">Kebutuhan</th>
                <th className="px-3.5 py-2.5 text-right">Teralokasi</th>
                <th className="px-3.5 py-2.5 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border bg-card">
              {items.map((item) => (
                <tr key={item.productNo} className="hover:bg-muted/25">
                  <td className="px-3.5 py-3">
                    <div className="font-mono font-semibold text-foreground">
                      {item.productNo}
                    </div>
                    <div className="mt-0.5 text-muted-foreground">
                      {item.productName}
                    </div>
                  </td>
                  <td className="px-3.5 py-3 text-right font-mono font-medium text-muted-foreground tabular-nums">
                    {item.requiredQty}
                  </td>
                  <td className="px-3.5 py-3 text-right font-mono font-bold text-foreground tabular-nums">
                    {item.allocatedQty}
                  </td>
                  <td className="px-3.5 py-3 text-right">
                    {item.shortageQty > 0 ? (
                      <Badge variant="warning">
                        Kurang {item.shortageQty} krt
                      </Badge>
                    ) : item.overageQty > 0 ? (
                      <Badge variant="destructive">
                        Lebih {item.overageQty} krt
                      </Badge>
                    ) : (
                      <Badge variant="success">Sesuai</Badge>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}

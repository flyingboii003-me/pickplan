"use client";

import { useMemo } from "react";
import { QRCodeSVG } from "qrcode.react";
import { formatNumber } from "@/lib/format";
import { buildUnloadingSheetItems } from "@/modules/inbound";
import type { InboundPlanHeaderMeta, InboundPlanRecord } from "@/types";

interface UnloadingSheetPrintProps {
  plan: InboundPlanRecord;
  headerOverride?: Partial<InboundPlanHeaderMeta>;
  wmsUppMap?: ReadonlyMap<string, number>;
}

export function UnloadingSheetPrint({
  plan,
  headerOverride,
  wmsUppMap,
}: UnloadingSheetPrintProps) {
  const meta = {
    planDate: headerOverride?.planDate ?? plan.planDate,
    sender: headerOverride?.sender ?? plan.sender,
    ajuRaNo: headerOverride?.ajuRaNo ?? plan.ajuRaNo,
    containerNo: headerOverride?.containerNo ?? plan.containerNo,
    sealNo: headerOverride?.sealNo ?? plan.sealNo,
    policeNo: headerOverride?.policeNo ?? plan.policeNo,
    entryTime: headerOverride?.entryTime ?? plan.entryTime,
    unloadStartTime: headerOverride?.unloadStartTime ?? plan.unloadStartTime,
    unloadEndTime: headerOverride?.unloadEndTime ?? plan.unloadEndTime,
    grTime: headerOverride?.grTime ?? plan.grTime,
    shift: headerOverride?.shift ?? plan.shift,
  };

  const items = useMemo(
    () => buildUnloadingSheetItems(plan, wmsUppMap),
    [plan, wmsUppMap],
  );

  const remarkRows = useMemo(() => {
    const populated = plan.grLines
      .filter((line) => line.remark.trim().length > 0)
      .slice(0, 5)
      .map((line) => ({
        productNo: line.productNo,
        productName: line.productName,
        lotNo: line.lotNo,
        expiryDate: line.expiryDate,
        remark: line.remark,
      }));
    const padded = [...populated];
    while (padded.length < 5) {
      padded.push({
        productNo: "",
        productName: "",
        lotNo: "",
        expiryDate: "",
        remark: "",
      });
    }
    return padded;
  }, [plan.grLines]);

  const totalPagesEstimate = Math.max(1, Math.ceil(items.length / 4));

  return (
    <section
      aria-label="Dokumen Cetak Form Unloading"
      className="hidden bg-white text-black print:block"
    >
      <div className="mb-2 flex items-start justify-between gap-4">
        <div className="w-40" />
        <p className="text-center text-[10px] text-neutral-800">
          Page 1 of {totalPagesEstimate}
        </p>
        <h1 className="w-40 text-right text-sm font-bold tracking-wide text-black underline underline-offset-2">
          FORM UNLOADING
        </h1>
      </div>

      <div className="mb-3 flex items-center gap-6">
        <p className="text-sm font-bold text-black">
          RO : <span className="font-mono">{plan.roNo}</span>
        </p>
        {plan.roNo && (
          <QRCodeSVG
            value={plan.roNo}
            size={62}
            level="M"
            bgColor="#ffffff"
            fgColor="#000000"
          />
        )}
      </div>

      <table className="mb-4 w-full border-collapse text-[10.5px] text-black">
        <tbody>
          <tr>
            <td className="w-[34%] border border-black px-1.5 py-1">
              <span className="font-semibold">Tanggal : </span>
              <span>{meta.planDate || ""}</span>
            </td>
            <td className="w-[33%] border border-black px-1.5 py-1">
              <span className="font-semibold">No Seal : </span>
              <span className="font-mono">{meta.sealNo || ""}</span>
            </td>
            <td className="w-[33%] border border-black px-1.5 py-1">
              <span className="font-semibold">Jam Mulai Bongkar : </span>
              <span className="font-mono">{meta.unloadStartTime || ""}</span>
            </td>
          </tr>
          <tr>
            <td className="border border-black px-1.5 py-1">
              <span className="font-semibold">Customer : </span>
              <span>
                {plan.customerName && plan.customerName !== "—"
                  ? plan.customerName
                  : ""}
              </span>
            </td>
            <td className="border border-black px-1.5 py-1">
              <span className="font-semibold">Pengirim : </span>
              <span>{meta.sender || ""}</span>
            </td>
            <td className="border border-black px-1.5 py-1">
              <span className="font-semibold">Jam Selesai Bongkar : </span>
              <span className="font-mono">{meta.unloadEndTime || ""}</span>
            </td>
          </tr>
          <tr>
            <td className="border border-black px-1.5 py-1">
              <span className="font-semibold">No Aju Ra : </span>
              <span className="font-mono">{meta.ajuRaNo || ""}</span>
            </td>
            <td className="border border-black px-1.5 py-1">
              <span className="font-semibold">No Polisi : </span>
              <span className="font-mono">{meta.policeNo || ""}</span>
            </td>
            <td className="border border-black px-1.5 py-1">
              <span className="font-semibold">Jam GR : </span>
              <span className="font-mono">{meta.grTime || ""}</span>
            </td>
          </tr>
          <tr>
            <td className="border border-black px-1.5 py-1">
              <span className="font-semibold">No Container : </span>
              <span className="font-mono">{meta.containerNo || ""}</span>
            </td>
            <td className="border border-black px-1.5 py-1">
              <span className="font-semibold">Jam Masuk : </span>
              <span className="font-mono">{meta.entryTime || ""}</span>
            </td>
            <td className="border border-black px-1.5 py-1">
              {meta.shift ? (
                <>
                  <span className="font-semibold">Shift : </span>
                  <span>{meta.shift}</span>
                </>
              ) : (
                <span>&nbsp;</span>
              )}
            </td>
          </tr>
        </tbody>
      </table>

      <table className="inbound-print-table mb-3 w-full border-collapse text-[10px] text-black">
        <thead>
          <tr className="bg-neutral-100">
            <th className="w-7 border border-black px-1 py-1 text-center font-semibold">
              No
            </th>
            <th className="w-24 border border-black px-1 py-1 text-center font-semibold">
              Product Code
            </th>
            <th className="w-40 border border-black px-1 py-1 text-center font-semibold">
              Description
            </th>
            <th className="w-16 border border-black px-1 py-1 text-center font-semibold">
              Lot No
            </th>
            <th className="w-16 border border-black px-1 py-1 text-center font-semibold">
              Expired
            </th>
            <th
              colSpan={6}
              className="border border-black px-1 py-1 text-center font-semibold uppercase"
            >
              Actual Yang Dibongkar
            </th>
            <th className="w-14 border border-black px-1 py-1 text-center font-semibold">
              Total
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => {
            const subRows = Array.from({ length: item.tallyRows }, (_, i) => i);
            const splitHint =
              item.upp && item.upp > 0
                ? item.remainderQty > 0
                  ? `${item.fullPalletCount} full + ${formatNumber(item.remainderQty)} krt`
                  : `${item.fullPalletCount} full pallet`
                : `${item.palletCount} baris`;

            return subRows.map((subIndex) => (
              <tr
                key={`${item.productNo}-${subIndex}`}
                className="break-inside-avoid"
              >
                {subIndex === 0 && (
                  <>
                    <td
                      rowSpan={item.tallyRows}
                      className="border border-black px-1 py-1.5 text-center align-top tabular-nums"
                    >
                      {item.no}
                    </td>
                    <td
                      rowSpan={item.tallyRows}
                      className="border border-black px-1.5 py-1.5 align-top"
                    >
                      <p className="mb-1.5 break-all font-mono text-[9.5px] font-medium leading-tight">
                        {item.productNo}
                      </p>
                      <div className="flex justify-center">
                        <QRCodeSVG
                          value={item.productNo}
                          size={48}
                          level="M"
                          bgColor="#ffffff"
                          fgColor="#000000"
                        />
                      </div>
                    </td>
                    <td
                      rowSpan={item.tallyRows}
                      className="border border-black px-1.5 py-1.5 align-top leading-snug"
                    >
                      <p className="font-medium text-black">{item.productName}</p>
                      <p className="mt-1.5 text-[9px] text-neutral-700 tabular-nums">
                        Plan: {formatNumber(item.totalQty)} krt
                        {item.upp ? ` · UPP: ${formatNumber(item.upp)}` : ""}
                      </p>
                      <p className="text-[9px] text-neutral-700 tabular-nums">
                        Est.: {splitHint}
                      </p>
                    </td>
                    <td
                      rowSpan={item.tallyRows}
                      className="break-all border border-black px-1 py-1.5 text-center align-top font-mono text-[9px]"
                    >
                      {item.lotSummary || ""}
                    </td>
                    <td
                      rowSpan={item.tallyRows}
                      className="break-all border border-black px-1 py-1.5 text-center align-top font-mono text-[9px]"
                    >
                      {item.expirySummary || ""}
                    </td>
                  </>
                )}

                {Array.from({ length: item.tallyColumns }, (_, colIndex) => (
                  <td
                    key={colIndex}
                    className="h-[18px] w-7 border border-black px-0.5 py-0"
                  >
                    &nbsp;
                  </td>
                ))}
                <td className="h-[18px] border border-black px-1 py-0">&nbsp;</td>
              </tr>
            ));
          })}
        </tbody>
      </table>

      <div className="inbound-print-avoid-break mt-2">
        <p className="mb-1 text-center text-[10.5px] font-semibold uppercase tracking-wide text-black">
          Catatan Khusus
        </p>
        <table className="w-full border-collapse text-[10px] text-black">
          <thead>
            <tr className="bg-neutral-100">
              <th className="w-28 border border-black px-1.5 py-1 text-center font-semibold">
                Product No
              </th>
              <th className="w-40 border border-black px-1.5 py-1 text-center font-semibold">
                Description
              </th>
              <th className="w-20 border border-black px-1.5 py-1 text-center font-semibold">
                Lot No
              </th>
              <th className="w-20 border border-black px-1.5 py-1 text-center font-semibold">
                Expired
              </th>
              <th className="border border-black px-1.5 py-1 text-center font-semibold">
                Catatan
              </th>
            </tr>
          </thead>
          <tbody>
            {remarkRows.map((row, idx) => (
              <tr key={idx}>
                <td className="h-[22px] border border-black px-1.5 py-0.5 font-mono text-[9.5px]">
                  {row.productNo || "\u00A0"}
                </td>
                <td className="h-[22px] border border-black px-1.5 py-0.5 text-[9.5px]">
                  {row.productName || "\u00A0"}
                </td>
                <td className="h-[22px] border border-black px-1.5 py-0.5 font-mono text-[9.5px]">
                  {row.lotNo || "\u00A0"}
                </td>
                <td className="h-[22px] border border-black px-1.5 py-0.5 font-mono text-[9.5px]">
                  {row.expiryDate || "\u00A0"}
                </td>
                <td className="h-[22px] border border-black px-1.5 py-0.5 text-[9.5px]">
                  {row.remark || "\u00A0"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="inbound-print-avoid-break mt-14">
        <table className="w-full border-collapse text-center text-[10.5px] text-black">
          <thead>
            <tr>
              <th className="w-1/4 border border-black px-2 py-1 font-medium">
                Tanda Tangan
              </th>
              <th className="w-1/4 border border-black px-2 py-1 font-medium">
                Tanda Tangan
              </th>
              <th className="w-1/4 border border-black px-2 py-1 font-medium">
                Tanda Tangan
              </th>
              <th className="w-1/4 border border-black px-2 py-1 font-medium">
                Tanda Tangan
              </th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="h-16 border border-black">&nbsp;</td>
              <td className="h-16 border border-black">&nbsp;</td>
              <td className="h-16 border border-black">&nbsp;</td>
              <td className="h-16 border border-black">&nbsp;</td>
            </tr>
            <tr>
              <td className="border border-black px-2 py-1 font-medium">
                Inbound Tally Clerk
              </td>
              <td className="border border-black px-2 py-1 font-medium">
                Driver
              </td>
              <td className="border border-black px-2 py-1 font-medium">
                Security
              </td>
              <td className="border border-black px-2 py-1 font-medium">GR</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}

"use client";

import { useMemo } from "react";
import { formatNumber } from "@/lib/format";
import {
  buildPutawayFormGroups,
  type PutawayFormPalletRow,
} from "@/modules/inbound";
import type { InboundPlanHeaderMeta, InboundPlanRecord } from "@/types";

interface PutawayFormPrintProps {
  plan: InboundPlanRecord;
  headerOverride?: Partial<InboundPlanHeaderMeta>;
  wmsUppMap?: ReadonlyMap<string, number>;
}

type PrintableRow =
  | { kind: "pallet"; key: string; row: PutawayFormPalletRow }
  | { kind: "blank"; key: string };

const MIN_VISIBLE_ROWS = 26;

export function PutawayFormPrint({
  plan,
  headerOverride,
  wmsUppMap,
}: PutawayFormPrintProps) {
  const groups = useMemo(
    () => buildPutawayFormGroups(plan, wmsUppMap),
    [plan, wmsUppMap],
  );

  const totalQty = useMemo(
    () => groups.reduce((sum, group) => sum + group.totalQty, 0),
    [groups],
  );

  const printableRows = useMemo<PrintableRow[]>(() => {
    const out: PrintableRow[] = [];

    groups.forEach((group, groupIndex) => {
      for (const row of group.rows) {
        out.push({
          kind: "pallet",
          key: `${group.productNo}-${row.rowNo}-${row.palletNo}`,
          row,
        });
      }
      if (groupIndex < groups.length - 1) {
        out.push({
          kind: "blank",
          key: `sep-${group.productNo}-${groupIndex}`,
        });
      }
    });

    while (out.length < MIN_VISIBLE_ROWS) {
      out.push({ kind: "blank", key: `pad-${out.length}` });
    }

    return out;
  }, [groups]);

  const planDate = headerOverride?.planDate ?? plan.planDate;
  const shift = headerOverride?.shift ?? plan.shift;
  const dateShiftDisplay = [planDate, shift].filter(Boolean).join(" / ");

  return (
    <section
      aria-label="Dokumen Cetak Putaway Form"
      className="hidden bg-white text-black print:block"
    >
      <table className="inbound-print-table w-full border-collapse text-[10.5px] text-black">
        <thead>
          <tr>
            <th colSpan={6} className="border-0 bg-white p-0 pb-2 text-left font-normal">
              <div className="flex items-center justify-between gap-4">
                <div className="w-[28%]">
                  <p className="text-lg font-extrabold tracking-widest text-black">
                    STRATO
                  </p>
                  <p className="text-[9px] font-medium uppercase tracking-wider text-neutral-600">
                    Digital Warehouse Hub
                  </p>
                </div>
                <div className="flex-1 text-center">
                  <p className="font-mono text-3xl font-extrabold tracking-tight text-black">
                    {plan.roNo}
                  </p>
                </div>
                <div className="w-[28%] text-right">
                  <p className="text-xs font-bold leading-snug text-black">
                    {plan.customerName && plan.customerName !== "—"
                      ? plan.customerName
                      : ""}
                  </p>
                  {plan.customerNo && (
                    <p className="font-mono text-[9.5px] text-neutral-600">
                      {plan.customerNo}
                    </p>
                  )}
                </div>
              </div>
            </th>
          </tr>

          <tr>
            <th
              colSpan={3}
              className="border-0 bg-white px-0 pb-1 pt-0 text-left text-[10.5px] font-semibold text-black"
            >
              Tanggal / Shift :{" "}
              <span className="font-normal">{dateShiftDisplay || ""}</span>
            </th>
            <th className="border border-black bg-white px-1.5 py-0.5 text-center text-[11px] font-bold tabular-nums text-black">
              {formatNumber(totalQty)}
            </th>
            <th colSpan={2} className="border-0 bg-white p-0" />
          </tr>

          <tr className="bg-neutral-100">
            <th className="w-8 border border-black px-1 py-1.5 text-center text-[10px] font-bold uppercase">
              NO
            </th>
            <th className="w-32 border border-black px-1.5 py-1.5 text-center text-[10px] font-bold uppercase">
              PART NO.
            </th>
            <th className="border border-black px-1.5 py-1.5 text-center text-[10px] font-bold uppercase">
              DESCRIPTION
            </th>
            <th className="w-14 border border-black px-1 py-1.5 text-center text-[10px] font-bold uppercase">
              QTY
            </th>
            <th className="w-28 border border-black px-1.5 py-1.5 text-center text-[10px] font-bold uppercase">
              TO LOCATION
            </th>
            <th className="w-20 border border-black px-1 py-1.5 text-center text-[10px] font-bold uppercase leading-tight">
              ADMIN
              <br />
              CHECK
            </th>
          </tr>
        </thead>

        <tbody>
          {printableRows.map((entry) =>
            entry.kind === "pallet" ? (
              <tr key={entry.key} className="break-inside-avoid">
                <td className="h-[22px] border border-black px-1 py-0.5 text-center tabular-nums">
                  {entry.row.rowNo}
                </td>
                <td className="h-[22px] border border-black px-1.5 py-0.5 font-mono text-[10px]">
                  {entry.row.productNo}
                </td>
                <td className="h-[22px] border border-black px-1.5 py-0.5 text-[10px]">
                  {entry.row.productName}
                </td>
                <td className="h-[22px] border border-black px-1 py-0.5 text-center font-medium tabular-nums">
                  {formatNumber(entry.row.qty)}
                </td>
                <td className="h-[22px] border border-black px-1.5 py-0.5 text-center font-mono text-[10px] font-semibold">
                  {entry.row.toLocation || "\u00A0"}
                </td>
                <td className="h-[22px] border border-black px-1 py-0.5">
                  &nbsp;
                </td>
              </tr>
            ) : (
              <tr key={entry.key} className="break-inside-avoid">
                <td className="h-[22px] border border-black px-1 py-0.5">
                  &nbsp;
                </td>
                <td className="h-[22px] border border-black px-1.5 py-0.5">
                  &nbsp;
                </td>
                <td className="h-[22px] border border-black px-1.5 py-0.5">
                  &nbsp;
                </td>
                <td className="h-[22px] border border-black px-1 py-0.5">
                  &nbsp;
                </td>
                <td className="h-[22px] border border-black px-1.5 py-0.5">
                  &nbsp;
                </td>
                <td className="h-[22px] border border-black px-1 py-0.5">
                  &nbsp;
                </td>
              </tr>
            ),
          )}
        </tbody>
      </table>

      <div className="inbound-print-avoid-break mt-6 px-4">
        <table className="w-full border-collapse text-center text-[10.5px] text-black">
          <tbody>
            <tr>
              <td className="h-20 w-1/4 border border-black">&nbsp;</td>
              <td className="h-20 w-1/4 border border-black">&nbsp;</td>
              <td className="h-20 w-1/4 border border-black">&nbsp;</td>
              <td className="h-20 w-1/4 border border-black">&nbsp;</td>
            </tr>
            <tr>
              <td className="border border-black px-2 py-1 font-medium uppercase">
                ADMIN
              </td>
              <td className="border border-black px-2 py-1 font-medium uppercase">
                OPERATOR
              </td>
              <td className="border border-black px-2 py-1 font-medium uppercase">
                LEADER
              </td>
              <td className="border border-black px-2 py-1 font-medium uppercase">
                SUPERVISOR
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}

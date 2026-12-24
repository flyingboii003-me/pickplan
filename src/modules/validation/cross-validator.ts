import type { PlanOutboundRow, WmsInventoryRow } from "@/types";
import type { IndexedImportRow } from "@/modules/import";
import type { CrossValidationResult, MissingProductIssue } from "./validation-types";

export function validateOutboundAgainstWms(
  wmsRows: IndexedImportRow<WmsInventoryRow>[],
  outboundRows: IndexedImportRow<PlanOutboundRow>[],
): CrossValidationResult {
  const wmsProductNos = new Set(
    wmsRows
      .map((entry) => entry.data.productNo.trim())
      .filter((productNo) => productNo !== ""),
  );

  const missingProductsInWms: MissingProductIssue[] = [];
  const distinctMissingSet = new Set<string>();

  for (const { rowNumber, data } of outboundRows) {
    const productNo = data.productNo.trim();
    if (!productNo) {
      continue;
    }

    if (!wmsProductNos.has(productNo)) {
      missingProductsInWms.push({
        rowNumber,
        contactOrderNo: data.contactOrderNo,
        productNo,
      });
      distinctMissingSet.add(productNo);
    }
  }

  return {
    missingProductsInWms,
    distinctMissingProductNos: Array.from(distinctMissingSet),
  };
}

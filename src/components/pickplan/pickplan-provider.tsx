"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { IndexedImportRow } from "@/modules/import";
import { buildEligibleStockGroups, type StockProcessingResult } from "@/modules/inventory";
import {
  createReviewDraftRows,
  getNextReviewRowCounter,
  readPersistedReviews,
  writePersistedReviews,
  type ReviewAllocationRow,
  type SavedReviewRecord,
  type SavedReviewSnapshot,
} from "@/modules/picking";
import {
  aggregateShipmentDemand,
  groupOutboundShipments,
  validateShipmentSelection,
  type AggregatedSkuDemand,
  type ShipmentSelectionValidation,
} from "@/modules/shipment";
import {
  validateOutboundAgainstWms,
  type CrossValidationResult,
  type DatasetValidationResult,
} from "@/modules/validation";
import type { PlanOutboundRow, ShipmentMode, ShipmentSummary, WmsInventoryRow } from "@/types";

interface PickplanContextValue {
  wmsRows: IndexedImportRow<WmsInventoryRow>[];
  stockSearchQuery: string;
  setStockSearchQuery: (query: string) => void;
  wmsValidation: DatasetValidationResult | null;
  outboundRows: IndexedImportRow<PlanOutboundRow>[];
  outboundValidation: DatasetValidationResult | null;
  crossValidation: CrossValidationResult | null;
  stockResult: StockProcessingResult | null;
  shipments: ShipmentSummary[];
  shipmentMode: ShipmentMode;
  selectedOrderNos: string[];
  selectedShipments: ShipmentSummary[];
  selectionValidation: ShipmentSelectionValidation;
  aggregatedDemand: AggregatedSkuDemand[];
  savedReviews: SavedReviewRecord[];
  hasHydratedReviews: boolean;
  setWmsData: (
    rows: IndexedImportRow<WmsInventoryRow>[],
    validation: DatasetValidationResult | null,
  ) => void;
  setOutboundData: (
    rows: IndexedImportRow<PlanOutboundRow>[],
    validation: DatasetValidationResult | null,
  ) => void;
  setShipmentMode: (mode: ShipmentMode) => void;
  toggleOrderNo: (contactOrderNo: string) => void;
  clearSelectedShipments: () => void;
  saveRecommendationForReview: (
    snapshot: Omit<SavedReviewSnapshot, "savedAt">,
  ) => SavedReviewRecord;
  updateReviewDraftRows: (
    reviewId: string,
    updater:
      | ReviewAllocationRow[]
      | ((prev: ReviewAllocationRow[]) => ReviewAllocationRow[]),
  ) => void;
  resetReviewDraft: (reviewId: string) => void;
  deleteSavedReview: (reviewId: string) => void;
  nextReviewRowId: (reviewId: string) => string;
}

const PickplanContext = createContext<PickplanContextValue | null>(null);

export function PickplanProvider({ children }: { children: React.ReactNode }) {
  const [wmsRows, setWmsRows] = useState<IndexedImportRow<WmsInventoryRow>[]>([]);
  const [stockSearchQuery, setStockSearchQuery] = useState("");
  const [wmsValidation, setWmsValidation] = useState<DatasetValidationResult | null>(null);
  const [outboundRows, setOutboundRows] = useState<IndexedImportRow<PlanOutboundRow>[]>([]);
  const [outboundValidation, setOutboundValidation] =
    useState<DatasetValidationResult | null>(null);
  const [shipmentMode, setShipmentModeState] = useState<ShipmentMode>("single");
  const [selectedOrderNos, setSelectedOrderNos] = useState<string[]>([]);
  const [savedReviews, setSavedReviews] = useState<SavedReviewRecord[]>([]);
  const [hasHydratedReviews, setHasHydratedReviews] = useState(false);

  const rowCountersRef = useRef(new Map<string, number>());
  const reviewCounterRef = useRef(0);
  const hasHydratedRef = useRef(false);

  useEffect(() => {
    let active = true;
    const persisted = readPersistedReviews();
    hasHydratedRef.current = true;

    for (const record of persisted) {
      rowCountersRef.current.set(
        record.id,
        getNextReviewRowCounter(record.draftRows),
      );
    }

    Promise.resolve().then(() => {
      if (!active) return;
      setSavedReviews(persisted);
      setHasHydratedReviews(true);
    });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!hasHydratedRef.current) return;
    writePersistedReviews(savedReviews);
  }, [savedReviews]);

  function setWmsData(
    rows: IndexedImportRow<WmsInventoryRow>[],
    validation: DatasetValidationResult | null,
  ) {
    setWmsRows(rows);
    setWmsValidation(validation);
  }

  function setOutboundData(
    rows: IndexedImportRow<PlanOutboundRow>[],
    validation: DatasetValidationResult | null,
  ) {
    setOutboundRows(rows);
    setOutboundValidation(validation);
    setSelectedOrderNos([]);
  }

  function setShipmentMode(mode: ShipmentMode) {
    setShipmentModeState(mode);
    if (mode === "single" && selectedOrderNos.length > 1) {
      setSelectedOrderNos([selectedOrderNos[0]]);
    }
  }

  function toggleOrderNo(contactOrderNo: string) {
    if (shipmentMode === "single") {
      setSelectedOrderNos((prev) =>
        prev.includes(contactOrderNo) ? [] : [contactOrderNo],
      );
      return;
    }

    setSelectedOrderNos((prev) =>
      prev.includes(contactOrderNo)
        ? prev.filter((item) => item !== contactOrderNo)
        : [...prev, contactOrderNo],
    );
  }

  function clearSelectedShipments() {
    setSelectedOrderNos([]);
  }

  function saveRecommendationForReview(
    snapshotInput: Omit<SavedReviewSnapshot, "savedAt">,
  ): SavedReviewRecord {
    const existing = savedReviews.find(
      (record) => record.snapshot.key === snapshotInput.key,
    );
    if (existing) return existing;

    const nowIso = new Date().toISOString();
    reviewCounterRef.current += 1;
    const id = `rev-${Date.now().toString(36)}-${reviewCounterRef.current}`;

    const clonedSnapshot: SavedReviewSnapshot = {
      ...snapshotInput,
      savedAt: nowIso,
      selectedOrderNos: [...snapshotInput.selectedOrderNos],
      demandSnapshot: snapshotInput.demandSnapshot.map((item) => ({
        ...item,
        byShipment: item.byShipment.map((part) => ({ ...part })),
      })),
      eligibleGroupsSnapshot: snapshotInput.eligibleGroupsSnapshot.map((group) => ({
        ...group,
        sources: group.sources.map((source) => ({ ...source })),
      })),
    };

    const initialRows = createReviewDraftRows(
      clonedSnapshot.recommendation.recommendation.allocations,
    );
    rowCountersRef.current.set(id, initialRows.length);

    const record: SavedReviewRecord = {
      id,
      snapshot: clonedSnapshot,
      draftRows: initialRows,
      updatedAt: nowIso,
    };

    setSavedReviews((prev) => [record, ...prev]);
    return record;
  }

  function updateReviewDraftRows(
    reviewId: string,
    updater:
      | ReviewAllocationRow[]
      | ((prev: ReviewAllocationRow[]) => ReviewAllocationRow[]),
  ) {
    const updatedAt = new Date().toISOString();
    setSavedReviews((prev) =>
      prev.map((record) => {
        if (record.id !== reviewId) return record;
        const nextRows =
          typeof updater === "function" ? updater(record.draftRows) : updater;
        return {
          ...record,
          draftRows: nextRows,
          updatedAt,
        };
      }),
    );
  }

  function resetReviewDraft(reviewId: string) {
    const updatedAt = new Date().toISOString();
    setSavedReviews((prev) =>
      prev.map((record) => {
        if (record.id !== reviewId) return record;
        const initialRows = createReviewDraftRows(
          record.snapshot.recommendation.recommendation.allocations,
        );
        rowCountersRef.current.set(reviewId, initialRows.length);
        return {
          ...record,
          draftRows: initialRows,
          updatedAt,
        };
      }),
    );
  }

  function deleteSavedReview(reviewId: string) {
    rowCountersRef.current.delete(reviewId);
    setSavedReviews((prev) => prev.filter((record) => record.id !== reviewId));
  }

  function nextReviewRowId(reviewId: string): string {
    const target = savedReviews.find((record) => record.id === reviewId);
    const currentCounter =
      rowCountersRef.current.get(reviewId) ??
      (target ? getNextReviewRowCounter(target.draftRows) : 0);
    const next = currentCounter + 1;
    rowCountersRef.current.set(reviewId, next);
    return `review-row-custom-${next}`;
  }

  const crossValidation = useMemo(() => {
    if (
      !wmsValidation?.isValidStructure ||
      !outboundValidation?.isValidStructure ||
      wmsRows.length === 0 ||
      outboundRows.length === 0
    ) {
      return null;
    }
    return validateOutboundAgainstWms(wmsRows, outboundRows);
  }, [wmsRows, wmsValidation, outboundRows, outboundValidation]);

  const stockResult = useMemo(() => {
    if (!wmsValidation?.isValidStructure || wmsRows.length === 0) {
      return null;
    }
    return buildEligibleStockGroups(wmsRows.map((entry) => entry.data));
  }, [wmsRows, wmsValidation]);

  const shipments = useMemo(() => {
    if (!outboundValidation?.isValidStructure || outboundRows.length === 0) {
      return [];
    }
    return groupOutboundShipments(outboundRows.map((entry) => entry.data));
  }, [outboundRows, outboundValidation]);

  const selectedShipments = useMemo(() => {
    const selectedSet = new Set(selectedOrderNos);
    return shipments.filter((shipment) => selectedSet.has(shipment.contactOrderNo));
  }, [shipments, selectedOrderNos]);

  const selectionValidation = useMemo(
    () => validateShipmentSelection(selectedShipments, shipmentMode),
    [selectedShipments, shipmentMode],
  );

  const aggregatedDemand = useMemo(() => {
    if (!selectionValidation.isValid) {
      return [];
    }
    return aggregateShipmentDemand(selectedShipments);
  }, [selectedShipments, selectionValidation.isValid]);

  return (
    <PickplanContext.Provider
      value={{
        wmsRows,
        stockSearchQuery,
        setStockSearchQuery,
        wmsValidation,
        outboundRows,
        outboundValidation,
        crossValidation,
        stockResult,
        shipments,
        shipmentMode,
        selectedOrderNos,
        selectedShipments,
        selectionValidation,
        aggregatedDemand,
        savedReviews,
        hasHydratedReviews,
        setWmsData,
        setOutboundData,
        setShipmentMode,
        toggleOrderNo,
        clearSelectedShipments,
        saveRecommendationForReview,
        updateReviewDraftRows,
        resetReviewDraft,
        deleteSavedReview,
        nextReviewRowId,
      }}
    >
      {children}
    </PickplanContext.Provider>
  );
}

export function usePickplan(): PickplanContextValue {
  const context = useContext(PickplanContext);
  if (!context) {
    throw new Error("usePickplan harus digunakan di dalam PickplanProvider.");
  }
  return context;
}

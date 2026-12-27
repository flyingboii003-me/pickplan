"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { IndexedImportRow } from "@/modules/import";
import { buildEligibleStockGroups, type StockProcessingResult } from "@/modules/inventory";
import {
  createReviewDraftRows,
  getNextReviewRowCounter,
  isReviewDraftModified,
  readPersistedReviewState,
  writePersistedReviewState,
  type ReviewAllocationRow,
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
  savedReviewSnapshot: SavedReviewSnapshot | null;
  reviewDraftRows: ReviewAllocationRow[];
  isReviewDirty: boolean;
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
  ) => void;
  setReviewDraftRows: (
    updater:
      | ReviewAllocationRow[]
      | ((prev: ReviewAllocationRow[]) => ReviewAllocationRow[]),
  ) => void;
  resetReviewDraft: () => void;
  nextReviewRowId: () => string;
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
  const [savedReviewSnapshot, setSavedReviewSnapshot] =
    useState<SavedReviewSnapshot | null>(null);
  const [reviewDraftRows, setReviewDraftRowsState] = useState<ReviewAllocationRow[]>([]);
  const rowIdCounterRef = useRef(0);
  const hasHydratedReviewRef = useRef(false);

  useEffect(() => {
    let active = true;
    const persisted = readPersistedReviewState();
    hasHydratedReviewRef.current = true;
    if (!persisted || !active) return;

    rowIdCounterRef.current = getNextReviewRowCounter(persisted.reviewDraftRows);
    Promise.resolve().then(() => {
      if (!active) return;
      setSavedReviewSnapshot(persisted.savedReviewSnapshot);
      setReviewDraftRowsState(persisted.reviewDraftRows);
    });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!hasHydratedReviewRef.current || !savedReviewSnapshot) return;
    writePersistedReviewState({
      version: 1,
      savedReviewSnapshot,
      reviewDraftRows,
    });
  }, [savedReviewSnapshot, reviewDraftRows]);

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
  ) {
    const clonedSnapshot: SavedReviewSnapshot = {
      ...snapshotInput,
      savedAt: new Date().toISOString(),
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
    rowIdCounterRef.current = initialRows.length;
    setSavedReviewSnapshot(clonedSnapshot);
    setReviewDraftRowsState(initialRows);
  }

  function setReviewDraftRows(
    updater:
      | ReviewAllocationRow[]
      | ((prev: ReviewAllocationRow[]) => ReviewAllocationRow[]),
  ) {
    setReviewDraftRowsState((prev) =>
      typeof updater === "function" ? updater(prev) : updater,
    );
  }

  function resetReviewDraft() {
    if (!savedReviewSnapshot) return;
    const initialRows = createReviewDraftRows(
      savedReviewSnapshot.recommendation.recommendation.allocations,
    );
    rowIdCounterRef.current = initialRows.length;
    setReviewDraftRowsState(initialRows);
  }

  function nextReviewRowId(): string {
    rowIdCounterRef.current += 1;
    return `review-row-custom-${rowIdCounterRef.current}`;
  }

  const isReviewDirty = useMemo(() => {
    if (!savedReviewSnapshot) return false;
    return isReviewDraftModified(
      reviewDraftRows,
      savedReviewSnapshot.recommendation.recommendation.allocations,
    );
  }, [reviewDraftRows, savedReviewSnapshot]);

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
        savedReviewSnapshot,
        reviewDraftRows,
        isReviewDirty,
        setWmsData,
        setOutboundData,
        setShipmentMode,
        toggleOrderNo,
        clearSelectedShipments,
        saveRecommendationForReview,
        setReviewDraftRows,
        resetReviewDraft,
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

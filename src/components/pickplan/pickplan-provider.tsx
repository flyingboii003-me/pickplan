"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { formatFirestoreErrorMessage } from "@/lib/firebase";
import {
  INBOUND_REQUIRED_COLUMNS,
  OUTBOUND_REQUIRED_COLUMNS,
  WMS_REQUIRED_COLUMNS,
  type IndexedImportRow,
} from "@/modules/import";
import {
  applyPutawayLinesToWmsRows,
  buildWmsUppMap,
  type PutawayStockSyncSummary,
} from "@/modules/inbound";
import {
  applyReviewReservationsToWmsEntries,
  buildEligibleStockGroups,
  calculateReservedPiPlanBySkuLocation,
  type StockProcessingResult,
} from "@/modules/inventory";
import {
  buildMasterLotMap,
  cleanupObsoleteInboundHeaderFields,
  createSavedReview,
  deleteInboundPlanRemote,
  deleteOutboundShipment,
  deleteSavedReviewRemote,
  loadActiveWmsDataset,
  loadInboundPlans,
  loadMasterLocations,
  loadMasterLots,
  loadOutboundDataset,
  loadSavedReviewDetail,
  loadSavedReviewSummaries,
  markOutboundShipmentsCompleted,
  mergeMasterLocations,
  mergeMasterLots,
  releaseReviewReservationsRemote,
  reopenOutboundShipments,
  replaceWmsDatasetAtomically,
  saveInboundGrRemote,
  saveInboundPutawayRemote,
  saveMasterLocationsRemote,
  saveMasterLotsRemote,
  saveReviewDraftRows,
  updateReviewReservationStatusRemote,
  upsertInboundPlans,
  upsertOutboundShipments,
  type InboundUpsertSummary,
  type OutboundUpsertSummary,
  type PersistenceActor,
  type SavedReviewSummary,
  type WmsWorkspaceMeta,
} from "@/modules/persistence";
import {
  clearPersistedReviewState,
  createReviewDraftRows,
  getNextReviewRowCounter,
  isReviewDraftModified,
  readPersistedReviews,
  type ReviewAllocationRow,
  type ReviewReservationStatus,
  type SavedReviewRecord,
  type SavedReviewSnapshot,
} from "@/modules/picking";
import {
  aggregateShipmentDemand,
  getShipmentDeleteAfterIso,
  groupOutboundShipments,
  validateShipmentSelection,
  type AggregatedSkuDemand,
  type ShipmentSelectionValidation,
} from "@/modules/shipment";
import {
  validateInboundImport,
  validateOutboundAgainstWms,
  validateOutboundImport,
  validateWmsImport,
  type CrossValidationResult,
  type DatasetValidationResult,
} from "@/modules/validation";
import type {
  CompletedShipmentInfo,
  InboundGrPalletLine,
  InboundPlanRecord,
  MasterLocationRecord,
  MasterLocationUpsertSummary,
  MasterLotRecord,
  MasterLotUpsertSummary,
  PlanInboundRow,
  PlanOutboundRow,
  ShipmentMode,
  ShipmentSummary,
  WmsInventoryRow,
} from "@/types";

interface PickplanContextValue {
  wmsRows: IndexedImportRow<WmsInventoryRow>[];
  effectiveWmsRows: IndexedImportRow<WmsInventoryRow>[];
  reservedPiPlanBySkuLocation: Map<string, number>;
  wmsMeta: WmsWorkspaceMeta | null;
  stockSearchQuery: string;
  setStockSearchQuery: (query: string) => void;
  wmsValidation: DatasetValidationResult | null;
  outboundRows: IndexedImportRow<PlanOutboundRow>[];
  outboundValidation: DatasetValidationResult | null;
  inboundPlans: InboundPlanRecord[];
  inboundRows: IndexedImportRow<PlanInboundRow>[];
  inboundValidation: DatasetValidationResult | null;
  masterLocations: MasterLocationRecord[];
  masterLots: MasterLotRecord[];
  masterLotMap: Map<string, MasterLotRecord>;
  wmsUppMap: Map<string, number>;
  crossValidation: CrossValidationResult | null;
  stockResult: StockProcessingResult | null;
  shipments: ShipmentSummary[];
  completedShipmentsByOrderNo: Record<string, CompletedShipmentInfo>;
  shipmentMode: ShipmentMode;
  selectedOrderNos: string[];
  selectedShipments: ShipmentSummary[];
  selectionValidation: ShipmentSelectionValidation;
  aggregatedDemand: AggregatedSkuDemand[];
  savedReviewSummaries: SavedReviewSummary[];
  savedReviews: SavedReviewRecord[];
  activeReservedReviewCount: number;
  completedReviewCount: number;
  hasHydratedWorkspace: boolean;
  hasHydratedReviews: boolean;
  workspaceError: string | null;
  legacyLocalReviewsCount: number;
  setWmsData: (
    rows: IndexedImportRow<WmsInventoryRow>[],
    validation: DatasetValidationResult | null,
  ) => void;
  setOutboundData: (
    rows: IndexedImportRow<PlanOutboundRow>[],
    validation: DatasetValidationResult | null,
  ) => void;
  commitWmsImport: (
    rows: IndexedImportRow<WmsInventoryRow>[],
    validation: DatasetValidationResult,
    fileName: string | null,
    onProgress?: (message: string) => void,
    options?: { releaseActiveReservations?: boolean },
  ) => Promise<{ meta: WmsWorkspaceMeta; releasedReviewCount: number }>;
  commitOutboundImport: (
    rows: IndexedImportRow<PlanOutboundRow>[],
    validation: DatasetValidationResult,
  ) => Promise<OutboundUpsertSummary>;
  commitInboundImport: (
    rows: IndexedImportRow<PlanInboundRow>[],
    validation: DatasetValidationResult,
  ) => Promise<InboundUpsertSummary>;
  saveInboundGr: (
    inboundId: string,
    payload: {
      grLines: readonly InboundGrPalletLine[];
      markCompleted: boolean;
    },
  ) => Promise<void>;
  saveInboundPutaway: (
    inboundId: string,
    payload: {
      grLines: readonly InboundGrPalletLine[];
      shift: string;
    },
  ) => Promise<PutawayStockSyncSummary | null>;
  deleteInboundPlan: (inboundId: string) => Promise<void>;
  upsertMasterLocations: (
    records: readonly MasterLocationRecord[],
  ) => Promise<MasterLocationUpsertSummary>;
  deleteMasterLocation: (locationNo: string) => Promise<void>;
  upsertMasterLots: (
    records: readonly MasterLotRecord[],
  ) => Promise<MasterLotUpsertSummary>;
  deleteMasterLot: (lotNo: string) => Promise<void>;
  removeOutboundShipment: (contactOrderNo: string) => Promise<void>;
  setShipmentMode: (mode: ShipmentMode) => void;
  toggleOrderNo: (contactOrderNo: string) => void;
  clearSelectedShipments: () => void;
  saveRecommendationForReview: (
    snapshot: Omit<SavedReviewSnapshot, "savedAt">,
  ) => Promise<SavedReviewSummary>;
  ensureReviewLoaded: (reviewId: string) => Promise<SavedReviewRecord | null>;
  updateReviewDraftRows: (
    reviewId: string,
    updater:
      | ReviewAllocationRow[]
      | ((prev: ReviewAllocationRow[]) => ReviewAllocationRow[]),
  ) => Promise<void>;
  updateReviewReservationStatus: (
    reviewId: string,
    status: ReviewReservationStatus,
  ) => Promise<void>;
  resetReviewDraft: (reviewId: string) => Promise<void>;
  deleteSavedReview: (reviewId: string) => Promise<void>;
  migrateLegacyLocalReviews: () => Promise<number>;
  refreshWorkspace: () => Promise<void>;
  nextReviewRowId: (reviewId: string) => string;
}

const PickplanContext = createContext<PickplanContextValue | null>(null);

function buildWmsValidationFromRows(
  rows: IndexedImportRow<WmsInventoryRow>[],
): DatasetValidationResult | null {
  if (rows.length === 0) return null;
  return validateWmsImport({
    headers: [...WMS_REQUIRED_COLUMNS],
    missingColumns: [],
    rows,
  });
}

function buildOutboundValidationFromRows(
  rows: IndexedImportRow<PlanOutboundRow>[],
): DatasetValidationResult | null {
  if (rows.length === 0) return null;
  return validateOutboundImport({
    headers: [...OUTBOUND_REQUIRED_COLUMNS],
    missingColumns: [],
    rows,
  });
}

function buildInboundRowsFromPlans(
  plans: readonly InboundPlanRecord[],
): IndexedImportRow<PlanInboundRow>[] {
  const rows: IndexedImportRow<PlanInboundRow>[] = [];
  for (const plan of plans) {
    for (const entry of plan.rows) {
      rows.push({
        rowNumber: rows.length + 2,
        data: entry.data,
        raw: {},
      });
    }
  }
  return rows;
}

function buildInboundValidationFromRows(
  rows: IndexedImportRow<PlanInboundRow>[],
): DatasetValidationResult | null {
  if (rows.length === 0) return null;
  return validateInboundImport({
    headers: [...INBOUND_REQUIRED_COLUMNS],
    missingColumns: [],
    rows,
  });
}

export function PickplanProvider({ children }: { children: React.ReactNode }) {
  const { user, profile, authReady } = useAuth();
  const [wmsRows, setWmsRows] = useState<IndexedImportRow<WmsInventoryRow>[]>([]);
  const [wmsMeta, setWmsMeta] = useState<WmsWorkspaceMeta | null>(null);
  const [stockSearchQuery, setStockSearchQuery] = useState("");
  const [wmsValidation, setWmsValidation] = useState<DatasetValidationResult | null>(null);
  const [outboundRows, setOutboundRows] = useState<IndexedImportRow<PlanOutboundRow>[]>([]);
  const [completedShipmentMeta, setCompletedShipmentMeta] = useState<
    Record<string, CompletedShipmentInfo>
  >({});
  const [outboundValidation, setOutboundValidation] =
    useState<DatasetValidationResult | null>(null);
  const [inboundPlans, setInboundPlans] = useState<InboundPlanRecord[]>([]);
  const [masterLocations, setMasterLocations] = useState<MasterLocationRecord[]>([]);
  const [masterLots, setMasterLots] = useState<MasterLotRecord[]>([]);
  const [shipmentMode, setShipmentModeState] = useState<ShipmentMode>("single");
  const [selectedOrderNos, setSelectedOrderNos] = useState<string[]>([]);
  const [savedReviewSummaries, setSavedReviewSummaries] = useState<SavedReviewSummary[]>([]);
  const [savedReviews, setSavedReviews] = useState<SavedReviewRecord[]>([]);
  const [hasHydratedWorkspace, setHasHydratedWorkspace] = useState(false);
  const [hasHydratedReviews, setHasHydratedReviews] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [legacyLocalReviewsCount, setLegacyLocalReviewsCount] = useState(0);

  const rowCountersRef = useRef(new Map<string, number>());
  const hasCleanedInboundHeadersRef = useRef(false);

  const actor: PersistenceActor | null = useMemo(() => {
    if (!user || !profile) return null;
    return { uid: user.uid, username: profile.username };
  }, [user, profile]);

  useEffect(() => {
    if (!hasHydratedWorkspace || !actor || hasCleanedInboundHeadersRef.current) {
      return;
    }
    hasCleanedInboundHeadersRef.current = true;
    void cleanupObsoleteInboundHeaderFields(actor);
  }, [hasHydratedWorkspace, actor]);

  const hydrateFromFirestore = useCallback(async () => {
    if (!user) return;
    setWorkspaceError(null);

    const [
      wmsResult,
      outboundResult,
      reviewsResult,
      inboundResult,
      locationResult,
      lotResult,
    ] = await Promise.allSettled([
      loadActiveWmsDataset(),
      loadOutboundDataset(),
      loadSavedReviewSummaries(),
      loadInboundPlans(),
      loadMasterLocations(),
      loadMasterLots(),
    ]);

    const errors: string[] = [];

    if (inboundResult.status === "fulfilled") {
      setInboundPlans(inboundResult.value);
    } else {
      errors.push(
        `Plan Inbound: ${formatFirestoreErrorMessage(
          inboundResult.reason,
          "Gagal memuat Plan Inbound dari Firebase.",
        )}`,
      );
    }

    if (locationResult.status === "fulfilled") {
      setMasterLocations(locationResult.value);
    } else {
      errors.push(
        `Master Lokasi: ${formatFirestoreErrorMessage(
          locationResult.reason,
          "Gagal memuat Master Lokasi dari Firebase.",
        )}`,
      );
    }

    if (lotResult.status === "fulfilled") {
      setMasterLots(lotResult.value);
    } else {
      errors.push(
        `Master Lot: ${formatFirestoreErrorMessage(
          lotResult.reason,
          "Gagal memuat Master Lot dari Firebase.",
        )}`,
      );
    }

    if (wmsResult.status === "fulfilled") {
      setWmsRows(wmsResult.value.rows);
      setWmsMeta(wmsResult.value.meta);
      setWmsValidation(buildWmsValidationFromRows(wmsResult.value.rows));
    } else {
      errors.push(
        `WMS Inventory: ${formatFirestoreErrorMessage(
          wmsResult.reason,
          "Gagal memuat stok WMS dari Firebase.",
        )}`,
      );
    }

    if (outboundResult.status === "fulfilled") {
      setOutboundRows(outboundResult.value.rows);
      setCompletedShipmentMeta(outboundResult.value.completedByOrderNo);
      setOutboundValidation(buildOutboundValidationFromRows(outboundResult.value.rows));
    } else {
      errors.push(
        `Plan Outbound: ${formatFirestoreErrorMessage(
          outboundResult.reason,
          "Gagal memuat Plan Outbound dari Firebase.",
        )}`,
      );
    }

      if (reviewsResult.status === "fulfilled") {
        setSavedReviewSummaries(reviewsResult.value);
        const detailResults = await Promise.allSettled(
          reviewsResult.value.map((summary) => loadSavedReviewDetail(summary.id)),
        );
        const loadedDetails: SavedReviewRecord[] = [];
        let failedDetailCount = 0;
        for (const detail of detailResults) {
          if (detail.status === "fulfilled" && detail.value) {
            loadedDetails.push(detail.value);
            rowCountersRef.current.set(
              detail.value.id,
              getNextReviewRowCounter(detail.value.draftRows),
            );
          } else if (detail.status === "rejected") {
            failedDetailCount += 1;
          }
        }
        if (failedDetailCount > 0) {
          errors.push(
            `Detail Review: ${failedDetailCount} rekomendasi gagal dimuat sehingga reservasi PI Plan Qty mungkin belum lengkap.`,
          );
        }
        setSavedReviews(loadedDetails);
      } else {
        errors.push(
          `Daftar Review: ${formatFirestoreErrorMessage(
            reviewsResult.reason,
            "Gagal memuat daftar review dari Firebase.",
          )}`,
        );
      }

      setLegacyLocalReviewsCount(readPersistedReviews().length);
      setWorkspaceError(errors.length > 0 ? errors.join(" · ") : null);
      setHasHydratedWorkspace(true);
      setHasHydratedReviews(true);
    }, [user]);

  useEffect(() => {
    if (!authReady || !user) return;
    let cancelled = false;

    void Promise.allSettled([
      loadActiveWmsDataset(),
      loadOutboundDataset(),
      loadSavedReviewSummaries(),
      loadInboundPlans(),
      loadMasterLocations(),
      loadMasterLots(),
    ]).then(
      async ([
        wmsResult,
        outboundResult,
        reviewsResult,
        inboundResult,
        locationResult,
        lotResult,
      ]) => {
      if (cancelled) return;
      const errors: string[] = [];

      if (inboundResult.status === "fulfilled") {
        setInboundPlans(inboundResult.value);
      } else {
        errors.push(
          `Plan Inbound: ${formatFirestoreErrorMessage(
            inboundResult.reason,
            "Gagal memuat Plan Inbound dari Firebase.",
          )}`,
        );
      }

      if (locationResult.status === "fulfilled") {
        setMasterLocations(locationResult.value);
      } else {
        errors.push(
          `Master Lokasi: ${formatFirestoreErrorMessage(
            locationResult.reason,
            "Gagal memuat Master Lokasi dari Firebase.",
          )}`,
        );
      }

      if (lotResult.status === "fulfilled") {
        setMasterLots(lotResult.value);
      } else {
        errors.push(
          `Master Lot: ${formatFirestoreErrorMessage(
            lotResult.reason,
            "Gagal memuat Master Lot dari Firebase.",
          )}`,
        );
      }

      if (wmsResult.status === "fulfilled") {
        setWmsRows(wmsResult.value.rows);
        setWmsMeta(wmsResult.value.meta);
        setWmsValidation(buildWmsValidationFromRows(wmsResult.value.rows));
      } else {
        errors.push(
          `WMS Inventory: ${formatFirestoreErrorMessage(
            wmsResult.reason,
            "Gagal memuat stok WMS dari Firebase.",
          )}`,
        );
      }

      if (outboundResult.status === "fulfilled") {
        setOutboundRows(outboundResult.value.rows);
        setCompletedShipmentMeta(outboundResult.value.completedByOrderNo);
        setOutboundValidation(buildOutboundValidationFromRows(outboundResult.value.rows));
      } else {
        errors.push(
          `Plan Outbound: ${formatFirestoreErrorMessage(
            outboundResult.reason,
            "Gagal memuat Plan Outbound dari Firebase.",
          )}`,
        );
      }

      if (reviewsResult.status === "fulfilled") {
        setSavedReviewSummaries(reviewsResult.value);
        const detailResults = await Promise.allSettled(
          reviewsResult.value.map((summary) => loadSavedReviewDetail(summary.id)),
        );
        if (cancelled) return;

        const loadedDetails: SavedReviewRecord[] = [];
        let failedDetailCount = 0;
        for (const detail of detailResults) {
          if (detail.status === "fulfilled" && detail.value) {
            loadedDetails.push(detail.value);
            rowCountersRef.current.set(
              detail.value.id,
              getNextReviewRowCounter(detail.value.draftRows),
            );
          } else if (detail.status === "rejected") {
            failedDetailCount += 1;
          }
        }
        if (failedDetailCount > 0) {
          errors.push(
            `Detail Review: ${failedDetailCount} rekomendasi gagal dimuat sehingga reservasi PI Plan Qty mungkin belum lengkap.`,
          );
        }
        setSavedReviews((prev) => {
          const byId = new Map(prev.map((item) => [item.id, item]));
          for (const item of loadedDetails) {
            byId.set(item.id, item);
          }
          return Array.from(byId.values());
        });
      } else {
        errors.push(
          `Daftar Review: ${formatFirestoreErrorMessage(
            reviewsResult.reason,
            "Gagal memuat daftar review dari Firebase.",
          )}`,
        );
      }

      setLegacyLocalReviewsCount(readPersistedReviews().length);
      setWorkspaceError(errors.length > 0 ? errors.join(" · ") : null);
      setHasHydratedWorkspace(true);
      setHasHydratedReviews(true);
    });

    return () => {
      cancelled = true;
    };
  }, [authReady, user]);

  function requireActor(): PersistenceActor {
    if (!actor) {
      throw new Error("Sesi login tidak ditemukan. Silakan masuk kembali.");
    }
    return actor;
  }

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

  async function commitWmsImport(
    rows: IndexedImportRow<WmsInventoryRow>[],
    validation: DatasetValidationResult,
    fileName: string | null,
    onProgress?: (message: string) => void,
    options?: { releaseActiveReservations?: boolean },
  ): Promise<{ meta: WmsWorkspaceMeta; releasedReviewCount: number }> {
    if (!validation.isValidStructure || validation.hasErrors || rows.length === 0) {
      throw new Error(
        "Data WMS Inventory masih memiliki error validasi sehingga stok aktif tidak diganti.",
      );
    }
    const nextMeta = await replaceWmsDatasetAtomically(
      rows,
      fileName,
      requireActor(),
      onProgress,
    );
    setWmsRows(rows);
    setWmsMeta(nextMeta);
    setWmsValidation(validation);
    setWorkspaceError(null);

    let releasedReviewCount = 0;
    if (options?.releaseActiveReservations) {
      const activeIds = new Set<string>();
      for (const summary of savedReviewSummaries) {
        if (summary.reservationStatus !== "released") activeIds.add(summary.id);
      }
      for (const record of savedReviews) {
        if (record.reservationStatus !== "released") activeIds.add(record.id);
      }

      if (activeIds.size > 0) {
        onProgress?.("Melepas reservasi PI Plan Qty rekomendasi lama...");
        const released = await releaseReviewReservationsRemote([...activeIds]);
        releasedReviewCount = released.releasedCount;
        const releasedSet = new Set(activeIds);
        setSavedReviewSummaries((prev) =>
          prev.map((summary) =>
            releasedSet.has(summary.id)
              ? {
                  ...summary,
                  reservationStatus: "released",
                  updatedAt: released.updatedAt,
                }
              : summary,
          ),
        );
        setSavedReviews((prev) =>
          prev.map((record) =>
            releasedSet.has(record.id)
              ? {
                  ...record,
                  reservationStatus: "released",
                  updatedAt: released.updatedAt,
                }
              : record,
          ),
        );
      }
    }

    return { meta: nextMeta, releasedReviewCount };
  }

  async function commitOutboundImport(
    rows: IndexedImportRow<PlanOutboundRow>[],
    validation: DatasetValidationResult,
  ): Promise<OutboundUpsertSummary> {
    if (!validation.isValidStructure || validation.hasErrors || rows.length === 0) {
      throw new Error(
        "Data Plan Outbound masih memiliki error validasi sehingga tidak disimpan.",
      );
    }
    const summary = await upsertOutboundShipments(rows, requireActor());
    const merged = await loadOutboundDataset();
    setOutboundRows(merged.rows);
    setCompletedShipmentMeta(merged.completedByOrderNo);
    setOutboundValidation(buildOutboundValidationFromRows(merged.rows));
    setSelectedOrderNos([]);
    setWorkspaceError(null);
    return summary;
  }

  async function removeOutboundShipment(contactOrderNo: string): Promise<void> {
    await deleteOutboundShipment(contactOrderNo);
    const merged = await loadOutboundDataset();
    setOutboundRows(merged.rows);
    setCompletedShipmentMeta(merged.completedByOrderNo);
    setOutboundValidation(buildOutboundValidationFromRows(merged.rows));
    setSelectedOrderNos((prev) => prev.filter((item) => item !== contactOrderNo));
  }

  async function commitInboundImport(
    rows: IndexedImportRow<PlanInboundRow>[],
    validation: DatasetValidationResult,
  ): Promise<InboundUpsertSummary> {
    if (!validation.isValidStructure || validation.hasErrors || rows.length === 0) {
      throw new Error(
        "Data Plan Inbound masih memiliki error validasi sehingga tidak disimpan.",
      );
    }
    const summary = await upsertInboundPlans(rows, requireActor());
    const nextPlans = await loadInboundPlans();
    setInboundPlans(nextPlans);
    setWorkspaceError(null);
    return summary;
  }

  async function saveInboundGr(
    inboundId: string,
    payload: {
      grLines: readonly InboundGrPalletLine[];
      markCompleted: boolean;
    },
  ): Promise<void> {
    const target = inboundPlans.find((plan) => plan.id === inboundId);
    if (!target) return;
    const preservePutawayStatus = target.status === "putaway_completed";
    const result = await saveInboundGrRemote(
      inboundId,
      {
        grLines: payload.grLines,
        markCompleted: payload.markCompleted || preservePutawayStatus,
        alreadyCompleted: Boolean(target.grCompletedAt),
        preservePutawayStatus,
      },
      requireActor(),
    );
    setInboundPlans((prev) =>
      prev.map((plan) =>
        plan.id === inboundId
          ? {
              ...plan,
              status: result.status,
              grLines: result.grLines,
              palletCount: result.palletCount,
              putawayPalletCount: result.putawayPalletCount,
              grCompletedAt: result.grCompletedAt ?? plan.grCompletedAt,
              updatedAt: result.updatedAt,
            }
          : plan,
      ),
    );
  }

  async function saveInboundPutaway(
    inboundId: string,
    payload: {
      grLines: readonly InboundGrPalletLine[];
      shift: string;
    },
  ): Promise<PutawayStockSyncSummary | null> {
    const target = inboundPlans.find((plan) => plan.id === inboundId);
    if (!target) return null;

    const currentActor = requireActor();
    const zoneByLocation = new Map<string, string>();
    for (const loc of masterLocations) {
      const locKey = loc.locationNo.trim().toUpperCase();
      const zone = loc.zoneNo.trim().toUpperCase();
      if (locKey && zone) zoneByLocation.set(locKey, zone);
    }

    const sync = applyPutawayLinesToWmsRows(wmsRows, payload.grLines, {
      roNo: target.roNo,
      zoneByLocation,
    });

    if (sync.hasStockChange) {
      const nextMeta = await replaceWmsDatasetAtomically(
        sync.nextWmsRows,
        wmsMeta?.fileName ?? "Stock WMS (Strato)",
        currentActor,
      );
      setWmsRows(sync.nextWmsRows);
      setWmsMeta(nextMeta);
      setWmsValidation(buildWmsValidationFromRows(sync.nextWmsRows));
    }

    const result = await saveInboundPutawayRemote(
      inboundId,
      {
        grLines: sync.updatedLines,
        shift: payload.shift,
        alreadyPutawayCompleted: Boolean(target.putawayCompletedAt),
      },
      currentActor,
    );
    setInboundPlans((prev) =>
      prev.map((plan) =>
        plan.id === inboundId
          ? {
              ...plan,
              shift: payload.shift,
              status: result.status,
              grLines: result.grLines,
              palletCount: result.palletCount,
              putawayPalletCount: result.putawayPalletCount,
              putawayCompletedAt:
                result.putawayCompletedAt ?? plan.putawayCompletedAt,
              updatedAt: result.updatedAt,
            }
          : plan,
      ),
    );

    return {
      hasStockChange: sync.hasStockChange,
      changedPalletCount: sync.changedPalletCount,
      addedQty: sync.addedQty,
      removedQty: sync.removedQty,
      addedRowCount: sync.addedRowCount,
      updatedRowCount: sync.updatedRowCount,
    };
  }

  async function deleteInboundPlan(inboundId: string): Promise<void> {
    await deleteInboundPlanRemote(inboundId);
    setInboundPlans((prev) => prev.filter((plan) => plan.id !== inboundId));
  }

  async function upsertMasterLocations(
    records: readonly MasterLocationRecord[],
  ): Promise<MasterLocationUpsertSummary> {
    const { merged, summary } = mergeMasterLocations(masterLocations, records);
    const saved = await saveMasterLocationsRemote(merged, requireActor());
    setMasterLocations(saved);
    return summary;
  }

  async function deleteMasterLocation(locationNo: string): Promise<void> {
    const target = locationNo.trim().toUpperCase();
    const next = masterLocations.filter(
      (item) => item.locationNo.trim().toUpperCase() !== target,
    );
    const saved = await saveMasterLocationsRemote(next, requireActor());
    setMasterLocations(saved);
  }

  async function upsertMasterLots(
    records: readonly MasterLotRecord[],
  ): Promise<MasterLotUpsertSummary> {
    const { merged, summary } = mergeMasterLots(masterLots, records);
    const saved = await saveMasterLotsRemote(merged, requireActor());
    setMasterLots(saved);
    return summary;
  }

  async function deleteMasterLot(lotNo: string): Promise<void> {
    const target = lotNo.trim().toUpperCase();
    const next = masterLots.filter(
      (item) => item.lotNo.trim().toUpperCase() !== target,
    );
    const saved = await saveMasterLotsRemote(next, requireActor());
    setMasterLots(saved);
  }

  function setShipmentMode(mode: ShipmentMode) {
    setShipmentModeState(mode);
    if (mode === "single" && selectedOrderNos.length > 1) {
      setSelectedOrderNos([selectedOrderNos[0]]);
    }
  }

  function isOrderCompleted(contactOrderNo: string): boolean {
    if (completedShipmentMeta[contactOrderNo]) return true;
    return savedReviewSummaries.some((summary) =>
      summary.selectedOrderNos.some((orderNo) => orderNo.trim() === contactOrderNo),
    );
  }

  function toggleOrderNo(contactOrderNo: string) {
    if (isOrderCompleted(contactOrderNo)) return;

    if (shipmentMode === "single") {
      setSelectedOrderNos((prev) =>
        prev.includes(contactOrderNo) ? [] : [contactOrderNo],
      );
      return;
    }

    setSelectedOrderNos((prev) => {
      const selectablePrev = prev.filter((item) => !isOrderCompleted(item));
      return selectablePrev.includes(contactOrderNo)
        ? selectablePrev.filter((item) => item !== contactOrderNo)
        : [...selectablePrev, contactOrderNo];
    });
  }

  function clearSelectedShipments() {
    setSelectedOrderNos([]);
  }

  async function saveRecommendationForReview(
    snapshotInput: Omit<SavedReviewSnapshot, "savedAt">,
  ): Promise<SavedReviewSummary> {
    const existing = savedReviewSummaries.find(
      (summary) => summary.snapshotKey === snapshotInput.key,
    );
    if (existing) return existing;

    const currentActor = requireActor();
    const { summary, record } = await createSavedReview(
      snapshotInput,
      currentActor,
    );
    rowCountersRef.current.set(record.id, record.draftRows.length);
    setSavedReviewSummaries((prev) => [summary, ...prev]);
    setSavedReviews((prev) => [record, ...prev.filter((item) => item.id !== record.id)]);

    try {
      const marked = await markOutboundShipmentsCompleted(
        snapshotInput.selectedOrderNos,
        { reviewId: summary.id, referenceCode: summary.referenceCode },
        currentActor,
      );
      if (Object.keys(marked).length > 0) {
        setCompletedShipmentMeta((prev) => ({ ...prev, ...marked }));
      }
    } catch (markError) {
      console.warn("Gagal menandai status selesai pada shipment:", markError);
    }

    return summary;
  }

  const ensureReviewLoaded = useCallback(
    async (reviewId: string): Promise<SavedReviewRecord | null> => {
      const cached = savedReviews.find((item) => item.id === reviewId);
      if (cached) return cached;

      const loaded = await loadSavedReviewDetail(reviewId);
      if (!loaded) return null;

      rowCountersRef.current.set(
        loaded.id,
        getNextReviewRowCounter(loaded.draftRows),
      );
      setSavedReviews((prev) => [
        loaded,
        ...prev.filter((item) => item.id !== loaded.id),
      ]);
      return loaded;
    },
    [savedReviews],
  );

  async function updateReviewDraftRows(
    reviewId: string,
    updater:
      | ReviewAllocationRow[]
      | ((prev: ReviewAllocationRow[]) => ReviewAllocationRow[]),
  ): Promise<void> {
    const target = savedReviews.find((record) => record.id === reviewId);
    if (!target) return;

    const nextRows =
      typeof updater === "function" ? updater(target.draftRows) : updater;
    const isModified = isReviewDraftModified(
      nextRows,
      target.snapshot.recommendation.recommendation.allocations,
    );

    const saved = await saveReviewDraftRows(
      reviewId,
      nextRows,
      isModified,
      requireActor(),
    );

    setSavedReviews((prev) =>
      prev.map((record) =>
        record.id === reviewId
          ? { ...record, draftRows: nextRows, updatedAt: saved.updatedAt }
          : record,
      ),
    );
    setSavedReviewSummaries((prev) =>
      prev.map((summary) =>
        summary.id === reviewId
          ? {
              ...summary,
              totalQty: saved.totalQty,
              locationCount: saved.locationCount,
              isModified,
              updatedAt: saved.updatedAt,
            }
          : summary,
      ),
    );
  }

  async function resetReviewDraft(reviewId: string): Promise<void> {
    const target = savedReviews.find((record) => record.id === reviewId);
    if (!target) return;

    const initialRows = createReviewDraftRows(
      target.snapshot.recommendation.recommendation.allocations,
    );
    const saved = await saveReviewDraftRows(
      reviewId,
      initialRows,
      false,
      requireActor(),
    );
    rowCountersRef.current.set(reviewId, initialRows.length);

    setSavedReviews((prev) =>
      prev.map((record) =>
        record.id === reviewId
          ? { ...record, draftRows: initialRows, updatedAt: saved.updatedAt }
          : record,
      ),
    );
    setSavedReviewSummaries((prev) =>
      prev.map((summary) =>
        summary.id === reviewId
          ? {
              ...summary,
              totalQty: saved.totalQty,
              locationCount: saved.locationCount,
              isModified: false,
              updatedAt: saved.updatedAt,
            }
          : summary,
      ),
    );
  }

  async function updateReviewReservationStatus(
    reviewId: string,
    status: ReviewReservationStatus,
  ): Promise<void> {
    const saved = await updateReviewReservationStatusRemote(reviewId, status);
    setSavedReviews((prev) =>
      prev.map((record) =>
        record.id === reviewId
          ? {
              ...record,
              reservationStatus: saved.reservationStatus,
              updatedAt: saved.updatedAt,
            }
          : record,
      ),
    );
    setSavedReviewSummaries((prev) =>
      prev.map((summary) =>
        summary.id === reviewId
          ? {
              ...summary,
              reservationStatus: saved.reservationStatus,
              updatedAt: saved.updatedAt,
            }
          : summary,
      ),
    );
  }

  async function deleteSavedReview(reviewId: string): Promise<void> {
    const targetSummary = savedReviewSummaries.find((summary) => summary.id === reviewId);
    const targetRecord = savedReviews.find((record) => record.id === reviewId);
    const targetOrders =
      targetSummary?.selectedOrderNos ?? targetRecord?.snapshot.selectedOrderNos ?? [];
    const remainingOrders = new Set<string>();
    for (const summary of savedReviewSummaries) {
      if (summary.id === reviewId) continue;
      for (const orderNo of summary.selectedOrderNos) remainingOrders.add(orderNo);
    }

    await deleteSavedReviewRemote(reviewId);
    rowCountersRef.current.delete(reviewId);
    setSavedReviews((prev) => prev.filter((record) => record.id !== reviewId));
    setSavedReviewSummaries((prev) => prev.filter((summary) => summary.id !== reviewId));

    const ordersToReopen = targetOrders.filter((orderNo) => !remainingOrders.has(orderNo));
    if (ordersToReopen.length > 0 && actor) {
      try {
        const reopened = await reopenOutboundShipments(ordersToReopen, actor);
        if (reopened.length > 0) {
          setCompletedShipmentMeta((prev) => {
            const next = { ...prev };
            for (const orderNo of reopened) delete next[orderNo];
            return next;
          });
        }
      } catch (reopenError) {
        console.warn("Gagal membuka kembali status shipment:", reopenError);
      }
    }
  }

  async function migrateLegacyLocalReviews(): Promise<number> {
    const legacyRecords = readPersistedReviews();
    if (legacyRecords.length === 0) {
      setLegacyLocalReviewsCount(0);
      return 0;
    }

    const currentActor = requireActor();
    let migrated = 0;
    const newSummaries: SavedReviewSummary[] = [];
    const newDetails: SavedReviewRecord[] = [];

    for (const legacy of legacyRecords) {
      const parsedDate = new Date(legacy.snapshot.savedAt);
      const { summary, record } = await createSavedReview(
        {
          key: legacy.snapshot.key,
          customerNo: legacy.snapshot.customerNo,
          customerName: legacy.snapshot.customerName,
          selectedOrderNos: legacy.snapshot.selectedOrderNos,
          demandSnapshot: legacy.snapshot.demandSnapshot,
          eligibleGroupsSnapshot: legacy.snapshot.eligibleGroupsSnapshot,
          recommendation: legacy.snapshot.recommendation,
        },
        currentActor,
        legacy.draftRows,
        Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate,
      );
      newSummaries.push(summary);
      newDetails.push(record);
      migrated += 1;
    }

    clearPersistedReviewState();
    setLegacyLocalReviewsCount(0);
    setSavedReviewSummaries((prev) => [...newSummaries, ...prev]);
    setSavedReviews((prev) => [...newDetails, ...prev]);
    return migrated;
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

  const activeReservedReviewCount = useMemo(
    () =>
      savedReviewSummaries.filter(
        (summary) =>
          summary.reservationStatus !== "released" &&
          summary.reservationStatus !== "completed",
      ).length,
    [savedReviewSummaries],
  );

  const completedReviewCount = useMemo(
    () =>
      savedReviewSummaries.filter(
        (summary) => summary.reservationStatus === "completed",
      ).length,
    [savedReviewSummaries],
  );

  const reservedPiPlanBySkuLocation = useMemo(
    () => calculateReservedPiPlanBySkuLocation(savedReviews),
    [savedReviews],
  );

  const effectiveWmsRows = useMemo(
    () => applyReviewReservationsToWmsEntries(wmsRows, savedReviews),
    [wmsRows, savedReviews],
  );

  const wmsUppMap = useMemo(() => buildWmsUppMap(wmsRows), [wmsRows]);

  const masterLotMap = useMemo(() => buildMasterLotMap(masterLots), [masterLots]);

  const inboundRows = useMemo(
    () => buildInboundRowsFromPlans(inboundPlans),
    [inboundPlans],
  );

  const inboundValidation = useMemo(
    () => buildInboundValidationFromRows(inboundRows),
    [inboundRows],
  );

  const stockResult = useMemo(() => {
    if (!wmsValidation?.isValidStructure || effectiveWmsRows.length === 0) {
      return null;
    }
    return buildEligibleStockGroups(effectiveWmsRows.map((entry) => entry.data));
  }, [effectiveWmsRows, wmsValidation]);

  const shipments = useMemo(() => {
    if (!outboundValidation?.isValidStructure || outboundRows.length === 0) {
      return [];
    }
    return groupOutboundShipments(outboundRows.map((entry) => entry.data));
  }, [outboundRows, outboundValidation]);

  const completedShipmentsByOrderNo = useMemo(() => {
    const merged: Record<string, CompletedShipmentInfo> = { ...completedShipmentMeta };
    const existingOrderNos = new Set(shipments.map((item) => item.contactOrderNo));
    for (const summary of savedReviewSummaries) {
      for (const rawOrderNo of summary.selectedOrderNos) {
        const orderNo = rawOrderNo.trim();
        if (!orderNo || !existingOrderNos.has(orderNo) || merged[orderNo]) continue;
        merged[orderNo] = {
          contactOrderNo: orderNo,
          pickedAt: summary.savedAt,
          deleteAfter: getShipmentDeleteAfterIso(summary.savedAt),
          reviewId: summary.id,
          referenceCode: summary.referenceCode,
        };
      }
    }
    return merged;
  }, [completedShipmentMeta, shipments, savedReviewSummaries]);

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
        effectiveWmsRows,
        reservedPiPlanBySkuLocation,
        wmsMeta,
        stockSearchQuery,
        setStockSearchQuery,
        wmsValidation,
        outboundRows,
        outboundValidation,
        inboundPlans,
        inboundRows,
        inboundValidation,
        masterLocations,
        masterLots,
        masterLotMap,
        wmsUppMap,
        crossValidation,
        stockResult,
        shipments,
        completedShipmentsByOrderNo,
        shipmentMode,
        selectedOrderNos,
        selectedShipments,
        selectionValidation,
        aggregatedDemand,
        savedReviewSummaries,
        savedReviews,
        activeReservedReviewCount,
        completedReviewCount,
        hasHydratedWorkspace,
        hasHydratedReviews,
        workspaceError,
        legacyLocalReviewsCount,
        setWmsData,
        setOutboundData,
        commitWmsImport,
        commitOutboundImport,
        commitInboundImport,
        saveInboundGr,
        saveInboundPutaway,
        deleteInboundPlan,
        upsertMasterLocations,
        deleteMasterLocation,
        upsertMasterLots,
        deleteMasterLot,
        removeOutboundShipment,
        setShipmentMode,
        toggleOrderNo,
        clearSelectedShipments,
        saveRecommendationForReview,
        ensureReviewLoaded,
        updateReviewDraftRows,
        updateReviewReservationStatus,
        resetReviewDraft,
        deleteSavedReview,
        migrateLegacyLocalReviews,
        refreshWorkspace: hydrateFromFirestore,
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

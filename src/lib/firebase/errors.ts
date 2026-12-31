import { auth } from "./client";

export enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write",
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const currentUser = auth.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid,
      email: currentUser?.email,
      emailVerified: currentUser?.emailVerified,
      isAnonymous: currentUser?.isAnonymous,
      tenantId: currentUser?.tenantId,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) ?? [],
    },
    operationType,
    path,
  };
  console.error("Firestore Error: ", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function formatFirestoreErrorMessage(
  error: unknown,
  fallback: string,
): string {
  const raw = error instanceof Error ? error.message : String(error ?? "");
  if (!raw) return fallback;

  let detail = raw;
  if (raw.startsWith('{"error":')) {
    try {
      const parsed = JSON.parse(raw) as { error?: string };
      detail = parsed.error || fallback;
    } catch {
      return fallback;
    }
  }

  if (detail.toLowerCase().includes("the client is offline")) {
    return "Tidak dapat terhubung ke Firebase Firestore (koneksi offline/terblokir). Pastikan internet aktif, lalu nonaktifkan VPN/adblocker bila ada dan coba muat ulang halaman.";
  }

  if (detail.toLowerCase().includes("missing or insufficient permissions")) {
    return "Akses ke Firebase Firestore ditolak oleh aturan keamanan. Silakan masuk ulang atau periksa firestore.rules.";
  }

  return detail;
}

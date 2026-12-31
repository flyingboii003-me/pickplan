"use client";

import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  type User,
} from "firebase/auth";
import { doc, getDoc, serverTimestamp, setDoc } from "firebase/firestore";
import { auth, db } from "./client";
import { handleFirestoreError, OperationType } from "./errors";

export const SYNTHETIC_EMAIL_DOMAIN = "pickplan.local";
export const USERNAME_PATTERN = /^[a-z0-9._-]+$/;

export interface UserProfile {
  username: string;
  displayName: string;
}

export function normalizeUsername(input: string): string {
  return input.trim().toLowerCase();
}

export function validateUsername(username: string): string | null {
  if (username.length < 3) {
    return "Username minimal 3 karakter.";
  }
  if (username.length > 32) {
    return "Username maksimal 32 karakter.";
  }
  if (!USERNAME_PATTERN.test(username)) {
    return "Username hanya boleh berisi huruf kecil, angka, titik (.), garis bawah (_), atau strip (-).";
  }
  return null;
}

export function usernameToEmail(username: string): string {
  return `${normalizeUsername(username)}@${SYNTHETIC_EMAIL_DOMAIN}`;
}

export function extractUsernameFromEmail(email: string | null | undefined): string {
  if (!email) return "";
  const atIndex = email.indexOf("@");
  return atIndex > 0 ? email.slice(0, atIndex).toLowerCase() : email.toLowerCase();
}

export function mapAuthErrorToIndonesian(error: unknown): string {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code?: unknown }).code)
      : "";

  switch (code) {
    case "auth/invalid-credential":
    case "auth/user-not-found":
    case "auth/wrong-password":
      return "Username atau password salah.";
    case "auth/email-already-in-use":
      return "Username sudah digunakan. Silakan pilih username lain.";
    case "auth/weak-password":
      return "Password minimal 6 karakter.";
    case "auth/invalid-email":
      return "Format username tidak valid.";
    case "auth/too-many-requests":
      return "Terlalu banyak percobaan login. Silakan tunggu beberapa saat lalu coba lagi.";
    case "auth/network-request-failed":
      return "Gagal terhubung ke layanan autentikasi. Periksa koneksi internet Anda.";
    case "auth/operation-not-allowed":
      return "Metode Email/Password belum diaktifkan di Firebase Console (Build → Authentication → Sign-in method → Email/Password → Enable).";
    default:
      return error instanceof Error && error.message
        ? error.message
        : "Gagal memproses autentikasi. Silakan coba kembali.";
  }
}

export async function fetchUserProfile(uid: string): Promise<UserProfile | null> {
  const path = `users/${uid}`;
  try {
    const snapshot = await getDoc(doc(db, "users", uid));
    if (!snapshot.exists()) return null;
    const data = snapshot.data();
    if (typeof data.username !== "string" || typeof data.displayName !== "string") {
      return null;
    }
    return {
      username: data.username,
      displayName: data.displayName,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

async function ensureUserProfileDoc(
  user: User,
  username: string,
  displayName?: string,
): Promise<UserProfile> {
  const existing = await fetchUserProfile(user.uid);
  if (existing) return existing;

  const cleanUsername = normalizeUsername(username);
  const cleanDisplayName = (displayName?.trim() || cleanUsername).slice(0, 60);
  const path = `users/${user.uid}`;
  try {
    await setDoc(doc(db, "users", user.uid), {
      username: cleanUsername,
      displayName: cleanDisplayName,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  return { username: cleanUsername, displayName: cleanDisplayName };
}

export async function signInWithUsername(
  rawUsername: string,
  password: string,
): Promise<{ user: User; profile: UserProfile }> {
  const username = normalizeUsername(rawUsername);
  const usernameError = validateUsername(username);
  if (usernameError) {
    throw new Error(usernameError);
  }
  if (!password) {
    throw new Error("Password wajib diisi.");
  }

  try {
    const credential = await signInWithEmailAndPassword(
      auth,
      usernameToEmail(username),
      password,
    );
    const profile = await ensureUserProfileDoc(
      credential.user,
      username,
      credential.user.displayName ?? undefined,
    );
    return { user: credential.user, profile };
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('{"error":')) {
      throw error;
    }
    throw new Error(mapAuthErrorToIndonesian(error));
  }
}

export async function registerWithUsername(
  rawUsername: string,
  password: string,
  rawDisplayName?: string,
): Promise<{ user: User; profile: UserProfile }> {
  const username = normalizeUsername(rawUsername);
  const usernameError = validateUsername(username);
  if (usernameError) {
    throw new Error(usernameError);
  }
  if (password.length < 6) {
    throw new Error("Password minimal 6 karakter.");
  }

  const displayName = (rawDisplayName?.trim() || username).slice(0, 60);

  try {
    const credential = await createUserWithEmailAndPassword(
      auth,
      usernameToEmail(username),
      password,
    );
    await updateProfile(credential.user, { displayName });
    const profile = await ensureUserProfileDoc(credential.user, username, displayName);
    return { user: credential.user, profile };
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('{"error":')) {
      throw error;
    }
    throw new Error(mapAuthErrorToIndonesian(error));
  }
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

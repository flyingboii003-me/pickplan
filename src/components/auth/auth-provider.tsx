"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import {
  auth,
  extractUsernameFromEmail,
  fetchUserProfile,
  registerWithUsername,
  signInWithUsername,
  signOutUser,
  type UserProfile,
} from "@/lib/firebase";

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  authReady: boolean;
  signIn: (username: string, password: string) => Promise<void>;
  register: (username: string, password: string, displayName?: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);

  useEffect(() => {
    let active = true;

    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      if (!active) return;

      setUser(nextUser);
      if (!nextUser) {
        setProfile(null);
        setAuthReady(true);
        return;
      }

      const fallbackUsername = extractUsernameFromEmail(nextUser.email) || "user";
      const fallbackProfile: UserProfile = {
        username: fallbackUsername,
        displayName: nextUser.displayName?.trim() || fallbackUsername,
      };

      try {
        const fetched = await fetchUserProfile(nextUser.uid);
        if (active) {
          setProfile(fetched ?? fallbackProfile);
        }
      } catch {
        if (active) {
          setProfile(fallbackProfile);
        }
      } finally {
        if (active) {
          setAuthReady(true);
        }
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  async function signIn(username: string, password: string): Promise<void> {
    const result = await signInWithUsername(username, password);
    setUser(result.user);
    setProfile(result.profile);
  }

  async function register(
    username: string,
    password: string,
    displayName?: string,
  ): Promise<void> {
    const result = await registerWithUsername(username, password, displayName);
    setUser(result.user);
    setProfile(result.profile);
  }

  async function signOut(): Promise<void> {
    await signOutUser();
    setUser(null);
    setProfile(null);
  }

  return (
    <AuthContext.Provider
      value={{ user, profile, authReady, signIn, register, signOut }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth harus digunakan di dalam AuthProvider.");
  }
  return context;
}

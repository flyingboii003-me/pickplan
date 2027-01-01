"use client";

import { useState } from "react";
import { Lock, LogIn, PackageCheck, UserPlus } from "lucide-react";
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
} from "@/components/ui";
import { useAuth } from "./auth-provider";

type AuthMode = "login" | "register";

export function AuthGate({ children }: { children: React.ReactNode }) {
  const { user, authReady, signIn, register } = useAuth();
  const [mode, setMode] = useState<AuthMode>("login");
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-4">
        <p className="text-sm text-muted-foreground">Memeriksa sesi pengguna...</p>
      </div>
    );
  }

  if (user) {
    return <>{children}</>;
  }

  function switchMode(nextMode: AuthMode) {
    setMode(nextMode);
    setError(null);
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (isSubmitting) return;
    setError(null);

    if (mode === "register" && password !== confirmPassword) {
      setError("Konfirmasi password tidak cocok.");
      return;
    }

    setIsSubmitting(true);
    try {
      if (mode === "login") {
        await signIn(username, password);
      } else {
        await register(username, password, displayName);
      }
      setPassword("");
      setConfirmPassword("");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Gagal memproses login. Silakan coba kembali.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
      <div className="w-full max-w-md space-y-6">
        <div className="flex items-center justify-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-card">
            <PackageCheck className="h-6 w-6" />
          </span>
          <div>
            <h1 className="text-xl font-bold leading-none text-foreground">
              Strato
            </h1>
            <p className="mt-1 text-2xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              Digital Warehouse Hub
            </p>
          </div>
        </div>

        <Card>
          <CardHeader className="space-y-3">
            <div className="inline-flex w-full rounded-lg border border-border bg-muted p-0.5">
              <button
                type="button"
                onClick={() => switchMode("login")}
                className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  mode === "login"
                    ? "bg-card text-foreground shadow-card"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <LogIn className="h-3.5 w-3.5" />
                Masuk
              </button>
              <button
                type="button"
                onClick={() => switchMode("register")}
                className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  mode === "register"
                    ? "bg-card text-foreground shadow-card"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <UserPlus className="h-3.5 w-3.5" />
                Daftar Akun
              </button>
            </div>
            <div>
              <CardTitle>
                {mode === "login"
                  ? "Masuk ke Ruang Kerja Tim"
                  : "Buat Akun Strato"}
              </CardTitle>
              <CardDescription>
                {mode === "login"
                  ? "Gunakan username dan password untuk mengakses stok, plan outbound, dan review."
                  : "Daftarkan username internal (3–32 karakter, huruf kecil/angka)."}
              </CardDescription>
            </div>
          </CardHeader>

          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <Input
                label="Username"
                autoComplete="username"
                placeholder="contoh: budi.gudang"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                required
              />

              {mode === "register" && (
                <Input
                  label="Nama Tampilan (Opsional)"
                  autoComplete="name"
                  placeholder="contoh: Budi Santoso"
                  value={displayName}
                  onChange={(event) => setDisplayName(event.target.value)}
                />
              )}

              <Input
                label="Password"
                type="password"
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                placeholder={mode === "login" ? "Masukkan password" : "Minimal 6 karakter"}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                icon={<Lock className="h-4 w-4" />}
                required
              />

              {mode === "register" && (
                <Input
                  label="Konfirmasi Password"
                  type="password"
                  autoComplete="new-password"
                  placeholder="Ulangi password"
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  icon={<Lock className="h-4 w-4" />}
                  required
                />
              )}

              {error && (
                <div
                  role="alert"
                  className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive"
                >
                  {error}
                </div>
              )}

              <Button
                type="submit"
                className="w-full"
                disabled={isSubmitting || !username.trim() || !password}
              >
                {isSubmitting
                  ? "Memproses..."
                  : mode === "login"
                    ? "Masuk"
                    : "Daftar & Masuk"}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

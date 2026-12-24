"use client";

import { useEffect, useRef, useState } from "react";
import {
  Maximize2,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  ShieldCheck,
  Sun,
} from "lucide-react";
import { cn } from "@/lib/utils";

interface HeaderProps {
  isCollapsed: boolean;
  onOpenMobile: () => void;
  onToggleCollapse: () => void;
}

export function Header({ isCollapsed, onOpenMobile, onToggleCollapse }: HeaderProps) {
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (searchOpen) {
      inputRef.current?.focus();
    }
  }, [searchOpen]);

  function toggleTheme() {
    document.documentElement.classList.toggle("dark");
  }

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      void document.documentElement.requestFullscreen();
    } else {
      void document.exitFullscreen();
    }
  }

  const actionButton =
    "flex h-9 w-9 items-center justify-center rounded-lg border border-border/80 bg-background text-muted-foreground shadow-card transition-colors hover:border-primary/30 hover:bg-primary/5 hover:text-primary";

  return (
    <header className="sticky top-0 z-30 border-b border-border/80 bg-card/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-card/85 lg:px-5">
      <div className="flex h-[68px] items-center gap-3">
        <button
          type="button"
          onClick={onOpenMobile}
          className={cn(actionButton, "lg:hidden")}
          aria-label="Buka sidebar"
        >
          <Menu className="h-5 w-5" />
        </button>

        <button
          type="button"
          onClick={onToggleCollapse}
          className={cn(actionButton, "hidden lg:flex")}
          aria-label={isCollapsed ? "Perluas sidebar" : "Ciutkan sidebar"}
        >
          {isCollapsed ? (
            <PanelLeftOpen className="h-4 w-4" />
          ) : (
            <PanelLeftClose className="h-4 w-4" />
          )}
        </button>

        <div className="flex-1">
          {searchOpen ? (
            <div className="flex h-10 max-w-xl items-center gap-2 rounded-xl border border-primary/30 bg-background px-3 shadow-card ring-4 ring-primary/10">
              <Search className="h-4 w-4 text-muted-foreground" />
              <input
                ref={inputRef}
                type="text"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Cari menu, shipment, atau SKU..."
                className="flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
                onBlur={() => setSearchOpen(false)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    setSearchQuery("");
                    setSearchOpen(false);
                  }
                }}
              />
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="flex h-10 w-full max-w-xl items-center gap-2 rounded-xl border border-border/80 bg-background px-3 text-sm text-muted-foreground shadow-card transition-colors hover:border-primary/30 hover:text-foreground"
            >
              <Search className="h-4 w-4" />
              <span className="hidden flex-1 text-left sm:inline">
                Cari menu, shipment, atau SKU...
              </span>
              <kbd className="ml-auto hidden rounded-md border border-border bg-muted px-1.5 py-0.5 text-2xs font-semibold sm:inline">
                Ctrl K
              </kbd>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleFullscreen}
            className={cn(actionButton, "hidden md:flex")}
            aria-label="Layar penuh"
          >
            <Maximize2 className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            className={actionButton}
            aria-label="Ganti tema"
          >
            <Sun className="hidden h-4 w-4 dark:block" />
            <Moon className="h-4 w-4 dark:hidden" />
          </button>

          <div className="ml-1 flex h-9 items-center gap-2 rounded-xl border border-border/80 bg-background px-1.5 shadow-card sm:px-2.5">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary text-2xs font-bold text-primary-foreground">
              AO
            </span>
            <span className="hidden text-left md:block">
              <span className="block text-xs font-semibold leading-none text-foreground">
                Admin Outbound
              </span>
              <span className="mt-0.5 flex items-center gap-1 text-2xs text-muted-foreground">
                <ShieldCheck className="h-3 w-3 text-success" />
                Operasional
              </span>
            </span>
          </div>
        </div>
      </div>
    </header>
  );
}

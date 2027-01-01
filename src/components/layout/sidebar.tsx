"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut, PackageCheck, X } from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
import { navigation, type NavItem } from "@/config/navigation";
import { cn } from "@/lib/utils";

interface SidebarProps {
  isOpen: boolean;
  isCollapsed: boolean;
  onCloseMobile: () => void;
}

function isRouteActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

function SidebarItem({
  item,
  collapsed,
  pathname,
  onNavigate,
}: {
  item: NavItem;
  collapsed: boolean;
  pathname: string;
  onNavigate: () => void;
}) {
  const Icon = item.icon;
  const active = isRouteActive(pathname, item.href);

  const itemClass = cn(
    "flex w-full items-center gap-3 rounded-md px-3 py-[7px] text-left text-[13px] transition-colors duration-150",
    active
      ? "bg-primary/10 font-semibold text-primary"
      : "font-medium text-sidebar-foreground hover:bg-sidebar-accent hover:text-foreground",
    collapsed && "justify-center px-2",
  );

  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      title={collapsed ? item.title : undefined}
      aria-label={collapsed ? item.title : undefined}
      aria-current={active ? "page" : undefined}
      className={itemClass}
    >
      <Icon className={cn("h-[16px] w-[16px] shrink-0", active && "text-primary")} />
      {!collapsed && <span className="flex-1 truncate">{item.title}</span>}
    </Link>
  );
}

export function Sidebar({ isOpen, isCollapsed, onCloseMobile }: SidebarProps) {
  const pathname = usePathname();
  const { profile, signOut } = useAuth();

  return (
    <>
      {isOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/40 lg:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex flex-col border-r border-sidebar-border bg-sidebar transition-all duration-200 print:hidden",
          "lg:relative lg:z-auto",
          isCollapsed ? "w-[60px]" : "w-[252px]",
          isOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0",
        )}
      >
        <div className="flex h-[68px] items-center justify-between border-b border-sidebar-border px-4">
          <Link
            href="/"
            aria-label="Strato beranda"
            onClick={onCloseMobile}
            className={cn("flex items-center gap-2.5", isCollapsed && "mx-auto")}
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-card">
              <PackageCheck className="h-5 w-5" />
            </span>
            {!isCollapsed && (
              <div className="min-w-0">
                <p className="truncate text-[15px] font-bold leading-none text-foreground">
                  Strato
                </p>
                <p className="mt-1 truncate text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                  Digital Warehouse Hub
                </p>
              </div>
            )}
          </Link>

          <button
            type="button"
            onClick={onCloseMobile}
            className="rounded-md p-1 text-muted-foreground hover:text-foreground lg:hidden"
            aria-label="Tutup sidebar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4" aria-label="Navigasi utama">
          <div className="space-y-6">
            {navigation.map((group) => (
              <div key={group.label}>
                {!isCollapsed && (
                  <p className="mb-1.5 px-3 text-2xs font-semibold uppercase tracking-widest text-muted-foreground">
                    {group.label}
                  </p>
                )}
                <div className="space-y-0.5">
                  {group.items.map((item) => (
                    <SidebarItem
                      key={item.href}
                      item={item}
                      collapsed={isCollapsed}
                      pathname={pathname}
                      onNavigate={onCloseMobile}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </nav>

        {profile && (
          <div className="border-t border-sidebar-border p-3">
            <div
              className={cn(
                "flex items-center gap-2.5",
                isCollapsed ? "flex-col justify-center" : "justify-between",
              )}
            >
              {!isCollapsed && (
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-foreground">
                    {profile.displayName}
                  </p>
                  <p className="truncate font-mono text-2xs text-muted-foreground">
                    @{profile.username}
                  </p>
                </div>
              )}
              <button
                type="button"
                onClick={() => void signOut()}
                title="Keluar"
                aria-label="Keluar"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-destructive"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
      </aside>
    </>
  );
}

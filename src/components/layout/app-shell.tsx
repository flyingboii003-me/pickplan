"use client";

import { useState } from "react";
import { PickplanProvider } from "@/components/pickplan/pickplan-provider";
import { Footer } from "./footer";
import { Header } from "./header";
import { Sidebar } from "./sidebar";

interface AppShellProps {
  children: React.ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(false);

  return (
    <PickplanProvider>
      <div className="flex h-screen overflow-hidden bg-background">
        <Sidebar
          isOpen={isOpen}
          isCollapsed={isCollapsed}
          onCloseMobile={() => setIsOpen(false)}
        />
        <div className="flex flex-1 flex-col overflow-hidden">
          <Header
            isCollapsed={isCollapsed}
            onOpenMobile={() => setIsOpen(true)}
            onToggleCollapse={() => setIsCollapsed((prev) => !prev)}
          />
          <main className="flex-1 overflow-y-auto p-4 lg:p-6">
            <div className="mx-auto max-w-6xl space-y-6">{children}</div>
            <div className="mx-auto max-w-6xl">
              <Footer />
            </div>
          </main>
        </div>
      </div>
    </PickplanProvider>
  );
}

"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Info } from "lucide-react";

interface InfoTooltipProps {
  term: string;
  description: string;
}

interface TooltipPosition {
  top: number;
  left: number;
  placement: "top" | "bottom";
}

export function InfoTooltip({ term, description }: InfoTooltipProps) {
  const tooltipId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [position, setPosition] = useState<TooltipPosition | null>(null);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;

    const rect = trigger.getBoundingClientRect();
    const tooltipWidth = Math.min(256, window.innerWidth - 16);
    const halfWidth = tooltipWidth / 2;
    const center = rect.left + rect.width / 2;
    const left = Math.max(
      halfWidth + 8,
      Math.min(center, window.innerWidth - halfWidth - 8),
    );
    const placement = rect.top >= 112 ? "top" : "bottom";

    setPosition({
      top: placement === "top" ? rect.top - 8 : rect.bottom + 8,
      left,
      placement,
    });
  }, []);

  useEffect(() => {
    if (!isOpen) return;

    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);

    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [isOpen, updatePosition]);

  const tooltip =
    isOpen && position && typeof document !== "undefined"
      ? createPortal(
          <span
            id={tooltipId}
            role="tooltip"
            style={{
              position: "fixed",
              top: position.top,
              left: position.left,
              transform:
                position.placement === "top"
                  ? "translate(-50%, -100%)"
                  : "translate(-50%, 0)",
              zIndex: 1000,
              width: "min(16rem, calc(100vw - 1rem))",
            }}
            className="pointer-events-none rounded-lg bg-foreground px-3 py-2 text-left text-xs font-normal leading-relaxed text-background shadow-lg"
          >
            {description}
          </span>,
          document.body,
        )
      : null;

  return (
    <>
      <span className="inline-flex max-w-full items-center gap-1 align-middle">
        <span>{term}</span>
        <button
          ref={triggerRef}
          type="button"
          className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={`Informasi tentang ${term}`}
          aria-describedby={isOpen ? tooltipId : undefined}
          aria-expanded={isOpen}
          onMouseEnter={() => {
            updatePosition();
            setIsOpen(true);
          }}
          onMouseLeave={() => setIsOpen(false)}
          onFocus={() => {
            updatePosition();
            setIsOpen(true);
          }}
          onBlur={() => setIsOpen(false)}
        >
          <Info className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </span>
      {tooltip}
    </>
  );
}

import { useId } from "react";
import { Info } from "lucide-react";

interface InfoTooltipProps {
  term: string;
  description: string;
}

export function InfoTooltip({ term, description }: InfoTooltipProps) {
  const tooltipId = useId();

  return (
    <span className="group relative inline-flex max-w-full items-center gap-1 align-middle">
      <span>{term}</span>
      <button
        type="button"
        className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        aria-label={`Informasi tentang ${term}`}
        aria-describedby={tooltipId}
      >
        <Info className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      <span
        id={tooltipId}
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-1/2 z-50 mb-2 hidden w-64 -translate-x-1/2 rounded-lg bg-foreground px-3 py-2 text-left text-xs font-normal leading-relaxed text-background shadow-lg group-hover:block group-focus-within:block"
      >
        {description}
      </span>
    </span>
  );
}

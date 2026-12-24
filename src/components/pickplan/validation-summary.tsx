import { Badge } from "@/components/ui";
import type { DatasetValidationResult, ValidationSeverity } from "@/modules/validation";

interface ValidationSummaryProps {
  validation: DatasetValidationResult;
}

const SEVERITY_LABEL: Record<ValidationSeverity, string> = {
  error: "Error",
  warning: "Peringatan",
  info: "Info",
};

const SEVERITY_VARIANT: Record<ValidationSeverity, "destructive" | "warning" | "info"> = {
  error: "destructive",
  warning: "warning",
  info: "info",
};

export function ValidationSummary({ validation }: ValidationSummaryProps) {
  const errorCount = validation.issues.filter((i) => i.severity === "error").length;
  const warningCount = validation.issues.filter((i) => i.severity === "warning").length;
  const infoCount = validation.issues.filter((i) => i.severity === "info").length;

  const displayedIssues = validation.issues.slice(0, 10);
  const remainingCount = validation.issues.length - displayedIssues.length;

  return (
    <div className="space-y-2.5 rounded-lg border border-border bg-muted/40 p-3 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={validation.hasErrors ? "destructive" : "success"}>
          {validation.hasErrors ? "Perlu Perbaikan" : "Struktur Valid"}
        </Badge>
        <span className="text-muted-foreground">{validation.totalRows} baris terbaca</span>
        {errorCount > 0 && <Badge variant="destructive">{errorCount} error</Badge>}
        {warningCount > 0 && <Badge variant="warning">{warningCount} peringatan</Badge>}
        {infoCount > 0 && <Badge variant="info">{infoCount} info</Badge>}
      </div>

      {displayedIssues.length > 0 && (
        <ul className="space-y-1.5">
          {displayedIssues.map((issue, index) => (
            <li
              key={`${issue.code}-${issue.rowNumber ?? "global"}-${index}`}
              className="flex items-start gap-2 text-foreground"
            >
              <Badge variant={SEVERITY_VARIANT[issue.severity]} className="shrink-0">
                {SEVERITY_LABEL[issue.severity]}
              </Badge>
              <span className="leading-5">{issue.message}</span>
            </li>
          ))}
        </ul>
      )}

      {remainingCount > 0 && (
        <p className="text-muted-foreground">+{remainingCount} temuan lainnya.</p>
      )}
    </div>
  );
}

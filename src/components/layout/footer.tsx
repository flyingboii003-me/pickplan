export function Footer() {
  return (
    <footer className="mt-8 flex flex-col gap-1.5 border-t border-border/80 pt-4 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
      <span>&copy; {new Date().getFullYear()} Strato - Digital Warehouse Hub</span>
      <span>Operasional gudang terpadu Inbound, Inventory &amp; Outbound</span>
    </footer>
  );
}

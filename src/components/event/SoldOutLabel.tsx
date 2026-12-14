/** Always print the words. Color alone cannot distinguish two performances. */
export function SoldOutLabel({ className = "", quiet = false }: { className?: string; quiet?: boolean }) {
  if (quiet) return <span data-sold-out className="text-[.8125rem] font-bold">Sold out</span>;
  return (
    <span
      data-sold-out
      className={`inline-block rounded px-1.5 py-0.5 align-middle font-sans text-xs font-bold normal-case leading-tight tracking-normal ${className}`}
      style={{ background: "var(--app-danger)", color: "var(--app-ink-inverse)" }}
    >
      Sold out
    </span>
  );
}

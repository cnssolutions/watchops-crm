import { Badge } from "@/components/ui/badge";

export default function QuoteCard({ quote, contact, ownerName, onOpen }) {
  const source = quote.last_non_direct_source || quote.first_touch_source || "direct";
  return (
    <button onClick={onOpen} className="w-full rounded-xl border bg-white p-3 text-left shadow-sm transition hover:border-primary/40 hover:shadow">
      <div className="font-mono text-[11px] text-muted-foreground">{quote.quote_id}</div>
      <div className="mt-1 text-sm font-semibold leading-tight">{quote.watch_reference || "Watch details pending"}</div>
      <div className="mt-1 text-xs text-muted-foreground">{contact?.name ?? "—"}</div>
      <div className="mt-2 flex flex-wrap items-center gap-1">
        <Badge variant="secondary" className="text-[10px]">{source}</Badge>
        <span className="text-[11px] text-muted-foreground">{ownerName}</span>
      </div>
      {quote.next_action && <div className="mt-2 text-[11px] text-muted-foreground">Next: {quote.next_action}</div>}
    </button>
  );
}
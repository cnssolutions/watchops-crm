import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import OwnerSelect from "@/components/crm/OwnerSelect";
import OfferPanel from "@/components/crm/pipeline/OfferPanel";
import WatchPanel from "@/components/crm/pipeline/WatchPanel";
import { humanize, quoteLabel } from "@/lib/crm-constants";
import { updateQuote } from "@/lib/fns-pipeline";
import { useAction } from "@/lib/use-action";

const Row = ({ k, v }) => (
  <div className="flex justify-between gap-4 border-b py-1.5 text-sm"><span className="text-muted-foreground">{k}</span><span className="text-right">{v || "—"}</span></div>
);

export default function QuoteDetailSheet({ quote, contact, canEdit, canWatch, onClose }) {
  const [next, setNext] = useState(quote?.next_action ?? "");
  const save = useAction(updateQuote, { keys: ["quotes", "overview"], success: "Saved" });
  if (!quote) return null;
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>{quote.watch_reference || "Seller quote"}</SheetTitle>
          <p className="font-mono text-xs text-muted-foreground">{quote.quote_id}</p>
        </SheetHeader>
        <div className="mt-4 space-y-5">
          <div>
            <Row k="Status" v={quoteLabel(quote.status)} />
            <Row k="Seller" v={contact ? `${contact.name} · ${contact.email}` : ""} />
            <Row k="Year / accessories" v={[quote.year, humanize(quote.accessories)].filter(Boolean).join(" · ")} />
            <Row k="Intent" v={humanize(quote.cash_or_trade_intent)} />
            <Row k="Estimate" v={quote.estimate_low != null ? `$${quote.estimate_low.toLocaleString("en-US")} to $${(quote.estimate_high ?? quote.estimate_low).toLocaleString("en-US")}` : ""} />
            <Row k="First touch" v={quote.first_touch_source} />
            <Row k="Last non-direct" v={quote.last_non_direct_source} />
            <Row k="Campaign" v={[quote.utm_campaign, quote.utm_content].filter(Boolean).join(" · ")} />
            <Row k="Condition" v={quote.condition_notes} />
            {quote.lost_reason && <Row k="Lost reason" v={quote.lost_reason} />}
          </div>
          {canEdit && (
            <div className="space-y-2">
              <label className="text-sm font-medium">Owner</label>
              <OwnerSelect value={quote.owner_id} onChange={(v) => save.mutate({ id: quote.id, owner_id: v })} />
              <label className="text-sm font-medium">Next action</label>
              <div className="flex gap-2">
                <Input value={next} onChange={(e) => setNext(e.target.value)} maxLength={300} />
                <Button onClick={() => save.mutate({ id: quote.id, next_action: next })}>Save</Button>
              </div>
            </div>
          )}
          <OfferPanel quote={quote} editable={canEdit} />
          {canWatch && <WatchPanel quote={quote} />}
        </div>
      </SheetContent>
    </Sheet>
  );
}
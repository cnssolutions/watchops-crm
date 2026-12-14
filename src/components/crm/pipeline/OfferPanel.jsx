import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { saveOffer, setOfferStatus } from "@/lib/fns-pipeline";
import { useAction } from "@/lib/use-action";

export default function OfferPanel({ quote, editable }) {
  const [amount, setAmount] = useState("");
  const { data: offers = [] } = useQuery({
    queryKey: ["offers", quote.quote_id],
    queryFn: async () => (await base44.entities.Offer.filter({ quote_id: quote.quote_id }, { sort: "-revision_number", limit: 50 })).items,
  });
  const keys = ["offers", "quotes", "overview"];
  const create = useAction(saveOffer, { keys, success: "Offer revision saved", onDone: () => setAmount("") });
  const status = useAction(setOfferStatus, { keys, success: "Offer updated" });
  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold">Offers and revisions</h3>
      {offers.length === 0 && <p className="text-sm text-muted-foreground">No offers yet.</p>}
      <ul className="space-y-2">
        {offers.map((o) => (
          <li key={o.id} className="flex items-center justify-between rounded-lg border p-2 text-sm">
            <span>Rev {o.revision_number}: <b>{o.currency} {Number(o.amount).toLocaleString("en-US")}</b></span>
            <span className="flex items-center gap-1">
              <Badge variant="secondary">{o.status}</Badge>
              {editable && o.status === "sent" && (
                <>
                  <Button size="sm" variant="outline" onClick={() => status.mutate({ id: o.id, status: "accepted" })}>Accepted</Button>
                  <Button size="sm" variant="ghost" onClick={() => status.mutate({ id: o.id, status: "declined" })}>Declined</Button>
                </>
              )}
            </span>
          </li>
        ))}
      </ul>
      {editable && (
        <div className="mt-3 flex gap-2">
          <Input type="number" min="1" placeholder="New offer amount (USD)" value={amount} onChange={(e) => setAmount(e.target.value)} />
          <Button disabled={!(Number(amount) > 0) || create.isPending} onClick={() => create.mutate({ quote_record_id: quote.id, amount: Number(amount), currency: "USD" })}>Send offer</Button>
        </div>
      )}
    </section>
  );
}
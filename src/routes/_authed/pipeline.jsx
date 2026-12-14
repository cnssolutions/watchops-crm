import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { base44 } from "@/api/base44Client";
import PageHeader from "@/components/crm/PageHeader";
import PipelineBoard from "@/components/crm/pipeline/PipelineBoard";
import QuoteDetailSheet from "@/components/crm/pipeline/QuoteDetailSheet";
import LostReasonDialog from "@/components/crm/pipeline/LostReasonDialog";
import NewQuoteDialog from "@/components/crm/pipeline/NewQuoteDialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/lib/AuthContext";
import { useBrand, withBrand } from "@/lib/brand-context";
import { can } from "@/lib/permissions";
import { updateQuote } from "@/lib/fns-pipeline";
import { useAction } from "@/lib/use-action";
import { useStaff } from "@/lib/use-staff";

export const Route = createFileRoute("/_authed/pipeline")({
  head: () => ({ meta: [{ title: "Seller Pipeline · Marketing CRM" }] }),
  component: Pipeline,
});

function Pipeline() {
  const b = useBrand();
  const { user } = useAuth();
  const { nameOf } = useStaff();
  const [source, setSource] = useState("all");
  const [owner, setOwner] = useState("all");
  const [openId, setOpenId] = useState(null);
  const [lostFor, setLostFor] = useState(null);
  const { data } = useQuery({
    queryKey: ["quotes", b.brandId],
    enabled: !b.isLoading,
    queryFn: async () => {
      const quotes = (await base44.entities.SellerQuote.filter(withBrand(b), { sort: "-created_date", limit: 300 })).items;
      const ids = [...new Set(quotes.map((q) => q.contact_id))];
      const contacts = ids.length ? (await base44.entities.Contact.filter({ id: { $in: ids } }, { limit: 300 })).items : [];
      return { quotes, contacts: Object.fromEntries(contacts.map((c) => [c.id, c])) };
    },
  });
  const move = useAction(updateQuote, { keys: ["quotes", "overview"], success: "Status updated" });
  const quotes = (data?.quotes ?? []).filter((q) => {
    const src = q.last_non_direct_source || q.first_touch_source || "direct";
    return (source === "all" || src === source) && (owner === "all" || (owner === "none" ? !q.owner_id : q.owner_id === user?.id));
  });
  const sources = [...new Set((data?.quotes ?? []).map((q) => q.last_non_direct_source || q.first_touch_source || "direct"))];
  const open = data?.quotes.find((q) => q.id === openId);
  const canEdit = can(user, "quotes");
  const watchBrand = b.brand?.slug === "watch-offer" ? b.brandId : null;
  return (
    <div>
      <PageHeader title="Seller Pipeline" subtitle="Seller quotes by stage. Drag a card to move it. Offers and payouts are staff-controlled.">
        <Select value={source} onValueChange={setSource}>
          <SelectTrigger className="h-9 w-40 bg-white"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">All sources</SelectItem>{sources.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={owner} onValueChange={setOwner}>
          <SelectTrigger className="h-9 w-36 bg-white"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">All owners</SelectItem><SelectItem value="mine">Mine</SelectItem><SelectItem value="none">Unassigned</SelectItem></SelectContent>
        </Select>
        {canEdit && <NewQuoteDialog brandId={watchBrand} />}
      </PageHeader>
      {b.brand?.slug === "corsa" && <p className="mb-4 rounded-xl bg-accent/60 p-3 text-sm">The seller pipeline belongs to The Watch Offer. Switch brands to work quotes.</p>}
      <PipelineBoard
        quotes={quotes}
        contacts={data?.contacts ?? {}}
        nameOf={nameOf}
        canMove={canEdit}
        onOpen={(q) => setOpenId(q.id)}
        onMove={(id, to) => (to === "lost" ? setLostFor(id) : move.mutate({ id, status: to }))}
      />
      <LostReasonDialog open={!!lostFor} onCancel={() => setLostFor(null)} onConfirm={(reason) => { move.mutate({ id: lostFor, status: "lost", lost_reason: reason }); setLostFor(null); }} />
      <QuoteDetailSheet quote={open} contact={open && data?.contacts[open.contact_id]} canEdit={canEdit} canWatch={can(user, "watches")} onClose={() => setOpenId(null)} />
    </div>
  );
}
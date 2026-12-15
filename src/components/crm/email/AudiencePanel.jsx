import { useQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { base44 } from "@/api/base44Client";
import { humanize } from "@/lib/crm-constants";

const LIMIT = 500;

// Who this campaign can reach: opted-in, not suppressed, and enrolled in this brand's marketing.
export default function AudiencePanel({ brandId }) {
  const { data, isLoading } = useQuery({
    queryKey: ["audience", brandId],
    enabled: !!brandId,
    queryFn: async () => {
      const res = await base44.entities.Contact.filter({ consent_status: "opted_in" }, { sort: "-created_date", limit: LIMIT });
      const contacts = (res.items ?? []).filter(
        (c) => !c.suppression_reason && (c.brand_relationships ?? []).some((r) => r.brand_id === brandId && r.marketing_enrolled),
      );
      return { contacts, capped: (res.items ?? []).length >= LIMIT };
    },
  });
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold">Audience</h2>
        {data && <Badge variant="secondary">{data.contacts.length} eligible</Badge>}
      </div>
      <p className="text-xs text-muted-foreground">
        Opted-in contacts enrolled in this brand's marketing. Bounced, complained and opted-out contacts are excluded automatically.
        {data?.capped && ` Counted from the first ${LIMIT} opted-in contacts.`}
      </p>
      <div className="overflow-x-auto rounded-2xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow>{["Name", "Email", "Segment"].map((h) => <TableHead key={h}>{h}</TableHead>)}</TableRow>
          </TableHeader>
          <TableBody>
            {(data?.contacts ?? []).slice(0, 50).map((c) => (
              <TableRow key={c.id}>
                <TableCell className="text-sm">{c.name}</TableCell>
                <TableCell className="text-sm">{c.email}</TableCell>
                <TableCell className="text-sm">{c.buyer_segment ? humanize(c.buyer_segment) : "—"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {!isLoading && data && data.contacts.length === 0 && <p className="p-6 text-sm text-muted-foreground">No eligible contacts yet for this brand.</p>}
        {data && data.contacts.length > 50 && <p className="p-3 text-xs text-muted-foreground">Showing 50 of {data.contacts.length}.</p>}
      </div>
    </section>
  );
}

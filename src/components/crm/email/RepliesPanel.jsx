import { useQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { base44 } from "@/api/base44Client";

const STATUSES = ["queued", "sent", "delivered", "replied", "bounced", "complained", "opted_out", "failed", "stopped"];

// Delivery and reply tracking for one campaign. The worker writes these statuses; the CRM only reads them.
export default function RepliesPanel({ campaignId }) {
  const { data } = useQuery({
    queryKey: ["campaign-replies", campaignId],
    queryFn: async () => {
      const E = base44.entities;
      const [counts, replies] = await Promise.all([
        E.Send.aggregate({ query: { campaign_id: campaignId }, groupBy: "status" }),
        E.Send.filter({ campaign_id: campaignId, status: "replied" }, { sort: "-created_date", limit: 50 }),
      ]);
      const byStatus = Object.fromEntries((counts.rows ?? []).map((r) => [r.status, r.count]));
      const contacts = await Promise.all(
        (replies.items ?? []).map((s) => E.Contact.get(s.contact_id).catch(() => null)),
      );
      return {
        byStatus,
        replies: (replies.items ?? []).map((s, i) => ({ ...s, contact: contacts[i] })),
      };
    },
  });
  return (
    <section className="space-y-3">
      <h2 className="text-sm font-semibold">Delivery and replies</h2>
      <div className="flex flex-wrap gap-2">
        {STATUSES.map((s) => (
          <Badge key={s} variant="secondary" className="tabular-nums">{s.replace("_", " ")}: {data?.byStatus?.[s] ?? 0}</Badge>
        ))}
      </div>
      <div className="overflow-x-auto rounded-2xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow>{["Replied", "Contact", "Email", "Step"].map((h) => <TableHead key={h}>{h}</TableHead>)}</TableRow>
          </TableHeader>
          <TableBody>
            {(data?.replies ?? []).map((r) => (
              <TableRow key={r.id}>
                <TableCell className="text-sm">{r.sent_at ? new Date(r.sent_at).toLocaleDateString("en-US") : "—"}</TableCell>
                <TableCell className="text-sm">{r.contact?.name ?? "Unknown contact"}</TableCell>
                <TableCell className="text-sm">{r.contact?.email ?? "—"}</TableCell>
                <TableCell className="text-sm tabular-nums">{(r.sequence_step ?? 0) + 1}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {data && data.replies.length === 0 && <p className="p-6 text-sm text-muted-foreground">No replies yet.</p>}
      </div>
    </section>
  );
}

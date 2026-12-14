import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { base44 } from "@/api/base44Client";
import PageHeader from "@/components/crm/PageHeader";
import CampaignDialog from "@/components/crm/email/CampaignDialog";
import CampaignRow from "@/components/crm/email/CampaignRow";
import SenderHealthCard from "@/components/crm/email/SenderHealthCard";
import { Table, TableBody, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAuth } from "@/lib/AuthContext";
import { useBrand, withBrand } from "@/lib/brand-context";
import { can } from "@/lib/permissions";
import { useStaff } from "@/lib/use-staff";

export const Route = createFileRoute("/_authed/email-ops")({
  head: () => ({ meta: [{ title: "Email Ops · Marketing CRM" }] }),
  component: EmailOps,
});

function EmailOps() {
  const b = useBrand();
  const { user } = useAuth();
  const { nameOf } = useStaff();
  const { data } = useQuery({
    queryKey: ["campaigns", b.brandId],
    enabled: !b.isLoading,
    queryFn: async () => {
      const E = base44.entities;
      const campaigns = (await E.Campaign.filter(withBrand(b), { sort: "-created_date", limit: 200 })).items;
      const agg = async (status) => Object.fromEntries(((await E.Send.aggregate({ query: withBrand(b, { status }), groupBy: "campaign_id" })).rows ?? []).map((r) => [r.campaign_id, r.count]));
      const [queued, delivered, replied] = await Promise.all([agg("queued"), agg("delivered"), agg("replied")]);
      return { campaigns, queued, delivered, replied };
    },
  });
  return (
    <div className="space-y-6">
      <PageHeader title="Email Ops" subtitle="Campaign approvals and sender health. Sending is handled by the separate worker; this app never sends email.">
        {can(user, "campaigns") && <CampaignDialog brandId={b.brandId} />}
      </PageHeader>
      <div className="rounded-xl bg-primary p-4 text-sm text-primary-foreground">
        A campaign can only be approved when its list source is verified and the approver is not its creator. Contacts with a bounce, complaint or opt-out are suppressed and never sent to.
      </div>
      <div className="overflow-x-auto rounded-2xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              {["Campaign", "List source", "Owner", "Status", "Approval", "Queued / delivered / replies", "Actions"].map((h) => <TableHead key={h}>{h}</TableHead>)}
            </TableRow>
          </TableHeader>
          <TableBody>
            {(data?.campaigns ?? []).map((c) => (
              <CampaignRow key={c.id} c={c} user={user} ownerName={nameOf(c.owner_id)} counts={{ queued: data.queued[c.id] ?? 0, delivered: data.delivered[c.id] ?? 0, replied: data.replied[c.id] ?? 0 }} />
            ))}
          </TableBody>
        </Table>
        {data && data.campaigns.length === 0 && <p className="p-6 text-sm text-muted-foreground">No campaigns for this brand yet.</p>}
      </div>
      <SenderHealthCard />
    </div>
  );
}
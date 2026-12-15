import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronLeft } from "lucide-react";
import { base44 } from "@/api/base44Client";
import PageHeader from "@/components/crm/PageHeader";
import AudiencePanel from "@/components/crm/email/AudiencePanel";
import RepliesPanel from "@/components/crm/email/RepliesPanel";
import SequenceEditor from "@/components/crm/email/SequenceEditor";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/AuthContext";
import { humanize } from "@/lib/crm-constants";
import { saveCampaign, transitionCampaign } from "@/lib/fns-email";
import { can } from "@/lib/permissions";
import { useAction } from "@/lib/use-action";
import { useStaff } from "@/lib/use-staff";

export const Route = createFileRoute("/_authed/campaign/$id")({
  ssr: false,
  head: () => ({ meta: [{ title: "Campaign · Email Ops" }] }),
  component: CampaignPage,
});

function CampaignPage() {
  const { id } = Route.useParams();
  const { user } = useAuth();
  const { nameOf } = useStaff();
  const { data, isLoading, error } = useQuery({
    queryKey: ["campaign", id],
    queryFn: async () => {
      const campaign = await base44.entities.Campaign.get(id);
      const sequence = (await base44.entities.Sequence.filter({ campaign_id: id }, { limit: 1 })).items?.[0] ?? null;
      return { campaign, sequence };
    },
  });
  if (isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (error || !data) return <p className="text-sm text-muted-foreground">This campaign could not be opened.</p>;
  const { campaign: c, sequence } = data;
  return <Workspace c={c} sequence={sequence} user={user} ownerName={nameOf(c.owner_id)} />;
}

function Workspace({ c, sequence, user, ownerName }) {
  const canEdit = can(user, "campaigns");
  const approver = can(user, "campaign_approve");
  const selfCreated = user?.id === c.author_id;
  const move = useAction(transitionCampaign, { keys: ["campaign", "campaigns"], success: "Campaign updated" });
  const verify = useAction(saveCampaign, { keys: ["campaign", "campaigns"], success: "List source updated" });
  const m = (to, label, variant = "outline") => (
    <Button size="sm" variant={variant} disabled={move.isPending} onClick={() => move.mutate({ id: c.id, to })}>{label}</Button>
  );
  const approvalText =
    c.status === "approved" ? `Approved ${c.approval_at ? new Date(c.approval_at).toLocaleDateString("en-US") : ""}` :
    c.status === "pending_approval" ? (!c.list_source_verified ? "Blocked: list not verified" : selfCreated ? "Needs a different approver" : "Ready to approve") :
    "Not submitted";

  return (
    <div className="space-y-8">
      <Link to="/email-ops" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeft className="h-4 w-4" /> Email Ops
      </Link>
      <PageHeader title={c.name} subtitle={`Owner ${ownerName} · List source: ${c.list_source || "not set"}`}>
        <Badge variant="secondary">{humanize(c.status)}</Badge>
      </PageHeader>

      <div className="rounded-xl bg-primary p-4 text-sm text-primary-foreground">
        Live sending is off. This workspace prepares the sequence, audience and approvals. Nothing is sent until sending is turned on in the worker.
      </div>

      <section className="space-y-3 rounded-2xl border bg-card p-4">
        <h2 className="text-sm font-semibold">Approval</h2>
        <p className="text-xs text-muted-foreground">{approvalText}. Approval needs a verified list, at least one email, and someone other than the creator.</p>
        <div className="flex flex-wrap items-center gap-2">
          {canEdit && c.status !== "archived" && (
            <Button size="sm" variant="outline" disabled={verify.isPending} onClick={() => verify.mutate({ id: c.id, brand_id: c.brand_id, name: c.name, channel: c.channel, list_source: c.list_source, list_source_verified: !c.list_source_verified })}>
              {c.list_source_verified ? "Unverify list" : "Verify list"}
            </Button>
          )}
          {c.status === "draft" && canEdit && m("pending_approval", "Submit for approval")}
          {["pending_approval", "paused"].includes(c.status) && approver && m("approved", c.status === "paused" ? "Resume" : "Approve", "default")}
          {c.status === "approved" && canEdit && m("paused", "Pause")}
          {canEdit && c.status !== "archived" && c.status !== "approved" && m("archived", "Archive", "ghost")}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold">Sequence</h2>
        <SequenceEditor campaign={c} sequence={sequence} canEdit={canEdit && c.status !== "archived"} live={c.status === "approved"} />
      </section>

      <AudiencePanel brandId={c.brand_id} />
      <RepliesPanel campaignId={c.id} />
    </div>
  );
}

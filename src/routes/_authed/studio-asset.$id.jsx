import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronLeft } from "lucide-react";
import { base44 } from "@/api/base44Client";
import PageHeader from "@/components/crm/PageHeader";
import OwnerSelect from "@/components/crm/OwnerSelect";
import FilePanel from "@/components/crm/studio/FilePanel";
import DraftPanel from "@/components/crm/studio/DraftPanel";
import VersionsPanel from "@/components/crm/studio/VersionsPanel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/lib/AuthContext";
import { assetLabel, humanize } from "@/lib/crm-constants";
import { can } from "@/lib/permissions";
import { saveAsset, transitionAsset } from "@/lib/fns-studio";
import { useAction } from "@/lib/use-action";
import { useStaff } from "@/lib/use-staff";

export const Route = createFileRoute("/_authed/studio-asset/$id")({
  ssr: false,
  head: () => ({ meta: [{ title: "Asset · Content Studio" }] }),
  component: AssetPage,
});

const KEYS = ["studio-asset", "studio"];

function AssetPage() {
  const { id } = Route.useParams();
  const { user } = useAuth();
  const { nameOf } = useStaff();
  const { data: asset, isLoading, error } = useQuery({
    queryKey: ["studio-asset", id],
    queryFn: () => base44.entities.ContentAsset.get(id),
  });
  if (isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (error || !asset) return <p className="text-sm text-muted-foreground">This asset could not be opened.</p>;
  return <AssetDetail asset={asset} user={user} nameOf={nameOf} />;
}

function AssetDetail({ asset, user, nameOf }) {
  const canEdit = can(user, "content");
  const canApprove = can(user, "content_approve");
  const isAuthor = user?.id === asset.author_id;
  const isEditor = user?.id === asset.editor_id;
  const [brief, setBrief] = useState(asset.brief ?? "");
  useEffect(() => setBrief(asset.brief ?? ""), [asset.brief]);
  const move = useAction(transitionAsset, { keys: KEYS, success: "Status updated" });
  const save = useAction(saveAsset, { keys: KEYS, success: "Saved" });
  const base = { id: asset.id, brand_id: asset.brand_id, name: asset.name, type: asset.type };
  const s = asset.status;
  const act = (to, label, variant = "outline") => (
    <Button size="sm" variant={variant} disabled={move.isPending} onClick={() => move.mutate({ id: asset.id, to })}>{label}</Button>
  );

  return (
    <div className="space-y-6">
      <Link to="/studio" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeft className="h-4 w-4" /> Content Studio
      </Link>
      <PageHeader title={asset.name} subtitle={`${humanize(asset.type)} · Author ${nameOf(asset.author_id)} · Editor ${nameOf(asset.editor_id)}`}>
        <Badge variant="secondary">{assetLabel(s)}</Badge>
      </PageHeader>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <section className="space-y-3 rounded-2xl border bg-card p-4">
            <h3 className="text-sm font-semibold">Brief</h3>
            <Textarea value={brief} onChange={(e) => setBrief(e.target.value)} rows={4} maxLength={4000} disabled={!canEdit || s === "archived"} placeholder="What is this for, the angle, and the call to action" />
            {canEdit && s !== "archived" && (
              <Button size="sm" disabled={save.isPending || brief === (asset.brief ?? "")} onClick={() => save.mutate({ ...base, brief, editor_id: asset.editor_id ?? "" })}>Save brief</Button>
            )}
          </section>

          <FilePanel asset={asset} role="raw" title="Raw footage" hint="Originals from the shoot. Keep these as they were recorded." canEdit={canEdit && s !== "archived"} />
          <FilePanel asset={asset} role="revision" title="Editing revisions" hint="Working cuts sent for feedback." canEdit={canEdit && s !== "archived"} />
          <FilePanel asset={asset} role="final" title="Finished exports" hint="The export that gets approved. Review needs at least one." canEdit={canEdit && s !== "archived"} />
          <DraftPanel asset={asset} canEdit={canEdit && s !== "archived"} />
        </div>

        <div className="space-y-6">
          <section className="space-y-3 rounded-2xl border bg-card p-4">
            <h3 className="text-sm font-semibold">Editor</h3>
            {canEdit && s !== "archived" ? (
              <OwnerSelect value={asset.editor_id ?? ""} onChange={(v) => save.mutate({ ...base, brief: asset.brief ?? "", editor_id: v })} disabled={save.isPending} />
            ) : (
              <p className="text-sm">{nameOf(asset.editor_id)}</p>
            )}
          </section>

          <section className="space-y-3 rounded-2xl border bg-card p-4">
            <h3 className="text-sm font-semibold">Workflow</h3>
            <p className="text-xs text-muted-foreground">
              {s === "draft" && "Assign an editor, then start editing."}
              {s === "editing" && "Upload at least one finished export, then send for review."}
              {s === "in_review" && (isAuthor || isEditor ? "Waiting for a reviewer other than the author or editor." : "Review the export. Approve or send it back.")}
              {s === "approved" && "Approved. Schedule the platform versions below. New edits reopen review."}
              {s === "archived" && "Archived. Restore to work on it again."}
            </p>
            {canEdit && (
              <div className="flex flex-wrap gap-2">
                {(s === "draft" || s === "in_review" || s === "approved") && asset.editor_id && act("editing", "Start editing", s === "draft" ? "default" : "outline")}
                {s === "editing" && act("in_review", "Send for review", "default")}
                {s === "in_review" && canApprove && !isAuthor && !isEditor && act("approved", "Approve", "default")}
                {(s === "in_review" || s === "approved") && act("editing", "Back to editing")}
                {(s === "in_review" || s === "editing") && act("draft", "Return to brief", "ghost")}
                {s !== "archived" && act("archived", "Archive", "ghost")}
                {s === "archived" && act("draft", "Restore")}
              </div>
            )}
            {(asset.approved_at || asset.approved_by) && (
              <p className="text-xs text-muted-foreground">Approved {new Date(asset.approved_at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })} by {nameOf(asset.approved_by)}</p>
            )}
          </section>

          <VersionsPanel asset={asset} canEdit={canEdit} />
        </div>
      </div>
    </div>
  );
}

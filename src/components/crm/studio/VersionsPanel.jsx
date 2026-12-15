import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Badge } from "@/components/ui/badge";
import { base44 } from "@/api/base44Client";
import ScheduleFromAssetDialog from "@/components/crm/calendar/ScheduleFromAssetDialog";
import { postLabel } from "@/lib/crm-constants";

// The platform versions made from this asset. Each has its own caption, date, approval and live link.
export default function VersionsPanel({ asset, canEdit }) {
  const { data: posts = [] } = useQuery({
    queryKey: ["studio-asset-posts", asset.id],
    queryFn: async () => (await base44.entities.ContentPost.filter({ asset_id: asset.id }, { sort: "scheduled_at", limit: 50 })).items,
  });
  return (
    <section className="space-y-3 rounded-2xl border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">Platform versions</h3>
          <p className="text-xs text-muted-foreground">One version per platform. Each needs its own approval before it can be published.</p>
        </div>
        {canEdit && asset.status === "approved" && <ScheduleFromAssetDialog brandId={asset.brand_id} asset={asset} />}
      </div>
      {asset.status !== "approved" && <p className="text-xs text-muted-foreground">Approve the asset before scheduling its versions.</p>}
      {posts.length === 0 ? (
        <p className="text-xs text-muted-foreground">No versions yet.</p>
      ) : (
        <ul className="divide-y text-sm">
          {posts.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div className="min-w-0">
                <div className="font-medium">{p.platform}{p.format ? ` · ${p.format}` : ""}</div>
                <div className="truncate text-xs text-muted-foreground">{p.caption || "No caption"}</div>
                <div className="text-xs text-muted-foreground">
                  {p.scheduled_at ? new Date(p.scheduled_at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }) : "No date set"}
                  {p.post_url && (
                    <> · <a className="underline" href={p.post_url} target="_blank" rel="noreferrer">Live post</a></>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant="secondary">{postLabel(p.status)}</Badge>
                <Link to="/calendar" className="text-xs underline">Calendar</Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

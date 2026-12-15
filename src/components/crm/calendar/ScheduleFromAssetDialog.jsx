import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { base44 } from "@/api/base44Client";
import { CAPTION_KEY, VERSION_PLATFORMS } from "@/lib/crm-constants";
import { createPlatformVersions } from "@/lib/fns-studio";
import { useAction } from "@/lib/use-action";

const blankRow = (platform) => ({ platform, on: true, caption: "", scheduled_at: "" });

// Makes one version per platform from an approved asset. Captions start from the asset's copy and can be edited per platform.
export default function ScheduleFromAssetDialog({ brandId, asset: fixedAsset, label = "Schedule versions" }) {
  const [open, setOpen] = useState(false);
  const [assetId, setAssetId] = useState(fixedAsset?.id ?? "");
  const [rows, setRows] = useState(VERSION_PLATFORMS.map(blankRow));
  const { data: approved = [] } = useQuery({
    queryKey: ["approved-assets", brandId],
    enabled: open && !fixedAsset && !!brandId,
    queryFn: async () => (await base44.entities.ContentAsset.filter({ brand_id: brandId, status: "approved" }, { sort: "-created_date", limit: 100 })).items,
  });
  const asset = fixedAsset ?? approved.find((a) => a.id === assetId);

  // Prefill captions when an asset is chosen.
  useEffect(() => {
    if (!asset) return;
    setRows(VERSION_PLATFORMS.map((p) => ({ ...blankRow(p), caption: asset.captions?.[CAPTION_KEY[p]] ?? "" })));
  }, [asset?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = useAction(createPlatformVersions, {
    keys: ["posts", "studio-asset-posts", "studio-asset"],
    success: "Versions created as drafts",
    onDone: () => setOpen(false),
  });
  const included = rows.filter((r) => r.on);
  const valid = !!asset && included.length > 0 && included.every((r) => r.caption.trim());
  const set = (platform, patch) => setRows(rows.map((r) => (r.platform === platform ? { ...r, ...patch } : r)));

  function submit() {
    save.mutate({
      asset_id: asset.id,
      versions: included.map((r) => ({
        platform: r.platform,
        caption: r.caption.trim(),
        scheduled_at: r.scheduled_at ? new Date(r.scheduled_at).toISOString() : undefined,
      })),
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant="outline" disabled={!brandId}>{label}</Button></DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Schedule platform versions</DialogTitle></DialogHeader>
        <div className="space-y-4">
          {!fixedAsset && (
            <Select value={assetId} onValueChange={setAssetId}>
              <SelectTrigger><SelectValue placeholder="Choose an approved asset" /></SelectTrigger>
              <SelectContent>
                {approved.map((a) => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          {!fixedAsset && approved.length === 0 && open && <p className="text-xs text-muted-foreground">No approved assets for this brand yet. Approve one in Content Studio first.</p>}
          {asset && rows.map((r) => (
            <div key={r.platform} className={`space-y-2 rounded-xl border p-3 ${r.on ? "" : "opacity-60"}`}>
              <label className="flex items-center gap-2 text-sm font-medium">
                <Checkbox checked={r.on} onCheckedChange={(v) => set(r.platform, { on: !!v })} />
                {r.platform}
              </label>
              {r.on && (
                <>
                  <Textarea value={r.caption} onChange={(e) => set(r.platform, { caption: e.target.value })} rows={3} maxLength={2200} placeholder="Caption for this platform" />
                  <Input type="datetime-local" value={r.scheduled_at} onChange={(e) => set(r.platform, { scheduled_at: e.target.value })} />
                </>
              )}
            </div>
          ))}
          <p className="text-xs text-muted-foreground">Versions are created as drafts. Each needs review and approval by someone other than its author before publishing. Leave a date empty to schedule later.</p>
        </div>
        <DialogFooter>
          <Button disabled={!valid || save.isPending} onClick={submit}>Create {included.length} draft{included.length === 1 ? "" : "s"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

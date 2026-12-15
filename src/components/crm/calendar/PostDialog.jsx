import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import OwnerSelect from "@/components/crm/OwnerSelect";
import ConfirmDelete from "@/components/crm/ConfirmDelete";
import PostWorkflow from "@/components/crm/calendar/PostWorkflow";
import { PLATFORMS } from "@/lib/crm-constants";
import { savePost } from "@/lib/fns-content";
import { useAction } from "@/lib/use-action";

const toLocal = (iso) => (iso ? new Date(iso).toISOString().slice(0, 16) : "");
const blank = { title: "", platform: "Instagram", format: "", owner_id: "", caption: "", cta: "", cta_url: "", scheduled_at: "" };

export default function PostDialog({ post, brandId, open, onClose, canEdit }) {
  const [f, setF] = useState(blank);
  useEffect(() => {
    setF(post ? { ...blank, ...post, scheduled_at: toLocal(post.scheduled_at) } : blank);
  }, [post, open]);
  const save = useAction(savePost, { keys: ["posts", "overview"], success: "Post saved", onDone: onClose });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = () =>
    save.mutate({
      id: post?.id,
      brand_id: post?.brand_id ?? brandId,
      title: f.title,
      platform: f.platform,
      format: f.format || undefined,
      owner_id: f.owner_id || undefined,
      caption: f.caption ?? "",
      cta: f.cta || undefined,
      cta_url: f.cta_url || undefined,
      scheduled_at: f.scheduled_at ? new Date(f.scheduled_at).toISOString() : undefined,
    });
  const locked = post?.status === "published" || !canEdit;
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{post ? "Content post" : "New content post"}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <Input placeholder="Title (e.g. Three vintage pieces in stock)" value={f.title} onChange={set("title")} maxLength={160} disabled={locked} />
          <div className="grid grid-cols-2 gap-2">
            <Select value={f.platform} onValueChange={(v) => setF({ ...f, platform: v })} disabled={locked}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{PLATFORMS.map((p) => <SelectItem key={p} value={p}>{p}</SelectItem>)}</SelectContent>
            </Select>
            <Input placeholder="Format (Reel, carousel)" value={f.format} onChange={set("format")} maxLength={60} disabled={locked} />
          </div>
          <Textarea placeholder="Caption for this platform" value={f.caption ?? ""} onChange={set("caption")} rows={3} maxLength={2200} disabled={locked} />
          <OwnerSelect value={f.owner_id} onChange={(v) => setF({ ...f, owner_id: v })} disabled={locked} />
          <Input placeholder="Call to action (e.g. Launch quote)" value={f.cta} onChange={set("cta")} maxLength={120} disabled={locked} />
          <Input placeholder="CTA link (https://…, UTMs are added automatically)" value={f.cta_url} onChange={set("cta_url")} maxLength={500} disabled={locked} />
          <Input type="datetime-local" value={f.scheduled_at} onChange={set("scheduled_at")} disabled={locked} />
          {post?.asset_id && <p className="text-xs text-muted-foreground">Made from a Content Studio asset.</p>}
          {post?.utm_url && <p className="break-all text-xs text-muted-foreground">Tracked link: {post.utm_url}</p>}
          {post?.post_url && <p className="break-all text-xs">Live: <a className="underline" href={post.post_url} target="_blank" rel="noreferrer">{post.post_url}</a> (ID {post.post_id})</p>}
        </div>
        {post && <PostWorkflow post={post} onDone={onClose} />}
        <DialogFooter className="gap-2">
          {post && canEdit && post.status !== "published" && <ConfirmDelete entity="ContentPost" id={post.id} label="this post" keys={["posts", "overview"]} />}
          {!locked && <Button onClick={submit} disabled={save.isPending || !f.title.trim()}>{post ? "Save changes" : "Create draft"}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
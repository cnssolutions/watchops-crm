import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { draftContentPackage, saveAssetCopy } from "@/lib/fns-studio";
import { useAction } from "@/lib/use-action";

const PLATFORM_FIELDS = [
  ["instagram", "Instagram caption"],
  ["tiktok", "TikTok caption"],
  ["youtube_shorts", "YouTube Shorts caption"],
  ["facebook", "Facebook caption"],
];

// Muse drafts; a person edits and saves. Nothing reaches the asset until Save.
export default function DraftPanel({ asset, canEdit }) {
  const copyOf = (a) => ({
    hooks: a.hooks ?? [],
    script: a.script ?? "",
    editing_notes: a.editing_notes ?? "",
    captions: { instagram: "", tiktok: "", youtube_shorts: "", facebook: "", ...(a.captions ?? {}) },
  });
  const [copy, setCopy] = useState(() => copyOf(asset));
  const [goal, setGoal] = useState("");
  const [drafting, setDrafting] = useState(false);
  const generate = useServerFn(draftContentPackage);
  const save = useAction(saveAssetCopy, { keys: ["studio-asset"], success: "Copy saved" });

  async function draft() {
    setDrafting(true);
    try {
      const d = await generate({ data: { asset_id: asset.id, goal: goal.trim() || undefined } });
      setCopy({ hooks: d.hooks, script: d.script, editing_notes: d.editing_notes, captions: d.captions });
      toast.success("Draft ready. Edit anything, then save.");
    } catch (err) {
      toast.error(err?.message || "Could not draft. Try again.");
    } finally {
      setDrafting(false);
    }
  }

  const setHook = (i) => (e) => setCopy({ ...copy, hooks: copy.hooks.map((h, j) => (j === i ? e.target.value : h)) });
  const setCaption = (k) => (e) => setCopy({ ...copy, captions: { ...copy.captions, [k]: e.target.value } });
  const submit = () => save.mutate({ asset_id: asset.id, ...copy, hooks: copy.hooks.filter((h) => h.trim()) });

  return (
    <section className="space-y-4 rounded-2xl border bg-card p-4">
      <div>
        <h3 className="text-sm font-semibold">Muse draft</h3>
        <p className="text-xs text-muted-foreground">Drafts hooks, a script, captions and editing notes from the brief. A person reviews and saves.</p>
      </div>
      {canEdit && (
        <div className="flex flex-wrap gap-2">
          <Input placeholder="Goal for this piece (optional, e.g. drive quote requests)" value={goal} onChange={(e) => setGoal(e.target.value)} maxLength={400} className="max-w-md" />
          <Button variant="outline" disabled={drafting || !asset.brief} onClick={draft}>{drafting ? "Drafting…" : "Draft with Muse"}</Button>
        </div>
      )}
      {!asset.brief && canEdit && <p className="text-xs text-muted-foreground">Write a brief first. Muse drafts from it.</p>}

      <div className="space-y-2">
        <div className="text-xs font-medium">Hooks</div>
        {copy.hooks.map((h, i) => (
          <div key={i} className="flex gap-2">
            <Input value={h} onChange={setHook(i)} maxLength={200} disabled={!canEdit} />
            {canEdit && <Button variant="ghost" size="sm" onClick={() => setCopy({ ...copy, hooks: copy.hooks.filter((_, j) => j !== i) })}>Remove</Button>}
          </div>
        ))}
        {canEdit && copy.hooks.length < 10 && (
          <Button variant="outline" size="sm" onClick={() => setCopy({ ...copy, hooks: [...copy.hooks, ""] })}>Add hook</Button>
        )}
      </div>

      <div className="space-y-1">
        <div className="text-xs font-medium">Script</div>
        <Textarea value={copy.script} onChange={(e) => setCopy({ ...copy, script: e.target.value })} rows={6} maxLength={4000} disabled={!canEdit} />
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        {PLATFORM_FIELDS.map(([k, label]) => (
          <div key={k} className="space-y-1">
            <div className="text-xs font-medium">{label}</div>
            <Textarea value={copy.captions[k]} onChange={setCaption(k)} rows={3} maxLength={2200} disabled={!canEdit} />
          </div>
        ))}
      </div>

      <div className="space-y-1">
        <div className="text-xs font-medium">Editing notes</div>
        <Textarea value={copy.editing_notes} onChange={(e) => setCopy({ ...copy, editing_notes: e.target.value })} rows={4} maxLength={2000} disabled={!canEdit} />
      </div>

      {canEdit && <Button onClick={submit} disabled={save.isPending}>Save copy</Button>}
    </section>
  );
}

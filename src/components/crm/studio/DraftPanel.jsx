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
    shot_list: a.shot_list ?? [],
    on_screen_captions: a.on_screen_captions ?? [],
    canva_cover_brief: a.canva_cover_brief ?? "",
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
      setCopy({ hooks: d.hooks, script: d.script, editing_notes: d.editing_notes, shot_list: d.shot_list, on_screen_captions: d.on_screen_captions, canva_cover_brief: d.canva_cover_brief, captions: d.captions });
      toast.success("Draft ready. Edit anything, then save.");
    } catch (err) {
      toast.error(err?.message || "Could not draft. Try again.");
    } finally {
      setDrafting(false);
    }
  }

  const setHook = (i) => (e) => setCopy({ ...copy, hooks: copy.hooks.map((h, j) => (j === i ? e.target.value : h)) });
  const setShot = (i, patch) => setCopy({ ...copy, shot_list: copy.shot_list.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const addShot = () => setCopy({ ...copy, shot_list: [...copy.shot_list, { shot: copy.shot_list.length + 1, visual: "", duration_s: 3, on_screen_text: "" }] });
  const setOverlay = (i) => (e) => setCopy({ ...copy, on_screen_captions: copy.on_screen_captions.map((c, j) => (j === i ? e.target.value : c)) });
  const setCaption = (k) => (e) => setCopy({ ...copy, captions: { ...copy.captions, [k]: e.target.value } });
  const submit = () =>
    save.mutate({
      asset_id: asset.id,
      ...copy,
      hooks: copy.hooks.filter((h) => h.trim()),
      on_screen_captions: copy.on_screen_captions.filter((c) => c.trim()),
      shot_list: copy.shot_list.map((s, i) => ({ ...s, shot: i + 1 })),
    });

  return (
    <section className="space-y-4 rounded-2xl border bg-card p-4">
      <div>
        <h3 className="text-sm font-semibold">Muse production plan</h3>
        <p className="text-xs text-muted-foreground">Turns the brief into a Reel plan: hooks, script, shot list, on-screen captions, a Canva cover brief and captions. Works without uploaded footage. A person reviews and saves.</p>
      </div>
      {canEdit && (
        <div className="flex flex-wrap gap-2">
          <Input placeholder="Goal for this piece (optional, e.g. drive quote requests)" value={goal} onChange={(e) => setGoal(e.target.value)} maxLength={400} className="max-w-md" />
          <Button variant="outline" disabled={drafting || !asset.brief} onClick={draft}>{drafting ? "Planning…" : "Draft production plan"}</Button>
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

      <div className="space-y-2">
        <div className="text-xs font-medium">Shot list</div>
        {copy.shot_list.map((s, i) => (
          <div key={i} className="grid gap-2 md:grid-cols-[3rem_1fr_6rem_1fr_auto]">
            <div className="self-center text-xs tabular-nums text-muted-foreground">#{i + 1}</div>
            <Input placeholder="What the viewer sees" value={s.visual} onChange={(e) => setShot(i, { visual: e.target.value })} maxLength={400} disabled={!canEdit} />
            <Input type="number" min={0} max={60} step={0.5} value={s.duration_s} onChange={(e) => setShot(i, { duration_s: Number(e.target.value) || 0 })} disabled={!canEdit} aria-label="Seconds" />
            <Input placeholder="On-screen text" value={s.on_screen_text} onChange={(e) => setShot(i, { on_screen_text: e.target.value })} maxLength={120} disabled={!canEdit} />
            {canEdit && <Button variant="ghost" size="sm" onClick={() => setCopy({ ...copy, shot_list: copy.shot_list.filter((_, j) => j !== i) })}>Remove</Button>}
          </div>
        ))}
        {canEdit && copy.shot_list.length < 30 && <Button variant="outline" size="sm" onClick={addShot}>Add shot</Button>}
      </div>

      <div className="space-y-2">
        <div className="text-xs font-medium">On-screen captions</div>
        {copy.on_screen_captions.map((c, i) => (
          <div key={i} className="flex gap-2">
            <Input value={c} onChange={setOverlay(i)} maxLength={120} disabled={!canEdit} />
            {canEdit && <Button variant="ghost" size="sm" onClick={() => setCopy({ ...copy, on_screen_captions: copy.on_screen_captions.filter((_, j) => j !== i) })}>Remove</Button>}
          </div>
        ))}
        {canEdit && copy.on_screen_captions.length < 30 && <Button variant="outline" size="sm" onClick={() => setCopy({ ...copy, on_screen_captions: [...copy.on_screen_captions, ""] })}>Add caption</Button>}
      </div>

      <div className="space-y-1">
        <div className="text-xs font-medium">Canva cover brief</div>
        <Textarea value={copy.canva_cover_brief} onChange={(e) => setCopy({ ...copy, canva_cover_brief: e.target.value })} rows={3} maxLength={1000} disabled={!canEdit} />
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

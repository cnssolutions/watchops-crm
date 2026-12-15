import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { base44 } from "@/api/base44Client";
import { addAssetFile, getAssetFileUrl } from "@/lib/fns-studio";
import { useAction } from "@/lib/use-action";

// Uploads raw footage, editing revisions or finished exports, and opens them through short-lived links.
export default function FilePanel({ asset, role, title, hint, canEdit }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const preview = useServerFn(getAssetFileUrl);
  const add = useAction(addAssetFile, { keys: ["studio-asset", "studio"], success: "File attached" });
  const items = asset[role === "raw" ? "raw_files" : role === "revision" ? "revisions" : "finals"] ?? [];

  async function onPick(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true);
    let file_uri;
    try {
      ({ file_uri } = await base44.integrations.Core.UploadPrivateFile({ file }));
    } catch (err) {
      toast.error(err?.message || "Upload failed. Try again.");
      setBusy(false);
      return;
    }
    // Errors from attaching the file are toasted by useAction.
    try {
      await add.mutateAsync({ asset_id: asset.id, role, file: { file_uri, name: file.name, note: note.trim() || undefined } });
      setNote("");
    } catch {
      /* already reported */
    } finally {
      setBusy(false);
    }
  }

  async function open(fileUri) {
    try {
      const { signed_url } = await preview({ data: { asset_id: asset.id, file_uri: fileUri } });
      window.open(signed_url, "_blank", "noopener,noreferrer");
    } catch (err) {
      toast.error(err?.message || "Could not open the file");
    }
  }

  return (
    <section className="space-y-3 rounded-2xl border bg-card p-4">
      <div>
        <h3 className="text-sm font-semibold">{title}</h3>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
      {canEdit && (
        <div className="flex flex-wrap items-center gap-2">
          <Input placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} className="max-w-xs" />
          <label className={`inline-flex h-9 cursor-pointer items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground ${busy ? "opacity-50" : ""}`}>
            {busy ? "Uploading…" : "Upload file"}
            <input type="file" className="hidden" disabled={busy} onChange={onPick} accept="video/*,image/*,application/pdf" />
          </label>
        </div>
      )}
      {items.length === 0 ? (
        <p className="text-xs text-muted-foreground">Nothing here yet.</p>
      ) : (
        <ul className="divide-y text-sm">
          {items.map((f, i) => (
            <li key={f.file_uri} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div className="min-w-0">
                <div className="truncate font-medium">{f.name}</div>
                <div className="text-xs text-muted-foreground">
                  {f.version ? `v${f.version} · ` : ""}{f.note ? `${f.note} · ` : ""}{f.uploaded_at ? new Date(f.uploaded_at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }) : ""}
                </div>
              </div>
              <Button size="sm" variant="outline" onClick={() => open(f.file_uri)}>Open</Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

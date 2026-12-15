import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronLeft } from "lucide-react";
import { base44 } from "@/api/base44Client";
import PageHeader from "@/components/crm/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/lib/AuthContext";
import { can } from "@/lib/permissions";
import { decideTask, runEmailDraftTask, saveCorrection, saveTaskOutput } from "@/lib/fns-muse";
import { useAction } from "@/lib/use-action";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

export const Route = createFileRoute("/_authed/muse-task/$id")({
  ssr: false,
  head: () => ({ meta: [{ title: "Muse draft · Marketing CRM" }] }),
  component: TaskPage,
});

function TaskPage() {
  const { id } = Route.useParams();
  const { user } = useAuth();
  const { data: task, isLoading, error } = useQuery({
    queryKey: ["muse-task", id],
    queryFn: () => base44.entities.AgentTask.get(id),
  });
  if (isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (error || !task) return <p className="text-sm text-muted-foreground">This task could not be opened.</p>;
  return <TaskDetail task={task} user={user} />;
}

function TaskDetail({ task, user }) {
  const canEdit = can(user, "content");
  const canApprove = can(user, "content_approve");
  const [subject, setSubject] = useState(task.output_subject ?? "");
  const [body, setBody] = useState(task.output_body ?? "");
  const [goal, setGoal] = useState("");
  const [drafting, setDrafting] = useState(false);
  const [correction, setCorrection] = useState(null); // { field, original }
  const [reason, setReason] = useState("");
  useEffect(() => {
    setSubject(task.output_subject ?? "");
    setBody(task.output_body ?? "");
  }, [task.output_subject, task.output_body]);

  const qc = useQueryClient();
  const draft = useServerFn(runEmailDraftTask);
  const save = useAction(saveTaskOutput, { keys: ["muse-task", "muse-tasks"], success: "Draft saved for review" });
  const decide = useAction(decideTask, { keys: ["muse-task", "muse-tasks"] });
  const learn = useAction(saveCorrection, { keys: ["muse-task"], success: "Saved as guidance for future drafts", onDone: () => { setCorrection(null); setReason(""); } });

  async function runDraft() {
    setDrafting(true);
    try {
      await draft({ data: { task_id: task.id, goal: goal.trim() || undefined } });
      toast.success("Draft ready for review");
      qc.invalidateQueries({ queryKey: ["muse-task", task.id] });
    } catch (err) {
      toast.error(err?.message || "Muse could not draft this. Try again.");
    } finally {
      setDrafting(false);
    }
  }

  const dirty = subject !== (task.output_subject ?? "") || body !== (task.output_body ?? "");
  const isDone = task.status === "done";

  return (
    <div className="space-y-6">
      <Link to="/muse" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeft className="h-4 w-4" /> Muse Drafts
      </Link>
      <PageHeader title={task.title} subtitle={task.description || "No details given."}>
        <Badge variant="secondary">{task.status}</Badge>
        <Badge variant="secondary">{task.review_status === "none" ? "Not drafted" : task.review_status}</Badge>
      </PageHeader>

      {task.playbook_status === "draft" && (
        <div className="rounded-xl bg-amber-100 p-3 text-sm text-amber-900">This draft came from an unapproved playbook. Approve the playbook before relying on it.</div>
      )}

      {canEdit && !isDone && (
        <section className="space-y-3 rounded-2xl border bg-card p-4">
          <h2 className="text-sm font-semibold">Draft</h2>
          <div className="flex flex-wrap gap-2">
            <Input placeholder="Goal for this email (optional)" value={goal} onChange={(e) => setGoal(e.target.value)} maxLength={400} className="max-w-md" />
            <Button variant="outline" disabled={drafting} onClick={runDraft}>{drafting ? "Drafting…" : task.output_body ? "Draft again" : "Draft with Muse"}</Button>
          </div>
        </section>
      )}

      {task.output_body && (
        <section className="space-y-3 rounded-2xl border bg-card p-4">
          <h2 className="text-sm font-semibold">Email for review</h2>
          <Input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} disabled={!canEdit || isDone} aria-label="Subject" />
          <Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={10} maxLength={4000} disabled={!canEdit || isDone} aria-label="Body" />
          {task.output_notes && <pre className="whitespace-pre-wrap rounded-xl bg-secondary p-3 text-xs">{task.output_notes}</pre>}
          <div className="flex flex-wrap gap-2">
            {canEdit && !isDone && dirty && <Button onClick={() => save.mutate({ task_id: task.id, subject, body })} disabled={save.isPending}>Save edits</Button>}
            {canEdit && !isDone && (
              <Button variant="outline" size="sm" onClick={() => setCorrection({ field: "body", corrected: body })}>Save a correction as guidance</Button>
            )}
            {canApprove && !isDone && task.output_body && (
              <Button onClick={() => decide.mutate({ task_id: task.id, decision: "approve" })} disabled={decide.isPending || dirty}>Approve</Button>
            )}
            {canApprove && !isDone && task.output_body && (
              <Button variant="ghost" onClick={() => decide.mutate({ task_id: task.id, decision: "reject" })} disabled={decide.isPending}>Send back</Button>
            )}
          </div>
          {correction && (
            <div className="space-y-2 rounded-xl border p-3">
              <div className="text-sm font-medium">What should Muse do differently next time?</div>
              <p className="text-xs text-muted-foreground">Save the wording you changed and why. Muse reads active corrections for this brand on future drafts.</p>
              <p className="text-xs text-muted-foreground">Starts from the current text. Edit it to the wording you want, then save. Saved text is used as the preferred wording next time.</p>
              <Textarea value={correction.corrected ?? ""} onChange={(e) => setCorrection({ ...correction, corrected: e.target.value })} rows={4} maxLength={4000} />
              <Input placeholder="Reason (e.g. Never state a payout timeline before we confirm it)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
              <div className="flex gap-2">
                <Button size="sm" disabled={!correction.corrected?.trim() || learn.isPending} onClick={() => learn.mutate({ task_id: task.id, field: "body", original: task.output_body, corrected: correction.corrected.trim(), reason: reason || undefined })}>Save guidance</Button>
                <Button size="sm" variant="ghost" onClick={() => setCorrection(null)}>Cancel</Button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

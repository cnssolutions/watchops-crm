import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { saveSequence } from "@/lib/fns-email";
import { useAction } from "@/lib/use-action";

const blankStep = (prevDelay = 0) => ({ delay_days: prevDelay, subject: "", body: "", cta_url: "" });

// The emails this campaign sends, in order, with the wait before each one.
export default function SequenceEditor({ campaign, sequence, canEdit, live }) {
  const [steps, setSteps] = useState(() => (sequence?.steps?.length ? sequence.steps.map((s) => ({ ...s, cta_url: s.cta_url ?? "" })) : [blankStep()]));
  const save = useAction(saveSequence, { keys: ["campaign", "campaigns"], success: "Sequence saved" });
  const patch = (i, p) => setSteps(steps.map((s, j) => (j === i ? { ...s, ...p } : s)));
  const valid = steps.every((s) => s.subject.trim() && s.body.trim());
  const dirty = JSON.stringify(steps) !== JSON.stringify(sequence?.steps ?? []);

  return (
    <div className="space-y-4">
      {live && <p className="text-xs text-amber-900">This campaign is approved. Saving changes sends it back to draft, so it needs approval again.</p>}
      {steps.map((s, i) => (
        <div key={i} className="space-y-2 rounded-xl border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm font-medium">Email {i + 1}</div>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              Wait
              <Input type="number" min={0} max={90} value={s.delay_days} onChange={(e) => patch(i, { delay_days: Math.max(0, Math.min(90, Number(e.target.value) || 0)) })} disabled={!canEdit} className="h-8 w-20" />
              days after the previous email
              {canEdit && steps.length > 1 && <Button size="sm" variant="ghost" onClick={() => setSteps(steps.filter((_, j) => j !== i))}>Remove</Button>}
            </div>
          </div>
          <Input placeholder="Subject" value={s.subject} onChange={(e) => patch(i, { subject: e.target.value })} maxLength={200} disabled={!canEdit} />
          <Textarea placeholder="Body. Plain text, one personal message." value={s.body} onChange={(e) => patch(i, { body: e.target.value })} rows={5} maxLength={5000} disabled={!canEdit} />
          <Input placeholder="Link (https://…, optional)" value={s.cta_url} onChange={(e) => patch(i, { cta_url: e.target.value })} maxLength={500} disabled={!canEdit} />
        </div>
      ))}
      {canEdit && (
        <div className="flex flex-wrap gap-2">
          {steps.length < 10 && <Button variant="outline" onClick={() => setSteps([...steps, blankStep(3)])}>Add email</Button>}
          <Button disabled={!valid || !dirty || save.isPending} onClick={() => save.mutate({ campaign_id: campaign.id, steps: steps.map((s) => ({ ...s, subject: s.subject.trim(), body: s.body.trim(), cta_url: s.cta_url.trim() })) })}>
            Save sequence
          </Button>
        </div>
      )}
      {!valid && canEdit && <p className="text-xs text-muted-foreground">Every email needs a subject and a body before you save.</p>}
    </div>
  );
}

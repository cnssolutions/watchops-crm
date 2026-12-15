import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { base44 } from "@/api/base44Client";
import PageHeader from "@/components/crm/PageHeader";
import { toLines, fromLines } from "@/components/crm/muse/lines";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/lib/AuthContext";
import { useBrand, withBrand } from "@/lib/brand-context";
import { approvePlaybook, saveExample, savePlaybook } from "@/lib/fns-muse";
import { can } from "@/lib/permissions";
import { useAction } from "@/lib/use-action";

export const Route = createFileRoute("/_authed/playbooks")({
  head: () => ({ meta: [{ title: "Brand playbooks · Marketing CRM" }] }),
  component: PlaybooksPage,
});

const FIELDS = [
  ["audience", "Audience", "text"],
  ["positioning", "Positioning", "text"],
  ["voice", "Voice", "text"],
  ["cta_options", "Call to action options (one per line)", "lines"],
  ["rules_do", "Always (one per line)", "lines"],
  ["rules_dont", "Never (one per line)", "lines"],
  ["confirmed_facts", "Confirmed facts Muse may state (one per line)", "lines"],
  ["claims_allowed", "Claims allowed (one per line)", "lines"],
  ["claims_forbidden", "Claims forbidden (one per line)", "lines"],
  ["unknown_facts", "Unknown facts to confirm (one per line; clear them before approving)", "lines"],
];

function PlaybooksPage() {
  const b = useBrand();
  const { user } = useAuth();
  const { data, isLoading } = useQuery({
    queryKey: ["playbooks", b.brandId],
    enabled: !b.isLoading && !!b.brandId,
    queryFn: async () => {
      const E = base44.entities;
      const [playbooks, examples] = await Promise.all([
        E.BrandPlaybook.filter(withBrand(b, { status: { $in: ["approved", "draft"] } }), { sort: "-created_date", limit: 10 }),
        E.ApprovedExample.filter(withBrand(b, { status: "active" }), { sort: "-created_date", limit: 50 }),
      ]);
      return { playbooks: playbooks.items, examples: examples.items };
    },
  });
  const approved = data?.playbooks.find((p) => p.status === "approved");
  const draft = data?.playbooks.find((p) => p.status === "draft");
  return (
    <div className="space-y-8">
      <PageHeader title="Brand playbooks" subtitle="The rules Muse follows for one brand. Each brand has its own playbook, examples and guidance. Nothing here is shared across brands.">
        {!b.brandId && <span className="text-sm text-muted-foreground">Select a brand to edit its playbook.</span>}
      </PageHeader>
      {b.brandId && !isLoading && (
        <>
          <Status approved={approved} draft={draft} />
          <PlaybookEditor key={`${b.brandId}-${draft?.id ?? "new"}`} brandId={b.brandId} draft={draft ?? approved} canEdit={can(user, "content")} canApprove={can(user, "content_approve")} isApprover={draft && user?.id !== draft.author_id} />
          <Examples brandId={b.brandId} examples={data?.examples ?? []} canApprove={can(user, "content_approve")} />
        </>
      )}
    </div>
  );
}

function Status({ approved, draft }) {
  return (
    <div className="flex flex-wrap gap-2 text-sm">
      {approved ? <Badge>Approved playbook</Badge> : <Badge variant="secondary">No approved playbook</Badge>}
      {draft && <Badge variant="secondary">Draft: {draft.unknown_facts?.length ?? 0} unknown facts</Badge>}
    </div>
  );
}

function PlaybookEditor({ brandId, draft, canEdit, canApprove, isApprover }) {
  const initial = Object.fromEntries(FIELDS.map(([k, , kind]) => [k, kind === "lines" ? toLines(draft?.[k]) : draft?.[k] ?? ""]));
  const [f, setF] = useState(initial);
  useEffect(() => setF(initial), [draft?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = useAction(savePlaybook, { keys: ["playbooks"], success: "Draft playbook saved" });
  const approve = useAction(approvePlaybook, { keys: ["playbooks"], success: "Playbook approved" });
  const build = () => Object.fromEntries(FIELDS.map(([k, , kind]) => [k, kind === "lines" ? fromLines(f[k]) : f[k]]));
  const unknown = fromLines(f.unknown_facts ?? "");
  return (
    <section className="space-y-4 rounded-2xl border bg-card p-4">
      <h2 className="text-sm font-semibold">Playbook</h2>
      {FIELDS.map(([k, label, kind]) => (
        <div key={k} className="space-y-1">
          <div className="text-xs font-medium">{label}</div>
          {kind === "lines" ? (
            <Textarea value={f[k] ?? ""} onChange={(e) => setF({ ...f, [k]: e.target.value })} rows={3} disabled={!canEdit} />
          ) : (
            <Input value={f[k] ?? ""} onChange={(e) => setF({ ...f, [k]: e.target.value })} disabled={!canEdit} />
          )}
        </div>
      ))}
      {draft?.promotions?.length > 0 && (
        <div className="rounded-xl bg-secondary p-3 text-sm">
          {draft.promotions.map((p, i) => <div key={i}><strong>{p.title}</strong> ({p.status}). {p.notes}</div>)}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {canEdit && <Button onClick={() => save.mutate({ brand_id: brandId, fields: build() })} disabled={save.isPending}>Save draft</Button>}
        {canApprove && draft && isApprover && (
          <Button variant="default" disabled={approve.isPending || unknown.length > 0} onClick={() => approve.mutate({ id: draft.id })}>
            {unknown.length > 0 ? "Clear unknown facts to approve" : "Approve playbook"}
          </Button>
        )}
      </div>
      {draft && !isApprover && canApprove && <p className="text-xs text-muted-foreground">Someone other than the author must approve this playbook.</p>}
    </section>
  );
}

function Examples({ brandId, examples, canApprove }) {
  const [f, setF] = useState({ title: "", kind: "email", body: "" });
  const add = useAction(saveExample, { keys: ["playbooks"], success: "Example approved", onDone: () => setF({ title: "", kind: "email", body: "" }) });
  return (
    <section className="space-y-4">
      <h2 className="text-sm font-semibold">Approved examples</h2>
      <p className="text-xs text-muted-foreground">Muse matches the style of these. It does not copy them.</p>
      {examples.length === 0 && <p className="text-xs text-muted-foreground">No examples yet.</p>}
      {examples.map((e) => (
        <div key={e.id} className="rounded-xl border bg-card p-3">
          <div className="text-sm font-medium">{e.title} <span className="text-xs text-muted-foreground">({e.kind})</span></div>
          <div className="whitespace-pre-wrap text-xs">{e.body}</div>
        </div>
      ))}
      {canApprove && (
        <div className="space-y-2 rounded-xl border p-3">
          <Input placeholder="Example title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} maxLength={160} />
          <Textarea placeholder="The approved email or caption" value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} rows={4} maxLength={4000} />
          <Button disabled={!f.title.trim() || !f.body.trim() || add.isPending} onClick={() => add.mutate({ brand_id: brandId, kind: f.kind, title: f.title, body: f.body })}>Approve example</Button>
        </div>
      )}
    </section>
  );
}

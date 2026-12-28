import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { base44 } from "@/api/base44Client";
import PageHeader from "@/components/crm/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import OwnerSelect from "@/components/crm/OwnerSelect";
import { useAuth } from "@/lib/AuthContext";
import { useBrand, withBrand } from "@/lib/brand-context";
import { createEmailTask, seedDraftPlaybooks } from "@/lib/fns-muse";
import { can, roleOf } from "@/lib/permissions";
import { useAction } from "@/lib/use-action";
import { useStaff } from "@/lib/use-staff";

export const Route = createFileRoute("/_authed/muse")({
  head: () => ({ meta: [{ title: "Muse Drafts · Marketing CRM" }] }),
  component: MusePage,
});

const REVIEW = { none: "Not drafted", drafted: "Drafted", edited: "Edited", approved: "Approved" };

function MusePage() {
  const b = useBrand();
  const { user } = useAuth();
  const { nameOf } = useStaff();
  const { data: tasks = [], isLoading } = useQuery({
    queryKey: ["muse-tasks", b.brandId],
    enabled: !b.isLoading,
    queryFn: async () => (await base44.entities.AgentTask.filter(withBrand(b, { kind: "email_draft" }), { sort: "-created_date", limit: 200 })).items,
  });
  const { data: playbook } = useQuery({
    queryKey: ["playbook-status", b.brandId],
    enabled: !!b.brandId,
    queryFn: async () => (await base44.entities.BrandPlaybook.filter({ brand_id: b.brandId, status: { $in: ["approved", "draft"] } }, { sort: "-created_date", limit: 5 })).items,
  });
  const approved = (playbook ?? []).find((p) => p.status === "approved");
  const draft = (playbook ?? []).find((p) => p.status === "draft");
  const admin = roleOf(user) === "Admin";
  return (
    <div className="space-y-6">
      <PageHeader title="Muse Drafts" subtitle="Assign an email task. Muse drafts it from this brand's playbook, approved examples and saved corrections. A person reviews every draft.">
        <Link to="/playbooks" className="text-sm underline">Brand playbooks</Link>
        {can(user, "tasks") && <NewTask brandId={b.brandId} />}
        {admin && <SeedButton />}
      </PageHeader>
      {b.isAll && <p className="text-xs text-muted-foreground">Select a single brand to assign or draft tasks.</p>}
      <div className="rounded-xl bg-secondary p-4 text-sm">
        {!b.brandId && "Choose a brand to see its playbook."}
        {b.brandId && approved && <>Playbook: <Badge variant="secondary">Approved</Badge> Muse drafts from it.</>}
        {b.brandId && !approved && draft && <>Playbook: <Badge variant="secondary">Draft</Badge> Drafts are marked as coming from an unapproved playbook until it is approved.</>}
        {b.brandId && !approved && !draft && <>No playbook for this brand yet. Ask an admin to seed drafts, or write one in Brand playbooks.</>}
      </div>
      <div className="overflow-x-auto rounded-2xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow>{["Task", "Brand", "Owner", "Status", "Review", "Playbook"].map((h) => <TableHead key={h}>{h}</TableHead>)}</TableRow>
          </TableHeader>
          <TableBody>
            {tasks.map((t) => (
              <TableRow key={t.id}>
                <TableCell className="font-medium"><Link to="/muse-task/$id" params={{ id: t.id }} className="underline-offset-2 hover:underline">{t.title}</Link></TableCell>
                <TableCell className="text-sm">{b.brands.find((x) => x.id === t.brand_id)?.name ?? ""}</TableCell>
                <TableCell className="text-sm">{nameOf(t.owner_id)}</TableCell>
                <TableCell className="text-sm">{t.status}</TableCell>
                <TableCell><Badge variant="secondary">{REVIEW[t.review_status ?? "none"]}</Badge></TableCell>
                <TableCell className="text-sm">{t.playbook_status === "draft" ? "Draft playbook" : t.playbook_status === "approved" ? "Approved" : "—"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {!isLoading && tasks.length === 0 && <p className="p-6 text-sm text-muted-foreground">No email tasks for this brand yet.</p>}
      </div>
    </div>
  );
}

function NewTask({ brandId }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ title: "", description: "", owner_id: "" });
  const save = useAction(createEmailTask, {
    keys: ["muse-tasks"],
    success: "Task assigned",
    onDone: () => { setOpen(false); setF({ title: "", description: "", owner_id: "" }); },
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button disabled={!brandId}>New email task</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Assign an email task</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <Input placeholder="Task (e.g. Reply to sellers asking about the estimate)" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} maxLength={200} />
          <Textarea placeholder="What the email should do, who it goes to, anything Muse should know" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} rows={4} maxLength={2000} />
          <OwnerSelect value={f.owner_id} onChange={(v) => setF({ ...f, owner_id: v })} />
        </div>
        <DialogFooter>
          <Button disabled={!f.title.trim() || save.isPending} onClick={() => save.mutate({ brand_id: brandId, title: f.title, description: f.description || undefined, owner_id: f.owner_id || undefined })}>Assign</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SeedButton() {
  const seed = useAction(seedDraftPlaybooks, { keys: ["playbook-status"], success: "Draft playbooks seeded where missing" });
  return <Button variant="outline" onClick={() => seed.mutate({})} disabled={seed.isPending}>Seed draft playbooks</Button>;
}

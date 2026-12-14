import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import OwnerSelect from "@/components/crm/OwnerSelect";
import { saveTask } from "@/lib/fns-misc";
import { useAction } from "@/lib/use-action";

export default function TaskDialog({ brandId, role }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ title: "", description: "", owner_id: "" });
  const save = useAction(saveTask, { keys: ["tasks", "overview"], success: "Task created", onDone: () => { setOpen(false); setF({ title: "", description: "", owner_id: "" }); } });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" variant="outline" disabled={!brandId}>Add task</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>New {role} task</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <Input placeholder="Title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} maxLength={200} />
          <Textarea placeholder="Details and handoff notes" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} maxLength={2000} />
          <OwnerSelect value={f.owner_id} onChange={(v) => setF({ ...f, owner_id: v })} />
        </div>
        <DialogFooter>
          <Button disabled={!f.title.trim() || save.isPending} onClick={() => save.mutate({ brand_id: brandId, agent_role: role, title: f.title, description: f.description || undefined, owner_id: f.owner_id || undefined, status: f.owner_id ? "in_progress" : "open" })}>Create task</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { saveCampaign } from "@/lib/fns-email";
import { useAction } from "@/lib/use-action";

export default function CampaignDialog({ brandId }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: "", list_source: "" });
  const save = useAction(saveCampaign, { keys: ["campaigns"], success: "Draft campaign created", onDone: () => { setOpen(false); setF({ name: "", list_source: "" }); } });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button disabled={!brandId}>New campaign</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>New campaign</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <Input placeholder="Campaign name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={160} />
          <Input placeholder="List source (where the contacts came from)" value={f.list_source} onChange={(e) => setF({ ...f, list_source: e.target.value })} maxLength={300} />
        </div>
        <DialogFooter>
          <Button disabled={!f.name.trim() || save.isPending} onClick={() => save.mutate({ brand_id: brandId, channel: "email", name: f.name, list_source: f.list_source || undefined })}>Create draft</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { addSpend } from "@/lib/fns-misc";
import { useAction } from "@/lib/use-action";

export default function SpendDialog({ brandId }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ channel: "", amount: "", note: "" });
  const save = useAction(addSpend, { keys: ["analytics", "overview"], success: "Spend logged", onDone: () => { setOpen(false); setF({ channel: "", amount: "", note: "" }); } });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant="outline" disabled={!brandId}>Log spend</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Log marketing spend</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <Input placeholder="Channel (matches the source, e.g. instagram)" value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value })} maxLength={60} />
          <Input type="number" min="0" placeholder="Amount (USD)" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
          <Input placeholder="Note (creator fee, ad spend, tool)" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} maxLength={200} />
        </div>
        <DialogFooter>
          <Button disabled={!f.channel.trim() || !(Number(f.amount) > 0) || save.isPending} onClick={() => save.mutate({ brand_id: brandId, channel: f.channel, amount: Number(f.amount), spent_on: new Date().toISOString().slice(0, 10), note: f.note || undefined })}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
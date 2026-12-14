import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { createQuote } from "@/lib/fns-pipeline";
import { useAction } from "@/lib/use-action";

export default function NewQuoteDialog({ brandId }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ contact_name: "", contact_email: "", watch_reference: "" });
  const save = useAction(createQuote, { keys: ["quotes", "overview"], success: "Quote created", onDone: () => { setOpen(false); setF({ contact_name: "", contact_email: "", watch_reference: "" }); } });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button disabled={!brandId}>New quote</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>New seller quote</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <Input placeholder="Seller name" value={f.contact_name} onChange={set("contact_name")} maxLength={120} />
          <Input type="email" placeholder="Seller email" value={f.contact_email} onChange={set("contact_email")} maxLength={200} />
          <Input placeholder="Watch / reference (e.g. Rolex Submariner 126610LN)" value={f.watch_reference} onChange={set("watch_reference")} maxLength={160} />
        </div>
        <DialogFooter>
          <Button disabled={save.isPending || !f.contact_name || !f.contact_email || !f.watch_reference} onClick={() => save.mutate({ ...f, brand_id: brandId })}>Create quote</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
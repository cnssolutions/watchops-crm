import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { saveAsset } from "@/lib/fns-studio";
import { useAction } from "@/lib/use-action";
import OwnerSelect from "@/components/crm/OwnerSelect";

export default function NewAssetDialog({ brandId, onCreated }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: "", type: "video", brief: "", editor_id: "" });
  const save = useAction(saveAsset, {
    keys: ["studio"],
    success: "Asset created",
    onDone: (rec) => {
      setOpen(false);
      setF({ name: "", type: "video", brief: "", editor_id: "" });
      onCreated?.(rec);
    },
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button disabled={!brandId}>New asset</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>New asset</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <Input placeholder="Working title (e.g. Vintage Submariner unboxing)" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={160} />
          <Select value={f.type} onValueChange={(v) => setF({ ...f, type: v })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="video">Video</SelectItem>
              <SelectItem value="image">Photo</SelectItem>
              <SelectItem value="carousel">Carousel</SelectItem>
              <SelectItem value="doc">Document</SelectItem>
            </SelectContent>
          </Select>
          <Textarea placeholder="Brief: what it is for, the angle, and the call to action" value={f.brief} onChange={(e) => setF({ ...f, brief: e.target.value })} rows={4} maxLength={4000} />
          <OwnerSelect value={f.editor_id} onChange={(v) => setF({ ...f, editor_id: v })} />
        </div>
        <DialogFooter>
          <Button disabled={!f.name.trim() || save.isPending} onClick={() => save.mutate({ brand_id: brandId, name: f.name, type: f.type, brief: f.brief || undefined, editor_id: f.editor_id || undefined })}>Create asset</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

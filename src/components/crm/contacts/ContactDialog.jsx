import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { CONSENT, SEGMENTS, humanize } from "@/lib/crm-constants";
import { saveContact } from "@/lib/fns-contacts";
import { useAction } from "@/lib/use-action";

const blank = { name: "", email: "", phone: "", region: "", notes: "", consent_status: "unknown", buyer_segment: "", relationships: {} };

export default function ContactDialog({ open, contact, brands, defaultBrandId, onClose }) {
  const [f, setF] = useState(blank);
  useEffect(() => {
    const rels = Object.fromEntries((contact?.brand_relationships ?? (defaultBrandId ? [{ brand_id: defaultBrandId, relationship_type: "buyer", marketing_enrolled: false }] : [])).map((r) => [r.brand_id, r]));
    setF(contact ? { ...blank, ...contact, buyer_segment: contact.buyer_segment ?? "", relationships: rels } : { ...blank, relationships: rels });
  }, [contact, open, defaultBrandId]);
  const save = useAction(saveContact, { keys: ["contacts", "companies"], success: "Contact saved", onDone: onClose });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const toggleBrand = (id, on) => {
    const next = { ...f.relationships };
    if (on) next[id] = { brand_id: id, relationship_type: "buyer", marketing_enrolled: false };
    else delete next[id];
    setF({ ...f, relationships: next });
  };
  const rels = Object.values(f.relationships);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{contact ? "Edit contact" : "New contact"}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <Input placeholder="Name" value={f.name} onChange={set("name")} maxLength={120} />
          <Input type="email" placeholder="Email" value={f.email} onChange={set("email")} maxLength={200} />
          <div className="grid grid-cols-2 gap-2">
            <Input placeholder="Phone" value={f.phone ?? ""} onChange={set("phone")} maxLength={40} />
            <Input placeholder="City / region" value={f.region ?? ""} onChange={set("region")} maxLength={120} />
          </div>
          <Select value={f.consent_status} onValueChange={(v) => setF({ ...f, consent_status: v })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{CONSENT.map((c) => <SelectItem key={c} value={c}>Consent: {humanize(c)}</SelectItem>)}</SelectContent>
          </Select>
          <Select value={f.buyer_segment || "none"} onValueChange={(v) => setF({ ...f, buyer_segment: v === "none" ? "" : v })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="none">No buyer segment</SelectItem>
              {SEGMENTS.map((s) => <SelectItem key={s.key} value={s.key}>{s.label}</SelectItem>)}
            </SelectContent>
          </Select>
          <div className="space-y-2 rounded-xl border p-3">
            <div className="text-sm font-medium">Brand relationships</div>
            {brands.map((br) => {
              const r = f.relationships[br.id];
              return (
                <div key={br.id} className="flex flex-wrap items-center gap-2 text-sm">
                  <Switch checked={!!r} onCheckedChange={(on) => toggleBrand(br.id, on)} />
                  <span className="w-40">{br.name}</span>
                  {r && (
                    <>
                      <Select value={r.relationship_type} onValueChange={(v) => setF({ ...f, relationships: { ...f.relationships, [br.id]: { ...r, relationship_type: v, marketing_enrolled: v === "seller" ? false : r.marketing_enrolled } } })}>
                        <SelectTrigger className="h-8 w-28"><SelectValue /></SelectTrigger>
                        <SelectContent><SelectItem value="buyer">Buyer</SelectItem><SelectItem value="seller">Seller</SelectItem><SelectItem value="partner">Partner</SelectItem></SelectContent>
                      </Select>
                      <label className="flex items-center gap-1 text-xs">
                        <Switch disabled={r.relationship_type === "seller" || f.consent_status === "opted_out"} checked={r.marketing_enrolled} onCheckedChange={(on) => setF({ ...f, relationships: { ...f.relationships, [br.id]: { ...r, marketing_enrolled: on } } })} />
                        Marketing
                      </label>
                    </>
                  )}
                </div>
              );
            })}
            <p className="text-xs text-muted-foreground">Sellers are never enrolled in marketing. Each brand is enrolled separately.</p>
          </div>
          <Textarea placeholder="Relationship notes" value={f.notes ?? ""} onChange={set("notes")} maxLength={2000} />
        </div>
        <DialogFooter>
          <Button
            disabled={save.isPending || !f.name.trim() || !f.email.trim() || rels.length === 0}
            onClick={() => save.mutate({ id: contact?.id, name: f.name, email: f.email, phone: f.phone || undefined, region: f.region || undefined, notes: f.notes || undefined, consent_status: f.consent_status, buyer_segment: f.buyer_segment || undefined, source: f.source || undefined, company_id: f.company_id || undefined, brand_relationships: rels })}
          >
            Save contact
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
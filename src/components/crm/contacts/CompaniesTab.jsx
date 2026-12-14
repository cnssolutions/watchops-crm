import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import ConfirmDelete from "@/components/crm/ConfirmDelete";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/lib/AuthContext";
import { useBrand } from "@/lib/brand-context";
import { COMPANY_TYPES, humanize } from "@/lib/crm-constants";
import { can } from "@/lib/permissions";
import { saveCompany } from "@/lib/fns-contacts";
import { useAction } from "@/lib/use-action";

function CompanyContacts({ company, onClose }) {
  const { data = [] } = useQuery({ queryKey: ["contacts", "company", company.id], queryFn: async () => (await base44.entities.Contact.filter({ company_id: company.id }, { limit: 100 })).items });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{company.name}</DialogTitle></DialogHeader>
        <p className="text-sm text-muted-foreground">{humanize(company.type)} · {company.location || "No location"}</p>
        <ul className="divide-y text-sm">{data.map((c) => <li key={c.id} className="py-2">{c.name} <span className="text-muted-foreground">{c.email}</span></li>)}</ul>
        {data.length === 0 && <p className="text-sm text-muted-foreground">No linked contacts.</p>}
      </DialogContent>
    </Dialog>
  );
}

export default function CompaniesTab() {
  const b = useBrand();
  const { user } = useAuth();
  const [viewing, setViewing] = useState(null);
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ name: "", type: "other", location: "" });
  const { data = [] } = useQuery({
    queryKey: ["companies", b.brandId],
    enabled: !b.isLoading,
    queryFn: async () => (await base44.entities.Company.filter(b.brandId ? { brand_ids: b.brandId } : {}, { sort: "name", limit: 200 })).items,
  });
  const save = useAction(saveCompany, { keys: ["companies"], success: "Company saved", onDone: () => { setAdding(false); setF({ name: "", type: "other", location: "" }); } });
  return (
    <div className="space-y-4">
      {can(user, "contacts") && <div className="text-right"><Button disabled={!b.brandId} onClick={() => setAdding(true)}>New company</Button></div>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {data.map((c) => (
          <div key={c.id} className="rounded-2xl border bg-card p-4">
            <button className="text-left font-semibold hover:underline" onClick={() => setViewing(c)}>{c.name}</button>
            <div className="mt-1 flex items-center gap-2 text-sm text-muted-foreground"><Badge variant="secondary">{humanize(c.type)}</Badge>{c.location}</div>
            {can(user, "contacts") && <div className="mt-2 text-right"><ConfirmDelete entity="Company" id={c.id} label={c.name} keys={["companies"]} /></div>}
          </div>
        ))}
      </div>
      {data.length === 0 && <p className="text-sm text-muted-foreground">No companies for this brand.</p>}
      {viewing && <CompanyContacts company={viewing} onClose={() => setViewing(null)} />}
      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent>
          <DialogHeader><DialogTitle>New company</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <Input placeholder="Company name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={160} />
            <Select value={f.type} onValueChange={(v) => setF({ ...f, type: v })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{COMPANY_TYPES.map((t) => <SelectItem key={t} value={t}>{humanize(t)}</SelectItem>)}</SelectContent>
            </Select>
            <Input placeholder="Location" value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} maxLength={160} />
          </div>
          <DialogFooter><Button disabled={!f.name.trim() || save.isPending} onClick={() => save.mutate({ ...f, location: f.location || undefined, brand_ids: [b.brandId] })}>Save company</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
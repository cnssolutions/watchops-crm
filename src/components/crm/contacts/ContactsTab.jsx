import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import ConfirmDelete from "@/components/crm/ConfirmDelete";
import ContactDialog from "@/components/crm/contacts/ContactDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAuth } from "@/lib/AuthContext";
import { useBrand } from "@/lib/brand-context";
import { CONSENT, SEGMENTS, humanize } from "@/lib/crm-constants";
import { can } from "@/lib/permissions";

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export default function ContactsTab() {
  const b = useBrand();
  const { user } = useAuth();
  const [q, setQ] = useState("");
  const [consent, setConsent] = useState("all");
  const [segment, setSegment] = useState("all");
  const [editing, setEditing] = useState(null);
  const [open, setOpen] = useState(false);
  const { data = [], isLoading } = useQuery({
    queryKey: ["contacts", b.brandId, q, consent, segment],
    enabled: !b.isLoading,
    queryFn: async () => {
      const query = {};
      if (b.brandId) query["brand_relationships.brand_id"] = b.brandId;
      if (consent !== "all") query.consent_status = consent;
      if (segment !== "all") query.buyer_segment = segment;
      if (q.trim()) query.$or = ["name", "email", "region"].map((k) => ({ [k]: { $regex: esc(q.trim()), $options: "i" } }));
      return (await base44.entities.Contact.filter(query, { sort: "-created_date", limit: 100 })).items;
    },
  });
  const brandName = (id) => b.brands.find((x) => x.id === id)?.name ?? "Brand";
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Input className="max-w-xs bg-white" placeholder="Search name, email or region" value={q} onChange={(e) => setQ(e.target.value)} />
        <Select value={consent} onValueChange={setConsent}>
          <SelectTrigger className="w-40 bg-white"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">Any consent</SelectItem>{CONSENT.map((c) => <SelectItem key={c} value={c}>{humanize(c)}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={segment} onValueChange={setSegment}>
          <SelectTrigger className="w-44 bg-white"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">Any buyer segment</SelectItem>{SEGMENTS.map((s) => <SelectItem key={s.key} value={s.key}>{s.label}</SelectItem>)}</SelectContent>
        </Select>
        {can(user, "contacts") && <Button className="ml-auto" onClick={() => { setEditing(null); setOpen(true); }}>New contact</Button>}
      </div>
      <p className="text-xs text-muted-foreground">Filtered by the brand relationship selected in the header.</p>
      <div className="overflow-x-auto rounded-2xl border bg-card">
        <Table>
          <TableHeader><TableRow>{["Name", "Email", "Region", "Brand relationships", "Consent", "Status", ""].map((h) => <TableHead key={h}>{h}</TableHead>)}</TableRow></TableHeader>
          <TableBody>
            {data.map((c) => (
              <TableRow key={c.id}>
                <TableCell className="font-medium">{c.name}</TableCell>
                <TableCell className="text-sm">{c.email}</TableCell>
                <TableCell className="text-sm">{c.region || "—"}</TableCell>
                <TableCell className="space-x-1">{(c.brand_relationships ?? []).map((r) => <Badge key={r.brand_id} variant="secondary">{brandName(r.brand_id)}: {r.relationship_type}{r.marketing_enrolled ? " · marketing" : ""}</Badge>)}</TableCell>
                <TableCell className="text-sm">{humanize(c.consent_status)}</TableCell>
                <TableCell>{c.suppression_reason ? <Badge variant="destructive">Suppressed: {c.suppression_reason}</Badge> : c.reply_status === "replied" ? <Badge>Replied</Badge> : "—"}</TableCell>
                <TableCell className="whitespace-nowrap text-right">
                  {can(user, "contacts") && <Button size="sm" variant="ghost" onClick={() => { setEditing(c); setOpen(true); }}>Edit</Button>}
                  {can(user, "contacts") && <ConfirmDelete entity="Contact" id={c.id} label={c.name} keys={["contacts"]} />}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {!isLoading && data.length === 0 && <p className="p-6 text-sm text-muted-foreground">No contacts match.</p>}
      </div>
      <ContactDialog open={open} contact={editing} brands={b.brands} defaultBrandId={b.brandId} onClose={() => setOpen(false)} />
    </div>
  );
}
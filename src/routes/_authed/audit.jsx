import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { base44 } from "@/api/base44Client";
import PageHeader from "@/components/crm/PageHeader";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";

export const Route = createFileRoute("/_authed/audit")({
  head: () => ({ meta: [{ title: "Audit Log · Marketing CRM" }] }),
  component: Audit,
});

const TYPES = ["Contact", "Company", "SellerQuote", "Offer", "Watch", "Campaign", "ContentPost", "AgentTask", "Send", "CrmEvent", "User"];

function Audit() {
  const [type, setType] = useState("all");
  const { data = [], error } = useQuery({
    queryKey: ["audit", type],
    retry: false,
    queryFn: async () => (await base44.entities.AuditLog.filter(type === "all" ? {} : { record_type: type }, { sort: "-timestamp", limit: 100 })).items,
  });
  return (
    <div>
      <PageHeader title="Audit Log" subtitle="Every create, update, approval and delete, with who did it. Admins only.">
        <Select value={type} onValueChange={setType}>
          <SelectTrigger className="h-9 w-44 bg-white"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">All records</SelectItem>{TYPES.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
        </Select>
      </PageHeader>
      {error && <p className="text-sm text-destructive">Only admins can view the audit log.</p>}
      <div className="overflow-x-auto rounded-2xl border bg-card">
        <Table>
          <TableHeader><TableRow>{["When", "Actor", "Action", "Record"].map((h) => <TableHead key={h}>{h}</TableHead>)}</TableRow></TableHeader>
          <TableBody>
            {data.map((a) => (
              <TableRow key={a.id}>
                <TableCell className="whitespace-nowrap text-sm">{new Date(a.timestamp).toLocaleString("en-US")}</TableCell>
                <TableCell className="text-sm">{a.actor_label || a.actor_id} <Badge variant="secondary">{a.actor_type}</Badge></TableCell>
                <TableCell className="text-sm">{a.action}</TableCell>
                <TableCell className="font-mono text-xs">{a.record_type} {a.record_id?.slice(-8)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {!error && data.length === 0 && <p className="p-6 text-sm text-muted-foreground">No entries yet.</p>}
      </div>
    </div>
  );
}
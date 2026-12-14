import { useQuery } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/lib/AuthContext";
import { useBrand } from "@/lib/brand-context";
import { humanize } from "@/lib/crm-constants";
import { roleOf } from "@/lib/permissions";
import { setSuppression } from "@/lib/fns-contacts";
import { useAction } from "@/lib/use-action";

export default function SuppressionTab() {
  const b = useBrand();
  const { user } = useAuth();
  const { data = [] } = useQuery({
    queryKey: ["contacts", "suppressed", b.brandId],
    enabled: !b.isLoading,
    queryFn: async () => {
      const q = { suppression_reason: { $nin: ["", null] } };
      if (b.brandId) q["brand_relationships.brand_id"] = b.brandId;
      return (await base44.entities.Contact.filter(q, { sort: "-updated_date", limit: 200 })).items;
    },
  });
  const lift = useAction(setSuppression, { keys: ["contacts"], success: "Suppression lifted and logged" });
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">Suppressed contacts are blocked from every send. Bounces and complaints are permanent. Only an admin can lift a manual or opt-out suppression.</p>
      <div className="overflow-x-auto rounded-2xl border bg-card">
        <Table>
          <TableHeader><TableRow>{["Contact", "Email", "Reason", ""].map((h) => <TableHead key={h}>{h}</TableHead>)}</TableRow></TableHeader>
          <TableBody>
            {data.map((c) => (
              <TableRow key={c.id}>
                <TableCell className="font-medium">{c.name}</TableCell>
                <TableCell>{c.email}</TableCell>
                <TableCell><Badge variant="destructive">{humanize(c.suppression_reason)}</Badge></TableCell>
                <TableCell className="text-right">
                  {roleOf(user) === "Admin" && !["bounced", "complained"].includes(c.suppression_reason) && <Button size="sm" variant="outline" onClick={() => lift.mutate({ id: c.id, suppressed: false })}>Lift</Button>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {data.length === 0 && <p className="p-6 text-sm text-muted-foreground">No suppressed contacts.</p>}
      </div>
    </div>
  );
}
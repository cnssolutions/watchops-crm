import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { base44 } from "@/api/base44Client";
import PageHeader from "@/components/crm/PageHeader";
import NewAssetDialog from "@/components/crm/studio/NewAssetDialog";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAuth } from "@/lib/AuthContext";
import { useBrand, withBrand } from "@/lib/brand-context";
import { assetLabel, humanize } from "@/lib/crm-constants";
import { can } from "@/lib/permissions";
import { useStaff } from "@/lib/use-staff";

export const Route = createFileRoute("/_authed/studio")({
  head: () => ({ meta: [{ title: "Content Studio · Marketing CRM" }] }),
  component: StudioPage,
});

function StudioPage() {
  const b = useBrand();
  const { user } = useAuth();
  const { nameOf } = useStaff();
  const navigate = useNavigate();
  const { data: assets = [], isLoading } = useQuery({
    queryKey: ["studio", b.brandId],
    enabled: !b.isLoading,
    queryFn: async () => (await base44.entities.ContentAsset.filter(withBrand(b), { sort: "-created_date", limit: 200 })).items,
  });
  const brandName = (id) => b.brands.find((x) => x.id === id)?.name ?? "";
  return (
    <div className="space-y-6">
      <PageHeader title="Content Studio" subtitle="Raw footage, briefs, editing revisions and finished exports. Muse drafts the copy; a person approves each asset before it can be scheduled.">
        {can(user, "content") && <NewAssetDialog brandId={b.brandId} onCreated={(rec) => navigate({ to: "/studio-asset/$id", params: { id: rec.id } })} />}
      </PageHeader>
      {b.isAll && <p className="text-xs text-muted-foreground">Select a single brand to create assets.</p>}
      <div className="overflow-x-auto rounded-2xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              {["Asset", "Brand", "Type", "Editor", "Status", "Files"].map((h) => <TableHead key={h}>{h}</TableHead>)}
            </TableRow>
          </TableHeader>
          <TableBody>
            {assets.map((a) => (
              <TableRow key={a.id}>
                <TableCell className="font-medium">
                  <Link to="/studio-asset/$id" params={{ id: a.id }} className="underline-offset-2 hover:underline">{a.name}</Link>
                </TableCell>
                <TableCell className="text-sm">{brandName(a.brand_id)}</TableCell>
                <TableCell className="text-sm">{humanize(a.type)}</TableCell>
                <TableCell className="text-sm">{nameOf(a.editor_id)}</TableCell>
                <TableCell><Badge variant="secondary">{assetLabel(a.status)}</Badge></TableCell>
                <TableCell className="text-sm tabular-nums">{(a.raw_files ?? []).length} raw · {(a.revisions ?? []).length} rev · {(a.finals ?? []).length} final</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {!isLoading && assets.length === 0 && <p className="p-6 text-sm text-muted-foreground">No assets for this brand yet. Start with a watch video and a brief.</p>}
      </div>
    </div>
  );
}

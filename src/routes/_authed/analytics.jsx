import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { base44 } from "@/api/base44Client";
import PageHeader from "@/components/crm/PageHeader";
import SpendDialog from "@/components/crm/analytics/SpendDialog";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAuth } from "@/lib/AuthContext";
import { useBrand, withBrand } from "@/lib/brand-context";
import { can } from "@/lib/permissions";

export const Route = createFileRoute("/_authed/analytics")({
  head: () => ({ meta: [{ title: "Analytics · Marketing CRM" }] }),
  component: Analytics,
});

const DIRECT = "Direct / unattributed";
const norm = (v) => (!v || String(v).toLowerCase() === "direct" ? DIRECT : String(v).toLowerCase());
const tally = (rows, key = "count") => rows.reduce((m, r) => ({ ...m, [norm(r.k)]: (m[norm(r.k)] ?? 0) + (r[key] ?? 0) }), {});

function Analytics() {
  const b = useBrand();
  const { user } = useAuth();
  const { data } = useQuery({
    queryKey: ["analytics", b.brandId],
    enabled: !b.isLoading,
    queryFn: async () => {
      const E = base44.entities;
      const agg = async (field, extra = {}) => ((await E.SellerQuote.aggregate({ query: withBrand(b, extra), groupBy: field })).rows ?? []).map((r) => ({ k: r[field], count: r.count }));
      const [last, lastAcq, first, firstAcq, spend] = await Promise.all([
        agg("last_non_direct_source"),
        agg("last_non_direct_source", { status: "watch_acquired" }),
        agg("first_touch_source"),
        agg("first_touch_source", { status: "watch_acquired" }),
        E.SpendEntry.aggregate({ query: withBrand(b), groupBy: "channel", sum: ["amount"] }),
      ]);
      const spendBy = tally((spend.rows ?? []).map((r) => ({ k: r.channel, count: r.sum_amount })));
      return { last: tally(last), lastAcq: tally(lastAcq), first: tally(first), firstAcq: tally(firstAcq), spendBy };
    },
  });
  const channels = [...new Set([...Object.keys(data?.last ?? {}), ...Object.keys(data?.spendBy ?? {})])].sort((a, c) => (a === DIRECT ? 1 : c === DIRECT ? -1 : a.localeCompare(c)));
  if (data && !channels.includes(DIRECT)) channels.push(DIRECT);
  const attrSources = [...new Set([...Object.keys(data?.first ?? {}), ...Object.keys(data?.last ?? {})])];
  return (
    <div className="space-y-6">
      <PageHeader title="Analytics" subtitle="Channel results tied to acquired watches. Quote and acquisition counts are live; reach and site visits arrive with the website analytics connection.">
        <Badge className="bg-accent text-accent-foreground hover:bg-accent">Live data</Badge>
        {can(user, "spend") && <SpendDialog brandId={b.brandId} />}
      </PageHeader>
      {b.brand?.slug === "corsa" && <p className="rounded-xl bg-accent/60 p-3 text-sm">Corsa buyer inquiries, sales and margin views arrive in a later phase. This page shows seller acquisition.</p>}
      <section className="overflow-x-auto rounded-2xl border bg-card">
        <Table>
          <TableHeader><TableRow>{["Channel", "Reach", "Site visits", "Quote requests", "Acquired", "Spend", "Cost / acquisition"].map((h) => <TableHead key={h}>{h}</TableHead>)}</TableRow></TableHeader>
          <TableBody>
            {channels.map((ch) => {
              const acq = data.lastAcq[ch] ?? 0;
              const sp = data.spendBy[ch] ?? 0;
              return (
                <TableRow key={ch}>
                  <TableCell className="font-medium capitalize">{ch}</TableCell>
                  <TableCell className="text-muted-foreground">—</TableCell>
                  <TableCell className="text-muted-foreground">—</TableCell>
                  <TableCell>{data.last[ch] ?? 0}</TableCell>
                  <TableCell>{acq}</TableCell>
                  <TableCell>{sp ? `$${sp.toLocaleString("en-US")}` : "—"}</TableCell>
                  <TableCell>{sp && acq ? `$${Math.round(sp / acq).toLocaleString("en-US")}` : "—"}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </section>
      <section className="rounded-2xl border bg-card p-5">
        <h2 className="text-lg font-semibold">Attribution</h2>
        <p className="mb-3 text-sm text-muted-foreground">First touch and last non-direct touch per quote. Unknown or direct traffic is its own row. Email opens are diagnostic only and never counted as attribution.</p>
        <Table>
          <TableHeader><TableRow>{["Source", "First touch quotes", "First touch acquired", "Last non-direct quotes", "Last non-direct acquired"].map((h) => <TableHead key={h}>{h}</TableHead>)}</TableRow></TableHeader>
          <TableBody>
            {[...attrSources, ...(attrSources.includes(DIRECT) ? [] : [DIRECT])].map((s) => (
              <TableRow key={s}>
                <TableCell className="font-medium capitalize">{s}</TableCell>
                <TableCell>{data?.first[s] ?? 0}</TableCell>
                <TableCell>{data?.firstAcq[s] ?? 0}</TableCell>
                <TableCell>{data?.last[s] ?? 0}</TableCell>
                <TableCell>{data?.lastAcq[s] ?? 0}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>
    </div>
  );
}
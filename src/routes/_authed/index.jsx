import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import PageHeader from "@/components/crm/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useBrand } from "@/lib/brand-context";
import { useOverview } from "@/components/crm/overview/OverviewData";

export const Route = createFileRoute("/_authed/")({
  head: () => ({ meta: [{ title: "Overview · Marketing CRM" }] }),
  component: Overview,
});

const money = (n) => (n == null ? "—" : `$${Math.round(n).toLocaleString("en-US")}`);

function Stat({ label, value }) {
  return (
    <div className="rounded-2xl bg-secondary p-5">
      <div className="text-sm font-medium text-muted-foreground">{label}</div>
      <div className="mt-2 text-4xl font-bold">{value}</div>
    </div>
  );
}

function Overview() {
  const b = useBrand();
  const [days, setDays] = useState("30");
  const { data, isLoading } = useOverview(b, Number(days));
  const max = Math.max(1, ...(data?.funnel ?? []).map((f) => f.value));
  return (
    <div>
      <PageHeader title="Overview" subtitle={`${b.isAll ? "All brands" : b.brand?.name ?? ""}. Figures are calculated from the CRM's records.`}>
        <Badge className="bg-accent text-accent-foreground hover:bg-accent">Live data</Badge>
        <Select value={days} onValueChange={setDays}>
          <SelectTrigger className="h-9 w-36 bg-white"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="7">Last 7 days</SelectItem>
            <SelectItem value="30">Last 30 days</SelectItem>
            <SelectItem value="90">Last 90 days</SelectItem>
          </SelectContent>
        </Select>
      </PageHeader>
      {b.brand?.slug === "corsa" && (
        <p className="mb-4 rounded-xl bg-accent/60 p-3 text-sm">Seller quote metrics come from The Watch Offer. Corsa buyer metrics arrive in a later phase; the attention list below is live for Corsa.</p>
      )}
      {isLoading || !data ? (
        <Skeleton className="h-64 w-full rounded-2xl" />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label="Quote requests" value={data.funnel[0].value} />
            <Stat label="Offers sent" value={data.funnel[2].value} />
            <Stat label="Watches acquired" value={data.acquired} />
            <Stat label="Cost per acquisition" value={money(data.cpa)} />
          </div>
          {data.cpa == null && <p className="mt-2 text-xs text-muted-foreground">Cost per acquisition needs logged spend (Analytics) and at least one acquired watch.</p>}
          <div className="mt-6 grid gap-4 lg:grid-cols-[2fr_1fr]">
            <section className="rounded-2xl border bg-card p-6">
              <h2 className="text-lg font-semibold">Seller funnel</h2>
              <div className="mt-4 space-y-3">
                {data.funnel.map((f) => (
                  <div key={f.label} className="grid grid-cols-[130px_1fr_40px] items-center gap-3 text-sm">
                    <span>{f.label}</span>
                    <div className="h-3 rounded-full bg-muted"><div className="h-3 rounded-full bg-primary/60" style={{ width: `${(f.value / max) * 100}%` }} /></div>
                    <span className="text-right font-semibold">{f.value}</span>
                  </div>
                ))}
              </div>
            </section>
            <section className="rounded-2xl border bg-card p-6">
              <h2 className="text-lg font-semibold">Needs attention</h2>
              <ul className="mt-4 divide-y text-sm">
                <li className="py-3"><b>{data.replies} positive replies</b><div className="text-muted-foreground">Need an owner in sourcing</div></li>
                <li className="py-3"><b>{data.review} posts awaiting review</b><div className="text-muted-foreground">Approve or return with notes</div></li>
                <li className="py-3"><b>{data.accepted} accepted offers awaiting intake</b><div className="text-muted-foreground">Check shipment or inspection status</div></li>
              </ul>
            </section>
          </div>
          <section className="mt-6 rounded-2xl bg-accent/50 p-5 text-sm">
            <b className="text-primary">Brand rules.</b> Each brand has its own audiences, senders, assets, permissions and reports. A shared contact can hold a separate relationship with each brand. A seller inquiry never enrolls anyone in Corsa marketing.
          </section>
        </>
      )}
    </div>
  );
}
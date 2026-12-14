import { useQuery } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { Badge } from "@/components/ui/badge";
import { useBrand, withBrand } from "@/lib/brand-context";

export default function SenderHealthCard() {
  const b = useBrand();
  const { data = [], isLoading } = useQuery({
    queryKey: ["sender-health", b.brandId],
    enabled: !b.isLoading,
    queryFn: async () => (await base44.entities.SenderHealth.filter(withBrand(b), { sort: "sender", limit: 50 })).items,
  });
  return (
    <section className="rounded-2xl border bg-card p-5">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-lg font-semibold">Sender health</h2>
        <Badge variant="secondary">Read-only, from the worker</Badge>
      </div>
      {!isLoading && data.length === 0 ? (
        <p className="text-sm text-muted-foreground">Not connected. Sender health appears here once the worker reports it.</p>
      ) : (
        <ul className="divide-y text-sm">
          {data.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="font-medium">{s.sender}</span>
              <span className="text-muted-foreground">Bounce {(s.bounce_rate ?? 0).toFixed(2)}% · Complaints {(s.complaint_rate ?? 0).toFixed(2)}%</span>
              <Badge variant={s.status === "healthy" ? "default" : "destructive"}>{s.status}</Badge>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
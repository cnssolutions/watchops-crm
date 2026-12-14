import { useQuery } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { QUOTE_RANK } from "@/lib/crm-constants";
import { withBrand } from "@/lib/brand-context";

const FUNNEL = [
  ["Quote requests", 0],
  ["Estimate shown", 1],
  ["Offers sent", 2],
  ["Accepted", 3],
  ["Watches acquired", 5],
];

export function useOverview(b, days) {
  return useQuery({
    queryKey: ["overview", b.brandId, days],
    enabled: !b.isLoading,
    queryFn: async () => {
      const E = base44.entities;
      const since = new Date(Date.now() - days * 864e5).toISOString();
      const [byStatus, spend, replies, review, accepted] = await Promise.all([
        E.SellerQuote.aggregate({ query: withBrand(b, { created_date: { $gte: since } }), groupBy: "status" }),
        E.SpendEntry.aggregate({ query: withBrand(b, { spent_on: { $gte: since.slice(0, 10) } }), groupBy: "brand_id", sum: ["amount"] }),
        E.AgentTask.count(withBrand(b, { kind: "positive_reply", status: "open" })),
        E.ContentPost.count(withBrand(b, { status: "in_review" })),
        E.SellerQuote.count(withBrand(b, { status: "offer_accepted" })),
      ]);
      const counts = Object.fromEntries((byStatus.rows ?? []).map((r) => [r.status, r.count]));
      const reached = (rank) => Object.entries(counts).reduce((n, [s, c]) => n + (QUOTE_RANK[s] >= rank ? c : 0), 0);
      const funnel = FUNNEL.map(([label, rank]) => ({ label, value: rank === 0 ? Object.values(counts).reduce((a, c) => a + c, 0) : reached(rank) }));
      const totalSpend = (spend.rows ?? []).reduce((n, r) => n + (r.sum_amount ?? 0), 0);
      const acquired = counts.watch_acquired ?? 0;
      return { funnel, acquired, spend: totalSpend, cpa: acquired > 0 && totalSpend > 0 ? totalSpend / acquired : null, replies, review, accepted };
    },
  });
}
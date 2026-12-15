import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { base44 } from "@/api/base44Client";
import PageHeader from "@/components/crm/PageHeader";
import PostCard from "@/components/crm/calendar/PostCard";
import PostDialog from "@/components/crm/calendar/PostDialog";
import ScheduleFromAssetDialog from "@/components/crm/calendar/ScheduleFromAssetDialog";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/AuthContext";
import { useBrand, withBrand } from "@/lib/brand-context";
import { can } from "@/lib/permissions";
import { useStaff } from "@/lib/use-staff";

export const Route = createFileRoute("/_authed/calendar")({
  head: () => ({ meta: [{ title: "Publishing Calendar · Marketing CRM" }] }),
  component: CalendarPage,
});

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function mondayOf(offset) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + offset * 7);
  return d;
}

function CalendarPage() {
  const b = useBrand();
  const { user } = useAuth();
  const { nameOf } = useStaff();
  const [offset, setOffset] = useState(0);
  const [editing, setEditing] = useState(null);
  const [creating, setCreating] = useState(false);
  const start = mondayOf(offset);
  const end = new Date(start.getTime() + 7 * 864e5);
  const { data } = useQuery({
    queryKey: ["posts", b.brandId, start.toISOString()],
    enabled: !b.isLoading,
    queryFn: async () => {
      const E = base44.entities.ContentPost;
      const [week, loose] = await Promise.all([
        E.filter(withBrand(b, { scheduled_at: { $gte: start.toISOString(), $lt: end.toISOString() } }), { sort: "scheduled_at", limit: 200 }),
        E.filter(withBrand(b, { scheduled_at: { $exists: false }, status: { $ne: "published" } }), { sort: "-created_date", limit: 50 }),
      ]);
      return { week: week.items, loose: loose.items };
    },
  });
  const brandName = (id) => b.brands.find((x) => x.id === id)?.name ?? "";
  const canEdit = can(user, "content");
  const card = (p) => <PostCard key={p.id} post={p} brandName={brandName(p.brand_id)} ownerName={nameOf(p.owner_id)} onOpen={() => setEditing(p)} />;
  return (
    <div>
      <PageHeader title="Publishing Calendar" subtitle="Each platform version has its own caption, date and approval. Publishing needs approval from someone other than the author. Record the live link after posting manually.">
        <Button variant="outline" size="icon" onClick={() => setOffset(offset - 1)}><ChevronLeft className="h-4 w-4" /></Button>
        <span className="text-sm font-medium">{start.toLocaleDateString("en-US", { month: "short", day: "numeric" })} to {new Date(end - 864e5).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span>
        <Button variant="outline" size="icon" onClick={() => setOffset(offset + 1)}><ChevronRight className="h-4 w-4" /></Button>
        {canEdit && <ScheduleFromAssetDialog brandId={b.brandId} label="Schedule from asset" />}
        {canEdit && <Button variant="outline" disabled={!b.brandId} onClick={() => setCreating(true)}>New post</Button>}
      </PageHeader>
      {b.isAll && <p className="mb-3 text-xs text-muted-foreground">Select a single brand to create or schedule posts.</p>}
      <div className="grid gap-3 md:grid-cols-7">
        {DAYS.map((d, i) => {
          const day = new Date(start.getTime() + i * 864e5);
          const posts = (data?.week ?? []).filter((p) => new Date(p.scheduled_at).toDateString() === day.toDateString());
          return (
            <div key={d} className="min-h-32 rounded-2xl bg-secondary/70 p-2">
              <div className="mb-2 px-1 text-xs font-semibold uppercase tracking-wide text-primary">{d} <span className="font-normal text-muted-foreground">{day.getDate()}</span></div>
              <div className="space-y-2">{posts.map(card)}</div>
            </div>
          );
        })}
      </div>
      {!!data?.loose.length && (
        <section className="mt-6">
          <h2 className="mb-2 text-sm font-semibold">Unscheduled</h2>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">{data.loose.map(card)}</div>
        </section>
      )}
      <PostDialog open={creating || !!editing} post={editing} brandId={b.brandId} canEdit={canEdit} onClose={() => { setCreating(false); setEditing(null); }} />
    </div>
  );
}
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { base44 } from "@/api/base44Client";
import PageHeader from "@/components/crm/PageHeader";
import TaskDialog from "@/components/crm/agents/TaskDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/AuthContext";
import { useBrand, withBrand } from "@/lib/brand-context";
import { can } from "@/lib/permissions";
import { saveTask } from "@/lib/fns-misc";
import { useAction } from "@/lib/use-action";
import { useStaff } from "@/lib/use-staff";

export const Route = createFileRoute("/_authed/agents")({
  head: () => ({ meta: [{ title: "Muse Agents · Marketing CRM" }] }),
  component: Agents,
});

const ROLES = [
  ["Manager", "Prioritizes the weekly brief and routes work by brand.", "Bundles items for owner review."],
  ["Content Planner", "Drafts hooks, scripts and variants against the content calendar.", "Sends assets and copy to the brand reviewer."],
  ["Email Ops", "Reviews list evidence and drafts sequences. Flags reply and sender-health changes.", "Staff approves lists and sequences. Sourcing owns positive replies."],
  ["Publisher", "Schedules approved content or creates a manual task.", "Logs the post URL and publishing status."],
  ["Analytics", "Reconciles campaign and site data. Recommends the next test by brand.", "Posts the weekly report and supporting numbers."],
];

function Agents() {
  const b = useBrand();
  const { user } = useAuth();
  const { nameOf } = useStaff();
  const { data = [] } = useQuery({
    queryKey: ["tasks", b.brandId],
    enabled: !b.isLoading,
    queryFn: async () => (await base44.entities.AgentTask.filter(withBrand(b, { status: { $ne: "done" } }), { sort: "-created_date", limit: 200 })).items,
  });
  const upd = useAction(saveTask, { keys: ["tasks", "overview"] });
  const canTask = can(user, "tasks");
  return (
    <div>
      <PageHeader title="Muse Agents" subtitle="Every task has an owner. Agents can create tasks and draft content. Staff approve lists, sequences, public posts, offers and payouts." />
      <div className="grid gap-4 lg:grid-cols-2">
        {ROLES.map(([role, does, handoff]) => {
          const tasks = data.filter((t) => t.agent_role === role);
          return (
            <section key={role} className="rounded-2xl border bg-card p-5">
              <div className="flex items-start justify-between gap-2">
                <div><h2 className="text-lg font-semibold">{role}</h2><p className="text-sm text-muted-foreground">{does}</p></div>
                <Badge variant="secondary">{tasks.length} open</Badge>
              </div>
              <p className="mt-2 text-xs"><b>Handoff:</b> {handoff}</p>
              <ul className="mt-3 space-y-2">
                {tasks.map((t) => (
                  <li key={t.id} className="rounded-lg bg-secondary p-2 text-sm">
                    <div className="font-medium">{t.title}</div>
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span>{nameOf(t.owner_id)} · {t.status === "open" ? "Open" : "In progress"}</span>
                      {canTask && (
                        <span className="space-x-1">
                          {!t.owner_id && <Button size="sm" variant="outline" onClick={() => upd.mutate({ id: t.id, brand_id: t.brand_id, agent_role: t.agent_role, title: t.title, owner_id: user.id, status: "in_progress" })}>Take</Button>}
                          <Button size="sm" variant="outline" onClick={() => upd.mutate({ id: t.id, brand_id: t.brand_id, agent_role: t.agent_role, title: t.title, status: "done" })}>Done</Button>
                        </span>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
              {canTask && <div className="mt-3"><TaskDialog brandId={b.brandId} role={role} /></div>}
            </section>
          );
        })}
      </div>
    </div>
  );
}
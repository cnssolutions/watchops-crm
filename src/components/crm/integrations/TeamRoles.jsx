import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useBrand } from "@/lib/brand-context";
import { CRM_ROLES } from "@/lib/crm-constants";
import { assignTeamMember, listTeam } from "@/lib/fns-misc";
import { useAction } from "@/lib/use-action";

export default function TeamRoles() {
  const { brands } = useBrand();
  const list = useServerFn(listTeam);
  const { data = [] } = useQuery({ queryKey: ["team"], queryFn: () => list() });
  const assign = useAction(assignTeamMember, { keys: ["team", "staff"], success: "Access updated and logged" });
  return (
    <section className="rounded-2xl border bg-card p-5">
      <h2 className="text-lg font-semibold">Team roles and brand scope</h2>
      <p className="mb-3 text-sm text-muted-foreground">Admins only. App admins always have full access. Agents get the same scope as their role and every action is logged.</p>
      <ul className="divide-y">
        {data.filter((u) => u.role !== "admin").map((u) => (
          <li key={u.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
            <span className="min-w-48 flex-1">{u.full_name || u.email}<div className="text-xs text-muted-foreground">{u.email}</div></span>
            <Select value={u.crm_role || "none"} onValueChange={(v) => v !== "none" && assign.mutate({ user_id: u.id, crm_role: v, brand_ids: u.brand_ids })}>
              <SelectTrigger className="w-48"><SelectValue placeholder="No role" /></SelectTrigger>
              <SelectContent><SelectItem value="none" disabled>No role</SelectItem>{CRM_ROLES.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent>
            </Select>
            {brands.map((br) => (
              <label key={br.id} className="flex items-center gap-1 text-xs">
                <Switch disabled={!u.crm_role} checked={u.brand_ids.includes(br.id)} onCheckedChange={(on) => assign.mutate({ user_id: u.id, crm_role: u.crm_role, brand_ids: on ? [...u.brand_ids, br.id] : u.brand_ids.filter((x) => x !== br.id) })} />
                {br.name}
              </label>
            ))}
          </li>
        ))}
      </ul>
      {data.filter((u) => u.role !== "admin").length === 0 && <p className="text-sm text-muted-foreground">No other users yet. Invite people from the app dashboard, then assign roles here.</p>}
    </section>
  );
}
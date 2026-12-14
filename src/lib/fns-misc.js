import { z } from "zod";
import { createServerFn } from "@tanstack/react-start";
import { requireUser } from "@/lib/auth-middleware";
import { CRM_ROLES } from "@/lib/crm-constants";
import { secretStatus } from "@/lib/secrets-status.server";
import { assertCan, assertBrand, svc, saveRecord, removeRecord, actorOf, httpError, crmRole, audit } from "@/lib/crm-core.server";

export const saveTask = createServerFn({ method: "POST" }).middleware([requireUser])
  .validator(
    z.object({
      id: z.string().max(64).optional(),
      brand_id: z.string().max(64),
      agent_role: z.enum(["Manager", "Content Planner", "Email Ops", "Publisher", "Analytics"]),
      title: z.string().trim().min(1).max(200),
      description: z.string().max(2000).optional(),
      status: z.enum(["open", "in_progress", "done"]).optional(),
      owner_id: z.string().max(64).optional(),
      linked_record: z.string().max(120).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    assertCan(context.user, "tasks");
    assertBrand(context.user, data.brand_id);
    const { id, ...fields } = data;
    return saveRecord(context, actorOf(context.user), "AgentTask", id, id ? fields : { kind: "general", status: "open", ...fields });
  });

export const addSpend = createServerFn({ method: "POST" }).middleware([requireUser])
  .validator(
    z.object({
      brand_id: z.string().max(64),
      channel: z.string().trim().toLowerCase().min(1).max(60),
      amount: z.number().positive().max(10_000_000),
      spent_on: z.string().max(20),
      note: z.string().max(200).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    assertCan(context.user, "spend");
    assertBrand(context.user, data.brand_id);
    return saveRecord(context, actorOf(context.user), "SpendEntry", null, data);
  });

const DELETABLE = { Contact: "contacts", Company: "contacts", ContentPost: "content", AgentTask: "tasks", Campaign: "campaigns", SpendEntry: "spend" };

// Every destructive action is confirmed in the UI, enforced here, and audited.
export const deleteRecord = createServerFn({ method: "POST" }).middleware([requireUser])
  .validator(z.object({ entity: z.enum(["Contact", "Company", "ContentPost", "AgentTask", "Campaign", "SpendEntry"]), id: z.string().max(64), confirmed: z.literal(true) }))
  .handler(async ({ data, context }) => {
    const { user } = context;
    assertCan(user, DELETABLE[data.entity]);
    const rec = await svc(context).entities[data.entity].get(data.id);
    if (rec.brand_id) assertBrand(user, rec.brand_id);
    if (data.entity === "ContentPost" && rec.status === "published") throw httpError(409, "LOCKED", "Published posts cannot be deleted.");
    if (data.entity === "Campaign" && rec.status === "approved") throw httpError(409, "LOCKED", "Pause or archive an approved campaign instead.");
    await removeRecord(context, actorOf(user), data.entity, data.id);
    return { ok: true };
  });

export const getIntegrationStatus = createServerFn({ method: "GET" }).middleware([requireUser]).handler(async ({ context }) => {
  const s = svc(context);
  const secrets = secretStatus();
  const lastWorker = (await s.entities.AuditLog.filter({ actor_type: "worker" }, { sort: "-timestamp", limit: 1 })).items?.[0];
  const lastSeller = (await s.entities.AuditLog.filter({ actor_type: "seller_form" }, { sort: "-timestamp", limit: 1 })).items?.[0];
  return { secrets, last_worker_activity: lastWorker?.timestamp ?? null, last_seller_event: lastSeller?.timestamp ?? null };
});

// Names for owner pickers and labels: staff with a CRM role (or app admins).
export const listStaff = createServerFn({ method: "GET" }).middleware([requireUser]).handler(async ({ context }) => {
  if (!crmRole(context.user)) throw httpError(403, "FORBIDDEN", "No CRM role assigned.");
  const res = await svc(context).entities.User.list("-created_date", 200);
  return (Array.isArray(res) ? res : res.items)
    .filter((u) => u.role === "admin" || u.crm_role || u.data?.crm_role)
    .map((u) => ({ id: u.id, name: u.full_name || u.email, email: u.email, crm_role: u.role === "admin" ? "Admin" : u.crm_role ?? u.data?.crm_role }));
});

export const listTeam = createServerFn({ method: "GET" }).middleware([requireUser]).handler(async ({ context }) => {
  if (crmRole(context.user) !== "Admin") throw httpError(403, "FORBIDDEN", "Admins only.");
  const users = await svc(context).entities.User.list("-created_date", 200);
  const arr = Array.isArray(users) ? users : users.items;
  return arr.map((u) => ({ id: u.id, email: u.email, full_name: u.full_name, role: u.role, crm_role: u.crm_role ?? u.data?.crm_role ?? "", brand_ids: u.brand_ids ?? u.data?.brand_ids ?? [] }));
});

export const assignTeamMember = createServerFn({ method: "POST" }).middleware([requireUser])
  .validator(z.object({ user_id: z.string().max(64), crm_role: z.enum(CRM_ROLES), brand_ids: z.array(z.string().max(64)).max(2) }))
  .handler(async ({ data, context }) => {
    if (crmRole(context.user) !== "Admin") throw httpError(403, "FORBIDDEN", "Admins only.");
    const s = svc(context);
    const before = await s.entities.User.get(data.user_id);
    await s.entities.User.update(data.user_id, { crm_role: data.crm_role, brand_ids: data.brand_ids });
    await audit(context, actorOf(context.user), {
      action: "update",
      record_type: "User",
      record_id: data.user_id,
      before: { crm_role: before.crm_role, brand_ids: before.brand_ids },
      after: { crm_role: data.crm_role, brand_ids: data.brand_ids },
    });
    return { ok: true };
  });
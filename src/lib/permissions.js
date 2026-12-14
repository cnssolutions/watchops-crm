// UI-only mirror of the server's role checks (the server enforces them).
const AREAS = {
  contacts: ["Admin", "Sourcing", "Marketing", "Email Ops"],
  quotes: ["Admin", "Sourcing"],
  offers: ["Admin", "Sourcing"],
  watches: ["Admin", "Sourcing"],
  content: ["Admin", "Marketing", "Agent"],
  content_approve: ["Admin", "Marketing"],
  campaigns: ["Admin", "Marketing", "Email Ops"],
  campaign_approve: ["Admin", "Email Ops"],
  tasks: ["Admin", "Sourcing", "Marketing", "Email Ops", "Agent"],
  spend: ["Admin", "Marketing"],
};
export const roleOf = (u) => (u?.role === "admin" ? "Admin" : u?.crm_role ?? u?.data?.crm_role ?? null);
export const can = (u, area) => AREAS[area]?.includes(roleOf(u)) ?? false;
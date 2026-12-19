// Stable IDs distinguish Muse accounts from Base44 users.
export function effectiveLanes(account) {
  const lanes = [...(account.lanes ?? [])];
  if (account.role === 'manager' && !lanes.some((lane) => lane.toLowerCase() === 'posting')) lanes.push('posting');
  return lanes;
}
export function commandPeople(users, accounts) {
  return [
    ...users.filter((u) => u.role === 'admin' || u.crm_role || u.data?.crm_role).map((u) => ({ id: u.id, name: u.full_name || (u.role === 'admin' ? 'Admin' : u.email), crm_role: u.role === 'admin' ? 'Admin' : u.crm_role ?? u.data?.crm_role, lanes: [] })),
    ...accounts.filter((a) => !a.revoked).map((a) => ({ id: 'muse:' + a.id, name: a.display_name || a.username, crm_role: a.role, lanes: effectiveLanes(a), activity: { state: a.hq_activity_state && a.hq_activity_state !== 'off_duty' && (!a.session_expires_at || Date.parse(a.session_expires_at) <= Date.now()) ? 'stale' : a.hq_activity_state || null, at: a.hq_activity_at || null, task_id: a.hq_activity_task_id || null } })),
  ];
}
export function personName(people, id, fallback = 'Unassigned') {
  return people.find((p) => p.id === id)?.name || fallback;
}
export function roleDescription(p) {
  if (!p.id.startsWith('muse:')) return p.crm_role === 'Admin' ? 'Administration, final publishing approval' : p.crm_role;
  const name = p.name.toLowerCase();
  const defaults = p.crm_role === 'manager' ? 'Management, posting, reviewing and approvals'
    : p.crm_role === 'creative' ? 'Creative photo and video editing'
    : p.crm_role === 'posting' ? 'Posting and scheduling queue'
    : p.crm_role === 'outreach' && /sara/.test(name) ? 'PSS outreach, marketing and Email Ops'
    : p.crm_role === 'outreach' && /corsa/.test(name) ? 'Corsa + The Watch Offer outreach'
    : p.crm_role === 'outreach' ? 'Outreach and Email Ops (paused)' : p.crm_role;
  return [defaults, ...p.lanes].filter(Boolean).join(' · ');
}

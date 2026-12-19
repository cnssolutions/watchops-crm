// Campus projection of existing Command Center records. No inferred presence.
export const STATIONS = [
  { id: 'management', name: 'Operations HQ', color: '#246b51', x: 0, z: -8 },
  { id: 'pss', name: 'PSS Outreach', color: '#357eb6', x: -11, z: -3 },
  { id: 'watches', name: 'Watch District', color: '#a47a38', x: 11, z: -3 },
  { id: 'creative', name: 'Creative Studio', color: '#8464b7', x: -10, z: 8 },
  { id: 'publishing', name: 'Publishing Hub', color: '#368b88', x: 10, z: 8 },
  { id: 'executive', name: 'Executive HQ', color: '#526b79', x: 0, z: 12 },
];
export const STATUS = {
  blocked: { label: 'Blocked', color: '#dc4949' }, review: { label: 'Awaiting review', color: '#d68b25' },
  in_progress: { label: 'Task in progress', color: '#228a63' }, approved: { label: 'Approved tasks', color: '#3481b9' },
  queue: { label: 'Tasks queued', color: '#718096' }, idle: { label: 'No open tasks', color: '#a1a9b4' },
};
export function stationFor(person) {
  const name = (person.name || '').toLowerCase();
  const lanes = (person.lanes || []).join(' ').toLowerCase();
  if (!person.id.startsWith('muse:') || person.crm_role === 'admin' || person.crm_role === 'Admin') return 'executive';
  if (person.crm_role === 'manager') return 'management';
  if (person.crm_role === 'creative') return 'creative';
  if (person.crm_role === 'posting') return 'publishing';
  return /corsa|watch/.test(name + ' ' + lanes) ? 'watches' : 'pss';
}
export function campusSnapshot(data = {}) {
  const tasks = data.tasks || [];
  const messages = data.messages || [];
  const agents = (data.people || []).map(person => {
    const assigned = tasks.filter(t => t.assignee_id === person.id);
    const open = assigned.filter(t => t.status !== 'done');
    const status = ['blocked', 'review', 'in_progress', 'approved', 'queue'].find(s => open.some(t => t.status === s)) || 'idle';
    return { ...person, station: stationFor(person), status, tasks: assigned, open, posts: (data.posting_queue || []).filter(p => p.owner_id === person.id), messages: messages.filter(m => m.author_id === person.id).slice().reverse() };
  });
  const taskCounts = { active: tasks.filter(t => t.status === 'in_progress').length, review: tasks.filter(t => t.status === 'review').length, blocked: tasks.filter(t => t.status === 'blocked').length, done: tasks.filter(t => t.status === 'done').length };
  const approvals = data.approvals ? Object.values(data.approvals).reduce((n, list) => n + (Array.isArray(list) ? list.length : 0), 0) : (data.posting_queue || []).filter(p => p.status === 'in_review').length + (data.asset_library || []).filter(a => a.status === 'in_review').length;
  return { agents, taskCounts, approvals, messages: messages.slice().reverse(), unassigned: tasks.filter(t => !t.assignee_id && t.status !== 'done').length };
}
// First load is history, never animated as newly sent. Only unseen IDs are events.
export function newMessages(previous, messages) {
  const ids = new Set(messages.map(m => m.id));
  return { ids, events: previous ? messages.filter(m => m.id && !previous.has(m.id)) : [] };
}

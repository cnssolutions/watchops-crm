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
export function campusSnapshot(data = {}, now = Date.now()) {
  const tasks = data.tasks || [];
  const messages = data.messages || [];
  const agents = (data.people || []).map(person => {
    const assigned = tasks.filter(t => t.assignee_id === person.id);
    const open = assigned.filter(t => t.status !== 'done');
    const status = ['blocked', 'review', 'in_progress', 'approved', 'queue'].find(s => open.some(t => t.status === s)) || 'idle';
    return { ...person, station: stationFor(person), status, reported: reportedState(person, tasks, now), tasks: assigned, open, posts: (data.posting_queue || []).filter(p => p.owner_id === person.id), messages: messages.filter(m => m.author_id === person.id).slice().reverse() };
  });
  const taskCounts = { active: tasks.filter(t => t.status === 'in_progress').length, review: tasks.filter(t => t.status === 'review').length, blocked: tasks.filter(t => t.status === 'blocked').length, done: tasks.filter(t => t.status === 'done').length };
  const approvals = data.approvals ? Object.values(data.approvals).reduce((n, list) => n + (Array.isArray(list) ? list.length : 0), 0) : (data.posting_queue || []).filter(p => p.status === 'in_review').length + (data.asset_library || []).filter(a => a.status === 'in_review').length;
  return { agents, records: tasks, taskCounts, approvals, messages: messages.slice().reverse(), unassigned: tasks.filter(t => !t.assignee_id && t.status !== 'done').length };
}
// First load is history, never animated as newly sent. Only unseen IDs are events.
export function newMessages(previous, messages) {
  const ids = new Set(messages.map(m => m.id));
  return { ids, events: previous ? messages.filter(m => m.id && !previous.has(m.id)) : [] };
}

export const ACTIVITY = {
  available: {label:'Available', color:'#419bca'},
  working: {label:'Reported working', color:'#19a66f'},
  reviewing: {label:'Reported reviewing',color:'#c98926'},
  blocked: {label:'Reported blocked',color:'#dc4949'},
  off_duty: {label:'Off duty',color:'#8994a1'},
  stale: {label:'Check-in expired',color:'#8994a1'},
  unknown: {label:'Not checked in',color:'#8994a1'},
};
export const CHECKIN_TTL = 20 * 60 * 1000;
export function activityPermission(account, report, task) {
  if (!account?.id || account.revoked) return 'An active Muse session is required.';
  if (['available','off_duty'].includes(report.state)) return report.task_id ? 'Clear the task for this status.' : null;
  const expected = {working:'in_progress',reviewing:'review',blocked:'blocked'}[report.state];
  if (!expected || !report.task_id || !task || task.id !== report.task_id) return 'Select an actual task for this activity.';
  const own = task.assignee_id === 'muse:' + account.id;
  if (!own && !(report.state === 'reviewing' && ['manager','admin'].includes(account.role))) return 'You can only report work assigned to your account.';
  if (task.status !== expected) return 'Update the task to the matching status first.';
  return null;
}
export function reportedState(person, tasks, now = Date.now()) {
  const a=person.activity;
  if (!a?.at || !ACTIVITY[a.state]) return 'unknown';
  if (a.state==='off_duty' || a.state==='stale') return a.state;
  const timestamp=Date.parse(a.at);
  if (!Number.isFinite(timestamp) || timestamp>now+60000 || now-timestamp>CHECKIN_TTL) return 'stale';
  if (a.state==='available') return 'available';
  const expected={working:'in_progress',reviewing:'review',blocked:'blocked'}[a.state];
  return tasks.some(t=>t.id===a.task_id && t.status===expected && (t.assignee_id===person.id || (a.state==='reviewing' && ['manager','admin'].includes(person.crm_role)))) ? a.state : 'stale';
}
export function stationMembers(snapshot, id) {
  return snapshot.agents.filter(a=>a.station===id || (id==='publishing' && (a.crm_role==='manager' || a.lanes?.some(l=>l.toLowerCase()==='posting'))));
}
export function campusEvents(previous, next) {
  if (!previous) return [];
  const oldMessages=new Set(previous.messages.map(m=>m.id));
  const oldTasks=new Map(previous.records.map(t=>[t.id,t]));
  const oldActivity=new Map(previous.agents.map(a=>[a.id,a.activity?.at]));
  const events=[];
  for(const m of next.messages) if(m.id&&!oldMessages.has(m.id))events.push({kind:'message',from:m.author_id,label:'Shared message'});
  for(const a of next.agents)if(a.activity?.at && a.activity.at!==oldActivity.get(a.id))events.push({kind:'checkin',from:a.id,label:'Activity check-in'});
  for(const t of next.records){const old=oldTasks.get(t.id);if(t.assignee_id&&(!old||old.assignee_id!==t.assignee_id))events.push({kind:'assignment',from:old?.assignee_id,to:t.assignee_id,label:'Task assigned'});else if(old&&t.assignee_id&&old.status!==t.status)events.push({kind:'task',from:t.assignee_id,toStation:t.status==='review'?'management':undefined,label:'Task '+t.status.replace('_',' ')});}
  return events.slice(-12);
}

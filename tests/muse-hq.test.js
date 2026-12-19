import test from 'node:test';
import assert from 'node:assert/strict';
import { campusSnapshot, stationFor, newMessages } from '../src/lib/muse-hq.js';
const people = [{id:'muse:1', name:'Michael', crm_role:'manager'}, {id:'muse:2', name:'Editor', crm_role:'creative'}, {id:'muse:3', name:'Sara Jane', crm_role:'outreach'}, {id:'muse:4', name:'Corsa Outreach', crm_role:'outreach'}, {id:'admin', name:'Connor',crm_role:'Admin'}];
test('roster is mapped by role and stable ID', () => assert.deepEqual(people.map(stationFor), ['management','creative','pss','watches','executive']));
test('task state is accurate and does not imply online presence', () => { const s=campusSnapshot({people,tasks:[{id:'1',assignee_id:'muse:1',status:'in_progress'},{id:'2',assignee_id:'muse:1',status:'blocked'},{id:'3',status:'queue'},{id:'4',assignee_id:'muse:2',status:'done'}],messages:[{id:'m',author_id:'muse:2'}]}); assert.equal(s.agents[0].status,'blocked'); assert.equal(s.agents[1].status,'idle'); assert.equal(s.agents[1].messages.length,1); assert.equal(s.unassigned,1); assert.deepEqual(s.taskCounts,{active:1,review:0,blocked:1,done:1}); });
test('only fresh messages animate, initial history does not', () => {const first=newMessages(null,[{id:'old'}]); assert.equal(first.events.length,0); assert.deepEqual(newMessages(first.ids,[{id:'old'},{id:'new'}]).events,[{id:'new'}]); });
test('counts review records without inventing analytics', () => assert.equal(campusSnapshot({approvals:{posts:[{}],assets:[{}],campaigns:[{}]}}).approvals,3));

import { activityPermission, reportedState, stationMembers, campusEvents, CHECKIN_TTL } from '../src/lib/muse-hq.js';
test('check-ins require actual assigned matching task; only managers review team tasks',()=>{
  const account={id:'e',role:'creative'};
  const t={id:'task',assignee_id:'muse:e',status:'in_progress'};
  assert.equal(activityPermission(account,{state:'working',task_id:'task'},t),null);
  assert.match(activityPermission({id:'other',role:'outreach'},{state:'working',task_id:'task'},t),/assigned/);
  assert.match(activityPermission(account,{state:'blocked',task_id:'task'},t),/matching status/);
  assert.match(activityPermission(account,{state:'working'},null),/actual task/);
  assert.equal(activityPermission({id:'m',role:'manager'},{state:'reviewing',task_id:'task'},{...t,status:'review'}),null);
  assert.match(activityPermission(account,{state:'available',task_id:'task'},t),/Clear/);
});
test('fresh report expires and completed tasks cannot still show working',()=>{
  const now=Date.now(), person={id:'muse:e',crm_role:'creative',activity:{state:'working',at:new Date(now).toISOString(),task_id:'t'}};
  const t={id:'t',assignee_id:'muse:e',status:'in_progress'};
  assert.equal(reportedState(person,[t],now),'working');
  assert.equal(reportedState(person,[t],now+CHECKIN_TTL+1),'stale');
  assert.equal(reportedState(person,[{...t,status:'done'}],now),'stale');
  assert.equal(reportedState({id:'muse:e'},[t],now),'unknown');
});
test('shared publishing membership includes manager without duplicate avatars',()=>{
  const s=campusSnapshot({people});assert.deepEqual(stationMembers(s,'publishing').map(a=>a.id),['muse:1']);assert.equal(s.agents.length,people.length);
});
test('real assignment and task transitions create directional events, not replayed history',()=>{
  const a=campusSnapshot({people,tasks:[{id:'t',status:'queue'}]});
  const b=campusSnapshot({people,tasks:[{id:'t',assignee_id:'muse:2',status:'queue'}]});
  const c=campusSnapshot({people,tasks:[{id:'t',assignee_id:'muse:2',status:'review'}]});
  assert.deepEqual(campusEvents(null,b),[]);
  assert.equal(campusEvents(a,b)[0].to,'muse:2');
  assert.equal(campusEvents(b,c)[0].toStation,'management');
  assert.deepEqual(campusEvents(c,c),[]);
});

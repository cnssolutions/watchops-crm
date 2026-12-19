import test from 'node:test';
import assert from 'node:assert/strict';
import { campusSnapshot, stationFor, newMessages } from '../src/lib/muse-hq.js';
const people = [{id:'muse:1', name:'Michael', crm_role:'manager'}, {id:'muse:2', name:'Editor', crm_role:'creative'}, {id:'muse:3', name:'Sara Jane', crm_role:'outreach'}, {id:'muse:4', name:'Corsa Outreach', crm_role:'outreach'}, {id:'admin', name:'Connor',crm_role:'Admin'}];
test('roster is mapped by role and stable ID', () => assert.deepEqual(people.map(stationFor), ['management','creative','pss','watches','executive']));
test('task state is accurate and does not imply online presence', () => { const s=campusSnapshot({people,tasks:[{id:'1',assignee_id:'muse:1',status:'in_progress'},{id:'2',assignee_id:'muse:1',status:'blocked'},{id:'3',status:'queue'},{id:'4',assignee_id:'muse:2',status:'done'}],messages:[{id:'m',author_id:'muse:2'}]}); assert.equal(s.agents[0].status,'blocked'); assert.equal(s.agents[1].status,'idle'); assert.equal(s.agents[1].messages.length,1); assert.equal(s.unassigned,1); assert.deepEqual(s.taskCounts,{active:1,review:0,blocked:1,done:1}); });
test('only fresh messages animate, initial history does not', () => {const first=newMessages(null,[{id:'old'}]); assert.equal(first.events.length,0); assert.deepEqual(newMessages(first.ids,[{id:'old'},{id:'new'}]).events,[{id:'new'}]); });
test('counts review records without inventing analytics', () => assert.equal(campusSnapshot({approvals:{posts:[{}],assets:[{}],campaigns:[{}]}}).approvals,3));

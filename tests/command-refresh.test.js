import test from 'node:test';
import assert from 'node:assert/strict';
import { COMMAND_POLL_MS, nextUnread, startCommandPolling } from '../src/lib/command-refresh.js';

const message = (id, author_id = 'other') => ({ id, author_id });
test('unread starts at zero, counts new IDs at fixed history length, ignores own posts', () => {
  let state = nextUnread(null, [message('a'), message('b')], false, 'me');
  assert.equal(state.unread.size, 0);
  state = nextUnread(state, [message('b'), message('c')], false, 'me');
  assert.deepEqual([...state.unread], ['c']);
  state = nextUnread(state, [message('c'), message('d', 'me')], false, 'me');
  assert.deepEqual([...state.unread], ['c']);
  state = nextUnread(state, [message('c'), message('d', 'me')], true, 'me');
  assert.equal(state.unread.size, 0);
  state = nextUnread(state, [message('c'), message('d', 'me')], false, 'me');
  assert.equal(state.unread.size, 0);
  assert.equal(nextUnread(state, undefined, false, 'me'), null);
});

function harness() {
  const document = Object.assign(new EventTarget(), { hidden: false });
  const calls = [], received = [], errors = [];
  let tick, cleared = false;
  const timers = {
    setInterval(fn, ms) { assert.equal(ms, 10_000); tick = fn; return 1; },
    clearInterval(id) { assert.equal(id, 1); cleared = true; },
  };
  const polling = startCommandPolling({ document, timers,
    fetchData: (signal) => new Promise((resolve, reject) => calls.push({ signal, resolve, reject })),
    onData: (data) => received.push(data), onError: (error) => errors.push(error),
  });
  const visibility = (hidden) => { document.hidden = hidden; document.dispatchEvent(new Event('visibilitychange')); };
  return { calls, received, errors, polling, tick: () => tick(), visibility, cleared: () => cleared };
}
const flush = () => Promise.resolve();

test('polls at 10 seconds, skips hidden and overlapping reads, refreshes on visibility', async () => {
  assert.equal(COMMAND_POLL_MS, 10_000);
  const h = harness();
  assert.equal(h.calls.length, 1);
  h.tick();
  assert.equal(h.calls.length, 1);
  h.calls[0].resolve('initial'); await flush();
  h.visibility(true); h.tick();
  assert.equal(h.calls.length, 1);
  h.visibility(false);
  assert.equal(h.calls.length, 2);
  h.calls[1].resolve('visible'); await flush();
  h.tick(); assert.equal(h.calls.length, 3);
  h.calls[2].resolve('poll'); await flush();
  assert.deepEqual(h.received, ['initial', 'visible', 'poll']);
  h.polling.stop();
  assert.equal(h.cleared(), true);
  h.tick(); h.visibility(true); h.visibility(false);
  assert.equal(h.calls.length, 3);
});

test('manual refresh supersedes stale background response, stop cancels session reads', async () => {
  const h = harness();
  const refresh = h.polling.refresh();
  assert.equal(h.calls[0].signal.aborted, true);
  h.calls[1].resolve('after mutation'); await refresh;
  h.calls[0].resolve('stale'); await flush();
  assert.deepEqual(h.received, ['after mutation']);
  h.tick();
  h.polling.stop();
  assert.equal(h.calls[2].signal.aborted, true);
  h.calls[2].resolve('after logout'); await flush();
  assert.deepEqual(h.received, ['after mutation']);
});

test('a failed poll retains the last snapshot and future polls recover', async () => {
  const h = harness();
  h.calls[0].resolve('initial'); await flush();
  h.tick(); h.calls[1].reject(new Error('temporary failure')); await flush();
  assert.deepEqual(h.received, ['initial']);
  assert.equal(h.errors.length, 1);
  h.tick(); h.calls[2].resolve('recovered'); await flush();
  assert.deepEqual(h.received, ['initial', 'recovered']);
  h.polling.stop();
});

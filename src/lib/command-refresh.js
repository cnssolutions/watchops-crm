export const COMMAND_POLL_MS = 10_000;

// Count newly delivered message IDs, not list length (the server caps history).
// The initial snapshot is the baseline; opening Chat marks visible history read.
export function nextUnread(previous, messages, reading, ownAuthorId) {
  if (!messages) return null;
  const ids = new Set(messages.map((m) => m.id));
  const unread = new Set();
  if (previous && !reading) {
    for (const m of messages) {
      if (m.author_id === ownAuthorId && ownAuthorId) continue;
      if (!previous.ids.has(m.id) || previous.unread.has(m.id)) unread.add(m.id);
    }
  }
  return { ids, unread };
}

// Muse's separate session API is not a Base44 server function. Keep background
// reads independent of mutation busy state and discard superseded responses.
export function startCommandPolling({ document, fetchData, onData, onError, interval = COMMAND_POLL_MS, timers = globalThis }) {
  let active = true;
  let current = null;
  async function refresh(force = false) {
    if (!active || (!force && (document.hidden || current))) return;
    current?.abort();
    const request = new AbortController();
    current = request;
    try {
      const data = await fetchData(request.signal);
      if (active && current === request) onData(data);
    } catch (error) {
      if (active && current === request && !request.signal.aborted) onError(error);
    } finally {
      if (current === request) current = null;
    }
  }
  const onVisible = () => { if (!document.hidden) void refresh(); };
  document.addEventListener('visibilitychange', onVisible);
  const timer = timers.setInterval(() => void refresh(), interval);
  void refresh();
  return {
    refresh: () => refresh(true),
    stop() {
      active = false;
      current?.abort();
      current = null;
      timers.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    },
  };
}

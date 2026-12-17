import { useEffect, useState } from 'react';
import { nextUnread } from './command-refresh';

// Local, per-page unread indicator; no persistent read receipts or DB changes.
export function useCommandUnread(messages, chatOpen, ownAuthorId) {
  const [visible, setVisible] = useState(true);
  const [history, setHistory] = useState(null);
  useEffect(() => {
    const update = () => setVisible(!document.hidden);
    update();
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  useEffect(() => {
    setHistory((previous) => nextUnread(previous, messages, chatOpen && visible, ownAuthorId));
  }, [messages, chatOpen, visible, ownAuthorId]);
  return chatOpen && visible ? 0 : history?.unread.size ?? 0;
}

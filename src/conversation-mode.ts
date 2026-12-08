import { useEffect, useState } from 'react';
import { MODE_KEY, readMode, type ConversationMode } from './presentation.js';

export function useConversationMode() {
  const [mode, setMode] = useState<ConversationMode>(() => {
    try { return readMode(window.localStorage.getItem(MODE_KEY)); } catch { return 'simple'; }
  });
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === MODE_KEY || event.key === null) {
        try { if (event.storageArea === window.localStorage) setMode(readMode(window.localStorage.getItem(MODE_KEY))); } catch { /* Keep the current in-memory preference. */ }
      }
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  const choose = (value: string) => {
    const next = readMode(value);
    setMode(next);
    try { window.localStorage.setItem(MODE_KEY, next); } catch { /* Opaque hosts keep an in-memory preference. */ }
  };
  return [mode, choose] as const;
}

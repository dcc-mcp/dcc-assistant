import { useEffect, useState } from 'react';
import { MODE_KEY, readMode, type ConversationMode } from './presentation.js';

export const DCC_BUDDY_MODE_KEY = 'dcc-buddy:conversation-mode:v1';
type ModeStore = Pick<Storage, 'getItem' | 'setItem'>;
const valid = (value: unknown): value is ConversationMode => value === 'simple' || value === 'coding';

function save(store: ModeStore, key: string, mode: ConversationMode) {
  try { store.setItem(key, mode); } catch { /* Read-only storage can still supply the preference. */ }
}

/** The render path is read-only. Copy an existing preference only after mounting. */
export function restoreMode(store: ModeStore, migrate = false): ConversationMode {
  const current = store.getItem(DCC_BUDDY_MODE_KEY);
  if (valid(current)) return current;
  const legacy = store.getItem(MODE_KEY);
  if (migrate && valid(legacy)) save(store, DCC_BUDDY_MODE_KEY, legacy);
  return readMode(legacy);
}

export function saveMode(store: ModeStore, mode: ConversationMode) {
  save(store, DCC_BUDDY_MODE_KEY, mode);
  save(store, MODE_KEY, mode); // Hosts still serving the previous UI read the original key.
}

export function useConversationMode(isolateLiveChanges = false) {
  const [mode, setMode] = useState<ConversationMode>(() => {
    try { return restoreMode(window.localStorage); } catch { return 'simple'; }
  });
  useEffect(() => {
    const sync = (event?: StorageEvent) => {
      if (event && event.key !== MODE_KEY && event.key !== DCC_BUDDY_MODE_KEY && event.key !== null) return;
      try {
        const store = window.localStorage;
        if (event && event.storageArea !== store) return;
        if (event?.key === MODE_KEY && valid(event.newValue)) save(store, DCC_BUDDY_MODE_KEY, event.newValue);
        setMode(restoreMode(store, true));
      } catch { /* Keep the current in-memory preference. */ }
    };
    // Restore a saved preference on mount. A different live panel must never
    // switch this conversation into coding mode while a workspace is attached.
    if (isolateLiveChanges) return;
    sync();
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [isolateLiveChanges]);
  const choose = (value: string) => {
    const next = readMode(value);
    setMode(next);
    try { saveMode(window.localStorage, next); } catch { /* Opaque hosts keep an in-memory preference. */ }
  };
  return [mode, choose] as const;
}

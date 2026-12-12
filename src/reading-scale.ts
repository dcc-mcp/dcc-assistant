import { useMemo, useState } from 'react';

export const readingScales = [90, 100, 110, 125, 150] as const;

export function parseReadingScale(value: string | null) {
  return readingScales.find(scale => String(scale) === value) ?? 100;
}

export function useReadingScale(surface?: string) {
  const key = 'dcc-buddy:reading-scale:v1:' + surface;
  const legacy = 'dcc-assistant:reading-scale:v1:' + surface;
  const restored = useMemo(() => {
    if (!surface) return 100;
    try {
      const store = window.localStorage;
      return parseReadingScale(store.getItem(key) ?? store.getItem(legacy));
    } catch { return 100; }
  }, [key, legacy, surface]);
  const [choices, setChoices] = useState<Record<string, number>>({});
  const choose = (value: string) => {
    if (!surface) return;
    const scale = parseReadingScale(value);
    setChoices(previous => ({...previous, [key]: scale}));
    try { window.localStorage.setItem(key, String(scale)); }
    catch { /* Opaque origins keep the choice in this mount. */ }
  };
  return [choices[key] ?? restored, choose] as const;
}

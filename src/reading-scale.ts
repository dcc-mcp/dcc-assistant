import {useState} from 'react';
import type {AssistantSurface} from './host-presentation.js';

export const readingScales = [90, 100, 110, 125, 150] as const;

export function parseReadingScale(value: string | null) {
  return readingScales.find(scale => String(scale) === value) ?? 100;
}

export function useReadingScale(surface: AssistantSurface) {
  const key = 'dcc-assistant:reading-scale:v1:' + surface;
  const [scale, setScale] = useState(() => {
    try { return parseReadingScale(window.localStorage.getItem(key)); }
    catch { return 100; }
  });
  const choose = (value: string) => {
    const next = parseReadingScale(value);
    setScale(next);
    try { window.localStorage.setItem(key, String(next)); }
    catch { /* Opaque origins keep the preference for the current panel. */ }
  };
  return [scale, choose] as const;
}

import { useEffect, useRef, type ReactNode } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { readingScales } from './reading-scale.js';
import type { ConversationMode } from './presentation.js';

interface Options {
  children?: ReactNode;
  disabled?: boolean;
  mode: ConversationMode;
  chooseMode(value: string): void;
  scale?: number;
  chooseScale(value: string): void;
}

/** Keep all display choices reachable in a one-row dock, even at 150% type. */
export function ReadingOptions({mode, chooseMode, scale, chooseScale, children, disabled}: Options) {
  const disclosure = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const element = disclosure.current;
    if (!element) return;
    const closeOutside = (event: Event) => {
      if (element.open && !event.composedPath().includes(element)) element.open = false;
    };
    const doc = element.ownerDocument;
    doc.addEventListener('pointerdown', closeOutside, true);
    doc.addEventListener('focusin', closeOutside);
    return () => {
      doc.removeEventListener('pointerdown', closeOutside, true);
      doc.removeEventListener('focusin', closeOutside);
    };
  }, []);
  return <details className="dc-reading-options" ref={disclosure} onKeyDown={event => {
    if (event.key !== 'Escape' || event.nativeEvent.isComposing || !event.currentTarget.open) return;
    event.stopPropagation();
    event.currentTarget.open = false;
    event.currentTarget.querySelector('summary')?.focus({preventScroll: true});
  }}>
    <summary className="dc-header-control" title="阅读设置" aria-label="阅读设置">
      <SlidersHorizontal size={17} aria-hidden />
    </summary>
    <div className="dc-reading-popup">
      {children}
      <label className="cm-mode-picker">对话模式
        <select aria-label="对话模式" disabled={disabled} value={mode} onChange={event => chooseMode(event.target.value)}>
          <option value="simple">简洁</option><option value="coding">编码</option>
        </select>
      </label>
      {scale !== undefined && <label className="cm-reading-scale">对话字号
        <select aria-label="对话字号" value={scale} onChange={event => chooseScale(event.target.value)}>
          {readingScales.map(size => <option key={size} value={size}>{size}%</option>)}
        </select>
      </label>}
    </div>
  </details>;
}

// File extraction adapted from Desktop HybridComposer, Copyright (c) 2026 Long Hao, MIT.
import { Paperclip } from 'lucide-react';
import { useEffectEvent, useLayoutEffect, useRef, useState, type RefObject } from 'react';

/** Read once during drop or paste. The two lists often represent the same files. */
export function attachmentFiles(data: DataTransfer): File[] {
  if (data.files?.length) return Array.from(data.files);
  return Array.from(data.items ?? [])
    .filter(item => item.kind === 'file')
    .map(item => item.getAsFile())
    .filter((file): file is File => file !== null);
}

function hasFiles(data: DataTransfer) {
  // The file list is protected until drop in most WebViews.
  return data.types?.includes('Files') || !!data.files?.length ||
    Array.from(data.items ?? []).some(item => item.kind === 'file');
}

/** Bind one mounted conversation. The caller owns permissions, validation and queuing. */
export function useAttachmentDropZone(ref: RefObject<HTMLElement | null>, {
  enabled, onFiles,
}: { enabled: boolean; onFiles: (files: File[]) => void }): boolean {
  const [active, setActive] = useState(false);
  const deliver = useEffectEvent(onFiles);
  // A local drag can outlast a change of permissions or a running turn.
  const localDrag = useRef<DragEvent | null>(null);

  useLayoutEffect(() => {
    const zone = ref.current;
    const doc = zone?.ownerDocument;
    if (!zone || !doc) return;
    const controller = new AbortController();
    const capture = { capture: true, signal: controller.signal };
    let depth = 0;
    if (!enabled) setActive(false);

    function clear() {
      if (depth) setActive(false);
      depth = 0;
    }
    function cancel() {
      localDrag.current = null;
      clear();
    }

    const drag = (event: DragEvent) => {
      const data = event.dataTransfer;
      const source = localDrag.current;
      if (event.type === 'drop') cancel();
      if (!data || (source && !source.defaultPrevented) || !hasFiles(data)) return;

      // Never let an external file navigate the conversation, even while offline.
      event.preventDefault();
      const dialog = (event.target as Element).closest?.('dialog, [aria-modal="true"]');
      const accept = enabled && !(dialog && zone.contains(dialog));
      data.dropEffect = accept ? 'copy' : 'none';
      if (event.type === 'drop') {
        event.stopPropagation();
        if (!accept) return;
        const files = attachmentFiles(data);
        if (files.length) deliver(files);
      } else if (!accept) {
        clear();
      } else if (event.type === 'dragenter' || !depth) {
        if (!depth) setActive(true);
        depth++;
      }
    };

    zone.addEventListener('dragenter', drag, capture);
    zone.addEventListener('dragover', drag, capture);
    zone.addEventListener('drop', drag, capture);
    zone.addEventListener('dragleave', event => {
      // Some WebViews omit relatedTarget when moving between children.
      if (!depth) return;
      const next = event.relatedTarget as Node | null;
      if (next ? !next.nodeType || !zone.contains(next) : depth === 1) clear();
      else if (depth > 1) depth--;
    }, capture);

    // A drag originating in this document (including a review image) is not an import.
    doc.addEventListener('dragstart', event => { localDrag.current = event; clear(); }, capture);
    doc.addEventListener('dragend', cancel, capture);
    doc.addEventListener('drop', clear, capture);
    doc.addEventListener('keydown', event => { if (event.key === 'Escape') cancel(); }, capture);
    doc.addEventListener('visibilitychange', cancel, capture);
    doc.defaultView?.addEventListener('blur', cancel, { signal: controller.signal });
    return () => controller.abort();
  }, [ref, enabled]);

  return enabled && active;
}

/** Place inside the positioned pane, outside its scrolling transcript. */
export function AttachmentDropHint({ active }: { active: boolean }) {
  if (!active) return null;
  return <div className="dc-attachment-drop" role="status">
    <span><Paperclip size={16} aria-hidden />松开以添加图片或文件</span>
  </div>;
}

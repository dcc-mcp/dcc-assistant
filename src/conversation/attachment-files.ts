// File extraction adapted from Desktop HybridComposer, Copyright (c) 2026 Long Hao, MIT.
/** Inspect metadata only. WebViews may protect file contents until drop or paste. */
export function hasAttachmentFiles(data: DataTransfer | null | undefined): boolean {
  return !!data && (!!data.files?.length || Array.from(data.items ?? []).some(item => item.kind === 'file'));
}

/** Snapshot one transfer synchronously. The two lists usually describe the same files. */
export function attachmentFiles(data: DataTransfer | null | undefined): File[] {
  if (!data) return [];
  if (data.files?.length) return Array.from(data.files);
  const files: File[] = [];
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind !== 'file') continue;
    try {
      const file = item.getAsFile();
      if (file) files.push(file);
    } catch {
      // An inaccessible item must not discard its readable siblings.
    }
  }
  return files;
}

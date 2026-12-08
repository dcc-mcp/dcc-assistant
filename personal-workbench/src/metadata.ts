const METADATA_HEADER_RE =
  /^\[(?:Enabled Plugins|Target Live DCC Instances|DCC-MCP Live Online Instances|Explicitly Mentioned DCC Targets|Official DCC-MCP Provisioning & Setup Diagnosis|Referenced Feed Item|Requested Skills|Attached Workspace File|Uploaded Reference Image|Pinned DCC Target|Scheduled Automation|Target DCC|Proactive Check-In)[^\]]*\]/i;

/** Removes Desktop envelope preambles for display only; not an authorization or redaction boundary. */
export function stripLeadingMetadataBlocks(raw: string): string {
  let s = raw.trim();
  for (let guard = 0; guard < 16; guard += 1) {
    if (s.startsWith('> Quoted context:')) {
      const nextDouble = s.indexOf('\n\n');
      if (nextDouble < 0) break;
      s = s.slice(nextDouble + 2).trim();
      continue;
    }
    if (!METADATA_HEADER_RE.test(s)) break;
    const closeIdx = s.indexOf(']');
    if (closeIdx < 0) break;
    const header = s.slice(1, closeIdx);
    s = s.slice(closeIdx + 1).trim();
    if (/^Official DCC-MCP Provisioning & Setup Diagnosis/i.test(header)) {
      const nextDouble = s.indexOf('\n\n');
      if (nextDouble >= 0) {
        s = s.slice(nextDouble + 2).trim();
      } else {
        s = s.replace(/^(?:-\s+[^\n]+\n?)+/, '').trim();
      }
    }
    if (s.startsWith('```')) {
      const endFence = s.indexOf('```', 3);
      if (endFence >= 0) {
        s = s.slice(endFence + 3).trim();
      }
    }
  }
  return s;
}

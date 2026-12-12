import { hostFields, type HostAppearance } from './conversation/HostTheme.js';

/** Optional, read-only context from the owning host. No inferred selection or editable properties. */
export function HostFields({host}: {host?: HostAppearance}) {
  const fields = hostFields(host);
  if (!fields.length) return null;
  return <details className="dc-context">
    <summary>上下文 · {fields.length}</summary>
    <dl>{fields.map(({label, value}, index) =>
      <div key={index}><dt>{label}</dt><dd title={value}>{value}</dd></div>
    )}</dl>
  </details>;
}

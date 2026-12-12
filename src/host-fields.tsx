import { hostFields, hostPolicy, hostTheme, type HostAppearance } from './conversation/HostTheme.js';

/** Optional, read-only context from the owning host. No inferred selection or editable properties. */
export function HostFields({host}: {host?: HostAppearance}) {
  const fields = hostFields(host);
  if (!fields.length) return null;
  const theme = hostTheme(host?.id);
  const policy = hostPolicy(host?.id);
  if (!theme || !policy) return null;
  const values = <dl aria-label={policy.panel}>{fields.map(({label, value}, index) =>
    <div key={index}><dt title={label}>{label}</dt><dd title={value}>{value}</dd></div>
  )}</dl>;
  const collapse = ['rollout', 'properties', 'tray', 'tree'].includes(theme.surface);
  return <div className="dc-host-fields" data-dcc-slot="fields">
    {collapse ? <details open><summary>{policy.panel} · {fields.length}</summary>{values}</details> : values}
  </div>;
}

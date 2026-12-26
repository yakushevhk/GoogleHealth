/** Preserve exact provenance fields already present on a Google Health data
 * point. The dashboard does not invent source identity; absent fields stay absent. */
export function provenanceFields(point: unknown): Record<string, unknown> {
  if (typeof point !== 'object' || point === null) return {};
  const record = point as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  if (typeof record.name === 'string' && record.name) out.recordName = record.name;
  else if (typeof record.recordName === 'string' && record.recordName) out.recordName = record.recordName;
  if (Object.hasOwn(record, 'dataSource') && record.dataSource !== undefined) out.dataSource = record.dataSource;
  if (Object.hasOwn(record, 'source') && record.source !== undefined) out.source = record.source;
  if (Object.hasOwn(record, 'provenance') && record.provenance !== undefined) out.provenance = record.provenance;
  if (typeof record.createTime === 'string' && record.createTime) out.createTime = record.createTime;
  if (typeof record.updateTime === 'string' && record.updateTime) out.updateTime = record.updateTime;
  return out;
}

export function hasProvenanceFields(point: unknown): boolean {
  return Object.keys(provenanceFields(point)).length > 0;
}

/** Preserve qualified interval bounds when the upstream point exposes them.
 * Civil-only boundaries are intentionally not converted to UTC here: the client
 * treats unqualified interval provenance as unknown rather than guessing a zone. */
export function intervalFields(point: unknown): Record<string, unknown> {
  if (typeof point !== 'object' || point === null) return {};
  const record = point as Record<string, unknown>;
  const interval = typeof record.interval === 'object' && record.interval !== null
    ? record.interval as Record<string, unknown>
    : {};
  const start = record.startTime ?? record.start ?? interval.startTime ?? interval.start;
  const end = record.endTime ?? record.end ?? interval.endTime ?? interval.end;
  const out: Record<string, unknown> = {};
  if (typeof start === 'string' && start) out.start = start;
  if (typeof end === 'string' && end) out.end = end;
  return out;
}

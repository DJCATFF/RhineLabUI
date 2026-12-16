export type TrialNote = {
  fields: Record<string, string>;
  id?: number;
  version?: number;
  saved?: boolean;
};
export function combine(
  previous: TrialNote | undefined,
  next: { fields: Record<string, string>; continuation: boolean },
): TrialNote & { merged: boolean } {
  const fields = { ...next.fields };
  if (
    !previous ||
    !next.continuation ||
    ['spec', 'customer', 'batch'].some(
      (k) => fields[k] && previous.fields[k] && fields[k] !== previous.fields[k],
    )
  )
    return { fields, merged: false };
  for (const k of ['conditions', 'progress', 'materials', 'target', 'result']) {
    const old = previous.fields[k];
    if (old && fields[k] && !fields[k].includes(old)) fields[k] = old + '\n' + fields[k];
  }
  return { ...previous, merged: true, saved: false, fields: { ...previous.fields, ...fields } };
}

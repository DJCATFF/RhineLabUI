export type TrialNote = {
  kind?: 'V' | 'B' | 'F';
  code?: string;
  followCode?: string;
  followVersion?: number;
  fields: Record<string, string>;
  id?: number;
  version?: number;
  saved?: boolean;
};
export function combine(
  previous: TrialNote | undefined,
  next: {
    fields: Record<string, string>;
    continuation: boolean;
    kind?: TrialNote['kind'];
    replace?: boolean;
  },
): TrialNote & { merged: boolean } {
  const fields = { ...next.fields };
  if (
    !previous ||
    previous.kind !== next.kind ||
    !next.continuation ||
    ['spec', 'customer', 'batch'].some(
      (k) => fields[k] && previous.fields[k] && fields[k] !== previous.fields[k],
    )
  )
    return { fields, kind: next.kind, merged: false };
  if (!next.replace)
    for (const k of [
      'conditions',
      'progress',
      'materials',
      'target',
      'result',
      'feedback',
      'body',
      'need',
      'promise',
    ]) {
      const old = previous.fields[k];
      if (old && fields[k] && !fields[k].includes(old)) fields[k] = old + '\n' + fields[k];
    }
  return { ...previous, merged: true, saved: false, fields: { ...previous.fields, ...fields } };
}

import type { DatabaseSync } from 'node:sqlite';

const fields = [
  'project',
  'customer',
  'name',
  'spec',
  'batch',
  'materials',
  'defect',
  'target',
  'conditions',
  'started',
  'due',
  'status',
  'progress',
  'result',
  'next',
  'dossier',
] as const;
type Data = Record<(typeof fields)[number], string>;
export type Trial = Data & { id: number; version: number; updated: string };
export function initTrials(db: DatabaseSync) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS trial_versions(id INTEGER NOT NULL,version INTEGER NOT NULL,updated TEXT NOT NULL,data TEXT NOT NULL,PRIMARY KEY(id,version))',
  );
}
function parse(row: Record<string, unknown>): Trial {
  const { data, ...meta } = row;
  return { ...JSON.parse(String(data)), ...meta };
}
export function currentTrials(db: DatabaseSync) {
  return db
    .prepare(
      'SELECT t.* FROM trial_versions t JOIN (SELECT id,max(version) AS version FROM trial_versions GROUP BY id) USING(id,version) ORDER BY updated DESC,id DESC',
    )
    .all()
    .map(parse);
}
function date(value: string) {
  const d = new Date(value);
  return (
    /^\d{4}-\d\d-\d\d$/.test(value) &&
    Number.isFinite(d.getTime()) &&
    d.toISOString().startsWith(value)
  );
}
export function trials(
  db: DatabaseSync,
  p: { action: string; id?: number; version?: number; data?: Data },
) {
  if (p.action === 'list') return currentTrials(db);
  if (p.action === 'history' && p.id && Number.isSafeInteger(p.id))
    return db
      .prepare('SELECT * FROM trial_versions WHERE id=? ORDER BY version DESC')
      .all(p.id)
      .map(parse);
  if (p.action !== 'save' || !p.data) throw Error('无效操作');
  const data = {} as Data;
  for (const key of fields) {
    const value = p.data[key] ?? '';
    if (typeof value !== 'string' || value.length > 2000) throw Error('单项最多 2000 字');
    data[key] = value.trim();
  }
  if (!data.name || !data.project || !data.spec) throw Error('请填写项目、试验名称和规格');
  if (!['计划中', '进行中', '暂停', '已完成', '已终止'].includes(data.status))
    throw Error('状态无效');
  if (
    (data.started && !date(data.started)) ||
    (data.due && !date(data.due)) ||
    (data.started && data.due && data.started > data.due)
  )
    throw Error('请核对投入日期和预计完成日期');
  if (['进行中', '已完成'].includes(data.status) && !data.started)
    throw Error('请填写实际投入日期');
  if (data.status === '已完成' && !data.result) throw Error('完成前请填写试验结果');
  if (data.dossier && !db.prepare('SELECT id FROM dossiers WHERE id=?').get(data.dossier))
    throw Error('关联档案不存在');
  const id =
    p.id ?? Number(db.prepare('SELECT coalesce(max(id),0)+1 AS n FROM trial_versions').get()!.n);
  if (!Number.isSafeInteger(id) || id < 1) throw Error('编号无效');
  const prior = db
    .prepare('SELECT version,data FROM trial_versions WHERE id=? ORDER BY version DESC LIMIT 1')
    .get(id);
  if (p.id !== undefined && (!prior || prior.version !== p.version))
    throw Error('记录已变化，请重新打开');
  const version = Number(prior?.version ?? 0) + 1;
  const updated = new Date().toISOString();
  const json = JSON.stringify(data);
  if (prior?.data === json) throw Error('尚未修改记录');
  db.prepare('INSERT INTO trial_versions(id,version,updated,data) VALUES(?,?,?,?)').run(
    id,
    version,
    updated,
    json,
  );
  return { ...data, id, version, updated };
}

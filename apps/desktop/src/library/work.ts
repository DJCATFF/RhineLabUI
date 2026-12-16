import type { DatabaseSync } from 'node:sqlite';
import { currentTrials, parseTrial } from './trials';

const definitions = {
  V: {
    name: '拜访',
    required: ['customer', 'date', 'contact', 'body'],
    fields: {
      customer: '客户',
      contact: '拜访对象',
      date: '拜访日期',
      project: '项目',
      spec: '产品规格',
      body: '拜访内容',
      need: '客户需求',
      promise: '双方承诺',
      feedback: '客户反馈',
    },
  },
  F: {
    name: '跟进',
    required: ['title', 'due', 'status'],
    fields: {
      title: '跟进事项',
      customer: '客户',
      owner: '责任人',
      due: '截止日期',
      status: '跟进状态',
      project: '项目',
      spec: '产品规格',
      body: '行动计划',
      feedback: '处理结果与反馈',
    },
    stages: ['待处理', '进行中', '等待反馈', '已完成', '已取消'],
  },
  B: {
    name: '技术宣导',
    required: ['title', 'status'],
    fields: {
      title: '宣导主题',
      contact: '受众',
      date: '宣导日期',
      status: '准备状态',
      spec: '产品规格',
      current: '当前架构',
      future: '未来架构',
      need: '产品要求',
      gap: '产品差距',
      plan: '验证计划',
      body: '宣导提纲与资料依据',
      feedback: '反馈与答疑',
    },
    stages: ['草稿', '已排期', '已宣导'],
  },
};
type Kind = keyof typeof definitions;
type Fields = Record<string, string>;
export type RecordItem = {
  code: string;
  kind: Kind;
  version: number;
  updated: string;
  data: Fields;
};
export function initWork(db: DatabaseSync) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS work_alerts(id INTEGER PRIMARY KEY,enabled INTEGER NOT NULL,last_day TEXT);INSERT OR IGNORE INTO work_alerts VALUES(1,0,NULL)',
  );
  db.exec(
    'CREATE TABLE IF NOT EXISTS work_versions(code TEXT NOT NULL,version INTEGER NOT NULL,updated TEXT NOT NULL,data TEXT NOT NULL,PRIMARY KEY(code,version)); CREATE TABLE IF NOT EXISTS work_serial(id INTEGER PRIMARY KEY AUTOINCREMENT,kind TEXT NOT NULL)',
  );
}
export function reminder(db: DatabaseSync, now = new Date()) {
  const state = db.prepare('SELECT * FROM work_alerts WHERE id=1').get()!;
  const today = localDay(now);
  if (!state.enabled || state.last_day === today || now.getHours() < 8) return 0;
  const pending = latestWork(db)
    .map(deadline)
    .concat(
      currentTrials(db)
        .filter((t) => !['已完成', '已终止'].includes(t.status))
        .map((t) => t.due),
    );
  const count = pending.filter((date) => date && date <= today).length;
  if (count) db.prepare('UPDATE work_alerts SET last_day=? WHERE id=1').run(today);
  return count;
}
function decode(r: Record<string, unknown>): RecordItem {
  const code = String(r.code);
  return {
    code,
    kind: code[0] as Kind,
    version: Number(r.version),
    updated: String(r.updated),
    data: JSON.parse(String(r.data)),
  };
}
export function latestWork(db: DatabaseSync) {
  return db
    .prepare(
      'SELECT w.* FROM work_versions w JOIN (SELECT code,max(version) version FROM work_versions GROUP BY code) USING(code,version) ORDER BY updated DESC,code DESC',
    )
    .all()
    .map(decode);
}
export function localDay(date = new Date()) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}
function validDate(s: string) {
  const date = new Date(s);
  return (
    /^\d{4}-\d\d-\d\d$/.test(s) &&
    Number.isFinite(date.getTime()) &&
    date.toISOString().startsWith(s)
  );
}
export function deadline(r: RecordItem) {
  const d = r.data;
  if (r.kind === 'F' && !['已完成', '已取消'].includes(d.status)) return d.due;
  if (r.kind === 'B' && d.status === '已排期') return d.date;
  return '';
}
export function describe(r: RecordItem, max = 10000) {
  return Object.entries(definitions[r.kind].fields)
    .flatMap(([key, label]) => {
      const value = r.data[key];
      return value
        ? [label + ' · ' + (value.length > max ? value.slice(0, max) + '…' : value)]
        : [];
    })
    .join('\n');
}
function source(db: DatabaseSync, s: string) {
  if (!/^D-\d+$/i.test(s)) throw Error('资料编号格式应为 D-001');
  const row = db
    .prepare('SELECT id,title,archive_no FROM resources WHERE archive_no=? AND deleted_at IS NULL')
    .get(Number(s.slice(2)));
  if (!row) throw Error('资料不存在或已在回收站');
  return row;
}
type WorkInput = {
  action: string;
  quick?: boolean;
  followCode?: string;
  followVersion?: number;
  kind: Kind;
  code?: string;
  version?: number;
  data: Fields;
  from?: string;
  to?: string;
};
export function work(db: DatabaseSync, p: WorkInput) {
  if (p.action === 'capture') {
    db.exec('BEGIN IMMEDIATE');
    try {
      const item = saveRecord(db, { ...p, quick: true, action: 'save' });
      let follow: RecordItem | undefined;
      if (p.kind === 'V' && p.data.follow?.trim()) {
        const previous = p.followCode
          ? db
              .prepare('SELECT * FROM work_versions WHERE code=? ORDER BY version DESC LIMIT 1')
              .get(p.followCode)
          : undefined;
        const prior = previous ? decode(previous) : undefined;
        if (
          p.followCode &&
          (!prior || prior.version !== p.followVersion || prior.data.visit !== item.code)
        )
          throw Error('关联跟进已经变化，请在工作记录中核对');
        const data = {
          ...prior?.data,
          visit: item.code,
          customer: item.data.customer,
          project: item.data.project,
          spec: item.data.spec,
          title: p.data.follow,
          due: p.data.due || '',
          owner: p.data.owner || '',
          status: prior?.data.status || '待处理',
        };
        follow = saveRecord(db, {
          action: 'save',
          quick: true,
          kind: 'F',
          data,
          code: prior?.code,
          version: prior?.version,
        });
      }
      db.exec('COMMIT');
      return {
        code: item.code,
        version: item.version,
        followCode: follow?.code,
        followVersion: follow?.version,
      };
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
  if (p.action === 'enableAlerts' || p.action === 'disableAlerts') {
    db.prepare('UPDATE work_alerts SET enabled=? WHERE id=1').run(
      p.action === 'enableAlerts' ? 1 : 0,
    );
    return;
  }
  if (p.action === 'list')
    return {
      definitions,
      items: latestWork(db),
      today: localDay(),
      alerts: Boolean(db.prepare('SELECT enabled FROM work_alerts WHERE id=1').get()?.enabled),
    };
  if (p.action === 'week' && p.from && p.to && validDate(p.from) && validDate(p.to)) {
    const dates = "WHERE date(updated,'localtime') BETWEEN ? AND ?";
    const items = db
      .prepare(
        'SELECT * FROM work_versions JOIN (SELECT code,max(version) version FROM work_versions ' +
          dates +
          ' GROUP BY code) USING(code,version) ORDER BY updated DESC',
      )
      .all(p.from, p.to)
      .map(decode);
    const trials = db
      .prepare(
        'SELECT * FROM trial_versions JOIN (SELECT id,max(version) version FROM trial_versions ' +
          dates +
          ' GROUP BY id) USING(id,version) ORDER BY updated DESC',
      )
      .all(p.from, p.to)
      .map(parseTrial);
    return { items, trials };
  }
  if (p.action === 'history' && p.code)
    return db
      .prepare('SELECT * FROM work_versions WHERE code=? ORDER BY version DESC')
      .all(p.code)
      .map(decode);
  if (p.action === 'source' && p.code) return source(db, p.code);
  return saveRecord(db, p);
}
function saveRecord(db: DatabaseSync, p: WorkInput): RecordItem {
  if (p.action !== 'save' || !Object.hasOwn(definitions, p.kind) || !p.data)
    throw Error('未知操作');
  const def = definitions[p.kind];
  const data: Fields = {};
  for (const key of [...Object.keys(def.fields), 'visit', 'trial', 'document']) {
    const value = p.data[key] ?? '';
    if (
      typeof value !== 'string' ||
      value.length > (['body', 'feedback'].includes(key) ? 10000 : 2000)
    )
      throw Error('内容过长或格式错误');
    data[key] = value.trim();
  }
  if (!p.quick && def.required.some((k) => !data[k])) throw Error('请填写所有必填项');
  if ('stages' in def && !def.stages.includes(data.status)) throw Error('状态无效');
  if ([data.date, data.due].some((s) => s && !validDate(s))) throw Error('请检查日期');
  if (!p.quick && p.kind === 'B' && data.status !== '草稿' && !data.date)
    throw Error('请填写宣导日期');
  if (!p.quick && data.status === '已完成' && !data.feedback)
    throw Error('完成前请填写处理结果与反馈');
  const previous = p.code
    ? db
        .prepare('SELECT * FROM work_versions WHERE code=? ORDER BY version DESC LIMIT 1')
        .get(p.code)
    : undefined;
  if (p.code !== undefined && (!previous || p.code[0] !== p.kind || previous.version !== p.version))
    throw Error('记录已变化，请重新打开');
  if (data.visit) {
    const row = db
      .prepare(
        "SELECT * FROM work_versions WHERE code=? AND code LIKE 'V-%' ORDER BY version DESC LIMIT 1",
      )
      .get(data.visit);
    if (!row || p.kind !== 'F' || decode(row).data.customer !== data.customer)
      throw Error('请核对关联拜访与客户');
  }
  if (data.trial) {
    const trial = currentTrials(db).find(
      (t) => 'T-' + String(t.id).padStart(3, '0') === data.trial,
    );
    if (!trial || (trial.customer && data.customer && trial.customer !== data.customer))
      throw Error('请核对关联试验与客户');
  }
  if (data.document && (!previous || decode(previous).data.document !== data.document)) {
    const doc = source(db, data.document);
    data.document = 'D-' + String(doc.archive_no).padStart(3, '0');
  }
  if (
    previous &&
    p.kind === 'V' &&
    decode(previous).data.customer !== data.customer &&
    latestWork(db).some((r) => r.data.visit === p.code)
  )
    throw Error('请先解除该拜访下的跟进关联再修改客户');
  if (
    previous &&
    decode(previous).data.customer !== data.customer &&
    currentTrials(db).some((t) => t.origin === p.code && t.customer !== data.customer)
  )
    throw Error('客户与已关联试验不一致');
  const json = JSON.stringify(data);
  if (previous?.data === json) {
    if (p.quick) return decode(previous);
    throw Error('尚未修改记录');
  }
  const code =
    p.code ??
    p.kind +
      '-' +
      String(
        db.prepare('INSERT INTO work_serial(kind) VALUES(?)').run(p.kind).lastInsertRowid,
      ).padStart(3, '0');
  const version = Number(previous?.version ?? 0) + 1;
  const updated = new Date().toISOString();
  db.prepare('INSERT INTO work_versions VALUES(?,?,?,?)').run(code, version, updated, json);
  return { code, kind: p.kind, updated, version, data };
}

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { initNetwork } = require('../dist/library/network');
const { work, reminder } = require('../dist/library/work');
const { trials } = require('../dist/library/trials');
const { retrieve } = require('../dist/library/evidence');
test('visits, actions, trials, briefings, source scope, historical snapshots and reminders', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(
    "CREATE TABLE resources(id TEXT PRIMARY KEY,archive_no INTEGER,title TEXT,extracted TEXT,deleted_at TEXT); INSERT INTO resources VALUES('one',1,'记录','示例',NULL); CREATE TABLE ai_inbox(resource_id TEXT,status TEXT,result TEXT); CREATE VIRTUAL TABLE search_fts USING fts5(title,body,content='')",
  );
  initNetwork(db);
  const save = (kind, data, previous) =>
    work(db, { action: 'save', kind, data, code: previous?.code, version: previous?.version });
  const customer = '北辰电子';
  const visit = save('V', {
    customer,
    date: '2026-02-10',
    contact: '陈工',
    body: '验证容量',
    need: '降低温升',
    document: 'D-1',
  });
  assert.equal(visit.data.document, 'D-001');
  assert.throws(() => save('V', { ...visit.data, date: '2026-02-30' }), /日期/);
  assert.throws(() => save('V', { ...visit.data, document: 'D-99' }), /资料/);
  const action = save('F', {
    customer,
    visit: visit.code,
    title: '寄样',
    status: '待处理',
    due: '2026-02-12',
  });
  assert.throws(() => save('F', { ...action.data, customer: '另一客户' }), /客户/);
  assert.throws(() => save('F', { ...action.data, status: '已完成' }, action), /反馈/);
  assert.throws(() => save('V', { ...visit.data, customer: '乙公司' }, visit), /跟进/);
  const trial = trials(db, {
    action: 'save',
    data: {
      origin: visit.code,
      customer,
      name: 'EXP-20',
      spec: '450V',
      project: '整机',
      status: '计划中',
    },
  });
  assert.equal(trial.origin, visit.code);
  const brief = save('B', {
    title: '服务器架构',
    current: '现状',
    future: '目标',
    status: '已排期',
    date: '2026-02-15',
    trial: 'T-001',
  });
  assert.equal(retrieve(db, '宣导服务器架构')[0].code, brief.code);
  assert.equal(retrieve(db, '北辰电子的拜访')[0].code, visit.code);
  assert.equal(retrieve(db, '北辰电子待跟进')[0].code, action.code);
  assert.deepEqual(
    retrieve(db, visit.code).map((s) => s.code),
    [visit.code],
  );
  const time = new Date(2026, 1, 14, 9);
  assert.equal(reminder(db, time), 0);
  work(db, { action: 'enableAlerts' });
  assert.equal(reminder(db, new Date(2026, 1, 14, 7)), 0);
  assert.equal(reminder(db, time), 1);
  assert.equal(reminder(db, time), 0);
  db.prepare("UPDATE work_versions SET updated='2026-02-12T12:00:00Z' WHERE code=?").run(
    action.code,
  );
  save('F', { ...action.data, status: '已完成', feedback: '已寄样' }, action);
  assert.throws(() => save('F', action.data, action), /变化/);
  initNetwork(db);
  assert.equal(work(db, { action: 'history', code: action.code }).length, 2);
  assert.equal(
    work(db, { action: 'week', from: '2026-02-09', to: '2026-02-15' }).items.find(
      (r) => r.code === action.code,
    ).data.status,
    '待处理',
  );
  assert.equal(reminder(db, new Date(2026, 1, 15, 9)), 1);
  assert.equal(retrieve(db, '北辰电子待跟进').length, 0);
  db.close();
});

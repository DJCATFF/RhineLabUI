const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { initNetwork } = require('../dist/library/network');
const { trials } = require('../dist/library/trials');
const { retrieve } = require('../dist/library/evidence');
test('versioned batch tracking, customer scope, deadlines, completion and citation', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(
    "CREATE TABLE resources(id TEXT PRIMARY KEY,archive_no INTEGER,title TEXT,extracted TEXT,deleted_at TEXT); CREATE TABLE ai_inbox(resource_id TEXT,status TEXT,result TEXT); CREATE VIRTUAL TABLE search_fts USING fts5(title,body,content='')",
  );
  initNetwork(db);
  const data = {
    project: '服务器验证',
    customer: '甲电源',
    name: 'EXP-05',
    spec: '470uF/450V',
    batch: 'A',
    status: '计划中',
    due: '2025-01-01',
    materials: '箔材 A',
  };
  const save = (patch = {}, prev) =>
    trials(db, {
      action: 'save',
      id: prev?.id,
      version: prev?.version,
      data: { ...data, ...patch },
    });
  const a = save();
  save({ customer: '乙电源', batch: 'B' });
  initNetwork(db);
  assert.equal(trials(db, { action: 'list' }).length, 2);
  assert.equal(retrieve(db, '甲电源 450WV 470μF EXP-05')[0].code, 'T-001');
  assert.equal(retrieve(db, '甲电源 450WV 470μF EXP-05').length, 1);
  assert.equal(retrieve(db, '甲电源 400V').length, 0);
  assert.equal(retrieve(db, '逾期试验').length, 2);
  assert.throws(() => save({ status: '进行中' }, a), /投入/);
  assert.throws(() => save({ started: '2024-02-31' }, a), /日期/);
  const b = save({ started: '2024-12-01', status: '进行中', progress: '测试中' }, a);
  assert.equal(retrieve(db, '目前有哪些进行中的试验？').length, 1);
  assert.throws(() => save({ batch: 'C' }, a), /变化/);
  assert.throws(() => save({ ...b, status: '已完成' }, b), /结果/);
  save({ ...b, status: '已完成', result: '完成验证' }, b);
  const history = trials(db, { action: 'history', id: a.id });
  assert.deepEqual(
    history.map((h) => h.status),
    ['已完成', '进行中', '计划中'],
  );
  assert.equal(retrieve(db, '逾期试验').length, 1);
  assert.match(retrieve(db, 'T-001')[0].excerpt, /完成验证/);
  db.close();
});

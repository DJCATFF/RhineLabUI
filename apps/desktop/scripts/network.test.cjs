const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { initNetwork, linkCatalog, network } = require('../dist/library/network');
test('backfill, deduplication, customer isolation, shared evidence and reversible exclusions', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(
    'CREATE TABLE resources(id TEXT PRIMARY KEY,title TEXT,archive_no INTEGER,created_at TEXT,deleted_at TEXT); CREATE TABLE ai_inbox(resource_id TEXT,status TEXT,result TEXT)',
  );
  const original = {
    customers: ['甲公司'],
    specs: ['450WV 470μF'],
    experiments: ['EXP-01 高温负荷', '寿命试验'],
  };
  function add(id, data) {
    db.prepare("INSERT INTO resources VALUES(?,?,?,datetime('now'),NULL)").run(
      id,
      '报告' + id,
      Number(id),
    );
    db.prepare("INSERT INTO ai_inbox VALUES(?,'done',?)").run(id, JSON.stringify(data));
  }
  add('1', original);
  add('2', { ...original, specs: ['470uF/450V'], experiments: ['EXP-01 温升', '寿命试验'] });
  add('3', { ...original, customers: ['乙公司'], specs: ['400V 470μF'] });
  initNetwork(db);
  initNetwork(db);
  linkCatalog(db, '1', original);
  const list = (kind) => network(db, { kind });
  assert.equal(list('customers').length, 2);
  assert.equal(list('specs').length, 2);
  assert.equal(list('experiments').length, 5);
  const node = network(db, { query: '450 V 470uF' })[0];
  assert.equal(node.total, 2);
  const get = () => network(db, { id: node.id });
  assert.deepEqual(
    get()
      .related.filter((n) => n.kind === 'customers')
      .map((n) => n.label),
    ['甲公司'],
  );
  const edit = { id: node.id, resource: '1', quote: original.specs[0] };
  network(db, { ...edit, review: 'excluded' });
  initNetwork(db);
  assert.equal(get().related.find((n) => n.kind === 'customers').total, 1);
  db.exec("UPDATE resources SET deleted_at='now' WHERE id='2'");
  assert.equal(get().related.length, 0);
  assert.equal(get().sources.length, 1);
  network(db, { ...edit, review: 'confirmed' });
  db.exec('UPDATE resources SET deleted_at=NULL');
  assert.equal(get().related.find((n) => n.kind === 'customers').total, 2);
  db.close();
});

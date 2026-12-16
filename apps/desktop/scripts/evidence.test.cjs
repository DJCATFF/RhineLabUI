const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { initNetwork, linkCatalog } = require('../dist/library/network');
const { assistant } = require('../dist/assistant');

test('local network, historical text, scoped citations and stale previews', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(
    "CREATE TABLE resources(id TEXT PRIMARY KEY,archive_no INTEGER,title TEXT,extracted TEXT,deleted_at TEXT); CREATE TABLE ai_inbox(resource_id TEXT,status TEXT,result TEXT); CREATE VIRTUAL TABLE search_fts USING fts5(title,body,content='')",
  );
  initNetwork(db);
  function add(n, body, customer) {
    db.prepare('INSERT INTO resources VALUES(?,?,?,?,NULL)').run('local-' + n, n, '报告' + n, body);
    db.prepare('INSERT INTO search_fts(rowid,body) VALUES(?,?)').run(
      n,
      body.replace(/\p{Script=Han}/gu, '$& '),
    );
    if (customer)
      linkCatalog(db, 'local-' + n, {
        customers: [customer],
        specs: ['450WV 470μF'],
        experiments: ['EXP-02 高温负荷'],
      });
  }
  add(1, '甲电源 450WV 470μF EXP-02 高温负荷', '甲电源');
  add(2, '乙电源 450WV 470μF EXP-02 高温负荷', '乙电源');
  add(3, '前言'.repeat(700) + '纹波电流测量');
  const calls = [];
  const run = assistant(db, {}, async (_, opts) => {
    calls.push(JSON.parse(JSON.parse(opts.body).messages.at(-1).content));
    return Response.json({ choices: [{ message: { content: '已查 [D-001] [D-002]' } }] });
  });
  const find = (prompt) => run('retrieve', { prompt });
  assert.match((await find('如何测量纹波电流'))[0].excerpt, /纹波电流/);
  assert.equal((await find('EXP-020')).length, 0);
  assert.equal((await find('50V 470uF')).length, 0);
  assert.equal((await find('470uF/450V')).length, 2);
  const prompt = '甲电源 470uF/450V EXP-02 有什么结果？';
  const sources = await find(prompt);
  assert.deepEqual(
    sources.map((s) => s.code),
    ['D-001'],
  );
  assert.match(sources[0].links.join(''), /待核对/);
  const opts = {
    base: 'http://localhost/v1',
    model: 'mock',
    history: [],
    notes: [],
    sources,
    prompt,
  };
  await run('configure', opts);
  assert.equal(calls.length, 0);
  assert.equal(await run('ask', opts), '已查 [D-001] 〔未核实引用〕');
  assert.doesNotMatch(JSON.stringify(calls), /乙电源|local-1/);
  db.exec("UPDATE resources SET extracted=extracted||'变更' WHERE archive_no=1");
  await assert.rejects(run('ask', opts), /已变化/);
  db.exec("UPDATE dossier_links SET review='excluded' WHERE resource_id='local-1'");
  assert.deepEqual(await find(prompt), []);
  db.exec("UPDATE resources SET deleted_at='now' WHERE archive_no=2");
  assert.deepEqual(await find('高温负荷'), []);
  assert.equal(calls.length, 1);
  db.close();
});

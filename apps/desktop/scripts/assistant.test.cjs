const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { assistant, endpoint } = require('../dist/assistant');
const vault = { seal: (v) => 'sealed:' + v, unseal: (v) => v.slice(7) };
const config = { base: 'https://provider.invalid/v1', model: 'test' };
const input = { ...config, prompt: '整理拜访', notes: [], history: [] };
test('suggestions only quote the current input, never write automatically', async () => {
  const db = new DatabaseSync(':memory:');
  const quote = '周报优先展示结论';
  const response =
    '收到\nAPEX_MEMORY: ' + JSON.stringify([quote, quote, '不存在的客户', '密码是1234']);
  const run = assistant(db, vault, async () =>
    Response.json({ choices: [{ message: { content: response } }] }),
  );
  await run('configure', { ...config, key: 'mock' });
  assert.deepEqual(await run('ask', { ...input, suggest: true, prompt: quote + '，密码是1234' }), {
    answer: '收到',
    suggestions: [quote],
  });
  assert.deepEqual((await run('state')).memories, []);
  db.close();
});
test('local recall preserves voltage and capacitance', async () => {
  const { memoryIndex } = await import('../../workbench/src/memory-search.ts');
  const find = memoryIndex(
    ['450WV 470μF 试验', '400V 470uF 试验', '450V 560uF 试验', '周报先列结论'].map((body) => ({
      body,
    })),
  );
  assert.deepEqual(find('450V 470 uF'), [{ body: '450WV 470μF 试验' }]);
  assert.deepEqual(find('整理周报'), [{ body: '周报先列结论' }]);
});
test('persistence, explicit memory scope and removal', async () => {
  const db = new DatabaseSync(':memory:');
  const calls = [];
  const request = async (url, init) => {
    calls.push({ url, ...init });
    return Response.json({ choices: [{ message: { content: '已整理' } }] });
  };
  let run = assistant(db, vault, request);
  const settings = await run('configure', { ...config, key: 'test-only' });
  assert.equal(JSON.stringify(settings).includes('test-only'), false);
  await run('remember', { body: '客户A' });
  await run('remember', { body: '客户B' });
  run = assistant(db, vault, request);
  const memory = (await run('state')).memories.find((m) => m.body === '客户A');
  assert.equal(await run('ask', { ...input, notes: [memory.body], excerpt: '资料片段' }), '已整理');
  assert.equal(calls[0].url, config.base + '/chat/completions');
  assert.equal(calls[0].headers.Authorization, 'Bearer test-only');
  assert.equal(calls[0].redirect, 'error');
  assert.match(calls[0].body, /客户A/);
  assert.doesNotMatch(calls[0].body, /客户B/);
  await run('ask', input);
  assert.doesNotMatch(calls[1].body, /客户A|客户B|资料片段/);
  await run('remember', { id: memory.id, body: '更新' });
  await assert.rejects(run('ask', { ...input, notes: ['客户A'] }));
  await run('forget', { id: memory.id });
  assert.equal((await run('state')).memories.length, 1);
  assert.equal(calls.length, 2);
  db.close();
});
test('key never follows endpoint change and failures release the request lock', async () => {
  const db = new DatabaseSync(':memory:');
  const run = assistant(db, vault, async (url, init) => {
    assert.equal(init.headers.Authorization, undefined);
    return new Response('private error', { status: 401 });
  });
  assert.throws(() => endpoint('http://remote.invalid'));
  await run('configure', { ...config, key: 'test' });
  await assert.rejects(run('configure', { ...config, base: 'https://other.invalid' }));
  const base = 'http://127.0.0.1:11434/v1';
  assert.equal((await run('configure', { ...config, base })).hasKey, false);
  for (let i = 0; i < 2; i++) await assert.rejects(run('ask', { ...input, base }), /HTTP 401/);
  await run('disconnect');
  await assert.rejects(run('ask', { ...input, base }), /设置/);
  db.close();
});

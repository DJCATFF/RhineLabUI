const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { assistant } = require('../dist/assistant');
const { splitLog, canRecord } = require('../dist/library/journal');
const prompt = '甲客户反馈温升偏高。我怀疑是材料问题。以后对比要测漏电流。';
const items = [
  { kind: '客户反馈', topic: '甲客户', quote: '甲客户反馈温升偏高' },
  { kind: '假设', topic: '材料', quote: '我怀疑是材料问题' },
  { kind: '经验', topic: '漏电流', quote: '以后对比要测漏电流' },
];
const response =
  '收到。\nAPEX_LOG: ' +
  JSON.stringify([
    ...items,
    items[0],
    { ...items[1], quote: '材料已确认' },
    { ...items[2], kind: '方法论' },
  ]);
test('verbatim multi-topic extraction rejects guessed facts and automatic promotion', () => {
  assert.deepEqual(splitLog(response, prompt), { text: '收到。', entries: items });
  assert.deepEqual(splitLog('收到。\nAPEX_LOG: invalid', prompt), { text: '收到。', entries: [] });
  for (const s of ['不要记录', '请别记', '授权码 11', 'sk-abc']) assert.equal(canRecord(s), false);
});
test('local archive survives assistant restart, revisions, approval, reversible removal and opt-out', async () => {
  const db = new DatabaseSync(':memory:');
  const init = () =>
    assistant(db, { seal: (x) => x, unseal: (x) => x }, async () =>
      Response.json({ choices: [{ message: { content: response } }] }),
    );
  let run = init();
  const cfg = { base: 'https://provider.invalid/v1', model: 'test' };
  await run('configure', { ...cfg, key: 'example' });
  const send = (p = {}) =>
    run('ask', { ...cfg, prompt, chat: true, notes: [], history: [], record: true, ...p });
  const j = (op, params) => run('journal', { op, ...params });
  const { saved } = await send();
  assert.equal(saved.count, 3);
  run = init();
  assert.equal((await j('source', { id: saved.id })).prompt, prompt);
  await send({ record: false });
  await send({ prompt: '不要记录' + prompt });
  assert.equal((await j('history')).length, 1);
  await send();
  assert.equal((await j('brief')).length, 3);
  const id = (await j('list', { query: '漏电流' }))[0].id;
  await j('revise', { id, kind: '方法论', topic: '试验设计' });
  assert.deepEqual(
    (await j('versions', { id })).map((x) => x.kind).sort(),
    ['经验', '方法论'].sort(),
  );
  await j('undo', { id: saved.id });
  assert.equal((await j('brief')).length, 0);
  await j('undo', { id: saved.id, restore: true });
  assert.equal((await j('list')).length, 6);
  await j('delete', { id: saved.id });
  assert.equal((await j('list')).length, 3);
  db.close();
});

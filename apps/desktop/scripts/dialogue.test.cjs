const { test } = require('node:test');
const assert = require('node:assert/strict');
const { trialReply } = require('../dist/dialogue');
test('trial metadata stays outside visible chat and cannot select a record', () => {
  const reply = trialReply(
    '收到。\nAPEX_TRIAL: {"id":1,"version":4,"origin":"V-123","status":"非法","started":"今天","spec":"X 10V","continue":true}',
  );
  assert.deepEqual(reply, {
    answer: '收到。',
    trial: { continuation: true, fields: { spec: 'X 10V' } },
  });
  assert.deepEqual(trialReply('简短答复\nAPEX_TRIAL: broken'), { answer: '简短答复' });
  assert.deepEqual(trialReply('下面是计算过程'), { answer: '下面是计算过程' });
});
test('continuation preserves a saved version, conflicts start a separate draft', async () => {
  const { combine } = await import('../../workbench/src/components/chat-trial.ts');
  const previous = {
    id: 1,
    version: 2,
    saved: true,
    fields: { spec: '10V', conditions: '冷板', customer: '甲' },
  };
  const update = combine(previous, { continuation: true, fields: { conditions: '环境 40℃' } });
  assert.equal(update.id, 1);
  assert.equal(update.version, 2);
  assert.equal(update.saved, false);
  assert.equal(update.fields.conditions, '冷板\n环境 40℃');
  for (const fields of [{ spec: '16V' }, { customer: '乙' }]) {
    const next = combine(previous, { continuation: true, fields });
    assert.equal(next.id, undefined);
    assert.equal(next.merged, false);
  }
});

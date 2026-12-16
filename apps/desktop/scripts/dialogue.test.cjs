const { test } = require('node:test');
const assert = require('node:assert/strict');
const { trialReply } = require('../dist/dialogue');
test('work drafts cannot choose IDs, attach arbitrary records or change kind on continuation', async () => {
  const { combine } = await import('../../workbench/src/components/chat-trial.ts');
  const { trial } = trialReply(
    '收到。\nAPEX_WORK: {"kind":"V","code":"V-042","document":"D-001","body":"拜访","follow":"寄样","continue":true}',
  );
  assert.deepEqual(trial.fields, { body: '拜访', follow: '寄样' });
  assert.equal(combine({ kind: 'F', code: 'F-003', fields: {} }, trial).merged, false);
  assert.equal(trialReply('APEX_WORK: {"kind":"X","title":"错误"}').trial, undefined);
});
test('a stale linked follow-up rolls back the entire visit update', () => {
  const { DatabaseSync } = require('node:sqlite');
  const { work, initWork } = require('../dist/library/work');
  const db = new DatabaseSync(':memory:');
  initWork(db);
  const p = {
    action: 'capture',
    kind: 'V',
    data: { customer: '甲', body: '拜访', follow: '寄样' },
  };
  const visit = work(db, p);
  assert.throws(
    () => work(db, { ...p, ...visit, followVersion: 0, data: { ...p.data, body: '补充' } }),
    /跟进已经变化/,
  );
  assert.equal(work(db, { action: 'history', code: visit.code }).length, 1);
  const saved = work(db, { ...p, ...visit, data: { ...p.data, due: '2027-01-02' } });
  assert.equal(saved.followVersion, 2);
  assert.equal(saved.version, 1);
  db.close();
});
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

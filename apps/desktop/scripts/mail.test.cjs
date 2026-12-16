const assert = require('node:assert/strict');
const { test } = require('node:test');
const { DatabaseSync } = require('node:sqlite');
const { mailbox } = require('../dist/library/mail');
const { assistant } = require('../dist/assistant');
const { mkdtemp, readFile, readdir, rmdir } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const raw = Buffer.from(
  [
    'From: Sample <sample@example.invalid>',
    'Subject: Mock',
    'MIME-Version: 1.0',
    'Content-Type: multipart/mixed; boundary=TEST',
    '',
    '--TEST',
    'Content-Type: text/plain; charset=utf-8',
    '',
    '测试正文',
    '--TEST',
    'Content-Type: text/plain',
    'Content-Disposition: attachment; filename="../../note.txt"',
    '',
    'local sample',
    '--TEST',
    'Content-Type: application/octet-stream',
    'Content-Disposition: attachment; filename="test.exe"',
    '',
    'ignored',
    '--TEST--',
    '',
  ].join('\r\n'),
);
test('read only mailbox, controlled archive, AI opt-in, stale message isolation', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE resources(id TEXT PRIMARY KEY);INSERT INTO resources VALUES (1),(2)');
  const root = await mkdtemp(path.join(tmpdir(), 'fae-mail-'));
  let calls = 0,
    imports = 0,
    seen = 0;
  const mail = mailbox(
    db,
    { seal: () => 'sealed', unseal: () => 'mock' },
    root,
    async (dir, [file]) => {
      assert.equal(path.dirname(path.dirname(file)), dir);
      assert.equal((await readFile(file, 'utf8')).trim(), 'local sample');
      return { ids: [String(++imports)], duplicates: 0, skipped: 0 };
    },
    async () => {
      calls++;
    },
    () => {},
    () => ({
      on() {},
      async connect() {},
      async mailboxOpen(name, opts) {
        assert.equal(name, 'INBOX');
        assert.equal(opts.readOnly, true);
        seen++;
        return { exists: 1, uidValidity: 42 };
      },
      async fetchAll() {
        return [{ uid: 5, envelope: { subject: 'Mock' } }];
      },
      async fetchOne(id, q, opts) {
        assert.equal(id, '5');
        assert.equal(opts.uid, true);
        return q.size ? { size: raw.length } : { source: raw };
      },
      close() {},
    }),
  );
  const list = await mail({
    action: 'connect',
    host: 'imap.example.invalid',
    user: 'test',
    pass: 'mock',
  });
  assert.deepEqual(await mail({ action: 'state' }), { user: 'test', host: 'imap.example.invalid' });
  assert.equal(db.prepare('SELECT secret FROM mail_account').get().secret, 'sealed');
  await assert.rejects(mail({ action: 'read', uid: 6, session: list.session }));
  const message = await mail({ action: 'read', uid: 5, session: list.session });
  assert.equal(seen, 2);
  assert.match(message.text, /测试正文/);
  assert.equal(message.attachments.length, 2);
  assert.ok(!message.attachments[0].bytes);
  const input = { action: 'archive', token: message.token, indexes: [0] };
  await assert.rejects(mail({ ...input, indexes: [1] }));
  assert.equal((await mail(input)).added, 1);
  assert.equal(calls, 0);
  assert.equal((await mail({ ...input, analyze: true, base: 'mock', model: 'test' })).queued, 1);
  assert.equal(calls, 1);
  assert.equal(db.prepare('SELECT subject FROM mail_files').get().subject, 'Mock');
  assert.deepEqual(await readdir(root), []);
  await mail({ action: 'disconnect' });
  await assert.rejects(mail(input));
  assert.equal((await mail({ action: 'state' })).user, '');
  await rmdir(root);
  db.close();
});
test('manual document snapshots reject changed or deleted selections before transport', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(
    "CREATE TABLE resources(id TEXT,title TEXT,archive_no INTEGER,extracted TEXT,extract_truncated TEXT,deleted_at TEXT); INSERT INTO resources VALUES('a','A',1,'正文',NULL,NULL)",
  );
  let count = 0;
  const run = assistant(db, {}, async () => {
    count++;
    return Response.json({});
  });
  const opts = {
    base: 'http://localhost',
    model: 'mock',
    prompt: '问题',
    notes: [],
    history: [],
    manual: true,
  };
  await run('configure', opts);
  const sources = await run('documents', { ids: ['a'] });
  db.exec("UPDATE resources SET extracted='新正文'");
  await assert.rejects(run('ask', { ...opts, sources }), /已变化/);
  db.exec("UPDATE resources SET deleted_at='now'");
  await assert.rejects(run('ask', { ...opts, sources }), /无可用正文/);
  assert.equal(count, 0);
  db.close();
});

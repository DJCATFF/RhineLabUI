import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, writeFile, unlink, rmdir } from 'node:fs/promises';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';

const limit = 40 * 1024 * 1024;
const allowed = /\.(?:txt|csv|md|markdown|pdf|docx|xlsx|pptx)$/i;
type Account = { host: string; user: string; pass: string };
type Vault = { seal: (s: string) => string; unseal: (s: string) => string };
type Import = (
  root: string,
  files: string[],
) => Promise<{ ids: string[]; duplicates: number; skipped: number }>;
type Analyze = (files: string[], retry: string, base: string, model: string) => Promise<unknown>;
type Input = Partial<Account> & {
  action: string;
  uid?: number;
  session?: string;
  token?: string;
  indexes?: number[];
  analyze?: boolean;
  base?: string;
  model?: string;
  page?: number;
};
export async function parseMessage(raw: Buffer) {
  if (raw.length > limit) throw Error('邮件超过 40 MiB');
  const msg = await simpleParser(raw, {
    skipImageLinks: true,
    skipTextToHtml: true,
    maxHtmlLengthToParse: 2_000_000,
  });
  const attachments = msg.attachments.map((a, i) => {
    const name = (a.filename || '附件' + (i + 1))
      .normalize('NFKC')
      .replace(/[\\/:*?"<>|\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, '_')
      .replace(/^[. ]+|[. ]+$/g, '');
    const ok =
      allowed.test(name) &&
      name.length <= 150 &&
      !/^(con|nul|aux|prn|com\d|lpt\d)\s*\./i.test(name) &&
      a.content.length > 0;
    return { name, size: a.content.length, ok, bytes: a.content };
  });
  return {
    token: randomUUID(),
    subject: msg.subject || '无主题',
    from: msg.from?.text || '',
    date: msg.date?.toISOString() || '',
    text: (msg.text || '').slice(0, 200000),
    attachments,
  };
}
export function mailbox(
  db: DatabaseSync,
  vault: Vault,
  root: string,
  ingest: Import,
  analyze: Analyze,
  notify: () => void,
  create = (a: Account) =>
    new ImapFlow({
      host: a.host,
      port: 993,
      secure: true,
      auth: { user: a.user, pass: a.pass },
      logger: false,
      tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2' },
      disableAutoIdle: true,
      connectionTimeout: 15000,
      socketTimeout: 45000,
    }),
) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS mail_account(id INTEGER PRIMARY KEY,host TEXT,user TEXT,secret TEXT);CREATE TABLE IF NOT EXISTS mail_files(resource_id TEXT PRIMARY KEY REFERENCES resources(id) ON DELETE CASCADE,subject TEXT,sender TEXT,received TEXT)',
  );
  let active: Awaited<ReturnType<typeof parseMessage>> | undefined;
  const uids = new Set<number>();
  let session = '',
    validity = '',
    busy = false;
  function clear() {
    session = '';
    validity = '';
    uids.clear();
    active = undefined;
  }
  async function dispatch(p: Input) {
    const stored = db.prepare('SELECT host,user,secret FROM mail_account WHERE id=1').get();
    if (p.action === 'state') return { host: stored?.host || '', user: stored?.user || '' };
    if (p.action === 'disconnect') {
      clear();
      db.exec('DELETE FROM mail_account');
      return;
    }
    if (p.action === 'release') {
      clear();
      return;
    }
    if (p.action === 'archive') {
      const msg = active;
      if (
        !msg ||
        p.token !== msg.token ||
        !Array.isArray(p.indexes) ||
        !p.indexes.length ||
        p.indexes.length > 30
      )
        throw Error('请重新选择附件');
      const files = [...new Set(p.indexes)].map((i) =>
        Number.isSafeInteger(i) ? msg.attachments[i] : undefined,
      );
      if (files.some((f) => !f?.ok)) throw Error('附件格式不支持');
      if (p.analyze && !p.base) throw Error('请先配置 FAE 助手');
      await mkdir(root, { recursive: true });
      let added = 0,
        duplicates = 0,
        failed = 0,
        queued = 0;
      for (const f of files) {
        if (!f) continue;
        const folder = await mkdtemp(path.join(root, 'temp-'));
        const file = path.join(folder, f.name);
        try {
          await writeFile(file, f.bytes, { flag: 'wx' });
          const r = await ingest(root, [file]);
          duplicates += r.duplicates;
          failed += r.skipped;
          for (const id of r.ids) {
            db.prepare('INSERT INTO mail_files VALUES(?,?,?,?)').run(
              id,
              msg.subject,
              msg.from,
              msg.date,
            );
            added++;
            if (p.analyze) {
              try {
                await analyze([], id, p.base!, p.model!);
                queued++;
              } catch {
                /* Local archive remains available for retry. */
              }
            }
          }
        } catch {
          failed++;
        } finally {
          await unlink(file).catch(() => {});
          await rmdir(folder).catch(() => {});
        }
      }
      notify();
      return { added, duplicates, failed, queued };
    }
    const connecting = p.action === 'connect';
    if (!connecting && (!stored || !['list', 'read'].includes(p.action)))
      throw Error('请先连接邮箱');
    const host = String(connecting ? (p.host ?? '') : stored!.host)
      .trim()
      .toLowerCase();
    const user = String(connecting ? (p.user ?? '') : stored!.user).trim();
    if (!/^[a-z0-9.-]{1,253}$/.test(host) || !host.includes('.') || !user || user.length > 320)
      throw Error('请检查 IMAP 主机名和账号');
    const pass = connecting ? p.pass : vault.unseal(String(stored!.secret));
    if (!pass || typeof pass !== 'string' || pass.length > 4096) throw Error('请填写邮箱授权码');
    const secret = connecting ? vault.seal(pass) : '';
    const read = p.action === 'read';
    if (read && (!session || session !== p.session || !p.uid || !uids.has(p.uid)))
      throw Error('请刷新邮件列表');
    const client = create({ host, user, pass });
    client.on('error', () => {});
    try {
      await client.connect();
      const box = await client.mailboxOpen('INBOX', { readOnly: true });
      if (read) {
        if (String(box.uidValidity) !== validity) throw Error('stale');
        const meta = await client.fetchOne(String(p.uid), { size: true }, { uid: true });
        if (!meta || !meta.size || meta.size > limit) throw Error('size');
        const row = await client.fetchOne(
          String(p.uid),
          { source: { start: 0, maxLength: limit + 1 } },
          { uid: true },
        );
        if (!row || !row.source || row.source.length !== meta.size) throw Error('read');
        active = await parseMessage(row.source);
        return {
          ...active,
          attachments: active.attachments.map(({ name, size, ok }) => ({ name, size, ok })),
        };
      }
      const page = Number.isSafeInteger(p.page) && p.page! > 0 ? p.page! : 0;
      const end = box.exists - page * 30;
      const rows =
        end > 0
          ? await client.fetchAll(Math.max(1, end - 29) + ':' + end, {
              uid: true,
              envelope: true,
              size: true,
            })
          : [];
      if (connecting)
        db.prepare('INSERT OR REPLACE INTO mail_account VALUES(1,?,?,?)').run(host, user, secret);
      clear();
      session = randomUUID();
      validity = String(box.uidValidity);
      const messages = rows.reverse().map((r) => {
        uids.add(r.uid);
        const date = new Date(r.envelope?.date ?? '');
        return {
          uid: r.uid,
          subject: r.envelope?.subject || '无主题',
          from: r.envelope?.from?.[0]?.address || '',
          date: Number.isFinite(date.getTime()) ? date.toISOString() : '',
          size: r.size,
        };
      });
      return { session, messages, page, more: end > 30, user, host };
    } catch (e) {
      throw Error(
        e instanceof Error && e.message === 'size'
          ? '邮件不存在或超过 40 MiB'
          : '读取失败，请检查 IMAP 服务、授权码和网络，或刷新列表重试',
      );
    } finally {
      client.close();
    }
  }
  return async (p: Input) => {
    if (busy) throw Error('正在处理上一项邮箱操作');
    busy = true;
    try {
      return await dispatch(p);
    } finally {
      busy = false;
    }
  };
}

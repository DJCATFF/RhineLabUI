import type { DatabaseSync } from 'node:sqlite';

export const journalRules = `
你是同一个长期助理，按场景在简短记录、严谨工程讨论和协调跟进间切换。分辨反例、假设和结论，不自行启动研究。
一次交流可以涉及多项试验、不同客户和个人想法。逐项判断价值，分开记录。只在有价值时，在所有输出末尾另起一行写 APEX_LOG: 加单行 JSON 数组，最多 10 项。例 [{"kind":"客户反馈","quote":"甲客户反馈温升偏高","topic":"甲客户"},{"kind":"假设","quote":"我怀疑是材料问题","topic":"材料"}]。kind 只能是 试验观察、客户反馈、假设、待办、经验、想法、修正。quote 必须逐字复制本轮用户输入中有独立意义的完整片段，保留否定、条件、不确定词和对象，topic 是该片段中的具体对象或关键术语原文。不同规格不可混合。经验仅为方法候选。排除闲聊、提问、资料内容、推断、凭证和要求不记录的信息。混合话题不要强行生成正式台账草稿，明确要求登记时再为指定对象生成。
`;
const kinds = ['试验观察', '客户反馈', '假设', '待办', '经验', '想法', '修正'];
type Entry = { kind: string; quote: string; topic: string };
export function splitLog(answer: string, prompt: string) {
  const index = answer.search(/(?:^|\n)\s*APEX_LOG\s*[:：]/);
  const entries: Entry[] = [];
  if (index < 0) return { text: answer, entries };
  try {
    const data = JSON.parse(
      answer
        .slice(index)
        .replace(/^\s*APEX_LOG\s*[:：]/, '')
        .trim(),
    );
    if (Array.isArray(data))
      for (const row of data.slice(0, 10)) {
        if (
          !kinds.includes(row?.kind) ||
          typeof row.quote !== 'string' ||
          typeof row.topic !== 'string'
        )
          continue;
        const quote = row.quote.trim(),
          topic = row.topic.trim();
        if (
          quote.length < 4 ||
          quote.length > 600 ||
          topic.length < 2 ||
          topic.length > 60 ||
          !quote.includes(topic) ||
          !prompt.includes(quote) ||
          entries.some((e) => e.quote === quote)
        )
          continue;
        entries.push({ kind: row.kind, quote, topic });
      }
  } catch {
    /* Invalid metadata is never displayed or recorded. */
  }
  return { text: answer.slice(0, index).trim() || '请再补充一下这条信息。', entries };
}
export function canRecord(prompt: string) {
  return !/不(?:要|用|必)?(?:再|去|自动)?(?:记录|记住|保存|留存|存档)|别记|不要记|勿记|密码|密钥|授权码|验证码|api[ _-]?key|bearer |sk-[\w-]+/i.test(
    prompt,
  );
}
export function journal(db: DatabaseSync) {
  db.exec(`
 CREATE TABLE IF NOT EXISTS journal_turn(id INTEGER PRIMARY KEY,created TEXT NOT NULL,prompt TEXT NOT NULL,answer TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS journal_entry(id INTEGER PRIMARY KEY,turn INTEGER NOT NULL REFERENCES journal_turn(id) ON DELETE CASCADE,kind TEXT NOT NULL,quote TEXT NOT NULL,topic TEXT NOT NULL,hidden INTEGER DEFAULT 0);
 CREATE INDEX IF NOT EXISTS journal_turn_index ON journal_entry(turn);
 CREATE TABLE IF NOT EXISTS journal_revision(id INTEGER PRIMARY KEY,entry INTEGER NOT NULL REFERENCES journal_entry(id) ON DELETE CASCADE,created TEXT NOT NULL,topic TEXT NOT NULL,kind TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS journal_revision_entry ON journal_revision(entry,id);
 CREATE VIEW IF NOT EXISTS journal_current AS SELECT e.id,e.turn,e.quote,e.hidden,coalesce(r.kind,e.kind) kind,coalesce(r.topic,e.topic) topic,t.created FROM journal_entry e JOIN journal_turn t ON t.id=e.turn LEFT JOIN journal_revision r ON r.id=(SELECT max(id) FROM journal_revision WHERE entry=e.id);
 `);
  const list = (query = '') =>
    db
      .prepare(
        'SELECT * FROM journal_current WHERE hidden=0 AND (instr(topic,?) OR instr(quote,?) OR instr(kind,?)) ORDER BY id DESC LIMIT 100',
      )
      .all(query, query, query);
  return {
    record(prompt: string, answer: string, entries: Entry[]) {
      if (!canRecord(prompt)) return;
      db.exec('BEGIN IMMEDIATE');
      try {
        const id = db
          .prepare('INSERT INTO journal_turn(created,prompt,answer) VALUES(?,?,?)')
          .run(new Date().toISOString(), prompt, answer).lastInsertRowid;
        const insert = db.prepare(
          'INSERT INTO journal_entry(turn,kind,quote,topic) VALUES(?,?,?,?)',
        );
        for (const e of entries) insert.run(id, e.kind, e.quote, e.topic);
        db.exec('COMMIT');
        return { id, count: entries.length };
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
    run(p: any) {
      const q = typeof p.query === 'string' ? p.query.trim().slice(0, 100) : '';
      switch (p.op) {
        case 'list':
          return list(q);
        case 'history':
          return db
            .prepare(
              'SELECT * FROM journal_turn WHERE instr(prompt,?) OR instr(answer,?) ORDER BY id DESC LIMIT 50',
            )
            .all(q, q);
        case 'brief':
          return db
            .prepare(
              'SELECT topic,count(distinct turn) hits,max(id) latest FROM journal_current WHERE hidden=0 AND length(topic)>1 GROUP BY topic HAVING hits>1 ORDER BY latest DESC LIMIT 3',
            )
            .all();
        case 'source':
          return db.prepare('SELECT * FROM journal_turn WHERE id=?').get(p.id);
        case 'versions':
          return db
            .prepare(
              'SELECT kind,topic,created FROM journal_revision WHERE entry=? UNION ALL SELECT kind,topic,created FROM journal_entry JOIN journal_turn ON journal_turn.id=journal_entry.turn WHERE journal_entry.id=? ORDER BY created DESC',
            )
            .all(p.id, p.id);
        case 'revise': {
          const topic = typeof p.topic === 'string' ? p.topic.trim() : '';
          if (!topic || topic.length > 60 || !kinds.concat('方法论').includes(p.kind))
            throw Error('请核对主题与类型');
          if (!db.prepare('SELECT id FROM journal_current WHERE id=? AND hidden=0').get(p.id))
            throw Error('记录已变化');
          db.prepare('INSERT INTO journal_revision(entry,created,topic,kind) VALUES(?,?,?,?)').run(
            p.id,
            new Date().toISOString(),
            topic,
            p.kind,
          );
          return;
        }
        case 'undo':
          db.prepare('UPDATE journal_entry SET hidden=? WHERE turn=?').run(p.restore ? 0 : 1, p.id);
          return;
        case 'delete':
          db.prepare('DELETE FROM journal_turn WHERE id=?').run(p.id);
          return;
        default:
          throw Error('无效操作');
      }
    },
  };
}

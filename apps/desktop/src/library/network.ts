import type { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { initTrials } from './trials';
import { initWork } from './work';

const fields = ['customers', 'specs', 'experiments'] as const;
type Kind = (typeof fields)[number];
type Catalog = Record<Kind, string[]>;
function clean(s: string) {
  return s.normalize('NFKC').trim().replace(/\s+/g, ' ');
}
export function normalized(kind: Kind, raw: string) {
  const s = clean(raw);
  if (kind !== 'specs') return s.toLowerCase();
  // Preserve case-sensitive series codes, suffixes, tolerances and dimensions.
  return s
    .replace(/(\d)\s*(?:wv|v)(?![a-z])/gi, '$1V')
    .replace(/(\d)\s*[uμ][fF](?![a-z])/g, '$1µF')
    .replace(/^(\d+(?:\.\d+)?V)[\s/]*(\d+(?:\.\d+)?µF)$/, '$1 $2')
    .replace(/^(\d+(?:\.\d+)?µF)[\s/]*(\d+(?:\.\d+)?V)$/, '$2 $1');
}

export function initNetwork(db: DatabaseSync) {
  initTrials(db);
  initWork(db);
  db.exec(`
 CREATE TABLE IF NOT EXISTS dossiers(
 id TEXT PRIMARY KEY,kind TEXT NOT NULL,identity_key TEXT NOT NULL,label TEXT NOT NULL,
 note TEXT NOT NULL DEFAULT '',UNIQUE(kind,identity_key));
 CREATE TABLE IF NOT EXISTS dossier_links(
 resource_id TEXT NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
 dossier_id TEXT NOT NULL REFERENCES dossiers(id) ON DELETE CASCADE,
 quote TEXT NOT NULL,review TEXT NOT NULL DEFAULT 'pending',
 PRIMARY KEY(resource_id,dossier_id,quote));
 CREATE INDEX IF NOT EXISTS dossier_sources ON dossier_links(dossier_id,resource_id);
 CREATE TABLE IF NOT EXISTS network_imports(resource_id TEXT PRIMARY KEY REFERENCES resources(id) ON DELETE CASCADE);
 `);
  const rows = db
    .prepare(
      "SELECT resource_id,result FROM ai_inbox WHERE status='done' AND result IS NOT NULL AND NOT EXISTS(SELECT 1 FROM network_imports WHERE resource_id=ai_inbox.resource_id)",
    )
    .all();
  if (!rows.length) return;
  db.exec('BEGIN');
  try {
    for (const row of rows) {
      let data: Catalog;
      try {
        data = JSON.parse(String(row.result));
      } catch {
        continue;
      }
      if (
        fields.every((k) => Array.isArray(data?.[k]) && data[k].every((x) => typeof x === 'string'))
      )
        linkCatalog(db, String(row.resource_id), data);
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

// Run inside the same transaction as the analysis result, including backfill.
export function linkCatalog(db: DatabaseSync, id: string, data: Catalog) {
  const add = db.prepare(
    'INSERT OR IGNORE INTO dossiers(id,kind,identity_key,label) VALUES(?,?,?,?)',
  );
  const link = db.prepare(
    'INSERT OR IGNORE INTO dossier_links(resource_id,dossier_id,quote) SELECT ?,id,? FROM dossiers WHERE kind=? AND identity_key=?',
  );
  for (const kind of fields)
    for (const quote of data[kind]) {
      const value = normalized(kind, quote);
      if (!value) continue;
      let key = value,
        label = kind === 'specs' ? value : quote;
      if (kind === 'experiments') {
        const codes = quote.match(/\bEXP[-_][A-Z0-9]+(?:[-_][A-Z0-9]+)*\b/gi);
        // A condition alone is not a trial identifier. Never infer a batch from a temperature.
        if (codes?.length === 1 && data.customers.length === 1) {
          const code = codes[0].toUpperCase();
          label = code + ' · ' + data.customers[0];
          key = JSON.stringify(['code', normalized('customers', data.customers[0]), code]);
        } else {
          key = JSON.stringify(['source', id, value]);
          const row = db.prepare('SELECT archive_no FROM resources WHERE id=?').get(id);
          label = quote + ' · D-' + String(row?.archive_no).padStart(3, '0');
        }
      }
      add.run(randomUUID(), kind, key, label);
      link.run(id, quote, kind, key);
    }
  db.prepare('INSERT OR IGNORE INTO network_imports VALUES(?)').run(id);
}

export function network(
  db: DatabaseSync,
  p: {
    id?: string;
    resource?: string;
    query?: string;
    kind?: Kind;
    note?: string;
    review?: string;
    quote?: string;
  },
) {
  const { id, resource, kind, review, quote, note } = p;
  if (note !== undefined) {
    if (!id || typeof note !== 'string' || note.length > 4000) throw Error('备注限 4000 字');
    db.prepare('UPDATE dossiers SET note=? WHERE id=?').run(note, id);
  }
  if (review !== undefined) {
    if (!id || !resource || !quote || !['pending', 'confirmed', 'excluded'].includes(review))
      throw Error('关联参数无效');
    db.prepare(
      'UPDATE dossier_links SET review=? WHERE dossier_id=? AND resource_id=? AND quote=?',
    ).run(review, id, resource, quote);
  }
  if (resource && !id)
    return db
      .prepare(
        `SELECT DISTINCT d.id,d.kind,d.label,l.quote,l.review FROM dossiers d JOIN dossier_links l ON l.dossier_id=d.id JOIN resources r ON r.id=l.resource_id WHERE r.deleted_at IS NULL AND r.id=?`,
      )
      .all(resource);
  if (!id) {
    const q = String(p.query ?? '')
      .trim()
      .slice(0, 200);
    return db
      .prepare(
        `SELECT d.id,d.label,d.kind,count(DISTINCT CASE WHEN l.review!='excluded' THEN r.id END) AS total,
 max(r.created_at) AS recent FROM dossiers d JOIN dossier_links l ON d.id=l.dossier_id
 JOIN resources r ON r.id=l.resource_id WHERE r.deleted_at IS NULL AND (?='' OR d.kind=?)
 AND (?='' OR instr(lower(d.label),lower(?)) OR instr(lower(d.label),lower(?)) OR instr(lower(d.note),lower(?))
 OR EXISTS (SELECT 1 FROM dossier_links x JOIN resources s ON s.id=x.resource_id WHERE x.dossier_id=d.id AND s.deleted_at IS NULL AND (instr(lower(x.quote),lower(?)) OR instr(lower(s.title),lower(?)))))
 GROUP BY d.id ORDER BY recent DESC,d.label,d.id LIMIT 201`,
      )
      .all(kind ?? '', kind ?? '', q, q, normalized('specs', q), q, q, q);
  }
  const node = db.prepare('SELECT id,label,kind,note FROM dossiers WHERE id=?').get(id);
  if (!node) throw Error('未找到档案');
  const sources = db
    .prepare(
      `SELECT r.id,r.title,r.archive_no AS number,r.created_at AS created,l.quote,l.review
 FROM dossier_links l JOIN resources r ON l.resource_id=r.id WHERE l.dossier_id=? AND r.deleted_at IS NULL ORDER BY r.created_at DESC`,
    )
    .all(id);
  const related = db
    .prepare(
      `SELECT d.id,d.kind,d.label,count(DISTINCT r.id) AS total FROM dossier_links l
 JOIN resources r ON r.id=l.resource_id JOIN dossier_links b ON b.resource_id=r.id
 JOIN dossiers d ON b.dossier_id=d.id
 WHERE l.dossier_id=? AND d.id<>? AND l.review!='excluded' AND b.review!='excluded' AND r.deleted_at IS NULL
 GROUP BY d.id ORDER BY total DESC,d.label`,
    )
    .all(id, id);
  return { ...node, sources, related };
}

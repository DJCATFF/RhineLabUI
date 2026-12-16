import type { DatabaseSync } from 'node:sqlite';
import { normalized } from './network';
import { currentTrials } from './trials';
import { latestWork, describe, deadline, localDay } from './work';

const kinds = { customers: '客户', specs: '规格', experiments: '试验' };
type Link = { kind: keyof typeof kinds; label: string; quote: string; review: string };
type Candidate = {
  id: string;
  number: number;
  links: Link[];
  score: number;
  focus: string;
  customer: boolean;
};
const units = /(?<![\d.])\d+(?:\.\d+)?(?:V|µF)(?![a-z])/gi;
const trials = /\bEXP[-_][a-z0-9]+(?:[-_][a-z0-9]+)*\b/gi;

function keywords(prompt: string) {
  const terms = new Set<string>();
  for (const part of prompt
    .normalize('NFKC')
    .toLowerCase()
    .match(/[\p{Script=Han}]+|[a-z0-9μ]+(?:[-_][a-z0-9]+)*/gu) ?? []) {
    if (/^[a-z0-9μ]/.test(part)) {
      if (part.length > 1) terms.add(part);
    } else
      for (let i = 0; i + 1 < part.length; i++) {
        const pair = part.slice(i, i + 2);
        if (
          !/哪些|什么|如何|有没有|有哪|有没|没有|客户|产品|规格|试验|实验|资料|情况|历史|记录|报告|帮我|请问|总结|一下|结果|相关|最近|目前|的试|的规|的产/.test(
            pair,
          )
        )
          terms.add(pair);
      }
  }
  return [...terms].slice(-32);
}

export function retrieve(db: DatabaseSync, prompt: string) {
  const query = normalized('specs', prompt).toLowerCase();
  const terms = keywords(prompt);
  const ratings = query.match(units) ?? [];
  const codes = query.match(trials) ?? [];
  const numbers = [...query.matchAll(/\bd-(\d+)\b/g)].map((m) => Number(m[1]));
  const trialIds = [...query.matchAll(/\bt-(\d+)\b/g)].map((m) => Number(m[1]));
  const ledger = currentTrials(db);
  const candidates = new Map<string, Candidate>();
  function get(id: string, number: number) {
    let item = candidates.get(id);
    if (!item) {
      item = { id, number, links: [], score: 0, focus: '', customer: false };
      candidates.set(id, item);
    }
    return item;
  }
  // Each document is a shared source, not proof that two entities are related.
  const rows = db.prepare(
    'SELECT r.id,r.archive_no AS number,d.kind,d.label,l.quote,l.review FROM dossier_links l JOIN dossiers d ON d.id=l.dossier_id JOIN resources r ON r.id=l.resource_id WHERE r.deleted_at IS NULL ORDER BY r.archive_no,d.kind,d.label,l.quote',
  );
  const excluded = new Set<string>();
  const customers = new Set<string>();
  for (const row of rows.iterate()) {
    const { id, number, ...link } = row as unknown as Link & { id: string; number: number };
    const label = normalized('specs', link.label).toLowerCase();
    const exact = label.length >= 2 && query.includes(label);
    if (link.kind === 'customers' && exact) customers.add(label);
    if (link.review === 'excluded') {
      excluded.add(id);
      continue;
    }
    const item = get(id, number);
    item.links.push(link);
    let points = 0;
    if (link.kind === 'customers' && exact) {
      item.customer = true;
      points = 60;
    }
    if (link.kind === 'specs') {
      const parts: string[] = label.match(units) ?? [];
      if (ratings.length && ratings.every((r) => parts.includes(r))) points = 30;
      else if (!ratings.length && exact) points = 25;
    }
    if (link.kind === 'experiments') {
      const ids: string[] = label.match(trials) ?? [];
      if (codes.some((code) => ids.includes(code))) points = 45;
      else if (!codes.length)
        points = Math.min(20, terms.filter((t) => link.quote.toLowerCase().includes(t)).length * 5);
    }
    if (points) {
      item.score += points + (link.review === 'confirmed' ? 2 : 0);
      if (!item.focus || link.kind !== 'customers') item.focus = link.quote;
    }
  }
  for (const t of ledger) {
    const customer = normalized('specs', t.customer).toLowerCase();
    if (customer && query.includes(customer)) customers.add(customer);
  }
  const records = latestWork(db);
  for (const r of records) {
    const name = normalized('specs', r.data.customer || '').toLowerCase();
    if (name && query.includes(name)) customers.add(name);
  }
  const scoped = customers.size > 0;
  const requested = [...query.matchAll(/\b([vfb])-([0-9]+)\b/g)].map(
    (m) => m[1].toUpperCase() + '-' + m[2].padStart(3, '0'),
  );
  const explicit = requested.length || trialIds.length || numbers.length;
  const today = localDay();
  const notes = records
    .flatMap((r) => {
      const d = r.data;
      const direct = requested.includes(r.code);
      if (explicit && !direct) return [];
      const name = normalized('specs', d.customer || '').toLowerCase();
      const text = normalized('specs', Object.values(d).join(' ')).toLowerCase();
      const due = deadline(r);
      const kind = { V: '拜访纪要', F: '跟进事项', B: '技术宣导' }[r.kind];
      const intent = {
        V: /拜访|纪要|客户需求|会谈/,
        F: /跟进|待办|承诺|反馈|到期|逾期/,
        B: /宣导|架构|培训|待办|逾期/,
      }[r.kind].test(query);
      const values = new Set(text.match(units));
      if (
        !direct &&
        ((scoped && !customers.has(name)) ||
          !ratings.every((v) => values.has(v)) ||
          (codes.length && !codes.some((c) => text.match(trials)?.includes(c))) ||
          (query.includes('逾期') && (!due || due >= today)) ||
          (/待办|待跟进|未完成/.test(query) && !due) ||
          (query.includes('已完成') && d.status !== '已完成') ||
          (query.includes('今天') && (due || d.date) !== today))
      )
        return [];
      const score = direct
        ? 500
        : (intent ? 60 : 0) +
          (scoped ? 40 : 0) +
          (ratings.length ? 25 : 0) +
          terms.filter((t) => text.includes(t)).length * 3;
      if (!score) return [];
      const links = [
        kind + ' · 第 ' + r.version + ' 版',
        d.visit,
        d.trial,
        d.document,
        due && due < today ? '已逾期' : '',
      ].filter(Boolean);
      return [
        {
          score,
          source: {
            code: r.code,
            id: r.code,
            title: (d.title || [d.customer, d.date, d.contact].join(' · ')).slice(0, 240),
            links,
            excerpt: describe(r, 350),
          },
        },
      ];
    })
    .sort((a, b) => b.score - a.score)
    .map((x) => x.source);
  if (requested.length && !trialIds.length && !numbers.length) return notes.slice(0, 5);
  if(!explicit&&/待跟进|未完成的跟进|跟进待办/.test(query))return notes.filter(n=>n.code.startsWith('F-')).slice(0,5);
  const stage = ['计划中', '进行中', '暂停', '已完成', '已终止'].find((s) => query.includes(s));
  const overview =
    /(?:有哪些|最近|目前|当前|汇总|全部|所有|进度|进展)/.test(query) &&
    /试验|实验|项目/.test(query);
  const trialsFound = ledger
    .flatMap((t) => {
      const direct = trialIds.includes(t.id);
      const customer = normalized('specs', t.customer).toLowerCase();
      const spec = normalized('specs', t.spec).toLowerCase();
      const title = [t.project, t.name].join(' · ');
      const text = normalized(
        'specs',
        [
          title,
          t.batch,
          t.conditions,
          t.defect,
          t.materials,
          t.target,
          t.progress,
          t.result,
          t.next,
          t.status,
        ].join(' '),
      ).toLowerCase();
      const values = new Set(spec.match(units));
      const ids = new Set(text.match(trials));
      if (
        !direct &&
        (numbers.length ||
          trialIds.length ||
          (scoped && !customers.has(customer)) ||
          !ratings.every((r) => values.has(r)) ||
          (codes.length && !codes.some((c) => ids.has(c))))
      )
        return [];
      const overdue =
        t.due &&
        !['已完成', '已终止'].includes(t.status) &&
        new Date(t.due + 'T23:59:59.999') < new Date();
      if (!direct && query.includes('逾期') && !overdue) return [];
      if (!direct && /待办|未完成/.test(query) && ['已完成', '已终止'].includes(t.status))
        return [];
      if (!direct && query.includes('今天') && t.due !== today) return [];
      if (!direct && stage && stage !== t.status) return [];
      const score = direct
        ? 200
        : (overview || stage || (t.due && /待办|到期/.test(query)) ? 1 : 0) +
          (scoped ? 60 : 0) +
          (ratings.length ? 30 : 0) +
          (codes.length ? 45 : 0) +
          (query.includes('逾期') && overdue ? 30 : 0) +
          terms.filter((term) => text.includes(term) || spec.includes(term)).length * 4;
      if (!score) return [];
      const code = 'T-' + String(t.id).padStart(3, '0');
      const excerpt = Object.entries({
        客户: t.customer,
        规格: t.spec,
        批次: t.batch,
        状态: t.status + (overdue ? '（已逾期）' : ''),
        投入: t.started,
        预计完成: t.due,
        材料: t.materials,
        条件: t.conditions,
        缺陷: t.defect,
        目标: t.target,
        进展: t.progress,
        实测结果: t.result,
        后续: t.next,
      })
        .filter(([, value]) => value)
        .map(
          ([label, value]) =>
            label + ' · ' + (value.length > 220 ? value.slice(0, 220) + '…' : value),
        )
        .join('\n');
      return [
        {
          score,
          source: {
            id: code,
            code,
            title: title.slice(0, 240),
            links: ['手工试验台账 · 第 ' + t.version + ' 版 · ' + t.updated],
            excerpt,
          },
        },
      ];
    })
    .sort((a, b) => b.score - a.score)
    .map((t) => t.source);
  if (trialIds.length && !numbers.length) return [...notes, ...trialsFound].slice(0, 5);
  if (terms.length) {
    // Mirror the existing per-character Han index. Only title and body are quoted.
    const match = terms
      .map((t) => '"' + (/^\p{Script=Han}/u.test(t) ? [...t].join(' ') : t) + '"')
      .join(' OR ');
    const hits = db
      .prepare(
        'SELECT r.id,r.archive_no AS number FROM search_fts JOIN resources r ON r.archive_no=search_fts.rowid WHERE search_fts MATCH ? AND r.deleted_at IS NULL ORDER BY rank,r.archive_no DESC LIMIT 40',
      )
      .all('{title body} : (' + match + ')');
    hits.forEach(({ id, number }, i) => {
      get(String(id), Number(number)).score += 10 - i / 5;
    });
  }
  for (const number of numbers.slice(0, 5)) {
    const row = db
      .prepare('SELECT id FROM resources WHERE archive_no=? AND deleted_at IS NULL')
      .get(number);
    if (row) get(String(row.id), number).score += 200;
  }
  const read = db.prepare('SELECT title,extracted FROM resources WHERE id=?');
  const result = [];
  for (const item of [...candidates.values()]
    .filter((c) => c.score > 0 && !excluded.has(c.id))
    .sort((a, b) => b.score - a.score || b.number - a.number)) {
    const direct = numbers.includes(item.number);
    if (!direct && scoped && !item.customer && item.links.some((l) => l.kind === 'customers'))
      continue;
    if (!direct && numbers.length) continue;
    const row = read.get(item.id)!;
    const title = String(row.title).slice(0, 240),
      body = String(row.extracted ?? '');
    if (!direct && ((scoped && !item.customer) || codes.length || ratings.length)) {
      const text = normalized('specs', title + ' ' + body).toLowerCase();
      if (scoped && !item.customer && ![...customers].some((name) => text.includes(name))) continue;
      const present = new Set(text.match(trials));
      if (codes.length && !codes.some((code) => present.has(code))) continue;
      const values = new Set(text.match(units));
      if (!ratings.every((r) => values.has(r))) continue;
    }
    const lower = body.toLowerCase();
    const positions = terms.map((t) => lower.indexOf(t)).filter((n) => n >= 0);
    const focus = item.focus ? lower.indexOf(item.focus.toLowerCase()) : -1;
    if (focus >= 0) positions.unshift(focus);
    // Prefer the passage where several distinct question terms occur together.
    const density = (at: number) => positions.filter((n) => n >= at - 180 && n < at + 670).length;
    const at = positions.sort((a, b) => density(b) - density(a))[0] ?? 0;
    const start = Math.max(0, at - 180);
    const excerpt =
      (start ? '…' : '') + body.slice(start, start + 850) + (body.length > start + 850 ? '…' : '');
    const links = item.links
      .slice(0, 12)
      .map(
        (l) =>
          kinds[l.kind] +
          '（' +
          (l.review === 'confirmed' ? '已确认' : '待核对') +
          '）' +
          l.quote.slice(0, 180),
      );
    result.push({
      id: item.id,
      code: 'D-' + String(item.number).padStart(3, '0'),
      title,
      links,
      excerpt,
    });
    if (result.length === 5) break;
  }
  const take = Math.min(trialsFound.length, Math.max(3, 5 - result.length));
  const sources = [...trialsFound.slice(0, take), ...result];
  if (!notes.length) return sources.slice(0, 5);
  const slots = Math.max(2, 5 - sources.length);
  return [
    ...notes.slice(0, slots),
    ...trialsFound.slice(0, 2),
    ...result,
    ...trialsFound.slice(2),
  ].slice(0, 5);
}

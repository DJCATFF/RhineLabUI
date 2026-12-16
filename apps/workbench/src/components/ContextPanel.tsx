import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import type { ResourceDetail } from '../types';
import { memoryIndex } from '../memory-search';
import { journal, type Entry } from './Journal';
import './context-panel.css';

function localDate(value: string) {
  return new Date(value).toLocaleDateString('sv-SE');
}
type Source = { id: string; title: string; code: string; excerpt: string; links: string[] };
const labels = { customers: '客户', specs: '规格', experiments: '试验' };
type Link = {
  id: string;
  label: string;
  kind: keyof typeof labels;
  review: 'confirmed' | 'pending' | 'excluded';
  quote: string;
};
function network<T>(input: object) {
  return window.desk!.assistant('network', input) as Promise<T>;
}
function Preview({
  id,
  read,
  dossier,
}: {
  id: string;
  read: (f: ResourceDetail) => void;
  dossier: (id: string) => void;
}) {
  const file = useQuery({ queryKey: ['resource', id], queryFn: () => api.get(id), staleTime: 0 });
  const links = useQuery({
    queryKey: ['network', 'source', id],
    queryFn: () => network<Link[]>({ resource: id }),
  });
  const d = file.data;
  if (file.isError || d?.deletedAt) return <p>资料已移除或暂时无法读取</p>;
  if (!d) return <p>读取中…</p>;
  const summary = d.analysis?.result?.summary || d.summary;
  return (
    <div className="evidence-preview">
      <small>{summary ? '摘要' : '正文节选'}</small>
      <p>{summary || d.extracted?.slice(0, 360) || '暂无可预览的正文'}</p>
      {links.isError && <small>关联档案读取失败</small>}
      {links.data
        ?.filter((l) => l.review !== 'excluded')
        .map((l) => (
          <button
            className="evidence-link"
            key={l.id + l.quote}
            onClick={() => dossier(l.id)}
            title={l.quote}
          >
            {labels[l.kind]} · {l.label}　{l.review === 'confirmed' ? '已确认' : '待核对'} ↗
          </button>
        ))}
      <button className="evidence-read" onClick={() => read(d)}>
        阅读原文 ↗
      </button>
    </div>
  );
}
export function ContextPanel({
  question,
  drafting,
  sources,
  pinned,
  busy,
  add,
  close,
  read,
  dossier,
  visit,
  topic,
}: {
  question: string;
  drafting: boolean;
  sources: Source[];
  pinned: string[];
  busy: boolean;
  add: (ids: string[]) => void;
  close: () => void;
  read: (f: ResourceDetail) => void;
  dossier: (id: string) => void;
  visit: (s: Source) => void;
  topic: (t: string) => void;
}) {
  const [input, write] = useState(''),
    [query, search] = useState(''),
    [expanded, expand] = useState(''),
    [checked, check] = useState<Record<string, string>>({});
  useEffect(() => {
    const timer = setTimeout(() => search(input.trim()), 200);
    return () => clearTimeout(timer);
  }, [input]);
  const files = useQuery({
    queryKey: ['evidence', 'files', query],
    queryFn: () => api.list({ view: 'all', limit: 30, search: query }),
    staleTime: 0,
  });
  const memories = useQuery({
    queryKey: ['journal', 'list', query],
    queryFn: () => journal<Entry[]>('list', { query }),
    staleTime: 0,
  });
  const matches = useQuery({
    queryKey: ['network', 'list', query, ''],
    queryFn: () => network<(Link & { total: number })[]>({ query, kind: '' }),
    enabled: !!query,
  });
  const entries = memories.data ?? [];
  const related =
    !query && question
      ? memoryIndex(entries.map((e) => ({ ...e, body: e.topic + ' ' + e.quote })))(question)
      : [];
  const timeline = related.length
    ? related.sort((a, b) => b.id - a.id)
    : entries.slice(0, query ? 12 : 3);
  const docs = query ? [] : sources.filter((s) => s.code.startsWith('D-'));
  const records = query ? [] : sources.filter((s) => !s.code.startsWith('D-'));
  const list = docs.length
    ? docs
    : (files.data?.items ?? [])
        .filter((f) => !f.deletedAt)
        .map((f) => ({
          id: f.id,
          title: f.title,
          code: 'D-' + String(f.archiveNo).padStart(3, '0'),
          excerpt: f.hit?.snippet || [f.ext, localDate(f.createdAt)].filter(Boolean).join(' · '),
        }));
  const ids = Object.keys(checked).filter((id) => !pinned.includes(id));
  useEffect(() => {
    if (pinned.length)
      check((prev) =>
        Object.fromEntries(Object.entries(prev).filter(([id]) => !pinned.includes(id))),
      );
  }, [pinned.join(',')]);
  function select(id: string, title: string) {
    check((prev) => {
      const next = { ...prev };
      if (id in next) delete next[id];
      else next[id] = title;
      return next;
    });
  }
  return (
    <aside
      id="related-panel"
      aria-label="相关资料"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          if (input) write('');
          else close();
        }
      }}
    >
      <div className="evidence-heading">
        <strong>相关资料</strong>
        <button aria-label="收起相关资料" onClick={close}>
          ×
        </button>
      </div>
      <input
        type="search"
        aria-label="搜索本地资料"
        placeholder="搜索客户、规格、试验或文件"
        maxLength={100}
        value={input}
        onChange={(e) => write(e.target.value)}
      />
      <div className="evidence-scroll" key={query}>
        {query && !!matches.data?.length && (
          <>
            <h3>业务档案</h3>
            {matches.data
              .filter((m) => m.total > 0)
              .slice(0, 6)
              .map((m) => (
                <button className="evidence-link" key={m.id} onClick={() => dossier(m.id)}>
                  {labels[m.kind]} · {m.label}　{m.total} 份 ↗
                </button>
              ))}
          </>
        )}
        {matches.isError && query && <p>业务档案读取失败</p>}
        {!!records.length && (
          <>
            <h3>{drafting ? '匹配的工作记录' : '上轮提供的工作记录'}</h3>
            {records.map((s) => (
              <button key={s.code} className="evidence-link" onClick={() => visit(s)}>
                {s.code}　{s.title} ↗
              </button>
            ))}
          </>
        )}
        {timeline.length > 0 && (
          <>
            <h3>{query ? '匹配的记忆' : related.length ? '相关记忆' : '最近记忆'}</h3>
            <ol>
              {timeline.map((e) => (
                <li key={e.id}>
                  <button onClick={() => topic(e.topic)}>
                    <small>
                      {localDate(e.created)}　{e.kind}
                    </small>
                    <b>{e.topic} ↗</b>
                    <span>{e.quote}</span>
                  </button>
                </li>
              ))}
            </ol>
          </>
        )}
        {memories.isError && <p>记忆读取失败</p>}
        <h3>
          {query
            ? '文件搜索结果'
            : docs.length
              ? drafting
                ? '匹配的资料'
                : '上轮提供的资料'
              : '最近入库'}
          <small>{docs.length || files.data?.total || 0}</small>
        </h3>
        {!docs.length && files.isError ? (
          <button onClick={() => void files.refetch()}>读取失败，重试</button>
        ) : !docs.length && files.isPending ? (
          <p>正在读取…</p>
        ) : !list.length ? (
          <p>{query ? '没有匹配的文件' : '还没有入库文件'}</p>
        ) : (
          list.map((f) => (
            <div key={f.id} className="evidence-file">
              <input
                type="checkbox"
                aria-label={'选择 ' + f.title}
                checked={pinned.includes(f.id) || ids.includes(f.id)}
                disabled={
                  busy ||
                  pinned.includes(f.id) ||
                  (!ids.includes(f.id) && ids.length + pinned.length >= 5)
                }
                onChange={() => select(f.id, f.title)}
              />
              <button
                aria-expanded={expanded === f.id}
                onClick={() => expand(expanded === f.id ? '' : f.id)}
              >
                <small>
                  {f.code}　{pinned.includes(f.id) ? '已加入' : expanded === f.id ? '收起' : '预览'}
                </small>
                <b>{f.title}</b>
                <span>{f.excerpt}</span>
              </button>
              {expanded === f.id && <Preview id={f.id} read={read} dossier={dossier} />}
            </div>
          ))
        )}
        {!docs.length && (files.data?.total ?? 0) > 30 && <p>显示前 30 份，请缩小搜索范围。</p>}
      </div>
      <div className="evidence-actions">
        {ids.length > 0 && <small>加入后可预览，发送时才提交给 AI</small>}
        {ids.map((id) => (
          <button key={id} disabled={busy} onClick={() => select(id, checked[id])}>
            ×　{checked[id]}
          </button>
        ))}
        <button
          className="evidence-add"
          disabled={busy || !ids.length || ids.length + pinned.length > 5}
          onClick={() => add(ids)}
        >
          {ids.length ? '添加到对话 · ' + ids.length + ' 份' : '勾选文件加入对话'}
        </button>
      </div>
    </aside>
  );
}

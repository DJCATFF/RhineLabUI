import { ContextPanel } from './ContextPanel';
import { createPortal } from 'react-dom';
import { Brief, Clock, Emblem, Rolling, type BriefProps } from './Home';
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { combine, type TrialNote } from './chat-trial';
import { ChatTrial } from './ChatTrial';
import { Journal, journal, type Entry } from './Journal';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { memoryIndex } from '../memory-search';
import { api } from '../api';
import type { ResourceDetail } from '../types';
import './assistant.css';
const Reply = lazy(() => import('./Reply'));

type Memory = { id: string; body: string; updated: string };
type State = { base: string; model: string; hasKey: boolean; memories: Memory[] };
type Source = { id: string; code: string; title: string; links: string[]; excerpt: string };
type Turn = {
  saved?: { id: number; count: number; undone?: boolean };
  logError?: boolean;
  role: 'assistant' | 'user';
  content: string;
  suggestions?: string[];
  sources?: Source[];
  trial?: TrialNote;
};
function preview(s: Source) {
  return <p>{[...s.links, s.excerpt || '无可用正文'].join('\n')}</p>;
}
const templates = {
  拜访纪要: '请整理拜访日期、客户、对象、需求、承诺和跟进期限。未知项列为待确认。\n',
  试验对比:
    '按规格和批次对比材料配套、现有缺陷、测试条件、目标和改善方向，分开列出实测数据与假设。\n',
  技术宣导:
    '整理内部宣导提纲，对比当前与未来架构、对电容器的要求、产品差距和验证计划，标注证据缺口。\n',
  文档归类: '建议归档类别和标签，提取主要内容、相关客户、规格、关键数据和待办。请注明资料依据。\n',
};
export function Assistant({
  context,
  readFile,
  dossier,
  addFiles,
  open,
  inline,
  schedule,
  go,
  close,
  resource,
  openSource,
  openTrial,
  openWork,
  draftWork,
}: {
  open: boolean;
  inline: boolean;
  readFile: (file: ResourceDetail) => void;
  dossier: (id: string) => void;
  addFiles: (ids: string[]) => void;
  schedule: BriefProps['schedule'];
  go: BriefProps['go'];
  context?: {
    ids?: string[];
    text?: string;
    mail?: boolean;
    settings?: boolean;
    journal?: string;
  };
  close: () => void;
  resource?: ResourceDetail | null;
  openSource: (id: string) => void;
  openTrial: (id: number) => void;
  openWork: (code: string) => void;
  draftWork: (kind: 'B' | 'V' | 'F', body: string) => void;
}) {
  const dialog = useRef<HTMLElement | null>(null);
  const [panel, togglePanel] = useState(false);
  const [pending, setPending] = useState('');
  const [rail, setRail] = useState<HTMLElement | null>(null);
  useEffect(() => setRail(document.getElementById('chat-rail')), []);
  const modal = open && !inline;
  const client = useQueryClient();
  const [record, recording] = useState(localStorage.getItem('apex-log') !== 'off');
  const [topic, setTopic] = useState('');
  function mark(id: number, removed = false, undone = false) {
    const update = (list: Turn[]) =>
      list.map((t) =>
        t.saved?.id === id ? { ...t, saved: removed ? undefined : { ...t.saved, undone } } : t,
      );
    chat(update);
    store((old) => old.map(update));
    void client.invalidateQueries({ queryKey: ['journal'] });
  }
  const [state, set] = useState<State>({ base: '', model: '', hasKey: false, memories: [] });
  const [tab, show] = useState('对话'),
    [error, fail] = useState(''),
    [busy, wait] = useState(false);
  const [draft, write] = useState(''),
    [id, edit] = useState(''),
    [prompt, ask] = useState('');
  const [turns, chat] = useState<Turn[]>([]),
    [notes, pick] = useState<string[]>([]);
  const [suggest, enableSuggestions] = useState(false);
  const [sessions, store] = useState<Turn[][]>([]);
  const [files, drop] = useState<File[]>([]);
  const [manual, pin] = useState<Source[]>([]);
  const [incoming, receive] = useState(false);
  const [notice, notify] = useState('');
  const tools = useRef<HTMLDetailsElement>(null);
  function switchSession(index = -1) {
    const next = sessions[index] ?? [];
    if (
      (prompt || excerpt || files.length || manual.length) &&
      !confirm('切换对话将清空未发送的输入和附件，继续？')
    )
      return;
    togglePanel(false);
    store([...(turns.length ? [turns] : []), ...sessions.filter((_, i) => i !== index)]);
    reset();
    chat(next);
    show('对话');
  }
  async function importFiles() {
    wait(true);
    fail('');
    try {
      const r = await window.desk!.inbox(files, undefined, state.base, state.model);
      notify(
        '收件箱已接收 ' +
          r.ids.length +
          ' 份，重复 ' +
          r.duplicates +
          ' 份，跳过 ' +
          r.skipped +
          ' 份。分析后可按关键词引用。',
      );
      drop([]);
    } catch (e) {
      fail(String(e).split('Error: ').pop()!);
    } finally {
      wait(false);
    }
  }
  const [candidate, selectCandidate] = useState('');
  const [found, setFound] = useState<{ query: string; rows: Source[]; failed?: boolean }>();
  const [excluded, exclude] = useState<string[]>([]);
  const query = open && tab === '对话' && !manual.length ? prompt.trim() : '';
  const recent = useQuery({
    queryKey: ['journal', 'list', ''],
    queryFn: () => journal<Entry[]>('list'),
    enabled: !!query,
  });
  const recall = useMemo(
    () => memoryIndex((recent.data ?? []).map((e) => ({ body: e.topic + ' · ' + e.quote, e }))),
    [recent.data],
  );
  useEffect(() => {
    setFound(undefined);
    if (!query) return;
    let active = true;
    const timer = setTimeout(() => {
      window
        .desk!.assistant('retrieve', { prompt: query })
        .then((rows) => {
          if (active) setFound({ query, rows: rows as Source[] });
        })
        .catch(() => {
          if (active) setFound({ query, rows: [], failed: true });
        });
    }, 300);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query]);
  const rows = found?.query === query ? found.rows : [];
  const selected = rows.filter((s) => !excluded.includes(s.id));
  async function visit(s: Source) {
    if (/^[VFB]-/.test(s.code)) return openWork(s.code);
    if (s.code.startsWith('T-')) return openTrial(Number(s.code.slice(2)));
    const current = await api.get(s.id).catch(() => null);
    if (!current || current.deletedAt) fail('来源已移除或无法打开，可展开本轮摘录核对。');
    else openSource(s.id);
  }
  const find = useMemo(() => memoryIndex(state.memories), [state.memories]);
  const matches = useMemo(() => find(prompt), [find, prompt]);
  const dismiss = (quote: string) =>
    chat((prev) =>
      prev.map((t) => ({ ...t, suggestions: t.suggestions?.filter((q) => q !== quote) })),
    );
  const [excerpt, attach] = useState(''),
    [base, host] = useState(''),
    [model, name] = useState(''),
    [key, token] = useState('');
  const related = query && !excerpt ? recall(query).filter(({ e }) => e.quote !== query) : [];
  const reset = () => {
    pin([]);
    drop([]);
    notify('');
    exclude([]);
    selectCandidate('');
    edit('');
    write('');
    chat([]);
    pick([]);
    attach('');
    ask('');
    fail('');
  };
  async function run(action: string, input?: unknown, sources?: Source[]) {
    if (action === 'ask') setPending(prompt);
    wait(true);
    fail('');
    try {
      const result = await window.desk!.assistant(action, input);
      if (action === 'ask') {
        const reply =
          typeof result === 'string'
            ? { answer: result, suggestions: [] }
            : (result as {
                answer: string;
                suggestions: string[];
                saved?: Turn['saved'];
                logError?: boolean;
                trial?: {
                  fields: Record<string, string>;
                  continuation: boolean;
                  kind?: TrialNote['kind'];
                  replace?: boolean;
                };
              });
        if ('saved' in reply && reply.saved)
          void client.invalidateQueries({ queryKey: ['journal'] });
        chat((prev) => {
          const last = prev[prev.length - 1]?.trial;
          const trial = reply.trial ? combine(last, reply.trial) : undefined;
          const merged = trial?.merged;
          return [
            ...prev.map((t, i) =>
              merged && i === prev.length - 1 ? { ...t, trial: undefined } : t,
            ),
            { role: 'user', content: prompt },
            {
              role: 'assistant',
              content: reply.answer,
              saved: 'saved' in reply ? reply.saved : undefined,
              logError: 'logError' in reply ? reply.logError : false,
              trial,
              sources,
              suggestions: reply.suggestions.filter(
                (q) => !state.memories.some((m) => m.body === q),
              ),
            },
          ];
        });
        if (tools.current) tools.current.open = false;
        pin([]);
        ask('');
        exclude([]);
        attach('');
        pick([]);
      } else {
        const next = result as State;
        set(next);
        if (['state', 'configure', 'disconnect'].includes(action)) {
          host(next.base);
          name(next.model);
          token('');
          if (action === 'disconnect' || (action === 'configure' && state.base)) {
            reset();
            store([]);
          }
          if (action !== 'state') show(next.base ? '对话' : '接口设置');
        } else {
          if (action === 'remember' && candidate) {
            dismiss(candidate);
            show('对话');
          }
          selectCandidate('');
          pick([]);
          edit('');
          write('');
        }
      }
    } catch (e) {
      fail(String(e).split('Error: ').pop()!);
    } finally {
      setPending('');
      wait(false);
    }
  }
  useEffect(() => {
    if (open) {
      if (dialog.current instanceof HTMLDialogElement) dialog.current.showModal();
      if (!state.base && !busy) void run('state');
    } else {
      if (dialog.current instanceof HTMLDialogElement) dialog.current.close();
      token('');
    }
  }, [open, modal]);
  useEffect(() => {
    if (!context) return;
    if (busy) {
      fail('上一项操作尚未完成，请稍后重新添加');
      return;
    }
    if (context.journal !== undefined) {
      setTopic(context.journal);
      show('整理');
      return;
    }
    show('对话');
    if (context.settings) {
      show('接口设置');
      return;
    }
    if (context.mail && context.text) {
      if (
        (prompt || excerpt || files.length || manual.length) &&
        !confirm('邮件分析会开启独立对话，清空未发送的输入和附件。继续？')
      )
        return;
      if (turns.length) store((prev) => [turns, ...prev]);
      reset();
      attach(context.text);
      ask('请分析这段邮件，提炼需求、待办和期限。');
      return;
    }
    if (context.text) {
      if (excerpt && !confirm('替换当前待发送摘录？')) return;
      attach(context.text);
      if (!prompt) ask('请分析这段选文。');
      return;
    }
    if (!context.ids) return;
    let active = true;
    receive(true);
    const ids = [...new Set([...manual.map((s) => s.id), ...context.ids])];
    window
      .desk!.assistant('documents', { ids })
      .then((result) => {
        if (active) pin(result as Source[]);
      })
      .catch((e) => {
        if (active) fail(String(e).split('Error: ').pop()!);
      })
      .finally(() => {
        if (active) receive(false);
      });
    return () => {
      active = false;
    };
  }, [context]);
  useEffect(() => {
    if (open && tab === '对话') {
      const log = dialog.current?.querySelector('.chat-log');
      const last = log?.querySelector('article:last-of-type');
      if (log && last)
        log.scrollTop += Math.min(
          log.scrollHeight - log.clientHeight - log.scrollTop,
          last.getBoundingClientRect().top - log.getBoundingClientRect().top - 16,
        );
    }
  }, [turns.length, tab, open, pending, modal]);
  useEffect(() => {
    if (open && tab === '对话' && !busy && !document.querySelector('dialog[open]:not(.fae)'))
      dialog.current
        ?.querySelector<HTMLTextAreaElement>('.compose textarea')
        ?.focus({ preventScroll: true });
  }, [busy, open, tab, modal, context]);
  const history = turns
    .slice(-6)
    .map((t) => ({ role: t.role, content: t.content.slice(0, 12000) }));
  function send(sources?: Source[]) {
    if (busy || incoming || !prompt.trim()) return;
    if (!state.base) {
      show('接口设置');
      return;
    }
    if (manual.length) sources = manual;
    if (inline && !turns.length && composer.current)
      startTop.current = composer.current.getBoundingClientRect().top;
    void run(
      'ask',
      {
        base: state.base,
        model: state.model,
        prompt,
        suggest,
        history,
        notes,
        excerpt,
        sources,
        chat: true,
        record,
        manual: manual.length > 0,
      },
      sources,
    );
  }
  const ref =
    resource?.extracted && !resource.deletedAt
      ? (resource.title + '\n' + resource.extracted.slice(0, 12000)).slice(0, 13000)
      : '';
  const Surface = modal ? 'dialog' : 'main';
  const empty = tab === '对话' && !turns.length && !pending;
  const composer = useRef<HTMLElement>(null);
  const startTop = useRef<number | null>(null);
  useLayoutEffect(() => {
    const el = composer.current;
    if (
      el &&
      pending &&
      startTop.current !== null &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      const dy = startTop.current - el.getBoundingClientRect().top;
      el.animate([{ transform: 'translateY(' + dy + 'px)' }, { transform: 'translateY(0)' }], {
        duration: 310,
        easing: 'cubic-bezier(.2,.75,.2,1)',
      });
    }
    startTop.current = null;
  }, [pending]);
  const newChat = (
    <button disabled={busy || incoming} onClick={() => switchSession()}>
      ＋　新对话
    </button>
  );
  if (!open) return null;
  return (
    <>
      <Surface
        hidden={!open}
        className={
          'fae ' +
          (modal ? '' : 'apex-home') +
          (empty ? ' welcome' : '') +
          (tab === '对话' ? ' chatting' : '')
        }
        ref={(el) => {
          dialog.current = el;
        }}
        aria-label="FAE 助手"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          if (tab === '对话' && !busy && e.dataTransfer.files.length) {
            drop(Array.from(e.dataTransfer.files));
            notify('');
          }
        }}
        onCancel={(e) => {
          e.preventDefault();
          if (modal) close();
        }}
      >
        {inline &&
          rail &&
          createPortal(
            <>
              {newChat}
              {(!empty || turns.length > 0) && (
                <button disabled={busy} onClick={() => show('对话')} aria-pressed={tab === '对话'}>
                  {turns[0]?.content.slice(0, 36) || '当前对话'}
                </button>
              )}
              {sessions.slice(0, 5).map((s, i) => (
                <button
                  key={i}
                  disabled={busy || incoming}
                  title={s[0].content}
                  onClick={() => switchSession(i)}
                >
                  {s[0].content}
                </button>
              ))}
              <button disabled={busy} onClick={() => show('历史')}>
                历史对话
              </button>
            </>,
            rail,
          )}
        <header>
          <strong title={state.base}>
            <i /> <Rolling text={tab === '对话' ? (pending ? 'THINKING' : 'APEX') : tab} />{' '}
            <small>{state.model}</small>
          </strong>
          {!modal && <Clock />}
          {inline && tab === '对话' && (
            <button
              aria-expanded={panel}
              aria-controls="related-panel"
              aria-pressed={panel}
              onClick={() => togglePanel(!panel)}
            >
              相关资料
            </button>
          )}
          {modal && newChat}
          {['对话', '整理', '历史', '长期记忆', '接口设置']
            .filter((t) => modal || (t !== '历史' && (tab !== '对话' || t !== '对话')))
            .map((t) => (
              <button
                key={t}
                disabled={busy}
                aria-pressed={t === tab}
                onClick={() => {
                  show(t);
                  fail('');
                }}
              >
                {t}
              </button>
            ))}
          {modal && (
            <button aria-label="关闭助手" onClick={close}>
              ×
            </button>
          )}
        </header>
        {error && <p role="alert">{error}</p>}
        {tab === '整理' ? (
          <Journal
            key={topic}
            start={topic}
            removed={(id) => mark(id, true)}
            attach={(s) => {
              if (excerpt && !confirm('替换当前摘录？')) return;
              attach(s.slice(0, 12000));
              if (!prompt) ask('请结合这些记录分析，区分事实与假设。');
              show(state.base ? '对话' : '接口设置');
            }}
          />
        ) : tab === '历史' ? (
          <section>
            <h2>本次运行的对话</h2>
            <button
              onClick={() => {
                setTopic('');
                show('整理');
              }}
            >
              查看本地长期存档 ↗
            </button>
            <p>切换对话保留已发送的消息和试验草稿，退出应用或更换接口时清空。</p>
            {turns.length > 0 && (
              <button onClick={() => show('对话')}>当前 · {turns[0].content.slice(0, 42)}</button>
            )}
            {sessions.map((s, i) => (
              <div key={i}>
                <button onClick={() => switchSession(i)}>
                  {s[0].content.slice(0, 42)} · {s.length / 2} 轮
                </button>
              </div>
            ))}
          </section>
        ) : tab === '接口设置' ? (
          <section>
            <h2>连接 AI 服务</h2>
            <p>
              使用兼容 Chat Completions 的服务。云端使用 HTTPS，本地地址可用
              http://127.0.0.1:11434/v1。
            </p>
            <label>
              API 基础地址
              <input
                value={base}
                onChange={(e) => {
                  host(e.target.value);
                  token('');
                }}
                placeholder="https://服务商域名/v1"
              />
            </label>
            <label>
              模型名称
              <input
                value={model}
                onChange={(e) => name(e.target.value)}
                placeholder="填写服务商提供的模型 ID"
              />
            </label>
            <label>
              API Key
              <input
                type="password"
                autoComplete="off"
                value={key}
                onChange={(e) => token(e.target.value)}
                placeholder={
                  state.hasKey && state.base === base ? '已保存，留空沿用' : '本地服务可留空'
                }
              />
            </label>
            <p>
              密钥在本机加密保存。修改设置或断开连接会清空当前对话。保存后发送第一条消息时才会访问服务。
            </p>
            <button
              className="send"
              disabled={busy || !base.trim() || !model.trim()}
              onClick={() => void run('configure', { base, model, key })}
            >
              保存并进入对话
            </button>
            {state.base && (
              <button
                disabled={busy}
                onClick={() => {
                  if (confirm('删除本机接口配置和密钥，并清空当前对话？')) void run('disconnect');
                }}
              >
                断开并删除密钥
              </button>
            )}
          </section>
        ) : tab === '长期记忆' ? (
          <section>
            <h2>{id ? '修改记忆' : '添加长期记忆'}</h2>
            <p>保存在本机资料库。每次发送前自行勾选。删除不会撤回已发送内容或清除当前对话。</p>
            <textarea
              value={draft}
              maxLength={2000}
              placeholder="例如：试验汇报先列结论，再列测试条件和原始数据。"
              onChange={(e) => write(e.target.value)}
            />
            <button
              className="send"
              disabled={busy || !draft.trim()}
              onClick={() => void run('remember', { id, body: draft })}
            >
              确认保存
            </button>
            <button
              onClick={() => {
                edit('');
                selectCandidate('');
                write('');
              }}
            >
              取消编辑
            </button>
            {state.memories.map((m) => (
              <article key={m.id}>
                <small>{new Date(m.updated).toLocaleString()}</small>
                <p>{m.body}</p>
                <button
                  onClick={() => {
                    edit(m.id);
                    selectCandidate('');
                    write(m.body);
                    dialog.current?.querySelector('textarea')?.focus();
                  }}
                >
                  编辑
                </button>
                <button
                  disabled={busy}
                  onClick={() => {
                    if (confirm('从本地资料库删除这条记忆？')) void run('forget', { id: m.id });
                  }}
                >
                  删除
                </button>
              </article>
            ))}
          </section>
        ) : (
          <>
            <section className="chat-log" aria-live="polite">
              {empty && (
                <>
                  <Emblem />
                  <h2>今天有什么进展？</h2>
                </>
              )}
              {turns.map((t, i) => (
                <article key={i} className={t.role}>
                  {t.role === 'user' ? (
                    <p>{t.content}</p>
                  ) : (
                    <Suspense fallback={<p>{t.content}</p>}>
                      <Reply
                        text={t.content}
                        sources={t.sources ?? []}
                        visit={(code) => void visit(t.sources!.find((s) => s.code === code)!)}
                      />
                    </Suspense>
                  )}
                  {t.logError && <small>本轮本地存档失败</small>}
                  {!!t.saved?.count && (
                    <div className="log-receipt">
                      <button
                        onClick={() => {
                          setTopic('');
                          show('整理');
                        }}
                      >
                        {t.saved.undone ? '已撤销整理' : '已整理 ' + t.saved.count + ' 条记忆'} ↗
                      </button>
                      <button
                        disabled={busy}
                        onClick={async () => {
                          const s = t.saved!;
                          try {
                            await journal('undo', { id: s.id, restore: s.undone });
                            mark(s.id, false, !s.undone);
                          } catch {
                            fail('更新失败');
                          }
                        }}
                      >
                        {t.saved.undone ? '恢复' : '撤销'}
                      </button>
                    </div>
                  )}
                  {t.trial && (
                    <ChatTrial
                      note={t.trial}
                      open={openTrial}
                      openWork={openWork}
                      locked={busy}
                      saving={wait}
                      change={(trial) =>
                        chat((old) => old.map((item, j) => (i === j ? { ...item, trial } : item)))
                      }
                    />
                  )}
                  {t.sources?.length ? (
                    <>
                      {!t.sources.some((s) => t.content.includes('[' + s.code + ']')) && (
                        <small>模型未标注有效来源，请对照原文核实。</small>
                      )}
                      <details>
                        <summary>本轮提供的资料 · {t.sources.length} 份</summary>
                        {t.sources.map((s) => (
                          <div key={s.id}>
                            <button onClick={() => void visit(s)}>
                              {s.code} · {s.title}
                            </button>
                            {preview(s)}
                          </div>
                        ))}
                      </details>
                    </>
                  ) : null}
                  <details className="message-actions">
                    <summary>
                      <span aria-hidden="true">•••</span>
                      <span className="action-title">
                        {t.role === 'assistant' ? '转为工作草稿 · 更多' : '更多'}
                      </span>
                      {t.suggestions?.length ? ' · 记忆建议 ' + t.suggestions.length : ''}
                    </summary>
                    <button
                      disabled={busy}
                      onClick={() => {
                        edit('');
                        selectCandidate('');
                        write(t.content.slice(0, 2000));
                        show('长期记忆');
                      }}
                    >
                      编辑并记忆{t.content.length > 2000 ? '前 2000 字' : ''}
                    </button>
                    {t.role === 'assistant' && (
                      <>
                        {t.content.length > 10000 && <small>草稿仅保留前 10000 字</small>}
                        {(['V', 'F', 'B'] as const).map((k) => (
                          <button
                            key={k}
                            disabled={busy}
                            onClick={() => draftWork(k, t.content.slice(0, 10000))}
                          >
                            {{ V: '拜访草稿', F: '跟进草稿', B: '宣导草稿' }[k]}
                          </button>
                        ))}
                      </>
                    )}
                    {t.suggestions?.map((q) => (
                      <div className="suggestion" key={q}>
                        <small>取自本轮输入 · 尚未保存</small>
                        <p>{q}</p>
                        <button
                          disabled={busy}
                          onClick={() => {
                            edit('');
                            selectCandidate(q);
                            write(q);
                            show('长期记忆');
                          }}
                        >
                          审阅并记忆
                        </button>
                        <button disabled={busy} onClick={() => dismiss(q)}>
                          忽略
                        </button>
                      </div>
                    ))}
                  </details>
                </article>
              ))}
              {pending && (
                <>
                  <article className="user">
                    <p>{pending}</p>
                  </article>
                  <p className="thinking">正在思考…</p>
                </>
              )}
            </section>
            <footer key="composer" ref={composer}>
              <label
                className="log-toggle"
                title="保存本轮提问和回复，自动整理多条记忆。关闭后不再存档，当前对话仍有上下文。"
              >
                <input
                  type="checkbox"
                  checked={record}
                  disabled={busy}
                  onChange={(e) => {
                    recording(e.target.checked);
                    localStorage.setItem('apex-log', e.target.checked ? 'on' : 'off');
                  }}
                />{' '}
                本地存档与整理
              </label>
              <details ref={tools} className="chat-tools">
                <summary>
                  ＋ 工具与上下文{notes.length ? ' · 记忆 ' + notes.length : ''}
                  {excerpt ? ' · 摘录 ' + excerpt.length + ' 字' : ''}
                  {matches.length + related.length
                    ? ' · 相关记忆 ' + (matches.length + related.length)
                    : ''}
                </summary>
                {related.length > 0 && (
                  <div className="matches">
                    <small>最近工作记忆 · 点击作为摘录附带</small>
                    {related.map(({ e, body }) => (
                      <button
                        key={e.id}
                        title={body}
                        disabled={busy}
                        onClick={() =>
                          attach(
                            new Date(e.created).toLocaleDateString() +
                              ' · ' +
                              e.kind +
                              ' · 用户原话 · ' +
                              body,
                          )
                        }
                      >
                        {e.kind}　{body}
                      </button>
                    ))}
                  </div>
                )}
                <small>
                  发送至 {state.base} · 默认附最近 {history.length / 2} 轮对话
                </small>
                {matches.length > 0 && (
                  <div className="matches">
                    <small>本地相关记忆 · 点击附带或取消</small>
                    {matches.map((m) => (
                      <button
                        key={m.id}
                        title={m.body}
                        aria-pressed={notes.includes(m.body)}
                        disabled={busy || (!notes.includes(m.body) && notes.length >= 10)}
                        onClick={() =>
                          pick(
                            notes.includes(m.body)
                              ? notes.filter((n) => n !== m.body)
                              : [...notes, m.body],
                          )
                        }
                      >
                        {notes.includes(m.body) ? '✓ ' : '＋ '}
                        {m.body}
                      </button>
                    ))}
                  </div>
                )}
                <label>
                  <input
                    type="checkbox"
                    checked={suggest}
                    disabled={busy}
                    onChange={(e) => enableSuggestions(e.target.checked)}
                  />{' '}
                  从本轮输入建议长期记忆
                </label>
                <details>
                  <summary>
                    本次附带 {notes.length} 条记忆 · 摘录 {excerpt.length} 字 · 最近{' '}
                    {history.length / 2} 轮对话
                  </summary>
                  <p>勾选的记忆和摘录仅随本次发送。历史回复可能引用它们，切换客户时请新建对话。</p>
                  {state.memories.map((m) => (
                    <label key={m.id}>
                      <input
                        type="checkbox"
                        disabled={busy || (notes.length >= 10 && !notes.includes(m.body))}
                        checked={notes.includes(m.body)}
                        onChange={(e) =>
                          pick(
                            e.target.checked
                              ? [...notes, m.body]
                              : notes.filter((n) => n !== m.body),
                          )
                        }
                      />
                      {m.body}
                    </label>
                  ))}
                  {history.map((t, i) => (
                    <p key={i}>
                      {t.role} · {t.content}
                    </p>
                  ))}
                </details>
                {Object.entries(templates).map(([label, value]) => (
                  <button
                    key={label}
                    disabled={busy}
                    onClick={() => ask((value + prompt).slice(0, 6000))}
                  >
                    {label}
                  </button>
                ))}
                <button disabled={!ref || busy} onClick={() => attach(ref)}>
                  附上所选正文（前 12000 字）
                </button>
              </details>
              {notice && <small role="status">{notice}</small>}
              {!!files.length && (
                <div className="file-preview">
                  <small>
                    {files.map((f) => f.name).join('、')} · 将保存原件至收件箱，发送每份前 12000
                    字到 {state.base}
                  </small>
                  <button disabled={busy || !state.base} onClick={() => void importFiles()}>
                    入库并分析
                  </button>
                  <button disabled={busy} onClick={() => drop([])}>
                    取消
                  </button>
                </div>
              )}
              {incoming && <small>正在读取所选资料…</small>}
              {manual.map((s) => (
                <details key={s.id} className="pinned">
                  <summary>
                    {s.code} · {s.title} · {s.excerpt.length} 字
                    {s.links[0].includes('部分') ? '（部分）' : ''}
                    <button
                      disabled={busy}
                      onClick={(e) => {
                        e.preventDefault();
                        pin(manual.filter((x) => x.id !== s.id));
                      }}
                    >
                      移除
                    </button>
                  </summary>
                  {preview(s)}
                </details>
              ))}
              {!!excerpt && (
                <details>
                  <summary>
                    随消息发送的摘录 · {excerpt.length} 字{' '}
                    <button
                      disabled={busy}
                      onClick={(e) => {
                        e.preventDefault();
                        attach('');
                      }}
                    >
                      移除
                    </button>
                  </summary>
                  <textarea
                    disabled={busy}
                    value={excerpt}
                    maxLength={13000}
                    onChange={(e) => attach(e.target.value)}
                  />
                </details>
              )}
              <div className="compose">
                <textarea
                  disabled={busy}
                  rows={2}
                  aria-label="向主助手提问"
                  value={pending ? '' : prompt}
                  onKeyDown={(e) => {
                    if (
                      e.key === 'Enter' &&
                      !e.shiftKey &&
                      !e.nativeEvent.isComposing &&
                      e.keyCode !== 229
                    ) {
                      e.preventDefault();
                      send();
                    }
                  }}
                  maxLength={6000}
                  onChange={(e) => ask(e.target.value)}
                  placeholder="输入消息或拖入文件，Enter 发送，Shift + Enter 换行"
                />
                <button
                  className="send"
                  disabled={busy || incoming || (!!state.base && !prompt.trim())}
                  onClick={() => (state.base ? send() : show('接口设置'))}
                  title={'发送至 ' + state.base}
                >
                  {!state.base
                    ? '设置接口'
                    : manual.length
                      ? '发送 · ' + manual.length + ' 份'
                      : excerpt
                        ? '发送含摘录'
                        : '发送'}
                </button>
              </div>
              {query &&
                (rows.length ? (
                  <details>
                    <summary>
                      工程知识网络 · 已选 {selected.length}/{rows.length} 份 · 展开核对发送内容
                    </summary>
                    {rows.map((s) => (
                      <div key={s.id}>
                        <label>
                          <input
                            type="checkbox"
                            disabled={busy}
                            checked={!excluded.includes(s.id)}
                            onChange={(e) =>
                              exclude(
                                e.target.checked
                                  ? excluded.filter((id) => id !== s.id)
                                  : [...excluded, s.id],
                              )
                            }
                          />{' '}
                          {s.code} · {s.title}
                        </label>
                        {preview(s)}
                      </div>
                    ))}
                  </details>
                ) : found?.failed ? (
                  <small>检索失败，可直接提问</small>
                ) : null)}
              {selected.length > 0 && (
                <button disabled={busy || !state.base} onClick={() => send(selected)}>
                  引用 {selected.length} 份资料并发送
                </button>
              )}
            </footer>
            {inline && empty && (
              <Brief
                schedule={schedule}
                go={go}
                topic={(value) => {
                  setTopic(value);
                  show('整理');
                }}
              />
            )}
          </>
        )}
      </Surface>
      {inline && panel && tab === '对话' && (
        <ContextPanel
          drafting={!!prompt.trim()}
          close={() => togglePanel(false)}
          question={
            prompt.trim() ||
            turns
              .slice()
              .reverse()
              .find((t) => t.role === 'user')?.content ||
            ''
          }
          sources={prompt.trim() ? rows : (turns.at(-1)?.sources ?? [])}
          pinned={manual.map((s) => s.id)}
          busy={busy || incoming}
          add={addFiles}
          read={readFile}
          dossier={dossier}
          visit={visit}
          topic={(t) => {
            setTopic(t);
            show('整理');
          }}
        />
      )}
    </>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import { memoryIndex } from '../memory-search';
import { api } from '../api';
import type { ResourceDetail } from '../types';
import './assistant.css';

type Memory = { id: string; body: string; updated: string };
type State = { base: string; model: string; hasKey: boolean; memories: Memory[] };
type Source = { id: string; code: string; title: string; links: string[]; excerpt: string };
type Turn = {
  role: 'assistant' | 'user';
  content: string;
  suggestions?: string[];
  sources?: Source[];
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
  open,
  close,
  resource,
  openSource,
  openTrial,
  openWork,
  draftWork,
}: {
  open: boolean;
  close: () => void;
  resource?: ResourceDetail | null;
  openSource: (id: string) => void;
  openTrial: (id: number) => void;
  openWork: (code: string) => void;
  draftWork: (kind: 'B' | 'V' | 'F', body: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    end = useRef<HTMLDivElement>(null);
  const [state, set] = useState<State>({ base: '', model: '', hasKey: false, memories: [] });
  const [tab, show] = useState('对话'),
    [error, fail] = useState(''),
    [busy, wait] = useState(false);
  const [draft, write] = useState(''),
    [id, edit] = useState(''),
    [prompt, ask] = useState('');
  const [turns, chat] = useState<Turn[]>([]),
    [notes, pick] = useState<string[]>([]);
  const [suggest, enableSuggestions] = useState(true);
  const [candidate, selectCandidate] = useState('');
  const [found, setFound] = useState<{ query: string; rows: Source[]; failed?: boolean }>();
  const [excluded, exclude] = useState<string[]>([]);
  const query = open && tab === '对话' ? prompt.trim() : '';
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
  const reset = () => {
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
    wait(true);
    fail('');
    try {
      const result = await window.desk!.assistant(action, input);
      if (action === 'ask') {
        const reply =
          typeof result === 'string'
            ? { answer: result, suggestions: [] }
            : (result as { answer: string; suggestions: string[] });
        chat((prev) => [
          ...prev,
          { role: 'user', content: prompt },
          {
            role: 'assistant',
            content: reply.answer,
            sources,
            suggestions: reply.suggestions.filter((q) => !state.memories.some((m) => m.body === q)),
          },
        ]);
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
          if (action !== 'state') reset();
          show(next.base ? '对话' : '接口设置');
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
      wait(false);
    }
  }
  useEffect(() => {
    if (open) {
      dialog.current?.showModal();
      if (!state.base && !busy) void run('state');
    } else {
      dialog.current?.close();
      token('');
    }
  }, [open]);
  useEffect(() => {
    if (open && tab === '对话') end.current?.scrollIntoView();
  }, [turns, tab, open]);
  const history = turns
    .slice(-6)
    .map((t) => ({ role: t.role, content: t.content.slice(0, 12000) }));
  const ref =
    resource?.extracted && !resource.deletedAt
      ? (resource.title + '\n' + resource.extracted.slice(0, 12000)).slice(0, 13000)
      : '';
  return (
    <dialog
      className="fae"
      ref={dialog}
      aria-label="FAE 助手"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <header>
        <strong>✦　FAE 助手</strong>
        {['对话', '长期记忆', '接口设置'].map((t) => (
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
        <button aria-label="关闭助手" onClick={close}>
          ×
        </button>
      </header>
      {error && <p role="alert">{error}</p>}
      {tab === '接口设置' ? (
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
          <div className="target">
            <span>
              {state.model || '请先设置接口'}　{state.base}
            </span>
            <button disabled={busy} onClick={reset}>
              新对话
            </button>
          </div>
          <section aria-live="polite">
            {!turns.length && (
              <>
                <h2>今天想整理什么？</h2>
                <p>
                  输入客户、规格或试验编号，自动检索本地档案和历史原文。选择引用发送后，当前服务会收到所选资料的标题、关联和摘录。对话仅在本次运行期间保留。
                </p>
              </>
            )}
            {turns.map((t, i) => (
              <article key={i}>
                <small>{t.role === 'user' ? '我' : 'FAE 助手'}</small>
                <p>
                  {t.content.split(/(\[[DTVFB]-\d+\])/g).map((part, j) => {
                    const s = t.sources?.find((s) => part === '[' + s.code + ']');
                    return s ? (
                      <button
                        className="citation"
                        key={j}
                        title={s.title}
                        onClick={() => void visit(s)}
                      >
                        {part}
                      </button>
                    ) : (
                      part
                    );
                  })}
                </p>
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
                  <details>
                    <summary>
                      转为工作草稿，核对后保存{t.content.length > 10000 ? '（前 10000 字）' : ''}
                    </summary>
                    {(['V', 'F', 'B'] as const).map((k) => (
                      <button
                        key={k}
                        disabled={busy}
                        onClick={() => draftWork(k, t.content.slice(0, 10000))}
                      >
                        {{ V: '拜访草稿', F: '跟进草稿', B: '宣导草稿' }[k]}
                      </button>
                    ))}
                  </details>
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
              </article>
            ))}
            {busy && <p>处理中…</p>}
            <div ref={end} />
          </section>
          <footer>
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
                        e.target.checked ? [...notes, m.body] : notes.filter((n) => n !== m.body),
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
            {excerpt && (
              <label>
                待发送摘录，可删改或清空
                <textarea
                  disabled={busy}
                  maxLength={13000}
                  value={excerpt}
                  onChange={(e) => attach(e.target.value)}
                />
              </label>
            )}
            <textarea
              disabled={busy}
              value={prompt}
              maxLength={6000}
              onChange={(e) => ask(e.target.value)}
              placeholder="输入问题或粘贴工作记录…"
            />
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
              ) : (
                <div>
                  <small>
                    {found?.query !== query
                      ? '正在检索本地资料…'
                      : found.failed
                        ? '检索失败，可直接提问'
                        : '未找到匹配的工程资料'}
                  </small>
                </div>
              ))}
            {selected.length > 0 && (
              <button
                className="send"
                disabled={busy || !state.base}
                onClick={() =>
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
                      sources: selected,
                    },
                    selected,
                  )
                }
              >
                引用 {selected.length} 份资料并发送
              </button>
            )}
            <button
              className={selected.length ? '' : 'send'}
              disabled={busy || !state.base || !prompt.trim()}
              onClick={() =>
                void run('ask', {
                  base: state.base,
                  model: state.model,
                  prompt,
                  suggest,
                  history,
                  notes,
                  excerpt,
                })
              }
            >
              {query ? '不附检索资料发送' : '发送给当前服务 ↗'}
            </button>
          </footer>
        </>
      )}
    </dialog>
  );
}

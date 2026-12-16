import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import './network.css';
import './trials.css';

const labels = {
  project: '项目名称',
  customer: '客户',
  name: '试验名称或编号',
  spec: '产品规格',
  batch: '批次',
  status: '试验状态',
  started: '投入日期',
  due: '预计完成日期',
  materials: '材料配套',
  conditions: '试验条件',
  defect: '现有缺陷',
  target: '改善目标',
  progress: '最新进展',
  result: '实测结果与结论',
  next: '下一步改善方向',
};
type Field = keyof typeof labels;
type Draft = Record<Field, string> & { dossier: string; origin?: string };
type Trial = Draft & { id: number; version: number; updated: string };
export type TrialStart = { id?: number; seed?: Partial<Draft> };
const keys = Object.keys(labels) as Field[];
const stages = ['计划中', '进行中', '暂停', '已完成', '已终止', '待确认'];
function blank(seed?: Partial<Draft>) {
  return {
    ...Object.fromEntries(keys.map((k) => [k, ''])),
    status: stages[0],
    dossier: '',
    ...seed,
  } as Draft;
}
function request<T>(input: object) {
  return window.desk!.assistant('trials', input) as Promise<T>;
}
function number(id: number) {
  return 'T-' + String(id).padStart(3, '0');
}
function overdue(row: Trial) {
  return (
    row.due &&
    !['已完成', '已终止'].includes(row.status) &&
    new Date(row.due + 'T23:59:59.999') < new Date()
  );
}
function summary(row: Trial) {
  return [number(row.id), row.status, overdue(row) ? '已逾期' : row.due && '预计 ' + row.due]
    .filter(Boolean)
    .join(' · ');
}
export function Trials({
  start,
  close,
  network,
  openWork,
  linked,
}: {
  start: TrialStart;
  close: () => void;
  network: (id: string) => void;
  openWork: (code: string) => void;
  linked: { code: string; data: Record<string, string> }[];
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLElement>(null);
  const client = useQueryClient();
  const [query, search] = useState(''),
    [stage, filter] = useState('');
  const [id, select] = useState(start.id);
  const [draft, edit] = useState<Draft | null>(start.seed ? blank(start.seed) : null);
  const [dirty, mark] = useState(false),
    [busy, wait] = useState(false),
    [error, fail] = useState('');
  const list = useQuery({
    queryKey: ['trials'],
    queryFn: () => request<Trial[]>({ action: 'list' }),
  });
  const history = useQuery({
    queryKey: ['trials', id],
    queryFn: () => request<Trial[]>({ action: 'history', id }),
    enabled: !!id,
  });
  const row = history.data?.[0];
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  useEffect(() => {
    panel.current?.scrollTo(0, 0);
  }, [id, !!draft]);
  function leave() {
    return !busy && (!dirty || confirm('放弃未保存的试验修改？'));
  }
  function go(next?: number, seed?: Partial<Draft>) {
    if (!leave()) return;
    select(next);
    edit(seed ? blank(seed) : null);
    mark(false);
    fail('');
  }
  async function save() {
    wait(true);
    fail('');
    try {
      const saved = await request<Trial>({
        action: 'save',
        data: draft,
        id,
        version: (draft as Trial).version,
      });
      client.setQueryData(['trials', saved.id], [saved, ...(id ? (history.data ?? []) : [])]);
      select(saved.id);
      edit(null);
      mark(false);
      await client.invalidateQueries({ queryKey: ['trials'] });
    } catch (e) {
      fail(String(e).split('Error: ').pop()!);
    } finally {
      wait(false);
    }
  }
  const rows = list.data ?? [];
  const groups = new Map<string, Trial[]>();
  for (const t of rows) {
    if (stage === '逾期' ? !overdue(t) : stage && stage !== t.status) continue;
    if (
      ![number(t.id), ...keys.map((k) => t[k])]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase())
    )
      continue;
    const key = JSON.stringify([t.customer, t.project]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(t);
  }
  function details(t: Trial) {
    return (
      <dl>
        {keys.map(
          (k) =>
            t[k] && (
              <div key={k}>
                <dt>{labels[k]}</dt>
                <dd>{t[k]}</dd>
              </div>
            ),
        )}
      </dl>
    );
  }
  return (
    <dialog
      ref={dialog}
      className="dossiers trials"
      aria-label="工程项目与试验"
      onCancel={(e) => {
        e.preventDefault();
        if (leave()) close();
      }}
    >
      <header>
        <b>工程项目与试验</b>
        <small>
          {rows.length} 项试验 · {rows.filter(overdue).length} 项逾期
        </small>
        <button
          className="btn"
          onClick={() => {
            if (leave()) close();
          }}
        >
          关闭 ×
        </button>
      </header>
      <div className="dossier-grid">
        <section>
          <button className="btn" onClick={() => go(undefined, {})}>
            ＋ 新建试验
          </button>
          <input
            aria-label="搜索试验"
            placeholder="搜索项目、客户、规格或批次"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <nav>
            {['', ...stages, '逾期'].map((s) => (
              <button key={s} aria-pressed={stage === s} onClick={() => filter(s)}>
                {s || '全部'}
              </button>
            ))}
          </nav>
          {list.isError
            ? '读取失败'
            : list.isPending
              ? '读取中…'
              : !groups.size
                ? '暂无匹配试验'
                : null}
          {[...groups].map(([key, items]) => (
            <div key={key}>
              <h3>{items[0].project || '未分组试验'}</h3>
              <small>
                {items[0].customer || '内部项目'} · {items.length} 项
              </small>
              {items.map((t) => (
                <button
                  className="dossier-row"
                  key={t.id}
                  aria-pressed={t.id === id}
                  onClick={() => go(t.id)}
                >
                  <strong>{t.name}</strong>
                  <small>
                    {t.spec}　{t.batch}
                  </small>
                  <small className={overdue(t) ? 'late' : ''}>{summary(t)}</small>
                </button>
              ))}
            </div>
          ))}
        </section>
        <section ref={panel}>
          {draft ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void save();
              }}
            >
              <h2>{id ? '更新试验' : '新建试验'}</h2>
              <p>相同客户和项目名自动归为同一项目。每个规格、批次或材料方案可分别登记。</p>
              {draft.dossier && <small>已关联知识网络档案，保存后可回看来源。</small>}
              <datalist id="projects">
                {[...new Set(rows.map((t) => t.project))].map((v) => (
                  <option key={v} value={v} />
                ))}
              </datalist>
              <datalist id="clients">
                {[...new Set(rows.map((t) => t.customer))].map((v) => (
                  <option key={v} value={v} />
                ))}
              </datalist>
              <div className="trial-fields">
                {keys.map((k, i) => {
                  const props = {
                    value: draft[k],
                    disabled: busy,
                    'aria-label': labels[k],
                    required: ['project', 'name', 'spec'].includes(k),
                    onChange: (e: { target: { value: string } }) => {
                      edit({ ...draft, [k]: e.target.value });
                      mark(true);
                    },
                  };
                  return (
                    <label key={k}>
                      {labels[k]}
                      {props.required ? ' *' : ''}
                      {k === 'status' ? (
                        <select {...props}>
                          {stages.map((s) => (
                            <option key={s}>{s}</option>
                          ))}
                        </select>
                      ) : i >= 8 ? (
                        <textarea {...props} maxLength={2000} />
                      ) : (
                        <input
                          {...props}
                          maxLength={2000}
                          list={
                            k === 'project' ? 'projects' : k === 'customer' ? 'clients' : undefined
                          }
                          type={k === 'started' || k === 'due' ? 'date' : 'text'}
                        />
                      )}
                    </label>
                  );
                })}
              </div>
              {error && <p role="alert">{error}</p>}
              <button className="btn" disabled={busy}>
                保存试验
              </button>{' '}
              <button type="button" className="btn" onClick={() => go(id)}>
                取消
              </button>
            </form>
          ) : row ? (
            <>
              <small>{summary(row)}</small>
              <h2>{row.name}</h2>
              <button className="btn" onClick={() => edit(row)}>
                更新进展
              </button>{' '}
              <button
                className="btn"
                onClick={() =>
                  go(undefined, {
                    customer: row.customer,
                    project: row.project,
                    spec: row.spec,
                    name: row.name,
                    conditions: row.conditions,
                    defect: row.defect,
                    target: row.target,
                  })
                }
              >
                同项目新增试验
              </button>{' '}
              {row.dossier && (
                <button className="btn" onClick={() => network(row.dossier)}>
                  查看关联档案 ↗
                </button>
              )}
              {details(row)}
              {linked
                .filter((r) => r.code === row.origin || r.data.trial === number(row.id))
                .map((r) => (
                  <button key={r.code} className="btn" onClick={() => openWork(r.code)}>
                    {r.code} · {r.data.title || r.data.customer} ↗
                  </button>
                ))}
              <h3>版本记录</h3>
              {history.data?.map((t) => (
                <details key={t.version}>
                  <summary>
                    第 {t.version} 版 · {new Date(t.updated).toLocaleString()} · {t.status}
                  </summary>
                  {details(t)}
                </details>
              ))}
            </>
          ) : id ? (
            history.isPending ? (
              '读取中…'
            ) : (
              '未找到记录'
            )
          ) : (
            <>
              <h2>跟踪工程试验</h2>
              <p>
                新建第一条试验即可建立项目。也可以从工程知识网络里的客户、规格或试验档案开始登记。
              </p>
            </>
          )}
        </section>
      </div>
    </dialog>
  );
}

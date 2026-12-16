import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { TrialNote } from './chat-trial';
const labels: Record<string, string> = {
  project: '项目',
  name: '试验名',
  spec: '产品规格',
  status: '状态',
  started: '投入日期',
  due: '预计完成',
  customer: '客户',
  batch: '批次',
  conditions: '条件',
  materials: '材料',
  defect: '缺陷',
  target: '目标与判据',
  progress: '进展',
  result: '结果',
  next: '后续',
};
export function ChatTrial({
  note,
  change,
  open,
  locked,
  saving,
}: {
  note: TrialNote;
  change: (t: TrialNote) => void;
  open: (id: number) => void;
  locked: boolean;
  saving: (busy: boolean) => void;
}) {
  const [error, fail] = useState(''),
    [busy, wait] = useState(false);
  const client = useQueryClient();
  const fields = note.fields;
  if (note.saved && note.id)
    return (
      <button onClick={() => open(note.id!)}>
        已保存 · T-{String(note.id).padStart(3, '0')}　查看试验 ↗
      </button>
    );
  async function save() {
    saving(true);
    wait(true);
    fail('');
    try {
      const saved = (await window.desk!.assistant('trials', {
        action: 'save',
        id: note.id,
        version: note.version,
        data: fields,
      })) as { id: number; version: number };
      change({ fields, id: saved.id, version: saved.version, saved: true });
      await client.invalidateQueries({ queryKey: ['trials'] });
    } catch (e) {
      fail(String(e).split('Error: ').pop()!);
    } finally {
      wait(false);
      saving(false);
    }
  }
  return (
    <details className="trial-note">
      <summary>
        {note.id ? '更新试验' : '试验草稿'} · {fields.spec || fields.name || '待补充'}　核对并保存
      </summary>
      <small>AI 整理，尚未写入。核对条件和日期，修改后再确认。补充信息可直接继续说。</small>
      <div className="draft-fields">
        {Object.entries(labels)
          .filter(
            ([k]) =>
              k in fields ||
              ['name', 'project', 'spec', 'status', 'started', 'conditions', 'progress'].includes(
                k,
              ),
          )
          .map(([k, label]) => {
            const props = {
              'aria-label': label,
              value: fields[k] ?? '',
              disabled: busy || locked,
              onChange: (e: { target: { value: string } }) =>
                change({ ...note, fields: { ...fields, [k]: e.target.value } }),
            };
            return (
              <label key={k}>
                {label}
                {k === 'status' ? (
                  <select {...props}>
                    <option value="">选择状态</option>
                    {['计划中', '进行中', '暂停', '已完成', '已终止'].map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                ) : ['started', 'due'].includes(k) ? (
                  <input type="date" {...props} />
                ) : (
                  <textarea rows={1} {...props} />
                )}
              </label>
            );
          })}
      </div>
      {error && <p role="alert">{error}</p>}
      <button className="send" disabled={busy || locked} onClick={() => void save()}>
        {note.id ? '确认更新' : '确认保存'}
      </button>
    </details>
  );
}

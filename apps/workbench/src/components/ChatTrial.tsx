import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { TrialNote } from './chat-trial';
const labels: Record<string, string> = {
  title: '主题',
  contact: '对象',
  date: '日期',
  owner: '负责人',
  body: '内容',
  need: '需求',
  promise: '承诺',
  feedback: '反馈',
  follow: '同时创建跟进',
  current: '当前架构',
  future: '未来架构',
  gap: '差距',
  plan: '验证计划',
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
  openWork,
  locked,
  saving,
}: {
  note: TrialNote;
  change: (t: TrialNote) => void;
  open: (id: number) => void;
  openWork: (code: string) => void;
  locked: boolean;
  saving: (busy: boolean) => void;
}) {
  const [error, fail] = useState(''),
    [busy, wait] = useState(false);
  const client = useQueryClient();
  const fields: Record<string, string> = { ...note.fields };
  const kind = note.kind;
  const label = kind ? { V: '拜访', F: '跟进', B: '技术宣导' }[kind] : '试验';
  if (!kind) {
    fields.name ||= '试验记录';
    fields.status ||= '待确认';
  } else if (kind === 'F') {
    fields.status ||= '待处理';
    fields.title ||= fields.body?.slice(0, 80) || '待跟进事项';
  } else if (kind === 'B') {
    fields.status ||= '草稿';
    fields.title ||= fields.body?.slice(0, 80) || '技术宣导';
  }
  if (note.saved && note.code)
    return (
      <>
        <button onClick={() => openWork(note.code!)}>
          已保存 · {note.code}　查看{label} ↗
        </button>
        {note.followCode && (
          <button onClick={() => openWork(note.followCode!)}>查看跟进 · {note.followCode} ↗</button>
        )}
      </>
    );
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
      if (kind) {
        const saved = (await window.desk!.assistant('work', {
          action: 'capture',
          kind,
          code: note.code,
          version: note.version,
          followCode: note.followCode,
          followVersion: note.followVersion,
          data: fields,
        })) as Pick<TrialNote, 'code' | 'version' | 'followCode' | 'followVersion'>;
        change({ kind, fields, ...saved, saved: true });
        await client.invalidateQueries({ queryKey: ['work'] });
        return;
      }
      const saved = (await window.desk!.assistant('trials', {
        action: 'save',
        quick: true,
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
    <div className="trial-note">
      <strong>
        {note.id || note.code ? '更新' : ''}
        {label}草稿
      </strong>
      <p>
        {Object.entries(labels)
          .filter(([k]) => fields[k])
          .map(([k, l]) => l + ' · ' + fields[k])
          .join('\n')}
      </p>
      {(kind === 'F' || fields.follow) && !fields.due && <small>未指定期限，暂不提醒。</small>}
      <details>
        <summary>修改信息</summary>
        <div className="draft-fields">
          {Object.entries(labels)
            .filter(
              ([k]) =>
                k in fields ||
                (kind
                  ? {
                      V: ['customer', 'contact', 'date', 'body', 'follow', 'due', 'owner'],
                      F: ['customer', 'owner', 'due', 'body', 'feedback'],
                      B: ['date', 'body', 'contact'],
                    }[kind]
                  : ['name', 'project', 'spec', 'status', 'started', 'conditions', 'progress']
                ).includes(k),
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
                      {(kind === 'F'
                        ? ['待处理', '进行中', '等待反馈', '已完成', '已取消']
                        : kind === 'B'
                          ? ['草稿', '已排期', '已宣导']
                          : ['待确认', '计划中', '进行中', '暂停', '已完成', '已终止']
                      ).map((v) => (
                        <option key={v}>{v}</option>
                      ))}
                    </select>
                  ) : ['started', 'due', 'date'].includes(k) ? (
                    <input type="date" {...props} />
                  ) : (
                    <textarea rows={1} {...props} />
                  )}
                </label>
              );
            })}
        </div>
      </details>
      {error && <p role="alert">{error}</p>}
      <button className="send" disabled={busy || locked} onClick={() => void save()}>
        {note.id || note.code ? '确认更新' : '确认保存'}
      </button>
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import type { ResourceDetail } from '../types';
import './inbox.css';
type Service = { base: string; model: string };
export function Inbox({
  settings,
  selected,
  detail,
}: {
  settings: () => void;
  selected: (id: string) => void;
  detail?: ResourceDetail | null;
}) {
  const [service, set] = useState<Service>();
  const [busy, wait] = useState(false),
    [over, hover] = useState(false),
    [message, say] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let active = true;
    window
      .desk!.assistant('state')
      .then((value) => {
        if (active) set(value as Service);
      })
      .catch(() => {
        if (active) say('读取接口失败');
      });
    return () => {
      active = false;
    };
  }, []);
  async function submit(files: File[], retry?: string) {
    if (busy || !service?.base) return;
    wait(true);
    say('正在保存原件…');
    try {
      const result = await window.desk!.inbox(files, retry, service.base, service.model);
      if (result.ids.length) selected(result.ids[0]);
      say(
        [
          result.ids.length + ' 份已提交',
          result.duplicates ? '重复 ' + result.duplicates + ' 份，选中已有资料可单独分析' : '',
          result.skipped ? '跳过 ' + result.skipped + ' 份，请检查格式、大小或读取权限' : '',
        ]
          .filter(Boolean)
          .join(' · '),
      );
    } catch (e) {
      say(String(e).split('Error: ').pop()!);
    } finally {
      wait(false);
    }
  }
  const canAnalyze =
    detail &&
    detail.inbox &&
    !detail.deletedAt &&
    (!detail.analysis || detail.analysis.status === 'failed') &&
    (detail.extracted || /^[.]?(pdf|txt|md|markdown|csv|xlsx|docx|pptx)$/i.test(detail.ext ?? ''));
  return (
    <section
      className={'ai-drop' + (over ? ' over' : '')}
      onDragOver={(e) => {
        e.preventDefault();
        hover(true);
        e.dataTransfer.dropEffect = service?.base && !busy ? 'copy' : 'none';
      }}
      onDragLeave={() => hover(false)}
      onDrop={(e) => {
        e.preventDefault();
        hover(false);
        void submit(Array.from(e.dataTransfer.files));
      }}
    >
      <div>
        <strong>{busy ? '正在入库…' : '拖入文件，自动分析'}</strong>
        <p>PDF、TXT、MD、CSV、XLSX、DOCX、PPTX · 每次最多 30 份，每份 ≤ 100 MiB</p>
        <p>
          {service?.base
            ? '拖入或选择即发送前 12,000 字正文至 ' +
              service.base +
              ' · ' +
              service.model +
              '，不发送原件。'
            : '请先在 FAE 助手中设置接口。普通文件夹导入仅在本地处理。'}
        </p>
        <p role="status">{message}</p>
      </div>
      <div>
        {service?.base ? (
          <>
            <button
              className="btn btn-primary"
              disabled={busy}
              onClick={() => picker.current?.click()}
            >
              选择文件
            </button>
            {canAnalyze && (
              <button
                className="btn"
                disabled={busy}
                title={detail.title}
                onClick={() => void submit([], detail.id)}
              >
                {detail.analysis ? '重试分析' : '分析选中资料'}
              </button>
            )}
          </>
        ) : (
          <button className="btn" onClick={settings}>
            设置接口
          </button>
        )}
      </div>
      <input
        hidden
        ref={picker}
        type="file"
        multiple
        accept=".pdf,.txt,.md,.markdown,.csv,.xlsx,.docx,.pptx"
        onChange={(e) => {
          void submit(Array.from(e.target.files ?? []));
          e.target.value = '';
        }}
      />
    </section>
  );
}

export function Analysis({ detail }: { detail: ResourceDetail }) {
  const status = detail.analysis;
  const data = status?.result;
  if (!data)
    return (
      <p className="block-placeholder">
        {status?.error ??
          (status?.status === 'waiting'
            ? '等待正文提取与分析…'
            : status?.status === 'running'
              ? '正在识别客户、规格和试验…'
              : detail.summary || '可在智能收件箱中选择资料分析。')}
      </p>
    );
  return (
    <div className="ai-result">
      <strong>{data.category} · AI 提取，待核对</strong>
      <p>{data.summary}</p>
      {detail.summary && detail.summary !== data.summary && <p>原摘要 · {detail.summary}</p>}
      {(
        [
          ['客户', data.customers],
          ['产品规格', data.specs],
          ['试验信息', data.experiments],
        ] as const
      ).map(([label, values]) => (
        <div key={label}>
          <strong>{label}</strong>
          {values.length ? values.map((v) => <p key={v}>{v}</p>) : <p>未识别到原文</p>}
        </div>
      ))}
      <small>
        {data.model}
        {data.partial ? ' · 仅分析部分正文，请核对原件' : ''}
      </small>
    </div>
  );
}

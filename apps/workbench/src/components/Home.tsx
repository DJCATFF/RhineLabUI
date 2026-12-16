import { useState, useEffect } from 'react';
import { logo } from '../../../../src/brand';
import { useBrief } from './Journal';
import type { useSchedule } from './Work';
import './home.css';
export function Home({
  schedule,
  ask,
  go,
  inbox,
}: {
  schedule: ReturnType<typeof useSchedule>;
  ask: (data: { question?: string; journal?: string; files?: File[] }) => void;
  go: (id: string) => void;
  inbox: () => void;
}) {
  const [text, write] = useState(''),
    [now, tick] = useState(() => new Date());
  const { data: hits, isError } = useBrief();
  useEffect(() => {
    const timer = setInterval(() => tick(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);
  function compose(files?: File[]) {
    ask({ question: text.trim(), files });
    write('');
  }
  return (
    <main
      className="apex-home"
      onDrop={(e) => {
        e.preventDefault();
        if (e.dataTransfer.files.length) compose(Array.from(e.dataTransfer.files));
      }}
    >
      <header>
        <span>APEX　/　PERSONAL WORKSPACE</span>
        <time>
          {now.toLocaleDateString('zh-CN', {
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            weekday: 'short',
          })}
          　{now.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
        </time>
      </header>
      <div className="apex-center">
        <div className="apex-emblem" dangerouslySetInnerHTML={{ __html: logo }} />
        <h1>今天有什么进展？</h1>
        <div className="apex-compose">
          <textarea
            maxLength={6000}
            aria-label="向主助手提问"
            value={text}
            onChange={(e) => write(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === 'Enter' &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing &&
                e.keyCode !== 229
              ) {
                e.preventDefault();
                compose();
              }
            }}
            placeholder="聊聊试验、客户反馈或刚想到的事，也可以拖入报告…"
          />
          <div>
            <button onClick={inbox}>＋　导入资料</button>
            <button onClick={() => compose()}>进入对话　↗</button>
          </div>
        </div>
        <div className="apex-brief">
          <section>
            <h2>
              <span>01</span> 工作日程
            </h2>
            {schedule.tasks.slice(0, 3).map((t) => (
              <button key={t.code} onClick={() => go(t.code)}>
                <span>{t.due.slice(5)}</span>
                {t.title}
              </button>
            ))}
            {!schedule.tasks.length && <p>暂无已排期事项</p>}
          </section>
          <section>
            <h2>
              <span>02</span> 重复提及的主题
            </h2>
            {hits?.map((h) => (
              <button key={h.topic} onClick={() => ask({ journal: h.topic })}>
                <span>{h.hits} 轮</span>
                {h.topic}
              </button>
            ))}
            {!hits?.length && (
              <p>{isError ? '主题读取失败' : '同一主题在多轮出现时会在这里提示'}</p>
            )}
          </section>
        </div>
      </div>
      <footer>
        <span>RHINE LAB　 /　ANALYSIS OS</span>
        <button onClick={() => ask({ journal: '' })}>工作记忆与方法论　↗</button>
      </footer>
    </main>
  );
}

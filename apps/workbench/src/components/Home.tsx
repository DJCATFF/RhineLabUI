import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { bootMarkContour } from '../../../../src/brand';
import { bootLogoTrack } from '../../../../src/boot-logo-tracks';
import { rollText } from '../../../../src/workbench-rolling';
import '@kitlangton/rolling-number/styles.css';
import { useBrief } from './Journal';
import type { useSchedule } from './Work';
import './home.css';

export function Emblem() {
  const [frame, seek] = useState(229);
  useEffect(() => {
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    let id = 0;
    const start = performance.now();
    function draw() {
      const f = motion.matches ? 270 : Math.min(270, 229 + (performance.now() - start) / 24);
      seek(f);
      if (f < 270) id = requestAnimationFrame(draw);
    }
    draw();
    return () => cancelAnimationFrame(id);
  }, []);
  const s = bootLogoTrack(frame);
  return (
    <svg
      className="apex-emblem"
      viewBox="0 0 310 145"
      aria-label="Rhine Lab"
      role="img"
      stroke="currentColor"
      fill="none"
    >
      <path
        d={bootMarkContour}
        pathLength="1"
        strokeWidth={s.strokeWidth}
        strokeDasharray={s.length + ' ' + (1 - s.length)}
        strokeDashoffset={-s.start}
      />
      <g strokeWidth="15">
        <path
          d="M-25 0h50M0 -25v50"
          transform={`translate(${s.plusX} 70) rotate(${s.plusAngle}) scale(${s.symbolScale})`}
        />
        <path
          d={`M${-s.minusWidth / 2} 0h${s.minusWidth}`}
          transform={`translate(${s.minusX} 70) scale(${s.symbolScale})`}
        />
      </g>
    </svg>
  );
}
export function Rolling({ text }: { text: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    rollText(ref.current!, text, !matchMedia('(prefers-reduced-motion: reduce)').matches);
  }, [text]);
  return <span ref={ref} aria-label={text} />;
}
export function Clock() {
  const [now, tick] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => tick(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <time>
      {now.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit', weekday: 'short' })}　
      <Rolling text={now.toLocaleTimeString('zh-CN', { hour12: false })} />
    </time>
  );
}
export type BriefProps = {
  schedule: ReturnType<typeof useSchedule>;
  go: (code: string) => void;
  topic: (text: string) => void;
};
export function Brief({ schedule, go, topic }: BriefProps) {
  const { data: hits, isError } = useBrief();
  return (
    <div className="apex-brief">
      <div>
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
      </div>
      <div>
        <h2>
          <span>02</span> 重复提及的主题
        </h2>
        {hits?.map((h) => (
          <button key={h.topic} onClick={() => topic(h.topic)}>
            <span>{h.hits} 轮</span>
            {h.topic}
          </button>
        ))}
        {!hits?.length && <p>{isError ? '主题读取失败' : '同一主题在多轮出现时会在这里提示'}</p>}
      </div>
    </div>
  );
}

import { useState, useRef, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { TerminalAudio } from '../../../../src/audio';
import { loadCards, openingCards, columns, type Card } from '../glass-data';
import { Rolling } from './Home';
import './glass.css';

const audio = new TerminalAudio();
if (!window.desk?.assistant) audio.holdForEntry();
const defaults = { sound: true, music: true, soundVolume: 0.42, musicVolume: 0.18, boot: true };
function preferences() {
  try {
    return {
      ...defaults,
      ...JSON.parse(localStorage.getItem('apex-terminal') || '{}'),
    } as typeof defaults;
  } catch {
    return defaults;
  }
}
export type Screen = 'boot' | 'array' | 'settings';
export function initialScreen(): Screen | null {
  return window.desk?.assistant &&
    preferences().boot &&
    !matchMedia('(prefers-reduced-motion: reduce)').matches
    ? 'boot'
    : null;
}
export function useTerminalSound() {
  useEffect(() => {
    if (!window.desk?.assistant) return;
    audio.configure({ ...preferences(), music: false });
    const click = (e: MouseEvent) => {
      if (e.target instanceof Element && e.target.closest('button') && !e.target.closest('.glass'))
        audio.play('ui-tick');
    };
    document.addEventListener('click', click);
    return () => document.removeEventListener('click', click);
  }, []);
}
export function Glass({
  screen,
  setScreen,
  open,
}: {
  screen: Screen;
  setScreen: (s: Screen | null) => void;
  open: (c: Card, chat: boolean) => void;
}) {
  const [prefs, save] = useState(preferences);
  const [search, write] = useState(''),
    [query, filter] = useState('');
  const [index, select] = useState(0),
    [detail, inspect] = useState(false),
    [status, statusTo] = useState('loading');
  const dialog = useRef<HTMLDialogElement>(null),
    frame = useRef<HTMLIFrameElement>(null);
  const opening = screen === 'boot',
    array = screen === 'array';
  const [playing, play] = useState(!opening);
  const result = useQuery({
    queryKey: ['glass', query],
    queryFn: () => loadCards(query),
    enabled: array,
    staleTime: Infinity,
    gcTime: 0,
  });
  const lanes = result.data,
    items = lanes?.flat() ?? openingCards;
  const card = items[index] ?? items[0],
    lane = columns.indexOf(card.column);
  function change(p: Partial<typeof prefs>) {
    const next = { ...prefs, ...p };
    save(next);
    localStorage.setItem('apex-terminal', JSON.stringify(next));
    audio.configure({ ...next, music: playing && (array || opening) ? next.music : false });
  }
  function bridge() {
    return frame.current?.contentWindow?.terminal;
  }
  function exit() {
    bridge()?.stop();
    audio.configure({ ...prefs, music: false });
    audio.setScene('archive');
    setScreen(null);
  }
  function zoom(value: boolean) {
    inspect(value);
    bridge()?.focusCard(value);
    audio.setScene(value ? 'detail' : 'archive');
    audio.play(value ? 'open' : 'back');
  }
  function move(axis: 'lane' | 'row', dir: number) {
    if (detail || !lanes || status === 'loading') return;
    dialog.current?.focus();
    if (status === 'ready') {
      bridge()?.step(axis, dir);
      return;
    }
    const rows = lanes[lane],
      i = rows.indexOf(card);
    select(
      items.indexOf(
        axis === 'row'
          ? rows[(i + dir + rows.length) % rows.length]
          : lanes[(lane + dir + 5) % 5][0],
      ),
    );
  }
  function read(chat = false) {
    if (!array || !card.id) return;
    exit();
    open(card, chat);
  }
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    if (opening && prefs.music) void audio.prepareMusic().catch(() => {});
    if (array) {
      audio.configure(prefs);
      audio.setScene('archive');
      audio.play('page-open');
    }
    return () => {
      el.close();
    };
  }, []);
  useEffect(() => {
    if (!playing || screen === 'settings' || (array && !lanes)) return;
    if (status !== 'loading') return;
    const timer = setTimeout(
      () => {
        if (status === 'loading') {
          if (opening) exit();
          else statusTo('fallback');
        }
      },
      opening ? 45000 : 15000,
    );
    return () => clearTimeout(timer);
  }, [playing, lanes, status]);
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        detail ? zoom(false) : exit();
        return;
      }
      if (!array) return;
      if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        if (status === 'loading') return;
        if (detail) read();
        else if (card.id) zoom(true);
      }
      if (!detail && e.key.startsWith('Arrow')) {
        e.preventDefault();
        move(
          ['ArrowLeft', 'ArrowRight'].includes(e.key) ? 'lane' : 'row',
          ['ArrowUp', 'ArrowLeft'].includes(e.key) ? -1 : 1,
        );
      }
    };
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  });
  function begin() {
    audio.configure(prefs);
    audio.setScene('boot');
    audio.restartBoot();
    void audio.unlock();
    play(true);
  }
  const controls = (
    <div className="mix">
      {(['sound', 'music'] as const).map((key) => (
        <label key={key}>
          <input
            type="checkbox"
            checked={prefs[key]}
            onChange={(e) => change({ [key]: e.target.checked })}
          />
          {key === 'sound' ? '音效' : '音乐'}
          <input
            type="range"
            aria-label={key === 'sound' ? '音效音量' : '音乐音量'}
            min={0}
            max={1}
            step={0.01}
            value={prefs[(key + 'Volume') as 'soundVolume' | 'musicVolume']}
            onChange={(e) => change({ [key + 'Volume']: Number(e.target.value) })}
          />
        </label>
      ))}
    </div>
  );
  return (
    <dialog
      ref={dialog}
      className={'glass ' + screen}
      aria-label={array ? '三维档案' : '开机与声音'}
      onCancel={(e) => {
        e.preventDefault();
        detail ? zoom(false) : exit();
      }}
    >
      {screen === 'settings' || !playing ? (
        <div className="launch">
          <span>RHINE LAB　/　APEX</span>
          <h1>{opening ? '工程工作台' : '开机与声音'}</h1>
          {controls}
          <label>
            <input
              type="checkbox"
              checked={prefs.boot}
              onChange={(e) => change({ boot: e.target.checked })}
            />{' '}
            启动时播放完整开机动画
          </label>
          <div>
            <button
              className="dark"
              autoFocus
              onClick={() => {
                if (opening) begin();
                else setScreen('boot');
              }}
            >
              {opening ? '启动系统' : '重播开机'}　↗
            </button>
            <button onClick={exit}>{opening ? '跳过开机' : '返回工作台'}</button>
          </div>
        </div>
      ) : (
        <>
          {(!array || lanes) && status !== 'fallback' && (
            <iframe
              key={query}
              title="莱茵生命终端"
              src="/terminal.html"
              ref={frame}
              onLoad={(e) => {
                const host = e.currentTarget;
                if (host !== frame.current) return;
                const engine = bridge();
                if (!engine) {
                  opening ? exit() : statusTo('fallback');
                  return;
                }
                engine.start(opening, items, audio, (i, s) => {
                  if (frame.current !== host) return;
                  if (s === 'end') {
                    exit();
                    return;
                  }
                  select(i);
                  statusTo(s);
                });
              }}
            />
          )}
          {opening ? (
            <div className="skip-bar">
              <button onClick={() => change({ music: false, sound: false })}>静音</button>
              <button onClick={exit}>跳过开机　Esc</button>
            </div>
          ) : (
            <>
              <div className="glass-top">
                <button onClick={exit}>←　返回工作台</button>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const q = search.trim();
                    if (query === q) return;
                    bridge()?.stop();
                    select(0);
                    inspect(false);
                    statusTo('loading');
                    filter(q);
                  }}
                >
                  <input
                    type="search"
                    maxLength={100}
                    value={search}
                    placeholder="搜索专题与资料"
                    onChange={(e) => write(e.target.value)}
                  />
                  <button>搜索</button>
                </form>
                {controls}
              </div>
              {result.isError ? (
                <div className="launch">
                  读取失败 <button onClick={() => void result.refetch()}>重试</button>
                </div>
              ) : !lanes ? (
                <div className="launch">读取档案…</div>
              ) : (
                <>
                  <div className={'glass-info' + (detail ? ' focused' : '')}>
                    <small>
                      APEX　 /　
                      <Rolling text={card.column} />　 /　{card.code}
                    </small>
                    <h2>{card.title}</h2>
                    <p>{card.note}</p>
                    {detail ? (
                      <button onClick={() => zoom(false)}>归位</button>
                    ) : (
                      <button
                        disabled={!card.id || status === 'loading'}
                        onClick={() => zoom(true)}
                      >
                        抽取查看
                      </button>
                    )}
                    <button className="dark" disabled={!card.id} onClick={() => read()}>
                      {card.file ? '阅读资料' : lane === 0 ? '查看专题' : '打开档案'}　↗
                    </button>
                    {card.file && <button onClick={() => read(true)}>添加到对话</button>}
                  </div>
                  <div className="glass-bottom">
                    <small>
                      {status === 'fallback'
                        ? '三维不可用 · 文字浏览'
                        : status === 'loading'
                          ? '正在载入模型…'
                          : '拖动浏览　/　滚轮切档　/　Enter 抽取'}
                    </small>
                    <div>
                      {columns.map((c, k) => (
                        <button
                          key={c}
                          disabled={detail || status === 'loading'}
                          aria-pressed={lane === k}
                          onClick={() => {
                            let n = (k - lane + 5) % 5;
                            if (n > 2) n -= 5;
                            if (status !== 'ready') select(items.indexOf(lanes[k][0]));
                            else for (let i = 0; i < Math.abs(n); i++) move('lane', Math.sign(n));
                          }}
                        >
                          {c}
                        </button>
                      ))}
                    </div>
                    <div>
                      <button disabled={detail} onClick={() => move('row', -1)}>
                        ↑
                      </button>
                      {card.id ? lanes[lane].indexOf(card) + 1 : 0} /{' '}
                      {card.id ? lanes[lane].length : 0}
                      <button disabled={detail} onClick={() => move('row', 1)}>
                        ↓
                      </button>
                    </div>
                  </div>
                </>
              )}
            </>
          )}
        </>
      )}
    </dialog>
  );
}

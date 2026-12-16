import { useState, useRef, useEffect } from 'react';
import { TerminalAudio } from '../../../../src/audio';
import './glass.css';

const audio = new TerminalAudio();
if (!window.desk?.assistant) audio.holdForEntry();
const defaults = { sound: true, music: true, soundVolume: 0.42, musicVolume: 0.18, boot: false };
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
export type Screen = 'boot' | 'settings';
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
}: {
  screen: Screen;
  setScreen: (s: Screen | null) => void;
}) {
  const [prefs, save] = useState(preferences);
  const dialog = useRef<HTMLDialogElement>(null),
    frame = useRef<HTMLIFrameElement>(null);
  const opening = screen === 'boot';
  const [playing, play] = useState(false);
  function change(p: Partial<typeof prefs>) {
    const next = { ...prefs, ...p };
    save(next);
    localStorage.setItem('apex-terminal', JSON.stringify(next));
    audio.configure({ ...next, music: playing ? next.music : false });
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
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    if (prefs.music) void audio.prepareMusic().catch(() => {});
    return () => el.close();
  }, []);
  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(exit, 45000);
    return () => clearTimeout(timer);
  }, [playing]);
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
      aria-label="开机与声音"
      onCancel={(e) => {
        e.preventDefault();
        exit();
      }}
    >
      {!playing ? (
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
            <button className="dark" autoFocus onClick={begin}>
              {opening ? '启动系统' : '重播开机'}　↗
            </button>
            <button onClick={exit}>{opening ? '跳过开机' : '返回工作台'}</button>
          </div>
        </div>
      ) : (
        <>
          <iframe
            title="莱茵生命终端"
            src="/terminal.html"
            ref={frame}
            onLoad={() => {
              const engine = bridge();
              if (!engine) return exit();
              engine.start(audio, exit);
            }}
          />
          <div className="skip-bar">
            <button onClick={() => change({ music: false, sound: false })}>静音</button>
            <button onClick={exit}>跳过开机　Esc</button>
          </div>
        </>
      )}
    </dialog>
  );
}

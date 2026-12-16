import '../../../src/style.css';
import '../../../src/responsive.css';
import { BootSequence } from '../../../src/boot';
import { stageMarkup } from '../../../src/views/stage-markup';
import { openingLayout, viewportLayout } from '../../../src/viewport-layout';
import { ArchiveScene } from '../../../src/scene';
import { InspectionOverlay } from '../../../src/inspection-overlay';
import {
  installDocumentArchive,
  columnFiles,
  fileLocation,
  archiveColumns,
} from '../../../src/data';
import { wrap, type ArchiveNavigation } from '../../../src/archive-loop';
import type { TerminalAudio } from '../../../src/audio';
import type { Card } from './glass-data';

type Bridge = {
  start: (
    boot: boolean,
    items: Card[],
    audio: TerminalAudio,
    report: (index: number, status: string) => void,
  ) => void;
  step: (axis: 'lane' | 'row', dir: number) => void;
  focusCard: (detail: boolean) => void;
  stop: () => void;
};
declare global {
  interface Window {
    terminal?: Bridge;
  }
}
const node = (sel: string) => document.querySelector<HTMLElement>(sel)!;
const stage = node('#stage');
stage.innerHTML = stageMarkup({ apexEnabled: false, documentArchive: true, wallpaper: false });
node('#boot-background').insertAdjacentHTML('beforeend', '<div class="boot-white"></div>');
stage
  .querySelectorAll(
    '#loading,.system-nav,.system-footer,.skip,.archive-navigation,.archive-counter,.column-navigation,.archive-hint,.read-file,.file-open',
  )
  .forEach((n) => n.remove());
const boot = new BootSequence(stage),
  overlay = new InspectionOverlay();
const ease = (x: number) => {
  x = Math.min(1, Math.max(0, x));
  return x * x * (3 - 2 * x);
};
let scene: ArchiveScene | undefined,
  frame = 0,
  stopped = false,
  ready = false;
const memory: number[] = [];
let selected = 0;
let select: (i: number, n?: ArchiveNavigation) => void;
const bridge: Bridge = {
  start(opening, items, audio, report) {
    const columns = [...new Set(items.map((r) => r.column))];
    installDocumentArchive(
      items.map((r) => ({
        id: r.code,
        documentId: r.id,
        title: r.title,
        category: r.column,
        empty: !r.id,
        en: '',
        department: '',
        date: '',
        lead: '',
        abstract: '',
        clearance: '',
        findings: [],
        source: '',
      })),
      columns,
    );
    memory.push(...columns.map((_, i) => columnFiles(i)[0]));
    stage.dataset.mode = opening ? 'boot' : 'archive';
    if (!opening) {
      boot.reset();
      stage.dataset.boot = 'done';
      node('.archive-ui').remove();
      node('.brand').remove();
      node('.powered').remove();
    }
    const fit = () => {
      const { width, height, kind, scale } = opening
        ? openingLayout(innerWidth, innerHeight)
        : viewportLayout(innerWidth, innerHeight, false);
      stage.dataset.layout = kind;
      stage.dataset.openingPortrait = String(width < height);
      stage.style.cssText = `width:${width}px;height:${height}px;transform:translate(-50%,-50%) scale(${scale});--stage-scale:${scale};--opening-width:${width}px;--opening-height:${height}px;--opening-scan-scale:${Math.min(1, width / 1920)}`;
      scene?.resize();
    };
    fit();
    window.addEventListener('resize', fit);
    select = (i, nav) => {
      selected = i;
      memory[fileLocation(i).lane] = i;
      scene?.select(i, nav);
      report(i, 'ready');
      if (nav) audio.play('axis' in nav && nav.axis === 'lane' ? 'column' : 'tick');
    };
    let failed = false;
    const load = async () => {
      try {
        const current = (scene = new ArchiveScene(node('#three-scene')));
        scene.renderer.domElement.addEventListener('webglcontextlost', () => {
          if (!stopped) {
            failed = true;
            ready = false;
            if (!opening) report(0, 'fallback');
          }
        });
        await current.load();
        if (stopped) {
          current.dispose();
          return;
        }
        fit();
        scene.setReduced(!opening && matchMedia('(prefers-reduced-motion: reduce)').matches);
        scene.setMode(opening ? 'hidden' : 'archive');
        scene.onSelect = (i, cell) => select(i, cell ? { cell } : undefined);
        scene.onNavigate = bridge.step;
        ready = true;
        select(
          opening
            ? memory[2]
            : Math.max(
                0,
                items.findIndex((c) => c.id),
              ),
        );
      } catch (e) {
        console.warn('3D unavailable', e);
        failed = true;
        if (!opening && !stopped) report(0, 'fallback');
      }
    };
    void load();
    const start = performance.now() / 1000;
    if (opening) {
      node('#archive-category').textContent = 'APEX';
      node('#selected-id').textContent = 'OS-001';
      node('#selected-title').textContent = '工程工作台';
      node('#selected-clearance').textContent = 'PERSONAL WORKSPACE';
    }
    function tick(ms: number) {
      if (stopped) return;
      const now = ms / 1000;
      try {
        if (opening) {
          const time = now - start + 1.76;
          if (time >= 35 || (time >= 21.9 && (!ready || failed))) {
            report(0, 'end');
            return;
          }
          audio.updateBoot(time);
          const motion = boot.update(time);
          const step =
            time >= 28.3
              ? 'inspect'
              : time >= 25.68
                ? 'select'
                : time >= 22
                  ? 'array'
                  : motion.step;
          if (stage.dataset.boot !== step) {
            stage.dataset.boot = step;
            stage.dataset.audio = JSON.stringify(audio.stats());
          }
          node('.file-title').firstChild!.textContent =
            step === 'array'
              ? 'SELECTING FILES...'.slice(0, Math.max(0, Math.floor((time - 21.94) * 18)))
              : 'FILE NUMBER: ';
          stage.style.setProperty('--entry-opacity', String(ease((time - 21.9) / 0.13)));
          node('.callout-rule').style.transform = 'scaleX(' + ease((time - 22.08) / 0.9) + ')';
          if (time >= 21.9 && scene) {
            scene.update(now, {
              time,
              reveal: ease((time - 22) / 0.4),
              lift: ease((time - 26) / 1.8),
              zoom: 0.55 * ease((time - 27.3) / 1.65) + 0.45 * ease((time - 29) / 5),
            });
            const current = scene;
            overlay.render(current.decryptionFrame, (x, y) => current.projectCard(x, y), true);
          }
        } else if (ready && scene) {
          scene.update(now);
          if (scene.detailVisibility === 1 && scene.decryptionFrame.phase === 'clear') stage.dataset.inspected = 'true';
          const current = scene;
          overlay.render(current.decryptionFrame, (x, y) => current.projectCard(x, y), false);
        }
        frame = requestAnimationFrame(tick);
      } catch (e) {
        console.warn(e);
        report(0, opening ? 'end' : 'fallback');
      }
    }
    frame = requestAnimationFrame(tick);
  },
  step(axis, direction) {
    if (!ready) return;
    const { lane } = fileLocation(selected),
      files = columnFiles(lane);
    select(
      axis === 'lane'
        ? memory[wrap(lane + direction, archiveColumns.length)]
        : files[wrap(files.indexOf(selected) + direction, files.length)],
      { axis, direction },
    );
  },
  focusCard(detail) {
    delete stage.dataset.inspected;
    if (ready) scene?.setMode(detail ? 'detail' : 'archive');
  },
  stop() {
    stopped = true;
    cancelAnimationFrame(frame);
    if (ready) scene?.dispose();
    ready = false;
    scene = undefined;
  },
};
window.terminal = bridge;
window.addEventListener('pagehide', bridge.stop);
window.addEventListener('keydown', (e) => {
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Escape', 'Enter'].includes(e.key))
    parent.dispatchEvent(new KeyboardEvent('keydown', { key: e.key }));
});

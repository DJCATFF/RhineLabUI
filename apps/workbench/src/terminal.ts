import '../../../src/style.css';
import '../../../src/responsive.css';
import { BootSequence } from '../../../src/boot';
import { stageMarkup } from '../../../src/views/stage-markup';
import { openingLayout } from '../../../src/viewport-layout';
import { ArchiveScene } from '../../../src/scene';
import { InspectionOverlay } from '../../../src/inspection-overlay';
import { installDocumentArchive, columnFiles } from '../../../src/data';
import type { TerminalAudio } from '../../../src/audio';
type Bridge = { start: (audio: TerminalAudio, end: () => void) => void; stop: () => void };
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
const bridge: Bridge = {
  start(audio, end) {
    const columns = ['A', 'B', 'C', 'D', 'E'];
    installDocumentArchive(
      columns.map((category) => ({
        id: 'OS-001',
        title: 'APEX',
        category,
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
    stage.dataset.mode = 'boot';
    const fit = () => {
      const { width, height, kind, scale } = openingLayout(innerWidth, innerHeight);
      stage.dataset.layout = kind;
      stage.dataset.openingPortrait = String(width < height);
      stage.style.cssText = `width:${width}px;height:${height}px;transform:translate(-50%,-50%) scale(${scale});--stage-scale:${scale};--opening-width:${width}px;--opening-height:${height}px;--opening-scan-scale:${Math.min(1, width / 1920)}`;
      scene?.resize();
    };
    fit();
    window.addEventListener('resize', fit);
    let failed = false;
    const load = async () => {
      try {
        const current = (scene = new ArchiveScene(node('#three-scene')));
        scene.renderer.domElement.addEventListener('webglcontextlost', () => {
          if (!stopped) {
            failed = true;
            ready = false;
          }
        });
        await current.load();
        if (stopped) {
          current.dispose();
          return;
        }
        fit();
        scene.setMode('hidden');
        scene.select(columnFiles(2)[0]);
        ready = true;
      } catch (e) {
        console.warn('3D unavailable', e);
        failed = true;
      }
    };
    void load();
    const start = performance.now() / 1000;
    {
      node('#archive-category').textContent = 'APEX';
      node('#selected-id').textContent = 'OS-001';
      node('#selected-title').textContent = '工程工作台';
      node('#selected-clearance').textContent = 'PERSONAL WORKSPACE';
    }
    function tick(ms: number) {
      if (stopped) return;
      const now = ms / 1000;
      try {
        {
          const time = now - start + 1.76;
          if (time >= 35 || (time >= 21.9 && (!ready || failed))) {
            end();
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
        }
        frame = requestAnimationFrame(tick);
      } catch (e) {
        console.warn(e);
        end();
      }
    }
    frame = requestAnimationFrame(tick);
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
  if (e.key === 'Escape')
    parent.document
      .querySelector<HTMLDialogElement>('dialog.glass')
      ?.dispatchEvent(new Event('cancel', { cancelable: true }));
});

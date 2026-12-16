const { _electron } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { resolve } = require('node:path');
const { mkdtempSync } = require('node:fs');
const assert = require('node:assert/strict');
(async () => {
  const root = mkdtempSync(resolve(require('node:os').tmpdir(), 'apex-glass-'));
  const app = await _electron.launch({
    executablePath: process.env.DESK_EXE || require('electron'),
    args: [
      '--mute-audio',
      '--user-data-dir=' + root,
      ...(process.env.DESK_EXE ? [] : [resolve(__dirname, '..')]),
    ],
  });
  try {
    const p = await app.firstWindow();
    p.setDefaultTimeout(18000);
    p.on('pageerror', (e) => console.error(e.message));
    p.on('console', (m) => {
      if (['warning', 'error'].includes(m.type())) console.log(m.text().slice(0, 160));
    });
    await p.setViewportSize({ width: 1180, height: 720 });
    const shot = async (name) => {
      if (process.env.DESK_SHOTS)
        await p.screenshot({
          path: resolve(__dirname, '../release/' + name + '.png'),
          scale: 'css',
        });
    };
    await p.getByText('启动系统', { exact: false }).first().click();
    const f = p.frameLocator('iframe');
    const stage = f.locator('#stage');
    await stage.waitFor();
    const phases = new Set(),
      deadline = Date.now() + 60000;
    while (await p.locator('dialog.glass.boot').count()) {
      assert(Date.now() < deadline, 'opening timed out');
      const step = await stage.getAttribute('data-boot', { timeout: 1500 }).catch(() => null);
      if (step && !phases.has(step)) {
        console.log(step);
        if (step === 'inspect') {
          const stats = JSON.parse(await stage.getAttribute('data-audio'));
          console.log(stats);
          assert.equal(stats.tracks, 3);
          assert(stats.playedKeys > 0);
        }
        phases.add(step);
        await p.waitForTimeout(800);
        await shot('desk-' + step);
      }
      await p.waitForTimeout(350);
    }
    await p.getByText('三维档案', { exact: true }).click();
    await p.getByText(/拖动浏览/).waitFor();
    await p.waitForTimeout(2200);
    await shot('desk-array');
    await p.keyboard.press('ArrowRight');
    await p.locator('.glass-info h2').getByText('暂无客户').waitFor();
    await p.getByText('返回工作台', { exact: false }).click();
    assert(phases.has('inspect'));
    await p.getByText('开机与声音', { exact: true }).click();
    await p.getByLabel('启动时播放完整开机动画').uncheck();
    await p.getByText('返回工作台', { exact: true }).click();
    await p.reload();
    await p.locator('.apex-home').waitFor();
    assert.equal(await p.locator('dialog.glass.boot').count(), 0);
    console.log('PASS opening and array');
  } finally {
    await app.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

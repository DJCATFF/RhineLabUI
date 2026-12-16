const { _electron } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { resolve } = require('node:path');
const { mkdtempSync, writeFileSync } = require('node:fs');
const assert = require('node:assert/strict');
const root = mkdtempSync(resolve(require('node:os').tmpdir(), 'apex-inbox-'));
const file = resolve(root, '工程记录.csv');
writeFileSync(file, '客户,规格,试验\n示例电源,450V 470μF,高温负荷 105℃');
const calls = [];
const server = require('node:http').createServer(async (req, res) => {
  let body = '';
  for await (const data of req) body += data;
  calls.push(JSON.parse(body));
  const prompt = JSON.parse(calls.at(-1).messages.at(-1).content).用户请求;
  if (prompt.startsWith('甲客户')) {
    const logs = [
      { topic: '甲客户', kind: '客户反馈', quote: '甲客户反馈温升偏高' },
      { topic: '漏电流', kind: '经验', quote: '以后对比要测漏电流' },
    ];
    res.end(
      JSON.stringify({
        choices: [{ message: { content: '收到。\nAPEX_LOG: ' + JSON.stringify(logs) } }],
      }),
    );
    return;
  }
  if (prompt.startsWith('模拟记录')) {
    const kind = prompt.at(-1);
    const fields =
      kind === 'V'
        ? { customer: '示例电源', body: '讨论样品', follow: '寄样' }
        : { title: '样品评审' };
    res.end(
      JSON.stringify({
        choices: [
          { message: { content: '收到。\nAPEX_WORK: ' + JSON.stringify({ kind, ...fields }) } },
        ],
      }),
    );
    return;
  }
  if (prompt.startsWith('模拟口述')) {
    const data = prompt.endsWith('开始')
      ? { name: '温升试验', spec: 'TEST 100uF 50V', conditions: '冷板', status: '进行中' }
      : { continue: true, progress: prompt, conditions: '环境温度 40℃' };
    res.end(
      JSON.stringify({
        choices: [
          {
            message: {
              content:
                '**已整理**\n\n|项目|数据|\n|---|---|\n|测试|$x^2$|\nAPEX_TRIAL: ' +
                JSON.stringify(data),
            },
          },
        ],
      }),
    );
    return;
  }
  if (JSON.parse(calls.at(-1).messages.at(-1).content).工程资料) {
    if (JSON.parse(calls.at(-1).messages.at(-1).content).工程资料[0].编号 === 'V-001') {
      res.end(JSON.stringify({ choices: [{ message: { content: '验证纹波 [V-001]' } }] }));
      return;
    }
    const ledger = JSON.parse(calls.at(-1).messages.at(-1).content).工程资料[0].编号 === 'T-001';
    res.end(
      JSON.stringify({
        choices: [
          { message: { content: ledger ? '正在跟踪 [T-001]' : '高温负荷 105℃ [D-001] [D-999]' } },
        ],
      }),
    );
    return;
  }
  const result = {
    category: '试验报告',
    summary: '验证寿命性能',
    tags: ['寿命', '电容器'],
    customers: ['示例电源', '虚构客户'],
    specs: ['450V 470μF', '400V'],
    experiments: ['高温负荷 105℃'],
  };
  res.end(
    JSON.stringify({
      choices: [{ message: { content: calls.length === 1 ? 'bad' : JSON.stringify(result) } }],
    }),
  );
});
(async () => {
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  for (let i = 0; i < 3; i++) {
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
      p.setDefaultTimeout(12000);
      const click = (text) => p.getByText(text, { exact: true }).first().click();
      await p.locator('.apex-home').waitFor();
      if (await p.locator('dialog.glass.boot').count()) await click('跳过开机');
      if (i === 2) {
        const home = p.getByLabel('向主助手提问');
        await home.fill('甲客户反馈温升偏高。以后对比要测漏电流。');
        await home.press('Enter');
        const desk = p.locator('main.fae');
        const box = desk.locator('.compose textarea');
        await box.waitFor();
        assert.equal(await p.locator('dialog.fae').count(), 0);
        await desk.getByText(/已整理 2 条记忆/).waitFor();
        assert.equal(await box.inputValue(), '');
        assert.equal(await desk.locator('article.user').count(), 1);
        assert.ok(
          (await desk.locator('.chat-log').boundingBox()).height >
            (await desk.boundingBox()).height * 0.68,
        );
        if (process.env.DESK_SHOTS) {
          await p.waitForTimeout(650);
          await p.screenshot({ path: 'apps/desktop/release/conversation.png', scale: 'css' });
        }
        await desk.getByText('撤销', { exact: true }).click();
        await desk.getByText('恢复', { exact: true }).click();
        await desk.getByText(/已整理 2 条记忆/).click();
        await desk.getByText('纳入个人方法论').click();
        await desk.getByText('个人方法论', { exact: true }).click();
        await desk.getByText('以后对比要测漏电流', { exact: true }).waitFor();
        await desk.getByText('对话存档', { exact: true }).click();
        await desk.locator('input[type=search]').fill('模拟口述开始');
        await desk.locator('.journal summary').filter({ hasText: '模拟口述开始' }).waitFor();
        await desk.getByText('对话', { exact: true }).click();
        await box.fill('请对比甲客户的漏电流变化');
        await click('相关资料');
        const panel = p.locator('#related-panel');
        await panel.locator('li').first().waitFor();
        await p.waitForTimeout(800);
        if (process.env.DESK_SHOTS)
          await p.screenshot({ path: 'apps/desktop/release/desk-context.png', scale: 'css' });
        await p.setViewportSize({ width: 1000, height: 700 });
        assert(await desk.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
        assert(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
        if (process.env.DESK_SHOTS)
          await p.screenshot({ path: 'apps/desktop/release/desk-compact.png', scale: 'css' });
        await panel.locator('input[type=search]').fill('mail-test');
        await panel.locator('.evidence-file b').getByText('mail-test', { exact: true }).click();
        await panel.getByText(/阅读原文/).click();
        await p.locator('.reader-main').waitFor();
        await p.getByLabel('关闭阅读').click();
        await panel.locator('.evidence-file input').first().check();
        await panel.locator('input[type=search]').fill('工程记录');
        await panel
          .locator('.evidence-file')
          .filter({ hasText: '工程记录' })
          .locator('input')
          .check();
        await panel.locator('.evidence-add').click();
        await desk.locator('.pinned').nth(1).waitFor();
        await p.getByLabel('收起相关资料').click();
        assert.equal(await box.inputValue(), '请对比甲客户的漏电流变化');
        assert.equal(await p.locator('iframe').count(), 0);
        continue;
      }
      await click('智能收件箱');
      if (!i) {
        await click('设置接口');
        const d = p.locator('dialog.fae');
        await d.getByText('连接 AI 服务').waitFor();
        await d
          .locator('input')
          .nth(0)
          .fill('http://127.0.0.1:' + server.address().port + '/v1');
        await d.locator('input').nth(1).fill('mock');
        await click('保存并进入对话');
        await d.locator('.chat-tools > summary').waitFor();
        await d.locator('[aria-label="关闭助手"]').click();
        await p.getByText('选择文件', { exact: true }).waitFor();
        const client = await p.context().newCDPSession(p);
        const box = await p.locator('.ai-drop').boundingBox();
        const data = { items: [], files: [file], dragOperationsMask: 1 };
        for (const type of ['dragEnter', 'dragOver', 'drop'])
          await client.send('Input.dispatchDragEvent', {
            type,
            x: box.x + 20,
            y: box.y + 20,
            data,
          });
        await click('重试分析');
        await p.locator('.ai-result').waitFor();
        const text = await p.locator('.ai-result').innerText();
        for (const term of ['示例电源', '450V 470μF', '高温负荷 105℃', '验证寿命性能', '试验报告'])
          assert.ok(text.includes(term));
        assert.doesNotMatch(text, /虚构客户|400V/);
        const { docx, pdf } = await import('../../api/scripts/extraction-fixtures.mjs');
        const word = resolve(root, '记录.docx'),
          report = resolve(root, '记录.pdf');
        writeFileSync(word, docx);
        writeFileSync(report, pdf);
        await p.locator('.ai-drop input').setInputFiles([file, word, report]);
        await p.getByText(/重复 1 份/).waitFor();
        await p.getByText('已分析', { exact: true }).nth(2).waitFor();
      }
      const rows = await p.evaluate(() => window.desk.library.list({ view: 'inbox', limit: 10 }));
      assert.equal(rows.total, 3);
      assert.ok(rows.items[0].tags.includes('寿命'));
      const detail = await p.evaluate((id) => window.desk.library.get(id), rows.items[0].id);
      assert.equal(detail.analysis.result.category, '试验报告');
      assert.equal(calls.length, 4);
      await click('工程知识网络');
      const panel = p.locator('dialog.dossiers');
      await panel.locator('.dossier-row').filter({ hasText: '示例电源' }).click();
      await panel.locator('h2').getByText('示例电源').waitFor();
      assert.equal(await panel.locator('.neighbor').count(), 2);
      if (!i) {
        await panel.locator('textarea').fill('第一批样品待核对');
        await click('保存备注');
        await p.waitForFunction(
          () =>
            document.querySelector('dialog.dossiers textarea')?.value === '第一批样品待核对' &&
            document.querySelector('dialog.dossiers article button[aria-pressed]')?.disabled ===
              false,
        );
        await panel.getByText('已确认', { exact: true }).click();
      } else {
        assert.equal(await panel.locator('textarea').inputValue(), '第一批样品待核对');
        assert.equal(
          await panel.getByText('已确认', { exact: true }).getAttribute('aria-pressed'),
          'true',
        );
      }
      await panel.locator('.neighbor').filter({ hasText: '470' }).click();
      await panel.locator('h2').filter({ hasText: '470' }).waitFor();
      await panel.locator('.open-source').click();
      await p.locator('.source-links button').filter({ hasText: '示例电源' }).click();
      await panel.locator('h2').filter({ hasText: '示例电源' }).waitFor();
      assert.equal(calls.length, 4);
      assert.ok(!JSON.stringify(calls).includes('工程记录'));
      if (i) {
        await p.keyboard.press('Escape');
        await click('FAE 助手');
        const d = p.locator('.fae');
        await d.locator('footer textarea').last().fill('示例电源 470uF/450V 做过哪些试验？');
        const send = d.getByText('引用 1 份资料并发送', { exact: true });
        await send.waitFor();
        assert.equal(calls.length, 4);
        await send.click();
        await d
          .locator('article')
          .getByText(/未核实引用/)
          .waitFor();
        const sent = JSON.parse(calls.at(-1).messages.at(-1).content);
        assert.equal(sent.工程资料[0].编号, 'D-001');
        assert.doesNotMatch(JSON.stringify(sent), /第一批样品待核对/);
        await d.locator('.citation').click();
        await d.waitFor({ state: 'hidden' });
        await p.locator('.source-links button').filter({ hasText: '示例电源' }).waitFor();
        await p.locator('.source-links button').filter({ hasText: '示例电源' }).click();
        await click('从此档案登记试验');
        const ledger = p.locator('dialog.trials');
        const input = (label) => ledger.getByLabel(label, { exact: true });
        assert.equal(await input('客户').inputValue(), '示例电源');
        await input('项目名称').fill('样品验证');
        await input('试验名称或编号').fill('EXP-05');
        await input('产品规格').fill('450V 470uF');
        await click('保存试验');
        await click('更新进展');
        await input('试验状态').selectOption('进行中');
        await input('投入日期').fill('2026-10-01');
        await input('最新进展').fill('正在跟踪');
        await click('保存试验');
        await ledger.locator('summary').nth(1).waitFor();
        await p.keyboard.press('Escape');
        await p.locator('.sidebar').getByText('FAE 助手').click();
        await d.locator('footer textarea').last().fill('T-001 进度如何？');
        await send.click();
        await d.locator('.citation').filter({ hasText: 'T-001' }).click();
        await ledger.locator('dd').getByText('正在跟踪', { exact: true }).first().waitFor();
        await click('查看关联档案 ↗');
        await panel.locator('h2').filter({ hasText: '示例电源' }).waitFor();
        await panel.getByText(/T-001 · EXP-05/).click();
        await ledger.locator('summary').nth(1).waitFor();
        await ledger.getByText('查看关联档案 ↗').click();
        await panel.getByText('登记拜访').click();
        const w = p.locator('dialog.work');
        const field = (label) => w.getByLabel(label, { exact: true });
        assert.equal(await field('客户').inputValue(), '示例电源');
        await field('拜访对象').fill('陈工');
        await field('拜访内容').fill('验证纹波');
        await field('双方承诺').fill('寄样');
        await field('来源资料编号').fill('D-001');
        await field('关联试验').selectOption('T-001');
        await w.getByText('保存拜访').click();
        await w.getByText('新增跟进').click();
        assert.equal(await field('跟进事项').inputValue(), '寄样');
        await field('截止日期').fill('2025-01-01');
        await w.getByText('保存跟进').click();
        await w.getByText('查看拜访 ↗').waitFor();
        await w.getByText('日程', { exact: true }).click();
        await w.locator('.dossier-row').filter({ hasText: '已逾期' }).click();
        await w.getByText('编辑记录').click();
        await field('跟进状态').selectOption('已完成');
        await field('处理结果与反馈').fill('样品已送达');
        await w.getByText('保存跟进').click();
        await w.locator('summary').nth(1).waitFor();
        await w.getByText('＋ 技术宣导').click();
        await field('宣导主题').fill('电源架构');
        await field('未来架构').fill('架构草案');
        await w.getByText('保存技术宣导').click();
        await w.getByText('编辑记录').waitFor();
        await w.getByText('周报', { exact: true }).click();
        await w.locator('.work-text').filter({ hasText: '样品已送达' }).waitFor();
        await p.keyboard.press('Escape');
        await p.locator('.sidebar').getByText('FAE 助手').click();
        await d.locator('footer textarea').last().fill('V-001 拜访内容？');
        await send.click();
        await d.locator('.citation').filter({ hasText: 'V-001' }).click();
        await w.getByText('新增跟进').waitFor();
        await w.getByText('查看原资料 ↗').click();
        await w.waitFor({ state: 'hidden' });
        await click('起草拜访');
        assert.equal(await field('拜访内容').inputValue(), '验证寿命性能');
        assert.equal(await field('来源资料编号').inputValue(), 'D-001');
        await p.keyboard.press('Escape');
        await p.locator('.sidebar').getByText('FAE 助手').click();
        await d.locator('article.assistant .message-actions summary').last().click();
        await d.getByText('宣导草稿', { exact: true }).last().click();
        assert.match(await field('宣导提纲与资料依据').inputValue(), /验证纹波/);
        await p.keyboard.press('Escape');
        const saved = await p.evaluate(() => window.desk.assistant('work', { action: 'list' }));
        assert.equal(saved.items.length, 3);
        await p.locator('.sidebar').getByText('FAE 助手').click();
        await p
          .locator('#chat-rail')
          .getByText(/新对话/)
          .click();
        const compose = d.locator('.compose textarea');
        const client = await p.context().newCDPSession(p);
        const box = await compose.boundingBox();
        const before = calls.length;
        for (const type of ['dragEnter', 'dragOver', 'drop'])
          await client.send('Input.dispatchDragEvent', {
            type,
            x: box.x + 20,
            y: box.y + 20,
            data: { items: [], files: [file], dragOperationsMask: 1 },
          });
        await d.locator('.file-preview').getByText('取消').click();
        assert.equal(calls.length, before);
        const area = await d.locator('.chat-log').boundingBox();
        assert.ok(area.height > 90);
        const note = d.locator('.trial-note');
        for (const value of ['开始', '补充', '再次更新']) {
          await compose.fill('模拟口述' + value);
          await compose.press('Enter');
          await d.locator('article.assistant').last().locator('table').waitFor();
          await d
            .locator('article.user')
            .filter({ hasText: '模拟口述' + value })
            .waitFor();
          await note.locator('summary').waitFor();
          assert.equal(await note.count(), 1);
          if (value === '开始') continue;
          assert.equal(await note.getByLabel('项目').isVisible(), false);
          assert.match(await note.locator('p').innerText(), /冷板\n环境温度/);
          await note.getByText(value === '补充' ? '确认保存' : '确认更新').click();
          await d.getByText(/已保存 · T-002/).waitFor();
        }
        assert.equal(await d.locator('article.assistant strong').count(), 3);
        assert.equal(await d.locator('article.assistant math').count(), 3);
        const revisions = await p.evaluate(() =>
          window.desk.assistant('trials', { action: 'history', id: 2 }),
        );
        assert.equal(revisions.length, 2);
        assert.equal(revisions[0].project, '');
        assert.equal(revisions[0].started, '');
        await p
          .locator('#chat-rail')
          .getByText(/新对话/)
          .click();
        await p.locator('#chat-rail').getByText('历史对话').click();
        await d.getByText(/模拟口述开始 · 3 轮/).click();
        await d.getByText(/已保存 · T-002/).waitFor();
        for (const kind of ['V', 'F', 'B']) {
          await p
            .locator('#chat-rail')
            .getByText(/新对话/)
            .click();
          await compose.fill('模拟记录' + kind);
          await compose.press('Enter');
          await note.getByText('确认保存').click();
          await d.getByText(new RegExp('已保存 · ' + kind + '-')).waitFor();
          if (kind === 'V') await d.getByText(/查看跟进 · F-/).waitFor();
        }
        const records = await p.evaluate(() => window.desk.assistant('work', { action: 'list' }));
        const follow = records.items.find((r) => r.data.title === '寄样');
        assert.equal(follow.data.due, '');
        assert.equal(records.items.find((r) => r.code === follow.data.visit).data.body, '讨论样品');
        await p
          .locator('#chat-rail')
          .getByText(/新对话/)
          .click();
        await p.keyboard.press('Escape');
        await p.locator('.sidebar').getByText('工作邮箱', { exact: true }).click();
        const mail = p.locator('dialog.mail');
        await mail.getByText('连接并保存').waitFor();
        await p.keyboard.press('Escape');
        await click('全部资源');
        const docs = p.locator('.list .row');
        await docs.first().click();
        await docs.nth(2).click({ modifiers: ['Shift'] });
        assert.equal(await p.locator('.row.is-checked').count(), 3);
        await docs.nth(1).click({ modifiers: ['Control'] });
        await docs.nth(2).click({ button: 'right' });
        const n = calls.length;
        await p
          .locator('.file-menu')
          .getByText(/添加到对话中/)
          .click();
        await d.locator('.pinned').nth(1).waitFor();
        assert.equal(calls.length, n);
        await compose.fill('按来源对比两份文件');
        await compose.press('Enter');
        await d.locator('.citation').waitFor();
        const payload = JSON.parse(calls.at(-1).messages.at(-1).content);
        assert.deepEqual(payload.工程资料.map((s) => s.编号).sort(), ['D-001', 'D-003']);
        await p
          .locator('#chat-rail')
          .getByText(/新对话/)
          .click();
        await p.keyboard.press('Escape');
        // Mock only the IMAP transport in the isolated Electron process.
        await app.evaluate(({ app }) => {
          const req = process
            .getBuiltinModule('module')
            .createRequire(app.getAppPath() + '/package.json');
          const { ImapFlow } = req('imapflow');
          const source = Buffer.from(
            [
              'From: test@example.invalid',
              'Subject: FAE sample',
              'MIME-Version: 1.0',
              'Content-Type: multipart/mixed; boundary=DEMO',
              '',
              '--DEMO',
              'Content-Type: text/plain; charset=utf-8',
              '',
              '请提供报告。其余文字不发送。',
              '--DEMO',
              'Content-Type: text/plain',
              'Content-Disposition: attachment; filename="mail-test.txt"',
              '',
              'sample attachment for the isolated test',
              '--DEMO--',
              '',
            ].join('\r\n'),
          );
          Object.assign(ImapFlow.prototype, {
            async connect() {},
            async mailboxOpen() {
              return { exists: 1, uidValidity: 42 };
            },
            async fetchAll() {
              return [{ uid: 8, envelope: { subject: 'FAE sample' } }];
            },
            async fetchOne(id, q) {
              return q.size ? { size: source.length } : { source };
            },
            close() {},
          });
        });
        await p.locator('.sidebar').getByText('工作邮箱', { exact: true }).click();
        await mail.getByLabel('IMAP 服务器').fill('imap.example.invalid');
        await mail.getByLabel('邮箱账号').fill('sample@example.invalid');
        await mail.getByLabel('客户端授权码').fill('mock');
        await mail.getByText('连接并保存').click();
        await mail.locator('.dossier-row').click();
        await mail.locator('.mail-body').evaluate((el) => {
          const range = new Range();
          range.setStart(el.firstChild, 0);
          range.setEnd(el.firstChild, 5);
          const sel = window.getSelection();
          sel.removeAllRanges();
          sel.addRange(range);
          el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
        });
        await mail.getByText('分析选中文字').click();
        await d.getByText('发送含摘录').click();
        await d.locator('article.assistant').waitFor();
        assert.equal(JSON.parse(calls.at(-1).messages.at(-1).content).文档摘录, '请提供报告');
        assert.equal(calls.at(-1).messages.length, 2);
        await p.keyboard.press('Escape');
        await mail.locator('input[type=checkbox]').check();
        await mail.getByText('保存并 AI 分类').click();
        await mail.getByText(/已排队分析 1 份/).waitFor();
        await p.waitForFunction(async () => {
          const rows = await window.desk.library.list({ view: 'inbox', limit: 10 });
          const item = rows.items.find((r) => r.title === 'mail-test');
          if (!item) return false;
          const doc = await window.desk.library.get(item.id);
          return (
            doc.mail?.subject === 'FAE sample' &&
            doc.collections.some((c) => c.name === '邮件附件 · 试验报告')
          );
        });
      }
    } catch (e) {
      console.log((await pText(app)).slice(0, 600));
      throw e;
    } finally {
      await app.close();
    }
  }
  console.log(
    'PASS: drop, restart, trials, visits, follow-up, briefing, weekly report, citations, drafts',
  );
})()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => server.close());
async function pText(app) {
  return app.windows()[0]?.locator('body').innerText() ?? '';
}

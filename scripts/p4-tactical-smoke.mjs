import { chromium } from 'playwright-core';
import { readFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import http from 'node:http';
import assert from 'node:assert/strict';
const fixture = JSON.parse(execFileSync(process.execPath, ['node_modules/vite-node/vite-node.mjs', 'scripts/p4-tactical-fixture.ts', '--json'], { encoding: 'utf8' }));
const html = readFileSync('panel/dist/index.html', 'utf8');
const server = http.createServer((_q, res) => { res.setHeader('content-type', 'text/html;charset=utf-8'); res.end('<!doctype html><body style="margin:0"></body>'); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1024, height: 844 } }), errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(8000);
  await page.goto('http://127.0.0.1:' + server.address().port);
  await page.evaluate(({ fixture, html }) => {
    const vars = { panel: fixture }; window.readSave = () => vars.panel; window.writes = 0;
    window.TavernHelper = { getVariables: () => vars, insertOrAssignVariables: (value) => { window.writes++; Object.assign(vars, value); } };
    window.SillyTavern = { getContext: () => ({ chatId: 'tactical-ui-test' }) };
    const frame = document.createElement('iframe'); frame.id = 'panel'; frame.style = 'position:fixed;inset:0;border:0;width:100%;height:100%'; frame.srcdoc = html; document.body.append(frame);
  }, { fixture, html });
  const p = page.frameLocator('#panel');
  const idle = () => p.locator('body:not([aria-busy="true"])').waitFor(); await p.locator('.grid-board').waitFor();
  const before = await page.evaluate(() => ({ save: JSON.stringify(window.readSave()), writes: window.writes }));
  await p.locator('.grid-cell[data-cell="24"]').click(); await idle();
  assert.match(await p.locator('.map-inspector').innerText(), /连续守住2个完整回合/);
  const enemyCell = p.locator('.grid-cell[data-cell="31"]');
  await enemyCell.focus();
  await page.keyboard.down('Enter');
  try {
    assert.match(await enemyCell.getAttribute('class'), /\bconfirm-ready\b/);
    await page.keyboard.down('Enter');
    await idle();
    assert.match(await enemyCell.getAttribute('class'), /\bconfirm-ready\b/);
    assert.ok(await p.locator('.command-finish [data-action="grid-execute"]').isEnabled());
  } finally { await page.keyboard.up('Enter'); }
  assert.match(await p.locator('.penetration-preview').innerText(), /无法穿透/);
  assert.equal(await p.locator('.command-actor h3').innerText(), '前锋术士');
  await p.locator('.grid-cell[data-cell="29"]').click(); await idle();
  assert.match(await p.locator('.map-inspector').innerText(), /地面不可通行/);
  assert.equal(await p.locator('.command-finish [data-action="grid-move"]').isDisabled(), true);
  await p.locator('.command-modes').getByRole('button', { name: '技能', exact: true }).click(); await idle();
  const fire = fixture.battle.snap.combatants.find((u) => u.id === 'a').abilities.find((a) => a.definitionId === 'bp-firestorm');
  const heal = fixture.battle.snap.combatants.find((u) => u.id === 'a').abilities.find((a) => a.definitionId === 'bp-mending');
  await p.locator('[data-role="grid-mode"]').selectOption(fire.id); await idle();
  await p.locator('.grid-cell[data-cell="31"]').click(); await idle();
  assert.equal(await p.locator('.grid-cell.area-hit').count(), 2);
  assert.match(await p.locator('.area-preview').innerText(), /铁甲守卫、守点步兵/);
  assert.equal(await p.locator('.tactical-workspace').innerText().then((t) => t.includes('未发现的伏兵')), false);
  mkdirSync('panel/smoke-shots', { recursive: true });
  for (const [width, theme] of [[390, 'dark'], [1024, 'light']]) {
    await page.setViewportSize({ width, height: 844 });
    await p.locator('body').evaluate((el, theme) => { el.dataset.theme = theme; scrollTo(0, 0); }, theme);
    assert.ok(await p.locator('body').evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    assert.ok(await p.locator('.command-modes button').evaluateAll((buttons) => buttons.every((b) => b.getBoundingClientRect().width >= 44 && b.getBoundingClientRect().height >= 44)));
    await page.screenshot({ path: 'panel/smoke-shots/p4-tactical-map-' + width + '-' + theme + '.png' });
    await p.locator('.grid-command').scrollIntoViewIfNeeded();
    await page.screenshot({ path: 'panel/smoke-shots/p4-tactical-command-' + width + '-' + theme + '.png' });
  }
  if (process.argv.includes('--visual-only')) { assert.deepEqual(errors, []); console.log('✓ 更新后的逐目标范围预览与390深色/1024浅色画面通过；未重复治疗和保存流程'); }
  else {
    await p.locator('[data-role="grid-mode"]').selectOption(heal.id); await idle();
    const allyCell = p.locator('.grid-cell[data-cell="44"]');
    await allyCell.click(); await idle();
    assert.equal(await p.locator('[data-role="grid-target"]').inputValue(), 'c');
    assert.match(await p.locator('.action-preview').innerText(), /预计恢复/);
    assert.equal(await p.locator('.command-actor h3').innerText(), '前锋术士');
    assert.deepEqual(await page.evaluate(() => ({ save: JSON.stringify(window.readSave()), writes: window.writes })), before);

    // 进行中的战斗在会话内更新，宿主存档保留开战检查点。
    const budget = p.locator('.grid-budgets');
    const movementLeft = async () => Number((await budget.innerText()).match(/移动 ([\d.]+)\//)?.[1]);
    await p.locator('.command-finish [data-action="grid-execute"]').click(); await idle();
    assert.ok(Number(await allyCell.locator('.grid-hp b').innerText()) > 40);
    assert.match(await budget.innerText(), /主行动 0/);
    const beforeMove = await movementLeft();
    assert.ok(Number.isFinite(beforeMove));
    await p.locator('.command-modes button').filter({ hasText: '移动' }).click(); await idle();
    await allyCell.click(); await idle();
    assert.match(await p.locator('.move-preview').innerText(), /花费2移动/);
    await p.locator('.command-finish [data-action="grid-move"]').click(); await idle();
    assert.equal(await p.locator('[data-current-unit="a"]').getAttribute('data-current-position'), '44');
    assert.equal(await movementLeft(), beforeMove - 2);
    assert.deepEqual(errors, []);
    console.log('✓ Enter 自动重复只预览；查看零保存；治疗与移动到友方同格生效；390深色、1024浅色无溢出，触控≥44px');
  }
} finally { await browser.close(); await new Promise((r) => server.close(r)); }

import assert from 'node:assert/strict';
import { resolve } from 'node:path';

// Keep the complete CDP accessibility tree for each state, not just a locator count.
// Relate DOM geometry and focus to the browser's computed role/name by backend node id.
const controls = 'button,input,textarea,select,a[href],summary,[contenteditable=true],[tabindex],[role=button],[role=separator],[role=switch],[role=checkbox],[role=tab],[role=combobox],[role=link]';
const canary = 'PRIVATE_FIXTURE_CANARY';
async function inspect(page, cdp) {
  const [{ nodes: ax }, { root }, view] = await Promise.all([
    cdp.send('Accessibility.getFullAXTree'), cdp.send('DOM.getDocument'),
    page.evaluate(selector => {
      const all = Array.from(document.querySelectorAll(selector));
      const candidates = all.map((el, index) => {
        const r = el.getBoundingClientRect(), css = getComputedStyle(el);
        const { x, y, width, height } = r;
        if (!width || !height || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return null;
        const cx = x + width / 2, cy = y + height / 2, hit = document.elementFromPoint(cx, cy);
        const inViewport = r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight;
        let left = Math.max(0, r.left), top = Math.max(0, r.top), right = Math.min(innerWidth, r.right), bottom = Math.min(innerHeight, r.bottom);
        for (let p = el.parentElement; p; p = p.parentElement) {
          const s = getComputedStyle(p), b = p.getBoundingClientRect();
          if (/^(auto|scroll|hidden|clip)$/.test(s.overflowX)) { left = Math.max(left, b.left); right = Math.min(right, b.right); }
          if (/^(auto|scroll|hidden|clip)$/.test(s.overflowY)) { top = Math.max(top, b.top); bottom = Math.min(bottom, b.bottom); }
        }
        const painted = right > left && bottom > top;
        const effectiveHit = painted ? document.elementFromPoint((left + right) / 2, (top + bottom) / 2) : null;
        const message = el.closest('[data-message-id]'), card = el.closest('article[data-kind]'), session = el.closest('[data-session-id]');
        const owner = message ? `message:${message.dataset.messageId}` + (card ? `:card:${[...message.querySelectorAll('article[data-kind]')].indexOf(card)}` : '')
          : session ? `session:${session.dataset.sessionId}`
          : el.matches('button[aria-label="新对话"]') && el.closest('[data-pane=history]') ? 'history' : 'workspace';
        return { index, tag: el.tagName.toLowerCase(), label: el.getAttribute('aria-label'), className: el.className,
          pane: el.closest('[data-pane]')?.getAttribute('data-pane') ?? 'shared', text: (el.innerText ?? '').trim().slice(0, 160),
          disabled: el.matches(':disabled,[aria-disabled=true]'), tabIndex: el.tabIndex,
          value: el.value, options: el.options ? [...el.options].map(o => ({ label: o.label, value: o.value, selected: o.selected })) : undefined,
          focused: el === document.activeElement, focusVisible: el.matches(':focus-visible'), outline: `${css.outlineWidth} ${css.outlineStyle} ${css.outlineColor}`,
          rect: { x, y, width, height }, owner, inViewport, painted, visibleRect: painted ? { left, top, right, bottom } : null,
          visibleHitSelf: effectiveHit ? el.contains(effectiveHit) : null, centerHitsSelf: hit && el.contains(hit), centerHit: hit?.tagName.toLowerCase() ?? null };
      }).filter(Boolean);
      const rect = el => { const { x, y, width, height } = el.getBoundingClientRect(); return { x, y, width, height }; };
      return { viewport: { width: innerWidth, height: innerHeight, documentWidth: document.documentElement.scrollWidth,
        reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches }, candidates,
        panes: [...document.querySelectorAll('[data-pane]')].map(el => ({ name: el.dataset.pane, active: el.dataset.active,
          inert: !!el.closest('[inert]'), rect: rect(el) })), text: document.body.innerText,
        alerts: [...document.querySelectorAll('[role=alert]')].map(el => el.innerText),
        statuses: [...document.querySelectorAll('[role=status]')].map(el => el.innerText),
        animations: [...document.querySelectorAll('.av-run-status > .dc-activity-dots')].map(el => ({
          hiddenFromAT: el.getAttribute('aria-hidden'),
          dots: Array.from(el.children, dot => getComputedStyle(dot).animationName),
        })),
        privateInDOM: document.getElementById('root').outerHTML.includes('PRIVATE_FIXTURE_CANARY') };
    }, controls),
  ]);
  const { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: controls });
  const byBackend = new Map(ax.filter(n => !n.ignored && n.backendDOMNodeId).map(n => [n.backendDOMNodeId, n]));
  const inventory = await Promise.all(view.candidates.map(async ({ index, ...el }) => {
    const { node } = await cdp.send('DOM.describeNode', { nodeId: nodeIds[index] });
    const role = byBackend.get(node.backendNodeId);
    return { ...el, backendDOMNodeId: node.backendNodeId, role: role?.role?.value, name: role?.name?.value };
  }));
  delete view.candidates;
  return { ...view, inventory, ax };
}

export async function inspectBaseline({ page, cdp, base, report, save }) {
  await cdp.send('Accessibility.enable'); await cdp.send('DOM.enable');
  await page.setViewportSize({ width: 390, height: 720 });
  await page.goto(base + 'baseline/index.html');
  await page.getByRole('button', { name: 'Agent', exact: true }).click();
  const oldName = '搜索 Agent 或会话';
  await page.getByRole('button', { name: oldName }).click();
  await page.getByRole('textbox', { name: oldName }).waitFor();
  const old = await inspect(page, cdp); await save('baseline-compact-search.json', old);
  const collision = old.inventory.filter(el => el.name === oldName).map(({role, name, rect}) => ({role, name, rect}));
  assert.deepEqual(collision.map(el => el.role).sort(), ['button','textbox']);
  Object.assign(report.baseline, { file: 'baseline-compact-search.json', searchControlCount: collision.length, collision });
  await page.setViewportSize({ width: 1100, height: 720 });
}

async function focused(page) {
  return page.evaluate(() => {
    const el = document.activeElement, css = getComputedStyle(el), pane = el.closest('[data-pane]');
    return { tag: el.tagName, name: el.getAttribute('aria-label') || (el.innerText ?? '').trim().slice(0, 60),
      pane: pane?.dataset.pane, paneActive: pane?.dataset.active, tabIndex: el.tabIndex,
      visible: el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }), focusVisible: el.matches(':focus-visible'),
      ring: { style: css.outlineStyle, width: css.outlineWidth, color: css.outlineColor, shadow: css.boxShadow } };
  });
}
export async function coverModes({ page, cdp, base, report, save }) {
  await cdp.send('Accessibility.enable'); await cdp.send('DOM.enable');
  const workspace = page.locator('.av-agent-workspace');
  const toolbar = workspace.locator(':scope > header');
  const reading = toolbar.locator('details');
  const toggle = reading.locator('summary[aria-label="阅读设置"]');
  const mode = reading.getByRole('combobox', { name: '对话模式', exact: true });
  const scale = reading.getByRole('combobox', { name: '对话字号', exact: true });
  const nativeMode = reading.locator('select[aria-label="对话模式"]');
  const modelSelect = page.getByRole('combobox', { name: '当前会话模型', exact: true });
  const isOpen = () => reading.evaluate(el => el.open);
  async function openReading() {
    await toggle.waitFor();
    if (!await isOpen()) await toggle.click();
    await mode.waitFor();
    assert.ok(await mode.isEnabled());
    assert.deepEqual(await mode.locator('option').evaluateAll(items => items.map(o => o.value)), ['simple', 'coding']);
  }
  async function closeReading() {
    await toggle.click();
    assert.equal(await isOpen(), false);
    assert.equal(await nativeMode.isVisible(), false);
  }
  async function restoredMode(expected) {
    await toggle.waitFor();
    assert.equal(await isOpen(), false);
    await openReading();
    assert.equal(await mode.inputValue(), expected);
    await closeReading();
  }
  const button = name => page.getByRole('button', { name, exact: typeof name === 'string' });
  const search = page.getByRole('textbox', { name: '搜索会话' }), input = page.getByRole('textbox', { name: 'DCC Buddy 消息' });
  const text = s => page.getByText(s, { exact: true });
  const send = button('发送消息'), stop = button('停止');
  const fresh = toolbar.getByRole('button', { name: '新对话', exact: true });
  const historyPane = page.locator('[data-pane=history]');
  const historyNew = historyPane.getByRole('button', { name: '新对话', exact: true });
  const history = button('记录'), chat = button('对话'), running = page.locator('.av-run-status[role=status]');
  const scenario = name => page.evaluate(async n => (await import('./fixture.js')).scenario(n), name);
  const ledger = () => page.evaluate(async () => (await import('./fixture.js')).ledger());
  const commandLedger = async () => (await ledger()).filter(r => r.kind !== 'selectModel');
  const observe = () => page.evaluate(() => ({ mode: document.querySelector('select[aria-label="对话模式"]')?.value,
    draft: document.querySelector('textarea')?.value, current: document.querySelector('[aria-current="page"] strong')?.textContent,
    running: document.querySelector('.av-run-status')?.textContent, alerts: [...document.querySelectorAll('[role=alert]')].map(el => el.textContent) }));
  async function action(name, fn) {
    const entry = { name, before: await observe() }; report.actions.push(entry);
    try { await fn(); entry.after = await observe(); } catch (e) { entry.failure = String(e); throw e; }
  }
  async function capture(id) {
    // Settle layout/ResizeObserver before correlating independent protocol snapshots.
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    const state = await inspect(page, cdp);
    await save(id + '.json', state);
    const records = state.inventory.map(({ tag, role, name, disabled, pane, owner, inViewport, painted, visibleHitSelf, centerHitsSelf }) => ({ tag, role, name, disabled, pane, owner, inViewport, painted, visibleHitSelf, centerHitsSelf }));
    report.states.push({ id, file: id + '.json', controls: records });
    assert.ok(!state.privateInDOM && !JSON.stringify(state.ax).includes(canary), 'Private fixture data visible: ' + id);
    assert.ok(state.viewport.documentWidth <= state.viewport.width, 'Horizontal document overflow: ' + id);
    const actionableRoles = new Set(['button', 'textbox', 'combobox', 'separator', 'link', 'checkbox', 'switch', 'tab', 'slider']);
    const actionable = records.filter(el => el.tag === 'summary' || actionableRoles.has(el.role));
    for (const item of actionable) assert.ok(item.name?.trim(), `Unnamed ${item.role} in ${id}`);
    // A message-owned copy is distinct from the copy of another answer. Do not treat
    // two same-named controls within one owner (even of different roles) as independent.
    const names = actionable.map(el => el.owner + ' / ' + el.name);
    assert.equal(new Set(names).size, names.length, 'Duplicate visible action names: ' + id + ' ' + names.join(', '));
    // A closed native disclosure keeps the select mounted but outside the AX tree.
    assert.equal(await reading.count(), 1, id);
    assert.equal(await page.locator('select[aria-label="对话模式"]').count(), 1, id);
    assert.equal(await nativeMode.count(), 1, id);
    const summaries = actionable.filter(el => el.name === '阅读设置');
    assert.equal(summaries.length, 1, id);
    assert.ok(summaries[0].tag === 'summary' && summaries[0].visibleHitSelf, id);
    const modes = actionable.filter(el => el.name === '对话模式');
    assert.equal(modes.length, await isOpen() ? 1 : 0, id);
    for (const item of modes) assert.ok(item.role === 'combobox' && !item.disabled && item.visibleHitSelf, id);
    const picker = actionable.filter(el => el.name === '当前会话模型');
    assert.ok(picker.length <= 1, id);
    for (const item of picker) assert.ok(item.role === 'combobox' && item.visibleHitSelf, id);
    return state;
  }
  async function keyboardCycle(id, compactPane) {
    // Tabbing out closes the disclosure. Wrap to its summary and re-enter by keyboard.
    assert.equal(await isOpen(), false);
    await toggle.focus();
    await page.keyboard.press('Enter');
    await mode.waitFor();
    await page.keyboard.press('Tab');
    assert.equal((await focused(page)).name, '对话模式');
    const visited = [];
    for (let i = 0; i < 30; i++) {
      await page.keyboard.press('Tab'); const item = await focused(page); visited.push(item);
      assert.ok(item.visible, `Invisible tab stop: ${id}`);
      if (compactPane && item.pane) assert.equal(item.pane, compactPane, 'Hidden compact panel took keyboard focus');
      if (item.name === '阅读设置') break;
      assert.notEqual(item.name, '对话模式', 'Closed selector remained in tab order');
    }
    assert.equal(visited.at(-1).name, '阅读设置', 'Focus did not wrap to the reading disclosure');
    assert.equal(await isOpen(), false);
    await page.keyboard.press('Enter');
    await mode.waitFor();
    await page.keyboard.press('Tab');
    const ring = await focused(page); visited.push(ring);
    assert.equal(ring.name, '对话模式');
    assert.ok(ring.visible);
    assert.ok(ring.focusVisible && ((parseFloat(ring.ring.width) > 0 && ring.ring.style !== 'none') || ring.ring.shadow !== 'none'), 'Mode select has no visible keyboard focus');
    await page.keyboard.press('Escape');
    assert.equal(await isOpen(), false);
    assert.equal((await focused(page)).name, '阅读设置');
    report.keyboard.push({ id, visited });
  }
  async function choose(value) {
    await openReading();
    await mode.selectOption(value); assert.equal(await mode.inputValue(), value);
    await closeReading();
  }
  async function resize(width, height = 720) {
    await page.setViewportSize({ width, height });
    await workspace.and(page.locator(`[data-compact="${width < 760}"]`)).waitFor();
  }
  const wide = () => resize(1100);
  const narrow = () => resize(390);
  const absent = async loc => assert.equal(await loc.count(), 0);
  const prompt = 'Hello from test\n<think>user-authored example</think>';
  const literal = '<think>literal XML example</think>';
  const publicNames = ['Public progress summary', 'Fixture inspector', 'fixture-check', 'fixture.txt'];
  async function details(visible) {
    for (const name of publicNames) {
      if (visible) await text(name).first().waitFor(); else await absent(text(name));
    }
  }
  const nextReceipt = async (kind, count) => {
    const records = (await ledger()).filter(r => r.kind === kind); assert.equal(records.length, count); return records.at(-1);
  };

  await page.goto(base + 'index.html?instance=bogus&cuemesh=https://example.invalid');
  await text('未连接宿主 · 发送已停用').waitFor();
  assert.ok(await input.isDisabled() && await send.isDisabled() && await historyNew.isDisabled());
  await absent(fresh);
  assert.equal(await nativeMode.inputValue(), 'simple'); await absent(history); await absent(chat);
  await capture('production-disconnected-wide');
  await openReading();
  await absent(scale);
  await capture('production-disconnected-reading');
  await closeReading();
  await narrow(); await action('Open history on the disconnected compact entry', () => history.click());
  await action('Search disconnected history', async () => { await search.fill('sample'); await text('没有匹配的会话').waitFor(); });
  await absent(input); const compactHistory = await capture('production-disconnected-history');
  const searchActions = compactHistory.inventory.filter(el => /搜索/.test(el.name));
  assert.deepEqual(searchActions.map(el => [el.role, el.name]), [['textbox', '搜索会话']]);
  report.searchAfter = { count: searchActions.length, role: searchActions[0].role, name: searchActions[0].name };
  await keyboardCycle('disconnected-history', 'history');
  await action('Return to disconnected conversation', () => chat.click()); await absent(search);
  await keyboardCycle('disconnected-chat', 'conversation');

  await wide(); await page.goto(base + 'fixture.html'); await text('今天想做什么？').waitFor();
  // The responsive layout exposes one new-chat action: the sidebar when history is visible.
  await absent(fresh); assert.ok(await historyNew.isEnabled());
  await capture('connected-idle-wide');
  await action('Inspect scoped 0.1.2 inputs without submitting', async () => {
    await scenario('composer');
    const add = button('添加附件、引用或 Skill');
    await add.waitFor();
    await input.fill('Reading draft');
    await modelSelect.waitFor();
    assert.deepEqual(await modelSelect.locator('option').evaluateAll(items => items.map(o => o.value)),
      ['@default', 'claude-sonnet', 'gpt-5']);
    assert.equal(await modelSelect.inputValue(), 'claude-sonnet');
    assert.ok(await modelSelect.isEnabled());
    await capture('session-model-visible');
    const fontSize = () => input.evaluate(el => parseFloat(getComputedStyle(el).fontSize));
    const before = await fontSize();
    await openReading();
    assert.deepEqual(await scale.locator('option').evaluateAll(items => items.map(o => o.value)), ['90','100','110','125','150']);
    await scale.selectOption('150');
    await page.locator('[data-reading-scale="150"]').waitFor();
    assert.ok(await fontSize() > before);
    await capture('connected-reading-large');
    await input.focus();
    assert.equal(await isOpen(), false);
    await resize(320, 390);
    await add.click();
    const menu = page.getByRole('group', { name: '添加到本轮', exact: true });
    for (const name of [/从本机添加文件/, /上传参考图/, /引用会话/, /选择本轮 Skill/]) {
      const option = menu.getByRole('button', { name });
      await option.waitFor(); assert.ok(await option.isEnabled());
    }
    await page.keyboard.press('Escape');
    await absent(menu);
    assert.equal((await focused(page)).name, '添加附件、引用或 Skill');
    await wide();
    await openReading();
    assert.equal(await scale.inputValue(), '150');
    await scale.selectOption('100');
    await closeReading();
    assert.equal(await fontSize(), before);
    assert.equal(await input.inputValue(), 'Reading draft');
    await add.click();
    await menu.getByRole('button', {name:/引用会话/}).click();
    await page.getByRole('group', { name: '引用会话', exact: true }).getByRole('button', { name: /Test session B/ }).click();
    await button('移除引用 Test session B').click();
    await add.click();
    await menu.getByRole('button', {name:/选择本轮 Skill/}).click();
    await button('Fixture skill').click();
    await button('移除 Fixture skill').click();
    for (const [label, name, mimeType, buffer] of [
      ['添加本地文件', 'note.txt', 'text/plain', Buffer.from('Fixture note')],
      ['添加参考图', 'frame.png', 'image/png', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')],
    ]) {
      await page.getByLabel(label, { exact: true }).setInputFiles({name, mimeType, buffer});
      await button('移除 ' + name).click();
    }
    assert.equal(await input.inputValue(), 'Reading draft');
    await input.fill('');
    await scenario('restore');
    await add.waitFor({ state: 'detached' });
    assert.equal((await commandLedger()).length, 0);
  });
  await action('Select a model for the current host conversation and reset to runtime default', async () => {
    await scenario('composer');
    await modelSelect.waitFor();
    await modelSelect.selectOption('gpt-5');
    await page.waitForFunction(() => document.querySelector('select[aria-label="当前会话模型"]')?.value === 'gpt-5');
    assert.deepEqual((await ledger()).filter(r => r.kind === 'selectModel'),
      [{ kind: 'selectModel', instance: 'test-instance', session: 'a', modelId: 'gpt-5', expectedModelId: 'claude-sonnet' }]);
    await capture('session-model-selected');
    await modelSelect.selectOption('@default');
    await page.waitForFunction(() => document.querySelector('select[aria-label="当前会话模型"]')?.value === '@default');
    assert.equal((await ledger()).filter(r => r.kind === 'selectModel').length, 2);
    await scenario('model-busy');
    assert.ok(await modelSelect.isDisabled());
    await capture('session-model-busy');
    await scenario('restore');
    await absent(modelSelect);
  });
  await action('Resize split history using the separator keyboard control', async () => {
    const divider = page.getByRole('separator', { name: '调整会话侧栏宽度' });
    const before = (await historyPane.boundingBox()).width;
    await divider.focus(); await divider.press('ArrowRight');
    await page.waitForFunction(w => document.querySelector('[data-pane=history]').getBoundingClientRect().width !== w, before);
    report.resize = { before, after: (await historyPane.boundingBox()).width, focus: await focused(page) };
  });
  await keyboardCycle('wide-split');
  await action('Filter and restore current-agent history', async () => {
    await search.fill('nothing matches'); await text('没有匹配的会话').waitFor(); await search.fill('session a');
    await button(/Test session A/).waitFor(); await search.fill('');
  });
  await action('Fill draft and change mode by keyboard without dispatching', async () => {
    await input.fill(prompt.split('\n')[0]);
    await input.press('End');
    await input.press('Shift+Enter');
    await input.pressSequentially(prompt.split('\n')[1]);
    assert.equal(await input.inputValue(), prompt);
    await openReading();
    await mode.focus(); await mode.press('ArrowDown');
    assert.equal(await mode.inputValue(), 'coding'); assert.equal(await input.inputValue(), prompt);
    await mode.press('ArrowUp'); assert.equal(await mode.inputValue(), 'simple'); await closeReading();
    assert.equal((await commandLedger()).length, 0);
  });
  await action('Send once using the button', async () => { await send.click(); await running.waitFor();
    assert.deepEqual(await nextReceipt('send', 1), { kind:'send', instance:'test-instance', session:'a', text:prompt }); });
  assert.equal(await running.count(), 1); assert.ok(await stop.isEnabled() && await historyNew.isDisabled()); await absent(fresh); await absent(send);
  const waiting = await capture('simple-pending-no-text');
  assert.equal(waiting.animations.length, 1);
  assert.equal(waiting.animations[0].hiddenFromAT, 'true');
  assert.equal(waiting.animations[0].dots.length, 3);
  await action('Keep a single accessible live status and no empty activity row while editing a second draft', async () => {
    await input.fill('Draft during pending'); await choose('coding');
    await running.waitFor();
    assert.equal(await running.count(), 1);
    assert.equal(await running.getAttribute('aria-live'), 'polite');
    assert.ok((await running.innerText()).trim(), 'The busy dots need a visible status label');
    assert.equal(await running.locator('.dc-activity-dots[aria-hidden=true]').count(), 1);
    assert.ok(await stop.isEnabled());
    await absent(text('未提供公开活动'));
    await absent(page.locator('.dc-reply[data-streaming=true] article[data-kind]'));
    await details(false);
    assert.equal(await input.inputValue(), 'Draft during pending'); await nextReceipt('send', 1);
  });
  const pendingWithoutRecords = await capture('coding-pending-no-details');
  assert.equal(pendingWithoutRecords.animations.length, 1);
  assert.ok(pendingWithoutRecords.inventory.some(control => control.role === 'button' && control.name === '停止' && !control.disabled));
  await scenario('stream'); await text('Test stream').waitFor(); await details(true); await absent(text('未提供公开活动'));
  assert.equal(await page.locator('.av-agent-user-text').innerText(), prompt);
  assert.ok((await page.locator('.av-agent-reply code').allTextContents()).some(code => code.trim() === literal), 'Literal XML lost from ordinary fenced code');
  await capture('coding-stream');
  await page.screenshot({ path: resolve(report.dir, 'coding-stream.png') });
  await action('Switch streaming run to Simple without a second dispatch', async () => {
    await choose('simple'); await details(false); await running.waitFor(); assert.equal(await input.inputValue(), 'Draft during pending');
    await nextReceipt('send', 1); assert.equal((await commandLedger()).length, 1);
  });
  assert.equal(await page.locator('.av-agent-user-text').innerText(), prompt);
  assert.ok((await page.locator('.av-agent-reply code').allTextContents()).some(code => code.trim() === literal));
  await capture('simple-stream');
  await page.screenshot({ path: resolve(report.dir, 'simple-stream.png') });
  report.screenshots = ['simple-stream.png', 'coding-stream.png'];
  await page.emulateMedia({ reducedMotion: 'reduce' }); const reduced = await capture('simple-stream-reduced-motion');
  assert.deepEqual(reduced.animations, [{ hiddenFromAT: 'true', dots: ['none', 'none', 'none'] }]);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await action('Respect a host-revoked cancel permission', async () => {
    await scenario('revoke-cancel'); assert.ok(await stop.isDisabled()); await nextReceipt('cancel', 0);
    await capture('simple-stop-not-permitted'); await scenario('permit-cancel'); assert.ok(await stop.isEnabled());
  });
  await action('Stop the current run once', async () => { await stop.click(); await text('Cancelled by test host').waitFor();
    assert.equal((await nextReceipt('cancel', 1)).key, 'r'); await absent(running); });
  await capture('simple-cancelled');
  await action('Send a second run with Enter, then accept host completion', async () => {
    await input.fill('Finish this test'); await input.press('Enter'); await running.waitFor(); await nextReceipt('send', 2);
    await scenario('complete'); await text('Completed public response').waitFor(); await absent(running); await details(false);
  });
  await capture('simple-completed');
  await action('Copy completed public reply to test-only sink', async () => { await page.locator('.av-agent-assistant').getByRole('button', { name: /复制回复/ }).click();
    assert.equal((await nextReceipt('copy', 1)).text, 'Completed public response'); });
  await action('Show public completion detail without re-running', async () => { await choose('coding'); await details(true); await nextReceipt('send', 2); });
  await capture('coding-completed');
  for (const kind of ['tool','command','diff']) {
    const card = page.locator(`article[data-kind="${kind}"]`);
    const disclosure = card.locator('button[aria-expanded]');
    if (!await disclosure.count()) continue; // A public label/status alone does not need a disclosure.
    await action(`Expand and collapse the public ${kind} detail`, async () => {
      await disclosure.click(); assert.equal(await disclosure.getAttribute('aria-expanded'), 'true');
      if (kind === 'diff') await text('+after').waitFor();
      await capture('coding-expanded-' + kind); await disclosure.click(); assert.equal(await disclosure.getAttribute('aria-expanded'), 'false');
    });
  }
  await action('Copy public diff to the synthetic clipboard', async () => {
    const copy = page.locator('article[data-kind=diff] button:not([aria-expanded])');
    await copy.click(); assert.equal((await nextReceipt('copy', 2)).text, '@@ -1 +1 @@\n-before\n+after');
  });
  await action('Copy two separate answers by their message ownership', async () => {
    await scenario('multi-reply'); await text('Second public answer').waitFor();
    for (const [index, [id, answer]] of [['first-public', 'First public answer'], ['second-public', 'Second public answer']].entries()) {
      const owner = page.locator(`[data-message-id="${id}"]`);
      assert.equal(await owner.getAttribute('role'), 'group');
      assert.equal(await owner.getAttribute('aria-label'), `助手回复 · ${index + 1}`);
      const copy = owner.getByRole('button', {name: /复制回复/});
      assert.equal(await copy.count(), 1); await copy.click();
      assert.equal((await nextReceipt('copy', 3 + index)).text, answer);
    }
    await capture('coding-two-message-copy-owners');
  });
  await action('Load the remaining lines of a long public diff', async () => {
    await scenario('large-diff'); await text('Large public diff preview').waitFor();
    await page.locator('article[data-kind=diff] button[aria-expanded]').click();
    const load = page.locator('.av-agent-diff-footer button'); await load.waitFor();
    assert.equal(await page.locator('.av-agent-diff-line').count(), 240);
    await capture('coding-diff-more-lines'); await load.click();
    assert.equal(await page.locator('.av-agent-diff-line').count(), 250); await absent(load);
    await scenario('restore'); await text('今天想做什么？').waitFor();
  });
  for (const [kind, notice] of [['approval','Fixture host requires confirmation'],['error','Fixture host reported an error']]) {
    await scenario(kind);
    for (const m of ['simple','coding']) {
      await choose(m); await page.getByRole('alert').filter({ hasText: notice }).waitFor();
      const state = await capture(`${m}-host-${kind}`);
      assert.ok(!state.inventory.some(el => ['approve','批准','同意'].includes(el.name?.toLowerCase())), 'Unexpected approval command');
    }
  }
  await narrow(); await history.click();
  await action('Read scoped alerts from compact History in both modes', async () => {
    for (const [kind, label] of [['approval','需要在宿主中确认'],['error','运行错误']]) {
      await scenario(kind);
      for (const value of ['simple', 'coding']) {
        await choose(value); const alert = page.getByRole('alert'); await alert.filter({ hasText: label }).waitFor();
        assert.equal(await alert.count(), 1); await capture(`compact-history-${value}-${kind}`);
      }
    }
  });
  await chat.click(); await wide(); await scenario('clear-notice');
  await action('Verify no-session and orphaned scopes suppress stale output', async () => {
    for (const state of ['no-session','orphaned']) {
      await scenario(state); await text('选择或新建会话').waitFor(); assert.ok(await input.isDisabled() && await send.isDisabled());
      await absent(stop); await absent(page.getByRole('alert')); await capture('coding-' + state);
    }
    await scenario('disconnected'); await text('未连接宿主 · 发送已停用').waitFor(); await absent(page.getByRole('alert')); await capture('coding-disconnected');
    await scenario('restore'); await text('今天想做什么？').waitFor();
  });
  await action('Report dispatch rejection without exposing raw host error', async () => {
    await scenario('reject-next'); await input.fill('Fixture rejected'); await send.click(); await page.getByRole('alert').waitFor();
    await nextReceipt('send', 3); await absent(running); await capture('coding-dispatch-error');
    await choose('simple'); await page.getByRole('alert').waitFor(); await capture('simple-dispatch-error');
  });
  await resize(760); await absent(chat); await absent(history); await search.waitFor(); await input.waitFor(); await capture('breakpoint-760-split');
  await resize(759); await history.waitFor(); await absent(search); await capture('breakpoint-759-compact');
  await narrow();
  await action('Create session in compact History; return to Conversation', async () => {
    await history.click(); await absent(input); await absent(fresh); await historyNew.waitFor(); await capture('simple-compact-history');
    await choose('coding'); await capture('coding-compact-history'); await keyboardCycle('bound-compact-history','history');
    await historyNew.click(); await fresh.waitFor(); await absent(historyNew);
    assert.ok(await fresh.isEnabled());
    await toolbar.getByRole('heading', { name: 'Test agent', exact: true }).waitFor(); await capture('coding-compact-chat');
    const target = await focused(page); assert.equal(target.tag, 'H2'); assert.equal(target.name, 'Test agent');
    report.compactCreateFocus = target; await nextReceipt('create', 1); await keyboardCycle('bound-compact-chat','conversation');
  });
  await action('Open compact A and B sessions via sidebar only', async () => {
    await history.click(); await historyPane.getByRole('button', {name:/Test session A/}).click(); await text('A restored').waitFor(); await absent(search);
    await history.click(); await historyPane.getByRole('button', {name:/Test session B/}).click(); await text('B restored').waitFor();
    assert.equal((await nextReceipt('open', 2)).session, 'b');
  });
  await action('Persist the mode across reload of the trusted-host entry', async () => {
    assert.equal(await page.evaluate(() => localStorage.getItem('dcc-buddy:conversation-mode:v1')), 'coding');
    assert.equal(await page.evaluate(() => localStorage.getItem('dcc-assistant:conversation-mode:v1')), 'coding');
    report.hostReceipts = await ledger(); await page.reload(); await restoredMode('coding');
    assert.deepEqual(await commandLedger(), []); await capture('coding-persisted-compact');
  });
  await scenario('long-reply'); const viewport = page.locator('.av-agent-viewport');
  await action('Scroll up, then jump to latest on overflow', async () => {
    await text('Paragraph 90').waitFor({ state:'attached' });
    await viewport.hover(); await page.mouse.wheel(0, -9000);
    const latest = page.locator('.av-agent-latest'); await latest.waitFor();
    report.scroll = { before: await viewport.evaluate(el => el.scrollTop), label: await latest.getAttribute('aria-label') };
    await capture('compact-jump-available'); await latest.click();
    await page.waitForFunction(() => { const el = document.querySelector('.av-agent-viewport'); return el.scrollHeight - el.clientHeight - el.scrollTop < 3; });
    report.scroll.after = await viewport.evaluate(el => el.scrollTop);
    assert.ok(report.scroll.after > report.scroll.before);
  });
  await action('Use the mode selector with unavailable preference storage', async () => {
    // Scope a throwing storage getter to the synthetic page's next document only. No permission
    // is granted, no host settings are changed and the actual production entry remains untouched.
    await page.addInitScript(() => { if (location.pathname.endsWith('/fixture.html'))
      Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Synthetic storage unavailable', 'SecurityError'); } }); });
    await page.reload(); await restoredMode('simple');
    await choose('coding'); await capture('storage-unavailable-in-memory');
    await page.reload(); await restoredMode('simple'); assert.deepEqual(await commandLedger(), []);
  });
  report.gaps.push('Native hosts and model/transport integration are deliberately not exercised; clipboard results are verified against the fixture write sink only.');
}

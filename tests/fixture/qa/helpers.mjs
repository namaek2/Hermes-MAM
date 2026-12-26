// Shared assertions and DOM checks for the fixture QA suites (plain Node, no test-runner dependency).
export const FORBIDDEN_RAW = [
  'ada@example.com', 'ops@example.com', 'billing@acme.test', 'research@example.com',
  'zero@example.com', 'tiny@example.com', 'missing@example.com', 'shared@example.com',
  'nova@example.com', 'nova-primary@example.com',
  'lab@example.com', 'secret.invalid', 'https://secret.invalid/api',
];
export const EMAIL_SHAPE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
export const RICH_ACTIVE_SUMMARY_EN = [
  'Acme: Ada Lovelace <[email hidden]> 63% remaining · Weekly',
  'Acme: Spent quota <[email hidden]> 0% remaining · Daily',
  'Acme: Tiny margin <[email hidden]> <1% remaining · Five hour',
  'Acme: Missing reading <[email hidden]> value missing',
  'Acme: Team shared ([email hidden]) limited',
  'Acme: Backup 36% remaining · Weekly',
  'Acme: Shared alias <[email hidden]> 75% remaining · Five hour',
  'Nova: Nova primary <[email hidden]> 80% remaining · Daily',
  'Beta: Beta account auth unavailable',
].join('; ');
export const RICH_ACTIVE_ARIA_EN = `Hermes MAM: ${RICH_ACTIVE_SUMMARY_EN}. Open display popover.`;
export const RICH_ACTIVE_SUMMARY_KO = [
  'Acme: Ada Lovelace <[email hidden]> 63% 남음 · Weekly',
  'Acme: Spent quota <[email hidden]> 0% 남음 · Daily',
  'Acme: Tiny margin <[email hidden]> <1% 남음 · Five hour',
  'Acme: Missing reading <[email hidden]> 값 없음',
  'Acme: Team shared ([email hidden]) 제한됨',
  'Acme: Backup 36% 남음 · Weekly',
  'Acme: Shared alias <[email hidden]> 75% 남음 · Five hour',
  'Nova: Nova primary <[email hidden]> 80% 남음 · Daily',
  'Beta: Beta account 인증 사용 불가',
].join('; ');
export const RICH_ACTIVE_ARIA_KO = `Hermes MAM: ${RICH_ACTIVE_SUMMARY_KO}. 표시 팝오버 열기.`;
export const RICH_ACTIVE_COUNT = 9;

export function assert(condition, message) {
  if (!condition) throw new Error(`Assertion failed: ${message}`);
}
export function assertEqual(actual, expected, message) {
  if (actual !== expected) throw new Error(`Assertion failed: ${message} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`);
}
export function assertIncludes(haystack, needle, message) {
  if (!String(haystack).includes(needle)) throw new Error(`Assertion failed: ${message} (missing ${JSON.stringify(needle)} in ${JSON.stringify(String(haystack).slice(0, 400))})`);
}
export function assertNotIncludes(haystack, needle, message) {
  if (String(haystack).includes(needle)) throw new Error(`Assertion failed: ${message} (unexpected ${JSON.stringify(needle)})`);
}
export function assertMatch(value, regex, message) {
  if (!regex.test(String(value))) throw new Error(`Assertion failed: ${message} (${JSON.stringify(String(value))} !~ ${regex})`);
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function waitUntil(check, label, timeout = 10000, interval = 80) {
  const deadline = Date.now() + timeout;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await sleep(interval);
  }
  throw new Error(`Timed out waiting for ${label}${lastError ? `: ${lastError.message}` : ''}`);
}

export async function waitForText(page, text, timeout = 10000) {
  await page.waitForFunction((needle) => document.body && document.body.innerText.includes(needle), text, { timeout });
}

export async function waitForRouteData(page, expected = 'Ada Lovelace') {
  await page.locator('.hermes-mam-page').waitFor({ state: 'visible', timeout: 15000 });
  await waitForText(page, expected, 15000);
}

export async function control(page, method, ...args) {
  return page.evaluate(([name, params]) => {
    const controller = window.__mamFixture;
    if (!controller || typeof controller[name] !== 'function') throw new Error(`Missing fixture control: ${name}`);
    return controller[name](...params);
  }, [method, args]);
}

export function chip(page) {
  return page.locator('.hermes-mam-chip');
}
export async function chipAria(page) {
  return (await chip(page).getAttribute('aria-label')) || '';
}
export function popover(page) {
  return page.locator('.hermes-mam-pop');
}
export function chipItems(page) {
  return page.locator('.hermes-mam-chip .hermes-mam-status-item');
}
export async function chipDetails(page) {
  return page.evaluate(() => {
    const chipEl = document.querySelector('.hermes-mam-chip');
    if (!chipEl) return null;
    const items = [...chipEl.querySelectorAll('.hermes-mam-status-item')].map((el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      const providerEl = el.querySelector('.hermes-mam-status-provider');
      const nameEl = el.querySelector('.hermes-mam-status-name');
      const valueEl = el.querySelector('.hermes-mam-status-value');
      const bar = el.querySelector('.hermes-mam-bar');
      const fill = el.querySelector('.hermes-mam-bar-fill');
      const ring = el.querySelector('.hermes-mam-ring');
      const circles = ring ? [...ring.querySelectorAll('circle')] : [];
      return {
        key: el.getAttribute('data-mam-key') || '',
        state: el.getAttribute('data-state') || '',
        provider: providerEl ? providerEl.textContent : '',
        providerCount: el.querySelectorAll('.hermes-mam-status-provider').length,
        dataProvider: el.getAttribute('data-provider') || '',
        name: nameEl ? nameEl.textContent : '',
        nameScrollWidth: nameEl ? nameEl.scrollWidth : null,
        nameClientWidth: nameEl ? nameEl.clientWidth : null,
        value: valueEl ? valueEl.textContent : '',
        text: el.innerText || '',
        textContent: el.textContent || '',
        valueFlexShrink: valueEl ? getComputedStyle(valueEl).flexShrink : null,
        valueWhiteSpace: valueEl ? getComputedStyle(valueEl).whiteSpace : null,
        valueScrollWidth: valueEl ? valueEl.scrollWidth : null,
        valueClientWidth: valueEl ? valueEl.clientWidth : null,
        left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height,
        visible: r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0',
        barCount: el.querySelectorAll('.hermes-mam-bar').length,
        ringCount: el.querySelectorAll('.hermes-mam-ring').length,
        glyphCount: el.querySelectorAll('.hermes-mam-chip-glyph').length,
        barWidth: bar ? bar.getBoundingClientRect().width : null,
        barClientWidth: bar ? bar.clientWidth : null,
        fillWidth: fill ? fill.getBoundingClientRect().width : null,
        fillStyleWidth: fill ? fill.style.width : null,
        ringDash: circles.length > 1 ? circles[1].getAttribute('stroke-dasharray') || '' : '',
      };
    });
    const overflowEl = chipEl.querySelector('.hermes-mam-chip-overflow');
    const chipRect = chipEl.getBoundingClientRect();
    const listEl = chipEl.querySelector('.hermes-mam-chip-list');
    const stateEl = chipEl.querySelector('.hermes-mam-chip-state');
    return {
      aria: chipEl.getAttribute('aria-label') || '',
      text: chipEl.innerText || '',
      items,
      chip: { left: chipRect.left, right: chipRect.right, top: chipRect.top, bottom: chipRect.bottom, width: chipRect.width, height: chipRect.height },
      listRect: listEl ? listEl.getBoundingClientRect() : null,
      overflowRect: overflowEl ? overflowEl.getBoundingClientRect() : null,
      listText: listEl ? listEl.innerText || '' : '',
      overflowText: overflowEl ? overflowEl.textContent || '' : '',
      overflowNodeCount: chipEl.querySelectorAll('.hermes-mam-chip-overflow').length,
      providerNodeCount: chipEl.querySelectorAll('.hermes-mam-status-provider').length,
      styleText: [...document.querySelectorAll('style')].map((node) => node.textContent || '').join('\n'),
      stateText: stateEl ? stateEl.textContent || '' : '',
      viewport: window.innerWidth,
      isButton: chipEl.tagName === 'BUTTON' && chipEl.getAttribute('type') === 'button',
      popup: chipEl.getAttribute('aria-haspopup') || '',
      expanded: chipEl.getAttribute('aria-expanded') || '',
      childrenAriaHidden: [...chipEl.children].every((child) => child.getAttribute('aria-hidden') === 'true'),
      barCount: chipEl.querySelectorAll('.hermes-mam-bar').length,
      ringCount: chipEl.querySelectorAll('.hermes-mam-ring').length,
      glyphCount: chipEl.querySelectorAll('.hermes-mam-chip-glyph').length,
    };
  });
}
export async function popoverSectionLabels(page) {
  return popover(page).evaluate((pop) => [...pop.querySelectorAll(':scope > section')].map((section) => section.getAttribute('aria-label') || ''));
}
export async function popoverSummaryRows(page) {
  return popover(page).locator('.hermes-mam-summary-row').evaluateAll((rows) => rows.map((row) => {
    const valueEl = row.querySelector('.hermes-mam-summary-value');
    return {
      name: row.querySelector('.hermes-mam-summary-name')?.textContent?.trim() || '',
      text: row.innerText,
      value: valueEl?.innerText || '',
      valueRight: valueEl ? valueEl.getBoundingClientRect().right : null,
    };
  }));
}
export async function assertPopoverGeometry(page, label = 'popover') {
  const rows = await popoverSummaryRows(page);
  assert(rows.length > 0, `${label}: summary rows are populated before geometry checks`);
  const rights = rows.map((row) => row.valueRight);
  assert(rights.every((right) => typeof right === 'number' && Number.isFinite(right)), `${label}: every summary value has a measurable right edge`);
  const spread = Math.max(...rights) - Math.min(...rights);
  assert(spread <= 1, `${label}: summary value right edges align within 1 CSS px (spread ${spread.toFixed(2)}px)`);
  const cells = await popover(page).locator('.hermes-mam-chat-compact .hermes-mam-chat-cell').evaluateAll((nodes) => nodes.map((node) => {
    const r = node.getBoundingClientRect();
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
  }));
  assertEqual(cells.length, 4, `${label}: four compact chat cells render`);
  const [a, b, c, d] = cells;
  const tol = 1;
  assert([a, b, c, d].every((cell) => cell.width > 0 && cell.height > 0), `${label}: compact chat cells have real geometry`);
  assert(Math.abs(a.top - b.top) <= tol && Math.abs(c.top - d.top) <= tol, `${label}: compact chat cells form two aligned rows`);
  assert(c.top >= Math.max(a.bottom, b.bottom) - tol, `${label}: compact chat grid puts the second row below the first`);
  assert(a.left < b.left && c.left < d.left, `${label}: compact chat grid has two horizontal columns`);
  assert(Math.abs(a.left - c.left) <= tol && Math.abs(b.left - d.left) <= tol, `${label}: compact chat columns align across rows`);
  assert(Math.abs(a.width - b.width) <= tol && Math.abs(c.width - d.width) <= tol && Math.abs(a.width - c.width) <= tol
    && Math.abs(a.height - b.height) <= tol && Math.abs(c.height - d.height) <= tol, `${label}: compact chat cells are balanced 2x2`);
}
export async function popoverControlRows(page) {
  return popover(page).locator('.hermes-mam-control-row').evaluateAll((rows) => rows.map((row) => {
    const renameBtn = row.querySelector('button[aria-label^="Rename:"], button[aria-label^="이름 변경:"]');
    const compareBtn = row.querySelector(
      'button[aria-label^="Add to comparison:"], button[aria-label^="Remove from comparison:"], '
      + 'button[aria-label^="비교에 추가:"], button[aria-label^="비교에서 제외:"]',
    );
    const hideBtn = row.querySelector('button[aria-label^="Hide:"], button[aria-label^="숨기기:"]');
    const showBtn = row.querySelector('button[aria-label^="Show:"], button[aria-label^="표시:"]');
    return {
      text: row.innerText,
      show: !!showBtn,
      hide: !!hideBtn,
      rename: !!renameBtn,
      compare: !!compareBtn,
      selected: !!compareBtn && compareBtn.getAttribute('aria-pressed') === 'true',
      hasAliasInput: !!row.querySelector('input'),
      hasAliasEditor: !!row.querySelector('.hermes-mam-alias-editor'),
      buttons: [...row.querySelectorAll('button')].map((button) => ({
        text: (button.textContent || '').trim(),
        aria: button.getAttribute('aria-label') || '',
        pressed: button.getAttribute('aria-pressed'),
      })),
    };
  }));
}

export function assertNoProviderPrefixOrOverflow(snap, context) {
  assert(snap, `${context}: chip snapshot exists`);
  assertEqual(snap.overflowNodeCount, 0, `${context}: no +N overflow indicator node renders`);
  assertEqual(snap.overflowText, '', `${context}: no +N overflow indicator text renders`);
  assertEqual(snap.overflowRect, null, `${context}: no +N overflow indicator geometry exists`);
  assertEqual(snap.providerNodeCount, 0, `${context}: no visible provider prefix nodes render`);
  assert(!/\+\d+/.test(snap.text), `${context}: visible chip text has no +N overflow count (${JSON.stringify(snap.text)})`);
  assert(!/\+\d+/.test(snap.listText), `${context}: inline strip text has no +N overflow count`);
  assert(!/\+\d+/.test(snap.overflowText), `${context}: overflow text is absent`);
  assert(snap.styleText, `${context}: plugin stylesheet is available for CSS absence checks`);
  assertNotIncludes(snap.styleText, '.hermes-mam-chip-overflow', `${context}: overflow indicator CSS is removed`);
  assertNotIncludes(snap.styleText, '.hermes-mam-status-provider', `${context}: provider prefix CSS is removed`);
  for (const item of snap.items) {
    assertEqual(item.providerCount, 0, `${context}: no visible provider prefix node for ${item.name}`);
    assertEqual(item.provider, '', `${context}: no visible provider prefix text for ${item.name}`);
    assertEqual(item.textContent, `${item.name}${item.value}`, `${context}: ${item.name} renders only complete name and value text`);
    assert(item.dataProvider, `${context}: ${item.name} keeps data-provider metadata`);
  }
}

export async function aliasEditorInfo(page, scopeSelector = '.hermes-mam-pop') {
  return page.locator(`${scopeSelector} .hermes-mam-alias-editor`).first().evaluate((editor) => {
    const input = editor.querySelector('input');
    const label = editor.querySelector('label');
    const helper = editor.querySelector('.hermes-mam-alias-helper');
    const er = editor.getBoundingClientRect();
    const buttonInfo = [...editor.querySelectorAll('button')].map((button) => {
      const r = button.getBoundingClientRect();
      return {
        text: (button.textContent || '').trim(),
        aria: button.getAttribute('aria-label') || '',
        disabled: button.disabled === true,
        rect: { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height },
      };
    });
    const fits = (el) => !!el && el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= er.right + 1;
    const sel = input && typeof input.selectionStart === 'number' ? [input.selectionStart, input.selectionEnd] : null;
    return {
      value: input ? input.value : '',
      placeholder: input ? input.placeholder : '',
      maxLength: input ? input.maxLength : null,
      label: label ? (label.textContent || '').trim() : '',
      helper: helper ? (helper.textContent || '').trim() : '',
      buttons: buttonInfo,
      focused: !!input && document.activeElement === input,
      selection: sel,
      selectedAll: !!input && sel !== null && sel[0] === 0 && sel[1] === input.value.length,
      labelFits: fits(label),
      helperFits: fits(helper),
      inputFits: !!input && input.getBoundingClientRect().width > 0 && input.getBoundingClientRect().right <= er.right + 1,
      buttonsInsideEditor: buttonInfo.length > 0 && buttonInfo.every((b) => b.rect.width > 0 && b.rect.height > 0
        && b.rect.left >= er.left - 1 && b.rect.right <= er.right + 1),
      editorInsideViewport: er.width > 0 && er.height > 0 && er.left >= -1 && er.right <= window.innerWidth + 1,
      editorRect: { left: er.left, right: er.right, top: er.top, bottom: er.bottom, width: er.width, height: er.height },
    };
  });
}

export async function clickEditorButton(page, scopeSelector, label) {
  const editor = page.locator(`${scopeSelector} .hermes-mam-alias-editor`).first();
  await editor.getByRole('button', { name: label, exact: true }).click();
}

export async function assertLocalizedRenameEditorCancel(page, {
  scopeSelector = '.hermes-mam-page',
  expectedValue,
  label,
  helper,
  saveText,
  cancelText,
  resetText,
  expectReset = false,
}, context) {
  const scope = page.locator(scopeSelector);
  const renameBtn = scope.locator('button[aria-label^="Rename:"], button[aria-label^="이름 변경:"]').first();
  await renameBtn.waitFor({ state: 'visible', timeout: 5000 });
  await renameBtn.click();
  const editor = page.locator(`${scopeSelector} .hermes-mam-alias-editor`).first();
  await editor.waitFor({ state: 'visible', timeout: 5000 });
  await waitUntil(async () => {
    const info = await aliasEditorInfo(page, scopeSelector);
    return info.focused && info.selectedAll;
  }, `${context}: rename input autofocuses and selects the prefilled name`);
  const info = await aliasEditorInfo(page, scopeSelector);
  assertEqual(info.label, label, `${context}: rename editor label`);
  assertEqual(info.helper, helper, `${context}: rename helper copy`);
  assertEqual(info.value, expectedValue, `${context}: rename editor is prefilled with the current sanitized display name`);
  assertEqual(info.maxLength, 40, `${context}: rename input caps input at 40 characters`);
  assert(info.labelFits, `${context}: editor label fits at the current width`);
  assert(info.helperFits, `${context}: localized helper text fits at the current width`);
  assert(info.inputFits, `${context}: rename input fits at the current width`);
  assert(info.buttonsInsideEditor, `${context}: editor actions stay inside the editor without offscreen buttons`);
  assert(info.editorInsideViewport, `${context}: rename editor stays inside the viewport`);
  const texts = info.buttons.map((button) => button.text);
  assert(texts.includes(saveText), `${context}: editor exposes localized Save`);
  assert(texts.includes(cancelText), `${context}: editor exposes localized Cancel`);
  if (expectReset) assert(texts.includes(resetText), `${context}: editor exposes localized Reset for a custom alias`);
  else assert(!texts.includes(resetText), `${context}: Reset is not offered without a custom alias`);
  await assertNoHorizontalOverflow(page, `${context} (open)`);
  await assertAccessibleNames(page);
  await clickEditorButton(page, scopeSelector, cancelText);
  await editor.waitFor({ state: 'detached', timeout: 5000 });
  await waitUntil(async () => renameBtn.evaluate((el) => document.activeElement === el), `${context}: focus returns to Rename after Cancel`);
  return info;
}
export async function openPopover(page) {
  await chip(page).click();
  await popover(page).waitFor({ state: 'visible', timeout: 5000 });
  return popover(page);
}
export async function closePopover(page) {
  const pop = popover(page);
  if (!(await pop.isVisible().catch(() => false))) return;
  await pop.locator('.hermes-mam-spread > button').first().click();
  await pop.waitFor({ state: 'detached', timeout: 5000 });
}

export function pageRoot(page) {
  return page.locator('.hermes-mam-page');
}

export function accountCard(page, name, rootSelector = '.hermes-mam-page') {
  const root = page.locator(rootSelector);
  return root.locator('.hermes-mam-account').filter({ has: page.locator('h4', { hasText: name }) }).first();
}

export async function hiddenCount(page, rootSelector = '.hermes-mam-page') {
  const heading = page.locator(rootSelector)
    .locator('section[aria-label^="Hidden accounts"] h3, section[aria-label^="숨긴 계정"] h3').first();
  if (!(await heading.count())) return 0;
  const text = (await heading.innerText().catch(() => '')) || '';
  const match = text.match(/\((\d+)\)/);
  return match ? Number(match[1]) : 0;
}

export async function refreshRoute(page) {
  await pageRoot(page).getByRole('button', { name: 'Refresh', exact: true }).click();
}

export async function waitForIdle(page) {
  await waitUntil(async () => {
    const busy = await page.locator('.hermes-mam-page [aria-busy="true"]').count();
    return busy === 0;
  }, 'route page to finish reading', 15000);
}

export async function assertPrivacy(page, label = 'page') {
  const payload = await page.evaluate(() => {
    const values = [];
    for (const el of document.querySelectorAll('input, textarea, select')) {
      if (el.value) values.push(String(el.value));
    }
    for (const el of document.querySelectorAll('[aria-label], [title], [placeholder], [alt]')) {
      for (const attr of ['aria-label', 'title', 'placeholder', 'alt']) {
        if (el.hasAttribute(attr)) values.push(el.getAttribute(attr));
      }
    }
    const storage = {};
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      storage[key] = window.localStorage.getItem(key);
    }
    const session = {};
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const key = window.sessionStorage.key(i);
      session[key] = window.sessionStorage.getItem(key);
    }
    return {
      html: document.documentElement.outerHTML,
      attrsAndValues: values.join('\n'),
      storage: JSON.stringify(storage),
      session: JSON.stringify(session),
      queryDump: window.__mamFixture?.getQueryCacheDump?.() || '',
    };
  });
  const combined = JSON.stringify(payload);
  for (const needle of FORBIDDEN_RAW) {
    assertNotIncludes(combined, needle, `privacy (${label}): raw sensitive text must not reach DOM/storage/cache`);
  }
  for (const [field, value] of Object.entries(payload)) {
    assert(!EMAIL_SHAPE.test(value), `privacy (${label}): email-shaped text in ${field}`);
  }
}

export async function assertAccessibleNames(page) {
  const failures = await page.evaluate(() => {
    const problems = [];
    const roots = [...document.querySelectorAll('.hermes-mam-page, .hermes-mam-pop, .hermes-mam-scope, .hermes-mam-chip')];
    const seen = new Set();
    const nameOf = (el) => {
      const aria = el.getAttribute('aria-label');
      if (aria && aria.trim()) return aria.trim();
      const labelledby = el.getAttribute('aria-labelledby');
      if (labelledby) {
        const text = labelledby.split(/\s+/).map((id) => document.getElementById(id)?.textContent || '').join(' ').trim();
        if (text) return text;
      }
      if (el.labels && el.labels.length) {
        const text = [...el.labels].map((label) => label.textContent || '').join(' ').trim();
        if (text) return text;
      }
      const text = (el.innerText || el.textContent || '').trim();
      if (text) return text;
      const title = el.getAttribute('title');
      if (title && title.trim()) return title.trim();
      return '';
    };
    for (const root of roots) {
      if (!root.isConnected) continue;
      const items = root.matches('button, input, select, textarea, a[href], [role="button"]')
        ? [root] : [...root.querySelectorAll('button, input, select, textarea, a[href], [role="button"]')];
      for (const el of items) {
        if (seen.has(el)) continue;
        seen.add(el);
        const style = window.getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        if (style.display === 'none' || style.visibility === 'hidden' || (rect.width === 0 && rect.height === 0)) continue;
        if (!nameOf(el)) problems.push(`${el.tagName.toLowerCase()}.${el.className || '(no class)'} lacks an accessible name`);
      }
    }
    const chip = document.querySelector('.hermes-mam-chip');
    if (chip && !(chip.getAttribute('aria-label') || '').trim()) problems.push('status chip lacks aria-label');
    if (chip && chip.getAttribute('aria-haspopup') !== 'dialog') problems.push('status chip lacks aria-haspopup=dialog');
    const pop = document.querySelector('.hermes-mam-pop');
    if (pop && pop.getAttribute('role') !== 'dialog') problems.push('popover content lacks role=dialog');
    for (const group of document.querySelectorAll('[role="group"]')) {
      const toggles = [...group.querySelectorAll('button[aria-pressed]')];
      if (toggles.length < 2) continue;
      const pressed = toggles.filter((btn) => btn.getAttribute('aria-pressed') === 'true').length;
      if (pressed !== 1) problems.push(`group "${group.getAttribute('aria-label') || ''}" has ${pressed} pressed controls`);
    }
    for (const input of document.querySelectorAll('.hermes-mam-page input, .hermes-mam-pop input')) {
      if (!input.labels || input.labels.length === 0) problems.push(`input ${input.id || '(no id)'} has no associated label`);
    }
    return problems;
  });
  if (failures.length) throw new Error(`Accessibility checks failed:\n${failures.join('\n')}`);
}

export async function assertNoHorizontalOverflow(page, label, { includePopover = false } = {}) {
  const result = await page.evaluate((withPopover) => {
    const problems = [];
    const vw = window.innerWidth;
    const doc = document.documentElement;
    if (doc.scrollWidth > vw + 1) problems.push(`document scrollWidth ${doc.scrollWidth} > viewport ${vw}`);
    const page = document.querySelector('.hermes-mam-page');
    if (page) {
      const rect = page.getBoundingClientRect();
      if (rect.left < -1 || rect.right > vw + 1) problems.push(`page rect [${rect.left}, ${rect.right}] outside viewport ${vw}`);
      if (page.scrollWidth > page.clientWidth + 1) problems.push(`page scrollWidth ${page.scrollWidth} > clientWidth ${page.clientWidth}`);
      for (const el of page.querySelectorAll('*')) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && (r.left < -1.5 || r.right > vw + 1.5)) {
          const cls = typeof el.className === 'string' ? el.className : el.tagName;
          problems.push(`${el.tagName.toLowerCase()}.${cls} outside viewport (${r.left.toFixed(1)}..${r.right.toFixed(1)} vs ${vw})`);
          if (problems.length >= 8) break;
        }
      }
    }
    const chipEl = document.querySelector('.hermes-mam-chip');
    if (chipEl) {
      const r = chipEl.getBoundingClientRect();
      if (r.left < -1 || r.right > vw + 1) problems.push(`chip outside viewport (${r.left}..${r.right} vs ${vw})`);
    }
    if (withPopover) {
      const pop = document.querySelector('.hermes-mam-pop');
      if (!pop) problems.push('popover missing');
      else {
        const r = pop.getBoundingClientRect();
        if (r.left < -1 || r.right > vw + 1) problems.push(`popover outside viewport (${r.left}..${r.right} vs ${vw})`);
        if (pop.scrollWidth > pop.clientWidth + 1) problems.push(`popover scrollWidth ${pop.scrollWidth} > clientWidth ${pop.clientWidth}`);
        for (const el of pop.querySelectorAll('*')) {
          const er = el.getBoundingClientRect();
          if (er.width > 0 && er.right > r.right + 2) {
            const cls = typeof el.className === 'string' ? el.className : el.tagName;
            problems.push(`popover child ${el.tagName.toLowerCase()}.${cls} overflows popover right edge`);
            if (problems.length >= 10) break;
          }
        }
      }
    }
    return problems;
  }, includePopover);
  if (result.length) throw new Error(`Horizontal overflow at ${label}:\n${result.join('\n')}`);
}

export async function setShape(page, rootSelector, label) {
  const root = page.locator(rootSelector);
  const groups = root.getByRole('group', { name: 'Display style for quota readings' });
  const group = groups.first();
  await group.getByRole('button', { name: label, exact: true }).click();
  await waitUntil(async () => {
    const pressed = await group.locator('button[aria-pressed="true"]').allInnerTexts();
    return pressed.length === 1 && pressed[0].trim() === label;
  }, `shape ${label} pressed`);
  return group;
}

export async function shapeGroupStates(page, rootSelector) {
  return page.locator(rootSelector).getByRole('group', { name: 'Display style for quota readings' }).evaluateAll((groups) => groups.map((group) => {
    const pressed = [...group.querySelectorAll('button[aria-pressed="true"]')];
    return { pressed: pressed.map((btn) => btn.textContent.trim()), total: group.querySelectorAll('button[aria-pressed]').length };
  }));
}

export async function allVisibleAccountNames(page) {
  return page.evaluate(() => {
    const pageEl = document.querySelector('.hermes-mam-page');
    if (!pageEl) return [];
    return [...pageEl.querySelectorAll('.hermes-mam-account')]
      .filter((card) => card.querySelector('h4'))
      .filter((card) => !card.closest('section[aria-label^="Hidden accounts"]'))
      .map((card) => card.querySelector('h4').textContent.trim());
  });
}

export async function hideAllVisibleAccounts(page) {
  const names = await allVisibleAccountNames(page);
  let expectedHidden = await hiddenCount(page);
  for (const name of names) {
    const card = page.locator('.hermes-mam-page .hermes-mam-account')
      .filter({ has: page.locator('h4', { hasText: name }) })
      .filter({ hasNot: page.locator('button[aria-label^="Show:"]') })
      .first();
    await card.locator('button[aria-label^="Hide:"]').click();
    expectedHidden += 1;
    await waitUntil(async () => (await hiddenCount(page)) === expectedHidden, `hidden count ${expectedHidden} after hiding ${name}`);
  }
  return names;
}

export async function assertMeterTextRects(page) {
  return page.evaluate(() => {
    const rows = [...document.querySelectorAll('.hermes-mam-meter-row')];
    let checked = 0;
    for (const row of rows) {
      const value = row.querySelector('.hermes-mam-pct');
      const label = row.querySelector('.hermes-mam-window-label');
      if (!value || !label) continue;
      const valueRange = document.createRange();
      valueRange.selectNodeContents(value);
      const valueRects = [...valueRange.getClientRects()].filter((rect) => rect.width > 0 && rect.height > 0);
      const labelRange = document.createRange();
      labelRange.selectNodeContents(label);
      const labelRects = [...labelRange.getClientRects()].filter((rect) => rect.width > 0 && rect.height > 0);
      if (!valueRects.length || !labelRects.length) continue;
      checked += 1;
      const tol = 1;
      let overlap = false;
      for (const valueRect of valueRects) {
        for (const labelRect of labelRects) {
          const xOverlap = valueRect.left < labelRect.right - tol && valueRect.right > labelRect.left + tol;
          const yOverlap = valueRect.top < labelRect.bottom - tol && valueRect.bottom > labelRect.top + tol;
          if (xOverlap && yOverlap) overlap = true;
        }
      }
      if (overlap) throw new Error('meter value and window label text overlap');
    }
    if (checked === 0) throw new Error('no rendered meter value/window label pairs');
  });
}

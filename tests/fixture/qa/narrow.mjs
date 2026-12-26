import { capture, withFixturePage } from '../browser.mjs';
import {
  assert, assertAccessibleNames, assertEqual, assertIncludes, assertLocalizedRenameEditorCancel,
  assertNoHorizontalOverflow, assertNoProviderPrefixOrOverflow, assertNotIncludes, assertPrivacy,
  chipAria, chipDetails, closePopover, control, hiddenCount, hideAllVisibleAccounts, openPopover,
  pageRoot, popover, popoverControlRows, popoverSectionLabels, popoverSummaryRows, refreshRoute,
  setShape, waitForRouteData, waitForText, waitUntil, assertMeterTextRects, assertPopoverGeometry,
  RICH_ACTIVE_COUNT,
} from './helpers.mjs';

const EN_RENAME_HELPER = 'This name appears only in MAM.';
const KO_RENAME_HELPER = 'MAM에만 표시되는 이름입니다.';

async function scrollAccountIntoView(page, which = 0) {
  await page.evaluate((index) => {
    const scroller = document.querySelector('.fixture-body');
    const cards = [...document.querySelectorAll('.hermes-mam-page .hermes-mam-account')].filter((card) => card.querySelector('h4'));
    const card = cards[index] || cards[0];
    if (!scroller || !card) return;
    const delta = card.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    scroller.scrollTop += delta - 12;
  }, which);
}
async function scrollToTop(page) {
  await page.evaluate(() => { const scroller = document.querySelector('.fixture-body'); if (scroller) scroller.scrollTop = 0; });
}

function assertChipFrame(snap, context) {
  assert(snap, `${context}: chip snapshot exists`);
  assert(snap.chip.width > 0 && snap.chip.height > 0, `${context}: chip is visibly rendered`);
  assert(snap.isButton && snap.popup === 'dialog', `${context}: chip remains one dialog trigger button`);
  assert(snap.childrenAriaHidden, `${context}: decorative chip children stay aria-hidden`);
  assert(snap.aria.trim().length > 0, `${context}: chip has a concise accessible summary`);
  assert(snap.chip.left >= -1 && snap.chip.right <= snap.viewport + 1, `${context}: chip stays inside the viewport (${snap.chip.left}..${snap.chip.right})`);
  assertNoProviderPrefixOrOverflow(snap, context);
  for (const item of snap.items) {
    assert(item.left >= snap.chip.left - 0.5 && item.right <= snap.chip.right + 0.5, `${context}: per-account item ${item.name} stays inside the chip`);
  }
}

function assertPrimaryLiveChip(snap, shape, context) {
  assertChipFrame(snap, context);
  assertIncludes(snap.aria, 'Hermes MAM: Acme: Ada Lovelace <[email hidden]> 63% remaining · Weekly', `${context}: ARIA uses tightest fresh account window remaining with concise provider`);
  assertIncludes(snap.aria, 'Open display popover.', `${context}: ARIA keeps popover affordance`);
  assertIncludes(snap.aria, 'Acme: Spent quota <[email hidden]> 0% remaining · Daily', `${context}: ARIA includes genuine exhausted account with provider`);
  assertIncludes(snap.aria, 'Acme: Tiny margin <[email hidden]> <1% remaining · Five hour', `${context}: ARIA includes tiny positive remaining label with provider`);
  assertIncludes(snap.aria, 'Beta: Beta account auth unavailable', `${context}: ARIA includes explicit auth-unavailable state with provider`);
  assertNotIncludes(snap.aria, 'Ada Lovelace <[email hidden]> 1% remaining', `${context}: model-scope 99 used window never drives primary selection`);
  assertNotIncludes(snap.aria, '%%', `${context}: ARIA never doubles a percent sign`);
  const item = snap.items.find((entry) => entry.name === 'Ada Lovelace <[email hidden]>');
  assert(item, `${context}: primary per-account status item is rendered`);
  assert(item.visible, `${context}: primary per-account status item is visible`);
  assert(item.width <= 210.5, `${context}: primary status item max width is 210px`);
  assertEqual(item.state, 'live', `${context}: primary status item is live`);
  assertEqual(item.provider, '', `${context}: primary item has no visible provider prefix`);
  assertEqual(item.providerCount, 0, `${context}: primary item renders no provider prefix node`);
  assertEqual(item.dataProvider, 'Acme', `${context}: primary item exposes its concise provider metadata`);
  assertEqual(item.textContent, `${item.name}${item.value}`, `${context}: primary item shows only the complete account name and value`);
  assertEqual(item.value, '63%', `${context}: primary visible value is the exact tightest remaining percentage`);
  assertEqual(item.valueFlexShrink, '0', `${context}: status value does not shrink`);
  assertEqual(item.valueWhiteSpace, 'nowrap', `${context}: status value stays on one line`);
  assert(item.valueScrollWidth <= item.valueClientWidth + 1, `${context}: status value is not clipped`);
  assert(item.nameScrollWidth > item.nameClientWidth, `${context}: long masked account name truncates at 320px while value stays visible`);
  assert(item.left >= snap.chip.left && item.right <= snap.chip.right + 0.5, `${context}: scoped per-account item stays inside the chip`);

  const liveVisible = snap.items.filter((entry) => entry.visible && entry.state === 'live');
  assert(liveVisible.every((entry) => entry.glyphCount === (shape === 'percentage' ? 0 : 1)), `${context}: live per-account items carry exactly one glyph except in percentage mode`);
  assert(snap.items.filter((entry) => entry.state !== 'live').every((entry) => entry.glyphCount === 0 && entry.barCount === 0 && entry.ringCount === 0), `${context}: non-live per-account items render no gauge`);
  if (shape === 'percentage') {
    assertEqual(item.glyphCount, 0, `${context}: percentage item has no glyph`);
    assertEqual(item.barCount, 0, `${context}: percentage item has no bar`);
    assertEqual(item.ringCount, 0, `${context}: percentage item has no ring`);
    assertEqual(snap.glyphCount, 0, `${context}: percentage chip has no glyphs`);
    assertEqual(snap.barCount, 0, `${context}: percentage chip has no bars`);
    assertEqual(snap.ringCount, 0, `${context}: percentage chip has no rings`);
  } else if (shape === 'bar') {
    assertEqual(item.glyphCount, 1, `${context}: bar item has exactly one glyph wrapper`);
    assertEqual(item.barCount, 1, `${context}: bar item renders exactly one bar glyph`);
    assertEqual(item.ringCount, 0, `${context}: bar item excludes the ring glyph`);
    assertEqual(item.fillStyleWidth, '63%', `${context}: bar fill uses the canonical actual remaining value`);
    assert(item.barWidth > 0 && item.barClientWidth > 0, `${context}: bar glyph has measurable content width`);
    const ratio = item.fillWidth / item.barClientWidth;
    assert(Math.abs(ratio - 0.63) < 0.04, `${context}: per-account bar fill reflects 63% remaining of bar content width (got ${ratio.toFixed(3)})`);
    assertEqual(snap.ringCount, 0, `${context}: bar chip excludes ring glyphs`);
    assertEqual(snap.glyphCount, liveVisible.length, `${context}: only visible live items have glyph wrappers`);
  } else if (shape === 'ring') {
    assertEqual(item.glyphCount, 1, `${context}: ring item has exactly one glyph wrapper`);
    assertEqual(item.barCount, 0, `${context}: ring item excludes the bar glyph`);
    assertEqual(item.ringCount, 1, `${context}: ring item renders exactly one ring glyph`);
    assertIncludes(item.ringDash, '71.25', `${context}: ring dash reflects the canonical 63% remaining value`);
    assertEqual(snap.barCount, 0, `${context}: ring chip excludes bar glyphs`);
    assertEqual(snap.glyphCount, liveVisible.length, `${context}: only visible live items have glyph wrappers`);
  }
}

function assertNoLiveGlyphs(snap, context) {
  assertChipFrame(snap, context);
  assertEqual(snap.glyphCount, 0, `${context}: no glyph renders without live readings`);
  assertEqual(snap.barCount, 0, `${context}: no bar gauge renders without live readings`);
  assertEqual(snap.ringCount, 0, `${context}: no ring gauge renders without live readings`);
  assertNoProviderPrefixOrOverflow(snap, context);
  for (const item of snap.items) {
    assertEqual(item.glyphCount, 0, `${context}: non-live item ${item.name} has no glyph`);
    assertEqual(item.barCount, 0, `${context}: non-live item ${item.name} has no bar`);
    assertEqual(item.ringCount, 0, `${context}: non-live item ${item.name} has no ring`);
    assert(!/%/.test(item.value), `${context}: non-live item ${item.name} has no percent gauge value (${item.value})`);
  }
  assert(!/%/.test(snap.text), `${context}: non-live chip has no numeric percentage text (${snap.text})`);
}

export function registerNarrowTests(register) {
  register('320px EN light: layout, popover, all-hidden recovery and privacy', async (session) => {
    await withFixturePage(session, { viewport: { width: 320, height: 800 } }, async ({ page }) => {
      await waitForRouteData(page);
      await waitForText(page, '1,280');
      await assertMeterTextRects(page);
      assertEqual(await page.locator('.hermes-mam-page input').count(), 0, 'narrow page has no always-present alias input');
      await assertLocalizedRenameEditorCancel(page, {
        scopeSelector: '.hermes-mam-page',
        expectedValue: 'Ada Lovelace <[email hidden]>',
        label: 'Display name',
        helper: EN_RENAME_HELPER,
        saveText: 'Save',
        cancelText: 'Cancel',
        resetText: 'Reset',
      }, 'narrow EN page rename editor');
      assertEqual(await page.evaluate(() => Object.keys(localStorage).length), 0, 'cancelling the page rename editor writes no preferences');
      await assertNoHorizontalOverflow(page, 'narrow route (initial)');
      await capture(page, session, 'narrow-en-light-top.png');

      await scrollAccountIntoView(page, 0);
      await capture(page, session, 'mam-narrow.png');
      await scrollToTop(page);

      await waitUntil(async () => {
        const snap = await chipDetails(page);
        return snap && snap.items.length >= 1 && snap.items.length < RICH_ACTIVE_COUNT
          && snap.overflowNodeCount === 0 && snap.providerNodeCount === 0;
      }, 'narrow chip shows one or more complete scoped items without provider prefix or overflow filler');
      const initialChip = await chipDetails(page);
      assert(initialChip.items.length >= 1 && initialChip.items.length < RICH_ACTIVE_COUNT, 'narrow chip renders a fitted subset of complete account name/value chips');
      assertNoProviderPrefixOrOverflow(initialChip, 'narrow initial chip');
      assert(initialChip.items.every((item) => item.left >= initialChip.chip.left - 0.5 && item.right <= initialChip.chip.right + 0.5), 'every visible narrow item stays completely inside the chip');
      assertIncludes(initialChip.aria, 'Acme: Ada Lovelace <[email hidden]> 63% remaining · Weekly');
      assertIncludes(initialChip.aria, 'Acme: Tiny margin <[email hidden]> <1% remaining · Five hour');
      assertIncludes(initialChip.aria, 'Acme: Missing reading <[email hidden]> value missing');
      assert(initialChip.items.every((item) => item.dataProvider), 'every visible narrow chip item keeps data-provider metadata');
      assert(initialChip.items.every((item) => item.provider === '' && item.providerCount === 0), 'every visible narrow chip item omits the visible provider prefix');
      const narrowProvider = initialChip.items.find((item) => item.name === 'Ada Lovelace <[email hidden]>');
      assert(narrowProvider, 'narrow primary chip item is visible');
      assertEqual(narrowProvider.provider, '', 'narrow primary chip item has no visible provider prefix');
      assertEqual(narrowProvider.providerCount, 0, 'narrow primary chip item renders no provider prefix node');
      assertEqual(narrowProvider.dataProvider, 'Acme', 'narrow primary chip item keeps concise provider metadata');
      assertEqual(narrowProvider.textContent, `${narrowProvider.name}${narrowProvider.value}`, 'narrow primary chip item shows only the complete account name and value');
      assertNotIncludes(initialChip.text, 'MAM', 'narrow EN visible chip omits the MAM brand');
      assertNotIncludes(initialChip.text, 'remaining', 'narrow EN visible chip shows numeric status without the remaining word');

      // Live viewport change must re-fit the chip while the popover stays closed: 320 -> 1280 -> 320.
      await page.setViewportSize({ width: 1280, height: 800 });
      await waitUntil(async () => {
        const snap = await chipDetails(page);
        return snap && snap.viewport === 1280 && snap.items.length > initialChip.items.length && snap.overflowNodeCount === 0;
      }, 'chip shows more complete scoped items after widening to 1280px');
      const wideChip = await chipDetails(page);
      assert(wideChip.items.length > initialChip.items.length, 'wide chip shows more complete scoped items after the viewport widens');
      assert(wideChip.chip.width > initialChip.chip.width, 'chip width expands after the viewport widens');
      assertNoProviderPrefixOrOverflow(wideChip, 'wide resized chip');
      await page.setViewportSize({ width: 320, height: 800 });
      await waitUntil(async () => {
        const snap = await chipDetails(page);
        return snap && snap.viewport === 320 && snap.items.length < RICH_ACTIVE_COUNT
          && snap.items.length < wideChip.items.length && snap.overflowNodeCount === 0;
      }, 'chip narrows back to a fitted subset without overflow at 320px');
      const resizedChip = await chipDetails(page);
      assert(resizedChip.items.length < RICH_ACTIVE_COUNT, 'narrow chip keeps only a fitted subset at 320px after resize');
      assert(resizedChip.items.length < wideChip.items.length, 'narrow chip shows fewer complete items than the wide chip after resize');
      assert(resizedChip.chip.width < wideChip.chip.width, 'chip width narrows back after the viewport shrinks');
      assertNoProviderPrefixOrOverflow(resizedChip, 'resized narrow chip');
      assert(resizedChip.items.every((item) => item.left >= resizedChip.chip.left - 0.5 && item.right <= resizedChip.chip.right + 0.5), 'resized narrow items stay completely inside the chip');

      await openPopover(page);
      await waitForText(page, 'MAM display');
      await assertNoHorizontalOverflow(page, 'narrow popover (initial)', { includePopover: true });
      await assertAccessibleNames(page);
      await assertPrivacy(page, 'narrow popover');
      const pop = popover(page);
      await waitUntil(async () => {
        const text = await pop.innerText();
        return text.includes('Owner workspace: personal') && text.includes('1,280') && !text.includes('Loading…');
      }, 'narrow compact focused chat counters render in the popover');
      const sections = await popoverSectionLabels(page);
      assertEqual(sections[0], 'Focused chat', 'compact focused chat is the first popover section');
      assertEqual(sections[1], 'Accounts', 'account summaries follow focused chat');
      assertEqual(sections[2], 'Account controls', 'account controls follow summaries');
      assert(!sections.includes('Compare accounts'), 'compare section is hidden with zero selected accounts');
      const popTops = await pop.evaluate((el) => {
        const chat = el.querySelector('section[aria-label="Focused chat"]');
        const shape = el.querySelector('[role="group"][aria-label="Display style for quota readings"]');
        const accounts = el.querySelector('section[aria-label="Accounts"]');
        const refresh = [...el.querySelectorAll('button')].find((button) => button.textContent.trim() === 'Refresh');
        return {
          pop: el.getBoundingClientRect().top,
          chat: chat ? chat.getBoundingClientRect().top : null,
          shape: shape ? shape.getBoundingClientRect().top : null,
          refresh: refresh ? refresh.getBoundingClientRect().top : null,
          accounts: accounts ? accounts.getBoundingClientRect().top : null,
        };
      });
      assert(popTops.chat !== null && popTops.shape !== null && popTops.accounts !== null
        && popTops.chat >= popTops.pop && popTops.chat < popTops.shape && popTops.shape < popTops.accounts
        && popTops.refresh !== null && popTops.refresh > popTops.chat && popTops.refresh < popTops.accounts,
      'narrow popover puts shape and refresh controls just after focused chat and before the long account list');
      const narrowPopText = await pop.innerText();
      assertEqual(narrowPopText.split('Display only — does not switch accounts.').length - 1, 1, 'narrow popover shows one plain display-only explanation');
      assertNotIncludes(narrowPopText, 'Select one more visible account to compare.', 'no comparison hint appears when nothing is selected');
      assertNotIncludes(narrowPopText, 'Compare pinned accounts', 'old pinned comparison copy is absent');

      const summaryRows = await popoverSummaryRows(page);
      assertEqual(summaryRows.length, RICH_ACTIVE_COUNT, 'narrow popover exposes every active account beyond the inline fitted subset');
      const summaryByName = new Map(summaryRows.map((row) => [row.name, row]));
      for (const expected of [
        'Ada Lovelace <[email hidden]>', 'Spent quota <[email hidden]>', 'Tiny margin <[email hidden]>',
        'Missing reading <[email hidden]>', 'Team shared ([email hidden])', 'Backup',
        'Shared alias <[email hidden]>', 'Nova primary <[email hidden]>', 'Beta account',
      ]) assert(summaryByName.has(expected), `popover summary row exposes ${expected}`);
      assertIncludes(summaryByName.get('Ada Lovelace <[email hidden]>').text, 'Acme Cloud ([email hidden]) · work');
      assertIncludes(summaryByName.get('Ada Lovelace <[email hidden]>').value, '63% remaining');
      assertIncludes(summaryByName.get('Spent quota <[email hidden]>').value, '0% remaining');
      assertIncludes(summaryByName.get('Tiny margin <[email hidden]>').value, '<1% remaining');
      assertIncludes(summaryByName.get('Nova primary <[email hidden]>').text, 'Nova Labs ([email hidden]) · work');
      assertIncludes(summaryByName.get('Beta account').text, 'Beta Labs · work');
      assertIncludes(summaryByName.get('Beta account').value, 'Authentication unavailable');
      const controlRows = await popoverControlRows(page);
      assertEqual(controlRows.length, RICH_ACTIVE_COUNT, 'narrow popover controls cover every active account');
      assert(controlRows.every((row) => !row.hasAliasInput && !row.hasAliasEditor && row.rename && row.compare && row.hide), 'each active account control exposes inline Rename, comparison and Hide actions with no always-present alias input');
      assert(controlRows.every((row) => row.buttons.some((button) => button.text === 'Rename')
        && row.buttons.some((button) => button.text === 'Add to comparison')
        && row.buttons.some((button) => button.text === 'Hide')), 'narrow English controls use localized Rename, Add to comparison and Hide labels');
      await assertPopoverGeometry(page, 'narrow EN popover');
      await capture(page, session, 'narrow-en-light-popover.png');
      await closePopover(page);
      await scrollToTop(page);

      const names = await hideAllVisibleAccounts(page);
      assert(names.length > RICH_ACTIVE_COUNT, `expected hidden route accounts to include active and other-scope rows, got ${names.length}`);
      await waitUntil(async () => (await hiddenCount(page)) === names.length, 'all accounts appear in hidden panel');
      await waitUntil(async () => (await chipAria(page)) === 'Hermes MAM: All hidden. Open display popover.', 'chip reports all hidden');
      await waitForText(page, 'Every account is hidden.');
      await assertNoHorizontalOverflow(page, 'narrow all-hidden route');
      await assertPrivacy(page, 'narrow all-hidden route');
      const allHiddenChip = await chipDetails(page);
      assertEqual(allHiddenChip.stateText, 'All hidden', 'non-live chip renders textual all-hidden state');
      assertNotIncludes(allHiddenChip.text, 'MAM', 'all-hidden visible chip omits the MAM brand');
      assertEqual(allHiddenChip.items.length, 0, 'all-hidden chip renders no per-account items');
      assertNotIncludes(allHiddenChip.text, 'Ada Lovelace', 'hidden account labels never remain in the chip trigger');
      assertNotIncludes(allHiddenChip.aria, 'Ada Lovelace', 'hidden account labels never remain in trigger ARIA');
      assertNoLiveGlyphs(allHiddenChip, 'all-hidden chip');
      const routeHiddenPanel = pageRoot(page).locator('section[aria-label^="Hidden accounts"]');
      await routeHiddenPanel.waitFor({ state: 'visible' });
      assertEqual(await routeHiddenPanel.locator('button[aria-label^="Show:"]').count(), names.length, 'route hidden panel can restore every hidden account');
      await capture(page, session, 'narrow-all-hidden.png');

      await openPopover(page);
      await waitForText(page, 'MAM display');
      const hiddenPop = popover(page);
      await waitUntil(async () => (await hiddenPop.innerText()).includes('Every account is hidden.'), 'popover explains all-hidden active work state');
      const hiddenPopText = await hiddenPop.innerText();
      assertIncludes(hiddenPopText, 'Account controls');
      assertNotIncludes(hiddenPopText, 'Hidden accounts', 'all-hidden popover uses Account controls instead of duplicating a Hidden accounts section');
      assertEqual(await hiddenPop.locator('section[aria-label^="Hidden accounts"]').count(), 0, 'popover has no duplicate hidden accounts panel');
      const showLabels = await hiddenPop.locator('button[aria-label^="Show:"]').evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label') || ''));
      assertEqual(showLabels.length, RICH_ACTIVE_COUNT, 'all hidden active accounts have restore actions in Account controls');
      assertEqual(new Set(showLabels).size, showLabels.length, 'restore actions are unique per hidden active account');
      assert(showLabels.every((label) => label.startsWith('Show: ')), 'restore actions carry concise Show labels');
      await assertNoHorizontalOverflow(page, 'narrow all-hidden popover', { includePopover: true });
      await assertAccessibleNames(page);
      await assertPrivacy(page, 'narrow all-hidden popover');
      await capture(page, session, 'narrow-all-hidden-popover.png');

      await hiddenPop.locator('button[aria-label^="Show:"]').first().click();
      await waitUntil(async () => {
        const remaining = await hiddenPop.locator('button[aria-label^="Show:"]').evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label') || ''));
        const text = await hiddenPop.innerText();
        return !text.includes('Every account is hidden.') && remaining.length === RICH_ACTIVE_COUNT - 1 && new Set(remaining).size === remaining.length;
      }, 'restoring one active account clears all-hidden note and removes its unique restore action');
      await waitUntil(async () => (await popoverSummaryRows(page)).length === 1, 'restored active account enters the account summary');
      await waitUntil(async () => !(await chipAria(page)).includes('All hidden'), 'chip stops reporting all hidden after restore');
      await closePopover(page);
      await waitUntil(async () => {
        const label = await chipAria(page);
        return label.includes('Ada Lovelace <[email hidden]> 63% remaining · Weekly') && label.includes('Open display popover.');
      }, 'restored account feeds the remaining-labelled chip summary again');
      await waitUntil(async () => (await hiddenCount(page)) === names.length - 1, 'overall hidden count drops by one after restore');

      const stored = JSON.parse(await page.evaluate(() => localStorage.getItem('hermes-mam.prefs.v1')));
      const hiddenRows = Object.values(stored.accounts).filter((row) => row.hidden === true);
      assertEqual(hiddenRows.length, names.length - 1, 'hidden flags persist for the remaining accounts');
      for (const key of Object.keys(stored.accounts)) assert(/^[a-f0-9]{64}$/.test(key), 'account preference key is hashed');
      assertEqual(JSON.parse(await page.evaluate(() => JSON.stringify(Object.keys(localStorage)))).join(','), 'hermes-mam.prefs.v1', 'single prefs key in storage');
      await assertPrivacy(page, 'narrow after restore');
      await assertAccessibleNames(page);
    });
  });

  register('320px EN/KO light/dark matrix and localized popover', async (session) => {
    await withFixturePage(session, { viewport: { width: 320, height: 800 } }, async ({ page }) => {
      await waitForRouteData(page);
      await waitForText(page, '1,280');
      const main = pageRoot(page);
      const lightBg = await main.locator('.hermes-mam-panel').first().evaluate((el) => getComputedStyle(el).backgroundColor);
      assertEqual(await main.locator('input').count(), 0, 'narrow English page has no always-present alias input');
      await assertLocalizedRenameEditorCancel(page, {
        scopeSelector: '.hermes-mam-page',
        expectedValue: 'Ada Lovelace <[email hidden]>',
        label: 'Display name',
        helper: EN_RENAME_HELPER,
        saveText: 'Save',
        cancelText: 'Cancel',
        resetText: 'Reset',
      }, 'narrow English matrix rename editor');
      const enChipAria = await chipAria(page);
      assertIncludes(enChipAria, 'Ada Lovelace <[email hidden]> 63% remaining · Weekly');
      assertIncludes(enChipAria, 'Open display popover.');
      assertNotIncludes(enChipAria, '37% used');
      await assertNoHorizontalOverflow(page, 'narrow EN light');

      await control(page, 'setTheme', 'dark');
      await waitUntil(async () => (await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark', 'narrow EN dark applied');
      const enDarkBg = await main.locator('.hermes-mam-panel').first().evaluate((el) => getComputedStyle(el).backgroundColor);
      assert(enDarkBg !== lightBg, 'narrow dark theme differs from light');
      await assertNoHorizontalOverflow(page, 'narrow EN dark');
      await capture(page, session, 'narrow-en-dark-route.png');

      await page.getByTestId('locale-select').selectOption('ko');
      await waitForText(page, '워크스페이스 표시 초점');
      await waitForText(page, '이 기기에서 읽은 시각:');
      const koDarkText = await main.innerText();
      assertIncludes(koDarkText, '표시 방식');
      assertIncludes(koDarkText, '현재 대화');
      assertIncludes(koDarkText, '63% 남음', 'Korean primary window labels remaining allowance');
      assertIncludes(koDarkText, 'Weekly', 'Korean detailed windows preserve the Weekly window label');
      assertIncludes(koDarkText, '0% 남음');
      assertIncludes(koDarkText, '<1% 남음');
      assertNotIncludes(koDarkText, '사용률', 'Korean UI no longer labels used utilization');
      assertNotIncludes(koDarkText, '(라우팅)', 'Korean technical routing copy is removed');
      assertNotIncludes(koDarkText, 'session.usage');
      assertNotIncludes(koDarkText, '{');
      assertIncludes(koDarkText, '비교에 추가', 'Korean page controls label comparison selection');
      assertNotIncludes(koDarkText, '고정 계정 비교', 'old Korean pinned comparison copy is absent');
      assertEqual(await main.locator('input').count(), 0, 'narrow Korean page has no always-present alias input');
      await assertLocalizedRenameEditorCancel(page, {
        scopeSelector: '.hermes-mam-page',
        expectedValue: 'Ada Lovelace <[email hidden]>',
        label: '표시 이름',
        helper: KO_RENAME_HELPER,
        saveText: '저장',
        cancelText: '취소',
        resetText: '기본값',
      }, 'narrow Korean matrix rename editor');
      const koChipAria = await chipAria(page);
      assertIncludes(koChipAria, 'Ada Lovelace <[email hidden]> 63% 남음 · Weekly');
      assertIncludes(koChipAria, '표시 팝오버 열기');
      assertNotIncludes(koChipAria, '사용률');
      assertNotIncludes(koChipAria, '{summary}');
      const koStatus = await chipDetails(page);
      assertNotIncludes(koStatus.text, 'MAM', 'narrow KO visible chip omits the MAM brand');
      assertNotIncludes(koStatus.text, '남음', 'narrow KO visible chip shows numeric status without the Korean remaining label');
      await assertPrivacy(page, 'narrow KO dark');
      await assertAccessibleNames(page);
      await assertNoHorizontalOverflow(page, 'narrow KO dark');
      await capture(page, session, 'narrow-ko-dark-route.png');

      await openPopover(page);
      await waitForText(page, 'MAM 표시');
      const pop = popover(page);
      await waitUntil(async () => {
        const text = await pop.innerText();
        return text.includes('프로필: personal') && text.includes('1,280') && !text.includes('불러오는 중…');
      }, 'Korean compact focused chat counters render in the popover');
      const popText = await pop.innerText();
      assertIncludes(popText, '현재 공급자:');
      assertIncludes(popText, '표시 전용 — 계정을 전환하지 않습니다.');
      assertNotIncludes(popText, '표시 설정 전용');
      assertNotIncludes(popText, '고정 계정 비교');
      assertNotIncludes(popText, '(라우팅)');
      assertNotIncludes(popText, 'session.usage');
      assertNotIncludes(popText, '%%');
      assertNotIncludes(popText, '{');
      const koSections = await popoverSectionLabels(page);
      assertEqual(koSections[0], '현재 대화', 'Korean compact focused chat is the first popover section');
      assertEqual(koSections[1], '계정', 'Korean account summaries follow focused chat');
      assertEqual(koSections[2], '계정 설정', 'Korean account controls follow summaries');
      const koRows = await popoverSummaryRows(page);
      assertEqual(koRows.length, RICH_ACTIVE_COUNT, 'Korean popover lists every visible active account');
      const koByName = new Map(koRows.map((row) => [row.name, row]));
      assertIncludes(koByName.get('Ada Lovelace <[email hidden]>').value, '63% 남음');
      assertIncludes(koByName.get('Ada Lovelace <[email hidden]>').value, 'Weekly');
      assertIncludes(koByName.get('Spent quota <[email hidden]>').value, '0% 남음');
      assertIncludes(koByName.get('Tiny margin <[email hidden]>').value, '<1% 남음');
      assertIncludes(koByName.get('Nova primary <[email hidden]>').text, 'Nova Labs ([email hidden]) · work');
      await assertPopoverGeometry(page, 'narrow KO popover');
      const koControlRows = await popoverControlRows(page);
      assertEqual(koControlRows.length, RICH_ACTIVE_COUNT, 'Korean controls cover every active account');
      assert(koControlRows.every((row) => !row.hasAliasInput && !row.hasAliasEditor && row.rename && row.compare && row.hide), 'Korean controls expose inline Rename, comparison and Hide actions with no always-present alias input');
      assert(koControlRows.every((row) => row.buttons.some((button) => button.text === '이름 변경')
        && row.buttons.some((button) => button.text === '비교에 추가')
        && row.buttons.some((button) => button.text === '숨기기')), 'Korean controls use localized 이름 변경, 비교에 추가 and 숨기기 labels');
      await assertNoHorizontalOverflow(page, 'narrow KO dark popover', { includePopover: true });
      await assertAccessibleNames(page);
      await assertPrivacy(page, 'narrow KO dark popover');
      await capture(page, session, 'narrow-ko-dark-popover.png');

      await control(page, 'setTheme', 'light');
      await waitUntil(async () => (await page.evaluate(() => document.documentElement.dataset.theme)) === 'light', 'narrow KO light applied');
      const koLightBg = await pop.evaluate((el) => getComputedStyle(el).backgroundColor);
      assert(koLightBg !== enDarkBg, 'narrow light popover differs from dark background');
      await assertNoHorizontalOverflow(page, 'narrow KO light popover', { includePopover: true });
      await capture(page, session, 'narrow-ko-light-popover.png');
      await closePopover(page);
      await assertNoHorizontalOverflow(page, 'narrow KO light');
      await capture(page, session, 'narrow-ko-light-route.png');

      await page.getByTestId('locale-select').selectOption('en');
      await waitForText(page, 'Workspace display focus');
      const enText = await main.innerText();
      assertIncludes(enText, 'Display style');
      assertNotIncludes(enText, '표시 방식');
      await assertPrivacy(page, 'narrow EN light restored');
    });
  });

  register('320px chip: exclusive visible shape, scoped per-account item and no gauge when non-live', async (session) => {
    await withFixturePage(session, { viewport: { width: 320, height: 800 } }, async ({ page }) => {
      await waitForRouteData(page);
      await waitForText(page, '1,280');
      await waitUntil(async () => {
        const snap = await chipDetails(page);
        return snap && snap.items.some((item) => item.visible && item.name === 'Ada Lovelace <[email hidden]>');
      }, 'primary scoped per-account chip is visible at 320px');

      let snap = await chipDetails(page);
      assertPrimaryLiveChip(snap, 'percentage', '320px live percentage');
      await assertNoHorizontalOverflow(page, 'narrow chip percentage');
      await assertAccessibleNames(page);
      await assertPrivacy(page, 'narrow chip percentage');
      await capture(page, session, 'narrow-chip-percentage.png');

      await openPopover(page);
      await setShape(page, '.hermes-mam-pop', 'Bar');
      await assertMeterTextRects(page);
      await closePopover(page);
      await waitUntil(async () => {
        const next = await chipDetails(page);
        const primary = next?.items.find((item) => item.name === 'Ada Lovelace <[email hidden]>');
        return primary && primary.barCount === 1 && primary.ringCount === 0 && next.ringCount === 0;
      }, 'popover shape selection renders the primary per-account bar glyph');
      snap = await chipDetails(page);
      assertPrimaryLiveChip(snap, 'bar', '320px live bar');
      await assertNoHorizontalOverflow(page, 'narrow chip bar');
      await assertAccessibleNames(page);
      await assertPrivacy(page, 'narrow chip bar');
      await capture(page, session, 'narrow-chip-bar.png');

      await setShape(page, '.hermes-mam-page', 'Ring');
      await assertMeterTextRects(page);
      await waitUntil(async () => {
        const next = await chipDetails(page);
        const primary = next?.items.find((item) => item.name === 'Ada Lovelace <[email hidden]>');
        return primary && primary.ringCount === 1 && primary.barCount === 0 && next.barCount === 0;
      }, 'route shape selection renders the primary per-account ring glyph');
      snap = await chipDetails(page);
      assertPrimaryLiveChip(snap, 'ring', '320px live ring');
      await assertNoHorizontalOverflow(page, 'narrow chip ring');
      await assertAccessibleNames(page);
      await assertPrivacy(page, 'narrow chip ring');
      await capture(page, session, 'narrow-chip-ring.png');

      await setShape(page, '.hermes-mam-page', 'Percentage');
      await assertMeterTextRects(page);
      await waitUntil(async () => {
        const next = await chipDetails(page);
        return next && next.barCount === 0 && next.ringCount === 0 && next.glyphCount === 0;
      }, 'percentage mode removes per-account glyphs');
      snap = await chipDetails(page);
      assertPrimaryLiveChip(snap, 'percentage', '320px live percentage restored');

      await setShape(page, '.hermes-mam-page', 'Ring');
      await waitUntil(async () => {
        const next = await chipDetails(page);
        return next?.items.some((item) => item.name === 'Ada Lovelace <[email hidden]>' && item.ringCount === 1);
      }, 'ring mode active before stale state');
      await control(page, 'setScenario', 'stale');
      await refreshRoute(page);
      const staleAria = 'Hermes MAM: Stale: Stale Account stale. Open display popover.';
      await waitUntil(async () => (await chipAria(page)) === staleAria, 'stale reading replaces the live multi-account chip summary');
      const staleSnap = await chipDetails(page);
      assertEqual(staleSnap.aria, staleAria, 'stale chip keeps its exact ARIA summary');
      assertNoLiveGlyphs(staleSnap, '320px stale ring setting');
      assertEqual(staleSnap.items.length, 1, 'stale active account renders as a textual status item');
      assertEqual(staleSnap.items[0].name, 'Stale Account');
      assertEqual(staleSnap.items[0].provider, '', 'stale status item omits the visible provider prefix');
      assertEqual(staleSnap.items[0].providerCount, 0, 'stale status item renders no provider prefix node');
      assertEqual(staleSnap.items[0].dataProvider, 'Stale', 'stale status item keeps concise provider metadata');
      assertEqual(staleSnap.items[0].textContent, 'Stale AccountStale', 'stale status item shows only the account name and state');
      assertEqual(staleSnap.items[0].state, 'stale');
      assertEqual(staleSnap.items[0].value, 'Stale');
      assertNotIncludes(staleSnap.aria, '71%', 'stale QRIA omits expired percent');
      await assertNoHorizontalOverflow(page, 'narrow chip stale');
      await assertAccessibleNames(page);
      await assertPrivacy(page, 'narrow chip stale');
      await capture(page, session, 'narrow-chip-stale.png');

      await control(page, 'setScenario', 'rich');
      await refreshRoute(page);
      await waitForRouteData(page);
      await waitUntil(async () => {
        const next = await chipDetails(page);
        const primary = next?.items.find((item) => item.name === 'Ada Lovelace <[email hidden]>');
        return primary && primary.ringDash.includes('71.25') && primary.ringCount === 1;
      }, 'live primary ring gauge returns after refresh');
      snap = await chipDetails(page);
      assertPrimaryLiveChip(snap, 'ring', '320px live ring restored');

      const names = await hideAllVisibleAccounts(page);
      assert(names.length >= 6, `expected at least six accounts to hide, got ${names.length}`);
      const allHiddenAria = 'Hermes MAM: All hidden. Open display popover.';
      await waitUntil(async () => (await chipAria(page)) === allHiddenAria, 'chip reports all hidden with preserved ARIA');
      let allHiddenSnap = await chipDetails(page);
      assertEqual(allHiddenSnap.aria, allHiddenAria, 'all-hidden chip keeps exact ARIA summary');
      assertEqual(allHiddenSnap.stateText, 'All hidden', 'all-hidden chip renders textual state');
      assertEqual(allHiddenSnap.items.length, 0, 'all-hidden chip renders no status items');
      assertNoLiveGlyphs(allHiddenSnap, '320px all-hidden ring setting');
      await assertNoHorizontalOverflow(page, 'narrow chip all hidden');
      await assertAccessibleNames(page);
      await assertPrivacy(page, 'narrow chip all hidden');
      await capture(page, session, 'narrow-chip-all-hidden.png');

      await setShape(page, '.hermes-mam-page', 'Bar');
      await waitUntil(async () => {
        const pressed = await pageRoot(page).getByRole('group', { name: 'Display style for quota readings' }).locator('button[aria-pressed="true"]').allInnerTexts();
        return pressed.length === 1 && pressed[0].trim() === 'Bar';
      }, 'bar shape selected while all accounts are hidden');
      await waitUntil(async () => (await chipAria(page)).includes('All hidden'), 'all-hidden chip remains after shape switch');
      allHiddenSnap = await chipDetails(page);
      assertNoLiveGlyphs(allHiddenSnap, '320px all-hidden bar setting');
      assertEqual(allHiddenSnap.stateText, 'All hidden', 'all-hidden chip stays textual in bar mode');
      await assertNoHorizontalOverflow(page, 'narrow chip all hidden bar');
      await assertPrivacy(page, 'narrow chip all hidden bar');
    });
  });
}

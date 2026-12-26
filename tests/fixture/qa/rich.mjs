import { capture, withFixturePage } from '../browser.mjs';
import {
  accountCard, aliasEditorInfo, assert, assertAccessibleNames, assertEqual, assertIncludes,
  assertLocalizedRenameEditorCancel, assertMatch, assertNoHorizontalOverflow,
  assertNoProviderPrefixOrOverflow, assertNotIncludes, assertPrivacy, chip, chipAria,
  chipDetails, clickEditorButton, closePopover, control, hiddenCount, openPopover, pageRoot,
  popover, popoverControlRows, popoverSectionLabels, popoverSummaryRows, setShape,
  shapeGroupStates, assertMeterTextRects, assertPopoverGeometry,
  RICH_ACTIVE_ARIA_EN, RICH_ACTIVE_ARIA_KO, RICH_ACTIVE_COUNT, RICH_ACTIVE_SUMMARY_EN,
  waitForRouteData, waitForText, waitUntil,
} from './helpers.mjs';

const EN_RENAME_HELPER = 'This name appears only in MAM.';
const KO_RENAME_HELPER = 'MAM에만 표시되는 이름입니다.';
const COMPARE_HINT_EN = 'Select one more visible account to compare.';
const COMPARE_HINT_KO = '비교하려면 표시된 계정을 하나 더 선택하세요.';

function scopedAccountCard(page, workspaceLabel, name) {
  return accountCard(page, name, `.hermes-mam-page section[aria-label=${JSON.stringify(workspaceLabel)}]`);
}

export function registerRichTests(register) {
  register('wide EN light: route, popover, keyboard, chat, privacy and accessibility', async (session) => {
    await withFixturePage(session, { viewport: { width: 1280, height: 900 } }, async ({ page }) => {
      await waitForRouteData(page);
      await waitForText(page, 'Focused chat');
      await waitForText(page, '1,280');
      await assertMeterTextRects(page);
      const main = pageRoot(page);

      assertEqual((await main.locator('h1').innerText()).trim(), 'Hermes MAM (Multi-Account Manager)', 'page heading uses the product expansion');
      const bodyText = await page.locator('body').innerText();
      assertIncludes(bodyText, 'Current provider:');
      assertIncludes(bodyText, 'Account allowance overview');
      assertNotIncludes(bodyText, 'Read-only model allowance monitor');
      assertIncludes(bodyText, 'Acme Cloud ([email hidden])');
      assertIncludes(bodyText, 'Active workspace: work');
      assertIncludes(bodyText, 'Last known (not live)');
      assertEqual(await main.locator('section[aria-label="Compare accounts"]').count(), 0, 'empty comparison card is hidden on the main view');
      assertNotIncludes(bodyText, 'Compare pinned accounts', 'old pinned comparison heading is not rendered');
      assertNotIncludes(bodyText, COMPARE_HINT_EN, 'comparison hint is not rendered with zero selected accounts');
      assertIncludes(bodyText, 'Display only — does not switch accounts.');
      assertNotIncludes(bodyText, '(routing)', 'technical routing copy is removed');
      assertNotIncludes(bodyText, 'session.usage', 'technical RPC labels are removed from UI copy');
      assertNotIncludes(bodyText, '% used', 'quota percentages are described as remaining allowance');
      assert(!/Active account/i.test(bodyText), 'no account may be labelled active');
      assertEqual(await main.locator('.hermes-mam-badge-strong', { hasText: 'Active workspace' }).count(), 1, 'one active-workspace badge');

      const states = await shapeGroupStates(page, '.hermes-mam-page');
      assertEqual(states.length, 1, 'one route shape group');
      assertEqual(states[0].total, 3, 'three shape choices');
      assertEqual(states[0].pressed[0], 'Percentage', 'default shape percentage');

      const aria = await chipAria(page);
      assertEqual(aria, RICH_ACTIVE_ARIA_EN, 'chip summary covers every visible active account with remaining allowance or state');
      assertNotIncludes(aria, '%%', 'chip summary does not double the percent sign');
      assertIncludes(aria, 'Ada Lovelace <[email hidden]> 63% remaining · Weekly', 'primary account uses tightest fresh account-scope window');
      assertNotIncludes(aria, 'Ada Lovelace <[email hidden]> 1% remaining', 'model-specific 99% used window is excluded from status selection');
      assertNotIncludes(aria, 'Ada Lovelace <[email hidden]> 88% remaining', 'first account window does not win over the tighter second account window');
      assertEqual(await main.locator('.hermes-mam-meter-row[aria-label^="Model: Opus: 1% remaining"]').count(), 1, 'model window shows remaining from raw used 99');
      assertEqual(await main.locator('.hermes-mam-meter-row[aria-label^="Five hour: 88% remaining"]').count(), 1, 'first primary account window shows 88% remaining');
      assertEqual(await main.locator('.hermes-mam-meter-row[aria-label^="Weekly: 63% remaining"]').count(), 1, 'second primary account window shows 63% remaining');
      assertEqual(await main.locator('.hermes-mam-meter-row[aria-label^="Daily: 0% remaining"]').count(), 1, 'exhausted numeric 100% used window shows 0% remaining');
      assertEqual(await main.locator('.hermes-mam-meter-row[aria-label^="Five hour: <1% remaining"]').count(), 1, 'tiny positive remaining window shows explicit <1% remaining');
      assertIncludes(bodyText, '63% remaining', 'window values label remaining allowance');
      assertIncludes(bodyText, '0% remaining', 'a genuine exhausted account is labeled 0% remaining');
      assertIncludes(bodyText, '<1% remaining', 'a tiny positive remaining value never rounds to 0% remaining');

      assertIncludes(bodyText, 'Owner workspace: personal');
      assertNotIncludes(bodyText, 'session.usage · exact focused owner route', 'focused chat no longer prints technical route copy');
      assertIncludes(bodyText, '1,280');
      assertIncludes(bodyText, 'Not reported');

      await waitUntil(async () => {
        const snap = await chipDetails(page);
        return snap && snap.items.length >= 2 && snap.overflowNodeCount === 0 && snap.providerNodeCount === 0;
      }, 'wide chip fits several complete per-account status items without provider prefix or overflow filler');
      const wideChip = await chipDetails(page);
      assertEqual(wideChip.aria, RICH_ACTIVE_ARIA_EN, 'wide chip aria covers all active accounts');
      assertNoProviderPrefixOrOverflow(wideChip, 'wide chip');
      assert(wideChip.items.length < RICH_ACTIVE_COUNT, 'wide chip still fits only a measured subset of the full account list in the inline strip');
      const visibleWide = wideChip.items.filter((item) => item.visible);
      assert(visibleWide.length >= 2, `wide chip shows several distinct per-account chips (got ${visibleWide.length})`);
      assert(visibleWide.every((item) => item.left >= wideChip.chip.left - 0.5 && item.right <= wideChip.chip.right + 0.5), 'every visible wide chip item stays completely inside the chip');
      assert(visibleWide.every((item) => item.dataProvider), 'every visible wide chip item keeps data-provider metadata');
      assertNotIncludes(wideChip.text, 'MAM', 'wide EN visible chip omits the MAM brand');
      assertNotIncludes(wideChip.text, 'remaining', 'wide EN visible chip shows numeric status without the remaining word');
      assertEqual(visibleWide[0].name, 'Ada Lovelace <[email hidden]>', 'primary account chip is visible first');
      assertEqual(visibleWide[0].value, '63%', 'primary account chip shows exact tightest account-scope remaining, not model 99 or first account window');
      assertEqual(visibleWide[0].provider, '', 'primary wide chip item omits the visible provider prefix');
      assertEqual(visibleWide[0].providerCount, 0, 'primary wide chip item renders no provider prefix node');
      assertEqual(visibleWide[0].dataProvider, 'Acme', 'primary wide chip item keeps concise provider metadata');
      const spentWide = visibleWide.find((item) => item.name === 'Spent quota <[email hidden]>');
      assert(spentWide, 'real exhausted account is visible in the wide chip');
      assertEqual(spentWide.value, '0%', 'exhausted account chip shows exact 0% remaining');
      for (const item of visibleWide) {
        assert(item.visible && item.name && item.value, 'each visible chip carries a distinct name and remaining/state value');
        assertEqual(item.glyphCount, 0, 'percentage shape has no per-account glyph');
        assertEqual(item.barCount, 0, 'percentage shape has no per-account bar');
        assertEqual(item.ringCount, 0, 'percentage shape has no per-account ring');
      }
      assertEqual(await chip(page).evaluate((el) => el.tagName === 'BUTTON' && el.getAttribute('aria-haspopup') === 'dialog'), true, 'one interactive popover trigger hosts non-interactive per-account chips');

      const allCalls = await control(page, 'getCalls');
      const isRoutesEvent = (call) => call.via === 'profileRoutes' && call.method === 'profileRoutes';
      const routeEvents = allCalls.filter(isRoutesEvent);
      assert(routeEvents.length >= 1, 'profile route enumeration appears as fixture metadata');
      assert(routeEvents.every((call) => Object.keys(call).every((key) => key === 'via' || key === 'method' || key === 'at')), 'profileRoutes pseudo-events carry only fixture metadata');
      const calls = allCalls.filter((call) => !isRoutesEvent(call));
      assert(calls.length >= 1, 'host RPC calls occurred');
      const methods = new Set(calls.map((call) => call.method));
      assert([...methods].every((method) => method === 'model.options' || method === 'session.usage'), 'only allowlisted RPC methods are called');
      assert(calls.every((call) => call.via === 'profile'), 'every non-profileRoutes entry is an exact-profile RPC');
      for (const call of calls.filter((entry) => entry.method === 'model.options')) {
        assertEqual(call.params.explicit_only, true, 'model.options explicit_only');
        assertEqual(call.params.include_unconfigured, false, 'model.options include_unconfigured');
      }
      const chatCalls = calls.filter((call) => call.method === 'session.usage');
      assert(chatCalls.length >= 1, 'focused chat read occurred');
      for (const call of chatCalls) {
        assertEqual(call.route.connectionId, 'c1', 'chat call connection');
        assertEqual(call.route.profile, 'personal', 'chat call uses exact focused owner profile, not active work');
        assertEqual(call.params.session_id, 'session-same-id', 'chat call session id param');
      }

      await assertNoHorizontalOverflow(page, 'wide route');
      await assertPrivacy(page, 'wide route');
      await assertAccessibleNames(page);
      await capture(page, session, 'mam-wide.png');

      await chip(page).focus();
      await page.keyboard.press('Enter');
      await popover(page).waitFor({ state: 'visible', timeout: 5000 });
      await waitForText(page, 'MAM display');
      const pop = popover(page);
      await waitUntil(async () => {
        const text = await pop.innerText();
        return text.includes('Owner workspace: personal') && text.includes('1,280') && !text.includes('Loading…');
      }, 'compact focused chat counters render in the popover');
      const popText = await pop.innerText();
      assertIncludes(popText, 'Current provider:');
      assertIncludes(popText, 'Display only — does not switch accounts.');
      assertEqual(popText.split('Display only — does not switch accounts.').length - 1, 1, 'wide popover shows one plain display-only explanation');
      assertNotIncludes(popText, 'Display preferences only.');
      assertNotIncludes(popText, '(routing)');
      assertNotIncludes(popText, 'session.usage');
      assertNotIncludes(popText, 'Compare pinned accounts', 'old pinned comparison copy is absent');
      assertNotIncludes(popText, 'Compare accounts', 'compare panel stays hidden with zero selected accounts');
      assertNotIncludes(popText, COMPARE_HINT_EN, 'comparison hint stays hidden with zero selected accounts');
      assertIncludes(popText, 'Acme Cloud ([email hidden])');
      assertIncludes(popText, 'personal');
      assertNotIncludes(popText, '{');

      const sectionLabels = await popoverSectionLabels(page);
      assertEqual(sectionLabels[0], 'Focused chat', 'compact exact-owner focused chat is the first popover section');
      assertEqual(sectionLabels[1], 'Accounts', 'account summaries follow focused chat counters');
      assertEqual(sectionLabels[2], 'Account controls', 'account controls follow account summaries');
      assert(!sectionLabels.includes('Compare accounts'), 'compact compare section is omitted with zero selected accounts');

      const chatSection = pop.locator('section[aria-label="Focused chat"]');
      const chatText = await chatSection.innerText();
      assertIncludes(chatText, 'Owner workspace: personal');
      assertIncludes(chatText, 'Calls');
      assertIncludes(chatText, '1,280');
      assertIncludes(chatText, 'Not reported');
      assertNotIncludes(chatText, 'Current session activity only.', 'compact popover chat omits the long hint');
      const tops = await pop.evaluate((el) => {
        const chat = el.querySelector('section[aria-label="Focused chat"]');
        const accounts = el.querySelector('section[aria-label="Accounts"]');
        return {
          pop: el.getBoundingClientRect().top,
          chat: chat ? chat.getBoundingClientRect().top : null,
          accounts: accounts ? accounts.getBoundingClientRect().top : null,
        };
      });
      assert(tops.chat !== null && tops.accounts !== null && tops.chat >= tops.pop && tops.chat < tops.accounts, 'focused chat counters sit near the top of the popover before account summaries');

      const rows = await popoverSummaryRows(page);
      assertEqual(rows.length, RICH_ACTIVE_COUNT, 'popover lists every visible active account individually');
      const rowByName = Object.fromEntries(rows.map((row) => [row.name, row]));
      assert(rowByName['Ada Lovelace <[email hidden]>'], 'primary account summary row exists');
      assertIncludes(rowByName['Ada Lovelace <[email hidden]>'].text, 'Acme Cloud ([email hidden]) · work');
      assertIncludes(rowByName['Ada Lovelace <[email hidden]>'].value, '63% remaining');
      assertIncludes(rowByName['Ada Lovelace <[email hidden]>'].value, 'Weekly');
      assertIncludes(rowByName['Spent quota <[email hidden]>'].value, '0% remaining');
      assertIncludes(rowByName['Tiny margin <[email hidden]>'].value, '<1% remaining');
      assertIncludes(rowByName['Missing reading <[email hidden]>'].value, 'Missing');
      assertIncludes(rowByName['Team shared ([email hidden])'].value, 'Limited');
      assertIncludes(rowByName['Nova primary <[email hidden]>'].text, 'Nova Labs ([email hidden]) · work');
      assertIncludes(rowByName['Nova primary <[email hidden]>'].value, '80% remaining');
      assertIncludes(rowByName['Beta account'].text, 'Beta Labs · work');
      assertIncludes(rowByName['Beta account'].value, 'Authentication unavailable');
      await assertPopoverGeometry(page, 'wide EN popover');

      const controlRows = await popoverControlRows(page);
      assertEqual(controlRows.length, RICH_ACTIVE_COUNT, 'popover account controls exist for every active account');
      assert(controlRows.every((row) => !row.hasAliasInput && !row.hasAliasEditor && row.rename && row.compare && row.hide), 'every active account control row includes inline Rename, comparison and hide controls with no always-present alias input');
      assert(controlRows.every((row) => row.buttons.some((button) => button.text === 'Rename')
        && row.buttons.some((button) => button.text === 'Add to comparison')
        && row.buttons.some((button) => button.text === 'Hide')), 'every English control row uses Rename, Add to comparison and Hide copy');
      assertEqual(await pop.locator('.hermes-mam-alias-editor, .hermes-mam-alias-editor input').count(), 0, 'no repeated empty alias inputs are rendered in the popover');

      await assertAccessibleNames(page);
      await assertPrivacy(page, 'wide popover');
      await capture(page, session, 'wide-en-light-popover.png');

      await page.keyboard.press('Escape');
      await pop.waitFor({ state: 'detached', timeout: 5000 });
      await waitUntil(
        () => page.evaluate(() => document.activeElement?.classList.contains('hermes-mam-chip') === true),
        'focus returns to the chip after Escape',
      );

      await openPopover(page);
      await closePopover(page);
      assertEqual((await control(page, 'getNavigations')).length, 0, 'no navigation without explicit click');
      assertEqual(await page.evaluate(() => Object.keys(localStorage).length), 0, 'no preferences written without edits');
    });
  });

  register('wide EN light/dark: aliases, pins, compare, hide/show, shape and reload persistence', async (session) => {
    await withFixturePage(session, { viewport: { width: 1280, height: 900 } }, async ({ page }) => {
      await waitForRouteData(page);
      await waitForText(page, '1,280');
      const main = pageRoot(page);
      const lightBg = await main.locator('.hermes-mam-panel').first().evaluate((el) => getComputedStyle(el).backgroundColor);

      const workShared = scopedAccountCard(page, 'work', 'Shared alias');
      const labShared = scopedAccountCard(page, '[email hidden]', 'Shared alias');
      assertEqual(await workShared.count(), 1, 'work workspace renders its masked shared alias account');
      assertEqual(await labShared.count(), 1, 'lab workspace renders an independently scoped account with the same alias');
      assertIncludes(await workShared.innerText(), '75% remaining', 'work shared alias keeps its own remaining reading');
      assertIncludes(await labShared.innerText(), '18% remaining', 'cross-profile shared alias keeps its own distinct reading');

      const ada = accountCard(page, 'Ada Lovelace');
      assertEqual(await main.locator('input').count(), 0, 'route page has no always-present alias inputs');
      assertEqual(await ada.locator('input').count(), 0, 'Ada card has no always-present alias input');
      const adaRename = ada.locator('button[aria-label^="Rename:"]');
      const adaEditor = ada.locator('.hermes-mam-alias-editor');
      await adaRename.click();
      await adaEditor.waitFor({ state: 'visible' });
      await waitUntil(async () => {
        const info = await aliasEditorInfo(page, '.hermes-mam-page');
        return info.focused && info.selectedAll && info.value === 'Ada Lovelace <[email hidden]>';
      }, 'page rename editor opens focused with the current display name selected');
      const openedInfo = await aliasEditorInfo(page, '.hermes-mam-page');
      assertEqual(openedInfo.label, 'Display name', 'page rename editor has the localized Display name label');
      assertEqual(openedInfo.helper, EN_RENAME_HELPER, 'page rename editor explains the local-only display name');
      assert(openedInfo.helperFits && openedInfo.inputFits && openedInfo.buttonsInsideEditor, 'page rename editor stays within its layout');
      await clickEditorButton(page, '.hermes-mam-page', 'Save');
      await waitUntil(async () => (await adaEditor.count()) === 0, 'saving an unchanged display name closes the editor');
      assertEqual(await page.evaluate(() => Object.keys(localStorage).length), 0, 'saving an unchanged display name writes no preferences');
      assertEqual((await ada.locator('h4').innerText()).trim(), 'Ada Lovelace <[email hidden]>', 'unchanged save keeps the displayed name');

      await adaRename.click();
      await adaEditor.waitFor({ state: 'visible' });
      assertEqual(await adaRename.isVisible(), false, 'row Rename action is not visible while its editor is open');
      const draftInput = adaEditor.locator('input');
      await draftInput.fill('  Discard  me  ');
      await waitUntil(async () => (await draftInput.inputValue()) === '  Discard  me  ', 'draft preserves internal spaces while typing');
      assertEqual(await page.evaluate(() => Object.keys(localStorage).length), 0, 'typing a draft writes no preferences before Save');
      assertIncludes(await ada.locator('h4').innerText(), 'Ada Lovelace', 'typing a draft leaves the page heading unchanged');
      await clickEditorButton(page, '.hermes-mam-page', 'Cancel');
      await adaEditor.waitFor({ state: 'detached' });
      await waitUntil(async () => adaRename.evaluate((el) => document.activeElement === el), 'focus returns to Rename after Cancel');
      assertEqual(await adaRename.isVisible(), true, 'row Rename action comes back after Cancel');
      assertEqual(await page.evaluate(() => Object.keys(localStorage).length), 0, 'Cancel discards the draft without writing preferences');
      assertEqual((await ada.locator('h4').innerText()).trim(), 'Ada Lovelace <[email hidden]>', 'Cancel keeps the previous displayed name');

      await adaRename.click();
      const aliasInput = adaEditor.locator('input');
      await aliasInput.waitFor({ state: 'visible' });
      const aliasInputId = await aliasInput.getAttribute('id');
      assert(aliasInputId, 'Ada rename input exposes a stable id');
      await aliasInput.fill('ada@example.com');
      await waitUntil(async () => (await aliasInput.inputValue()) === '[email hidden]', 'entered email is masked immediately in the rename draft input');
      assertEqual(await page.evaluate(() => Object.keys(localStorage).length), 0, 'masked draft is not written before Save');
      assertIncludes(await ada.locator('h4').innerText(), 'Ada Lovelace', 'masked draft does not replace the heading before Save');
      await assertPrivacy(page, 'alias email masked draft');
      await clickEditorButton(page, '.hermes-mam-page', 'Save');
      await waitUntil(async () => (await main.locator('.hermes-mam-alias-editor').count()) === 0, 'Save closes the rename editor');
      const maskedAda = main.locator('.hermes-mam-account')
        .filter({ has: page.locator('button[aria-label="Rename: [email hidden]"]') }).first();
      await waitUntil(async () => (await maskedAda.count()) === 1 && (await maskedAda.locator('h4').innerText()).trim() === '[email hidden]', 'masked alias replaces the account heading on Save');
      const maskedRename = maskedAda.locator('button[aria-label^="Rename:"]');
      await waitUntil(async () => maskedRename.evaluate((el) => document.activeElement === el), 'focus returns to Rename after Save');
      await assertPrivacy(page, 'alias email masked');
      await waitUntil(async () => {
        const raw = await page.evaluate(() => localStorage.getItem('hermes-mam.prefs.v1'));
        if (!raw) return false;
        return Object.values(JSON.parse(raw).accounts).some((row) => row.alias === '[email hidden]');
      }, 'masked alias persists only in sanitized form');

      await maskedRename.click();
      const maskedEditor = maskedAda.locator('.hermes-mam-alias-editor');
      const reopenInput = maskedEditor.locator('input');
      await reopenInput.waitFor({ state: 'visible' });
      assertEqual(await reopenInput.inputValue(), '[email hidden]', 'reopened editor prefills the current sanitized display name');
      await reopenInput.fill('  Work  main  ');
      await waitUntil(async () => (await reopenInput.inputValue()) === '  Work  main  ', 'reopened draft preserves internal spaces while typing');
      await reopenInput.fill('Work main');
      await waitUntil(async () => (await reopenInput.inputValue()) === 'Work main', 'plain alias draft updates through the same editor');
      await reopenInput.press('Enter');
      await waitUntil(async () => (await main.locator('.hermes-mam-alias-editor').count()) === 0, 'Enter save closes the rename editor');
      const adaCard = accountCard(page, 'Work main');
      await waitUntil(async () => (await adaCard.count()) === 1 && (await adaCard.locator('h4').innerText()).trim() === 'Work main', 'Enter saves and updates the account heading');

      const rawBeforePopoverDraft = await page.evaluate(() => localStorage.getItem('hermes-mam.prefs.v1'));
      await openPopover(page);
      await waitForText(page, 'MAM display');
      const renamePop = popover(page);
      await waitUntil(async () => (await popoverControlRows(page)).length === RICH_ACTIVE_COUNT, 'popover account controls populate before rename flow');
      const spentRow = renamePop.locator('.hermes-mam-control-row').filter({ hasText: 'Spent quota <[email hidden]>' }).first();
      await spentRow.locator('button[aria-label^="Rename:"]').click();
      const popEditor = renamePop.locator('.hermes-mam-alias-editor').first();
      await popEditor.waitFor({ state: 'visible' });
      await waitUntil(async () => {
        const info = await aliasEditorInfo(page, '.hermes-mam-pop');
        return info.focused && info.selectedAll && info.value === 'Spent quota <[email hidden]>';
      }, 'popover rename editor opens focused with the current display name selected');
      const popInfo = await aliasEditorInfo(page, '.hermes-mam-pop');
      assertEqual(popInfo.label, 'Display name', 'popover rename editor uses the Display name label');
      assertEqual(popInfo.helper, EN_RENAME_HELPER, 'popover rename editor explains the local-only display name');
      assert(!popInfo.buttons.some((button) => button.text === 'Reset'), 'popover rename editor hides Reset without a custom alias');
      assert(popInfo.helperFits && popInfo.inputFits && popInfo.buttonsInsideEditor, 'popover rename editor stays within the popover at 1280px');
      const popInput = popEditor.locator('input');
      await popInput.fill('Escape draft');
      await waitUntil(async () => (await popInput.inputValue()) === 'Escape draft', 'popover draft accepts typed text before Escape');
      await popInput.press('Escape');
      await popEditor.waitFor({ state: 'detached', timeout: 5000 });
      assert(await renamePop.isVisible(), 'Escape cancels the editor without dismissing the popover');
      await waitUntil(async () => spentRow.locator('button[aria-label^="Rename:"]').evaluate((el) => document.activeElement === el), 'focus returns to Rename after Escape');
      assertEqual(await page.evaluate(() => localStorage.getItem('hermes-mam.prefs.v1')), rawBeforePopoverDraft, 'Escape discards the popover draft without writing preferences');
      assertEqual((await accountCard(page, 'Spent quota <[email hidden]>').locator('h4').innerText()).trim(), 'Spent quota <[email hidden]>', 'Escape keeps the page display name unchanged');

      await spentRow.locator('button[aria-label^="Rename:"]').click();
      await popEditor.waitFor({ state: 'visible' });
      const cancelInput = popEditor.locator('input');
      await cancelInput.fill('Cancel draft');
      await cancelInput.waitFor({ state: 'visible' });
      await clickEditorButton(page, '.hermes-mam-pop', 'Cancel');
      await popEditor.waitFor({ state: 'detached', timeout: 5000 });
      assert(await renamePop.isVisible(), 'Cancel keeps the editor popover open');
      await waitUntil(async () => spentRow.locator('button[aria-label^="Rename:"]').evaluate((el) => document.activeElement === el), 'focus returns to Rename after popover Cancel');
      assertEqual(await page.evaluate(() => localStorage.getItem('hermes-mam.prefs.v1')), rawBeforePopoverDraft, 'Cancel discards the popover draft without writing preferences');
      assertEqual((await accountCard(page, 'Spent quota <[email hidden]>').locator('h4').innerText()).trim(), 'Spent quota <[email hidden]>', 'Cancel keeps the page display name unchanged');

      await spentRow.locator('button[aria-label^="Rename:"]').click();
      await popEditor.waitFor({ state: 'visible' });
      const saveInput = popEditor.locator('input');
      await saveInput.fill('Popover name');
      await waitUntil(async () => (await saveInput.inputValue()) === 'Popover name', 'popover draft accepts a new display name');
      assertEqual(await page.evaluate(() => localStorage.getItem('hermes-mam.prefs.v1')), rawBeforePopoverDraft, 'popover Save is the first write for the renamed account');
      await clickEditorButton(page, '.hermes-mam-pop', 'Save');
      await popEditor.waitFor({ state: 'detached', timeout: 5000 });
      assert(await renamePop.isVisible(), 'Save keeps the editor popover open');
      const renamedCard = accountCard(page, 'Popover name');
      await waitUntil(async () => (await renamedCard.count()) === 1 && (await renamedCard.locator('h4').innerText()).trim() === 'Popover name', 'popover rename updates the page account heading');
      await waitUntil(async () => (await chipAria(page)).includes('Acme: Popover name 0% remaining · Daily'), 'popover rename updates the status summary');
      await waitUntil(async () => (await popoverSummaryRows(page)).some((row) => row.name === 'Popover name' && row.value.includes('0% remaining')), 'popover rename updates the account summary row');
      const renamedRow = renamePop.locator('.hermes-mam-control-row').filter({ hasText: 'Popover name' }).first();
      await waitUntil(async () => (await renamedRow.count()) === 1, 'popover rename updates its control row identity');
      await waitUntil(async () => renamedRow.locator('button[aria-label^="Rename:"]').evaluate((el) => document.activeElement === el), 'focus returns to Rename after popover Save');

      await renamedRow.locator('button[aria-label^="Rename:"]').click();
      await popEditor.waitFor({ state: 'visible' });
      const resetInfo = await aliasEditorInfo(page, '.hermes-mam-pop');
      assertEqual(resetInfo.value, 'Popover name', 'reopened popover editor prefills the saved custom display name');
      assert(resetInfo.buttons.some((button) => button.text === 'Reset'), 'popover editor offers Reset for a custom alias');
      await clickEditorButton(page, '.hermes-mam-pop', 'Reset');
      await popEditor.waitFor({ state: 'detached', timeout: 5000 });
      assert(await renamePop.isVisible(), 'Reset keeps the editor popover open');
      const restoredCard = accountCard(page, 'Spent quota <[email hidden]>');
      await waitUntil(async () => (await restoredCard.count()) === 1 && (await restoredCard.locator('h4').innerText()).trim() === 'Spent quota <[email hidden]>', 'Reset restores the original account label on the page');
      await waitUntil(async () => (await chipAria(page)).includes('Acme: Spent quota <[email hidden]> 0% remaining · Daily'), 'Reset restores the original account label in the status summary');
      await waitUntil(async () => (await popoverSummaryRows(page)).some((row) => row.name === 'Spent quota <[email hidden]>' && row.value.includes('0% remaining')), 'Reset restores the original account label in the popover summary');
      await waitUntil(async () => spentRow.locator('button[aria-label^="Rename:"]').evaluate((el) => document.activeElement === el), 'focus returns to Rename after Reset');
      await waitUntil(async () => {
        const raw = await page.evaluate(() => localStorage.getItem('hermes-mam.prefs.v1'));
        if (!raw) return false;
        return !Object.values(JSON.parse(raw).accounts).some((row) => row.alias === 'Popover name');
      }, 'Reset clears the custom alias from persisted preferences');
      await closePopover(page);

      const addToComparison = async (card, label) => {
        const addBtn = card.locator('button[aria-label^="Add to comparison:"]');
        assertEqual(await addBtn.count(), 1, `${label}: Add to comparison action exists`);
        assertEqual((await addBtn.textContent()).trim(), 'Add to comparison', `${label}: Add to comparison visible copy`);
        await addBtn.click();
        await waitUntil(async () => (await card.locator('button[aria-label^="Remove from comparison:"]').count()) === 1, `${label} added to comparison`);
        const removeBtn = card.locator('button[aria-label^="Remove from comparison:"]');
        assertEqual(await removeBtn.getAttribute('aria-pressed'), 'true', `${label}: comparison toggle reports pressed`);
        assertEqual((await removeBtn.textContent()).trim(), 'Remove from comparison', `${label}: Remove from comparison visible copy`);
      };
      await addToComparison(adaCard, 'Work main');
      await waitUntil(async () => (await main.locator('[data-mam-compare-hint]').count()) === 1, 'one brief comparison hint renders after the first selection');
      assertIncludes(await main.locator('[data-mam-compare-hint]').innerText(), COMPARE_HINT_EN, 'comparison hint asks for one more visible account');
      assertEqual((await main.innerText()).split(COMPARE_HINT_EN).length - 1, 1, 'comparison hint is rendered once, not on every card');
      assertEqual(await main.locator('.hermes-mam-account').filter({ hasText: COMPARE_HINT_EN }).count(), 0, 'comparison hint is not repeated inside account cards');
      assertEqual(await main.locator('section[aria-label="Compare accounts"]').count(), 0, 'Compare accounts section stays hidden until two accounts are selected');
      assertIncludes(await adaCard.innerText(), 'In comparison', 'selected account shows the In comparison badge');
      assertNotIncludes(await adaCard.innerText(), 'Pinned', 'old Pinned badge copy is absent');
      const team = accountCard(page, 'Team shared');
      await addToComparison(team, 'Team shared');
      const compare = main.locator('section[aria-label="Compare accounts"]');
      await waitUntil(async () => (await main.locator('[data-mam-compare-hint]').count()) === 0 && (await compare.count()) === 1, 'comparison hint disappears and Compare accounts appears after the second selection');
      assertNotIncludes(await main.innerText(), COMPARE_HINT_EN, 'comparison hint is not repeated with two selections');
      assertIncludes(await team.innerText(), 'In comparison', 'second selected account shows the In comparison badge');
      assertEqual((await compare.locator('h2').innerText()).trim(), 'Compare accounts', 'compare panel heading uses Compare accounts copy');
      assertNotIncludes(await compare.innerText(), 'Pinned', 'compare panel no longer uses old Pinned copy');
      await waitUntil(async () => {
        const text = await compare.innerText();
        return text.includes('Work main') && text.includes('Team shared') && text.includes('63% remaining') && text.includes('0% remaining') && text.includes('Rate limited');
      }, 'compare panel shows two selected accounts with remaining readings and limited state');
      assertEqual(await compare.locator('.hermes-mam-account').count(), 2, 'compare panel has two cards');
      assertEqual((await compare.innerText()).split('In comparison').length - 1, 2, 'compare panel cards carry the In comparison badge');

      await setShape(page, '.hermes-mam-page', 'Bar');
      await assertMeterTextRects(page);
      assert((await main.locator('.hermes-mam-bar').count()) > 0, 'bar visuals render');
      assertEqual(await main.locator('.hermes-mam-ring').count(), 0, 'ring visuals absent in bar mode');
      await waitUntil(async () => {
        const snap = await chipDetails(page);
        return snap && snap.items.length >= 2 && snap.items.every((item) => item.state !== 'live' || item.barCount === 1);
      }, 'status chip renders a visible bar glyph for each visible live account in bar mode');
      const chipBar = await chipDetails(page);
      assertNoProviderPrefixOrOverflow(chipBar, 'wide bar chip');
      assertEqual(await page.locator('.hermes-mam-chip .hermes-mam-ring').count(), 0, 'status chip excludes the ring glyph in bar mode');
      const visibleBarItems = chipBar.items.filter((item) => item.visible);
      assert(visibleBarItems.length >= 2, 'wide bar chip keeps several per-account chips visible');
      assert(visibleBarItems.every((item) => item.glyphCount === (item.state === 'live' ? 1 : 0)), 'only live per-account chips carry a shape glyph');
      assert(visibleBarItems.every((item) => item.state !== 'live' || (item.barCount === 1 && item.ringCount === 0)), 'live per-account chips render an exclusive bar glyph');
      const workMainBar = chipBar.items.find((item) => item.name === 'Work main');
      assert(workMainBar, 'renamed primary account stays visible in the status chip');
      assertEqual(workMainBar.value, '63%', 'renamed primary account chip shows the exact visible 63% remaining value');
      assertEqual(workMainBar.provider, '', 'renamed primary account chip omits the visible provider prefix');
      assertEqual(workMainBar.providerCount, 0, 'renamed primary account chip renders no provider prefix node');
      assertEqual(workMainBar.dataProvider, 'Acme', 'renamed primary account chip keeps concise provider metadata');
      assertEqual(workMainBar.textContent, `${workMainBar.name}${workMainBar.value}`, 'renamed primary account chip shows only the complete name and value');
      assert(workMainBar.barWidth > 0 && workMainBar.barClientWidth > 0, 'primary chip bar has measurable outer and content widths');
      assertEqual(workMainBar.fillStyleWidth, '63%', 'primary chip bar fill uses the canonical inline 63% remaining value');
      assert(Math.abs(workMainBar.fillWidth / workMainBar.barClientWidth - 0.63) < 0.04, 'per-account chip bar fill reflects the canonical 63% remaining of the bar content width');
      const spentBar = chipBar.items.find((item) => item.name === 'Spent quota <[email hidden]>');
      assert(spentBar, 'real exhausted account stays visible in the status chip');
      assertEqual(spentBar.value, '0%', 'exhausted account keeps its exact visible 0% remaining value');
      assertEqual(spentBar.fillStyleWidth, '0%', 'exhausted account keeps its explicit zero remaining value');
      assertEqual(spentBar.barCount, 1, 'exhausted live account still renders its exclusive bar glyph');
      assertEqual(spentBar.glyphCount, 1, 'exhausted live account renders exactly one shape glyph');
      assert(Math.abs(spentBar.fillWidth) < 0.5, 'exhausted account bar has zero fill');
      await capture(page, session, 'wide-en-light-compare.png');

      const backup = accountCard(page, 'Backup');
      await backup.locator('button[aria-label^="Hide:"]').click();
      await waitUntil(async () => (await hiddenCount(page)) === 1, 'hidden account count reaches one');
      const hiddenPanel = main.locator('section[aria-label="Hidden accounts (1)"]');
      await hiddenPanel.waitFor({ state: 'visible' });
      const hiddenBackup = hiddenPanel.locator('.hermes-mam-account').filter({ has: page.locator('h4', { hasText: 'Backup' }) });
      assertEqual(await hiddenBackup.count(), 1, 'hidden panel contains the hidden Backup account');
      await hiddenBackup.locator('button[aria-label^="Show:"]').waitFor({ state: 'visible' });
      const summaryWithoutBackup = RICH_ACTIVE_SUMMARY_EN.replace('Acme: Ada Lovelace <[email hidden]> 63% remaining · Weekly; ', 'Acme: Work main 63% remaining · Weekly; ').replace('Acme: Backup 36% remaining · Weekly; ', '');
      const expectedAriaWithoutBackup = `Hermes MAM: ${summaryWithoutBackup}. Open display popover.`;
      await waitUntil(async () => {
        const snap = await chipDetails(page);
        return snap && snap.aria === expectedAriaWithoutBackup && !snap.text.includes('Backup');
      }, 'hidden account is removed from the status trigger summary and per-account chips');
      const hiddenChip = await chipDetails(page);
      assertNoProviderPrefixOrOverflow(hiddenChip, 'wide chip with hidden account');
      assertNotIncludes(hiddenChip.aria, 'Backup', 'hidden account label is absent from trigger aria');
      assertNotIncludes(hiddenChip.listText, 'Backup', 'hidden account label is absent from visible per-account chips');
      assertIncludes(hiddenChip.aria, 'Team shared ([email hidden]) limited', 'limited account stays in the multi-account summary');
      assert(hiddenChip.items.every((item) => !item.name.includes('Backup')), 'hidden account is not rendered as a per-account status chip');
      assertEqual((await control(page, 'getNavigations')).length, 0, 'display changes never navigate or change routing');

      await waitUntil(async () => {
        const raw = await page.evaluate(() => localStorage.getItem('hermes-mam.prefs.v1'));
        if (!raw) return false;
        try {
          const prefs = JSON.parse(raw);
          return prefs.version === 1 && prefs.shape === 'bar' && !('selected' in prefs)
            && Object.values(prefs.accounts).filter((row) => row.pinned === true).length === 2
            && Object.values(prefs.accounts).filter((row) => row.hidden === true).length === 1
            && Object.values(prefs.accounts).some((row) => row.alias === 'Work main');
        } catch { return false; }
      }, 'bounded prefs persisted under the single storage key without single-account selection');

      const stored = JSON.parse(await page.evaluate(() => localStorage.getItem('hermes-mam.prefs.v1')));
      assertEqual(stored.version, 1, 'prefs version');
      assertEqual('selected' in stored, false, 'single-account selection is not persisted');
      const accountKeys = Object.keys(stored.accounts);
      assertEqual(accountKeys.length, 3, 'three edited account rows persisted');
      for (const key of accountKeys) assertMatch(key, /^[a-f0-9]{64}$/, 'account key is a scoped SHA-256 hash');
      assertEqual(JSON.parse(await page.evaluate(() => JSON.stringify(Object.keys(localStorage)))).join(','), 'hermes-mam.prefs.v1', 'only one storage key');
      await assertPrivacy(page, 'after preference edits');

      await control(page, 'setTheme', 'dark');
      await waitUntil(async () => (await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark', 'dark theme applied');
      const darkBg = await main.locator('.hermes-mam-panel').first().evaluate((el) => getComputedStyle(el).backgroundColor);
      assert(darkBg !== lightBg, 'dark theme changes plugin panel colors');
      await capture(page, session, 'wide-en-dark-compare.png');

      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => !!window.__mamFixture, null, { timeout: 15000 });
      await waitForRouteData(page, 'Work main');
      await waitForText(page, '1,280');

      const adaAfter = accountCard(page, 'Work main');
      assertEqual(await adaAfter.count(), 1, 'alias persists after reload');
      assertEqual(await adaAfter.locator('input').count(), 0, 'reloaded card has no always-present alias input');
      await adaAfter.locator('button[aria-label^="Rename:"]').click();
      const reloadEditor = adaAfter.locator('.hermes-mam-alias-editor');
      await reloadEditor.waitFor({ state: 'visible' });
      assertEqual(await reloadEditor.locator('input').inputValue(), 'Work main', 'reopened rename editor prefills the persisted display name');
      await clickEditorButton(page, '.hermes-mam-page', 'Cancel');
      await reloadEditor.waitFor({ state: 'detached' });
      assertEqual((await adaAfter.locator('h4').innerText()).trim(), 'Work main', 'Cancel after reload keeps the persisted display name');
      const compareAfter = pageRoot(page).locator('section[aria-label="Compare accounts"]');
      await waitUntil(async () => {
        if ((await compareAfter.count()) !== 1) return false;
        const text = await compareAfter.innerText();
        return text.includes('Work main') && text.includes('Team shared') && text.includes('63% remaining') && text.includes('In comparison');
      }, 'selected comparison persists after reload');
      assertEqual(await pageRoot(page).locator('[data-mam-compare-hint]').count(), 0, 'comparison hint stays absent with two persisted selections');
      await waitUntil(async () => (await hiddenCount(page)) === 1, 'hidden account persists after reload');
      const shapeAfter = await shapeGroupStates(page, '.hermes-mam-page');
      assertEqual(shapeAfter[0].pressed[0], 'Bar', 'shape persists after reload');
      assert((await pageRoot(page).locator('.hermes-mam-bar').count()) > 0, 'bar visuals active after reload');
      const expectedAriaPersisted = `Hermes MAM: ${summaryWithoutBackup}. Open display popover.`;
      await waitUntil(async () => {
        const snap = await chipDetails(page);
        return snap && snap.aria === expectedAriaPersisted
          && snap.items.some((item) => item.name === 'Work main' && item.value === '63%')
          && snap.items.every((item) => item.state !== 'live' || item.barCount === 1)
          && !snap.text.includes('Backup')
          && !snap.aria.includes('Backup');
      }, 'status summary, hidden exclusion, alias and bar shape persist across reload');
      assertNoProviderPrefixOrOverflow(await chipDetails(page), 'persisted wide chip');
      await assertPrivacy(page, 'after reload');
      await assertAccessibleNames(page);
      await assertNoHorizontalOverflow(page, 'wide persisted route');
      await capture(page, session, 'wide-en-light-persisted.png');
    });
  });

  register('stored single-account selection is ignored without a load-time write and cleaned on the next edit', async (session) => {
    await withFixturePage(session, { viewport: { width: 1280, height: 900 } }, async ({ page }) => {
      await waitForRouteData(page);
      await waitForText(page, '1,280');
      const seeded = {
        version: 1,
        shape: 'percentage',
        selected: 'e'.repeat(64),
        accounts: { ['f'.repeat(64)]: { selected: true, hidden: false } },
      };
      await page.evaluate((value) => localStorage.setItem('hermes-mam.prefs.v1', JSON.stringify(value)), seeded);
      const rawSeeded = await page.evaluate(() => localStorage.getItem('hermes-mam.prefs.v1'));
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => !!window.__mamFixture, null, { timeout: 15000 });
      await waitForRouteData(page);
      await waitForText(page, '1,280');

      assertEqual(await page.evaluate(() => localStorage.getItem('hermes-mam.prefs.v1')), rawSeeded, 'loading ignores stored selected without rewriting plugin storage');
      assertEqual(await chipAria(page), RICH_ACTIVE_ARIA_EN, 'every active account remains in the status summary regardless of stored single-account selection');
      await assertPrivacy(page, 'seeded old selection ignored');

      await setShape(page, '.hermes-mam-page', 'Bar');
      await waitUntil(async () => {
        const raw = await page.evaluate(() => localStorage.getItem('hermes-mam.prefs.v1'));
        if (!raw) return false;
        try { return JSON.parse(raw).shape === 'bar'; } catch { return false; }
      }, 'user edit persists sanitized preferences');
      const stored = JSON.parse(await page.evaluate(() => localStorage.getItem('hermes-mam.prefs.v1')));
      assertEqual(stored.version, 1, 'sanitized prefs version');
      assertEqual(stored.shape, 'bar', 'next user edit saves the selected shape');
      assertEqual('selected' in stored, false, 'stored single-account selection is removed on the next user edit');
      assertEqual(Object.keys(stored.accounts).length, 0, 'selection-only invalid account rows are dropped by sanitization');
      assertEqual(JSON.parse(await page.evaluate(() => JSON.stringify(Object.keys(localStorage)))).join(','), 'hermes-mam.prefs.v1', 'only one storage key after the edit');
    });
  });

  register('wide KO/EN light/dark: localized copy, dynamic strings and theme', async (session) => {
    await withFixturePage(session, { viewport: { width: 1280, height: 900 } }, async ({ page }) => {
      await waitForRouteData(page);
      await waitForText(page, '1,280');
      const main = pageRoot(page);
      const lightBg = await main.locator('.hermes-mam-panel').first().evaluate((el) => getComputedStyle(el).backgroundColor);

      await page.getByTestId('locale-select').selectOption('ko');
      await waitForText(page, '워크스페이스 표시 초점');
      await waitForText(page, '현재 공급자:');
      const mainText = await main.innerText();
      assertIncludes(mainText, '표시 방식');
      assertIncludes(mainText, '현재 대화');
      assertIncludes(mainText, '이 기기에서 읽은 시각:');
      assertIncludes(mainText, '마지막 확인값 (실시간 아님)');
      assertIncludes(mainText, '63% 남음', 'Korean window values label remaining allowance');
      assertIncludes(mainText, '0% 남음', 'Korean exhausted account is labeled 0% remaining');
      assertIncludes(mainText, '<1% 남음', 'Korean tiny positive remaining stays explicit');
      assertNotIncludes(mainText, '사용률', 'Korean quota copy no longer uses used-utilization percentages');
      assertNotIncludes(mainText, '(라우팅)', 'Korean technical routing copy is removed');
      assertNotIncludes(mainText, 'session.usage', 'Korean UI omits technical RPC labels');
      assertNotIncludes(mainText, '{');
      assertIncludes(mainText, '비교에 추가', 'Korean page controls label comparison selection');
      assertNotIncludes(mainText, '고정 계정 비교', 'old Korean pinned comparison copy is absent');
      assertEqual(await main.locator('input').count(), 0, 'KO route page has no always-present alias inputs');
      const chipKo = await chipAria(page);
      assertEqual(chipKo, RICH_ACTIVE_ARIA_KO, 'Korean status summary covers every active account with remaining allowance or state');
      assertIncludes(chipKo, '표시 팝오버 열기');
      assertNotIncludes(chipKo, '{summary}');
      const koStatus = await chipDetails(page);
      assertNoProviderPrefixOrOverflow(koStatus, 'wide KO chip');
      assertNotIncludes(koStatus.text, 'MAM', 'wide KO visible chip omits the MAM brand');
      assertNotIncludes(koStatus.text, '남음', 'wide KO visible chip shows numeric status without the Korean remaining label');
      await assertPrivacy(page, 'KO light route');
      await assertAccessibleNames(page);
      await capture(page, session, 'wide-ko-light-route.png');

      const koSpentCard = accountCard(page, 'Spent quota <[email hidden]>');
      const koAdd = koSpentCard.locator('button[aria-label^="비교에 추가:"]');
      assertEqual((await koAdd.textContent()).trim(), '비교에 추가', 'Korean account control uses 비교에 추가 copy');
      await koAdd.click();
      await waitUntil(async () => (await koSpentCard.locator('button[aria-label^="비교에서 제외:"]').count()) === 1, 'Korean first comparison selection toggles to 제외 copy');
      const koRemove = koSpentCard.locator('button[aria-label^="비교에서 제외:"]');
      assertEqual((await koRemove.textContent()).trim(), '비교에서 제외', 'Korean remove-from-comparison copy');
      assertEqual(await koRemove.getAttribute('aria-pressed'), 'true', 'Korean comparison selection reports pressed');
      assertIncludes(await koSpentCard.innerText(), '비교 선택됨', 'Korean selected badge uses 비교 선택됨');
      await waitUntil(async () => (await main.locator('[data-mam-compare-hint]').count()) === 1, 'one Korean comparison hint renders after first selection');
      assertIncludes(await main.locator('[data-mam-compare-hint]').innerText(), COMPARE_HINT_KO, 'Korean comparison hint asks for one more visible account');
      assertEqual((await main.innerText()).split(COMPARE_HINT_KO).length - 1, 1, 'Korean comparison hint renders once, not on every card');
      assertEqual(await main.locator('section[aria-label="계정 비교"]').count(), 0, 'Korean Compare accounts heading stays hidden with one selection');
      await koRemove.click();
      await waitUntil(async () => (await koSpentCard.locator('button[aria-label^="비교에 추가:"]').count()) === 1, 'Korean comparison selection clears');
      await waitUntil(async () => (await main.locator('[data-mam-compare-hint]').count()) === 0, 'Korean comparison hint disappears when nothing is selected');

      const adaKo = accountCard(page, 'Ada Lovelace');
      await adaKo.locator('button[aria-label^="숨기기:"]').click();
      await waitUntil(async () => (await hiddenCount(page)) === 1, 'KO hide count reaches one');
      const koHiddenHeading = main.locator('section[aria-label="숨긴 계정 (1)"] h3').first();
      await koHiddenHeading.waitFor({ state: 'visible' });
      assertIncludes(await koHiddenHeading.innerText(), '숨긴 계정 (1)', 'Korean hidden accounts heading');
      await waitUntil(async () => {
        const label = await chipAria(page);
        return !label.includes('Ada Lovelace') && label.includes('Team shared ([email hidden]) 제한됨');
      }, 'hidden account label leaves the Korean status trigger');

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
      assertNotIncludes(popText, '고정 계정 비교', 'old Korean pinned comparison copy is absent');
      assertNotIncludes(popText, '계정 비교', 'Korean compact compare is omitted with zero selected accounts');
      assertNotIncludes(popText, COMPARE_HINT_KO, 'Korean comparison hint is omitted with zero selected accounts');
      assertNotIncludes(popText, '(라우팅)');
      assertNotIncludes(popText, 'session.usage');
      assertIncludes(popText, '숨김');
      assertNotIncludes(popText, '%%');
      assertNotIncludes(popText, '{');
      const koSections = await popoverSectionLabels(page);
      assertEqual(koSections[0], '현재 대화', 'Korean compact focused chat is the first popover section');
      assertEqual(koSections[1], '계정', 'Korean account summaries follow chat counters');
      assertEqual(koSections[2], '계정 설정', 'Korean account controls follow summaries');
      const koRows = await popoverSummaryRows(page);
      assertEqual(koRows.length, RICH_ACTIVE_COUNT - 1, 'Korean summaries list every visible active account and exclude the hidden one');
      assert(koRows.every((row) => !row.text.includes('Ada Lovelace')), 'hidden account is excluded from Korean account summaries');
      assert(koRows.some((row) => row.name === 'Spent quota <[email hidden]>' && row.value.includes('0% 남음')));
      assert(koRows.some((row) => row.name === 'Tiny margin <[email hidden]>' && row.value.includes('<1% 남음')));
      await assertPopoverGeometry(page, 'wide KO popover');
      const koControls = await popoverControlRows(page);
      assertEqual(koControls.length, RICH_ACTIVE_COUNT, 'Korean controls cover every active account including the hidden one');
      assert(koControls.every((row) => !row.hasAliasInput && !row.hasAliasEditor && row.rename && row.compare), 'Korean controls expose inline Rename and comparison actions with no always-present alias input');
      assert(koControls.every((row) => row.buttons.some((button) => button.text === '이름 변경')
        && row.buttons.some((button) => button.text === '비교에 추가')
        && row.buttons.some((button) => button.text === '숨기기' || button.text === '표시')), 'Korean control rows use localized 이름 변경, 비교에 추가 and hide/show copy');
      const koHiddenRow = koControls.find((row) => row.text.includes('Ada Lovelace'));
      assert(koHiddenRow, 'hidden account still has a control row in the Korean popover');
      assert(koHiddenRow.show && !koHiddenRow.hide, 'hidden Korean account is restorable via its Show control');
      assertEqual(await pop.locator('button[aria-label^="표시:"]').count(), 1, 'hidden account is restorable in Korean popover');

      const rawKoBeforeRename = await page.evaluate(() => localStorage.getItem('hermes-mam.prefs.v1'));
      const koSpentRow = pop.locator('.hermes-mam-control-row').filter({ hasText: 'Spent quota <[email hidden]>' }).first();
      await koSpentRow.locator('button[aria-label^="이름 변경:"]').click();
      const koEditor = pop.locator('.hermes-mam-alias-editor').first();
      await koEditor.waitFor({ state: 'visible' });
      await waitUntil(async () => {
        const info = await aliasEditorInfo(page, '.hermes-mam-pop');
        return info.focused && info.selectedAll && info.value === 'Spent quota <[email hidden]>';
      }, 'Korean popover rename editor opens focused with the current display name selected');
      const koEditInfo = await aliasEditorInfo(page, '.hermes-mam-pop');
      assertEqual(koEditInfo.label, '표시 이름', 'Korean rename editor uses 표시 이름 label');
      assertEqual(koEditInfo.helper, KO_RENAME_HELPER, 'Korean rename editor explains the local-only display name');
      const koEditButtons = koEditInfo.buttons.map((button) => button.text);
      assert(koEditButtons.includes('저장') && koEditButtons.includes('취소'), 'Korean editor exposes 저장 and 취소 actions');
      assert(!koEditButtons.includes('기본값'), 'Korean editor hides 기본값 without a custom alias');
      assert(koEditInfo.helperFits && koEditInfo.inputFits && koEditInfo.buttonsInsideEditor, 'Korean rename editor stays within the popover layout');
      const koCancelInput = koEditor.locator('input');
      await koCancelInput.fill('취소 초안');
      await waitUntil(async () => (await koCancelInput.inputValue()) === '취소 초안', 'Korean draft accepts text before Cancel');
      await clickEditorButton(page, '.hermes-mam-pop', '취소');
      await koEditor.waitFor({ state: 'detached', timeout: 5000 });
      assert(await pop.isVisible(), 'Korean 취소 keeps the popover open');
      await waitUntil(async () => koSpentRow.locator('button[aria-label^="이름 변경:"]').evaluate((el) => document.activeElement === el), 'focus returns to 이름 변경 after Korean Cancel');
      assertEqual(await page.evaluate(() => localStorage.getItem('hermes-mam.prefs.v1')), rawKoBeforeRename, 'Korean 취소 discards the draft without writing preferences');
      assertEqual((await accountCard(page, 'Spent quota <[email hidden]>').locator('h4').innerText()).trim(), 'Spent quota <[email hidden]>', 'Korean 취소 keeps the page display name unchanged');

      await koSpentRow.locator('button[aria-label^="이름 변경:"]').click();
      await koEditor.waitFor({ state: 'visible' });
      const koSaveInput = koEditor.locator('input');
      await koSaveInput.fill('한국  이름');
      await waitUntil(async () => (await koSaveInput.inputValue()) === '한국  이름', 'Korean draft preserves internal spaces while typing');
      assertEqual(await page.evaluate(() => localStorage.getItem('hermes-mam.prefs.v1')), rawKoBeforeRename, 'Korean 저장 has not written before activation');
      await clickEditorButton(page, '.hermes-mam-pop', '저장');
      await koEditor.waitFor({ state: 'detached', timeout: 5000 });
      assert(await pop.isVisible(), 'Korean 저장 keeps the popover open');
      const koRenamedCard = accountCard(page, '한국 이름');
      await waitUntil(async () => (await koRenamedCard.count()) === 1 && (await koRenamedCard.locator('h4').innerText()).trim() === '한국 이름', 'Korean popover Save updates the page account heading with sanitized single spaces');
      await waitUntil(async () => (await chipAria(page)).includes('Acme: 한국 이름 0% 남음 · Daily'), 'Korean popover Save updates the status summary');
      await waitUntil(async () => (await popoverSummaryRows(page)).some((row) => row.name === '한국 이름' && row.value.includes('0% 남음')), 'Korean popover Save updates the account summary row');
      const koRenamedRow = pop.locator('.hermes-mam-control-row').filter({ hasText: '한국 이름' }).first();
      await waitUntil(async () => (await koRenamedRow.count()) === 1, 'Korean popover Save updates its control row identity');
      await waitUntil(async () => koRenamedRow.locator('button[aria-label^="이름 변경:"]').evaluate((el) => document.activeElement === el), 'focus returns to 이름 변경 after Korean Save');

      await koRenamedRow.locator('button[aria-label^="이름 변경:"]').click();
      await koEditor.waitFor({ state: 'visible' });
      const koResetInfo = await aliasEditorInfo(page, '.hermes-mam-pop');
      assertEqual(koResetInfo.value, '한국 이름', 'Korean reopened editor prefills the saved custom display name');
      assert(koResetInfo.buttons.some((button) => button.text === '기본값'), 'Korean editor offers 기본값 Reset for a custom alias');
      await clickEditorButton(page, '.hermes-mam-pop', '기본값');
      await koEditor.waitFor({ state: 'detached', timeout: 5000 });
      assert(await pop.isVisible(), 'Korean 기본값 keeps the popover open');
      const koRestoredCard = accountCard(page, 'Spent quota <[email hidden]>');
      await waitUntil(async () => (await koRestoredCard.count()) === 1 && (await koRestoredCard.locator('h4').innerText()).trim() === 'Spent quota <[email hidden]>', 'Korean Reset restores the original account label on the page');
      await waitUntil(async () => (await chipAria(page)).includes('Acme: Spent quota <[email hidden]> 0% 남음 · Daily'), 'Korean Reset restores the original status summary label');
      await waitUntil(async () => (await popoverSummaryRows(page)).some((row) => row.name === 'Spent quota <[email hidden]>' && row.value.includes('0% 남음')), 'Korean Reset restores the original popover summary label');
      await waitUntil(async () => koSpentRow.locator('button[aria-label^="이름 변경:"]').evaluate((el) => document.activeElement === el), 'focus returns to 이름 변경 after Korean Reset');
      await waitUntil(async () => {
        const raw = await page.evaluate(() => localStorage.getItem('hermes-mam.prefs.v1'));
        if (!raw) return false;
        return !Object.values(JSON.parse(raw).accounts).some((row) => row.alias === '한국 이름');
      }, 'Korean Reset clears the custom alias from persisted preferences');

      await assertPrivacy(page, 'KO popover');
      await assertAccessibleNames(page);

      await control(page, 'setTheme', 'dark');
      await waitUntil(async () => (await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark', 'KO dark theme');
      const popoverBg = await pop.evaluate((el) => getComputedStyle(el).backgroundColor);
      await capture(page, session, 'wide-ko-dark-popover.png');
      await closePopover(page);
      const darkBg = await main.locator('.hermes-mam-panel').first().evaluate((el) => getComputedStyle(el).backgroundColor);
      assert(darkBg !== lightBg, 'dark theme panel color differs from light');
      assert(popoverBg === darkBg || popoverBg !== lightBg, 'dark popover uses dark background');
      await capture(page, session, 'wide-ko-dark-route.png');

      await page.getByTestId('locale-select').selectOption('en');
      await control(page, 'setTheme', 'light');
      await waitForText(page, 'Workspace display focus');
      await waitUntil(async () => (await page.evaluate(() => document.documentElement.dataset.theme)) === 'light', 'light theme restored');
      const enText = await main.innerText();
      assertIncludes(enText, 'Display style');
      assertNotIncludes(enText, '표시 방식');
      await assertPrivacy(page, 'EN restored');
    });
  });
}

import { capture, withFixturePage } from '../browser.mjs';
import {
  accountCard, assert, assertAccessibleNames, assertEqual, assertIncludes, assertMatch,
  assertNoHorizontalOverflow, assertNoProviderPrefixOrOverflow, assertNotIncludes, assertPrivacy,
  chipAria, chipDetails, closePopover, control, hiddenCount, openPopover, pageRoot, popover,
  popoverControlRows, popoverSectionLabels, popoverSummaryRows, refreshRoute, sleep, waitForIdle,
  waitForRouteData, waitForText, waitUntil, RICH_ACTIVE_ARIA_EN,
} from './helpers.mjs';

function scopedAccountCard(page, workspaceLabel, name) {
  return accountCard(page, name, `.hermes-mam-page section[aria-label=${JSON.stringify(workspaceLabel)}]`);
}

const VIEWPORT = { width: 1280, height: 900 };

export function registerStateTests(register) {
  register('offline gateway pauses reads, preserves privacy and recovers', async (session) => {
    await withFixturePage(session, { viewport: VIEWPORT }, async ({ page }) => {
      await waitForRouteData(page);
      await waitForText(page, '1,280');
      await waitForIdle(page);
      const main = pageRoot(page);

      await control(page, 'clearCalls');
      await control(page, 'setGateway', 'closed');
      await waitForText(page, 'The host gateway is not open. Readings are paused and no polling runs.');
      await waitUntil(async () => (await chipAria(page)).includes('Offline'), 'chip reports offline');
      const offlineChip = await chipDetails(page);
      assertNoProviderPrefixOrOverflow(offlineChip, 'offline chip');
      assertEqual(offlineChip.items.length, 0, 'offline chip renders no account prefix items');
      const mainText = await main.innerText();
      assertIncludes(mainText, 'Offline', 'route shows the offline heading');
      assertNotIncludes(mainText, 'Ada Lovelace', 'offline route hides cached account readings');
      assertNotIncludes(mainText, '63%', 'offline route does not show a cached remaining percent as live');
      assertEqual(await main.locator('section[aria-label="Focused chat"]').count(), 0, 'focused chat is not mounted offline');
      await sleep(250);
      assertEqual((await control(page, 'getCalls')).length, 0, 'no host RPC runs while the gateway is closed');

      await openPopover(page);
      const pop = popover(page);
      await waitUntil(async () => (await pop.innerText()).includes('Offline'), 'popover shows offline state');
      const popText = await pop.innerText();
      assertIncludes(popText, 'The host gateway is not open. Readings are paused and no polling runs.');
      assertNotIncludes(popText, 'Read error', 'offline is distinct from a read error');
      await assertNoHorizontalOverflow(page, 'offline popover', { includePopover: true });
      await assertAccessibleNames(page);
      await assertPrivacy(page, 'offline');
      await capture(page, session, 'state-offline-popover.png');
      await closePopover(page);

      await control(page, 'setGateway', 'open');
      await waitForRouteData(page);
      await waitForText(page, '1,280');
      await waitUntil(async () => (await chipAria(page)) === RICH_ACTIVE_ARIA_EN, 'chip returns to the exact sanitized remaining summary for every active account after reconnect');
      assertIncludes(await chipAria(page), 'Ada Lovelace <[email hidden]> 63% remaining · Weekly', 'reconnected chip restores the tightest remaining window');
      assertIncludes(await chipAria(page), 'Spent quota <[email hidden]> 0% remaining · Daily', 'reconnected chip restores multiple account entries');
      assertNotIncludes(await chipAria(page), '%%', 'reconnected chip does not double the percent sign');
      await waitForIdle(page);
      await assertNoHorizontalOverflow(page, 'online recovery');
      await assertPrivacy(page, 'after offline recovery');
    });
  });

  register('stale readings and independently scoped accounts', async (session) => {
    await withFixturePage(session, { viewport: VIEWPORT }, async ({ page }) => {
      await waitForRouteData(page);
      await waitForText(page, '1,280');
      await waitForIdle(page);

      await control(page, 'setScenario', 'stale');
      await refreshRoute(page);
      await waitForText(page, 'Stale Provider');
      await waitForText(page, 'Reset time has passed. Refresh for a current reading.');
      const staleAria = 'Hermes MAM: Stale: Stale Account stale. Open display popover.';
      await waitUntil(async () => (await chipAria(page)) === staleAria, 'chip reports the exact stale summary');
      await waitForIdle(page);

      const main = pageRoot(page);
      const mainText = await main.innerText();
      assertIncludes(mainText, 'Expired window');
      assertIncludes(mainText, 'No value window');
      assertIncludes(mainText, 'Not reported');
      assertNotIncludes(mainText, '71%', 'expired window percent is never shown as live');
      assertNotIncludes(await chipAria(page), '71%', 'stale chip omits the expired percent');
      assertNotIncludes(await chipAria(page), '%%', 'stale chip does not double the percent sign');
      const staleChip = await chipDetails(page);
      assertNoProviderPrefixOrOverflow(staleChip, 'stale chip');
      assertEqual(staleChip.items.length, 1, 'stale active account renders one textual status item');
      assertEqual(staleChip.items[0].name, 'Stale Account');
      assertEqual(staleChip.items[0].provider, '', 'stale status item omits the visible provider prefix');
      assertEqual(staleChip.items[0].providerCount, 0, 'stale status item renders no provider prefix node');
      assertEqual(staleChip.items[0].dataProvider, 'Stale', 'stale status item keeps concise provider metadata');
      assertEqual(staleChip.items[0].textContent, 'Stale AccountStale', 'stale status item shows only the account name and state');
      assertEqual(staleChip.items[0].state, 'stale');
      assertEqual(staleChip.items[0].value, 'Stale');
      assertEqual(staleChip.glyphCount, 0, 'stale chip renders no glyph');
      assertEqual(staleChip.barCount, 0, 'stale chip renders no bar gauge');
      assertEqual(staleChip.ringCount, 0, 'stale chip renders no ring gauge');

      const workCard = scopedAccountCard(page, 'work', 'Stale Account');
      await workCard.locator('button[aria-label^="Hide:"]').click();
      await waitUntil(async () => (await hiddenCount(page)) === 1, 'one scoped stale account hidden');
      const allHiddenAria = 'Hermes MAM: All hidden. Open display popover.';
      await waitUntil(async () => (await chipAria(page)) === allHiddenAria, 'hiding the sole active work account reports all hidden on the chip');
      const hiddenSection = main.locator('section[aria-label="Hidden accounts (1)"]');
      await hiddenSection.waitFor({ state: 'visible' });
      assertIncludes(await hiddenSection.innerText(), 'work · Stale Provider', 'hidden panel ties the account to its exact workspace scope');

      const visibleStale = main.locator('.hermes-mam-account')
        .filter({ has: page.locator('h4', { hasText: 'Stale Account' }) })
        .filter({ hasNot: page.locator('button[aria-label^="Show:"]') });
      assertEqual(await visibleStale.count(), 2, 'hiding one scoped stale account leaves the other workspace accounts visible');
      assertEqual(await scopedAccountCard(page, 'work', 'Stale Account').locator('button[aria-label^="Hide:"]').count(), 0, 'work scope no longer shows its stale account');
      for (const label of ['personal', '[email hidden]']) {
        assertEqual(await scopedAccountCard(page, label, 'Stale Account').locator('button[aria-label^="Hide:"]').count(), 1, `${label} keeps its own stale account visible`);
      }

      await waitUntil(async () => {
        const raw = await page.evaluate(() => localStorage.getItem('hermes-mam.prefs.v1'));
        if (!raw) return false;
        const prefs = JSON.parse(raw);
        return Object.values(prefs.accounts).filter((row) => row.hidden === true).length === 1;
      }, 'one scoped hidden preference persisted');
      const stored = JSON.parse(await page.evaluate(() => localStorage.getItem('hermes-mam.prefs.v1')));
      const hiddenKeys = Object.keys(stored.accounts).filter((key) => stored.accounts[key].hidden === true);
      assertEqual(hiddenKeys.length, 1, 'hidden prefs contain only the chosen scoped account');
      assertMatch(hiddenKeys[0], /^[a-f0-9]{64}$/, 'hidden account key is a scoped SHA-256 hash');

      await openPopover(page);
      const pop = popover(page);
      await waitUntil(async () => (await pop.innerText()).includes('MAM display'), 'stale popover opens');
      await waitUntil(async () => (await pop.innerText()).includes('Every account is hidden.'), 'stale popover explains all-hidden active work state');
      const stalePopText = await pop.innerText();
      assertNotIncludes(stalePopText, '71%', 'stale popover does not show the expired percent');
      assertNotIncludes(stalePopText, 'Hidden accounts', 'stale popover uses Account controls instead of a duplicate Hidden accounts section');
      const sections = await popoverSectionLabels(page);
      assert(sections.includes('Accounts') && sections.includes('Account controls'), `stale popover exposes Accounts and Account controls (${sections.join(', ')})`);
      assertEqual((await popoverSummaryRows(page)).length, 0, 'all-hidden active work summary has no rows');
      const controlRows = await popoverControlRows(page);
      assertEqual(controlRows.length, 1, 'active work stale account has one control row');
      assertIncludes(controlRows[0].text, 'Stale Account');
      assertIncludes(controlRows[0].text, 'Stale Provider · work · Hidden');
      assert(controlRows[0].show, 'hidden stale account control offers Show');
      assert(!controlRows[0].hide, 'hidden stale account control does not offer Hide');
      assert(controlRows[0].rename && controlRows[0].compare, 'hidden stale account control keeps Rename and comparison actions');
      assert(!controlRows[0].hasAliasInput && !controlRows[0].hasAliasEditor, 'stale control has no always-present alias input');
      const showLabels = await pop.locator('button[aria-label^="Show:"]').evaluateAll((buttons) => buttons.map((b) => b.getAttribute('aria-label') || ''));
      assertEqual(showLabels.length, 1, 'one unique restore action for the hidden stale account');
      await assertNoHorizontalOverflow(page, 'stale popover', { includePopover: true });
      await assertAccessibleNames(page);
      await assertPrivacy(page, 'stale');
      await capture(page, session, 'state-stale-popover.png');

      await pop.locator('button[aria-label^="Show:"]').click();
      await waitUntil(async () => {
        const rows = await popoverSummaryRows(page);
        return rows.length === 1 && rows[0].name === 'Stale Account' && rows[0].value.trim() === 'Stale';
      }, 'restored stale account returns to summary rows as non-live state');
      await waitUntil(async () => {
        const rows = await popoverControlRows(page);
        return rows.length === 1 && rows[0].hide && !rows[0].show;
      }, 'restore action switches to Hide for the visible stale account');
      assertNotIncludes(await pop.innerText(), 'Every account is hidden.', 'all-hidden note disappears after restore');
      assertNotIncludes(await pop.innerText(), '71%', 'restored stale popover still omits the expired percent');
      await closePopover(page);
      await waitUntil(async () => (await chipAria(page)) === staleAria, 'chip returns to the stale summary after restore');
      const restoredChip = await chipDetails(page);
      assertEqual(restoredChip.items.length, 1);
      assertEqual(restoredChip.items[0].state, 'stale');
      assertEqual(restoredChip.glyphCount, 0, 'restored stale chip has no live gauge');
      assertEqual(await hiddenCount(page), 0, 'hidden panel disappears after restoring the sole work account');
      const restoredWorkCard = scopedAccountCard(page, 'work', 'Stale Account');
      assertEqual(await restoredWorkCard.locator('.hermes-mam-bar').count(), 0, 'restored stale work row has no bar gauge');
      assertEqual(await restoredWorkCard.locator('.hermes-mam-ring').count(), 0, 'restored stale work row has no ring gauge');
      assertEqual(await restoredWorkCard.locator('.hermes-mam-pct').count(), 0, 'restored stale work row has no percent text');
    });
  });

  register('unknown account state is explicit and never shown as live', async (session) => {
    await withFixturePage(session, { viewport: VIEWPORT }, async ({ page }) => {
      await waitForRouteData(page);
      await waitForText(page, '1,280');
      await waitForIdle(page);

      await control(page, 'setScenario', 'unknown');
      await refreshRoute(page);
      await waitForText(page, 'Unknown Provider');
      await waitForText(page, 'The provider did not report a usable account state.');
      const unknownAria = 'Hermes MAM: Unknown: Unknown Account unknown. Open display popover.';
      await waitUntil(async () => (await chipAria(page)) === unknownAria, 'chip reports the exact unknown summary');
      await waitForIdle(page);

      const main = pageRoot(page);
      const mainText = await main.innerText();
      assertNotIncludes(mainText, '55%', 'unknown account window is not shown as live');
      assertNotIncludes(mainText, 'Should not be shown live', 'unknown account windows are not listed');
      assertNotIncludes(await chipAria(page), '%%', 'unknown chip does not double the percent sign');
      assertNotIncludes(await chipAria(page), '55%', 'unknown chip omits the unreported live percent');
      const unknownChip = await chipDetails(page);
      assertNoProviderPrefixOrOverflow(unknownChip, 'unknown chip');
      assertEqual(unknownChip.items.length, 1, 'unknown active account renders one textual status item');
      assertEqual(unknownChip.items[0].name, 'Unknown Account');
      assertEqual(unknownChip.items[0].provider, '', 'unknown status item omits the visible provider prefix');
      assertEqual(unknownChip.items[0].providerCount, 0, 'unknown status item renders no provider prefix node');
      assertEqual(unknownChip.items[0].dataProvider, 'Unknown', 'unknown status item keeps concise provider metadata');
      assertEqual(unknownChip.items[0].textContent, 'Unknown AccountUnknown', 'unknown status item shows only the account name and state');
      assertEqual(unknownChip.items[0].state, 'unknown');
      assertEqual(unknownChip.items[0].value, 'Unknown');
      assertEqual(unknownChip.glyphCount, 0, 'unknown chip renders no glyph');
      assertEqual(unknownChip.barCount, 0, 'unknown chip renders no bar gauge');
      assertEqual(unknownChip.ringCount, 0, 'unknown chip renders no ring gauge');
      for (const label of ['work', 'personal', '[email hidden]']) {
        const card = scopedAccountCard(page, label, 'Unknown Account');
        assertEqual(await card.count(), 1, `unknown account renders in workspace ${label}`);
        assertIncludes(await card.innerText(), 'Unknown');
      }
      assertEqual(await main.locator('.hermes-mam-account').filter({ has: page.locator('h4', { hasText: 'Unknown Account' }) }).count(), 3, 'three independently scoped unknown accounts render');

      await openPopover(page);
      const pop = popover(page);
      await waitUntil(async () => (await pop.innerText()).includes('MAM display'), 'unknown popover opens');
      await waitUntil(async () => (await popoverSummaryRows(page)).length === 1, 'unknown account summary row renders in the popover');
      const unknownRows = await popoverSummaryRows(page);
      assertEqual(unknownRows[0].name, 'Unknown Account', 'unknown summary row title is split from its state');
      assertIncludes(unknownRows[0].text, 'Unknown Provider · work', 'unknown summary row keeps exact provider and workspace scope');
      assertEqual(unknownRows[0].value.trim(), 'Unknown', 'unknown summary row renders the explicit non-live state');
      const unknownControls = await popoverControlRows(page);
      assertEqual(unknownControls.length, 1, 'active work unknown account has one control row');
      assertIncludes(unknownControls[0].text, 'Unknown Account');
      assert(unknownControls[0].rename && unknownControls[0].compare && unknownControls[0].hide, 'unknown account control exposes Rename, comparison and Hide actions');
      assert(!unknownControls[0].hasAliasInput && !unknownControls[0].hasAliasEditor, 'unknown control has no always-present alias input');
      const popText = await pop.innerText();
      assertNotIncludes(popText, '55%', 'unknown popover does not show a live percent');
      assertNotIncludes(popText, 'Should not be shown live', 'unknown popover does not list unreported windows');
      await assertNoHorizontalOverflow(page, 'unknown popover', { includePopover: true });
      await assertAccessibleNames(page);
      await assertPrivacy(page, 'unknown');
      await capture(page, session, 'state-unknown-popover.png');
      await closePopover(page);
    });
  });

  register('auth unavailable offers explicit Connections handoff and host errors stay explicit', async (session) => {
    await withFixturePage(session, { viewport: VIEWPORT }, async ({ page }) => {
      await waitForRouteData(page);
      await waitForText(page, '1,280');
      await waitForIdle(page);

      const beta = scopedAccountCard(page, 'work', 'Beta account');
      await beta.waitFor({ state: 'visible' });
      const betaText = await beta.innerText();
      assertIncludes(betaText, 'Beta Labs');
      assertIncludes(betaText, 'Authentication unavailable');
      assertIncludes(betaText, 'Reconnect this account in Hermes Connections. MAM cannot start sign-in.');
      const openConnections = beta.getByRole('button', { name: 'Open Connections', exact: true });
      assertEqual(await openConnections.count(), 1, 'auth-unavailable card offers explicit Connections handoff');
      assertEqual((await control(page, 'getNavigations')).length, 0, 'auth-unavailable state does not navigate automatically');
      await assertAccessibleNames(page);
      await assertPrivacy(page, 'auth unavailable');

      await control(page, 'clearCalls');
      await openConnections.click();
      const stub = page.getByTestId('connections-stub');
      await stub.waitFor({ state: 'visible' });
      assertIncludes(await stub.innerText(), 'Connections (fixture)');
      await waitUntil(async () => (await control(page, 'getNavigations')).join(',') === '/connections', 'explicit handoff navigates to Connections');
      await sleep(200);
      assertEqual((await control(page, 'getCalls')).length, 0, 'Connections handoff makes no host RPC calls');
      await capture(page, session, 'state-connections-handoff.png');

      await stub.getByRole('button', { name: 'Back to MAM', exact: true }).click();
      await waitForRouteData(page);
      await waitUntil(async () => (await control(page, 'getNavigations')).join(',') === '/connections,/hermes-mam', 'explicit return to MAM');
      await waitForText(page, '1,280');
      await waitForIdle(page);

      await control(page, 'setScenario', 'error');
      await control(page, 'clearCalls');
      await refreshRoute(page);
      await waitForText(page, 'Read error');
      await waitForText(page, 'The host did not return a usable reading. No cached number is shown as live.');
      await waitUntil(async () => (await chipAria(page)) === 'Hermes MAM: Read error. Open display popover.', 'chip reports the exact read error summary');
      await waitForIdle(page);

      const errorText = await pageRoot(page).innerText();
      assertNotIncludes(errorText, '63%', 'read error does not show a cached remaining percent');
      assertNotIncludes(errorText, 'Ada Lovelace', 'read error replaces stale route cards');
      assertNotIncludes(await chipAria(page), '63%', 'read-error chip does not show a cached remaining percent');
      assertNotIncludes(await chipAria(page), 'remaining', 'read-error chip does not claim a remaining allowance');
      assertEqual((await control(page, 'getNavigations')).join(','), '/connections,/hermes-mam', 'host read error does not navigate automatically');
      const rpcCalls = (await control(page, 'getCalls')).filter((call) => !(call.via === 'profileRoutes' && call.method === 'profileRoutes'));
      assert(rpcCalls.length >= 1, 'error state attempted at least one RPC');
      assert(rpcCalls.every((call) => call.via === 'profile' && (call.method === 'model.options' || call.method === 'session.usage')), 'error-state calls remain allowlisted exact-profile RPCs');
      await assertNoHorizontalOverflow(page, 'error route');
      await assertPrivacy(page, 'error state');
      await assertAccessibleNames(page);
      await capture(page, session, 'state-error.png');
    });
  });
}

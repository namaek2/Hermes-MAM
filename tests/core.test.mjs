import test from 'node:test';
import assert from 'node:assert/strict';
import './register.mjs';

const mod = await import('../desktop/plugin.js');
const plugin = mod.default;
const m = mod.__internals;

const SCOPE = { connectionId: 'c1', profile: 'work' };
const T0 = Date.parse('2026-06-01T10:00:00.000Z');
const FUTURE = '2026-06-01T12:00:00.000Z';
const PAST = '2026-06-01T09:00:00.000Z';

function win(label, used_percent, extra = {}) {
  return { label, used_percent, scope: 'account', resets_at: FUTURE, ...extra };
}
function model(providers, extra = {}) {
  return { providers, provider: extra.provider ?? null, model: extra.model ?? null };
}
function provider(extra = {}) {
  return { slug: 'acme', name: 'Acme', authenticated: true, is_current: true, ...extra };
}

test('default export is the valid namespaced descriptor with a register function', () => {
  assert.equal(plugin.id, 'hermes-mam');
  assert.equal(plugin.name, 'Hermes MAM (Multi-Account Manager)');
  assert.equal(plugin.defaultEnabled, false);
  assert.equal(typeof plugin.register, 'function');
});

test('single-profile (unset/null accounts) uses provider windows; [] has no account rows', async () => {
  const raw = model([
    provider({ usage: { windows: [win('Five hour', 42, { scope: 'model' })] } }),
    provider({ slug: 'pool', name: 'Pool', is_current: false, usage: { accounts: [], windows: [win('Leaked aggregate', 99)] } }),
  ]);
  const out = await m.normalizeProviders(raw, SCOPE, T0);
  const single = out.providers.find((p) => p.slug === 'acme');
  const pool = out.providers.find((p) => p.slug === 'pool');
  assert.equal(single.accountMode, 'single');
  assert.equal(single.accounts.length, 1);
  assert.equal(single.accounts[0].windows[0].usedPercent, 42);
  assert.equal(single.accounts[0].windows[0].scope, 'model');
  assert.equal(pool.accountMode, 'none');
  assert.equal(pool.accounts.length, 0);
  assert.ok(!JSON.stringify(pool).includes('Leaked aggregate'));
});

test('pool accounts keep order, do not merge, and preserve zero versus missing', async () => {
  const raw = model([provider({
    usage: {
      accounts: [
        { id: 'a1', label: 'first@example.com', state: 'ready', windows: [win('W', 0), win('M', null)] },
        { id: 'a2', label: 'second', state: 'limited', windows: [win('W', 100)] },
      ],
      windows: [win('Aggregate', 77)],
    },
  })]);
  const out = await m.normalizeProviders(raw, SCOPE, T0);
  const p = out.providers[0];
  assert.equal(p.accountMode, 'pool');
  assert.equal(p.accounts.length, 2);
  assert.equal(p.accounts[0].windows[0].usedPercent, 0);
  assert.equal(p.accounts[0].windows[1].usedPercent, null);
  assert.equal(m.windowState(p.accounts[0].windows[0], T0), 'live');
  assert.equal(m.windowState(p.accounts[0].windows[1], T0), 'missing');
  assert.equal(p.accounts[1].windows[0].usedPercent, 100);
  assert.equal(m.accountCondition(p, p.accounts[1], T0), 'limited');
  assert.ok(!JSON.stringify(out).includes('@'));
  assert.ok(!JSON.stringify(out).includes('Aggregate'));
  assert.notEqual(p.accounts[0].persistKey, p.accounts[1].persistKey);
});

test('zero and missing are different and stale resets never read as live', () => {
  assert.equal(m.windowState({ usedPercent: 0, resetsAt: FUTURE }, T0), 'live');
  assert.equal(m.windowState({ usedPercent: null, resetsAt: FUTURE }, T0), 'missing');
  assert.equal(m.windowState({ usedPercent: 40, resetsAt: PAST }, T0), 'stale');
  assert.equal(m.windowState({ usedPercent: 40, resetsAt: null }, T0), 'live');
  assert.equal(m.accountCondition({ authenticated: true }, { state: 'ready', resetsAt: PAST }, T0), 'stale');
  assert.equal(m.accountCondition({ authenticated: true }, { state: 'limited', resetsAt: FUTURE }, T0), 'limited');
  assert.equal(m.accountCondition({ authenticated: true }, { state: 'unavailable' }, T0), 'auth-unavailable');
  assert.equal(m.accountCondition({ authenticated: false }, { state: 'ready' }, T0), 'auth-unavailable');
  assert.equal(m.accountCondition({ authenticated: true }, { state: 'unknown' }, T0), 'unknown');
});

test('last_known is visible only before expires_at and never becomes live data', async () => {
  const lk = { windows: [win('Old', 55)], as_of: '2026-06-01T08:00:00.000Z', expires_at: '2026-06-01T11:00:00.000Z', reason: 'rate limited' };
  assert.equal(m.lastKnownVisible({ expiresAt: lk.expires_at }, T0), true);
  assert.equal(m.lastKnownVisible({ expiresAt: lk.expires_at }, Date.parse('2026-06-01T11:00:01.000Z')), false);
  const raw = model([provider({ usage: { last_known: lk } })]);
  const out = await m.normalizeProviders(raw, SCOPE, T0);
  assert.equal(out.providers[0].accounts.length, 1);
  assert.equal(out.providers[0].accounts[0].windows.length, 0, 'last_known never populates live windows');
  assert.equal(out.providers[0].lastKnown.windows[0].usedPercent, 55);
});

test('duplicate or missing account ids never receive ordinal persistence keys', async () => {
  const raw = model([provider({ usage: { accounts: [
    { id: 'dup', label: 'A', state: 'ready', windows: [] },
    { id: 'dup', label: 'B', state: 'ready', windows: [] },
    { label: 'No id', state: 'ready', windows: [] },
  ] } })]);
  const out = await m.normalizeProviders(raw, SCOPE, T0);
  for (const a of out.providers[0].accounts) assert.equal(a.persistKey, null);
  assert.equal(new Set(out.providers[0].accounts.map((a) => a.key)).size, 3);
});

test('scoped identity is opaque, stable for same scope, distinct across scope', async () => {
  const raw = model([provider({ usage: { accounts: [{ id: 'stable-secret-id', label: 'A', state: 'ready', windows: [] }] } })]);
  const a = await m.normalizeProviders(raw, SCOPE, T0);
  const b = await m.normalizeProviders(raw, { connectionId: 'conn-2', profile: 'work' }, T0);
  const c = await m.normalizeProviders(raw, SCOPE, T0);
  assert.match(a.providers[0].accounts[0].persistKey, /^[a-f0-9]{64}$/);
  assert.equal(a.providers[0].accounts[0].persistKey, c.providers[0].accounts[0].persistKey);
  assert.notEqual(a.providers[0].accounts[0].persistKey, b.providers[0].accounts[0].persistKey);
  assert.ok(!JSON.stringify(a).includes('stable-secret-id'));
});

test('current provider comes only from is_current or top-level provider', async () => {
  const a = await m.normalizeProviders(model([
    provider({ slug: 'one', name: 'One', is_current: false }),
    provider({ slug: 'two', name: 'Two', is_current: true }),
  ]), SCOPE, T0);
  assert.equal(a.currentProvider.name, 'Two');
  assert.equal(a.currentProvider.source, 'is_current');
  const b = await m.normalizeProviders(model([
    provider({ slug: 'one', name: 'One', is_current: false }),
    provider({ slug: 'two', name: 'Two', is_current: false }),
  ], { provider: 'one' }), SCOPE, T0);
  assert.equal(b.currentProvider.name, 'One');
  assert.equal(b.currentProvider.source, 'top_level');
  const c = await m.normalizeProviders(model([provider({ slug: 'one', name: 'One', is_current: false })]), SCOPE, T0);
  assert.equal(c.currentProvider, null);
  const d = await m.normalizeProviders(model([provider({ slug: 'one', name: 'One', is_current: false })], { provider: { slug: 'one' } }), SCOPE, T0);
  assert.equal(d.currentProvider.name, 'One');
});

test('prefs keep shape independent from reversible all-hidden and bound unknown fields', () => {
  let p = m.defaultPrefs();
  assert.equal(p.shape, 'percentage');
  p = m.setPrefsShape(p, 'ring');
  p = m.updateAccountPrefs(p, 'a'.repeat(64), { alias: 'Work a@b.com', pinned: true, hidden: true });
  p = m.updateAccountPrefs(p, 'b'.repeat(64), { hidden: true });
  assert.equal(p.shape, 'ring');
  assert.equal(p.accounts['a'.repeat(64)].hidden, true);
  assert.equal(p.accounts['b'.repeat(64)].hidden, true);
  assert.equal('selected' in p, false);
  assert.ok(!JSON.stringify(p).includes('@'));
  assert.equal(m.updateAccountPrefs(p, 'a'.repeat(64), { hidden: false }).accounts['a'.repeat(64)].hidden, undefined);
  const clean = m.sanitizePrefs({ shape: 'evil', selected: 'not-a-key', accounts: { ['c'.repeat(64)]: { hidden: true, junk: 'x' }, bad: { hidden: true } }, extra: 1 });
  assert.equal(clean.shape, 'percentage');
  assert.equal('selected' in clean, false);
  assert.deepEqual(clean.accounts, { ['c'.repeat(64)]: { hidden: true } });
});

test('prefs store persists one bounded shape under one key after hydration', async () => {
  const writes = [];
  const storage = {
    async get(key) { assert.equal(key, m.PREF_KEY); return { version: 1, shape: 'bar', selected: 'd'.repeat(64), accounts: { ['d'.repeat(64)]: { pinned: true, hidden: true } } }; },
    async set(key, value) { writes.push([key, value]); },
    async remove() {},
  };
  const store = m.createPrefsStore(storage);
  const snap0 = store.getSnapshot();
  assert.equal(snap0.loaded, false);
  await store.load();
  assert.equal(store.getSnapshot().prefs.shape, 'bar');
  assert.equal(store.getSnapshot().prefs.accounts['d'.repeat(64)].hidden, true);
  store.setShape('percentage');
  store.updateAccount('d'.repeat(64), { hidden: false });
  assert.equal(store.getSnapshot().prefs.shape, 'percentage');
  assert.equal(store.getSnapshot().prefs.accounts['d'.repeat(64)].hidden, undefined);
  await store.flush();
  assert.equal(writes.length, 2);
  assert.ok(writes.every(([k]) => k === m.PREF_KEY));
  assert.equal(writes.at(-1)[1].shape, 'percentage');
});

function routedHost(routes, handlers, active = SCOPE) {
  const calls = [];
  const state = { connectionId: active.connectionId, profile: active.profile, gateway: 'open', focusedSessionOwner: null, focusedSessionId: null };
  return {
    calls, state,
    host: {
      get state() { return state; },
      async profileRoutes() { return routes; },
      async requestProfile(route, method, params, timeoutMs) { calls.push({ via: 'route', route, method, params, timeoutMs }); return handlers.route ? handlers.route(route, method, params) : {}; },
      async request(method, params, timeoutMs) { calls.push({ via: 'active', method, params, timeoutMs }); return handlers.active ? handlers.active(method, params) : {}; },
    },
  };
}

test('focused session uses exact owner descriptor and never substitutes active profile', async () => {
  const routes = [
    { connectionId: 'c1', profile: 'personal', targetProfile: 'personal' },
    { connectionId: 'c1', profile: 'work', targetProfile: 'work' },
  ];
  const { host, calls } = routedHost(routes, { route: () => ({ calls: 2, input: 0, output: 5, total: 7 }) }, { connectionId: 'c1', profile: 'personal' });
  const out = await m.readFocusedSession({ host, owner: { connectionId: 'c1', profile: 'work' }, sessionId: 'same-id', now: () => T0, timeoutMs: 50 });
  assert.equal(out.status, 'ok');
  assert.deepEqual(out.usage, { calls: 2, input: 0, output: 5, total: 7 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].via, 'route');
  assert.deepEqual(calls[0].route, routes[1]);
  assert.equal(calls[0].method, 'session.usage');
  assert.deepEqual(calls[0].params, { session_id: 'same-id' });
});

test('focused session fails closed for missing owner route, null owner, missing session id', async () => {
  const { host, calls } = routedHost([], { active: () => ({ calls: 1 }) }, { connectionId: 'c1', profile: 'other' });
  let out = await m.readFocusedSession({ host, owner: { connectionId: 'c1', profile: 'work' }, sessionId: 's', now: () => T0 });
  assert.equal(out.status, 'no-route');
  out = await m.readFocusedSession({ host, owner: null, sessionId: 's', now: () => T0 });
  assert.equal(out.status, 'no-owner');
  out = await m.readFocusedSession({ host, owner: { connectionId: 'c1', profile: 'work' }, sessionId: null, now: () => T0 });
  assert.equal(out.status, 'no-session');
  assert.equal(calls.length, 0, 'no guess and no fallback for a non-active owner');
});

test('active exact fallback is allowed only when no exact descriptor and only for active scope', async () => {
  const { host, calls } = routedHost([], { active: () => ({ calls: 4, input: 1, output: 2, total: 3 }) });
  const out = await m.readFocusedSession({ host, owner: { connectionId: 'c1', profile: 'work' }, sessionId: 's', now: () => T0 });
  assert.equal(out.status, 'ok');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].via, 'active');
  const { host: h2, calls: c2 } = routedHost([], { active: () => ({ calls: 9 }) });
  const out2 = await m.readFocusedSession({ host: h2, owner: { connectionId: 'c1', profile: 'other' }, sessionId: 's', now: () => T0 });
  assert.equal(out2.status, 'no-route');
  assert.equal(c2.length, 0);
});

test('identical session ids on different profiles and late responses stay scoped', async () => {
  const routes = [
    { connectionId: 'c1', profile: 'one', targetProfile: 'one' },
    { connectionId: 'c1', profile: 'two', targetProfile: 'two' },
  ];
  let releaseSlow;
  const slow = new Promise((resolve) => { releaseSlow = resolve; });
  const { host } = routedHost(routes, {
    route: async (route) => {
      if (route.profile === 'one') { await slow; return { calls: 11, input: 1, output: 2, total: 3 }; }
      return { calls: 22, input: 4, output: 5, total: 9 };
    },
  });
  let releaseSecond;
  const secondReady = new Promise((resolve) => { releaseSecond = resolve; });
  let scope = { current: 'one' };
  const first = m.readFocusedSession({
    host, owner: { connectionId: 'c1', profile: 'one' }, sessionId: 'shared', now: () => T0,
    isCurrent: () => scope.current === 'one',
  });
  await new Promise((r) => setImmediate(r));
  scope.current = 'two';
  const second = m.readFocusedSession({ host, owner: { connectionId: 'c1', profile: 'two' }, sessionId: 'shared', now: () => T0, isCurrent: () => scope.current === 'two' });
  const out2 = await second;
  assert.equal(out2.usage.calls, 22);
  assert.equal(out2.ownerScope.profile, 'two');
  releaseSlow();
  const out1 = await first;
  assert.equal(out1.status, 'stale');
  assert.equal('usage' in out1, false);
  releaseSecond();
  const ok1 = await m.readFocusedSession({ host, owner: { connectionId: 'c1', profile: 'one' }, sessionId: 'shared', now: () => T0 });
  assert.equal(ok1.usage.calls, 11);
});

test('counters use explicit numbers only and never synthesize zeros or totals', async () => {
  const routes = [{ connectionId: 'c1', profile: 'work', targetProfile: 'work' }];
  const { host } = routedHost(routes, { route: () => ({ calls: 0, input: 3, output: null }) });
  const out = await m.readFocusedSession({ host, owner: { connectionId: 'c1', profile: 'work' }, sessionId: 's', now: () => T0 });
  assert.deepEqual(out.usage, { calls: 0, input: 3, output: null, total: null });
});

test('focused session error is sanitized and offline/error remain distinct', async () => {
  const routes = [{ connectionId: 'c1', profile: 'work', targetProfile: 'work' }];
  const { host } = routedHost(routes, { route: () => { throw new Error('secret https://api.example/x?token=abc user@example.com'); } });
  const out = await m.readFocusedSession({ host, owner: { connectionId: 'c1', profile: 'work' }, sessionId: 's', now: () => T0 });
  assert.equal(out.status, 'error');
  assert.ok(!JSON.stringify(out).includes('@'));
  assert.ok(!JSON.stringify(out).includes('https://'));
  assert.ok(!JSON.stringify(out).includes('secret'));
  assert.equal(m.gatewayCondition('closed'), 'offline');
  assert.equal(m.gatewayCondition('open'), 'online');
  assert.equal(m.gatewayCondition('open', { failed: true }), 'error');
});

test('sanitizers mask emails and URLs in labels and aliases', () => {
  assert.ok(!m.maskEmails('Ann <ann@example.com>').includes('@'));
  assert.ok(!m.sanitizeLabel('Provider https://x.test/a?key=abc', 'fallback').includes('https://'));
  const alias = m.maskAlias('me@example.com work');
  assert.ok(!alias.includes('@'));
  assert.ok(alias.length <= 40);
  assert.equal(m.maskAlias('x'.repeat(200)).length, 40);
});

test('remaining is derived from raw usedPercent with explicit EN/KO labels and no false zero', () => {
  assert.equal(typeof m.remainingPercent, 'function');
  assert.equal(m.remainingPercent(0), 100);
  assert.equal(m.remainingPercent(63), 37);
  assert.equal(m.remainingPercent(99.6), 0.4000000000000057);
  assert.equal(m.remainingPercent(100), 0);
  assert.equal(m.remainingPercent(null), null);
  const normalized = m.normalizeWindow({ label: 'Five hour', used_percent: 63, scope: 'account', resets_at: FUTURE });
  assert.equal(normalized.usedPercent, 63, 'raw normalized usedPercent stays available for provenance');
  assert.equal(normalized.remainingPercent, 37);
  assert.equal(mod.MESSAGES.en.percentRemaining({ percent: '37%' }), '37% remaining');
  assert.equal(mod.MESSAGES.en.percentRemainingUnderOne, '<1% remaining');
  assert.equal(mod.MESSAGES.ko.percentRemaining({ percent: '37%' }), '37% 남음');
  assert.equal(mod.MESSAGES.ko.percentRemainingUnderOne, '<1% 남음');
});

test('multi-account selector lists every visible active account and picks the tightest fresh account-scope window', () => {
  assert.equal(typeof m.selectAccountReadings, 'function');
  const keyA = 'a'.repeat(64);
  const keyB = 'b'.repeat(64);
  const keyC = 'c'.repeat(64);
  const keyD = 'd'.repeat(64);
  const makeAccount = (key, label, windows, extra = {}) => ({ key, persistKey: key, label, state: 'ready', resetsAt: null, windows, ...extra });
  const window = (label, usedPercent, scope = 'account', resetsAt = FUTURE) => ({ label, usedPercent, scope, resetsAt });
  const provider = {
    key: 'p1', name: 'Acme', authenticated: true,
    accounts: [
      makeAccount(keyA, 'Alpha', [
        window('Model first', 10, 'model'),
        window('Wide', 20),
        window('Tight', 80),
        window('Old stale', 99, 'account', PAST),
      ]),
      makeAccount(keyB, 'Beta', [window('Only model', 50, 'model')]),
      makeAccount(keyC, 'Hidden', [window('Tightest hidden', 100)]),
      makeAccount(keyD, 'Dormant', [window('Expired', 70, 'account', PAST)]),
    ],
  };
  const data = { routes: [{ status: 'ok', routeKey: 'r1', workspaceLabel: 'Work', workspaceDetail: '', providers: [provider] }] };
  const prefs = m.sanitizePrefs({ version: 1, shape: 'bar', selected: keyB, accounts: { [keyC]: { hidden: true } } });
  assert.equal('selected' in prefs, false, 'old single-account selection is ignored and dropped from preferences');
  const out = m.selectAccountReadings(data, prefs, T0);
  assert.equal(out.allCount, 4);
  assert.equal(out.readings.length, 3, 'hidden accounts are not in the visible status list');
  const byName = Object.fromEntries(out.readings.map((r) => [r.account.label, r]));
  assert.equal(byName.Alpha.state, 'live');
  assert.equal(byName.Alpha.window.label, 'Tight', 'tightest remaining fresh account-scope window wins, not the first or a model window');
  assert.equal(byName.Alpha.window.remainingPercent, 20);
  assert.equal(byName.Beta.state, 'missing', 'model-only windows never qualify as fresh account windows');
  assert.equal(byName.Beta.window, undefined);
  assert.equal(byName.Dormant.state, 'stale', 'no fresh account window falls back to honest stale state');
  assert.equal(byName.Hidden, undefined);
  assert.ok(out.readings.every((r) => r.account.persistKey !== keyC));
  const primary = m.selectDisplayReading(data, prefs, T0);
  assert.equal(primary.readings.length, 3);
  assert.equal(primary.account.label, 'Alpha');
  assert.equal(primary.window.label, 'Tight');
});

test('multi-account selector keeps honest states instead of fake zero and handles hidden/no-account data', () => {
  const keyE = 'e'.repeat(64);
  const keyF = 'f'.repeat(64);
  const provider = {
    key: 'p1', name: 'Acme', authenticated: true,
    accounts: [
      { key: keyE, persistKey: keyE, label: 'Limited', state: 'limited', resetsAt: FUTURE, windows: [{ label: 'W', usedPercent: 100, scope: 'account', resetsAt: FUTURE, remainingPercent: 0 }] },
      { key: keyF, persistKey: keyF, label: 'Unknown', state: 'unknown', resetsAt: null, windows: [{ label: 'W', usedPercent: 55, scope: 'account', resetsAt: FUTURE, remainingPercent: 45 }] },
    ],
  };
  const data = { routes: [{ status: 'ok', routeKey: 'r1', workspaceLabel: 'Work', providers: [provider] }] };
  const out = m.selectAccountReadings(data, m.defaultPrefs(), T0);
  const byName = Object.fromEntries(out.readings.map((r) => [r.account.label, r]));
  assert.equal(byName.Limited.state, 'limited');
  assert.equal(byName.Unknown.state, 'unknown');
  assert.ok(out.readings.every((r) => r.state !== 'live'));
  const hiddenAll = m.selectAccountReadings(data, m.sanitizePrefs({ version: 1, accounts: { [keyE]: { hidden: true }, [keyF]: { hidden: true } } }), T0);
  assert.equal(hiddenAll.state, 'all-hidden');
  assert.equal(hiddenAll.readings.length, 0);
  assert.equal(m.selectAccountReadings({ routes: [] }, m.defaultPrefs(), T0).state, 'no-accounts');
});

test('selectAccountReadings lists live quota accounts before no-windows accounts', () => {
  const keyA = 'a'.repeat(64);
  const keyB = 'b'.repeat(64);
  const keyC = 'c'.repeat(64);
  const keyD = 'd'.repeat(64);
  const makeAccount = (key, label, windows) => ({ key, persistKey: key, label, state: 'ready', resetsAt: FUTURE, windows });
  const provider = {
    key: 'p1', name: 'Acme', authenticated: true,
    accounts: [
      makeAccount(keyA, 'NoWin A', []),
      makeAccount(keyB, 'Live B', [{ label: 'W1', usedPercent: 10, scope: 'account', resetsAt: FUTURE }]),
      makeAccount(keyC, 'NoWin C', []),
      makeAccount(keyD, 'Live D', [{ label: 'W2', usedPercent: 20, scope: 'account', resetsAt: FUTURE }]),
    ],
  };
  const data = { routes: [{ status: 'ok', routeKey: 'r1', workspaceLabel: 'Work', providers: [provider] }] };
  const out = m.selectAccountReadings(data, m.defaultPrefs(), T0);
  assert.equal(out.allCount, 4);
  assert.equal(out.readings.length, 4, 'all accounts remain available');
  assert.deepEqual(out.readings.map((r) => r.account.label), ['Live B', 'Live D', 'NoWin A', 'NoWin C']);
  assert.equal(out.readings[0].state, 'live');
  assert.equal(out.readings[2].state, 'no-windows');
  assert.equal(out.readings[2].window, undefined);
  assert.deepEqual(provider.accounts.map((a) => a.label), ['NoWin A','Live B','NoWin C','Live D']);
});

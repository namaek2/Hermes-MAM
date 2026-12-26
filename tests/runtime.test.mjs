import test from 'node:test';
import assert from 'node:assert/strict';
import './register.mjs';

const mod = await import('../desktop/plugin.js');
const { registerPlugin } = mod;
const m = mod.__internals;

const SCOPE = { connectionId: 'c1', profile: 'work' };

test('registerPlugin wires namespaced route, status chip, sidebar, command, i18n and dispose', () => {
  const entries = [];
  const dispose = [];
  let i18n = null;
  const removed = [];
  const ctx = {
    i18n: { register(dict) { i18n = dict; } },
    storage: { async get() { return null; }, async set() {}, async remove() {} },
    queryClient: {
      cancelQueries(arg) { removed.push(['cancel', arg.queryKey]); },
      removeQueries(arg) { removed.push(['remove', arg.queryKey]); },
    },
    onDispose(fn) { dispose.push(fn); },
    register(entry) { entries.push(entry); },
  };
  registerPlugin(ctx);
  assert.ok(i18n.en.title && i18n.ko.title && i18n.en.offline && i18n.ko.offline);
  assert.equal(i18n.en.localeTag, 'en-US');
  assert.equal(i18n.ko.localeTag, 'ko-KR');
  assert.equal(typeof i18n.en.readAt, 'function');
  assert.equal(i18n.en.readAt({ time: '10:00' }), 'Read on this device: 10:00');
  assert.equal(entries.length, 4);
  assert.ok(entries.every((e) => e.id.startsWith('hermes-mam.')));
  const route = entries.find((e) => e.id === 'hermes-mam.route');
  assert.equal(route.area, 'routes');
  assert.equal(route.data.path, '/hermes-mam');
  assert.equal(typeof route.render, 'function');
  const status = entries.find((e) => e.id === 'hermes-mam.status');
  assert.equal(status.area, 'statusBar.right');
  const nav = entries.find((e) => e.id === 'hermes-mam.nav');
  assert.equal(nav.area, 'sidebar.nav');
  assert.equal(nav.data.path, '/hermes-mam');
  assert.equal(nav.data.codicon, 'project');
  const command = entries.find((e) => e.id === 'hermes-mam.command');
  assert.equal(command.area, 'palette');
  assert.equal(command.data.id, 'hermes-mam.command');
  assert.equal(typeof command.data.run, 'function');
  assert.equal(command.data.action, undefined);
  assert.equal(dispose.length, 1);
  dispose[0]();
  assert.ok(removed.some(([kind, key]) => kind === 'cancel' && key[0] === 'hermes-mam'));
  assert.ok(removed.some(([kind, key]) => kind === 'remove' && key.join('/') === 'hermes-mam/quota/active'));
  assert.ok(removed.some(([kind, key]) => kind === 'remove' && key.join('/') === 'hermes-mam/quota/sweep'));
  assert.ok(removed.some(([kind, key]) => kind === 'remove' && key.join('/') === 'hermes-mam/chat'));
});

test('active quota read uses exact descriptor, allowlisted params and sanitizes cache payload', async () => {
  const calls = [];
  const host = {
    state: { connectionId: 'c1', profile: 'work', gateway: 'open' },
    async profileRoutes() { return [{ connectionId: 'c1', profile: 'work', targetProfile: 'work' }, { connectionId: 'c1', profile: 'other', targetProfile: 'other' }]; },
    async requestProfile(route, method, params, timeoutMs) {
      calls.push({ route, method, params, timeoutMs });
      return { providers: [{ slug: 'acme', name: 'Acme ann@example.com', is_current: true, usage: { windows: [{ label: 'Five hour', used_percent: 0, scope: 'account', resets_at: '2099-01-01T00:00:00.000Z' }] } }], provider: null, warning: 'ignore https://secret', api_url: 'https://secret' };
    },
    async request() { throw new Error('must not call active fallback when descriptor exists'); },
  };
  const out = await m.readActiveModelOptions({ host, scope: SCOPE, scopeKey: 'k', timeoutMs: 50, now: () => 1000 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'model.options');
  assert.deepEqual(calls[0].params, { explicit_only: true, include_unconfigured: false });
  assert.deepEqual(calls[0].route, { connectionId: 'c1', profile: 'work', targetProfile: 'work' });
  assert.equal(out.routes[0].status, 'ok');
  assert.equal(out.routes[0].providers[0].accounts[0].windows[0].usedPercent, 0);
  const cached = JSON.stringify(out);
  assert.ok(!cached.includes('@'));
  assert.ok(!cached.includes('https://'));
  assert.ok(!cached.includes('warning'));
  assert.ok(!cached.includes('api_url'));
});

test('active read rejects a late response after active scope changes', async () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const state = { connectionId: 'c1', profile: 'work', gateway: 'open' };
  const host = {
    state,
    async profileRoutes() { return []; },
    async request() { await gate; return { providers: [], provider: null }; },
  };
  let current = true;
  const pending = m.readActiveModelOptions({ host, scope: SCOPE, scopeKey: 'k1', timeoutMs: 1000, isCurrent: () => current, now: () => 5 });
  await new Promise((r) => setImmediate(r));
  current = false;
  state.profile = 'other';
  release();
  const out = await pending;
  assert.equal(out.stale, true);
  assert.equal(out.routes.length, 0);
  assert.equal(out.lastReadAt, null);
});

test('active read timeout is sanitized and distinct', async () => {
  const host = {
    state: { connectionId: 'c1', profile: 'work', gateway: 'open' },
    async profileRoutes() { return []; },
    request() { return new Promise(() => {}); },
  };
  const out = await m.readActiveModelOptions({ host, scope: SCOPE, scopeKey: 'k', timeoutMs: 10, now: () => 7 });
  assert.equal(out.routes[0].status, 'error');
  assert.equal(out.routes[0].errorCode, 'timeout');
  assert.equal(out.lastReadAt, null);
  assert.ok(!JSON.stringify(out).includes('secret'));
});

test('sweep is bounded to 3 in-flight reads, keeps scopes separate and reports partial errors', async () => {
  const routes = Array.from({ length: 7 }, (_, i) => ({ connectionId: 'c1', profile: `p${i}`, targetProfile: `p${i}` }));
  let inFlight = 0;
  let maxInFlight = 0;
  const methods = new Set();
  const host = {
    state: { connectionId: 'c1', profile: 'p0', gateway: 'open' },
    async profileRoutes() { return routes; },
    async requestProfile(route, method) {
      methods.add(method);
      inFlight += 1; maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight -= 1;
      if (route.profile === 'p3') throw new Error('boom ann@example.com');
      return { providers: [{ slug: `s-${route.profile}`, name: 'S', authenticated: true, is_current: route.profile === 'p0', usage: { accounts: [{ id: 'dup', label: 'A', state: 'ready', windows: [] }, { id: 'dup', label: 'B', state: 'ready', windows: [] }] } }], provider: null };
    },
    async request() { throw new Error('unexpected active fallback'); },
  };
  const out = await m.readSweepModelOptions({ host, scope: { connectionId: 'c1', profile: 'p0' }, scopeKey: 'k', timeoutMs: 100, totalTimeoutMs: 1000, concurrency: 3, maxRoutes: 32, now: () => 100 });
  assert.ok(maxInFlight <= 3, `in-flight peaked at ${maxInFlight}`);
  assert.equal(out.routes.length, 7);
  assert.equal(out.routes.find((r) => r.workspaceLabel === 'p3').status, 'error');
  assert.equal(out.routes.filter((r) => r.status === 'ok').length, 6);
  assert.equal(new Set(out.routes.map((r) => r.routeKey)).size, 7);
  assert.ok(out.currentProvider);
  assert.equal(out.currentProvider.name, 'S');
  assert.deepEqual([...methods], ['model.options']);
  assert.ok(!JSON.stringify(out).includes('@'));
  assert.ok(!JSON.stringify(out).includes('boom'));
  for (const r of out.routes.filter((x) => x.status === 'ok')) {
    for (const p of r.providers) for (const a of p.accounts) assert.equal(a.persistKey, null);
  }
});

test('sweep adds active fallback only for exact active scope and marks stale on owner change', async () => {
  const calls = [];
  const host = {
    state: { connectionId: 'c1', profile: 'work', gateway: 'open' },
    async profileRoutes() { return [{ connectionId: 'c1', profile: 'remote', targetProfile: 'remote' }]; },
    async requestProfile(route, method, params) { calls.push(['route', route.profile, method, params]); return { providers: [] }; },
    async request(method, params) { calls.push(['active', method, params]); return { providers: [] }; },
  };
  const out = await m.readSweepModelOptions({ host, scope: SCOPE, scopeKey: 'k', timeoutMs: 50, totalTimeoutMs: 500, now: () => 10 });
  assert.equal(calls.length, 2);
  assert.ok(calls.some(([via, method, params]) => via === 'active' && method === 'model.options' && params.explicit_only === true));
  assert.ok(calls.some(([via]) => via === 'route'));
  assert.equal(out.routes.find((r) => r.workspaceLabel === 'work').source, 'active_fallback');
  assert.ok(out.routes.find((r) => r.workspaceLabel === 'remote' && r.source === 'profile'));
  let current = true;
  host.state.profile = 'changed';
  const stale = await m.readSweepModelOptions({ host, scope: SCOPE, scopeKey: 'k', timeoutMs: 50, totalTimeoutMs: 500, isCurrent: () => current });
  assert.equal(stale.stale, true);
  assert.equal(stale.routes.length, 0);
});

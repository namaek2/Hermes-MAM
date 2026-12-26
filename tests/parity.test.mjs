import test from 'node:test';
import assert from 'node:assert/strict';
import './register.mjs';

const mod = await import('../desktop/plugin.js');
const m = mod.__internals;

function fakeAtom(initial) {
  let value = initial;
  const listeners = new Set();
  return {
    get value() { return value; },
    get() { return value; },
    set(next) { value = next; for (const fn of [...listeners]) fn(value); },
    listen(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    subscribe(fn) { return this.listen(fn); },
  };
}

test('host state is read from five exact atoms, never passed to useValue as a record', () => {
  const atoms = {
    profile: fakeAtom('work'),
    connectionId: fakeAtom('c1'),
    gateway: fakeAtom('open'),
    focusedSessionOwner: fakeAtom({ connectionId: 'c1', profile: 'personal' }),
    focusedSessionId: fakeAtom('session-same-id'),
  };
  const host = { state: atoms };
  const selected = m.selectHostAtoms(host);
  assert.deepEqual([...m.HOST_ATOM_FIELDS].sort(), ['connectionId', 'focusedSessionId', 'focusedSessionOwner', 'gateway', 'profile']);
  for (const field of m.HOST_ATOM_FIELDS) assert.equal(selected[field], atoms[field], `${field} atom identity`);
  assert.notEqual(selected, atoms);

  // The old crash shape (plain values instead of atoms) must produce a stable atom fallback, not a record.
  const bad = m.selectHostAtoms({
    state: { connectionId: 'c1', profile: 'work', gateway: 'open', focusedSessionOwner: { connectionId: 'c1', profile: 'personal' }, focusedSessionId: 'sid' },
  });
  for (const field of m.HOST_ATOM_FIELDS) {
    assert.equal(bad[field], m.MISSING_HOST_ATOM);
    assert.equal(m.isAtomLike(bad[field]), true);
  }
  assert.equal(m.selectHostAtoms({}).profile, m.MISSING_HOST_ATOM);
  assert.equal(m.isAtomLike({ profile: 'work' }), false);

  assert.deepEqual(m.readHostState(host), {
    profile: 'work',
    connectionId: 'c1',
    gateway: 'open',
    focusedSessionOwner: { connectionId: 'c1', profile: 'personal' },
    focusedSessionId: 'session-same-id',
  });
  atoms.profile.set('other');
  assert.equal(m.readHostState(host).profile, 'other');
});

test('active read works with atom-record host.state and rejects scope changes through atoms', async () => {
  const atoms = {
    profile: fakeAtom('work'),
    connectionId: fakeAtom('c1'),
    gateway: fakeAtom('open'),
    focusedSessionOwner: fakeAtom(null),
    focusedSessionId: fakeAtom(null),
  };
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const host = {
    state: atoms,
    async profileRoutes() { return []; },
    async request() {
      await gate;
      return { providers: [{ slug: 'acme', name: 'Acme', authenticated: true, is_current: true, usage: { windows: [{ label: 'Five hour', used_percent: 10, scope: 'account', resets_at: '2099-01-01T00:00:00.000Z' }] } }], provider: null };
    },
  };
  const pending = m.readActiveModelOptions({ host, scope: { connectionId: 'c1', profile: 'work' }, scopeKey: 'k', timeoutMs: 500, now: () => 1 });
  await new Promise((resolve) => setImmediate(resolve));
  atoms.profile.set('other');
  release();
  const stale = await pending;
  assert.equal(stale.stale, true);
  assert.equal(stale.routes.length, 0);
});

test('bare t function without locale resolves Korean tag through the localized localeTag key', () => {
  assert.equal(mod.MESSAGES.en.localeTag, 'en-US');
  assert.equal(mod.MESSAGES.ko.localeTag, 'ko-KR');
  const makeBare = (dict) => (key, vars) => {
    const entry = dict[key];
    if (typeof entry === 'function') return entry(vars || {});
    return entry ?? key;
  };
  const bareKo = makeBare(mod.MESSAGES.ko);
  const bareEn = makeBare(mod.MESSAGES.en);
  assert.equal(bareKo.locale, undefined);
  assert.equal(m.resolveLocaleInfo(bareKo).code, 'ko');
  assert.equal(m.resolveLocaleInfo(bareKo).tag, 'ko-KR');
  assert.equal(m.resolveLocaleInfo(bareEn).tag, 'en-US');
  assert.equal(m.resolveLocaleInfo({ t: (key, vars) => makeBare(mod.MESSAGES.ko)(key, vars), locale: 'en' }).tag, 'en-US');
  assert.equal(mod.MESSAGES.en.readAt({ time: '10:00' }), 'Read on this device: 10:00');
  assert.equal(mod.MESSAGES.ko.readAt({ time: '10:00' }), '이 기기에서 읽은 시각: 10:00');
  assert.equal(mod.MESSAGES.en.percentRemaining({ percent: '37%' }), '37% remaining');
  assert.equal(mod.MESSAGES.en.percentRemaining({ percent: '0%' }), '0% remaining');
  assert.equal(mod.MESSAGES.en.percentRemainingUnderOne, '<1% remaining');
  assert.equal(mod.MESSAGES.ko.percentRemaining({ percent: '37%' }), '37% 남음');
  assert.equal(mod.MESSAGES.ko.percentRemainingUnderOne, '<1% 남음');
  assert.equal(mod.MESSAGES.en.summaryLive({ name: 'Ada', percent: '37% remaining', window: 'Five hour' }), 'Ada 37% remaining · Five hour');
  assert.equal(mod.MESSAGES.ko.summaryLive({ name: 'Ada', percent: '37% 남음', window: 'Five hour' }), 'Ada 37% 남음 · Five hour');
  assert.equal(mod.MESSAGES.en.displayOnly, 'Display only — does not switch accounts.');
  assert.equal(mod.MESSAGES.ko.displayOnly, '표시 전용 — 계정을 전환하지 않습니다.');
  assert.ok(!/routing|selected|session\.usage/i.test(Object.values(mod.MESSAGES.en).filter((v) => typeof v === 'string').join(' ')));
  assert.equal(mod.MESSAGES.en.tagline, 'Account allowance overview');
  assert.equal(mod.MESSAGES.ko.tagline, '계정별 한도 현황');
  assert.equal(mod.MESSAGES.ko.focusedChat, '현재 대화');
  assert.equal(mod.MESSAGES.ko.chatScope({ owner: 'personal' }), '프로필: personal');
  assert.equal(m.conciseProviderName({ name: 'Acme Cloud ([email hidden])' }), 'Acme');
});

function focusedUsageHost({ owner, sessionId, usage, active }) {
  const calls = [];
  const state = {
    profile: fakeAtom(active.profile),
    connectionId: fakeAtom(active.connectionId),
    gateway: fakeAtom('open'),
    focusedSessionOwner: fakeAtom(owner),
    focusedSessionId: fakeAtom(sessionId),
    focusedUsage: fakeAtom(usage),
  };
  return {
    host: {
      state,
      async profileRoutes() { calls.push('profileRoutes'); return []; },
      async request() { calls.push('request'); },
      async requestProfile() { calls.push('requestProfile'); return {}; },
    },
    calls,
  };
}

test('focused session reads the focusedUsage atom only with exact owner and session id', async () => {
  const owner = { connectionId: 'c1', profile: 'personal' };
  const sessionId = 'session-1';
  // The requested owner differs from the host's active profile.
  const { host, calls } = focusedUsageHost({
    owner,
    sessionId,
    usage: { calls: 0, input: null, output: 7, total: 7, extra: 'ignored' },
    active: { connectionId: 'c-active', profile: 'active-profile' },
  });
  const out = await m.readFocusedSession({ host, owner, sessionId, now: () => 5 });
  assert.equal(out.status, 'ok');
  assert.equal(out.ownerScope.connectionId, 'c1');
  assert.equal(out.ownerScope.profile, 'personal');
  assert.deepEqual(out.usage, { calls: 0, input: null, output: 7, total: 7 });
  assert.equal(typeof out.observedAt, 'number');
  assert.equal('raw' in out, false);
  assert.deepEqual(calls, [], 'no session RPC when the focusedUsage atom is present');
});

test('null focusedUsage atom with no data yields null usage fields, not fabricated zeros', async () => {
  const owner = { connectionId: 'c1', profile: 'personal' };
  const { host, calls } = focusedUsageHost({
    owner,
    sessionId: 'session-1',
    usage: null,
    active: { connectionId: 'c-active', profile: 'active-profile' },
  });
  const out = await m.readFocusedSession({ host, owner, sessionId: 'session-1', now: () => 5 });
  assert.equal(out.status, 'ok');
  assert.deepEqual(out.usage, { calls: null, input: null, output: null, total: null });
  assert.equal(calls.length, 0, 'no session RPC when the focusedUsage atom is present');
});

test('focused session fails closed when the focusedUsage atom owner or id does not match', async () => {
  const owner = { connectionId: 'c1', profile: 'personal' };
  const sessionId = 'session-1';
  const active = { connectionId: 'c-active', profile: 'active-profile' };

  const wrongOwner = focusedUsageHost({
    owner: { connectionId: 'c9', profile: 'personal' },
    sessionId,
    usage: { calls: 1 },
    active,
  });
  let out = await m.readFocusedSession({ host: wrongOwner.host, owner, sessionId, now: () => 5 });
  assert.equal(out.status, 'stale');
  assert.equal('usage' in out, false);
  assert.deepEqual(wrongOwner.calls, []);

  const wrongId = focusedUsageHost({
    owner,
    sessionId: 'session-2',
    usage: { calls: 1 },
    active,
  });
  out = await m.readFocusedSession({ host: wrongId.host, owner, sessionId, now: () => 5 });
  assert.equal(out.status, 'stale');
  assert.equal('usage' in out, false);
  assert.deepEqual(wrongId.calls, []);

  const missingOwner = focusedUsageHost({
    owner: null,
    sessionId,
    usage: { calls: 1 },
    active,
  });
  out = await m.readFocusedSession({ host: missingOwner.host, owner, sessionId, now: () => 5 });
  assert.equal(out.status, 'stale');
  assert.equal('usage' in out, false);
  assert.deepEqual(missingOwner.calls, []);
});

test('focused session keeps the legacy host RPC path when no focusedUsage atom exists', async () => {
  const calls = [];
  const state = {
    profile: fakeAtom('work'),
    connectionId: fakeAtom('c1'),
    gateway: fakeAtom('open'),
    focusedSessionOwner: fakeAtom(null),
    focusedSessionId: fakeAtom(null),
  };
  const host = {
    state,
    async profileRoutes() { calls.push('profileRoutes'); return [{ connectionId: 'c1', profile: 'work', targetProfile: 'work' }]; },
    async requestProfile() { calls.push('requestProfile'); return { calls: 2, input: 0, output: 5, total: 7 }; },
  };
  const out = await m.readFocusedSession({ host, owner: { connectionId: 'c1', profile: 'work' }, sessionId: 's', now: () => 5 });
  assert.equal(out.status, 'ok');
  assert.deepEqual(out.usage, { calls: 2, input: 0, output: 5, total: 7 });
  assert.ok(calls.includes('profileRoutes'));
  assert.ok(calls.includes('requestProfile'));
});

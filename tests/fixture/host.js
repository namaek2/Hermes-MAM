// Synthetic host bridge for the isolated browser fixture. No parent app code.
import { atom } from 'nanostores';

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const future = (ms = HOUR) => new Date(Date.now() + ms).toISOString();
const past = (ms = HOUR) => new Date(Date.now() - ms).toISOString();
const clone = (value) => JSON.parse(JSON.stringify(value));

export const ROUTES = [
  { connectionId: 'c1', profile: 'work', targetProfile: 'work' },
  { connectionId: 'c1', profile: 'personal', targetProfile: 'personal' },
  { connectionId: 'c1', profile: 'lab@example.com', targetProfile: 'lab@example.com' },
];

// Host state is a plain record of readonly atoms, matching the Desktop SDK contract.
export const hostStateAtoms = {
  connectionId: atom('c1'),
  profile: atom('work'),
  gateway: atom('open'),
  focusedSessionOwner: atom({ connectionId: 'c1', profile: 'personal' }),
  focusedSessionId: atom('session-same-id'),
};
export const activePathAtom = atom('/hermes-mam');

let scenario = 'rich';
const calls = [];
const navigations = [];
const delays = new Map();

function windowRow(label, used_percent, extra = {}) {
  return { label, used_percent, scope: 'account', resets_at: future(HOUR), ...extra };
}

function richModel(profile) {
  if (profile === 'work') {
    return {
      provider: null,
      model: null,
      providers: [
        {
          slug: 'acme', name: 'Acme Cloud (billing@acme.test)', authenticated: true, is_current: true,
          limit: { scope: 'account', resets_at: future(2 * HOUR) },
          usage: {
            accounts: [
              {
                id: 'acct-primary', label: 'Ada Lovelace <ada@example.com>', state: 'ready', resets_at: null,
                windows: [
                  { label: 'Model: Opus', used_percent: 99, scope: 'model', resets_at: future(HOUR) },
                  { label: 'Five hour', used_percent: 12, scope: 'account', resets_at: future(2 * HOUR) },
                  { label: 'Weekly', used_percent: 37, scope: 'account', resets_at: future(5 * DAY) },
                  { label: 'Missing sample', used_percent: null, scope: 'model', resets_at: future(DAY) },
                ],
              },
              {
                id: 'acct-zero', label: 'Spent quota <zero@example.com>', state: 'ready', resets_at: null,
                windows: [{ label: 'Daily', used_percent: 100, scope: 'account', resets_at: future(HOUR) }],
              },
              {
                id: 'acct-tiny', label: 'Tiny margin <tiny@example.com>', state: 'ready', resets_at: null,
                windows: [{ label: 'Five hour', used_percent: 99.6, scope: 'account', resets_at: future(HOUR) }],
              },
              {
                id: 'acct-missing', label: 'Missing reading <missing@example.com>', state: 'ready', resets_at: null,
                windows: [{ label: 'Weekly', used_percent: null, scope: 'account', resets_at: future(2 * DAY) }],
              },
              {
                id: 'acct-team', label: 'Team shared (ops@example.com)', state: 'limited', resets_at: future(45 * MIN),
                windows: [{ label: 'Five hour', used_percent: 100, scope: 'account', resets_at: future(45 * MIN) }],
              },
              {
                id: 'acct-extra', label: 'Backup', state: 'ready', resets_at: null,
                windows: [{ label: 'Weekly', used_percent: 64, scope: 'account', resets_at: future(3 * DAY) }],
              },
              {
                id: 'acct-shared', label: 'Shared alias <shared@example.com>', state: 'ready', resets_at: null,
                windows: [{ label: 'Five hour', used_percent: 25, scope: 'account', resets_at: future(2 * HOUR) }],
              },
            ],
            last_known: {
              windows: [{ label: 'Five hour', used_percent: 55, scope: 'account', resets_at: future(2 * HOUR) }],
              as_of: past(30 * MIN), expires_at: future(45 * MIN), retry_at: future(5 * MIN),
              reason: 'Provider asked clients to back off',
            },
          },
        },
        {
          slug: 'nova', name: 'Nova Labs (nova@example.com)', authenticated: true, is_current: false,
          usage: {
            accounts: [{
              id: 'nova-1', label: 'Nova primary <nova-primary@example.com>', state: 'ready', resets_at: null,
              windows: [{ label: 'Daily', used_percent: 20, scope: 'account', resets_at: future(4 * HOUR) }],
            }],
          },
        },
        {
          slug: 'beta', name: 'Beta Labs', authenticated: false, is_current: false,
          usage: { accounts: [{ id: 'beta-1', label: 'Beta account', state: 'unavailable', windows: [] }] },
        },
      ],
    };
  }
  if (profile === 'personal') {
    return {
      provider: 'gamma',
      providers: [{
        slug: 'gamma', name: 'Gamma', authenticated: true, is_current: false,
        usage: { windows: [{ label: 'Daily', used_percent: 12, scope: 'account', resets_at: future(8 * HOUR) }] },
      }],
    };
  }
  if (profile === 'lab@example.com') {
    return {
      provider: 'delta',
      providers: [{
        slug: 'delta', name: 'Delta', authenticated: true, is_current: false,
        usage: { accounts: [{ id: 'd1', label: 'Shared alias <shared@example.com>', state: 'ready', windows: [{ label: 'Weekly', used_percent: 82, scope: 'account', resets_at: future(2 * DAY) }] }] },
      }],
    };
  }
  return { providers: [], provider: null };
}

// Deliberately reuses the same account id and label across independent workspace scopes.
function staleModel(profile) {
  return {
    provider: 'stale',
    providers: [{
      slug: 'stale', name: 'Stale Provider', authenticated: true, is_current: profile === 'work',
      usage: {
        accounts: [{
          id: 'stale-account', label: 'Stale Account', state: 'ready',
          windows: [
            { label: 'Expired window', used_percent: 71, scope: 'account', resets_at: past(10 * MIN) },
            { label: 'No value window', used_percent: null, scope: 'model', resets_at: future(HOUR) },
          ],
        }],
      },
    }],
  };
}

function unknownModel(profile) {
  return {
    provider: null,
    model: null,
    providers: [{
      slug: 'unknown', name: 'Unknown Provider', authenticated: true, is_current: profile === 'work',
      usage: {
        accounts: [{
          id: 'unknown-account', label: 'Unknown Account', state: 'unknown',
          windows: [{ label: 'Should not be shown live', used_percent: 55, scope: 'account', resets_at: future(HOUR) }],
        }],
      },
    }],
  };
}

function usageFor(profile) {
  if (profile === 'work') return { calls: 99, input: 900, output: 100, total: 1000 };
  if (profile === 'personal') return { calls: 7, input: 0, output: 1280, total: null };
  if (profile === 'lab@example.com') return { calls: 3, input: 5, output: 8, total: 13 };
  return { calls: 0, input: 0, output: 0, total: 0 };
}

async function waitDelay(key, method) {
  const ms = delays.get(key) ?? delays.get(method) ?? 0;
  if (ms > 0) await new Promise((resolve) => setTimeout(resolve, ms));
}

export const host = {
  state: hostStateAtoms,
  async profileRoutes() {
    calls.push({ via: 'profileRoutes', method: 'profileRoutes', at: Date.now() });
    if (scenario === 'missing-routes') return [];
    return clone(ROUTES);
  },
  async requestProfile(route, method, params, timeoutMs) {
    calls.push({ via: 'profile', route: clone(route), method, params: clone(params ?? {}), timeoutMs, at: Date.now() });
    await waitDelay(`${method}:${route.profile}`, method);
    if (scenario === 'error') throw new Error('simulated host failure for ada@example.com https://secret.invalid/api');
    if (method === 'model.options') return scenario === 'stale' ? staleModel(route.profile) : scenario === 'unknown' ? unknownModel(route.profile) : richModel(route.profile);
    if (method === 'session.usage') return usageFor(route.profile);
    throw new Error('method not allowed in fixture');
  },
  async request(method, params, timeoutMs) {
    const state = { connectionId: hostStateAtoms.connectionId.get(), profile: hostStateAtoms.profile.get() };
    calls.push({ via: 'active', scope: { connectionId: state.connectionId, profile: state.profile }, method, params: clone(params ?? {}), timeoutMs, at: Date.now() });
    await waitDelay(`${method}:active`, method);
    if (scenario === 'error') throw new Error('simulated active failure for ada@example.com');
    if (method === 'model.options') return scenario === 'stale' ? staleModel(state.profile) : scenario === 'unknown' ? unknownModel(state.profile) : richModel(state.profile);
    if (method === 'session.usage') return usageFor(state.profile);
    throw new Error('method not allowed in fixture');
  },
  async navigate(path) {
    navigations.push(path);
    activePathAtom.set(path);
  },
};

function updateState(patch) {
  for (const [key, value] of Object.entries(patch)) {
    if (hostStateAtoms[key]) hostStateAtoms[key].set(value);
  }
}

export const fixtureControl = {
  setScenario(name) { scenario = String(name || 'rich'); },
  getScenario() { return scenario; },
  setGateway(gateway) { updateState({ gateway }); },
  setFocusOwner(owner) { updateState({ focusedSessionOwner: owner || null }); },
  setFocusedSessionId(id) { updateState({ focusedSessionId: id || null }); },
  setDelay(key, ms) { if (ms == null) delays.delete(key); else delays.set(key, Number(ms)); },
  clearDelays() { delays.clear(); },
  getCalls() { return clone(calls); },
  clearCalls() { calls.length = 0; },
  getNavigations() { return [...navigations]; },
  routes() { return clone(ROUTES); },
};

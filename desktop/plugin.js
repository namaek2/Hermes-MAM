/* Hermes MAM — single-file desktop plugin (data layer; UI registered below). */
import { Fragment, createElement as h, useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import * as SDK from '@hermes/plugin-sdk';

export const PLUGIN_ID = 'hermes-mam';
export const PREF_KEY = 'hermes-mam.prefs.v1';
export const QUERY_ROOT = 'hermes-mam';
export const QUOTA_INTERVAL_MS = 60000;
export const CHAT_INTERVAL_MS = 20000;
export const REQUEST_TIMEOUT_MS = 12000;
export const SWEEP_TIMEOUT_MS = 30000;
export const MAX_SWEEP_ROUTES = 32;
const KEY_RE = /^[a-f0-9]{64}$/;
const SHAPES = new Set(['percentage', 'bar', 'ring']);
const ACCOUNT_STATES = new Set(['ready', 'limited', 'unknown', 'unavailable']);
const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const URL_RE = /\b(?:https?|wss?|file):\/\/[^\s<>"']+/gi;
const SECRET_RE = /\b(?:sk|pk|rk|ghp|gho|xox[baprs]|eyJ)[A-Za-z0-9._~-]{8,}\b/g;
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g;

export function maskEmails(value) {
  return String(value).replace(EMAIL_RE, '[email hidden]');
}

export function sanitizeLabel(value, fallback = '', max = 72) {
  if (typeof value !== 'string') return fallback;
  let out = maskEmails(value).replace(URL_RE, '[link hidden]').replace(SECRET_RE, '[secret hidden]').replace(/@/g, ' (at) ');
  out = out.replace(CONTROL_RE, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
  return out || fallback;
}

export function maskAlias(value) {
  return sanitizeLabel(typeof value === 'string' ? value : '', '', 40).replace(/@/g, ' (at) ').slice(0, 40).trim();
}

function maskAliasDraft(value) {
  if (typeof value !== 'string') return '';
  const masked = maskEmails(value).replace(URL_RE, '[link hidden]').replace(SECRET_RE, '[secret hidden]').replace(/@/g, ' (at) ');
  return masked.replace(CONTROL_RE, ' ').slice(0, 40);
}

export function safePercent(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100 ? value : null;
}

export function safeIso(value) {
  if (typeof value !== 'string' || value.length > 64) return null;
  return Number.isFinite(Date.parse(value)) ? value : null;
}

export function gatewayCondition(gateway, opts = {}) {
  if (opts.failed) return 'error';
  return gateway === 'open' ? 'online' : 'offline';
}

export async function hashText(text) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null;
  try {
    const bytes = new TextEncoder().encode(String(text));
    const digest = await subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return null;
  }
}

/* ---------- bounded display preferences (one object, one storage key) ---------- */

export function defaultPrefs() {
  return { version: 1, shape: 'percentage', accounts: {} };
}

export function sanitizePrefs(raw) {
  const out = defaultPrefs();
  if (!raw || typeof raw !== 'object' || (raw.version !== undefined && raw.version !== 1)) return out;
  if (SHAPES.has(raw.shape)) out.shape = raw.shape;
  const accounts = raw.accounts && typeof raw.accounts === 'object' && !Array.isArray(raw.accounts) ? raw.accounts : {};
  for (const key of Object.keys(accounts).slice(0, 256)) {
    if (!KEY_RE.test(key)) continue;
    const src = accounts[key];
    if (!src || typeof src !== 'object') continue;
    const row = {};
    if (typeof src.alias === 'string') {
      const alias = maskAlias(src.alias);
      if (alias) row.alias = alias;
    }
    if (src.pinned === true) row.pinned = true;
    if (src.hidden === true) row.hidden = true;
    if (Object.keys(row).length) out.accounts[key] = row;
  }
  return out;
}

export function updateAccountPrefs(prefs, key, patch) {
  if (!KEY_RE.test(key) || !patch || typeof patch !== 'object') return prefs;
  const base = sanitizePrefs(prefs);
  const accounts = { ...base.accounts };
  const row = { ...(accounts[key] || {}) };
  if (Object.hasOwn(patch, 'alias')) {
    const alias = maskAlias(patch.alias);
    if (alias) row.alias = alias; else delete row.alias;
  }
  if (Object.hasOwn(patch, 'pinned')) {
    if (patch.pinned === true) row.pinned = true; else delete row.pinned;
  }
  if (Object.hasOwn(patch, 'hidden')) {
    if (patch.hidden === true) row.hidden = true; else delete row.hidden;
  }
  if (Object.keys(row).length) accounts[key] = row; else delete accounts[key];
  return { ...base, accounts };
}

export function setPrefsShape(prefs, shape) {
  const base = sanitizePrefs(prefs);
  return { ...base, shape: SHAPES.has(shape) ? shape : 'percentage' };
}

export function createPrefsStore(storage) {
  let snapshot = { loaded: false, prefs: defaultPrefs(), saveFailed: false };
  const listeners = new Set();
  let dirty = false;
  let loadPromise = null;
  let writeChain = Promise.resolve();
  const emit = () => { for (const fn of listeners) { try { fn(); } catch { /* isolated subscriber */ } } };
  const commit = (next) => {
    dirty = true;
    snapshot = { ...snapshot, prefs: next };
    emit();
    writeChain = writeChain.then(async () => {
      try {
        await storage.set(PREF_KEY, JSON.parse(JSON.stringify(snapshot.prefs)));
        if (snapshot.saveFailed) { snapshot = { ...snapshot, saveFailed: false }; emit(); }
      } catch {
        snapshot = { ...snapshot, saveFailed: true };
        emit();
      }
    });
    return snapshot.prefs;
  };
  return {
    getSnapshot: () => snapshot,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    load() {
      if (loadPromise) return loadPromise;
      loadPromise = (async () => {
        let loaded = defaultPrefs();
        try {
          const raw = await storage.get(PREF_KEY);
          if (raw !== undefined && raw !== null) loaded = sanitizePrefs(raw);
        } catch { /* fail safe to defaults */ }
        snapshot = { ...snapshot, loaded: true, prefs: dirty ? snapshot.prefs : loaded };
        emit();
        return snapshot.prefs;
      })();
      return loadPromise;
    },
    setShape(shape) { return commit(setPrefsShape(snapshot.prefs, shape)); },
    updateAccount(key, patch) { return commit(updateAccountPrefs(snapshot.prefs, key, patch)); },
    flush() { return writeChain; },
  };
}
/* ---------- safe provider / window normalization ---------- */

export function remainingPercent(usedPercent) {
  return typeof usedPercent === 'number' && Number.isFinite(usedPercent)
    ? Math.max(0, Math.min(100, 100 - usedPercent))
    : null;
}

export function normalizeWindow(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const label = sanitizeLabel(raw.label, 'Window', 48);
  const usedPercent = safePercent(raw.used_percent);
  const scope = raw.scope === 'account' || raw.scope === 'model' ? raw.scope : 'unknown';
  return { label, usedPercent, remainingPercent: remainingPercent(usedPercent), scope, resetsAt: safeIso(raw.resets_at) };
}

export function windowState(window, now) {
  if (!window) return 'missing';
  if (window.resetsAt) {
    const reset = Date.parse(window.resetsAt);
    if (Number.isFinite(reset) && reset <= now) return 'stale';
  }
  return window.usedPercent === null || window.usedPercent === undefined ? 'missing' : 'live';
}

export function normalizeLastKnown(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const expiresAt = safeIso(raw.expires_at);
  if (!expiresAt) return null;
  return {
    asOf: safeIso(raw.as_of),
    expiresAt,
    retryAt: safeIso(raw.retry_at),
    reason: sanitizeLabel(raw.reason, '', 80),
    windows: Array.isArray(raw.windows) ? raw.windows.map(normalizeWindow).filter(Boolean) : [],
  };
}

export function lastKnownVisible(lastKnown, now) {
  if (!lastKnown || !lastKnown.expiresAt) return false;
  const expires = Date.parse(lastKnown.expiresAt);
  return Number.isFinite(expires) && expires > now;
}

export function accountCondition(provider, account, now) {
  if (!account) return 'unknown';
  if (provider?.authenticated === false || account.state === 'unavailable') return 'auth-unavailable';
  if (account.state === 'unknown') return 'unknown';
  if (account.resetsAt) {
    const reset = Date.parse(account.resetsAt);
    if (Number.isFinite(reset) && reset <= now) return 'stale';
  }
  if (account.state === 'limited') return 'limited';
  if (account.state === 'ready') return 'live';
  return 'unknown';
}

export function normalizeLimit(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const scope = raw.scope === 'account' || raw.scope === 'models' ? raw.scope : null;
  if (!scope) return null;
  return { scope, resetsAt: safeIso(raw.resets_at) };
}

export async function normalizeProviders(raw, scope, observedAt) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const rawProviders = Array.isArray(source.providers) ? source.providers.filter((p) => p && typeof p === 'object') : [];
  const slugCounts = new Map();
  for (const p of rawProviders) {
    if (typeof p.slug === 'string' && p.slug) slugCounts.set(p.slug, (slugCounts.get(p.slug) || 0) + 1);
  }
  let topSlug = null;
  if (typeof source.provider === 'string') topSlug = source.provider;
  else if (source.provider && typeof source.provider === 'object' && typeof source.provider.slug === 'string') topSlug = source.provider.slug;
  const anyFlagged = rawProviders.some((p) => p.is_current === true);
  const scopePrefix = `${scope.connectionId}\u0000${scope.profile}\u0000${scope.targetProfile ?? ''}\u0000`;
  const providers = [];
  for (let idx = 0; idx < rawProviders.length; idx += 1) {
    const p = rawProviders[idx];
    const rawSlug = typeof p.slug === 'string' && p.slug ? p.slug : null;
    const stableProvider = rawSlug !== null && slugCounts.get(rawSlug) === 1;
    const displaySlug = sanitizeLabel(rawSlug, `provider-${idx + 1}`, 40);
    const name = sanitizeLabel(p.name, displaySlug, 72);
    const providerKey = stableProvider ? await hashText(`${scopePrefix}provider:${rawSlug}`) : null;
    const flagged = p.is_current === true;
    const isCurrent = anyFlagged ? flagged : topSlug !== null && rawSlug === topSlug;
    const currentSource = isCurrent ? (flagged ? 'is_current' : 'top_level') : null;
    const authenticated = p.authenticated === false ? false : p.authenticated === true ? true : null;
    const usage = p.usage && typeof p.usage === 'object' ? p.usage : {};
    const accounts = [];
    let accountMode;
    if (Array.isArray(usage.accounts)) {
      if (usage.accounts.length === 0) {
        accountMode = 'none';
      } else {
        accountMode = 'pool';
        const rows = usage.accounts.filter((a) => a && typeof a === 'object');
        const idCounts = new Map();
        for (const a of rows) {
          const id = typeof a.id === 'string' && a.id ? a.id : (typeof a.id === 'number' && Number.isFinite(a.id) ? String(a.id) : null);
          if (id !== null) idCounts.set(id, (idCounts.get(id) || 0) + 1);
        }
        for (let ai = 0; ai < rows.length; ai += 1) {
          const a = rows[ai];
          const rawId = typeof a.id === 'string' && a.id ? a.id : (typeof a.id === 'number' && Number.isFinite(a.id) ? String(a.id) : null);
          const stable = stableProvider && rawId !== null && idCounts.get(rawId) === 1;
          const persistKey = stable ? await hashText(`${scopePrefix}account:${rawSlug}\u0000${rawId}`) : null;
          const windows = Array.isArray(a.windows) ? a.windows.map(normalizeWindow).filter(Boolean) : [];
          accounts.push({
            key: persistKey || `ephemeral:${idx}:${ai}`,
            persistKey,
            label: sanitizeLabel(a.label, `Account ${ai + 1}`, 72),
            state: ACCOUNT_STATES.has(a.state) ? a.state : 'unknown',
            resetsAt: safeIso(a.resets_at),
            windows,
          });
        }
      }
    } else {
      accountMode = 'single';
      const persistKey = stableProvider ? await hashText(`${scopePrefix}account:${rawSlug}\u0000single:`) : null;
      accounts.push({
        key: persistKey || `ephemeral:${idx}:single`,
        persistKey,
        label: name,
        state: authenticated === false ? 'unavailable' : 'ready',
        resetsAt: null,
        windows: Array.isArray(usage.windows) ? usage.windows.map(normalizeWindow).filter(Boolean) : [],
      });
    }
    providers.push({
      key: providerKey || `ephemeral-p:${idx}`,
      slug: displaySlug,
      name,
      authenticated,
      current: isCurrent,
      currentSource,
      limit: normalizeLimit(p.limit),
      accountMode,
      accounts,
      lastKnown: normalizeLastKnown(usage.last_known),
    });
  }
  const current = providers.find((p) => p.current) || null;
  return {
    observedAt: typeof observedAt === 'number' ? observedAt : null,
    currentProvider: current ? { name: current.name, source: current.currentSource } : null,
    providers,
  };
}

/* ---------- scoped focused-session reader ---------- */

const HOST_ATOM_FIELDS = ['profile', 'connectionId', 'gateway', 'focusedSessionOwner', 'focusedSessionId'];
const noopUnsubscribe = () => {};
// Stable atom-shaped fallback for a missing host.state atom (nanostores useStore-compatible).
const MISSING_HOST_ATOM = {
  value: undefined,
  get() { return undefined; },
  listen() { return noopUnsubscribe; },
  subscribe() { return noopUnsubscribe; },
};
function isAtomLike(store) {
  return !!(store && typeof store === 'object' && typeof store.get === 'function' && typeof store.listen === 'function');
}
function readAtomValue(store) {
  if (isAtomLike(store)) { try { return store.get(); } catch { return undefined; } }
  if (store && typeof store === 'object' && 'value' in store) return store.value;
  return store;
}
function readHostState(host) {
  const raw = host?.state;
  if (!raw || typeof raw !== 'object') return {};
  if (isAtomLike(raw)) {
    try { const value = raw.get(); return value && typeof value === 'object' ? value : {}; } catch { return {}; }
  }
  const out = {};
  for (const key of HOST_ATOM_FIELDS) {
    if (Object.hasOwn(raw, key)) out[key] = readAtomValue(raw[key]);
  }
  return out;
}
function selectHostAtoms(host) {
  const state = host?.state && typeof host.state === 'object' ? host.state : null;
  const chosen = {};
  for (const key of HOST_ATOM_FIELDS) {
    const candidate = state ? state[key] : null;
    chosen[key] = isAtomLike(candidate) ? candidate : MISSING_HOST_ATOM;
  }
  return chosen;
}

function validOwner(o) {
  return !!(o && typeof o.connectionId === 'string' && o.connectionId && typeof o.profile === 'string' && o.profile);
}

function publicOwner(owner) {
  return { connectionId: sanitizeLabel(owner.connectionId, '', 72), profile: sanitizeLabel(owner.profile, '', 72) };
}

function withTimeout(factory, timeoutMs) {
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => { const e = new Error('timeout'); e.code = 'MAM_TIMEOUT'; reject(e); }, timeoutMs);
  });
  return Promise.race([Promise.resolve().then(factory), timeout]).finally(() => clearTimeout(timer));
}

export function normalizeSessionUsage(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
  return { calls: num(src.calls), input: num(src.input), output: num(src.output), total: num(src.total) };
}

export async function readFocusedSession({ host, owner, sessionId, timeoutMs = REQUEST_TIMEOUT_MS, signal, isCurrent = () => true, now = () => Date.now() } = {}) {
  if (!validOwner(owner)) return { status: 'no-owner', checkedAt: now() };
  if (typeof sessionId !== 'string' || !sessionId) return { status: 'no-session', ownerScope: publicOwner(owner), checkedAt: now() };
  const ownerScope = publicOwner(owner);
  const stillCurrent = () => !signal?.aborted && isCurrent();
  if (!stillCurrent()) return { status: 'stale', ownerScope, checkedAt: now() };
  // Modern Hermes Desktop exports host.state.focusedUsage as a readonly nanostores atom for the focused tile;
  // require an exact focusedSessionOwner/sessionId match before trusting it, and keep the legacy RPC path otherwise.
  if (isAtomLike(host?.state?.focusedUsage)) {
    const atomState = readHostState(host);
    const focusedOwner = atomState.focusedSessionOwner;
    const ownerMatch = validOwner(focusedOwner) && focusedOwner.connectionId === owner.connectionId && focusedOwner.profile === owner.profile;
    const idMatch = typeof atomState.focusedSessionId === 'string' && atomState.focusedSessionId === sessionId;
    if (!ownerMatch || !idMatch) return { status: 'stale', ownerScope, checkedAt: now() };
    const usage = readAtomValue(host?.state?.focusedUsage);
    if (!stillCurrent()) return { status: 'stale', ownerScope, checkedAt: now() };
    return { status: 'ok', ownerScope, usage: normalizeSessionUsage(usage), observedAt: now() };
  }
  let routes = [];
  try {
    routes = typeof host?.profileRoutes === 'function' ? await host.profileRoutes() : [];
    if (!Array.isArray(routes)) routes = [];
  } catch { routes = []; }
  if (!stillCurrent()) return { status: 'stale', ownerScope, checkedAt: now() };
  const exact = routes.find((r) => r && typeof r === 'object' && r.connectionId === owner.connectionId && r.profile === owner.profile);
  const state = readHostState(host);
  const activeOwner = { connectionId: state.connectionId, profile: state.profile };
  const isActive = validOwner(activeOwner) && activeOwner.connectionId === owner.connectionId && activeOwner.profile === owner.profile;
  let request;
  if (exact) {
    if (typeof host?.requestProfile !== 'function') return { status: 'error', errorCode: 'route_unavailable', ownerScope, checkedAt: now() };
    request = () => host.requestProfile(exact, 'session.usage', { session_id: sessionId }, timeoutMs);
  } else if (isActive && typeof host?.request === 'function') {
    request = () => host.request('session.usage', { session_id: sessionId }, timeoutMs);
  } else {
    return { status: 'no-route', ownerScope, checkedAt: now() };
  }
  try {
    const raw = await withTimeout(request, timeoutMs);
    if (!stillCurrent()) return { status: 'stale', ownerScope, checkedAt: now() };
    return { status: 'ok', ownerScope, usage: normalizeSessionUsage(raw), observedAt: now() };
  } catch (error) {
    if (!stillCurrent()) return { status: 'stale', ownerScope, checkedAt: now() };
    return { status: 'error', errorCode: error?.code === 'MAM_TIMEOUT' ? 'timeout' : 'request_failed', ownerScope, checkedAt: now() };
  }
}

/* ---------- scoped host reads (allowlisted, bounded, abort-aware) ---------- */

export const MODEL_OPTIONS_PARAMS = Object.freeze({ explicit_only: true, include_unconfigured: false });
const ALLOWED_RPC_METHODS = new Set(['model.options', 'session.usage']);

function normalizeHostState(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const owner = src.focusedSessionOwner;
  const focusedOwner = validOwner(owner) ? { connectionId: owner.connectionId, profile: owner.profile } : null;
  const connectionId = typeof src.connectionId === 'string' && src.connectionId ? src.connectionId : null;
  const profile = typeof src.profile === 'string' && src.profile ? src.profile : null;
  return {
    connectionId,
    profile,
    gateway: src.gateway === 'open' ? 'open' : 'closed',
    focusedSessionOwner: focusedOwner,
    focusedSessionId: typeof src.focusedSessionId === 'string' && src.focusedSessionId ? src.focusedSessionId : null,
  };
}

function activeScope(state) {
  return state.connectionId && state.profile ? { connectionId: state.connectionId, profile: state.profile } : null;
}

function sameActiveScope(state, scope) {
  return !!(scope && state && state.connectionId === scope.connectionId && state.profile === scope.profile);
}

function scopeSource(scope) {
  return JSON.stringify([scope.connectionId, scope.profile]);
}

function workspaceLabels(descriptor) {
  const label = sanitizeLabel(descriptor.profile, 'Workspace', 48);
  const other = typeof descriptor.targetProfile === 'string' && descriptor.targetProfile && descriptor.targetProfile !== descriptor.profile
    ? sanitizeLabel(descriptor.targetProfile, '', 48) : '';
  return { label, detail: other };
}

function safeDescriptor(route) {
  if (!route || typeof route !== 'object') return null;
  if (typeof route.connectionId !== 'string' || !route.connectionId) return null;
  if (typeof route.profile !== 'string' || !route.profile) return null;
  return {
    connectionId: route.connectionId,
    profile: route.profile,
    targetProfile: typeof route.targetProfile === 'string' && route.targetProfile ? route.targetProfile : null,
  };
}

function routeErrorCode(error) {
  if (error?.code === 'MAM_TIMEOUT') return 'timeout';
  if (error?.code === 'MAM_METHOD') return 'method_blocked';
  return 'request_failed';
}

function assertAllowedMethod(method) {
  if (!ALLOWED_RPC_METHODS.has(method)) {
    const err = new Error('method blocked');
    err.code = 'MAM_METHOD';
    throw err;
  }
}

async function prepareJob(descriptor, active, source, index) {
  const key = await hashText(JSON.stringify([descriptor.connectionId, descriptor.profile, descriptor.targetProfile ?? '']));
  const labels = workspaceLabels(descriptor);
  return {
    descriptor,
    routeKey: key || `unavailable-${index}`,
    workspaceLabel: labels.label,
    workspaceDetail: labels.detail,
    isActive: active,
    source,
  };
}

function errorEntry(job, errorCode, checkedAt) {
  return {
    routeKey: job.routeKey,
    workspaceLabel: job.workspaceLabel,
    workspaceDetail: job.workspaceDetail,
    isActive: job.isActive,
    source: job.source,
    status: 'error',
    errorCode,
    providers: [],
    currentProvider: null,
    observedAt: null,
    checkedAt,
  };
}

async function executeModelJob({ job, host, timeoutMs, signal, stillCurrent, now }) {
  if (!stillCurrent()) return null;
  let raw;
  try {
    assertAllowedMethod('model.options');
    const params = { ...MODEL_OPTIONS_PARAMS };
    const factory = job.source === 'active_fallback'
      ? () => host.request('model.options', params, timeoutMs)
      : () => host.requestProfile(job.descriptor, 'model.options', params, timeoutMs);
    if (job.source === 'active_fallback' ? typeof host?.request !== 'function' : typeof host?.requestProfile !== 'function') {
      return errorEntry(job, 'route_unavailable', now());
    }
    raw = await withTimeout(factory, timeoutMs);
  } catch (error) {
    if (!stillCurrent()) return null;
    return errorEntry(job, routeErrorCode(error), now());
  }
  if (!stillCurrent()) return null;
  const observedAt = now();
  const normalized = await normalizeProviders(raw, job.descriptor, observedAt);
  return {
    routeKey: job.routeKey,
    workspaceLabel: job.workspaceLabel,
    workspaceDetail: job.workspaceDetail,
    isActive: job.isActive,
    source: job.source,
    status: 'ok',
    errorCode: null,
    providers: normalized.providers,
    currentProvider: normalized.currentProvider,
    observedAt,
    checkedAt: observedAt,
  };
}

export async function readActiveModelOptions({ host, scope, scopeKey, timeoutMs = REQUEST_TIMEOUT_MS, signal, isCurrent = () => true, now = () => Date.now() } = {}) {
  const empty = { scopeKey, observedAt: null, lastReadAt: null, currentProvider: null, routes: [], errorCode: null, stale: false };
  if (!validOwner(scope)) return { ...empty, errorCode: 'no_active', checkedAt: now() };
  const stillCurrent = () => !signal?.aborted && isCurrent() && sameActiveScope(readHostState(host), scope);
  if (!stillCurrent()) return { ...empty, stale: true };
  let routes = [];
  try { routes = typeof host?.profileRoutes === 'function' ? await host.profileRoutes() : []; } catch { routes = []; }
  if (!Array.isArray(routes)) routes = [];
  if (!stillCurrent()) return { ...empty, stale: true };
  const exact = routes.map(safeDescriptor).find((r) => r && r.connectionId === scope.connectionId && r.profile === scope.profile);
  let descriptor = null;
  let source = 'profile';
  if (exact) descriptor = { ...exact, targetProfile: exact.targetProfile ?? null };
  else if (typeof host?.request === 'function') { descriptor = { connectionId: scope.connectionId, profile: scope.profile, targetProfile: null }; source = 'active_fallback'; }
  else return { ...empty, errorCode: 'no_route', checkedAt: now() };
  const job = await prepareJob(descriptor, true, source, 0);
  const entry = await executeModelJob({ job, host, timeoutMs, signal, stillCurrent, now });
  if (!entry) return { ...empty, stale: true };
  const ok = entry.status === 'ok';
  return {
    scopeKey,
    observedAt: ok ? entry.observedAt : now(),
    lastReadAt: ok ? entry.observedAt : null,
    currentProvider: ok ? entry.currentProvider : null,
    routes: [entry],
    errorCode: ok ? null : entry.errorCode,
    stale: false,
  };
}

export async function readSweepModelOptions({
  host, scope, scopeKey, timeoutMs = REQUEST_TIMEOUT_MS, totalTimeoutMs = SWEEP_TIMEOUT_MS,
  concurrency = 3, maxRoutes = MAX_SWEEP_ROUTES, signal, isCurrent = () => true, now = () => Date.now(),
} = {}) {
  const empty = { scopeKey, observedAt: null, lastReadAt: null, currentProvider: null, routes: [], omittedCount: 0, errorCode: null, stale: false };
  if (!validOwner(scope)) return { ...empty, errorCode: 'no_active', checkedAt: now() };
  const stillCurrent = () => !signal?.aborted && isCurrent() && sameActiveScope(readHostState(host), scope);
  if (!stillCurrent()) return { ...empty, stale: true };
  let rawRoutes = [];
  try { rawRoutes = typeof host?.profileRoutes === 'function' ? await host.profileRoutes() : []; } catch { rawRoutes = []; }
  if (!Array.isArray(rawRoutes)) rawRoutes = [];
  if (!stillCurrent()) return { ...empty, stale: true };
  const seen = new Set();
  const descriptors = [];
  for (const candidate of rawRoutes) {
    const d = safeDescriptor(candidate);
    if (!d) continue;
    const dedupe = JSON.stringify([d.connectionId, d.profile, d.targetProfile ?? '']);
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    descriptors.push(d);
  }
  if (!descriptors.some((d) => d.connectionId === scope.connectionId && d.profile === scope.profile) && typeof host?.request === 'function') {
    descriptors.push({ connectionId: scope.connectionId, profile: scope.profile, targetProfile: null, fallbackActive: true });
  }
  const omittedCount = Math.max(0, descriptors.length - maxRoutes);
  const selected = descriptors.slice(0, maxRoutes);
  if (!selected.length) return { ...empty, observedAt: now(), checkedAt: now(), scopeKey };
  const jobs = await Promise.all(selected.map((d, i) => {
    const isActive = d.connectionId === scope.connectionId && d.profile === scope.profile;
    const fallback = d.fallbackActive === true;
    const descriptor = { connectionId: d.connectionId, profile: d.profile, targetProfile: d.targetProfile ?? null };
    return prepareJob(descriptor, isActive, fallback ? 'active_fallback' : 'profile', i);
  }));
  const deadline = Date.now() + Math.max(1, totalTimeoutMs);
  const limit = Math.max(1, Math.min(3, Number.isFinite(concurrency) ? Math.floor(concurrency) : 3));
  const results = new Array(jobs.length);
  let cursor = 0;
  const worker = async () => {
    while (stillCurrent()) {
      const index = cursor;
      cursor += 1;
      if (index >= jobs.length) return;
      const job = jobs[index];
      const remaining = deadline - Date.now();
      if (remaining <= 0) { results[index] = errorEntry(job, 'timeout', now()); continue; }
      const budget = Math.max(1, Math.min(timeoutMs, remaining));
      results[index] = await executeModelJob({ job, host, timeoutMs: budget, signal, stillCurrent, now });
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, jobs.length) }, () => worker()));
  if (!stillCurrent()) return { ...empty, stale: true };
  for (let i = 0; i < jobs.length; i += 1) if (!results[i]) results[i] = errorEntry(jobs[i], 'timeout', now());
  const entries = results.filter(Boolean);
  const observedAt = now();
  const okEntries = entries.filter((e) => e.status === 'ok');
  const lastReadAt = okEntries.length ? Math.max(...okEntries.map((e) => e.observedAt)) : null;
  const activeEntry = entries.find((e) => e.isActive) || null;
  return {
    scopeKey,
    observedAt,
    lastReadAt,
    currentProvider: activeEntry?.status === 'ok' ? activeEntry.currentProvider : null,
    routes: entries,
    omittedCount,
    errorCode: entries.some((e) => e.status === 'ok') ? null : 'requests_failed',
    checkedAt: observedAt,
    stale: false,
  };
}

/* ---------- EN/KO copy and display helpers ---------- */

export const MESSAGES = {
  en: {
    localeTag: 'en-US',
    title: 'Hermes MAM (Multi-Account Manager)', tagline: 'Account allowance overview', workspaces: 'Workspaces', allWorkspaces: 'All workspaces',
    workspaceFocus: 'Workspace display focus', currentProvider: 'Current provider', currentProviderUnknown: 'Not reported by host',
    displayOnly: 'Display only — does not switch accounts.', accountControls: 'Account controls',
    refresh: 'Refresh', refreshing: 'Refreshing…', readAt: 'Read on this device: {time}', readAttempt: 'Last attempt: {time}', neverRead: 'Not read yet',
    localObservation: 'Local observation time, not provider effective time.',
    offline: 'Offline', offlineDetail: 'The host gateway is not open. Readings are paused and no polling runs.',
    error: 'Read error', errorDetail: 'The host did not return a usable reading. No cached number is shown as live.',
    loading: 'Loading…', loadingRoutes: 'Reading workspace routes…', noRoutes: 'No workspaces reported',
    noRoutesDetail: 'The host returned no profile routes, so no quota read was attempted.',
    allHidden: 'All accounts hidden', allHiddenChip: 'All hidden', allHiddenNote: 'Every account is hidden. The chip remains available and hidden accounts can be restored in this popover.',
    hiddenAccounts: 'Hidden accounts ({count})', hideAccount: 'Hide', showAccount: 'Show', pin: 'Add to comparison', unpin: 'Remove from comparison', pinned: 'In comparison',
    pinHint: 'Select one more visible account to compare.', compare: 'Compare accounts',
    rename: 'Rename', displayName: 'Display name',
    displayNameHelper: 'This name appears only in MAM.',
    save: 'Save', cancel: 'Cancel', resetAlias: 'Reset',
    compareEmpty: 'Select one more visible account to compare.', noWindows: 'No windows reported', noAccounts: 'No account rows reported',
    singleProfile: 'Single-profile reading', accountPool: 'Account pool', accountAlias: 'Personal display alias',
    aliasPlaceholder: 'Local alias (emails masked)', unstableIdentity: 'Account identity is missing or duplicated; preferences are disabled for this row.',
    shape: 'Display style', shapePercentage: 'Percentage', shapeBar: 'Bar', shapeRing: 'Ring', shapeGroup: 'Quota display style',
    scopeAccount: 'Account scope', scopeModel: 'Model scope', scopeUnknown: 'Scope not reported', resets: 'Resets {time}', resetUnknown: 'Reset time not reported',
    resetPassed: 'Reset time passed', stale: 'Stale', staleDetail: 'Reset time has passed. Refresh for a current reading.',
    notReported: 'Not reported', missing: 'Missing', limited: 'Limited', statusLimited: 'Rate limited', resetsLimit: 'Limit resets {time}',
    unknown: 'Unknown', unknownDetail: 'The provider did not report a usable account state.', authUnavailable: 'Authentication unavailable',
    authDetail: 'Reconnect this account in Hermes Connections. MAM cannot start sign-in.', openConnections: 'Open Connections',
    lastKnown: 'Last known (not live)', lastKnownDetail: 'From {as} · expires {until}', lastKnownReason: 'Reason: {reason}',
    providerLimit: 'Provider limit ({scope})', providerLimitResets: 'resets {time}', providerScopeAccount: 'account', providerScopeModels: 'models',
    focusedChat: 'Focused chat', focusedChatHint: 'Current session activity only. These counters are not quota and are never attributed to an account.',
    noFocusedChat: 'No focused chat', noFocusedChatDetail: 'The host reports no focused session owner or session ID. No ambient session was substituted.',
    chatNoRoute: 'No matching workspace route for the focused chat owner. No request was sent.', chatError: 'The focused-session usage read failed. No counters are shown as live.',
    chatScope: 'Owner workspace: {owner}', chatCalls: 'Calls', chatInput: 'Input', chatOutput: 'Output', chatTotal: 'Total', chatNotReported: 'Not reported',
    chatStale: 'Chat owner changed while reading; the stale result was discarded.', chatUnavailable: 'Unavailable',
    chipAria: 'Hermes MAM: {summary}. Open display popover.', close: 'Close', scope: 'Scope', provider: 'Provider', accounts: 'Accounts',
    percentRemaining: '{percent} remaining', percentRemainingUnderOne: '<1% remaining',
    summaryLive: '{name} {percent} · {window}', summaryLimited: '{name} limited', summaryStale: '{name} stale', summaryUnknown: '{name} unknown',
    summaryAuth: '{name} auth unavailable', summaryNoWindows: '{name} no windows', summaryMissing: '{name} value missing',
    summaryNoAccounts: 'No accounts', summaryLoading: 'Loading', summaryError: 'Read error', summaryOffline: 'Offline', summaryAllHidden: 'All hidden',
    summaryNoRoutes: 'No workspaces', popoverTitle: 'MAM display',
    settingsAndStyle: 'Display style', details: 'Window details', readErrors: 'Some workspaces could not be read', omitted: '{count} additional workspaces were not read in this bounded sweep.',
    noRouteForAccount: 'No persisted display preferences for this unstable row.', profileFallback: 'Workspace', windowFallback: 'Window',
    currentBadge: 'Current provider', workspaceActive: 'Active workspace',
    accountHidden: 'Hidden', noPinnedAccounts: 'No visible pinned accounts yet.', chatNoSession: 'Focused profile present, but no session ID was reported.',
    aboutTitle: 'Privacy and limits', aboutReads: 'Reads are limited to provider model options and focused-session usage counters through host-profile routes. MAM never fetches transcripts or runs background work without a mounted view.',
    aboutStorage: 'Only bounded aliases, comparison choices, visibility and one display style are saved under hermes-mam.prefs.v1 in plugin storage. No credentials, emails, transcripts or raw provider payloads are stored.',
    aboutLimits: 'No historical usage route is available; only the current focused session is counted, and those counters are not quota.',
    aboutNoActive: 'MAM cannot change accounts. Connection repair is handed off to Hermes Connections.',
    shapeFor: 'Display style for quota readings',
    hiddenLabel: 'Hidden', noProviders: 'No providers reported', noActiveWorkspace: 'No active workspace reported',
  },
  ko: {
    localeTag: 'ko-KR',
    title: 'Hermes MAM (다중 계정 관리자)', tagline: '계정별 한도 현황', workspaces: '워크스페이스', allWorkspaces: '모든 워크스페이스',
    workspaceFocus: '워크스페이스 표시 초점', currentProvider: '현재 공급자', currentProviderUnknown: '호스트가 보고하지 않음',
    displayOnly: '표시 전용 — 계정을 전환하지 않습니다.', accountControls: '계정 설정',
    refresh: '새로고침', refreshing: '새로고침 중…', readAt: '이 기기에서 읽은 시각: {time}', readAttempt: '마지막 시도: {time}', neverRead: '아직 읽지 않음',
    localObservation: '공급자 적용 시각이 아닌 로컬 관측 시각입니다.',
    offline: '오프라인', offlineDetail: '호스트 게이트웨이가 열려 있지 않습니다. 판독을 멈췄고 폴링도 실행되지 않습니다.',
    error: '읽기 오류', errorDetail: '호스트가 사용할 수 있는 판독값을 반환하지 않았습니다. 캐시된 숫자를 실시간으로 표시하지 않습니다.',
    loading: '불러오는 중…', loadingRoutes: '워크스페이스 경로를 읽는 중…', noRoutes: '보고된 워크스페이스 없음',
    noRoutesDetail: '호스트가 프로필 경로를 반환하지 않아 한도 읽기를 시도하지 않았습니다.',
    allHidden: '모든 계정 숨김', allHiddenChip: '모두 숨김', allHiddenNote: '모든 계정이 숨겨졌습니다. 칩은 계속 사용할 수 있으며 이 팝오버에서 숨긴 계정을 복원할 수 있습니다.',
    hiddenAccounts: '숨긴 계정 ({count})', hideAccount: '숨기기', showAccount: '표시', pin: '비교에 추가', unpin: '비교에서 제외', pinned: '비교 선택됨',
    pinHint: '비교하려면 표시된 계정을 하나 더 선택하세요.', compare: '계정 비교',
    rename: '이름 변경', displayName: '표시 이름',
    displayNameHelper: 'MAM에만 표시되는 이름입니다.',
    save: '저장', cancel: '취소', resetAlias: '기본값',
    compareEmpty: '비교할 표시 계정을 하나 더 선택하세요.', noWindows: '보고된 창 없음', noAccounts: '보고된 계정 행 없음',
    singleProfile: '단일 프로필 판독', accountPool: '계정 풀', accountAlias: '개인 표시 별칭',
    aliasPlaceholder: '로컬 별칭 (이메일 마스킹)', unstableIdentity: '계정 식별자가 없거나 중복되어 이 행의 표시 설정을 저장할 수 없습니다.',
    shape: '표시 방식', shapePercentage: '백분율', shapeBar: '막대', shapeRing: '링', shapeGroup: '한도 표시 방식',
    scopeAccount: '계정 범위', scopeModel: '모델 범위', scopeUnknown: '범위 보고되지 않음', resets: '초기화 {time}', resetUnknown: '초기화 시각 보고되지 않음',
    resetPassed: '초기화 시각 경과', stale: '오래됨', staleDetail: '초기화 시각이 지났습니다. 현재 값을 보려면 새로고침하세요.',
    notReported: '보고되지 않음', missing: '값 없음', limited: '제한됨', statusLimited: '사용 제한', resetsLimit: '제한 해제 {time}',
    unknown: '알 수 없음', unknownDetail: '공급자가 사용 가능한 계정 상태를 보고하지 않았습니다.', authUnavailable: '인증 사용 불가',
    authDetail: 'Hermes 연결에서 이 계정을 다시 연결하세요. MAM은 로그인을 시작할 수 없습니다.', openConnections: '연결 열기',
    lastKnown: '마지막 확인값 (실시간 아님)', lastKnownDetail: '{as} 기준 · {until} 만료', lastKnownReason: '사유: {reason}',
    providerLimit: '공급자 한도 ({scope})', providerLimitResets: '{time} 초기화', providerScopeAccount: '계정', providerScopeModels: '모델',
    focusedChat: '현재 대화', focusedChatHint: '현재 대화의 활동만 표시합니다. 이 수치는 한도가 아니며 어떤 계정에도 귀속되지 않습니다.',
    noFocusedChat: '현재 대화 없음', noFocusedChatDetail: '호스트가 현재 대화의 프로필이나 대화 ID를 보고하지 않았습니다. 다른 대화로 대체하지 않았습니다.',
    chatNoRoute: '현재 대화의 프로필과 일치하는 워크스페이스 경로가 없습니다. 요청을 보내지 않았습니다.', chatError: '현재 대화의 사용량 요청에 실패했습니다. 수치를 실시간으로 표시하지 않습니다.',
    chatScope: '프로필: {owner}', chatCalls: '요청', chatInput: '입력', chatOutput: '출력', chatTotal: '합계', chatNotReported: '보고되지 않음',
    chatStale: '읽는 중 현재 대화의 프로필이 바뀌어 이전 결과를 버렸습니다.', chatUnavailable: '사용 불가',
    chipAria: 'Hermes MAM: {summary}. 표시 팝오버 열기.', close: '닫기', scope: '범위', provider: '공급자', accounts: '계정',
    percentRemaining: '{percent} 남음', percentRemainingUnderOne: '<1% 남음',
    summaryLive: '{name} {percent} · {window}', summaryLimited: '{name} 제한됨', summaryStale: '{name} 오래됨', summaryUnknown: '{name} 알 수 없음',
    summaryAuth: '{name} 인증 사용 불가', summaryNoWindows: '{name} 창 없음', summaryMissing: '{name} 값 없음',
    summaryNoAccounts: '계정 없음', summaryLoading: '불러오는 중', summaryError: '읽기 오류', summaryOffline: '오프라인', summaryAllHidden: '모두 숨김',
    summaryNoRoutes: '워크스페이스 없음', popoverTitle: 'MAM 표시',
    settingsAndStyle: '표시 방식', details: '창 세부정보', readErrors: '일부 워크스페이스를 읽지 못했습니다', omitted: '이 제한된 조회에서 워크스페이스 {count}개를 더 읽지 않았습니다.',
    noRouteForAccount: '불안정한 행에는 저장된 표시 설정이 없습니다.', profileFallback: '워크스페이스', windowFallback: '창',
    currentBadge: '현재 공급자', workspaceActive: '활성 워크스페이스',
    accountHidden: '숨김', noPinnedAccounts: '아직 표시할 고정 계정이 없습니다.', chatNoSession: '현재 대화 프로필은 있지만 대화 ID가 보고되지 않았습니다.',
    aboutTitle: '개인정보와 한계', aboutReads: '읽기는 호스트 프로필 경로를 통한 공급자 모델 옵션과 현재 대화 사용량 수치로 제한됩니다. MAM은 대화 기록을 가져오거나 마운트된 화면 없이 백그라운드 작업을 하지 않습니다.',
    aboutStorage: '제한된 별칭, 비교 목록, 표시 여부, 표시 방식 하나만 플러그인 저장소의 hermes-mam.prefs.v1에 저장됩니다. 자격 증명, 이메일, 대화 기록, 원시 공급자 응답은 저장하지 않습니다.',
    aboutLimits: '과거 사용량 경로가 없으므로 현재 대화만 계산하며 이 수치는 한도가 아닙니다.',
    aboutNoActive: 'MAM은 계정을 변경할 수 없습니다. 연결 복구는 Hermes 연결 화면으로 넘깁니다.',
    shapeFor: '한도 판독값 표시 방식',
    hiddenLabel: '숨김', noProviders: '보고된 공급자 없음', noActiveWorkspace: '보고된 활성 워크스페이스 없음',
  },
};

// Context i18n bundles may expose dynamic copy as functions invoked by t(key, vars).
// Wrap every template string once so register() receives (...args)-compatible functions.
for (const bundle of Object.values(MESSAGES)) {
  for (const [key, value] of Object.entries(bundle)) {
    if (typeof value !== 'string' || !/\{[a-zA-Z0-9_]+\}/.test(value)) continue;
    bundle[key] = (...args) => {
      const vars = args[0] && typeof args[0] === 'object' ? args[0] : {};
      return value.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name) => (Object.hasOwn(vars, name) ? String(vars[name]) : match));
    };
  }
}

export function localeInfo(locale) {
  const raw = typeof locale === 'string' ? locale.toLowerCase() : 'en';
  if (raw.startsWith('ko')) return { code: 'ko', tag: 'ko-KR', dict: MESSAGES.ko };
  if (raw.startsWith('ru')) return { code: 'ru', tag: 'ru-RU', dict: MESSAGES.en };
  return { code: 'en', tag: 'en-US', dict: MESSAGES.en };
}

export function resolveLocaleInfo(raw) {
  const info = typeof raw === 'function' ? { t: raw }
    : Array.isArray(raw) ? { t: raw[0], locale: typeof raw[1] === 'string' ? raw[1] : raw[1]?.locale }
      : raw;
  let locale = info?.locale ?? info?.language ?? info?.lang ?? null;
  if (!locale && info && typeof info.t === 'function') {
    try {
      const tag = info.t('localeTag');
      if (typeof tag === 'string' && tag && tag !== 'localeTag') locale = tag;
    } catch { /* fall back to bundled copy */ }
  }
  return localeInfo(locale || 'en');
}

export function translate(dict, key, vars) {
  const entry = dict[key] ?? MESSAGES.en[key] ?? key;
  if (typeof entry === 'function') return String(entry(vars || {}));
  let text = String(entry);
  if (vars) for (const [name, value] of Object.entries(vars)) text = text.replaceAll(`{${name}}`, String(value));
  return text;
}

export function formatLocalTime(value, tag) {
  const date = typeof value === 'number' ? new Date(value) : new Date(typeof value === 'string' ? value : NaN);
  if (!Number.isFinite(date.getTime())) return null;
  try { return new Intl.DateTimeFormat(tag, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(date); }
  catch { return date.toISOString().slice(0, 16).replace('T', ' '); }
}

export function displayNameFor(provider, account, prefs) {
  const row = account.persistKey ? prefs.accounts[account.persistKey] : null;
  return row?.alias || account.label || provider.name || provider.slug;
}

export function conciseProviderName(provider) {
  const raw = String(provider?.name || provider?.slug || '').replace(/\s*\([^)]*\)\s*$/, '').trim();
  if (!raw) return '';
  const word = raw.split(/\s+/)[0] || raw;
  return word.length > 14 ? `${word.slice(0, 13)}…` : word;
}

function remainingOfWindow(window) {
  return window ? remainingPercent(window.usedPercent) : null;
}

function tighterWindow(candidate, best, now) {
  if (!best) return true;
  const cr = remainingOfWindow(candidate);
  const br = remainingOfWindow(best);
  if (cr !== br) return cr < br;
  const ct = candidate?.resetsAt ? Date.parse(candidate.resetsAt) : NaN;
  const bt = best?.resetsAt ? Date.parse(best.resetsAt) : NaN;
  const cRank = Number.isFinite(ct) ? ct : Infinity;
  const bRank = Number.isFinite(bt) ? bt : Infinity;
  if (cRank !== bRank) return cRank < bRank;
  return String(candidate?.label || '').localeCompare(String(best?.label || '')) < 0;
}

export function selectAccountReading(provider, account, now) {
  if (!account) return { state: 'no-accounts', window: undefined };
  const condition = accountCondition(provider, account, now);
  if (condition === 'auth-unavailable') return { state: 'auth', window: undefined };
  if (condition === 'unknown') return { state: 'unknown', window: undefined };
  if (condition === 'limited') return { state: 'limited', window: undefined };
  if (condition === 'stale') return { state: 'stale', window: undefined };
  const windows = Array.isArray(account.windows) ? account.windows : [];
  let tightest;
  for (const candidate of windows) {
    if (!candidate || candidate.scope !== 'account') continue;
    if (windowState(candidate, now) !== 'live') continue;
    if (typeof candidate.usedPercent !== 'number' || !Number.isFinite(candidate.usedPercent)) continue;
    if (tighterWindow(candidate, tightest, now)) tightest = candidate;
  }
  if (tightest) return { state: 'live', window: { ...tightest, remainingPercent: remainingOfWindow(tightest) } };
  if (windows.some((w) => w && w.scope === 'account' && windowState(w, now) === 'stale')) return { state: 'stale', window: undefined };
  if (windows.length) return { state: 'missing', window: undefined };
  return { state: 'no-windows', window: undefined };
}

export function selectAccountReadings(data, prefs, now) {
  const routes = Array.isArray(data?.routes) ? data.routes.filter((r) => r.status === 'ok') : [];
  const all = [];
  for (const route of routes) for (const provider of route.providers) for (const account of provider.accounts) all.push({ route, provider, account });
  if (!all.length) return { state: 'no-accounts', allCount: 0, visible: [], readings: [] };
  const visible = all.filter(({ account }) => !(account.persistKey && prefs.accounts[account.persistKey]?.hidden === true));
  if (!visible.length) return { state: 'all-hidden', allCount: all.length, visible: [], readings: [] };
  const readings = visible.map(({ route, provider, account }) => ({
    route, provider, account, ...selectAccountReading(provider, account, now),
  }));
  readings.sort((a, b) => Number(a.state === 'no-windows') - Number(b.state === 'no-windows'));
  return { state: 'readings', allCount: all.length, visible, readings };
}

export function selectDisplayReading(data, prefs, now) {
  const multi = selectAccountReadings(data, prefs, now);
  if (multi.state !== 'readings') {
    return { state: multi.state, allCount: multi.allCount, visible: multi.visible, readings: multi.readings };
  }
  const live = multi.readings.filter((reading) => reading.state === 'live');
  let primary = live[0] || multi.readings[0];
  for (const reading of live) {
    const candidateRemaining = remainingOfWindow(reading.window);
    const primaryRemaining = remainingOfWindow(primary.window);
    if (candidateRemaining < primaryRemaining
      || (candidateRemaining === primaryRemaining && tighterWindow(reading.window, primary.window, now))) primary = reading;
  }
  return {
    ...primary, state: primary.state, allCount: multi.allCount, visible: multi.visible, readings: multi.readings,
  };
}

/* ---------- namespaced styles (host variables first, light-dark fallback) ---------- */

export const CSS_TEXT = `
.hermes-mam-scope, .hermes-mam-pop, .hermes-mam-chip {
  --mam-bg: var(--hermes-bg, var(--hermes-color-bg, var(--hermes-background, var(--background, light-dark(#ffffff, #141518)))));
  --mam-fg: var(--hermes-fg, var(--hermes-color-fg, var(--hermes-foreground, var(--ui-text, var(--foreground, light-dark(#181a1f, #f0f2f5))))));
  --mam-muted: var(--hermes-muted-fg, var(--hermes-color-muted-fg, var(--hermes-muted-foreground, var(--ui-text-secondary, var(--muted-foreground, light-dark(#5e6470, #b2b8c4))))));
  --mam-border: var(--hermes-border, var(--hermes-color-border, var(--ui-stroke-secondary, var(--border, light-dark(#d5d8de, #3a3f48)))));
  --mam-card: var(--hermes-card, var(--hermes-color-card, var(--card, light-dark(#f6f7f9, #1c1f24))));
  --mam-accent: var(--hermes-accent, var(--hermes-primary, var(--ui-accent, var(--primary, light-dark(#135c99, #83c0ff)))));
  --mam-accent-fg: var(--hermes-accent-fg, var(--hermes-primary-foreground, var(--primary-foreground, light-dark(#ffffff, #0b1724))));
  --mam-danger: var(--hermes-danger, var(--hermes-destructive, var(--destructive, light-dark(#a3251f, #ff9a92))));
  --mam-warn: var(--hermes-warning, var(--hermes-color-warning, light-dark(#845800, #ecc06a)));
  --mam-ok: var(--hermes-success, var(--hermes-color-success, light-dark(#17633a, #82d8a6)));
  color: var(--mam-fg);
  font: inherit;
  line-height: 1.4;
  overflow-wrap: anywhere;
}
.hermes-mam-scope { background: var(--mam-bg); width: 100%; max-width: 100%; min-width: 0; overflow-x: clip; }
.hermes-mam-scope, .hermes-mam-pop, .hermes-mam-chip, .hermes-mam-scope *, .hermes-mam-pop *, .hermes-mam-chip * { box-sizing: border-box; }
.hermes-mam-page { display: flex; flex-direction: column; gap: 12px; padding: 16px; width: 100%; max-width: 1120px; margin: 0 auto; min-width: 0; }
.hermes-mam-page h1 { font-size: 1.15rem; line-height: 1.25; margin: 0; font-weight: 650; }
.hermes-mam-page h2, .hermes-mam-pop h2 { font-size: 0.98rem; line-height: 1.3; margin: 0; font-weight: 650; }
.hermes-mam-page h3, .hermes-mam-pop h3 { font-size: 0.9rem; line-height: 1.3; margin: 0; font-weight: 650; }
.hermes-mam-header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; min-width: 0; }
.hermes-mam-muted { color: var(--mam-muted); font-size: 0.83rem; }
.hermes-mam-warn { color: var(--mam-warn); }
.hermes-mam-danger { color: var(--mam-danger); }
.hermes-mam-ok { color: var(--mam-ok); }
.hermes-mam-panel { background: var(--mam-card); border: 1px solid var(--mam-border); border-radius: 10px; padding: 12px; min-width: 0; display: flex; flex-direction: column; gap: 8px; }
.hermes-mam-stack { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.hermes-mam-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; min-width: 0; }
.hermes-mam-spread { justify-content: space-between; }
.hermes-mam-grow { flex: 1 1 150px; min-width: 0; }
.hermes-mam-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 250px), 1fr)); gap: 10px; align-items: start; min-width: 0; }
.hermes-mam-account { background: var(--mam-bg); border: 1px solid var(--mam-border); border-radius: 8px; padding: 10px; display: flex; flex-direction: column; gap: 8px; min-width: 0; container-type: inline-size; container-name: mam-account; }
.hermes-mam-account-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px; min-width: 0; }
.hermes-mam-account-name { font-weight: 650; min-width: 0; overflow-wrap: anywhere; }
.hermes-mam-badge { display: inline-flex; align-items: center; border: 1px solid var(--mam-border); border-radius: 999px; padding: 1px 7px; font-size: 0.76rem; line-height: 1.45; color: var(--mam-muted); white-space: normal; max-width: 100%; min-width: 0; overflow-wrap: anywhere; }
.hermes-mam-badge-strong { color: var(--mam-fg); border-color: var(--mam-accent); }
.hermes-mam-btn { font: inherit; font-size: 0.86rem; min-height: 32px; padding: 4px 10px; border: 1px solid var(--mam-border); border-radius: 8px; background: var(--mam-bg); color: var(--mam-fg); cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 5px; max-width: 100%; }
.hermes-mam-btn:hover:not(:disabled) { border-color: var(--mam-accent); }
.hermes-mam-btn:disabled { opacity: 0.55; cursor: not-allowed; }
.hermes-mam-btn[aria-pressed="true"] { background: var(--mam-accent); border-color: var(--mam-accent); color: var(--mam-accent-fg); }
.hermes-mam-btn-primary { background: var(--mam-accent); border-color: var(--mam-accent); color: var(--mam-accent-fg); }
.hermes-mam-btn-sm { min-height: 28px; font-size: 0.79rem; padding: 2px 8px; }
.hermes-mam-scope :focus-visible, .hermes-mam-pop :focus-visible, .hermes-mam-chip:focus-visible { outline: 2px solid var(--mam-accent); outline-offset: 2px; }
.hermes-mam-chip { font: inherit; font-size: 0.8rem; min-height: 28px; max-width: min(520px, 100%, calc(100vw - 24px)); min-width: 0; padding: 2px 8px; display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--mam-border); border-radius: 999px; background: var(--mam-bg); color: var(--mam-fg); cursor: pointer; overflow: hidden; }
.hermes-mam-chip-list { display: flex; align-items: center; gap: 6px; min-width: 0; flex: 0 1 auto; overflow: hidden; }
.hermes-mam-chip-state { flex: 0 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.hermes-mam-chip-label { flex: 0 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.hermes-mam-chip-glyph { flex: none; display: inline-flex; align-items: center; }
.hermes-mam-chip-value { flex: none; font-weight: 650; white-space: nowrap; }
.hermes-mam-status-item { display: inline-flex; align-items: center; gap: 4px; flex: none; min-width: 0; max-width: 210px; min-height: 20px; padding: 0 6px; border: 1px solid var(--mam-border); border-radius: 999px; background: var(--mam-card); }
.hermes-mam-status-name { flex: 0 1 auto; min-width: 0; max-width: 96px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hermes-mam-status-value { flex: none; font-weight: 650; white-space: nowrap; }
.hermes-mam-chip .hermes-mam-status-item .hermes-mam-bar { width: 20px; min-width: 20px; height: 5px; }
.hermes-mam-pop { padding: 12px; background: var(--mam-bg); border: 1px solid var(--mam-border); border-radius: 10px; width: min(390px, calc(100vw - 20px), var(--radix-popover-content-available-width, 390px)); max-width: calc(100vw - 16px); max-height: min(78vh, 700px); overflow-y: auto; overflow-x: clip; box-shadow: 0 6px 22px rgba(0, 0, 0, 0.22); display: flex; flex-direction: column; gap: 10px; z-index: 50; }
.hermes-mam-input { font: inherit; font-size: 0.86rem; width: 100%; max-width: 300px; min-width: 0; min-height: 32px; padding: 4px 8px; border: 1px solid var(--mam-border); border-radius: 8px; background: var(--mam-bg); color: var(--mam-fg); }
.hermes-mam-num { font-variant-numeric: tabular-nums; font-feature-settings: "tnum"; }
.hermes-mam-meter-row { display: grid; grid-template-columns: minmax(0, 1fr); align-items: start; gap: 6px 8px; min-width: 0; padding: 5px 0; border-top: 1px solid var(--mam-border); }
.hermes-mam-meter-row:first-child { border-top: 0; }
.hermes-mam-meter-main { display: flex; align-items: center; gap: 8px; min-width: 0; width: 100%; max-width: 100%; }
.hermes-mam-meter-bar .hermes-mam-meter-main { display: grid; grid-template-columns: minmax(0, 1fr); align-items: start; gap: 6px; }
.hermes-mam-meter-bar .hermes-mam-meter-main > .hermes-mam-bar { width: 100%; min-width: 0; }
.hermes-mam-pct { font-weight: 650; font-size: 1.05rem; flex: none; max-width: 100%; white-space: nowrap; }
.hermes-mam-bar { height: 8px; flex: 1 1 40px; min-width: min(40px, 100%); border-radius: 999px; background: var(--mam-card); border: 1px solid var(--mam-border); overflow: hidden; }
.hermes-mam-bar-fill { display: block; height: 100%; background: var(--mam-accent); }
.hermes-mam-ring { flex: none; display: inline-flex; }
.hermes-mam-chip .hermes-mam-bar { flex: none; width: 32px; min-width: 32px; height: 6px; }
.hermes-mam-chip .hermes-mam-ring { flex: none; width: 16px; height: 16px; }
.hermes-mam-window-meta { min-width: 0; }
.hermes-mam-window-label { font-size: 0.86rem; font-weight: 600; overflow-wrap: anywhere; }
@container mam-account (min-width: 23rem) {
  .hermes-mam-meter-row { grid-template-columns: 12rem minmax(0, 1fr); }
  .hermes-mam-meter-main { grid-column: 1; }
  .hermes-mam-window-meta { grid-column: 2; }
}
.hermes-mam-details { border-top: 1px solid var(--mam-border); padding-top: 8px; min-width: 0; }
.hermes-mam-details > summary { cursor: pointer; font-size: 0.84rem; font-weight: 600; }
.hermes-mam-alias-row { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.hermes-mam-alias-row label { font-size: 0.79rem; color: var(--mam-muted); }
.hermes-mam-workspace-filter { display: flex; flex-wrap: wrap; gap: 6px; min-width: 0; }
.hermes-mam-divider { border: 0; border-top: 1px solid var(--mam-border); margin: 2px 0; width: 100%; }
.hermes-mam-chat-panel { container-type: inline-size; container-name: mam-chat; }
.hermes-mam-chat-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; min-width: 0; }
.hermes-mam-chat-cell { background: var(--mam-bg); border: 1px solid var(--mam-border); border-radius: 8px; padding: 8px; min-width: 0; }
.hermes-mam-chat-value { font-size: 1.1rem; font-weight: 650; }
.hermes-mam-chat-compact { gap: 6px; }
.hermes-mam-chat-compact .hermes-mam-chat-cell { padding: 6px; }
.hermes-mam-chat-compact .hermes-mam-chat-value { font-size: 1rem; }
@container mam-chat (min-width: 26rem) {
  .hermes-mam-chat-panel:not(.hermes-mam-chat-compact) .hermes-mam-chat-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
}
.hermes-mam-summary-list { display: flex; flex-direction: column; min-width: 0; }
.hermes-mam-summary-row { display: grid; grid-template-columns: minmax(0, 1fr) fit-content(46%); align-items: start; gap: 8px; padding: 6px 0; border-top: 1px solid var(--mam-border); min-width: 0; font-size: 0.86rem; }
.hermes-mam-summary-row:first-child { border-top: 0; padding-top: 0; }
.hermes-mam-summary-name { min-width: 0; overflow-wrap: anywhere; }
.hermes-mam-summary-value { display: flex; flex-direction: column; align-items: flex-end; gap: 1px; min-width: 0; max-width: 100%; text-align: right; overflow-wrap: anywhere; }
.hermes-mam-summary-value strong, .hermes-mam-summary-period { max-width: 100%; overflow-wrap: anywhere; }
.hermes-mam-summary-row .hermes-mam-muted { font-size: inherit; }
.hermes-mam-control-row { display: flex; flex-direction: column; gap: 5px; min-width: 0; padding-top: 8px; border-top: 1px solid var(--mam-border); }
.hermes-mam-control-row:first-child { border-top: 0; padding-top: 0; }
.hermes-mam-svg-ring-text { font-size: 10px; fill: currentColor; font-variant-numeric: tabular-nums; }
@media (max-width: 420px) {
  .hermes-mam-page { padding: 10px; gap: 10px; }
  .hermes-mam-panel { padding: 10px; }
  .hermes-mam-btn { padding: 4px 8px; }
  .hermes-mam-grid { grid-template-columns: minmax(0, 1fr); }
}
`;

/* ---------- SDK runtime, hooks and UI ---------- */

const PAGE_PATH = '/hermes-mam';
const STATUS_BAR_AREA = 'statusBar.right';

function subscribeVisibility(onChange) {
  if (typeof document === 'undefined') return () => {};
  document.addEventListener('visibilitychange', onChange);
  return () => document.removeEventListener('visibilitychange', onChange);
}
function readVisibility() {
  return typeof document === 'undefined' ? true : document.visibilityState !== 'hidden';
}
function noopSubscribe() { return () => {}; }

function buildUi(ctx) {
  const rt = {
    host: SDK.host ?? ctx?.host ?? null,
    Button: SDK.Button || 'button',
    Input: SDK.Input || 'input',
    Popover: SDK.Popover,
    PopoverTrigger: SDK.PopoverTrigger,
    PopoverContent: SDK.PopoverContent,
    useQuery: SDK.useQuery,
    useValue: SDK.useValue,
    usePluginI18n: SDK.usePluginI18n,
    queryClient: SDK.queryClient ?? ctx?.queryClient ?? null,
    prefsStore: createPrefsStore(ctx.storage),
    prefsLoadStarted: false,
    ensurePrefs() {
      if (this.prefsLoadStarted) return;
      this.prefsLoadStarted = true;
      this.prefsStore.load();
    },
  };

  function useT() {
    const raw = typeof rt.usePluginI18n === 'function' ? rt.usePluginI18n(PLUGIN_ID) : null;
    const li = resolveLocaleInfo(raw);
    const externalT = typeof raw === 'function' ? raw
      : Array.isArray(raw) ? (typeof raw[0] === 'function' ? raw[0] : null)
        : (raw && typeof raw.t === 'function' ? raw.t : null);
    const t = useCallback((key, vars) => {
      if (externalT) {
        try {
          let external = externalT(key, vars);
          if (typeof external === 'string' && external && external !== key) {
            if (vars) for (const [name, value] of Object.entries(vars)) external = external.replaceAll(`{${name}}`, String(value));
            return external;
          }
        } catch { /* use bundled copy */ }
      }
      return translate(li.dict, key, vars);
    }, [externalT, li.code]);
    return { t, locale: li.code, tag: li.tag };
  }

  function usePrefs() {
    const snapshot = useSyncExternalStore(rt.prefsStore.subscribe, rt.prefsStore.getSnapshot, rt.prefsStore.getSnapshot);
    useEffect(() => { rt.ensurePrefs(); }, []);
    return snapshot;
  }

  function useHostAtom(store) {
    const atom = isAtomLike(store) ? store : MISSING_HOST_ATOM;
    if (typeof rt.useValue === 'function') return rt.useValue(atom);
    return useSyncExternalStore(
      useCallback((onChange) => {
        try { return atom.listen(() => onChange()); } catch { return noopUnsubscribe; }
      }, [atom]),
      useCallback(() => readAtomValue(atom), [atom]),
      () => undefined,
    );
  }

  function useHostState() {
    // host.state is a plain record of readonly atoms; hook each exact atom in stable order.
    const atoms = selectHostAtoms(rt.host);
    const profile = useHostAtom(atoms.profile);
    const connectionId = useHostAtom(atoms.connectionId);
    const gateway = useHostAtom(atoms.gateway);
    const focusedSessionOwner = useHostAtom(atoms.focusedSessionOwner);
    const focusedSessionId = useHostAtom(atoms.focusedSessionId);
    return normalizeHostState({ profile, connectionId, gateway, focusedSessionOwner, focusedSessionId });
  }

  function useVisibility() {
    return useSyncExternalStore(subscribeVisibility, readVisibility, () => true);
  }

  function useHash(source) {
    const [slot, setSlot] = useState({ source: null, key: null });
    useEffect(() => {
      if (source === null || source === undefined) { setSlot({ source: null, key: null }); return undefined; }
      let alive = true;
      setSlot((prev) => (prev.source === source ? prev : { source, key: null }));
      hashText(source).then((key) => { if (alive) setSlot({ source, key: key || null }); });
      return () => { alive = false; };
    }, [source]);
    if (source === null || source === undefined) return null;
    return slot.source === source ? slot.key : null;
  }

  function useNow(visible) {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
      if (!visible) return undefined;
      setNow(Date.now());
      const timer = setInterval(() => setNow(Date.now()), 60000);
      return () => clearInterval(timer);
    }, [visible]);
    return now;
  }

  function useSdkQuery(options) {
    if (typeof rt.useQuery === 'function') return rt.useQuery(options);
    return { data: undefined, isPending: true, isError: false, isFetching: false, refetch: async () => ({}) };
  }

  function useActiveData(visible) {
    const state = useHostState();
    const active = activeScope(state);
    const activeKey = useHash(active ? scopeSource(active) : null);
    const ref = useRef({ key: null, active: null });
    ref.current = { key: activeKey, active };
    const enabled = !!(visible && state.gateway === 'open' && active && activeKey);
    const query = useSdkQuery({
      queryKey: [QUERY_ROOT, 'quota', 'active', activeKey],
      queryFn: async ({ signal }) => {
        const scope = active;
        const boundKey = activeKey;
        return readActiveModelOptions({
          host: rt.host, scope, scopeKey: boundKey, timeoutMs: REQUEST_TIMEOUT_MS, signal,
          isCurrent: () => ref.current.key === boundKey && !signal.aborted && sameActiveScope(readHostState(rt.host), scope),
          now: () => Date.now(),
        });
      },
      enabled,
      staleTime: 45000, gcTime: 300000, refetchInterval: QUOTA_INTERVAL_MS, refetchIntervalInBackground: false,
      refetchOnWindowFocus: false, refetchOnReconnect: false, refetchOnMount: true, retry: false,
    });
    const fresh = !!(activeKey && query.data && query.data.scopeKey === activeKey && query.data.stale !== true);
    return { state, active, activeKey, data: fresh ? query.data : null, isFetching: query.isFetching, isError: query.isError, refetch: query.refetch };
  }

  function useSweepData(visible, enabledByView) {
    const state = useHostState();
    const active = activeScope(state);
    const activeKey = useHash(active ? scopeSource(active) : null);
    const ref = useRef({ key: null, active: null });
    ref.current = { key: activeKey, active };
    const enabled = !!(visible && enabledByView && state.gateway === 'open' && active && activeKey);
    const query = useSdkQuery({
      queryKey: [QUERY_ROOT, 'quota', 'sweep', activeKey],
      queryFn: async ({ signal }) => {
        const scope = active;
        const boundKey = activeKey;
        return readSweepModelOptions({
          host: rt.host, scope, scopeKey: boundKey, timeoutMs: REQUEST_TIMEOUT_MS, totalTimeoutMs: SWEEP_TIMEOUT_MS,
          concurrency: 3, maxRoutes: MAX_SWEEP_ROUTES, signal,
          isCurrent: () => ref.current.key === boundKey && !signal.aborted && sameActiveScope(readHostState(rt.host), scope),
          now: () => Date.now(),
        });
      },
      enabled,
      staleTime: 45000, gcTime: 300000, refetchInterval: QUOTA_INTERVAL_MS, refetchIntervalInBackground: false,
      refetchOnWindowFocus: false, refetchOnReconnect: false, refetchOnMount: true, retry: false,
    });
    const fresh = !!(activeKey && query.data && query.data.scopeKey === activeKey && query.data.stale !== true);
    return { state, active, activeKey, data: fresh ? query.data : null, isFetching: query.isFetching, isError: query.isError, refetch: query.refetch };
  }

  function useChatData(visible) {
    const state = useHostState();
    const owner = state.focusedSessionOwner;
    const sessionId = state.focusedSessionId;
    const ownerKey = useHash(owner ? scopeSource(owner) : null);
    const sessionKey = useHash(sessionId);
    const ref = useRef({ ownerKey: null, sessionKey: null });
    ref.current = { ownerKey, sessionKey };
    const enabled = !!(visible && state.gateway === 'open' && owner && sessionId && ownerKey && sessionKey);
    const query = useSdkQuery({
      queryKey: [QUERY_ROOT, 'chat', ownerKey, sessionKey],
      queryFn: async ({ signal }) => {
        const boundOwner = ownerKey;
        const boundSession = sessionKey;
        const result = await readFocusedSession({
          host: rt.host, owner, sessionId, timeoutMs: REQUEST_TIMEOUT_MS, signal,
          isCurrent: () => ref.current.ownerKey === boundOwner && ref.current.sessionKey === boundSession && !signal.aborted,
          now: () => Date.now(),
        });
        return { ...result, ownerKey: boundOwner, sessionKey: boundSession };
      },
      enabled,
      staleTime: 15000, gcTime: 300000, refetchInterval: CHAT_INTERVAL_MS, refetchIntervalInBackground: false,
      refetchOnWindowFocus: false, refetchOnReconnect: false, refetchOnMount: true, retry: false,
    });
    const fresh = !!(enabled && query.data && query.data.ownerKey === ownerKey && query.data.sessionKey === sessionKey && query.data.status !== 'stale' && !query.isError);
    return { state, owner, hasSession: !!sessionId, data: fresh ? query.data : null, enabled, isFetching: query.isFetching, isError: query.isError };
  }

  function useRefresh() {
    return useCallback((...fallbacks) => {
      const qc = rt.queryClient;
      if (qc && typeof qc.invalidateQueries === 'function') {
        try { return qc.invalidateQueries({ queryKey: [QUERY_ROOT], refetchType: 'active' }); } catch { /* fall through */ }
      }
      return Promise.all(fallbacks.filter((fn) => typeof fn === 'function').map((fn) => { try { return fn(); } catch { return null; } }));
    }, []);
  }

  function Style() { return h('style', null, CSS_TEXT); }

  function ShapeControl({ shape, onChange, t, labelKey = 'shapeGroup' }) {
    const options = [['percentage', 'shapePercentage'], ['bar', 'shapeBar'], ['ring', 'shapeRing']];
    return h('div', { className: 'hermes-mam-row', role: 'group', 'aria-label': t(labelKey) },
      options.map(([value, key]) => h(rt.Button, {
        key: value, type: 'button', className: 'hermes-mam-btn hermes-mam-btn-sm',
        'aria-pressed': shape === value, onClick: () => onChange(value),
      }, t(key))));
  }

  function percentText(pct) {
    if (typeof pct !== 'number' || !Number.isFinite(pct)) return '';
    if (Number.isInteger(pct)) return `${pct}%`;
    const one = Number(pct.toFixed(1));
    if ((one === 0 || one === 100) && pct > 0 && pct < 100) return `${Number(pct.toFixed(2))}%`;
    return `${one}%`;
  }

  function remainingText(pct, t) {
    if (typeof pct !== 'number' || !Number.isFinite(pct)) return t('notReported');
    if (pct > 0 && pct < 1) return t('percentRemainingUnderOne');
    return t('percentRemaining', { percent: percentText(pct) });
  }

  function readingStateText(state, t) {
    if (state === 'limited') return t('limited');
    if (state === 'stale') return t('stale');
    if (state === 'unknown') return t('unknown');
    if (state === 'auth') return t('authUnavailable');
    if (state === 'missing') return t('missing');
    if (state === 'no-windows') return t('noWindows');
    if (state === 'no-accounts') return t('noAccounts');
    if (state === 'all-hidden') return t('allHiddenChip');
    return t('loading');
  }

  function Ring({ pct, size = 38 }) {
    const circumference = 113.1;
    const dash = (Math.max(0, Math.min(100, pct)) / 100) * circumference;
    return h('svg', { className: 'hermes-mam-ring', width: String(size), height: String(size), viewBox: '0 0 44 44', 'aria-hidden': 'true', focusable: 'false' },
      h('circle', { cx: '22', cy: '22', r: '18', fill: 'none', stroke: 'var(--mam-border)', strokeWidth: '5' }),
      h('circle', { cx: '22', cy: '22', r: '18', fill: 'none', stroke: 'var(--mam-accent)', strokeWidth: '5', strokeDasharray: `${dash.toFixed(2)} ${circumference}`, transform: 'rotate(-90 22 22)' }));
  }

  function scopeText(scope, t) {
    return t(scope === 'account' ? 'scopeAccount' : scope === 'model' ? 'scopeModel' : 'scopeUnknown');
  }

  function MeterRow({ item, shape, t, tag, now }) {
    const state = windowState(item, now);
    const reset = item.resetsAt ? formatLocalTime(item.resetsAt, tag) : null;
    const resetText = reset ? t('resets', { time: reset }) : t('resetUnknown');
    const stage = state === 'stale' ? t('stale') : state === 'missing' ? t('notReported') : null;
    const remaining = remainingPercent(item.usedPercent);
    const pctLabel = state === 'live' ? remainingText(remaining, t) : null;
    let visual = null;
    if (state === 'live') {
      const pctNode = h('span', { className: 'hermes-mam-pct hermes-mam-num' }, pctLabel);
      const bar = h('span', { className: 'hermes-mam-bar', 'aria-hidden': 'true' }, h('span', { className: 'hermes-mam-bar-fill', style: { width: `${remaining}%` } }));
      if (shape === 'bar') visual = h('span', { className: 'hermes-mam-meter-main' }, bar, pctNode);
      else if (shape === 'ring') visual = h('span', { className: 'hermes-mam-meter-main' }, h(Ring, { pct: remaining }), pctNode);
      else visual = h('span', { className: 'hermes-mam-meter-main' }, pctNode);
    }
    const aria = state === 'live' ? `${item.label}: ${pctLabel}, ${scopeText(item.scope, t)}, ${resetText}`
      : `${item.label}: ${state === 'stale' ? t('staleDetail') : t('notReported')}, ${scopeText(item.scope, t)}, ${resetText}`;
    return h('div', { className: `hermes-mam-meter-row hermes-mam-meter-${shape}`, role: 'group', 'aria-label': aria },
      visual,
      h('div', { className: 'hermes-mam-window-meta' },
        h('div', { className: 'hermes-mam-row', style: { gap: '4px 6px' } },
          h('span', { className: 'hermes-mam-window-label' }, item.label),
          h('span', { className: 'hermes-mam-badge' }, scopeText(item.scope, t)),
          stage ? h('span', { className: `hermes-mam-badge ${state === 'stale' ? 'hermes-mam-warn' : ''}` }, stage) : null),
        h('div', { className: 'hermes-mam-muted hermes-mam-num' }, state === 'stale' ? `${t('staleDetail')} · ${resetText}` : resetText)));
  }

  function WindowList({ account, shape, t, tag, now }) {
    if (!account.windows.length) return h('p', { className: 'hermes-mam-muted', style: { margin: 0 } }, t('noWindows'));
    return h('div', { className: 'hermes-mam-stack', style: { gap: 0 } },
      account.windows.map((item, i) => h(MeterRow, { key: `${i}-${item.label}`, item, shape, t, tag, now })));
  }

  function ConditionNotice({ provider, account, t, tag, now }) {
    const condition = accountCondition(provider, account, now);
    if (condition === 'live') return null;
    if (condition === 'auth-unavailable') {
      const canNavigate = typeof rt.host?.navigate === 'function';
      return h('div', { className: 'hermes-mam-stack', style: { gap: '5px' } },
        h('div', null, h('span', { className: 'hermes-mam-badge hermes-mam-danger' }, t('authUnavailable'))),
        h('p', { className: 'hermes-mam-muted', style: { margin: 0 } }, t('authDetail')),
        h(rt.Button, { type: 'button', className: 'hermes-mam-btn hermes-mam-btn-sm', disabled: !canNavigate, onClick: () => { if (canNavigate) rt.host.navigate('/connections'); } }, t('openConnections')));
    }
    if (condition === 'unknown') return h('div', { className: 'hermes-mam-stack', style: { gap: '3px' } }, h('div', null, h('span', { className: 'hermes-mam-badge' }, t('unknown'))), h('p', { className: 'hermes-mam-muted', style: { margin: 0 } }, t('unknownDetail')));
    if (condition === 'stale') return h('div', { className: 'hermes-mam-stack', style: { gap: '3px' } }, h('div', null, h('span', { className: 'hermes-mam-badge hermes-mam-warn' }, t('stale'))), h('p', { className: 'hermes-mam-muted', style: { margin: 0 } }, t('staleDetail')));
    if (condition === 'limited') {
      const reset = account.resetsAt ? formatLocalTime(account.resetsAt, tag) : null;
      return h('div', { className: 'hermes-mam-stack', style: { gap: '3px' } },
        h('div', null, h('span', { className: 'hermes-mam-badge hermes-mam-warn' }, t('statusLimited'))),
        account.resetsAt ? h('div', { className: 'hermes-mam-muted hermes-mam-num' }, reset ? t('resetsLimit', { time: reset }) : t('resetUnknown')) : null);
    }
    return null;
  }

  function AccountReading({ provider, account, shape, t, tag, now }) {
    const condition = accountCondition(provider, account, now);
    return h('div', { className: 'hermes-mam-stack', style: { gap: '5px' } },
      h(ConditionNotice, { provider, account, t, tag, now }),
      condition === 'live' || condition === 'limited' ? h(WindowList, { account, shape, t, tag, now }) : null);
  }

  function LastKnownBlock({ lastKnown, t, tag, now }) {
    if (!lastKnownVisible(lastKnown, now)) return null;
    const asOf = lastKnown.asOf ? formatLocalTime(lastKnown.asOf, tag) : null;
    const until = formatLocalTime(lastKnown.expiresAt, tag);
    const detail = t('lastKnownDetail', { as: asOf || t('notReported'), until: until || t('notReported') });
    return h('div', { className: 'hermes-mam-panel', style: { padding: '8px', background: 'transparent' } },
      h('div', { className: 'hermes-mam-row' }, h('span', { className: 'hermes-mam-badge' }, t('lastKnown'))),
      h('div', { className: 'hermes-mam-muted hermes-mam-num' }, detail),
      lastKnown.reason ? h('div', { className: 'hermes-mam-muted' }, t('lastKnownReason', { reason: lastKnown.reason })) : null,
      lastKnown.windows.length ? h('ul', { style: { margin: 0, paddingInlineStart: '18px' } },
        lastKnown.windows.map((w, i) => h('li', { key: `${i}-${w.label}`, className: 'hermes-mam-muted hermes-mam-num' },
          `${w.label} · ${scopeText(w.scope, t)} · ${w.usedPercent === null || w.usedPercent === undefined ? t('notReported') : remainingText(remainingPercent(w.usedPercent), t)}`))) : h('div', { className: 'hermes-mam-muted' }, t('noWindows')));
  }

  function providerLimitNode(provider, now, t, tag) {
    const limit = provider.limit;
    if (!limit) return null;
    const scope = t(limit.scope === 'account' ? 'providerScopeAccount' : 'providerScopeModels');
    const label = t('providerLimit', { scope });
    if (limit.resetsAt) {
      const passed = Date.parse(limit.resetsAt) <= now;
      const time = formatLocalTime(limit.resetsAt, tag);
      return h('span', { className: `hermes-mam-badge ${passed ? 'hermes-mam-warn' : ''}` },
        passed ? `${label} · ${t('resetPassed')}` : `${label} · ${t('providerLimitResets', { time: time || t('notReported') })}`);
    }
    return h('span', { className: 'hermes-mam-badge' }, label);
  }

  function AccountControls({ provider, account, prefs, t, registerEditor }) {
    const key = account.persistKey;
    const stable = typeof key === 'string' && KEY_RE.test(key);
    const row = stable ? prefs.accounts[key] || {} : {};
    const name = displayNameFor(provider, account, prefs);
    const inputId = useId();
    const helperId = useId();
    const rootRef = useRef(null);
    const renameRef = useRef(null);
    const selectOnceRef = useRef(false);
    const editingKeyRef = useRef(null);
    const cancelRef = useRef(null);
    const wasEditingRef = useRef(false);
    const [editingKey, setEditingKey] = useState(null);
    const [draft, setDraft] = useState('');
    const editing = stable && editingKey === key;
    const update = (patch) => { if (stable) rt.prefsStore.updateAccount(key, patch); };

    const closeEditor = () => {
      setEditingKey(null);
      setDraft('');
    };
    const cancelEditor = () => { closeEditor(); };
    cancelRef.current = cancelEditor;

    useEffect(() => { setEditingKey(null); setDraft(''); }, [key]);

    useEffect(() => {
      if (!editing || !registerEditor) return undefined;
      const cancel = () => cancelRef.current();
      registerEditor(inputId, cancel);
      return () => registerEditor(inputId, null);
    }, [editing, registerEditor, inputId]);

    useEffect(() => {
      if (wasEditingRef.current && !editing) {
        const targetKey = editingKeyRef.current;
        editingKeyRef.current = null;
        if (stable && targetKey === key) {
          const direct = renameRef.current;
          if (direct && typeof direct.focus === 'function') {
            direct.focus();
          } else {
            const host = rootRef.current;
            const target = host && host.querySelector('[data-mam-rename]');
            if (target && typeof target.focus === 'function') target.focus();
          }
        }
      }
      wasEditingRef.current = editing;
    }, [editing, key, stable]);

    const openRename = () => {
      if (!stable) return;
      selectOnceRef.current = false;
      editingKeyRef.current = key;
      // Sanitized original labels can exceed the custom alias limit.
      setDraft(name);
      setEditingKey(key);
    };

    const saveDraft = () => {
      if (!stable || !editing) return;
      if (draft === name) { closeEditor(); return; }
      const sanitized = maskAlias(draft);
      const defaultLabel = displayNameFor(provider, account, { accounts: {} });
      const currentAlias = typeof row.alias === 'string' ? row.alias : '';
      const currentDisplay = currentAlias || defaultLabel;
      const nextDisplay = sanitized || defaultLabel;
      if (nextDisplay === currentDisplay) {
        closeEditor();
        return;
      }
      update({ alias: sanitized });
      closeEditor();
    };

    const resetAlias = () => {
      if (!stable || !editing) return;
      if (typeof row.alias === 'string' && row.alias) update({ alias: '' });
      closeEditor();
    };

    const onEditorKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      cancelEditor();
    };

    return h('div', { ref: rootRef, className: 'hermes-mam-stack', style: { gap: '6px' } },
      !stable ? h('p', { className: 'hermes-mam-muted', style: { margin: 0 } }, t('unstableIdentity')) : null,
      editing ? h('div', { className: 'hermes-mam-alias-row hermes-mam-alias-editor', onKeyDown: onEditorKeyDown },
        h('label', { htmlFor: inputId }, t('displayName')),
        h(rt.Input, {
          id: inputId, className: 'hermes-mam-input', type: 'text', maxLength: 40,
          value: draft, autoComplete: 'off', spellCheck: false, autoFocus: true,
          'aria-describedby': helperId,
          onFocus: (event) => {
            if (selectOnceRef.current) return;
            selectOnceRef.current = true;
            const el = event?.target;
            if (el && typeof el.select === 'function') el.select();
          },
          onChange: (event) => setDraft(maskAliasDraft(event?.target?.value ?? '')),
          onKeyDown: (event) => {
            if (event.key !== 'Enter' || event.shiftKey) return;
            if (event.isComposing || event.nativeEvent?.isComposing || event.keyCode === 229) return;
            event.preventDefault();
            event.stopPropagation();
            saveDraft();
          },
        }),
        h('p', { id: helperId, className: 'hermes-mam-muted hermes-mam-alias-helper', style: { margin: 0 } }, t('displayNameHelper')),
        h('div', { className: 'hermes-mam-row' },
          h(rt.Button, {
            type: 'button', className: 'hermes-mam-btn hermes-mam-btn-primary hermes-mam-btn-sm', onClick: saveDraft,
          }, t('save')),
          h(rt.Button, {
            type: 'button', className: 'hermes-mam-btn hermes-mam-btn-sm', onClick: cancelEditor,
          }, t('cancel')),
          typeof row.alias === 'string' && row.alias ? h(rt.Button, {
            type: 'button', className: 'hermes-mam-btn hermes-mam-btn-sm', onClick: resetAlias,
          }, t('resetAlias')) : null)) : null,
      h('div', { className: 'hermes-mam-row', style: editing ? { display: 'none' } : undefined },
        h(rt.Button, {
          ref: renameRef, type: 'button', className: 'hermes-mam-btn hermes-mam-btn-sm', disabled: !stable,
          'data-mam-rename': 'true', 'aria-label': `${t('rename')}: ${name}`, 'aria-expanded': editing,
          onClick: openRename,
        }, t('rename')),
        h(rt.Button, {
          type: 'button', className: 'hermes-mam-btn hermes-mam-btn-sm', disabled: !stable,
          'aria-pressed': row.pinned === true, 'aria-label': `${row.pinned ? t('unpin') : t('pin')}: ${name}`,
          onClick: () => update({ pinned: row.pinned !== true }),
        }, row.pinned ? t('unpin') : t('pin')),
        h(rt.Button, {
          type: 'button', className: 'hermes-mam-btn hermes-mam-btn-sm', disabled: !stable,
          'aria-label': `${row.hidden ? t('showAccount') : t('hideAccount')}: ${name}`,
          onClick: () => update({ hidden: row.hidden !== true }),
        }, row.hidden ? t('showAccount') : t('hideAccount'))));
  }

  function AccountCard({ provider, account, prefs, shape, t, tag, now, showWorkspace }) {
    const name = displayNameFor(provider, account, prefs);
    const row = account.persistKey ? prefs.accounts[account.persistKey] || {} : {};
    const headingId = useId();
    return h('section', { className: 'hermes-mam-account', 'aria-labelledby': headingId },
      h('div', { className: 'hermes-mam-account-head' },
        h('div', { className: 'hermes-mam-stack', style: { gap: '2px', minWidth: 0 } },
          h('h4', { id: headingId, className: 'hermes-mam-account-name', style: { margin: 0, fontSize: '0.92rem' } }, name),
          h('div', { className: 'hermes-mam-muted' }, `${showWorkspace ? `${showWorkspace} · ` : ''}${provider.name}`)),
        h('div', { className: 'hermes-mam-row', style: { gap: '4px' } },
          row.pinned ? h('span', { className: 'hermes-mam-badge' }, t('pinned')) : null,
          row.hidden ? h('span', { className: 'hermes-mam-badge' }, t('hiddenLabel')) : null)),
      h(AccountReading, { provider, account, shape, t, tag, now }),
      h(AccountControls, { provider, account, prefs, t }));
  }

  function ProviderBlock({ route, provider, prefs, shape, t, tag, now }) {
    const showWorkspace = workspaceTitle(route);
    const visible = provider.accounts.filter((account) => !(account.persistKey && prefs.accounts[account.persistKey]?.hidden === true));
    let list;
    if (provider.accountMode === 'none' || !provider.accounts.length) list = h('p', { className: 'hermes-mam-muted', style: { margin: 0 } }, t('noAccounts'));
    else if (!visible.length) list = h('p', { className: 'hermes-mam-muted', style: { margin: 0 } }, t('allHidden'));
    else if (provider.accountMode === 'single') list = visible.map((account) => h(AccountCard, { key: account.key, provider, account, prefs, shape, t, tag, now, showWorkspace }));
    else list = h('div', { className: 'hermes-mam-grid' }, visible.map((account) => h(AccountCard, { key: account.key, provider, account, prefs, shape, t, tag, now, showWorkspace })));
    return h('div', { className: 'hermes-mam-stack' },
      h('div', { className: 'hermes-mam-row' },
        h('h3', null, provider.name),
        provider.current ? h('span', { className: 'hermes-mam-badge hermes-mam-badge-strong' }, t('currentBadge')) : null,
        providerLimitNode(provider, now, t, tag)),
      list,
      h(LastKnownBlock, { lastKnown: provider.lastKnown, t, tag, now }));
  }

  function hiddenItems(routes, prefs) {
    const hidden = [];
    for (const route of routes) {
      if (route.status !== 'ok') continue;
      for (const provider of route.providers) for (const account of provider.accounts) {
        if (account.persistKey && prefs.accounts[account.persistKey]?.hidden === true) hidden.push({ route, provider, account });
      }
    }
    return hidden;
  }

  function HiddenAccountsPanel({ routes, prefs, shape, t, tag, now }) {
    const hidden = hiddenItems(routes, prefs);
    if (!hidden.length) return null;
    const allHidden = (() => {
      let total = 0;
      for (const route of routes) if (route.status === 'ok') for (const provider of route.providers) total += provider.accounts.length;
      return total > 0 && hidden.length === total;
    })();
    return h('section', { className: 'hermes-mam-panel', 'aria-label': t('hiddenAccounts', { count: hidden.length }) },
      h('h3', null, t('hiddenAccounts', { count: hidden.length })),
      allHidden ? h('p', { className: 'hermes-mam-muted', style: { margin: 0 } }, t('allHiddenNote')) : null,
      h('div', { className: 'hermes-mam-grid' }, hidden.map(({ route, provider, account }, i) => h(AccountCard, {
        key: `hidden:${route.routeKey}:${provider.key}:${account.key}:${i}`,
        provider, account, prefs, shape, t, tag, now, showWorkspace: workspaceTitle(route),
      }))));
  }

  function orderedRoutes(data) {
    return Array.isArray(data?.routes)
      ? [...data.routes].sort((a, b) => Number(b.isActive === true) - Number(a.isActive === true))
      : [];
  }

  function workspaceTitle(route) {
    return route.workspaceDetail ? `${route.workspaceLabel} → ${route.workspaceDetail}` : route.workspaceLabel;
  }

  function WorkspaceFilter({ routes, focus, onChange, t }) {
    if (routes.length < 2) return null;
    const options = [{ key: 'all', label: t('allWorkspaces') }, ...routes.map((r) => ({ key: r.routeKey, label: workspaceTitle(r) }))];
    return h('div', { className: 'hermes-mam-stack', style: { gap: '5px' } },
      h('span', { style: { fontSize: '0.84rem', fontWeight: 600 } }, t('workspaceFocus')),
      h('div', { className: 'hermes-mam-workspace-filter', role: 'group', 'aria-label': t('workspaceFocus') },
        options.map((opt) => h(rt.Button, {
          key: opt.key, type: 'button', className: 'hermes-mam-btn hermes-mam-btn-sm',
          'aria-pressed': focus === opt.key, onClick: () => onChange(opt.key),
        }, opt.label))));
  }

  function CompareCard({ route, provider, account, prefs, shape, t, tag, now }) {
    const name = displayNameFor(provider, account, prefs);
    return h('div', { className: 'hermes-mam-account' },
      h('div', { className: 'hermes-mam-account-head' },
        h('div', { className: 'hermes-mam-stack', style: { gap: '2px', minWidth: 0 } },
          h('h3', null, name),
          h('div', { className: 'hermes-mam-muted' }, `${workspaceTitle(route)} · ${provider.name}`)),
        h('div', { className: 'hermes-mam-row', style: { gap: '4px' } },
          h('span', { className: 'hermes-mam-badge' }, t('pinned')))),
      h(AccountReading, { provider, account, shape, t, tag, now }));
  }

  function ComparePanel({ routes, prefs, shape, t, tag, now, compact = false }) {
    const pinned = [];
    for (const route of routes) {
      if (route.status !== 'ok') continue;
      for (const provider of route.providers) {
        for (const account of provider.accounts) {
          const row = account.persistKey ? prefs.accounts[account.persistKey] || {} : {};
          if (row.pinned === true && row.hidden !== true) pinned.push({ route, provider, account });
        }
      }
    }
    if (!pinned.length) return null;
    if (pinned.length < 2) {
      return h('div', { className: 'hermes-mam-panel', 'data-mam-compare-hint': 'true', role: 'status' },
        h('p', { className: 'hermes-mam-muted', style: { margin: 0 } }, t('pinHint')));
    }
    return h('section', { className: 'hermes-mam-panel', 'aria-label': t('compare') },
      h('h2', null, t('compare')),
      h('div', { className: 'hermes-mam-grid' }, pinned.map((item, i) => h(CompareCard, {
        key: `${item.route.routeKey}:${item.provider.key}:${item.account.key}:${i}`,
        route: item.route, provider: item.provider, account: item.account, prefs, shape, t, tag, now,
      }))));
  }

  function FocusedChatPanel({ compact = false } = {}) {
    const { t, tag } = useT();
    const visible = useVisibility();
    const chat = useChatData(visible);
    const offline = chat.state.gateway !== 'open';
    const ownerLabel = chat.data?.ownerScope?.profile || t('profileFallback');
    const fmtNumber = (value) => (value === null || value === undefined ? t('chatNotReported')
      : new Intl.NumberFormat(tag, { maximumFractionDigits: 2 }).format(value));
    let body;
    if (offline) body = h('p', { className: 'hermes-mam-muted', style: { margin: 0 } }, t('offlineDetail'));
    else if (!chat.owner) body = h('div', { className: 'hermes-mam-stack', style: { gap: '2px' } }, h('strong', null, t('noFocusedChat')), h('p', { className: 'hermes-mam-muted', style: { margin: 0 } }, t('noFocusedChatDetail')));
    else if (!chat.hasSession) body = h('div', { className: 'hermes-mam-stack', style: { gap: '2px' } }, h('strong', null, t('noFocusedChat')), h('p', { className: 'hermes-mam-muted', style: { margin: 0 } }, t('chatNoSession')));
    else if (chat.isError) body = h('p', { className: 'hermes-mam-danger', style: { margin: 0 } }, t('chatError'));
    else if (!chat.data) body = h('p', { className: 'hermes-mam-muted', style: { margin: 0 } }, t('loading'));
    else if (chat.data.status === 'no-route') body = h('p', { className: 'hermes-mam-warn', style: { margin: 0 } }, t('chatNoRoute'));
    else if (chat.data.status !== 'ok') body = h('p', { className: 'hermes-mam-danger', style: { margin: 0 } }, t('chatError'));
    else {
      const u = chat.data.usage;
      const cells = [['chatCalls', u.calls], ['chatInput', u.input], ['chatOutput', u.output], ['chatTotal', u.total]];
      const read = chat.data.observedAt ? formatLocalTime(chat.data.observedAt, tag) : null;
      body = h('div', { className: 'hermes-mam-stack' },
        h('div', { className: 'hermes-mam-muted' }, t('chatScope', { owner: ownerLabel })),
        h('div', { className: 'hermes-mam-chat-grid' }, cells.map(([key, value]) => h('div', { key, className: 'hermes-mam-chat-cell' },
          h('h3', { className: 'hermes-mam-muted', style: { fontWeight: 500 } }, t(key)),
          h('div', { className: 'hermes-mam-chat-value hermes-mam-num' }, fmtNumber(value))))),
        h('div', { className: 'hermes-mam-muted hermes-mam-num' }, read ? t('readAt', { time: read }) : t('neverRead')));
    }
    return h('section', { className: `hermes-mam-panel hermes-mam-chat-panel${compact ? ' hermes-mam-chat-compact' : ''}`, 'aria-label': t('focusedChat') },
      h('div', { className: 'hermes-mam-row hermes-mam-spread' }, h('h2', null, t('focusedChat'))),
      compact ? null : h('p', { className: 'hermes-mam-muted', style: { margin: 0 } }, t('focusedChatHint')),
      body);
  }

  function WorkspaceSection({ route, prefs, shape, t, tag, now }) {
    const title = workspaceTitle(route);
    return h('section', { className: 'hermes-mam-panel', 'aria-label': route.workspaceLabel },
      h('div', { className: 'hermes-mam-row hermes-mam-spread' },
        h('div', { className: 'hermes-mam-row' },
          h('h2', null, title),
          route.isActive ? h('span', { className: 'hermes-mam-badge hermes-mam-badge-strong' }, t('workspaceActive')) : null),
        h('span', { className: 'hermes-mam-muted hermes-mam-num' }, t('currentProvider') + ': ' + (route.currentProvider?.name || t('currentProviderUnknown')))),
      route.status === 'error'
        ? h('div', { className: 'hermes-mam-stack', style: { gap: '3px' }, role: 'status' },
          h('strong', { className: 'hermes-mam-danger' }, t('error')),
          h('p', { className: 'hermes-mam-muted', style: { margin: 0 } }, t('errorDetail')))
        : route.providers.length === 0
          ? h('p', { className: 'hermes-mam-muted', style: { margin: 0 } }, t('noProviders'))
          : route.providers.map((provider) => h(ProviderBlock, {
            key: provider.key, route, provider, prefs, shape, t, tag, now,
          })));
  }

  function AboutPanel({ t }) {
    return h('details', { className: 'hermes-mam-details' },
      h('summary', null, t('aboutTitle')),
      h('div', { className: 'hermes-mam-stack', style: { marginTop: '6px' } },
        h('p', { className: 'hermes-mam-muted', style: { margin: 0 } }, t('aboutReads')),
        h('p', { className: 'hermes-mam-muted', style: { margin: 0 } }, t('aboutStorage')),
        h('p', { className: 'hermes-mam-muted', style: { margin: 0 } }, t('aboutLimits')),
        h('p', { className: 'hermes-mam-muted', style: { margin: 0 } }, t('aboutNoActive'))));
  }

  function RoutePage() {
    const { t, tag } = useT();
    const visible = useVisibility();
    const snapshot = usePrefs();
    const prefs = snapshot.prefs;
    const now = useNow(visible);
    const sweep = useSweepData(visible, true);
    const refreshAll = useRefresh();
    const [focus, setFocus] = useState('all');
    const titleId = useId();
    const offline = sweep.state.gateway !== 'open';
    const data = offline || sweep.isError ? null : sweep.data;
    const routes = orderedRoutes(data);
    const focusValid = focus === 'all' || routes.some((r) => r.routeKey === focus);
    const effectiveFocus = focusValid ? focus : 'all';
    const shownRoutes = effectiveFocus === 'all' ? routes : routes.filter((r) => r.routeKey === effectiveFocus);
    const busy = sweep.isFetching;
    const readAt = !offline && !sweep.isError && data?.lastReadAt ? formatLocalTime(data.lastReadAt, tag) : null;
    const activeRoute = routes.find((r) => r.isActive) || null;
    const currentName = data?.currentProvider?.name || t('currentProviderUnknown');

    let body;
    if (offline) {
      body = h('section', { className: 'hermes-mam-panel', role: 'status' },
        h('h2', null, t('offline')),
        h('p', { className: 'hermes-mam-muted', style: { margin: 0 } }, t('offlineDetail')));
    } else if (sweep.isError) {
      body = h('section', { className: 'hermes-mam-panel', role: 'alert' },
        h('h2', { className: 'hermes-mam-danger' }, t('error')),
        h('p', { className: 'hermes-mam-muted', style: { margin: 0 } }, t('errorDetail')));
    } else if (!sweep.active) {
      body = h('section', { className: 'hermes-mam-panel', role: 'status' },
        h('h2', null, t('noActiveWorkspace')),
        h('p', { className: 'hermes-mam-muted', style: { margin: 0 } }, t('offlineDetail')));
    } else if (!data) {
      body = h('section', { className: 'hermes-mam-panel', role: 'status', 'aria-busy': true }, h('p', { className: 'hermes-mam-muted', style: { margin: 0 } }, t('loadingRoutes')));
    } else if (!routes.length) {
      body = h('section', { className: 'hermes-mam-panel', role: 'status' },
        h('h2', null, t('noRoutes')),
        h('p', { className: 'hermes-mam-muted', style: { margin: 0 } }, t('noRoutesDetail')));
    } else {
      const errored = routes.filter((r) => r.status === 'error').length;
      body = h(Fragment, null,
        routes.length >= 2 ? h('section', { className: 'hermes-mam-panel', style: { gap: '6px' } },
          h(WorkspaceFilter, { routes, focus: effectiveFocus, onChange: setFocus, t })) : null,
        h(ComparePanel, { routes: shownRoutes, prefs, shape: prefs.shape, t, tag, now }),
        errored > 0 && errored < routes.length ? h('p', { className: 'hermes-mam-warn', style: { margin: 0 } }, t('readErrors')) : null,
        shownRoutes.map((route) => h(WorkspaceSection, { key: route.routeKey, route, prefs, shape: prefs.shape, t, tag, now })),
        h(HiddenAccountsPanel, { routes: shownRoutes, prefs, shape: prefs.shape, t, tag, now }),
        data.omittedCount > 0 ? h('p', { className: 'hermes-mam-muted', style: { margin: 0 } }, t('omitted', { count: data.omittedCount })) : null);
    }

    return h('div', { className: 'hermes-mam-scope' },
      h(Style),
      h('main', { className: 'hermes-mam-page', 'aria-labelledby': titleId },
        h('div', { className: 'hermes-mam-header' },
          h('div', { className: 'hermes-mam-stack', style: { gap: '2px' } },
            h('h1', { id: titleId }, t('title')),
            h('span', { className: 'hermes-mam-muted' }, t('tagline'))),
          h(rt.Button, {
            type: 'button', className: 'hermes-mam-btn hermes-mam-btn-primary', disabled: offline || busy, 'aria-busy': busy,
            onClick: () => refreshAll(sweep.refetch),
          }, busy ? t('refreshing') : t('refresh'))),
        h('div', { className: 'hermes-mam-row', style: { gap: '4px 10px' } },
          readAt ? h('span', { className: 'hermes-mam-muted hermes-mam-num' }, t('readAt', { time: readAt })) : null,
          readAt ? h('span', { className: 'hermes-mam-muted' }, t('localObservation')) : null),
        h('section', { className: 'hermes-mam-panel', 'aria-label': t('popoverTitle') },
          h('div', { className: 'hermes-mam-row' },
            h('span', { className: 'hermes-mam-muted' }, `${t('currentProvider')}:`),
            h('strong', null, currentName),
            h('span', { className: 'hermes-mam-badge' }, t('workspaceActive') + ': ' + (activeRoute ? workspaceTitle(activeRoute) : t('profileFallback')))),
          h('p', { className: 'hermes-mam-muted', style: { margin: 0 } }, t('displayOnly')),
          h('div', { className: 'hermes-mam-row' },
            h('span', { style: { fontSize: '0.84rem', fontWeight: 600 } }, t('shape')),
            h(ShapeControl, { shape: prefs.shape, onChange: (shape) => rt.prefsStore.setShape(shape), t, labelKey: 'shapeFor' }))),
        body,
        !offline ? h(FocusedChatPanel) : null,
        h('section', { className: 'hermes-mam-panel', style: { gap: '4px' } }, h(AboutPanel, { t })),
        snapshot.saveFailed ? h('p', { className: 'hermes-mam-warn', style: { margin: 0 } }, t('error')) : null));
  }

  function openOwnRoute() {
    try { rt.host?.navigate?.(PAGE_PATH); } catch { /* explicit navigation only */ }
  }

  function readingSummary(reading, prefs, t) {
    const name = reading.account ? displayNameFor(reading.provider, reading.account, prefs) : '';
    const provider = reading.provider ? conciseProviderName(reading.provider) : '';
    const label = provider ? `${provider}: ${name}` : name;
    if (reading.state === 'live') {
      return t('summaryLive', {
        name: label, percent: remainingText(remainingOfWindow(reading.window), t), window: reading.window?.label || t('windowFallback'),
      });
    }
    if (reading.state === 'limited') return t('summaryLimited', { name: label });
    if (reading.state === 'stale') return t('summaryStale', { name: label });
    if (reading.state === 'unknown') return t('summaryUnknown', { name: label });
    if (reading.state === 'auth') return t('summaryAuth', { name: label });
    if (reading.state === 'no-windows') return t('summaryNoWindows', { name: label });
    if (reading.state === 'missing') return t('summaryMissing', { name: label });
    return t('summaryUnknown', { name: label });
  }

  function describeReading(data, prefs, now, t, opts = {}) {
    if (opts.offline) return t('summaryOffline');
    if (opts.error) return t('summaryError');
    if (!data) return t('summaryLoading');
    const routes = Array.isArray(data.routes) ? data.routes : [];
    if (!routes.length) return t('summaryNoRoutes');
    if (!routes.some((r) => r.status === 'ok')) return t('summaryError');
    const multi = selectAccountReadings(data, prefs, now);
    if (multi.state === 'all-hidden') return t('summaryAllHidden');
    if (multi.state !== 'readings' || !multi.readings.length) return t('summaryNoAccounts');
    return multi.readings.map((reading) => readingSummary(reading, prefs, t)).join('; ');
  }

  function AccountSummaryList({ data, prefs, now, t }) {
    const multi = selectAccountReadings(data, prefs, now);
    if (multi.state === 'all-hidden') {
      return h('section', { className: 'hermes-mam-panel', 'aria-label': t('accounts') },
        h('h3', null, t('accounts')),
        h('p', { className: 'hermes-mam-muted', style: { margin: 0 } }, t('allHiddenNote')));
    }
    if (!multi.readings.length) {
      return h('section', { className: 'hermes-mam-panel', 'aria-label': t('accounts') },
        h('h3', null, t('accounts')),
        h('p', { className: 'hermes-mam-muted', style: { margin: 0 } }, t('noAccounts')));
    }
    return h('section', { className: 'hermes-mam-panel', 'aria-label': t('accounts') },
      h('h3', null, t('accounts')),
      h('div', { className: 'hermes-mam-summary-list', role: 'list' },
        multi.readings.map((reading, i) => {
          const name = displayNameFor(reading.provider, reading.account, prefs);
          const live = reading.state === 'live' && reading.window;
          const value = live ? remainingText(remainingOfWindow(reading.window), t) : readingStateText(reading.state, t);
          return h('div', {
            key: `${reading.route?.routeKey || 'r'}:${reading.provider.key}:${reading.account.key}:${i}`,
            className: 'hermes-mam-summary-row', role: 'listitem',
          },
          h('div', { className: 'hermes-mam-stack', style: { gap: '1px', minWidth: 0 } },
            h('strong', { className: 'hermes-mam-summary-name' }, name),
            h('span', { className: 'hermes-mam-muted' }, `${reading.provider.name}${reading.route ? ` · ${workspaceTitle(reading.route)}` : ''}`)),
          h('div', { className: 'hermes-mam-summary-value hermes-mam-num' },
            h('strong', null, value),
            live ? h('span', { className: 'hermes-mam-summary-period hermes-mam-muted' }, reading.window.label) : null));
        })));
  }

  function ActiveAccountControls({ data, prefs, t, registerEditor }) {
    const rows = [];
    const routes = Array.isArray(data?.routes) ? data.routes : [];
    for (const route of routes) {
      if (route.status !== 'ok') continue;
      for (const provider of route.providers) for (const account of provider.accounts) rows.push({ route, provider, account });
    }
    if (!rows.length) return null;
    return h('section', { className: 'hermes-mam-panel', 'aria-label': t('accountControls') },
      h('h3', null, t('accountControls')),
      h('div', { className: 'hermes-mam-stack', style: { gap: '8px' } },
        rows.map(({ route, provider, account }, i) => {
          const row = account.persistKey ? prefs.accounts[account.persistKey] || {} : {};
          const name = displayNameFor(provider, account, prefs);
          return h('div', { key: `${route.routeKey}:${provider.key}:${account.key}:${i}`, className: 'hermes-mam-control-row' },
            h('div', { className: 'hermes-mam-stack', style: { gap: '1px', minWidth: 0 } },
              h('strong', { className: 'hermes-mam-summary-name' }, name),
              h('span', { className: 'hermes-mam-muted' }, `${provider.name} · ${workspaceTitle(route)}${row.hidden ? ` · ${t('hiddenLabel')}` : ''}`)),
            h(AccountControls, { provider, account, prefs, t, registerEditor }));
        })));
  }

  function PopoverBody({ t, tag, prefs, now, active, refreshAll, onClose, registerEditor }) {
    const offline = active.state.gateway !== 'open';
    const data = offline || active.isError ? null : active.data;
    const routes = orderedRoutes(data);
    const busy = active.isFetching;
    const readAt = data?.lastReadAt ? formatLocalTime(data.lastReadAt, tag) : null;
    const currentName = data?.currentProvider?.name || t('currentProviderUnknown');
    const activeRoute = routes.find((r) => r.isActive) || null;
    let quotaContent;
    if (offline) {
      quotaContent = h('div', { className: 'hermes-mam-panel', role: 'status' }, h('h3', null, t('offline')), h('p', { className: 'hermes-mam-muted', style: { margin: 0 } }, t('offlineDetail')));
    } else if (active.isError) {
      quotaContent = h('div', { className: 'hermes-mam-panel', role: 'alert' }, h('h3', { className: 'hermes-mam-danger' }, t('error')), h('p', { className: 'hermes-mam-muted', style: { margin: 0 } }, t('errorDetail')));
    } else if (!active.active) {
      quotaContent = h('div', { className: 'hermes-mam-panel', role: 'status' }, h('h3', null, t('noActiveWorkspace')), h('p', { className: 'hermes-mam-muted', style: { margin: 0 } }, t('offlineDetail')));
    } else if (!data) {
      quotaContent = h('p', { className: 'hermes-mam-muted', style: { margin: 0 }, role: 'status' }, t('loading'));
    } else if (!routes.length) {
      quotaContent = h('div', { className: 'hermes-mam-panel', role: 'status' }, h('h3', null, t('noRoutes')), h('p', { className: 'hermes-mam-muted', style: { margin: 0 } }, t('noRoutesDetail')));
    } else {
      quotaContent = h(Fragment, null,
        h(AccountSummaryList, { data, prefs, now, t }),
        h(ActiveAccountControls, { data, prefs, t, registerEditor }),
        h(ComparePanel, { routes, prefs, shape: prefs.shape, t, tag, now, compact: true }));
    }
    const controls = h('div', { className: 'hermes-mam-panel' },
      h('div', { className: 'hermes-mam-row' },
        h('span', { className: 'hermes-mam-muted' }, `${t('currentProvider')}:`),
        h('strong', null, currentName),
        activeRoute ? h('span', { className: 'hermes-mam-badge' }, t('workspaceActive') + ': ' + workspaceTitle(activeRoute)) : null),
      h('div', { className: 'hermes-mam-row' },
        h('span', { style: { fontSize: '0.84rem', fontWeight: 600 } }, t('shape')),
        h(ShapeControl, { shape: prefs.shape, onChange: (shape) => rt.prefsStore.setShape(shape), t, labelKey: 'shapeFor' })),
      h('div', { className: 'hermes-mam-row' },
        h(rt.Button, {
          type: 'button', className: 'hermes-mam-btn hermes-mam-btn-sm', disabled: offline || busy, 'aria-busy': busy,
          onClick: () => refreshAll(active.refetch),
        }, busy ? t('refreshing') : t('refresh')),
        readAt ? h('span', { className: 'hermes-mam-muted hermes-mam-num' }, t('readAt', { time: readAt })) : null));
    return h(Fragment, null,
      h('div', { className: 'hermes-mam-row hermes-mam-spread' },
        h('h2', null, t('popoverTitle')),
        h(rt.Button, { type: 'button', className: 'hermes-mam-btn hermes-mam-btn-sm', onClick: onClose }, t('close'))),
      h('p', { className: 'hermes-mam-muted', style: { margin: 0 } }, t('displayOnly')),
      offline ? null : h(FocusedChatPanel, { compact: true }),
      controls,
      quotaContent);
  }

  function StatusAccountChip({ reading, prefs, shape, t, itemKey }) {
    const name = displayNameFor(reading.provider, reading.account, prefs);
    const providerName = conciseProviderName(reading.provider);
    const live = reading.state === 'live' && reading.window;
    const remaining = live ? remainingOfWindow(reading.window) : null;
    const value = live
      ? (remaining > 0 && remaining < 1 ? '<1%' : percentText(remaining))
      : readingStateText(reading.state, t);
    let glyph = null;
    if (live) {
      if (shape === 'bar') {
        glyph = h('span', { className: 'hermes-mam-chip-glyph', 'aria-hidden': 'true' },
          h('span', { className: 'hermes-mam-bar', 'aria-hidden': 'true' }, h('span', { className: 'hermes-mam-bar-fill', style: { width: `${remaining}%` } })));
      } else if (shape === 'ring') {
        glyph = h('span', { className: 'hermes-mam-chip-glyph', 'aria-hidden': 'true' }, h(Ring, { pct: remaining, size: 16 }));
      }
    }
    return h('span', {
      className: 'hermes-mam-status-item', 'data-mam-item': 'true', 'data-mam-key': itemKey, 'data-state': reading.state,
      'data-provider': providerName,
    },
    glyph,
    h('span', { className: 'hermes-mam-status-name' }, name),
    h('span', { className: 'hermes-mam-status-value hermes-mam-num' }, value));
  }

  function StatusChip() {
    const { t, tag } = useT();
    const visible = useVisibility();
    const snapshot = usePrefs();
    const prefs = snapshot.prefs;
    const now = useNow(visible);
    const [open, setOpen] = useState(false);
    const chipRef = useRef(null);
    const popoverAnchorRef = useRef(null);
    const popoverCancelRef = useRef(new Map());
    const registerPopoverEditor = useCallback((token, cancel) => {
      if (cancel) popoverCancelRef.current.set(token, cancel);
      else popoverCancelRef.current.delete(token);
    }, []);
    const [popoverAnchorWidth, setPopoverAnchorWidth] = useState(null);
    useEffect(() => {
      if (open) {
        const el = chipRef.current;
        if (el) {
          const width = el.getBoundingClientRect().width;
          popoverAnchorRef.current = width;
          setPopoverAnchorWidth(width);
        }
      } else {
        popoverAnchorRef.current = null;
        setPopoverAnchorWidth(null);
      }
    }, [open]);
    const active = useActiveData(visible);
    const refreshAll = useRefresh();
    const offline = active.state.gateway !== 'open';
    const summaryError = active.isError;
    const summaryData = offline || summaryError ? null : active.data;
    const multi = summaryData ? selectAccountReadings(summaryData, prefs, now) : null;
    const readings = multi?.state === 'readings' ? multi.readings : [];
    const inlineReadings = readings.some((reading) => reading.state !== 'no-windows')
      ? readings.filter((reading) => reading.state !== 'no-windows')
      : readings;
    const summary = describeReading(summaryData, prefs, now, t, { offline, error: summaryError });
    const ariaLabel = t('chipAria', { summary });
    const itemKeys = inlineReadings.map((reading, i) => {
      const live = reading.state === 'live' && reading.window;
      return `${i}:${reading.route?.routeKey || 'r'}:${reading.provider.key}:${reading.account.key}:${reading.state}:${live ? reading.window.label : ''}:${live ? remainingText(remainingOfWindow(reading.window), t) : ''}:${displayNameFor(reading.provider, reading.account, prefs)}`;
    });
    const keysKey = itemKeys.join('\u0001');
    const sig = `${prefs.shape}|${t('percentRemaining')}|${keysKey}`;
    const listRef = useRef(null);
    const widthsRef = useRef(new Map());
    const sigRef = useRef(null);
    const [fitSlot, setFitSlot] = useState({ sig: null, count: null });
    const fitCount = fitSlot.sig === sig ? fitSlot.count : null;
    const shownReadings = fitCount === null ? inlineReadings : inlineReadings.slice(0, Math.max(1, Math.min(inlineReadings.length, fitCount)));

    const recompute = useCallback(() => {
      const el = listRef.current;
      if (!el) return;
      if (sigRef.current !== sig) { sigRef.current = sig; widthsRef.current.clear(); }
      const cache = widthsRef.current;
      for (const node of el.querySelectorAll('[data-mam-key]')) {
        const key = node.getAttribute('data-mam-key');
        if (key) cache.set(key, node.getBoundingClientRect().width);
      }
      const keys = keysKey ? keysKey.split('\u0001') : [];
      // Independent fit budget: fixed cap 520 and viewport minus margins, narrowed by the
      // latched chip width while the popover anchor is open. The sliced list's own
      // client width is never used because it stays stuck after a resize.
      const viewport = (typeof window !== 'undefined' && window.innerWidth) ? window.innerWidth : 520;
      let limit = Math.min(520, Math.max(0, viewport - 24));
      const latchWidth = popoverAnchorRef.current;
      if (typeof latchWidth === 'number') limit = Math.min(limit, latchWidth);
      const trigger = chipRef.current;
      if (trigger) {
        let reserved = 0;
        if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
          const style = window.getComputedStyle(trigger);
          reserved += (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0)
            + (parseFloat(style.borderLeftWidth) || 0) + (parseFloat(style.borderRightWidth) || 0);
        }
        limit -= reserved;
      }
      const gap = 6;
      let sum = 0;
      let count = 0;
      for (let i = 0; i < keys.length; i += 1) {
        const width = cache.get(keys[i]);
        if (width === undefined) { count = keys.length; break; }
        const nextGap = count > 0 ? gap : 0;
        if (count > 0 && sum + nextGap + width > limit) break;
        sum += nextGap + width;
        count += 1;
      }
      if (keys.length && count < 1) count = 1;
      const next = count >= keys.length ? null : count;
      setFitSlot((prev) => (prev.sig === sig && prev.count === next ? prev : { sig, count: next }));
    }, [sig, keysKey]);

    useEffect(() => {
      const el = listRef.current;
      if (!el) return undefined;
      let cancelled = false;
      let rafId = null;
      const requestFrame = typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function'
        ? (fn) => window.requestAnimationFrame(fn)
        : (fn) => setTimeout(fn, 0);
      const cancelFrame = typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function'
        ? (id) => window.cancelAnimationFrame(id)
        : (id) => clearTimeout(id);
      const schedule = () => {
        if (cancelled || rafId !== null) return;
        rafId = requestFrame(() => {
          rafId = null;
          if (!cancelled) recompute();
        });
      };
      recompute();
      if (typeof window !== 'undefined') window.addEventListener('resize', schedule);
      return () => {
        cancelled = true;
        if (rafId !== null) { cancelFrame(rafId); rafId = null; }
        if (typeof window !== 'undefined') window.removeEventListener('resize', schedule);
      };
    }, [recompute]);

    let chipContent;
    if (inlineReadings.length) {
      const children = shownReadings.map((reading, i) => h(StatusAccountChip, {
        key: itemKeys[i], itemKey: itemKeys[i], reading, prefs, shape: prefs.shape, t,
      }));
      chipContent = [
        h('span', { key: 'list', ref: listRef, className: 'hermes-mam-chip-list', 'aria-hidden': 'true' }, children),
      ];
    } else {
      chipContent = [
        h('span', { key: 'state', className: 'hermes-mam-chip-state', 'aria-hidden': 'true' }, summary),
      ];
    }
    const chipStyle = popoverAnchorWidth !== null ? { width: popoverAnchorWidth } : null;
    const chip = h(rt.Button, {
      ref: chipRef,
      type: 'button', className: 'hermes-mam-chip', 'aria-label': ariaLabel, 'aria-haspopup': 'dialog', 'aria-expanded': open,
      ...(chipStyle ? { style: chipStyle } : {}),
    }, chipContent);
    if (!rt.Popover || !rt.PopoverTrigger || !rt.PopoverContent) return chip;
    return h(Fragment, null,
      h(Style),
      h(rt.Popover, { open, onOpenChange: (next) => setOpen(next === true) },
        h(rt.PopoverTrigger, { asChild: true }, chip),
        open ? h(rt.PopoverContent, {
          className: 'hermes-mam-pop', align: 'end', sideOffset: 8, collisionPadding: 8,
          onEscapeKeyDown: (event) => {
            const cancels = [...popoverCancelRef.current.values()];
            if (!cancels.length) return;
            event?.preventDefault?.();
            for (const cancel of cancels) cancel();
          },
        },
          h(Style),
          h(PopoverBody, { t, tag, prefs, now, active, refreshAll, onClose: () => setOpen(false), registerEditor: registerPopoverEditor })) : null));
  }

  function SidebarItem() {
    const { t } = useT();
    return h(Fragment, null, h(Style),
      h('div', { className: 'hermes-mam-scope', style: { background: 'transparent' } },
        h(rt.Button, { type: 'button', className: 'hermes-mam-btn', onClick: openOwnRoute }, t('title'))));
  }

  return { RoutePage, StatusChip, SidebarItem, openOwnRoute, queryClient: rt.queryClient };
}

/* ---------- plugin descriptor and registration ---------- */

export function registerPlugin(ctx) {
  if (!ctx || typeof ctx.register !== 'function') return null;
  if (ctx.i18n && typeof ctx.i18n.register === 'function') {
    ctx.i18n.register({ en: MESSAGES.en, ko: MESSAGES.ko });
  }
  const storage = ctx.storage || { async get() { return null; }, async set() {}, async remove() {} };
  const ui = buildUi({ storage, queryClient: ctx.queryClient || null });
  const routesArea = SDK.ROUTES_AREA || 'routes';
  const sidebarArea = SDK.SIDEBAR_NAV_AREA || 'sidebar.nav';
  const paletteArea = SDK.PALETTE_AREA || 'palette';
  ctx.register({
    id: `${PLUGIN_ID}.route`, area: routesArea, order: 50, render: ui.RoutePage,
    data: { path: PAGE_PATH, title: MESSAGES.en.title, label: MESSAGES.en.title },
  });
  ctx.register({
    id: `${PLUGIN_ID}.status`, area: STATUS_BAR_AREA, order: 50, render: ui.StatusChip,
  });
  ctx.register({
    id: `${PLUGIN_ID}.nav`, area: sidebarArea, order: 50, render: ui.SidebarItem,
    data: { path: PAGE_PATH, title: MESSAGES.en.title, label: MESSAGES.en.title, codicon: 'project' },
  });
  ctx.register({
    id: `${PLUGIN_ID}.command`, area: paletteArea, order: 50,
    data: {
      id: `${PLUGIN_ID}.command`,
      title: MESSAGES.en.title, label: MESSAGES.en.title, description: MESSAGES.en.tagline,
      keywords: ['hermes-mam', 'usage', 'quota', 'limits'], run: ui.openOwnRoute,
    },
  });
  const qc = ui.queryClient;
  if (typeof ctx.onDispose === 'function') {
    ctx.onDispose(() => {
      if (!qc) return;
      try { if (typeof qc.cancelQueries === 'function') qc.cancelQueries({ queryKey: [QUERY_ROOT] }); } catch { /* already gone */ }
      for (const key of [[QUERY_ROOT, 'quota', 'active'], [QUERY_ROOT, 'quota', 'sweep'], [QUERY_ROOT, 'chat']]) {
        try { qc.removeQueries({ queryKey: key }); } catch { /* already gone */ }
      }
    });
  }
  return ui;
}

export default {
  id: PLUGIN_ID,
  name: 'Hermes MAM (Multi-Account Manager)',
  defaultEnabled: false,
  register(ctx) { registerPlugin(ctx); },
};

export const __internals = {
  PREF_KEY, QUERY_ROOT, QUOTA_INTERVAL_MS, CHAT_INTERVAL_MS, MODEL_OPTIONS_PARAMS, PAGE_PATH,
  HOST_ATOM_FIELDS, MISSING_HOST_ATOM, isAtomLike, readAtomValue, readHostState, selectHostAtoms, resolveLocaleInfo,
  maskEmails, sanitizeLabel, maskAlias, safePercent, safeIso, gatewayCondition, hashText,
  defaultPrefs, sanitizePrefs, updateAccountPrefs, setPrefsShape, createPrefsStore,
  remainingPercent, normalizeWindow, windowState, normalizeLastKnown, lastKnownVisible, accountCondition, normalizeProviders,
  normalizeSessionUsage, readFocusedSession, readActiveModelOptions, readSweepModelOptions,
  selectAccountReading, selectAccountReadings, selectDisplayReading, displayNameFor, conciseProviderName, describeStatic: { localeInfo, translate, formatLocalTime },
};

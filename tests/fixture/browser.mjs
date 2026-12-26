// Fixture-only browser harness: resolves host-provided dependencies via env paths, starts
// Vite on a loopback ephemeral port, and drives Playwright. No dependency is added to the plugin.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const FIXTURE_DIR = path.dirname(fileURLToPath(import.meta.url));
export const PACKAGE_ROOT = path.resolve(FIXTURE_DIR, '..', '..');

const exists = (p) => { try { fs.accessSync(p); return true; } catch { return false; } };
const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

function pickExport(target) {
  if (typeof target === 'string') return target;
  if (Array.isArray(target)) {
    for (const item of target) { const hit = pickExport(item); if (hit) return hit; }
    return null;
  }
  if (target && typeof target === 'object') {
    for (const cond of ['import', 'node', 'default', 'require']) {
      if (Object.hasOwn(target, cond)) { const hit = pickExport(target[cond]); if (hit) return hit; }
    }
  }
  return null;
}

export function esmEntryForPackage(pkgRoot) {
  const pkg = readJson(path.join(pkgRoot, 'package.json'));
  const exp = pkg.exports;
  let rel = null;
  if (exp && typeof exp === 'object' && !Array.isArray(exp)) {
    if (Object.hasOwn(exp, '.')) rel = pickExport(exp['.']);
    else if (!Object.keys(exp).some((key) => key.startsWith('.'))) rel = pickExport(exp);
  } else if (typeof exp === 'string') {
    rel = exp;
  }
  rel = rel || pkg.module || pkg.main || 'index.js';
  return path.resolve(pkgRoot, rel);
}

function packageRootUnder(dir, pkgName) {
  const direct = path.join(dir, pkgName);
  if (exists(path.join(direct, 'package.json'))) return direct;
  const nested = path.join(dir, 'node_modules', pkgName);
  if (exists(path.join(nested, 'package.json'))) return nested;
  return null;
}

export function loadEnvironment(env = process.env) {
  if (!env.MAM_DESKTOP_MODULES) throw new Error('MAM_DESKTOP_MODULES is required (path to the host node_modules directory).');
  if (!env.MAM_PLAYWRIGHT) throw new Error('MAM_PLAYWRIGHT is required (path to the host playwright/playwright-core package or node_modules).');
  if (!env.MAM_EVIDENCE) throw new Error('MAM_EVIDENCE is required (output directory for browser evidence).');
  const tmpRoot = path.resolve(env.TMPDIR || os.tmpdir());
  fs.mkdirSync(tmpRoot, { recursive: true });
  const rawModules = path.resolve(env.MAM_DESKTOP_MODULES);
  let modulesDir = null;
  for (const candidate of [rawModules, path.join(rawModules, 'node_modules')]) {
    if (exists(path.join(candidate, 'react', 'package.json'))) { modulesDir = candidate; break; }
  }
  if (!modulesDir) throw new Error(`MAM_DESKTOP_MODULES does not contain react/package.json: ${rawModules}`);
  const requiredPackages = ['vite', 'react', 'react-dom', '@tanstack/react-query', 'radix-ui', 'nanostores'];
  const missing = requiredPackages.filter((name) => !exists(path.join(modulesDir, name, 'package.json')));
  if (missing.length) throw new Error(`MAM_DESKTOP_MODULES is missing fixture packages: ${missing.join(', ')}`);
  const browserPath = env.MAM_BROWSER ? path.resolve(env.MAM_BROWSER) : null;
  if (browserPath && !exists(browserPath)) throw new Error(`MAM_BROWSER does not exist: ${browserPath}`);
  return {
    modulesDir,
    playwrightPath: path.resolve(env.MAM_PLAYWRIGHT),
    browserPath,
    evidenceDir: path.resolve(env.MAM_EVIDENCE),
    tmpRoot,
  };
}

function viteAliases(modulesDir) {
  const pkg = (name) => path.join(modulesDir, name);
  return [
    { find: '@hermes/plugin-sdk', replacement: path.join(FIXTURE_DIR, 'sdk.jsx') },
    { find: 'react-dom', replacement: pkg('react-dom') },
    { find: 'react', replacement: pkg('react') },
    { find: 'radix-ui', replacement: pkg('radix-ui') },
    { find: '@tanstack/react-query', replacement: pkg('@tanstack/react-query') },
    { find: 'nanostores', replacement: pkg('nanostores') },
  ];
}

function dependencyAllowRoots(modulesDir) {
  const roots = new Set([PACKAGE_ROOT, FIXTURE_DIR, modulesDir]);
  const add = (target) => {
    try {
      const real = fs.realpathSync(target);
      roots.add(real);
      // Allow the installed Desktop node_modules / pnpm store that owns these symlinks,
      // never a broader home directory.
      const nm = real.match(/^(.*?\/node_modules)(?:\/|$)/);
      if (nm) roots.add(nm[1]);
      // Match a PNPM virtual store wherever it resolves (including a global store not directly under node_modules).
      const pnpm = real.match(/^(.*?\/\.pnpm)(?:\/|$)/);
      if (pnpm) roots.add(pnpm[1]);
    } catch { /* validated package root */ }
  };
  add(modulesDir);
  for (const name of ['vite', 'react', 'react-dom', '@tanstack/react-query', 'radix-ui', 'nanostores']) {
    add(path.join(modulesDir, name));
  }
  return roots;
}

export async function startFixtureServer(envInfo) {
  const viteRoot = path.join(envInfo.modulesDir, 'vite');
  const viteEntry = esmEntryForPackage(viteRoot);
  const viteMod = await import(pathToFileURL(viteEntry).href);
  const createServer = viteMod.createServer || viteMod.default?.createServer;
  if (typeof createServer !== 'function') throw new Error(`Unable to load Vite createServer from ${viteEntry}`);
  const cacheDir = path.join(envInfo.tmpRoot, `mam-vite-${process.pid}`);
  fs.rmSync(cacheDir, { recursive: true, force: true });
  const allow = dependencyAllowRoots(envInfo.modulesDir);
  allow.add(cacheDir);
  const server = await createServer({
    configFile: false,
    root: FIXTURE_DIR,
    cacheDir,
    logLevel: 'warn',
    clearScreen: false,
    appType: 'spa',
    esbuild: { jsx: 'automatic' },
    resolve: { alias: viteAliases(envInfo.modulesDir), dedupe: ['react', 'react-dom'] },
    server: {
      host: '127.0.0.1',
      port: 0,
      strictPort: false,
      hmr: { host: '127.0.0.1' },
      fs: { strict: true, allow: [...allow] },
    },
  });
  await server.listen();
  const address = server.httpServer?.address();
  const port = address && typeof address === 'object' ? address.port : null;
  if (!port) { await server.close(); throw new Error('Vite did not expose an ephemeral loopback port.'); }
  return {
    url: `http://127.0.0.1:${port}/`,
    port,
    async close() {
      try { await server.close(); } catch { /* already closed */ }
      fs.rmSync(cacheDir, { recursive: true, force: true });
    },
  };
}

async function importPlaywright(rawPath) {
  const candidates = [];
  const addPackage = (root) => {
    if (!root) return;
    try { candidates.push(pathToFileURL(esmEntryForPackage(root)).href); } catch { /* next */ }
  };
  if (isFile(rawPath)) {
    candidates.push(pathToFileURL(rawPath).href);
  } else if (exists(rawPath)) {
    addPackage(packageRootUnder(rawPath, 'playwright'));
    addPackage(packageRootUnder(rawPath, 'playwright-core'));
    if (exists(path.join(rawPath, 'package.json'))) {
      const name = String(readJson(path.join(rawPath, 'package.json')).name || '');
      if (name.startsWith('playwright')) addPackage(rawPath);
    }
    try {
      const req = createRequire(path.join(rawPath, 'noop.cjs'));
      for (const pkg of ['playwright', 'playwright-core']) {
        try { candidates.push(pathToFileURL(req.resolve(pkg)).href); } catch { /* next */ }
      }
    } catch { /* next */ }
  }
  const unique = [...new Set(candidates)];
  const errors = [];
  for (const url of unique) {
    try {
      const mod = await import(url);
      const pw = mod.chromium ? mod : mod.default;
      if (pw && pw.chromium) return pw;
    } catch (error) { errors.push(`${url}: ${error.message}`); }
  }
  throw new Error(`Unable to load Playwright from ${rawPath}. Tried ${unique.length} entr${unique.length === 1 ? 'y' : 'ies'}.${errors.length ? ` ${errors[0]}` : ''}`);
}

export async function launchBrowser(envInfo) {
  const playwright = await importPlaywright(envInfo.playwrightPath);
  // Keep Playwright's Chromium profile under the short host-provided scratch dir.
  process.env.TMPDIR = envInfo.tmpRoot;
  const options = {
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
    env: { ...process.env, TMPDIR: envInfo.tmpRoot },
  };
  if (envInfo.browserPath) options.executablePath = envInfo.browserPath;
  return playwright.chromium.launch(options);
}

export async function openFixturePage(session, options = {}) {
  const context = await session.browser.newContext({
    viewport: options.viewport || { width: 1280, height: 900 },
    deviceScaleFactor: options.deviceScaleFactor || 1,
    locale: options.locale || 'en-US',
    colorScheme: options.colorScheme || 'light',
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console.error: ${message.text()}`);
  });
  page.on('response', (response) => {
    if (response.status() >= 400) errors.push(`http ${response.status()}: ${response.url()}`);
  });
  page.on('dialog', (dialog) => { errors.push(`unexpected dialog: ${dialog.message()}`); dialog.dismiss().catch(() => {}); });
  await page.exposeFunction('__mamCaptureWindowError', (message) => {
    errors.push(`window error: ${message}`);
  });
  await page.addInitScript(() => {
    window.addEventListener('error', (event) => {
      if (typeof window.__mamCaptureWindowError === 'function') {
        window.__mamCaptureWindowError(String(event.message || event.error));
      }
    });
  });
  const response = await page.goto(session.baseUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
  if (!response || !response.ok()) {
    await context.close();
    throw new Error(`Fixture page load failed: HTTP ${response ? response.status() : 'no response'}`);
  }
  await page.waitForFunction(() => !!window.__mamFixture, null, { timeout: 15000 });
  return { context, page, errors };
}

export async function withFixturePage(session, options, fn) {
  const handle = await openFixturePage(session, options);
  let result;
  let thrown = null;
  try {
    result = await fn(handle);
  } catch (error) {
    thrown = error;
    try {
      const failureShot = path.join(session.evidenceDir, `failure-${Date.now()}.png`);
      await handle.page.screenshot({ path: failureShot, animations: 'disabled' });
      session.screenshots.push({ name: path.basename(failureShot), file: failureShot, failure: true });
    } catch { /* page may be closed */ }
  } finally {
    await handle.context.close().catch(() => {});
  }
  if (thrown) throw thrown;
  if (handle.errors.length) throw new Error(`Browser reported console/page errors:\n${handle.errors.join('\n')}`);
  return result;
}

export async function capture(page, session, name, { fullPage = false } = {}) {
  // Screenshots always stay in MAM_EVIDENCE; approved synthetic images are copied to screenshots/ separately.
  const file = path.join(session.evidenceDir, name);
  await page.screenshot({ path: file, fullPage, animations: 'disabled' });
  session.screenshots.push({ name, file });
  return file;
}

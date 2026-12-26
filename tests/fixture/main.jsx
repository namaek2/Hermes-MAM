import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import plugin from '../../desktop/plugin.js';
import * as hostSdk from './sdk.jsx';
import { host, activePathAtom, fixtureControl } from './host.js';

const contributions = [];
const disposers = [];
const storage = {
  async get(key) {
    const raw = window.localStorage.getItem(key);
    return raw === null ? null : JSON.parse(raw);
  },
  async set(key, value) {
    window.localStorage.setItem(key, JSON.stringify(value));
  },
  async remove(key) {
    window.localStorage.removeItem(key);
  },
};

plugin.register({
  i18n: { register: hostSdk.registerI18n },
  storage,
  queryClient: hostSdk.queryClient,
  register(entry) { contributions.push(entry); },
  onDispose(fn) { if (typeof fn === 'function') disposers.push(fn); },
});

const THEMES = {
  light: {
    '--hermes-bg': '#ffffff', '--hermes-fg': '#181a1f', '--hermes-card': '#f6f7f9',
    '--hermes-border': '#d5d8de', '--hermes-muted-fg': '#5e6470', '--hermes-accent': '#135c99',
    '--hermes-accent-fg': '#ffffff', '--hermes-primary': '#135c99', '--hermes-primary-foreground': '#ffffff',
    '--hermes-danger': '#a3251f', '--hermes-warning': '#845800', '--hermes-success': '#17633a',
  },
  dark: {
    '--hermes-bg': '#101114', '--hermes-fg': '#f0f2f5', '--hermes-card': '#181b20',
    '--hermes-border': '#373d47', '--hermes-muted-fg': '#b2b8c4', '--hermes-accent': '#83c0ff',
    '--hermes-accent-fg': '#0b1724', '--hermes-primary': '#83c0ff', '--hermes-primary-foreground': '#0b1724',
    '--hermes-danger': '#ff9a92', '--hermes-warning': '#ecc06a', '--hermes-success': '#82d8a6',
  },
};

function applyTheme(theme) {
  const name = theme === 'dark' ? 'dark' : 'light';
  const root = document.documentElement;
  root.dataset.theme = name;
  root.style.colorScheme = name;
  for (const [key, value] of Object.entries(THEMES[name])) root.style.setProperty(key, value);
}

const routeEntry = contributions.find((entry) => entry.area === hostSdk.ROUTES_AREA);
const navEntries = contributions.filter((entry) => entry.area === hostSdk.SIDEBAR_NAV_AREA);
const statusEntries = contributions.filter((entry) => entry.area === 'statusBar.right');
const paletteEntries = contributions.filter((entry) => entry.area === hostSdk.PALETTE_AREA);
const ROUTE_PATH = routeEntry?.data?.path || '/hermes-mam';

function ConnectionsStub() {
  function back() { host.navigate(ROUTE_PATH); }
  return (
    <section className="fixture-stub" data-testid="connections-stub">
      <h1>Connections (fixture)</h1>
      <p>No real authentication, account mutation or network call happens here.</p>
      <button type="button" className="fixture-btn" onClick={back}>Back to MAM</button>
    </section>
  );
}

function HomeStub() {
  function open() { host.navigate(ROUTE_PATH); }
  return (
    <section className="fixture-stub">
      <h1>Fixture home</h1>
      <p>The MAM route is closed. The status chip stays mounted.</p>
      <button type="button" className="fixture-btn" onClick={open}>Open /hermes-mam</button>
    </section>
  );
}

function App() {
  const path = hostSdk.useValue(activePathAtom);
  const locale = hostSdk.useValue(hostSdk.localeAtom);
  const [theme, setThemeState] = React.useState('light');
  const [paletteOpen, setPaletteOpen] = React.useState(false);

  React.useEffect(() => { applyTheme(theme); }, [theme]);
  React.useEffect(() => { document.documentElement.lang = locale === 'ko' ? 'ko' : 'en'; }, [locale]);
  React.useEffect(() => {
    window.__mamFixture = {
      ...fixtureControl,
      setTheme(next) {
        const name = next === 'dark' ? 'dark' : 'light';
        setThemeState(name);
        applyTheme(name);
      },
      setLocale(next) { hostSdk.setLocale(next); },
      getContributions() {
        return contributions.map((entry) => ({
          id: entry.id,
          area: entry.area,
          path: entry.data?.path || null,
          title: entry.data?.title || null,
        }));
      },
      getQueryCache() {
        return hostSdk.queryClient.getQueryCache().getAll().map((query) => ({
          queryKey: query.queryKey,
          status: query.state.status,
        }));
      },
      getQueryCacheDump() {
        return JSON.stringify(hostSdk.queryClient.getQueryCache().getAll().map((query) => ({
          queryKey: query.queryKey,
          data: query.state.data ?? null,
        })));
      },
      dispose() {
        for (const fn of disposers.splice(0)) { try { fn(); } catch { /* fixture disposal */ } }
      },
    };
    return () => { delete window.__mamFixture; };
  }, []);

  const Route = routeEntry?.render;
  let page = <HomeStub />;
  if (path === ROUTE_PATH && Route) page = <Route />;
  else if (path === '/connections') page = <ConnectionsStub />;

  return (
    <div className="fixture-shell" data-theme={theme}>
      <header className="fixture-top">
        <div className="fixture-brand">Hermes Desktop <span>fixture</span></div>
        <nav className="fixture-actions" aria-label="Fixture controls">
          <button type="button" className="fixture-btn" data-testid="home-button" onClick={() => activePathAtom.set('/')}>Home</button>
          <button type="button" className="fixture-btn" data-testid="palette-button" aria-expanded={paletteOpen} onClick={() => setPaletteOpen((v) => !v)}>Commands</button>
          <button
            type="button" className="fixture-btn" data-testid="theme-toggle"
            onClick={() => { const next = theme === 'light' ? 'dark' : 'light'; setThemeState(next); applyTheme(next); }}
          >
            Theme: {theme}
          </button>
          <select
            className="fixture-select" data-testid="locale-select" aria-label="Fixture language"
            value={locale} onChange={(event) => hostSdk.setLocale(event.target.value)}
          >
            <option value="en">English</option>
            <option value="ko">한국어</option>
          </select>
        </nav>
      </header>
      {paletteOpen && (
        <div className="fixture-palette" role="region" aria-label="Fixture command palette">
          {paletteEntries.map((entry) => (
            <button
              key={entry.id} type="button" className="fixture-btn" data-testid={`palette-${entry.id}`}
              onClick={() => {
                try { entry.data?.run?.(); } catch { /* fixture command */ }
                setPaletteOpen(false);
              }}
            >
              {entry.data?.label || entry.id}
            </button>
          ))}
        </div>
      )}
      <div className="fixture-body">
        <aside className="fixture-sidebar" aria-label="Fixture sidebar">
          <p className="fixture-sidebar-title">Sidebar nav</p>
          <div data-testid="sidebar-nav">
            {navEntries.map((entry) => (entry.render ? <entry.render key={entry.id} /> : null))}
          </div>
        </aside>
        <div className="fixture-workspace" data-path={path}>{page}</div>
      </div>
      <footer className="fixture-statusbar">
        <span className="fixture-status-note">Fixture status bar</span>
        <div className="fixture-status-right" data-testid="status-right">
          {statusEntries.map((entry) => (entry.render ? <entry.render key={entry.id} /> : null))}
        </div>
      </footer>
    </div>
  );
}

applyTheme('light');
createRoot(document.getElementById('root')).render(
  <QueryClientProvider client={hostSdk.queryClient}>
    <App />
  </QueryClientProvider>,
);

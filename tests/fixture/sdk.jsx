// Fixture-only @hermes/plugin-sdk adapter. Uses real React, TanStack Query, nanostores and radix-ui.
import * as React from 'react';
import * as TanStackQuery from '@tanstack/react-query';
import { Popover as RadixPopover } from 'radix-ui';
import { atom } from 'nanostores';
import { host } from './host.js';

export { host };
export const ROUTES_AREA = 'routes';
export const SIDEBAR_NAV_AREA = 'sidebar.nav';
export const PALETTE_AREA = 'palette';

export const queryClient = new TanStackQuery.QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false } },
});

export function useQuery(options) {
  return TanStackQuery.useQuery(options);
}

// Strict parity with the installed SDK's `useStore as useValue`: atoms only, never plain records.
export function useValue(store) {
  if (!store || typeof store !== 'object' || typeof store.get !== 'function' || typeof store.listen !== 'function' || !('value' in store)) {
    throw new Error('fixture SDK useValue expects a single nanostores atom, not a record');
  }
  const subscribe = React.useCallback((onStoreChange) => store.listen(() => onStoreChange()), [store]);
  const getSnapshot = React.useCallback(() => store.get(), [store]);
  return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

// Forward refs so Radix PopoverTrigger asChild can anchor to the real button.
export const Button = React.forwardRef(function Button({ className = '', type = 'button', ...rest }, ref) {
  return React.createElement('button', { ref, type, className, ...rest });
});

export const Input = React.forwardRef(function Input({ className = '', ...rest }, ref) {
  return React.createElement('input', { ref, className, ...rest });
});

const RadixRoot = RadixPopover.Root || RadixPopover.Popover;
export const Popover = RadixRoot;
export const PopoverTrigger = RadixPopover.Trigger;

export function PopoverContent(props) {
  const content = React.createElement(RadixPopover.Content, props);
  // Radix Portal is a forwardRef component (object), not a plain function.
  if (RadixPopover.Portal) {
    return React.createElement(RadixPopover.Portal, null, content);
  }
  return content;
}

// Reactive fixture i18n registry. Like the real SDK, usePluginI18n returns a bare t function
// with no `.locale` property; locale is resolved through the registered localeTag key.
export const localeAtom = atom('en');
const dictionaries = {};
export function registerI18n(next) {
  Object.assign(dictionaries, next || {});
}
export function setLocale(locale) {
  localeAtom.set(locale === 'ko' ? 'ko' : 'en');
}

export function usePluginI18n(pluginId) {
  const locale = useValue(localeAtom);
  const bundle = dictionaries[locale] || dictionaries.en || {};
  const fallback = dictionaries.en || {};
  return React.useCallback((key, vars) => {
    const entry = bundle[key] ?? fallback[key];
    if (typeof entry === 'function') return String(entry(vars || {}));
    if (typeof entry === 'string') {
      let out = entry;
      if (vars) for (const [name, value] of Object.entries(vars)) out = out.replaceAll(`{${name}}`, String(value));
      return out;
    }
    return key;
  }, [bundle, fallback, pluginId]);
}

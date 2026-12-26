// Mirrors only the public SDK surface named in the sanitized contract.
export const ROUTES_AREA = 'routes';
export const SIDEBAR_NAV_AREA = 'sidebar.nav';
export const PALETTE_AREA = 'palette';
export const host = null;
export const queryClient = null;
// Parity with the installed SDK: useValue is atom-only (nanostores useStore) and
// usePluginI18n returns a bare t function without a `.locale` property.
export const useValue = (store) => {
  if (!store || typeof store.get !== 'function' || typeof store.listen !== 'function' || !('value' in store)) {
    throw new Error('SDK useValue only accepts a nanostores atom');
  }
  throw new Error('SDK hook outside fixture');
};
export const useQuery = () => { throw new Error('SDK hook outside fixture'); };
export const usePluginI18n = () => (key) => key;
const el = (tag) => function Stub() { return null; };
export const Button = el('button');
export const Input = el('input');
const Stub = el('div');
export const Popover = Stub;
export const PopoverTrigger = Stub;
export const PopoverContent = Stub;

// Isolated SDK/React mock loader for Node tests. Production files are untouched.
const here = new URL('./', import.meta.url);
const MAP = {
  '@hermes/plugin-sdk': new URL('./sdk-mock.mjs', here).href,
  'react': new URL('./react-mock.mjs', here).href,
  'react/jsx-runtime': new URL('./jsx-mock.mjs', here).href,
  'react/jsx-dev-runtime': new URL('./jsx-mock.mjs', here).href,
};

export async function resolve(specifier, context, nextResolve) {
  if (Object.hasOwn(MAP, specifier)) return { url: MAP[specifier], shortCircuit: true };
  return nextResolve(specifier, context);
}

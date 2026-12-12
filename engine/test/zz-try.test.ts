import { it } from 'vitest';
it('imports lists.js', async () => {
  const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };
  const mq = () => ({ matches: false, addEventListener() {}, addListener() {} });
  Object.assign(globalThis, { localStorage: mem(), sessionStorage: mem(), matchMedia: mq });
  const m = await import('../src/web/lists.js');
  console.log('KEYS', Object.keys(m).length);
});

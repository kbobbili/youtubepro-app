// Starts the catalog worker (catalog-worker.ts) in a worker thread: the server runs TypeScript with no build step, and a
// worker started from plain Node or a test runner has no TypeScript loader of its own, so it registers tsx first.
import { register } from 'tsx/esm/api';

register();
await import('./catalog-worker.ts');

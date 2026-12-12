import { P, Q } from './state.js';
import { load } from './data.js';
import { saveQueue, toast } from './player.js';
import { clearCopy } from './stored.js';
import { INVITE, signedOut, signinHooks, startSignin } from './ui/signin.js';

// ---- Muzic's side of signing in (the shared part: ui/signin.js; kapps-paths.md §4) ----
// Signed out: playback stops, the queue stays saved on this device, and the stored catalog goes (its owner's copy holds
// Health and quota, never left on a removed device), unless an expired invite link keeps it (p2-instant-open.md §5).
// A redeemed link clears the last person's stored catalog before the new person's first open (§5; 500 ms at most).
export { INVITE, signedOut };
export function start1() {
  signinHooks({
    name: 'Muzic',
    home: '/muzic/', // the page showing "This link has expired" is Muzic
    signedOut(keepCopy) {
      clearTimeout(load.retry);
      if (!keepCopy) void clearCopy();
      try { if (Q.items.length) saveQueue(); P.yt?.pauseVideo?.(); } catch { /* no player yet */ }
    },
    redeemed: () => clearCopy(),
    hello: (name) => toast(`Signed in as ${name}`),
  });
  startSignin(load);
}

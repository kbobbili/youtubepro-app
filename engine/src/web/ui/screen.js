// ---- Screen class (p4b-tokens-sizes.md §3), shared by Muzic and Moviez: exactly one of web, phone, tv ----
// TV: the WebView shell adds KappsTV/1 to its user agent (§3.1); ?screen=tv tries it in a desktop browser for the rest
// of the tab (hash routes and reloads keep it), ?screen=auto goes back. Phone: below 600 px wide, or a phone turned
// sideways (dashboard-mobile.md §3.1). Web: everything else, tablets and touch laptops included.
export const PHONE_MQ = matchMedia('(max-width: 599px), (max-height: 500px) and (pointer: coarse)');
const TV_UA = 'KappsTV/1';
function tvAsked() {
  const q = new URLSearchParams(location.search).get('screen');
  try {
    if (q === 'tv') sessionStorage.setItem('mz-screen', 'tv');
    else if (q === 'auto') sessionStorage.removeItem('mz-screen');
    return navigator.userAgent.includes(TV_UA) || sessionStorage.getItem('mz-screen') === 'tv';
  } catch { return navigator.userAgent.includes(TV_UA) || q === 'tv'; } // storage blocked: the address alone
}
const TV = tvAsked(); // fixed for the page's life: a TV never becomes a phone
export function screenClass() { return TV ? 'tv' : PHONE_MQ.matches ? 'phone' : 'web'; }
/** Sets the body class; returns the screen. The app redraws what depends on it. */
export function applyScreen() {
  const screen = screenClass();
  for (const c of ['web', 'phone', 'tv']) document.body.classList.toggle(c, c === screen);
  return screen;
}

# lib

`preact-htm.js` is a verbatim copy of
<https://unpkg.com/htm@3.1.1/preact/standalone.module.js>
(htm 3.1.1 with Preact and hooks bundled; MIT licence). Add it as described in the main README, step 3.

It is vendored, not loaded from a CDN, so the app depends on no third-party server at runtime and never changes under you.
The app imports `html`, `render`, `useState`, `useEffect` (and later `useMemo`, `useCallback`, `useRef`) from it.

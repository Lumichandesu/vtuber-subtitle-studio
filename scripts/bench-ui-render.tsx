/**
 * UI render cost: one full studio render vs one level-meter render (react-dom/server, as a proxy for
 * the work React does per update), and how often the meter is told to redraw over 600 frames of
 * speech-like mic levels. Usage: bun scripts/bench-ui-render.tsx
 */
import { renderToString } from 'react-dom/server';
(globalThis as any).localStorage = { getItem: () => null, setItem: () => {} };
(globalThis as any).window = globalThis;
const { App } = await import('../src-ui/App');
const { LevelMeter } = await import('../src-ui/components/MicTestStudio');
const { createLevelStore } = await import('../src-ui/hooks/levelStore');
const { UI_TRANSLATIONS } = await import('../src-ui/i18n/translations');
const time = (f: () => unknown, n = 300) => { for (let i = 0; i < 30; i++) f(); const t = performance.now(); for (let i = 0; i < n; i++) f(); return (performance.now() - t) / n; };
const store = createLevelStore();
const app = time(() => renderToString(<App />));
const meter = time(() => renderToString(<LevelMeter store={store} vadThreshold={0.01} t={UI_TRANSLATIONS.th} />), 3000);
// 60 frames of speech-like levels: how many times the meter is told to redraw.
let notified = 0; store.subscribe(() => notified++);
for (let f = 0; f < 600; f++) { const lvl = 0.05 + 0.04 * Math.sin(f / 7) + 0.01 * Math.sin(f * 1.3); store.set(lvl, lvl > 0.01); }
console.log(JSON.stringify({ appRenderMs: +app.toFixed(3), meterRenderMs: +meter.toFixed(4), meterUpdatesPer600Frames: notified }));

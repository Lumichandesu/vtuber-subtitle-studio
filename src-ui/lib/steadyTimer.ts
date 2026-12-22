/**
 * setTimeout that keeps time while the studio is minimised.
 *
 * Browsers slow the timers of a hidden page to one a second and later to one a minute, and a
 * streamer hides the studio behind the game. A timer inside a worker is not slowed down, so a
 * line still ends 400 ms after the last word.
 */
const SOURCE = `const t = new Map();
onmessage = ({ data: [id, ms] }) => {
  clearTimeout(t.get(id));
  if (ms === null) { t.delete(id); return; }
  t.set(id, setTimeout(() => { t.delete(id); postMessage(id); }, ms));
};`;

let worker: Worker | null | undefined;
let nextId = 1;
const callbacks = new Map<number, () => void>();

function getWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    worker = new Worker(URL.createObjectURL(new Blob([SOURCE], { type: 'text/javascript' })));
    worker.onmessage = (e: MessageEvent<number>) => {
      const fn = callbacks.get(e.data);
      callbacks.delete(e.data);
      fn?.();
    };
  } catch {
    worker = null;
  }
  return worker;
}

/** Runs `fn` after `ms`. Returns a function that cancels it. */
export function steadyTimeout(fn: () => void, ms: number): () => void {
  const w = getWorker();
  if (!w) {
    const id = setTimeout(fn, ms);
    return () => clearTimeout(id);
  }
  const id = nextId++;
  callbacks.set(id, fn);
  w.postMessage([id, ms]);
  return () => {
    if (callbacks.delete(id)) w.postMessage([id, null]);
  };
}

/** What a pressed key is called in the settings, as src-server/src/hotkeys.rs reads it. */
const NAMES: Record<string, string> = {
  Insert: 'Insert', Delete: 'Delete', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', Pause: 'Pause', ScrollLock: 'ScrollLock',
};

type Pressed = Pick<KeyboardEvent, 'code' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>;

/**
 * `keys` once a whole combination is down, `wrong` for one that would take a plain letter away from
 * everything else, and nothing while only Ctrl, Alt or Shift is held.
 */
export function readHotkey(e: Pressed): { keys: string } | { wrong: true } | null {
  if (/^(Control|Alt|Shift|Meta)/.test(e.code) || e.metaKey) return null;
  const plain = /^Key([A-Z])$/.exec(e.code)?.[1] ?? /^Digit(\d)$/.exec(e.code)?.[1];
  const alone = /^F([1-9]|1\d|2[0-4])$/.test(e.code) ? e.code : /^Numpad(\d)$/.test(e.code) ? `Num${e.code.slice(6)}` : NAMES[e.code];
  const name = plain ?? alone;
  if (!name) return { wrong: true };
  if ((plain || name === 'Delete') && !e.ctrlKey && !e.altKey) return { wrong: true };
  return { keys: [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', name].filter(Boolean).join('+') };
}

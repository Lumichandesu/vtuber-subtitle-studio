import React, { useRef, useState } from 'react';
import { CircleAlert, EyeOff, Keyboard, Mic, Plus, X } from 'lucide-react';
import type { HotkeyAction, HotkeyStatus } from '../types';
import { readHotkey } from '../lib/hotkey';
import type { UILang } from '../i18n/translations';
import { LIVE_TEXT } from '../i18n/live';

/** Waits for a key and gives it back by name. */
const HotkeyButton: React.FC<{ keys?: string; label: string; uiLang: UILang; onPick: (keys: string) => void }> = ({ keys, label, uiLang, onPick }) => {
  const k = LIVE_TEXT[uiLang].keys;
  const [waiting, setWaiting] = useState(false);
  const [wrong, setWrong] = useState(false);
  return (
    <span className="flex flex-col items-end gap-1">
      <span className="flex items-center gap-1">
        <button
          type="button"
          aria-label={`${label}: ${keys ?? k.set}`}
          aria-pressed={waiting}
          onClick={() => { setWaiting(true); setWrong(false); }}
          onBlur={() => { setWaiting(false); setWrong(false); }}
          onKeyDown={(e) => {
            if (!waiting || e.key === 'Tab') return;
            e.preventDefault();
            e.stopPropagation();
            if (e.key === 'Escape') return setWaiting(false);
            const got = readHotkey(e.nativeEvent);
            if (!got) return;
            if ('wrong' in got) return setWrong(true);
            setWaiting(false);
            setWrong(false);
            onPick(got.keys);
          }}
          className={`btn min-w-[9.5rem] ${waiting ? 'btn-primary' : 'btn-secondary'} ${keys && !waiting ? 'font-mono' : ''}`}
        >
          <Keyboard className="w-4 h-4" aria-hidden="true" />
          <span>{waiting ? k.press : keys ?? k.set}</span>
        </button>
        {keys && !waiting && (
          <button type="button" onClick={() => onPick('')} className="btn btn-ghost btn-icon" aria-label={`${k.clear}: ${label}`} title={k.clear}>
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </span>
      {waiting && <span className="hint text-right" role="status">{wrong ? k.needsModifier : k.example}</span>}
    </span>
  );
};

interface LiveSettingsProps {
  uiLang: UILang;
  hotkeys: HotkeyStatus;
  hiddenWords: string[];
  onChangeHotkeys: (change: Partial<Record<HotkeyAction, string>>) => void;
  onChangeHiddenWords: (words: string[]) => void;
}

/** What helps while the stream is on. */
export const LiveSettings: React.FC<LiveSettingsProps> = ({ uiLang, hotkeys, hiddenWords, onChangeHotkeys, onChangeHiddenWords }) => {
  const l = LIVE_TEXT[uiLang];
  const [word, setWord] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const actions = [
    { id: 'mic' as const, icon: Mic, title: l.keys.mic, desc: l.keys.micDesc },
    { id: 'hide' as const, icon: EyeOff, title: l.keys.hide, desc: l.keys.hideDesc },
  ];
  return (
    <div className="space-y-6">
      {hotkeys.works && (
        <div className="space-y-3">
          <div>
            <h3 className="field-label">{l.keys.title}</h3>
            <p className="hint">{l.keys.desc}</p>
          </div>
          <ul className="space-y-2">
            {actions.map(({ id, icon: Icon, title, desc }) => (
              <li key={id} className="box space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="flex items-start gap-2.5 min-w-0 flex-1 basis-40">
                    <Icon className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-ink">{title}</span>
                      <span className="hint block">{desc}</span>
                    </span>
                  </span>
                  <HotkeyButton keys={hotkeys.keys[id]} label={title} uiLang={uiLang} onPick={(keys) => onChangeHotkeys({ [id]: keys })} />
                </div>
                {hotkeys.taken.includes(id) && (
                  <p role="alert" className="notice notice-warn">
                    <CircleAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{l.keys.taken}</span>
                  </p>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="space-y-3">
        <div>
          <label htmlFor="hidden-word" className="field-label">{l.hidden.title}</label>
          <p className="hint">{l.hidden.desc}</p>
        </div>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const next = word.trim();
            if (!next) return;
            if (!hiddenWords.includes(next)) onChangeHiddenWords([...hiddenWords, next]);
            setWord('');
            input.current?.focus();
          }}
        >
          <input ref={input} id="hidden-word" type="text" autoComplete="off" maxLength={60} value={word} placeholder={l.hidden.placeholder} onChange={(e) => setWord(e.target.value)} className="field flex-1" />
          <button type="submit" disabled={!word.trim()} className="btn btn-primary">
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>{l.hidden.add}</span>
          </button>
        </form>
        {hiddenWords.length === 0 ? (
          <p className="py-4 text-center text-sm text-muted rounded-xl border border-dashed border-line-strong">{l.hidden.empty}</p>
        ) : (
          <ul className="flex flex-wrap gap-1.5">
            {hiddenWords.map((w) => (
              <li key={w} className="inline-flex items-center gap-1 rounded-full border border-line-strong bg-sunken pl-3 pr-1 py-0.5 text-sm text-ink max-w-full">
                <span className="truncate">{w}</span>
                <button type="button" onClick={() => onChangeHiddenWords(hiddenWords.filter((x) => x !== w))} className="btn btn-ghost btn-icon !min-h-[26px] !min-w-[26px] !p-1 !rounded-full" aria-label={`${l.hidden.remove}: ${w}`} title={l.hidden.remove}>
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="hint">{l.hidden.hint}</p>
      </div>
    </div>
  );
};

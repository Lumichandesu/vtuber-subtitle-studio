import React, { useEffect, useRef, useState } from 'react';
import { Megaphone, Plus, RotateCcw, Trash2 } from 'lucide-react';
import type { Phrase } from '../types';
import { FIRST_PHRASES } from '../lib/phrases';
import type { UILang } from '../i18n/translations';
import { UI_TRANSLATIONS } from '../i18n/translations';
import { LIVE_TEXT } from '../i18n/live';
import { Modal } from './Modal';

const MAX_PHRASES = 48;

/** Makes the phrase buttons the streamer's own. What is typed is saved as it is typed. */
export const PhrasesModal: React.FC<{ phrases: Phrase[] | null; uiLang: UILang; sourceLang: string; onChange: (phrases: Phrase[] | null) => void; onClose: () => void }> = ({ phrases, uiLang, sourceLang, onChange, onClose }) => {
  const p = LIVE_TEXT[uiLang].phrases;
  // Kept here while the dialog is open: a phrase with nothing in it yet is not worth saving.
  const [items, setItems] = useState<Phrase[]>(phrases ?? FIRST_PHRASES);
  const list = useRef<HTMLUListElement>(null);
  const added = useRef(false);
  // The language being spoken first, because that one is needed.
  const langs = (['th', 'ja', 'en'] as const).toSorted((a, b) => Number(b === sourceLang) - Number(a === sourceLang));

  const change = (next: Phrase[]) => {
    setItems(next);
    onChange(next.filter((x) => langs.some((l) => x[l]?.trim())));
  };

  useEffect(() => {
    if (!added.current) return;
    added.current = false;
    list.current?.querySelector<HTMLInputElement>('li:last-child input')?.focus();
  }, [items.length]);

  return (
    <Modal wide title={p.title} desc={p.desc} icon={<Megaphone className="w-4 h-4" />} tone="step-pink" closeLabel={UI_TRANSLATIONS[uiLang].closeBtn} onClose={onClose}>
      <div className="space-y-4">
        {items.length === 0 && <p className="py-5 text-center text-sm text-muted rounded-xl border border-dashed border-line-strong">{p.empty}</p>}
        <ul ref={list} className="space-y-2">
          {items.map((item) => (
            <li key={item.id} className="box !p-2 flex items-center gap-2">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 flex-1 min-w-0">
                {langs.map((lang) => (
                  <label key={lang} className="flex items-center gap-2 min-w-0">
                    <span className="hint w-14 shrink-0">{p.lang[lang]}</span>
                    <input
                      type="text"
                      lang={lang}
                      autoComplete="off"
                      maxLength={200}
                      value={item[lang] ?? ''}
                      placeholder={lang === sourceLang ? '' : p.auto}
                      onChange={(e) => change(items.map((x) => (x.id === item.id ? { ...x, [lang]: e.target.value } : x)))}
                      className="field min-w-0 flex-1"
                    />
                  </label>
                ))}
              </div>
              <button type="button" onClick={() => change(items.filter((x) => x.id !== item.id))} className="btn btn-ghost btn-icon text-danger" aria-label={p.remove} title={p.remove}>
                <Trash2 className="w-4 h-4" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={items.length >= MAX_PHRASES}
              onClick={() => { added.current = true; setItems([...items, { id: `p${Date.now().toString(36)}` }]); }}
              className="btn btn-secondary"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>{p.add}</span>
            </button>
            <button type="button" onClick={() => { setItems(FIRST_PHRASES); onChange(null); }} className="btn btn-ghost">
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              <span>{p.reset}</span>
            </button>
          </div>
          <button type="button" onClick={onClose} className="btn btn-primary">{p.done}</button>
        </div>
      </div>
    </Modal>
  );
};

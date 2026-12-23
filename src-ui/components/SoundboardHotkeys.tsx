import React from 'react';
import { Megaphone, Pencil } from 'lucide-react';
import type { Phrase } from '../types';
import { FIRST_PHRASES } from '../lib/phrases';
import type { UILang } from '../i18n/translations';
import { UI_TRANSLATIONS } from '../i18n/translations';
import { LIVE_TEXT } from '../i18n/live';
import type { AppEdition } from '../App';
import { ProChip } from './ui';

interface SoundboardHotkeysProps {
  uiLang: UILang;
  edition: AppEdition;
  sourceLang: string;
  /** null for the ones that come with the studio. */
  phrases: Phrase[] | null;
  onSay: (phrase: Phrase) => void;
  onEdit: () => void;
}

/** One press puts a phrase on screen. */
export const SoundboardHotkeys: React.FC<SoundboardHotkeysProps> = ({ uiLang, edition, sourceLang, phrases, onSay, onEdit }) => {
  const t = UI_TRANSLATIONS[uiLang];
  const l = LIVE_TEXT[uiLang].phrases;
  const items = phrases ?? FIRST_PHRASES;
  const texts = (p: Phrase) => [uiLang, sourceLang as UILang, 'th', 'ja', 'en'].map((x) => p[x as UILang]).filter(Boolean) as string[];

  return (
    <section className="order-3 lg:order-none min-w-0 panel space-y-3" aria-labelledby="phrases-title">
      <div className="panel-head">
        <div className="flex items-center gap-2.5 min-w-0">
          <Megaphone className="w-4 h-4 shrink-0" aria-hidden="true" />
          <h2 id="phrases-title" className="text-[0.9375rem] font-semibold text-ink">{t.soundboardTitle}</h2>
          {edition === 'free' && <ProChip />}
          <span className="hint truncate hidden sm:inline">{t.soundboardSub}</span>
        </div>
        <button type="button" onClick={onEdit} className="btn btn-secondary btn-sm">
          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{l.edit}</span>
        </button>
      </div>

      {items.length === 0 ? (
        <p className="py-5 text-center text-sm text-muted rounded-xl border border-dashed border-line-strong">{l.empty}</p>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
          {items.map((phrase) => {
            const [title, second] = [...new Set(texts(phrase))];
            return (
              <button key={phrase.id} type="button" onClick={() => onSay(phrase)} className="tile !px-2.5 !py-2 min-w-0" title={title}>
                <span className="tile-title block truncate">{title}</span>
                {second && <span className="tile-desc block truncate">{second}</span>}
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
};

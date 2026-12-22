import React from 'react';
import type { TranslationConfig } from '../../src-server/types/schema';
import type { UILang } from '../i18n/translations';
import { UI_TRANSLATIONS } from '../i18n/translations';
import type { AppEdition } from '../App';

const LANGS = [
  { code: 'th', native: 'ภาษาไทย' },
  { code: 'ja', native: '日本語' },
  { code: 'en', native: 'English' },
] as const;

interface LanguagePickerProps {
  language: TranslationConfig;
  uiLang: UILang;
  edition: AppEdition;
  onChange: (change: Partial<TranslationConfig>) => void;
}

/** What is spoken, and what viewers read. The spoken language is never offered as a translation. */
export const LanguagePicker: React.FC<LanguagePickerProps> = ({ language, uiLang, edition, onChange }) => {
  const t = UI_TRANSLATIONS[uiLang];
  const targets = language.targetLangs.filter((l) => l !== language.sourceLang);

  const speak = (code: (typeof LANGS)[number]['code']) => {
    const left = language.targetLangs.filter((l) => l !== code);
    // Picking a language that was shown as a translation swaps the two.
    const next = left.length ? left : [language.sourceLang === code || language.sourceLang === 'auto' ? (code === 'en' ? 'th' : 'en') : language.sourceLang];
    onChange({ sourceLang: code, targetLangs: edition === 'free' ? next.slice(0, 1) : next });
  };

  const toggle = (code: string) => {
    if (edition === 'free') return onChange({ targetLangs: [code] });
    if (!targets.includes(code)) return onChange({ targetLangs: [...targets, code] });
    if (targets.length > 1) onChange({ targetLangs: targets.filter((l) => l !== code) });
  };

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-3">
      <div className="space-y-1.5" role="group" aria-labelledby="src-lang-label">
        <span id="src-lang-label" className="field-label block">{t.sourceLangLabel}</span>
        <div className="grid grid-cols-3 gap-1.5">
          {LANGS.map((l) => (
            <button key={l.code} type="button" lang={l.code} onClick={() => speak(l.code)} aria-pressed={language.sourceLang === l.code} className="tile !px-1 !py-2.5 text-center">
              <span className="tile-title">{l.native}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="space-y-1.5" role="group" aria-labelledby="tgt-lang-label">
        <div className="flex items-center justify-between gap-2">
          <span id="tgt-lang-label" className="field-label">{t.targetLangLabel}</span>
          {edition === 'free' && <span className="text-xs text-warn">{t.oneLangInFree}</span>}
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {LANGS.filter((l) => l.code !== language.sourceLang).map((l) => (
            <button key={l.code} type="button" lang={l.code} onClick={() => toggle(l.code)} aria-pressed={targets.includes(l.code)} className="tile !px-1 !py-2.5 text-center">
              <span className="tile-title">{l.native}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

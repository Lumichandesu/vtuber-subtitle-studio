import React from 'react';
import { BookOpenText, Crown, Languages, Mic, Moon, Sun, Tv } from 'lucide-react';
import type { UILang } from '../i18n/translations';
import { UI_TRANSLATIONS } from '../i18n/translations';
import { LAYOUT_TEXT } from '../i18n/layout';
import type { AppEdition } from '../App';

export type Light = 'ok' | 'idle' | 'warn';

export interface StatusItem {
  light: Light;
  text: string;
  onOpen: () => void;
}

interface HeaderProps {
  mic: StatusItem;
  translator: StatusItem;
  obs: StatusItem;
  uiLang: UILang;
  edition: AppEdition;
  theme: 'dark' | 'light';
  onChangeUILang: (lang: UILang) => void;
  onToggleTheme: () => void;
  onOpenObs: () => void;
  onOpenManual: () => void;
  onOpenProModal: () => void;
}

const UI_LANGS: { code: UILang; label: string; name: string }[] = [
  { code: 'th', label: 'TH', name: 'ภาษาไทย' },
  { code: 'ja', label: 'JP', name: '日本語' },
  { code: 'en', label: 'EN', name: 'English' },
];

const LIGHT: Record<Light, string> = { ok: 'bg-[#3FA673]', idle: 'bg-line-strong', warn: 'bg-[#D9A441]' };

/** One part of the chain from voice to screen. Pressing it opens the place to fix it. */
const Status: React.FC<{ icon: React.ElementType; name: string; item: StatusItem }> = ({ icon: Icon, name, item }) => (
  <button type="button" onClick={item.onOpen} className="status" title={`${name}: ${item.text}`}>
    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
    <span className="hidden xl:inline text-muted">{name}</span>
    <span className={`dot ${LIGHT[item.light]}`} aria-hidden="true" />
    <span className="font-medium text-ink">{item.text}</span>
  </button>
);

export const Header: React.FC<HeaderProps> = ({ mic, translator, obs, uiLang, edition, theme, onChangeUILang, onToggleTheme, onOpenObs, onOpenManual, onOpenProModal }) => {
  const t = UI_TRANSLATIONS[uiLang];
  const l = LAYOUT_TEXT[uiLang];
  return (
    <header className="sticky top-0 z-40 bg-paper/95 backdrop-blur border-b border-line">
      <div className="max-w-[1760px] mx-auto px-4 lg:px-6 min-h-16 py-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex items-center gap-3 min-w-0">
          <img
            src="/app-icon.png"
            alt=""
            width={40}
            height={40}
            className="w-10 h-10 rounded-xl object-cover border-[1.5px] border-[#231F20] bg-surface shrink-0"
            onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }}
          />
          <h1 className="text-lg font-semibold leading-tight text-ink truncate">{t.appTitle}</h1>
          {edition === 'pro' ? (
            <span className="chip chip-pro"><Crown className="w-3 h-3" aria-hidden="true" />{t.proEditionLabel}</span>
          ) : (
            <button type="button" onClick={onOpenProModal} className="chip chip-free" title={t.viewProGumroad}>{t.freeEditionLabel}</button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Status icon={Mic} name={l.status.mic} item={mic} />
          <Status icon={Languages} name={l.status.translate} item={translator} />
          <Status icon={Tv} name={l.status.obs} item={obs} />
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="seg" role="group" aria-label={t.uiLanguageLabel}>
            {UI_LANGS.map((u) => (
              <button key={u.code} type="button" lang={u.code} onClick={() => onChangeUILang(u.code)} aria-pressed={uiLang === u.code} title={u.name} className="seg-btn">
                {u.label}
              </button>
            ))}
          </div>
          <button type="button" onClick={onToggleTheme} className="btn btn-secondary btn-icon" title={theme === 'dark' ? t.themeToLight : t.themeToDark} aria-label={theme === 'dark' ? t.themeToLight : t.themeToDark}>
            {theme === 'dark' ? <Sun className="w-4 h-4" aria-hidden="true" /> : <Moon className="w-4 h-4" aria-hidden="true" />}
          </button>
          <button type="button" onClick={onOpenManual} className="btn btn-secondary">
            <BookOpenText className="w-4 h-4" aria-hidden="true" />
            <span className="hidden sm:inline">{t.manualBtn}</span>
          </button>
          <button type="button" onClick={onOpenObs} className="btn btn-primary">
            <Tv className="w-4 h-4" aria-hidden="true" />
            <span>{t.step4Btn}</span>
          </button>
        </div>
      </div>
    </header>
  );
};

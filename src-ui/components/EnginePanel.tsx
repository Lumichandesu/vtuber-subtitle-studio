import React, { useEffect, useState } from 'react';
import { Check, CircleAlert, Cloud, Download, ExternalLink, Eye, EyeOff, KeyRound, LoaderCircle, Monitor, Sparkles, Bot, Trash2 } from 'lucide-react';
import type { TranslationConfig } from '../../src-server/types/schema';
import type { EngineStatus } from '../../src-server/services/ai-translator';
import type { KeyStatus } from '../../src-server/services/key-store';
import type { EngineErrorCode, ProviderId } from '../../src-server/services/engines/types';
import type { UILang } from '../i18n/translations';
import { STUDIO_TEXT } from '../i18n/studio';
import type { AppEdition } from '../App';
import { useLocalTranslator } from '../hooks/useLocalTranslator';
import { localTranslator } from '../lib/localTranslator';
import { ProChip } from './ui';

interface EnginePanelProps {
  language: TranslationConfig;
  keys: Record<ProviderId, KeyStatus>;
  engine: EngineStatus;
  uiLang: UILang;
  edition: AppEdition;
  onChangeLanguage: (change: Partial<TranslationConfig>) => void;
  onOpenProModal: () => void;
}

const PROVIDERS: { id: ProviderId; icon: React.ElementType; url: string; model?: { field: 'geminiModel' | 'openaiModel'; usual: string } }[] = [
  { id: 'gemini', icon: Sparkles, url: 'https://aistudio.google.com/apikey', model: { field: 'geminiModel', usual: 'gemini-3.5-flash-lite' } },
  { id: 'google-cloud', icon: Cloud, url: 'https://console.cloud.google.com/apis/library/translate.googleapis.com' },
  { id: 'openai', icon: Bot, url: 'https://platform.openai.com/api-keys', model: { field: 'openaiModel', usual: 'gpt-6-luna' } },
];

export const EnginePanel: React.FC<EnginePanelProps> = ({ language, keys, engine, uiLang, edition, onChangeLanguage, onOpenProModal }) => {
  const t = STUDIO_TEXT[uiLang];
  const local = useLocalTranslator();
  const chosen = edition === 'free' ? 'built-in' : language.aiEngine;
  const provider = PROVIDERS.find((p) => p.id === chosen);

  // The local translator explains its own state below, so only a service's trouble is shown here.
  const trouble = !engine.ok && engine.code && engine.engine === chosen && chosen !== 'built-in' && engine.code !== 'no_key' ? engine.code : null;

  return (
    <div className="space-y-3" role="group" aria-labelledby="engine-label">
      <span id="engine-label" className="field-label block">{t.engineTitle}</span>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <EngineTile icon={Monitor} name={t.local.name} tag={t.local.tag} tone="chip-free" desc={t.local.desc} selected={chosen === 'built-in'} onSelect={() => onChangeLanguage({ aiEngine: 'built-in' })} />
        {PROVIDERS.map((p) => (
          <EngineTile
            key={p.id}
            icon={p.icon}
            name={t.providers[p.id].name}
            tag={t.providers[p.id].tag}
            tone={p.id === 'gemini' ? 'chip-free' : ''}
            desc={t.providers[p.id].desc}
            selected={chosen === p.id}
            locked={edition === 'free'}
            onSelect={() => (edition === 'free' ? onOpenProModal() : onChangeLanguage({ aiEngine: p.id }))}
          />
        ))}
      </div>

      {trouble && (
        <p role="alert" className="notice notice-warn">
          <CircleAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{t.errors[trouble]}{engine.fallback ? ` ${t.fallbackNote}` : ''}</span>
        </p>
      )}

      {provider ? (
        <KeyForm key={provider.id} provider={provider} status={keys[provider.id]} language={language} uiLang={uiLang} onChangeLanguage={onChangeLanguage} />
      ) : (
        <LocalState status={local} uiLang={uiLang} edition={edition} />
      )}

      {provider && (
        <label className="flex items-start gap-2.5 cursor-pointer">
          <input type="checkbox" className="check mt-0.5" checked={language.streamLiveTranslation} onChange={(e) => onChangeLanguage({ streamLiveTranslation: e.target.checked })} />
          <span>
            <span className="block text-sm text-ink">{t.liveToggle}</span>
            <span className="hint">{t.liveToggleHint}</span>
          </span>
        </label>
      )}
    </div>
  );
};

interface EngineTileProps {
  icon: React.ElementType;
  name: string;
  tag: string;
  tone: string;
  desc: string;
  selected: boolean;
  locked?: boolean;
  onSelect: () => void;
}

const EngineTile: React.FC<EngineTileProps> = ({ icon: Icon, name, tag, tone, desc, selected, locked, onSelect }) => (
  <button type="button" onClick={onSelect} aria-pressed={selected} className="tile flex flex-col gap-1.5">
    <span className="flex items-center gap-2 w-full">
      <span className="check-dot" aria-hidden="true" />
      <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
      <span className="tile-title">{name}</span>
      {locked && <ProChip className="ml-auto" />}
    </span>
    <span className={`chip ${tone} self-start whitespace-normal`}>{tag}</span>
    <span className="tile-desc !mt-0">{desc}</span>
  </button>
);

/** The built-in translator: ready, or one press away from it. */
export const LocalState: React.FC<{ status: ReturnType<typeof useLocalTranslator>; uiLang: UILang; edition: AppEdition }> = ({ status, uiLang, edition }) => {
  const t = STUDIO_TEXT[uiLang];
  if (status.state === 'ready') {
    return (
      <p className="notice notice-ok" role="status">
        <Check className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
        <span>{t.localReady}</span>
      </p>
    );
  }
  if (status.state === 'checking') {
    return (
      <p className="notice" role="status">
        <LoaderCircle className="w-4 h-4 shrink-0 mt-0.5 spin" aria-hidden="true" />
        <span>{t.localChecking}</span>
      </p>
    );
  }
  if (status.state === 'unsupported') {
    return (
      <div className="notice notice-warn" role="alert">
        <CircleAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
        <div className="space-y-2">
          <p>{t.localUnsupported}{edition === 'pro' && <span className="block">{t.orOwnKey}</span>}</p>
          <a href="https://www.google.com/chrome/" target="_blank" rel="noreferrer" className="btn btn-secondary btn-sm">
            <span>{t.getChrome}</span>
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
          </a>
        </div>
      </div>
    );
  }
  const downloading = status.state === 'downloading';
  return (
    <div className="box space-y-2.5">
      <p className="text-sm text-ink">{status.state === 'failed' ? t.localFailed : status.state === 'needs_download' && status.left < status.of ? t.localNeedsMore : t.localNeeds}</p>
      <button type="button" className="btn btn-primary" disabled={downloading} onClick={() => localTranslator.prepare()}>
        {downloading ? <LoaderCircle className="w-4 h-4 spin" aria-hidden="true" /> : <Download className="w-4 h-4" aria-hidden="true" />}
        <span>{downloading ? t.localDownloading(status.percent) : t.localDownload}</span>
      </button>
      {downloading && (
        <div className="h-2 rounded-full bg-surface border border-line overflow-hidden" role="progressbar" aria-valuenow={status.percent} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full bg-yblue transition-[width] duration-200" style={{ width: `${status.percent}%` }} />
        </div>
      )}
    </div>
  );
};

type Outcome = { ok: true; ms: number; text: string } | { ok: false; code: EngineErrorCode; saved?: boolean };

interface KeyFormProps {
  provider: (typeof PROVIDERS)[number];
  status: KeyStatus;
  language: TranslationConfig;
  uiLang: UILang;
  onChangeLanguage: (change: Partial<TranslationConfig>) => void;
}

const KeyForm: React.FC<KeyFormProps> = ({ provider, status, language, uiLang, onChangeLanguage }) => {
  const t = STUDIO_TEXT[uiLang];
  const text = t.providers[provider.id];
  const [key, setKey] = useState('');
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [model, setModel] = useState(provider.model ? language[provider.model.field] ?? '' : '');

  useEffect(() => setOutcome(null), [key]);

  const call = async (body: { key?: string }) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/keys/${provider.id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const data = await res.json();
      if (data.success || data.saved) setKey('');
      // Clearing the field also clears the outcome, so the result goes in after that.
      setTimeout(() => setOutcome(data.success ? { ok: true, ms: data.ms, text: data.text } : { ok: false, code: data.code ?? 'server', saved: data.saved }), 0);
    } catch {
      setOutcome({ ok: false, code: 'server' });
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setOutcome(null);
    await fetch(`/api/keys/${provider.id}`, { method: 'DELETE' }).catch(() => {});
  };

  return (
    <div className="box space-y-3">
      {status.set ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex items-center gap-2 text-sm font-medium text-ink mr-auto">
            <KeyRound className="w-4 h-4 text-ok" aria-hidden="true" />
            {status.from === 'env' ? t.keyFromEnv : t.keySaved(status.hint ?? '')}
          </span>
          <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void call({})}>
            {busy && <LoaderCircle className="w-3.5 h-3.5 spin" aria-hidden="true" />}
            {busy ? t.keyTesting : t.keyTest}
          </button>
          {status.from === 'saved' && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void remove()}>
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              {t.keyRemove}
            </button>
          )}
        </div>
      ) : (
        <>
          <form
            className="space-y-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              if (key.trim() && !busy) void call({ key: key.trim() });
            }}
          >
            <label htmlFor="api-key" className="field-label block">{t.keyLabel}</label>
            <div className="flex flex-wrap gap-2">
              <div className="relative flex-1 min-w-[12rem]">
                <input
                  id="api-key"
                  type={visible ? 'text' : 'password'}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={t.keyPlaceholder}
                  value={key}
                  onChange={(e) => setKey(e.target.value)}
                  className="field font-mono !min-h-[40px] !pr-11"
                />
                <button type="button" onClick={() => setVisible(!visible)} className="btn btn-ghost btn-icon absolute right-0.5 top-0.5" aria-label={visible ? t.hideKey : t.showKey} title={visible ? t.hideKey : t.showKey}>
                  {visible ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
                </button>
              </div>
              <button type="submit" className="btn btn-primary !min-h-[40px]" disabled={!key.trim() || busy}>
                {busy && <LoaderCircle className="w-4 h-4 spin" aria-hidden="true" />}
                <span>{busy ? t.keyTesting : t.keySave}</span>
              </button>
            </div>
          </form>
          <div className="space-y-1.5">
            <p className="field-label">{t.keyGet}</p>
            <ol className="list-decimal pl-5 text-sm text-muted space-y-0.5">
              {text.steps.map((s) => <li key={s}>{s}</li>)}
            </ol>
            <a href={provider.url} target="_blank" rel="noreferrer" className="btn btn-secondary btn-sm">
              <span>{text.linkText}</span>
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          </div>
        </>
      )}

      {outcome && (
        <p role="status" className={`notice ${outcome.ok ? 'notice-ok' : 'notice-warn'}`}>
          {outcome.ok ? <Check className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" /> : <CircleAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />}
          <span>
            {outcome.ok ? t.keyWorks(outcome.ms) : t.errors[outcome.code]}
            {outcome.ok && <span className="block text-ink">{outcome.text}</span>}
            {!outcome.ok && outcome.saved && ` ${t.savedAnyway}`}
          </span>
        </p>
      )}

      {provider.model && status.set && (
        <div className="space-y-1">
          <label htmlFor="model-name" className="field-label block">{t.model}</label>
          <input
            id="model-name"
            type="text"
            spellCheck={false}
            value={model}
            placeholder={provider.model.usual}
            onChange={(e) => setModel(e.target.value)}
            onBlur={() => onChangeLanguage({ [provider.model!.field]: model.trim() })}
            className="field font-mono"
          />
          <p className="hint">{t.modelHint(provider.model.usual)}</p>
        </div>
      )}
      <p className="hint">{t.keyPlace}</p>
    </div>
  );
};

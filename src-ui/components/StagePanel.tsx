import React, { useState } from 'react';
import { CircleAlert, EyeOff, Mic, MicOff, Send, Timer } from 'lucide-react';
import type { TranslationConfig } from '../types';
import { useCaptions } from '../hooks/captionStore';
import type { SpeechProblem } from '../hooks/useSpeech';
import { LIVE_TEXT } from '../i18n/live';
import type { LevelStore } from '../hooks/levelStore';
import type { UILang } from '../i18n/translations';
import { UI_TRANSLATIONS } from '../i18n/translations';
import { LAYOUT_TEXT } from '../i18n/layout';
import { STUDIO_TEXT } from '../i18n/studio';
import { LevelMeter } from './LevelMeter';
import { StreamPreview, type BgMode } from './StreamPreview';

interface StagePanelProps {
  language: TranslationConfig;
  isRecording: boolean;
  problem: SpeechProblem | null;
  /** The mic is on and not the faintest sound comes in. */
  silent: boolean;
  levelStore: LevelStore;
  vadThreshold: number;
  uiLang: UILang;
  onStart: () => void;
  onStop: () => void;
  onHide: () => void;
  onSend: (text: string) => void;
}

/** The finished line for screen readers. */
const ReadAloud: React.FC = () => {
  const latest = useCaptions((c) => c.latest);
  return <p className="sr-only" aria-live="polite">{latest?.isFinal ? [latest.rawText, ...Object.values(latest.translations)].join('. ') : ''}</p>;
};

/** How long the newest line took to reach the overlay. */
const Speed: React.FC<{ uiLang: UILang }> = ({ uiLang }) => {
  const l = LAYOUT_TEXT[uiLang];
  const latency = useCaptions((c) => c.latency);
  return (
    <div className="flex items-center gap-1.5 text-xs text-muted tabular-nums" title={l.latencyHint}>
      <Timer className="w-4 h-4" aria-hidden="true" />
      {latency.spoken === undefined && latency.translated === undefined ? (
        <span>{l.notMeasured}</span>
      ) : (
        <span>
          {l.afterHearing}{' '}
          {latency.spoken !== undefined && <>{l.spokenIn} <b className="text-ink font-semibold">{latency.spoken} ms</b></>}
          {latency.spoken !== undefined && latency.translated !== undefined && <span aria-hidden="true"> · </span>}
          {latency.translated !== undefined && <>{l.translatedIn} <b className="text-ink font-semibold">{latency.translated} ms</b></>}
        </span>
      )}
    </div>
  );
};

/** The middle of the studio: what viewers see, and the one button that starts it. */
export const StagePanel: React.FC<StagePanelProps> = ({ language, isRecording, problem, silent, levelStore, vadThreshold, uiLang, onStart, onStop, onHide, onSend }) => {
  const t = UI_TRANSLATIONS[uiLang];
  const l = LAYOUT_TEXT[uiLang];
  const [background, setBackground] = useState<BgMode>('game');
  const [typed, setTyped] = useState('');
  const empty = useCaptions((c) => c.latest === null);

  const backgrounds: { id: BgMode; label: string }[] = [
    { id: 'game', label: t.bgStreamer },
    { id: 'dark', label: t.bgDark },
    { id: 'green', label: t.bgGreen },
    { id: 'grid', label: t.bgGrid },
  ];

  return (
    <section className="order-1 lg:order-none min-w-0 panel space-y-4" aria-labelledby="stage-title">
      <div className="panel-head flex-wrap">
        <div>
          <h2 id="stage-title" className="panel-title">{l.stageTitle}</h2>
          <p className="panel-desc">{l.stageDesc}</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="seg" role="group" aria-label={t.previewBgLabel}>
            {backgrounds.map((b) => (
              <button key={b.id} type="button" onClick={() => setBackground(b.id)} aria-pressed={background === b.id} className="seg-btn">{b.label}</button>
            ))}
          </div>
          <button type="button" onClick={onHide} disabled={empty} className="btn btn-secondary btn-icon" title={l.hideNow} aria-label={l.hideNow}>
            <EyeOff className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      <StreamPreview background={background} source={language.sourceLang} targets={language.targetLangs} title={l.stageDesc} />
      <ReadAloud />

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={isRecording ? onStop : onStart} className={`btn btn-lg ${isRecording ? 'btn-stop' : 'btn-primary'}`}>
          {isRecording ? <MicOff className="w-5 h-5" aria-hidden="true" /> : <Mic className="w-5 h-5" aria-hidden="true" />}
          <span>{isRecording ? t.stopMicBtn : t.testMicBtn}</span>
        </button>
        <LevelMeter store={levelStore} vadThreshold={vadThreshold} t={t} />
        <Speed uiLang={uiLang} />
      </div>

      {(problem || silent) && (
        <p role="alert" className="notice notice-warn">
          <CircleAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{problem ? STUDIO_TEXT[uiLang].problems[problem] : LIVE_TEXT[uiLang].silent}</span>
        </p>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!typed.trim()) return;
          onSend(typed.trim());
          setTyped('');
        }}
        className="flex gap-2"
      >
        <label htmlFor="typed-line" className="sr-only">{t.inputPlaceholder}</label>
        <input id="typed-line" type="text" autoComplete="off" placeholder={t.inputPlaceholder} value={typed} onChange={(e) => setTyped(e.target.value)} className="field flex-1 !min-h-[40px]" />
        <button type="submit" disabled={!typed.trim()} className="btn btn-secondary !min-h-[40px] px-5">
          <Send className="w-4 h-4" aria-hidden="true" />
          <span>{t.broadcastBtn}</span>
        </button>
      </form>
    </section>
  );
};

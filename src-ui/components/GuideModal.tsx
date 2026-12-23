import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, CircleAlert, Mic, Wand } from 'lucide-react';
import type { OverlayStatus, TranslationConfig } from '../types';
import { useCaptions } from '../hooks/captionStore';
import type { AudioDevice, SpeechProblem } from '../hooks/useSpeech';
import type { LevelStore } from '../hooks/levelStore';
import type { UILang } from '../i18n/translations';
import { UI_TRANSLATIONS } from '../i18n/translations';
import { LAYOUT_TEXT } from '../i18n/layout';
import { STUDIO_TEXT } from '../i18n/studio';
import type { AppEdition } from '../App';
import { useLocalTranslator } from '../hooks/useLocalTranslator';
import { localTranslator } from '../lib/localTranslator';
import { LocalState } from './EnginePanel';
import { LanguagePicker } from './LanguagePicker';
import { LevelMeter } from './LevelMeter';
import { DevicePicker } from './MicSettings';
import { Modal } from './Modal';
import { ObsConnect } from './ObsConnect';

interface GuideModalProps {
  language: TranslationConfig;
  overlay: OverlayStatus;
  activePort: number;
  uiLang: UILang;
  edition: AppEdition;
  isRecording: boolean;
  problem: SpeechProblem | null;
  devices: AudioDevice[];
  selectedDevice: string;
  levelStore: LevelStore;
  vadThreshold: number;
  onSelectDevice: (id: string) => void;
  onRefreshDevices: () => void;
  onChangeLanguage: (change: Partial<TranslationConfig>) => void;
  onStart: () => void;
  onTest: () => void;
  onClose: () => void;
}

const STEPS = 3;

/** From a fresh install to a subtitle in OBS: language, mic, OBS. */
export const GuideModal: React.FC<GuideModalProps> = (p) => {
  const t = UI_TRANSLATIONS[p.uiLang];
  const l = LAYOUT_TEXT[p.uiLang];
  const g = l.guide;
  const [step, setStep] = useState(1);
  const local = useLocalTranslator();
  const latest = useCaptions((c) => c.latest);
  const heard = useRef<string | null>(null);
  if (step === 2 && p.isRecording && latest?.rawText) heard.current = latest.id;
  const line = heard.current && latest?.id === heard.current ? latest : null;

  // The first sight of the subtitles in OBS comes with a line to look at.
  const live = p.overlay.obs > 0;
  const { onTest } = p;
  useEffect(() => {
    if (step === 3 && live) onTest();
  }, [step, live, onTest]);

  const startMic = () => {
    p.onStart();
    fetchTranslator();
  };
  // Browsers let a page download one language per click, so every click of the guide counts.
  const fetchTranslator = () => {
    if (p.language.aiEngine === 'built-in') localTranslator.prepare();
  };
  const next = () => {
    fetchTranslator();
    setStep(step + 1);
  };

  const titles = [
    { title: g.langTitle, desc: g.langDesc },
    { title: g.micTitle, desc: g.micDesc },
    { title: g.obsTitle, desc: g.obsDesc },
  ];
  const { title, desc } = titles[step - 1];

  return (
    <Modal title={g.title} desc={g.step(step, STEPS)} icon={<Wand className="w-4 h-4" />} tone="step-pink" closeLabel={t.closeBtn} closeOnScrim={false} onClose={p.onClose}>
      <div className="space-y-5">
        <div className="flex gap-1.5" aria-hidden="true">
          {Array.from({ length: STEPS }, (_, i) => (
            <span key={i} className={`h-1.5 flex-1 rounded-full ${i < step ? 'bg-yblue' : 'bg-line'}`} />
          ))}
        </div>

        <div>
          <h3 className="text-xl font-semibold text-ink">{title}</h3>
          <p className="text-sm text-muted mt-1">{desc}</p>
        </div>

        {step === 1 && <LanguagePicker language={p.language} uiLang={p.uiLang} edition={p.edition} onChange={p.onChangeLanguage} />}

        {step === 2 && (
          <div className="space-y-3">
            {!p.isRecording ? (
              <button type="button" onClick={startMic} className="btn btn-primary btn-lg w-full">
                <Mic className="w-5 h-5" aria-hidden="true" />
                <span>{g.micStart}</span>
              </button>
            ) : (
              <>
                <div className="flex items-center gap-3">
                  <span className="chip chip-free">{g.micListening}</span>
                  <LevelMeter store={p.levelStore} vadThreshold={p.vadThreshold} t={t} />
                </div>
                <div className="box min-h-[7rem] space-y-1.5" aria-live="polite">
                  {line ? (
                    <>
                      {line.isFinal && <p className="flex items-center gap-1.5 text-xs text-ok"><Check className="w-3.5 h-3.5" aria-hidden="true" />{g.micHeard}</p>}
                      <p className="text-base font-medium text-ink">{line.rawText}</p>
                      {Object.entries(line.translations).map(([lang, text]) => (
                        <p key={lang} lang={lang} className="text-sm text-muted"><span className="chip mr-1.5">{lang === 'ja' ? 'JP' : lang.toUpperCase()}</span>{text}</p>
                      ))}
                    </>
                  ) : (
                    <p className="text-sm text-muted">{g.micSay}</p>
                  )}
                </div>
                <DevicePicker devices={p.devices} selected={p.selectedDevice} uiLang={p.uiLang} onSelect={p.onSelectDevice} onRefresh={p.onRefreshDevices} />
              </>
            )}
            {p.problem && (
              <p role="alert" className="notice notice-warn">
                <CircleAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{STUDIO_TEXT[p.uiLang].problems[p.problem]}</span>
              </p>
            )}
            {(p.isRecording || local.state === 'unsupported') && p.language.aiEngine === 'built-in' && <LocalState status={local} uiLang={p.uiLang} edition={p.edition} />}
          </div>
        )}

        {step === 3 && <ObsConnect activePort={p.activePort} overlay={p.overlay} uiLang={p.uiLang} onTest={p.onTest} />}

        <div className="flex items-center justify-between gap-3 pt-1">
          {step > 1 ? (
            <button type="button" onClick={() => setStep(step - 1)} className="btn btn-ghost">
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>{l.back}</span>
            </button>
          ) : (
            <button type="button" onClick={p.onClose} className="btn btn-ghost">{l.skip}</button>
          )}
          {step < STEPS ? (
            <button type="button" onClick={next} className={`btn ${step === 1 || line ? 'btn-primary' : 'btn-secondary'} px-6`}>
              <span>{l.next}</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          ) : (
            <button type="button" onClick={p.onClose} className={`btn ${live ? 'btn-primary' : 'btn-secondary'} px-6`}>{live ? g.finish : g.later}</button>
          )}
        </div>
      </div>
    </Modal>
  );
};

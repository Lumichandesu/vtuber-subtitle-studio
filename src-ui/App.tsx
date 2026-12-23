import React, { useState, useEffect, useRef, useCallback, lazy, Suspense } from 'react';
import { BookOpen, Crown, ExternalLink, FileDown, KeyRound, Languages, AudioLines, Heart, Sparkles, Wand } from 'lucide-react';
import { useServerSync } from './hooks/useServerSync';
import { useSpeech } from './hooks/useSpeech';
import { useLocalTranslator } from './hooks/useLocalTranslator';
import { localTranslator } from './lib/localTranslator';
import { Header, type StatusItem } from './components/Header';
import { StagePanel } from './components/StagePanel';
import { LanguagePicker } from './components/LanguagePicker';
import { EnginePanel } from './components/EnginePanel';
import { AnimeFontCustomizer } from './components/AnimeFontCustomizer';
import { MicSettings } from './components/MicSettings';
import { LiveSettings } from './components/LiveSettings';
import { SoundboardHotkeys } from './components/SoundboardHotkeys';
import { SubtitleHistoryPanel } from './components/SubtitleHistoryPanel';
import { Modal } from './components/Modal';
import { ProChip } from './components/ui';
import { sayPhrase } from './lib/phrases';
import { steadyTimeout } from './lib/steadyTimer';
import type { HotkeyAction, TranslationConfig } from './types';
import type { UILang } from './i18n/translations';
import { UI_TRANSLATIONS } from './i18n/translations';
import { LAYOUT_TEXT } from './i18n/layout';
import { LIVE_TEXT } from './i18n/live';
// Dialogs are loaded the first time they open, not with the first screen.
const ObsConnect = lazy(() => import('./components/ObsConnect').then((m) => ({ default: m.ObsConnect })));
const GlossaryModal = lazy(() => import('./components/GlossaryModal').then((m) => ({ default: m.GlossaryModal })));
const GuideModal = lazy(() => import('./components/GuideModal').then((m) => ({ default: m.GuideModal })));
const AboutModal = lazy(() => import('./components/AboutModal').then((m) => ({ default: m.AboutModal })));
const PhrasesModal = lazy(() => import('./components/PhrasesModal').then((m) => ({ default: m.PhrasesModal })));
const ManualModal = lazy(() => import('./components/ManualModal').then((m) => ({ default: m.ManualModal })));

export type AppEdition = 'pro' | 'free';

export const GUMROAD_URL = 'https://lumichandesu.gumroad.com/l/VTuber-Subtitle-Studio';

const EDITION: AppEdition = import.meta.env.VITE_APP_EDITION === 'free' ? 'free' : 'pro';
const VAD_THRESHOLD = 0.01;
/** The program looks as often (src-server/src/windows.rs). */
const ALIVE_MS = 5000;
const GUIDE_KEY = 'vtuber_guide_done';
const STUDIO_MIC_KEY = 'vtuber_studio_mic';

const isUILang = (v: unknown): v is UILang => v === 'th' || v === 'ja' || v === 'en';

/** The saved choice, or the language Windows is in. */
function firstUILang(): UILang {
  // ?theme=, ?lang= and ?guide= let the launcher (or a screenshot run) pick a start state.
  const asked = new URLSearchParams(window.location.search).get('lang') ?? localStorage.getItem('vtuber_ui_lang');
  if (isUILang(asked)) return asked;
  const system = navigator.language.slice(0, 2);
  return isUILang(system) ? system : 'en';
}

function firstTheme(): 'dark' | 'light' {
  const asked = new URLSearchParams(window.location.search).get('theme') ?? localStorage.getItem('vtuber_theme');
  return asked === 'dark' ? 'dark' : 'light';
}

type Tab = 'language' | 'look' | 'mic' | 'live';
type Dialog = 'obs' | 'glossary' | 'phrases' | 'guide' | 'manual' | 'about' | 'pro' | null;

export const App: React.FC = () => {
  const edition = EDITION;
  const [theme, setTheme] = useState(firstTheme);
  const [uiLang, setUiLang] = useState<UILang>(firstUILang);
  const [studioMic, setStudioMic] = useState(() => localStorage.getItem(STUDIO_MIC_KEY) === '1');
  const [tab, setTab] = useState<Tab>('language');
  const [dialog, setDialog] = useState<Dialog>(() => {
    const asked = new URLSearchParams(window.location.search).get('guide');
    if (asked === '0') return null;
    return asked === '1' || localStorage.getItem(GUIDE_KEY) !== '1' ? 'guide' : null;
  });
  const settings = useRef<HTMLElement>(null);

  useEffect(() => {
    document.documentElement.className = theme;
  }, [theme]);
  useEffect(() => {
    document.documentElement.lang = uiLang;
  }, [uiLang]);

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    localStorage.setItem('vtuber_theme', next);
  };
  const changeUILang = (lang: UILang) => {
    setUiLang(lang);
    localStorage.setItem('vtuber_ui_lang', lang);
  };

  const onHotkey = useRef((_: HotkeyAction) => {});
  const server = useServerSync((action) => onHotkey.current(action));
  const { language, sendTranscript, updateLanguage } = server;

  const speech = useSpeech({
    sourceLang: language.sourceLang,
    sttMode: language.sttMode,
    studioMicMode: edition === 'pro' && studioMic,
    vadThreshold: VAD_THRESHOLD,
    onLine: (line, clientTime) => sendTranscript(line.text, line.isFinal, { id: line.id, seq: line.seq, clientTime }),
  });
  const { start, stop } = speech;

  const t = UI_TRANSLATIONS[uiLang];
  const l = LAYOUT_TEXT[uiLang];
  const closeDialog = useCallback(() => setDialog(null), []);
  const openPro = useCallback(() => setDialog('pro'), []);

  const closeGuide = () => {
    localStorage.setItem(GUIDE_KEY, '1');
    setDialog(null);
  };

  // On the very first start the guide opens with the language Windows is in as the spoken one.
  const pickedLanguages = useRef(false);
  useEffect(() => {
    if (!server.loaded || !server.firstRun || pickedLanguages.current || localStorage.getItem(GUIDE_KEY) === '1') return;
    pickedLanguages.current = true;
    const others = (['en', 'ja', 'th'] as const).filter((x) => x !== uiLang);
    updateLanguage({ sourceLang: uiLang, targetLangs: edition === 'free' ? others.slice(0, 1) : [...others] });
  }, [server.loaded, server.firstRun, uiLang, edition, updateLanguage]);

  // Settings of a fresh start or of an earlier Pro install, brought to what this edition has.
  useEffect(() => {
    if (edition !== 'free' || !server.loaded) return;
    const change: Partial<TranslationConfig> = {};
    if (language.aiEngine !== 'built-in') change.aiEngine = 'built-in';
    const shown = language.targetLangs.filter((x) => x !== language.sourceLang);
    if (shown.length > 1) change.targetLangs = [shown.includes('en') && language.sourceLang === 'th' ? 'en' : shown[0]];
    if (Object.keys(change).length) updateLanguage(change);
  }, [edition, server.loaded, language, updateLanguage]);

  // The mic comes on by itself only once it was allowed before, so nobody meets a permission box unasked.
  const triedAutoStart = useRef(false);
  useEffect(() => {
    if (!server.loaded || triedAutoStart.current) return;
    triedAutoStart.current = true;
    if (dialog === 'guide' || server.micOff) return;
    navigator.permissions
      ?.query({ name: 'microphone' as PermissionName })
      .then((p) => { if (p.state === 'granted') void start(); })
      .catch(() => {});
  }, [server.loaded, server.micOff, dialog, start]);

  const { sayAlive, isConnected } = server;
  useEffect(() => {
    if (!isConnected) return;
    let cancel = () => {};
    const say = () => {
      sayAlive(speech.isRecording);
      cancel = steadyTimeout(say, ALIVE_MS);
    };
    say();
    return () => cancel();
  }, [isConnected, sayAlive, speech.isRecording]);

  const startMic = useCallback(() => {
    void start();
    // A click is the only moment a browser lets the page fetch its translator.
    if (language.aiEngine === 'built-in') localTranslator.prepare();
  }, [start, language.aiEngine]);

  const stopMic = () => {
    stop();
    server.hideSubtitles();
  };

  onHotkey.current = (action) => {
    if (action === 'mic') (speech.isRecording ? stopMic : startMic)();
  };

  const changeLanguage = (change: Partial<TranslationConfig>) => {
    if (edition === 'free' && ((change.aiEngine && change.aiEngine !== 'built-in') || (change.targetLangs && change.targetLangs.length > 1))) {
      openPro();
      return;
    }
    updateLanguage(change);
  };

  const sendTest = useCallback(() => {
    const said = language.sourceLang === 'auto' ? 'en' : language.sourceLang;
    sendTranscript(l.testLine[said], true, { id: `test_${Date.now()}`, translations: l.testLine });
  }, [language.sourceLang, sendTranscript, l]);

  const openSettings = (which: Tab) => {
    setTab(which);
    settings.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };

  const local = useLocalTranslator();
  const usesLocal = edition === 'free' || language.aiEngine === 'built-in';
  const hasKey = usesLocal || server.keys[language.aiEngine as Exclude<TranslationConfig['aiEngine'], 'built-in'>]?.set;
  const micStatus: StatusItem = {
    light: speech.problem ? 'warn' : speech.isRecording ? 'ok' : 'idle',
    text: speech.problem ? l.status.micProblem : speech.isRecording ? l.status.micOn : l.status.micOff,
    onOpen: () => openSettings('mic'),
  };
  const translatorReady = usesLocal ? local.state === 'ready' : hasKey;
  const translatorStatus: StatusItem = {
    light: !translatorReady || !server.engine.ok ? 'warn' : 'ok',
    text: !translatorReady ? l.status.translateSetup : server.engine.ok ? l.status.translateReady : l.status.translateProblem,
    onOpen: () => openSettings('language'),
  };
  const obsStatus: StatusItem = {
    light: server.overlay.obs > 0 ? 'ok' : 'idle',
    text: server.overlay.obs > 0 ? l.status.obsOn : l.status.obsOff,
    onOpen: () => setDialog('obs'),
  };

  const exportFile = (kind: 'srt' | 'vtt', stream?: 'before') => {
    if (edition === 'free') return openPro();
    window.location.href = `/api/export/${kind}${stream ? `?stream=${stream}` : ''}`;
  };

  const tabs: { id: Tab; label: string }[] = [
    { id: 'language', label: l.tabs.language },
    { id: 'look', label: l.tabs.look },
    { id: 'mic', label: l.tabs.mic },
    { id: 'live', label: LIVE_TEXT[uiLang].tab },
  ];

  const proFeatures = [
    { icon: Languages, tone: 'bg-yblue', title: t.proFeature1Title, desc: t.proFeature1Desc },
    { icon: KeyRound, tone: 'bg-ypink', title: t.proFeature5Title, desc: t.proFeature5Desc },
    { icon: FileDown, tone: 'bg-ysand', title: t.proFeature3Title, desc: t.proFeature3Desc },
    { icon: BookOpen, tone: 'bg-ymint', title: t.proFeature4Title, desc: t.proFeature4Desc },
    { icon: AudioLines, tone: 'bg-yblue', title: t.proFeature2Title, desc: t.proFeature2Desc },
  ];

  return (
    <div className="min-h-screen bg-paper text-ink flex flex-col font-sans">
      <Header
        mic={micStatus}
        translator={translatorStatus}
        obs={obsStatus}
        uiLang={uiLang}
        edition={edition}
        theme={theme}
        onChangeUILang={changeUILang}
        onToggleTheme={toggleTheme}
        onOpenObs={() => setDialog('obs')}
        onOpenManual={() => setDialog('manual')}
        onOpenProModal={openPro}
      />

      {!server.isConnected && server.loaded && (
        <p className="bg-ysand-soft border-b border-line text-sm text-ink text-center py-1.5" role="status">{l.status.server}</p>
      )}

      <main className="flex-1 w-full max-w-[1760px] mx-auto px-4 lg:px-6 py-5 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* In a narrow window the settings come right under the picture, not after everything else. */}
        <div className="contents lg:block lg:col-span-7 lg:space-y-5 min-w-0">
          <StagePanel
            language={language}
            isRecording={speech.isRecording}
            problem={speech.problem}
            silent={speech.silent}
            levelStore={speech.levelStore}
            vadThreshold={VAD_THRESHOLD}
            uiLang={uiLang}
            onStart={startMic}
            onStop={stopMic}
            onHide={server.hideSubtitles}
            onSend={(text) => sendTranscript(text, true)}
          />
          <SoundboardHotkeys
            uiLang={uiLang}
            edition={edition}
            sourceLang={language.sourceLang}
            phrases={server.phrases}
            onSay={(phrase) => {
              if (edition === 'free') return openPro();
              const line = sayPhrase(phrase, language.sourceLang, language.targetLangs);
              if (line) sendTranscript(line.text, true, { ...line, id: `phrase_${Date.now()}` });
            }}
            onEdit={() => setDialog(edition === 'free' ? 'pro' : 'phrases')}
          />
          <SubtitleHistoryPanel
            uiLang={uiLang}
            edition={edition}
            before={server.before}
            onClear={server.clearHistory}
            onExport={exportFile}
          />
        </div>

        <section ref={settings} className="order-2 lg:order-none lg:col-span-5 panel !p-0 min-w-0" aria-label={l.settingsLabel}>
          <div className="flex border-b border-line px-2" role="tablist" aria-label={l.settingsLabel}>
            {tabs.map((x) => (
              <button key={x.id} type="button" role="tab" id={`tab-${x.id}`} aria-selected={tab === x.id} aria-controls="settings-panel" onClick={() => setTab(x.id)} className="tab">
                {x.label}
              </button>
            ))}
          </div>
          <div className="p-5" role="tabpanel" id="settings-panel" aria-labelledby={`tab-${tab}`}>
            {tab === 'language' && (
              <div className="space-y-5">
                <LanguagePicker language={language} uiLang={uiLang} edition={edition} onChange={changeLanguage} />
                <EnginePanel language={language} keys={server.keys} engine={server.engine} uiLang={uiLang} edition={edition} onChangeLanguage={changeLanguage} onOpenProModal={openPro} />
                <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-line">
                  <p className="text-sm text-muted flex-1 min-w-[14rem]">{t.glossaryModalDesc}</p>
                  <button type="button" onClick={() => setDialog(edition === 'free' ? 'pro' : 'glossary')} className="btn btn-secondary">
                    <BookOpen className="w-4 h-4" aria-hidden="true" />
                    <span>{t.slangDictBtn}</span>
                    {edition === 'free' && <ProChip />}
                  </button>
                </div>
              </div>
            )}
            {tab === 'look' && (
              <AnimeFontCustomizer style={server.style} presets={server.presets} uiLang={uiLang} onChangeStyle={server.updateStyle} onApplyPreset={server.applyPreset} />
            )}
            {tab === 'live' && (
              <LiveSettings uiLang={uiLang} hotkeys={server.hotkeys} hiddenWords={server.hiddenWords} onChangeHotkeys={server.updateHotkeys} onChangeHiddenWords={server.updateHiddenWords} />
            )}
            {tab === 'mic' && (
              <MicSettings
                devices={speech.devices}
                selected={speech.selectedDeviceId}
                uiLang={uiLang}
                onSelect={speech.selectDevice}
                onRefresh={speech.refreshDevices}
                edition={edition}
                sttMode={language.sttMode}
                studioMicMode={studioMic}
                onChangeSttMode={(sttMode) => updateLanguage({ sttMode })}
                onChangeStudioMic={(on) => {
                  setStudioMic(on);
                  localStorage.setItem(STUDIO_MIC_KEY, on ? '1' : '0');
                }}
                onOpenProModal={openPro}
              />
            )}
          </div>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="max-w-[1760px] mx-auto px-4 lg:px-6 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-muted">
          <span className="flex items-center gap-1.5">
            <Heart className="w-3 h-3 fill-[#F8B7CC] text-[#D97C9C]" aria-hidden="true" />
            Made by Lumichandesu
            <span className="tabular-nums">· v{__APP_VERSION__}</span>
            <button type="button" onClick={() => setDialog('about')} className="btn btn-ghost btn-sm">© 2026 Yomumi · {l.about.license}</button>
          </span>
          <button type="button" onClick={() => setDialog('guide')} className="btn btn-ghost btn-sm">
            <Wand className="w-3.5 h-3.5" aria-hidden="true" />
            {l.guideAgain}
          </button>
        </div>
      </footer>

      <Suspense fallback={null}>
        {dialog === 'obs' && (
          <Modal title={l.obs.title} desc={l.obs.desc} closeLabel={t.closeBtn} onClose={closeDialog}>
            <ObsConnect activePort={server.activePort} overlay={server.overlay} uiLang={uiLang} onTest={sendTest} />
          </Modal>
        )}
        {dialog === 'glossary' && <GlossaryModal isOpen glossary={server.glossary} uiLang={uiLang} onClose={closeDialog} onUpdateGlossary={server.updateGlossary} />}
        {dialog === 'phrases' && <PhrasesModal phrases={server.phrases} uiLang={uiLang} sourceLang={language.sourceLang} onChange={server.updatePhrases} onClose={closeDialog} />}
        {dialog === 'about' && <AboutModal uiLang={uiLang} edition={edition} onClose={closeDialog} />}
        {dialog === 'manual' && <ManualModal uiLang={uiLang} edition={edition} onClose={closeDialog} />}
        {dialog === 'guide' && server.loaded && (
          <GuideModal
            language={language}
            overlay={server.overlay}
            activePort={server.activePort}
            uiLang={uiLang}
            edition={edition}
            isRecording={speech.isRecording}
            problem={speech.problem}
            devices={speech.devices}
            selectedDevice={speech.selectedDeviceId}
            levelStore={speech.levelStore}
            vadThreshold={VAD_THRESHOLD}
            onSelectDevice={speech.selectDevice}
            onRefreshDevices={speech.refreshDevices}
            onChangeLanguage={changeLanguage}
            onStart={startMic}
            onTest={sendTest}
            onClose={closeGuide}
          />
        )}
      </Suspense>

      {/* PRO features and the Gumroad link (only reachable in the FREE edition) */}
      {dialog === 'pro' && edition === 'free' && (
        <Modal title={t.proModalTitle} desc={t.proModalSubtitle} icon={<Crown className="w-4 h-4" />} tone="step-sand" closeLabel={t.closeBtn} onClose={closeDialog}>
          <div className="space-y-5">
            <ul className="space-y-3">
              {proFeatures.map(({ icon: Icon, tone, title, desc }) => (
                <li key={title} className="flex items-start gap-3">
                  <span className={`mt-0.5 w-8 h-8 rounded-xl border border-[#231F20] flex items-center justify-center text-[#231F20] shrink-0 ${tone}`}>
                    <Icon className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-ink">{title}</p>
                    <p className="text-sm text-muted">{desc}</p>
                  </div>
                </li>
              ))}
            </ul>
            <a href={GUMROAD_URL} target="_blank" rel="noreferrer" className="btn btn-primary btn-lg w-full">
              <Sparkles className="w-4 h-4" aria-hidden="true" />
              <span>{t.buyOnGumroad}</span>
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          </div>
        </Modal>
      )}
    </div>
  );
};

import { useState, useEffect, useRef, useCallback } from 'react';
import { createLevelStore, type LevelStore } from './levelStore';
import { LineTracker, type HeardLine } from '../lib/lineTracker';
import { steadyTimeout } from '../lib/steadyTimer';

export interface AudioDevice {
  deviceId: string;
  label: string;
}

/** `quality`: a line ends when the recogniser says so. `speed`: it also ends after a short pause. */
export type SttMode = 'quality' | 'speed';

/** Why the mic or the speech recognition is not working, for the studio to explain. */
export type SpeechProblem = 'unsupported' | 'blocked' | 'no_mic' | 'mic_busy' | 'network' | 'language';

interface UseSpeechProps {
  sourceLang: string;
  sttMode: SttMode;
  /** Cuts rumble and evens the level before the sound goes to the recogniser, instead of the browser's own noise removal. */
  studioMicMode: boolean;
  vadThreshold?: number;
  onLine: (line: HeardLine, clientTime: number) => void;
}

const BCP47: Record<string, string> = { ja: 'ja-JP', th: 'th-TH', en: 'en-US' };
const DEVICE_KEY = 'vtuber_mic_device';
/** `speed` mode ends a line this long after the last new word. */
const PAUSE_MS = 400;
/** The recogniser closes itself after about five minutes; it is renewed before that, in a quiet moment. */
const RENEW_AFTER_MS = 4 * 60_000;
/** Talking this long with nothing recognised means the recogniser is stuck. */
const STUCK_AFTER_MS = 8000;
const WATCH_MS = 500;
/** No sound at all for this long after the start, not even the hiss of a quiet room: the mic is muted or the wrong one. */
const SILENT_AFTER_MS = 10_000;
/** How often the meter moves. Following every picture of the screen kept the graphics chip busy for nothing. */
const METER_MS = 80;

const Recognition = (): any => (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;

export const speechSupported = () => typeof window !== 'undefined' && Boolean(Recognition());

function problemFrom(err: unknown): SpeechProblem {
  const name = (err as DOMException)?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'blocked';
  if (name === 'NotReadableError' || name === 'AbortError') return 'mic_busy';
  return 'no_mic';
}

/** Everything that runs while the mic is on, so that stopping takes all of it down. */
interface Session {
  stopped: boolean;
  stream: MediaStream;
  context: AudioContext;
  analyser: AnalyserNode;
  track: MediaStreamTrack;
  tracker: LineTracker;
  rec: any;
  recStartedAt: number;
  lastResultAt: number;
  talkingSince: number | null;
  cancels: Set<() => void>;
}

export function useSpeech({ sourceLang, sttMode, studioMicMode, vadThreshold = 0.01, onLine }: UseSpeechProps) {
  const [isRecording, setIsRecording] = useState(false);
  const [problem, setProblem] = useState<SpeechProblem | null>(null);
  const [silent, setSilent] = useState(false);
  const [devices, setDevices] = useState<AudioDevice[]>([]);
  const [selectedDeviceId, setSelected] = useState<string>(() => localStorage.getItem(DEVICE_KEY) ?? 'default');
  // Changes many times a second, so it is kept out of React state.
  const levelStoreRef = useRef<LevelStore | null>(null);
  if (!levelStoreRef.current) levelStoreRef.current = createLevelStore();
  const levelStore = levelStoreRef.current;

  const session = useRef<Session | null>(null);
  /** Goes up with every start and stop, so an answer to an older mic request is dropped. */
  const attempt = useRef(0);
  /** The mic was unplugged while in use, so it comes on again as soon as there is one. */
  const waitsForMic = useRef(false);
  // Always the newest values, so a running recogniser never works with old ones.
  const latest = useRef({ onLine, sttMode });
  latest.current = { onLine, sttMode };

  const refreshDevices = useCallback(async () => {
    try {
      const all = (await navigator.mediaDevices?.enumerateDevices()) ?? [];
      setDevices(
        all
          .filter((d) => d.kind === 'audioinput' && d.deviceId)
          .map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Microphone ${i + 1}` })),
      );
    } catch {}
  }, []);

  useEffect(() => {
    void refreshDevices();
    const media = navigator.mediaDevices;
    media?.addEventListener?.('devicechange', refreshDevices);
    return () => media?.removeEventListener?.('devicechange', refreshDevices);
  }, [refreshDevices]);

  const stop = useCallback(() => {
    attempt.current++;
    const s = session.current;
    session.current = null;
    waitsForMic.current = false;
    setIsRecording(false);
    setSilent(false);
    levelStore.set(0, false);
    if (!s) return;
    s.stopped = true;
    s.tracker.reset();
    for (const cancel of s.cancels) cancel();
    try { s.rec?.abort(); } catch {}
    for (const t of [...s.stream.getTracks(), s.track]) t.stop();
    s.context.close().catch(() => {});
  }, [levelStore]);

  const start = useCallback(async (deviceId = selectedDeviceId): Promise<boolean> => {
    stop();
    const mine = attempt.current;
    setProblem(null);
    if (!speechSupported()) {
      setProblem('unsupported');
      return false;
    }

    const constraints = (id: string | undefined): MediaStreamConstraints => ({
      audio: {
        deviceId: id && id !== 'default' ? { exact: id } : undefined,
        channelCount: 1,
        echoCancellation: !studioMicMode,
        noiseSuppression: !studioMicMode,
        autoGainControl: !studioMicMode,
      },
    });
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia(constraints(deviceId));
    } catch (err) {
      // The saved mic was unplugged: use the system's.
      if ((err as DOMException)?.name === 'OverconstrainedError' || (err as DOMException)?.name === 'NotFoundError') {
        try {
          stream = await navigator.mediaDevices.getUserMedia(constraints(undefined));
        } catch (again) {
          setProblem(problemFrom(again));
          return false;
        }
      } else {
        setProblem(problemFrom(err));
        return false;
      }
    }

    if (mine !== attempt.current) {
      for (const t of stream.getTracks()) t.stop();
      return false;
    }

    // Without the studio sound the context only measures the level: it needs no loudspeaker and no hurry.
    const context = new AudioContext(studioMicMode ? { latencyHint: 'interactive' } : ({ latencyHint: 'playback', sinkId: { type: 'none' } } as AudioContextOptions));
    void context.resume().catch(() => {});
    const source = context.createMediaStreamSource(stream);
    const analyser = context.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.08;
    let track = stream.getAudioTracks()[0];
    if (studioMicMode) {
      const highpass = new BiquadFilterNode(context, { type: 'highpass', frequency: 80 });
      const presence = new BiquadFilterNode(context, { type: 'peaking', frequency: 3800, gain: 5, Q: 1.2 });
      const compressor = new DynamicsCompressorNode(context, { threshold: -24, knee: 30, ratio: 4, attack: 0.002, release: 0.2 });
      const out = context.createMediaStreamDestination();
      source.connect(highpass).connect(presence).connect(compressor);
      compressor.connect(analyser);
      compressor.connect(out);
      track = out.stream.getAudioTracks()[0];
    } else {
      source.connect(analyser);
    }

    const s: Session = {
      stopped: false, stream, context, analyser, track, rec: null, recStartedAt: 0, lastResultAt: 0, talkingSince: null, cancels: new Set(),
      tracker: new LineTracker(`mic${Date.now().toString(36)}`, (line) => latest.current.onLine(line, Date.now())),
    };
    session.current = s;
    setIsRecording(true);
    void refreshDevices(); // names are only given once the mic is allowed

    const later = (fn: () => void, ms: number) => {
      const cancel = steadyTimeout(() => {
        s.cancels.delete(cancel);
        if (!s.stopped) fn();
      }, ms);
      s.cancels.add(cancel);
      return () => {
        s.cancels.delete(cancel);
        cancel();
      };
    };

    let cancelPause = () => {};
    let anySound = false;
    const samples = new Float32Array(analyser.fftSize);
    const begun = Date.now();
    const listen = () => {
      const rec = new (Recognition())();
      s.rec = rec;
      s.recStartedAt = Date.now();
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      rec.lang = BCP47[sourceLang] ?? 'ja-JP';
      rec.onresult = (event: any) => {
        if (s.stopped || s.rec !== rec) return;
        s.lastResultAt = Date.now();
        s.talkingSince = null;
        setProblem(null);
        cancelPause();
        s.tracker.results(event.resultIndex, event.results);
        if (latest.current.sttMode === 'speed') cancelPause = later(() => s.tracker.pause(), PAUSE_MS);
      };
      let wait = 0;
      rec.onerror = (event: any) => {
        if (s.stopped || s.rec !== rec) return;
        if (event.error === 'network') {
          setProblem('network');
          wait = 1000;
        } else if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          setProblem('blocked');
          wait = -1;
        } else if (event.error === 'language-not-supported') {
          setProblem('language');
          wait = -1;
        } else if (event.error === 'audio-capture') {
          setProblem('no_mic');
          wait = 1000;
        }
      };
      rec.onend = () => {
        if (s.stopped || s.rec !== rec) return;
        s.tracker.reset();
        if (wait < 0) stop();
        else if (wait > 0) later(listen, wait);
        // Ended as soon as it began, such as when another tab listens too: do not race it.
        else if (Date.now() - s.recStartedAt < 1000) later(listen, 500);
        else listen();
      };
      try {
        // Handing over the track is what makes the mic picked in the studio the one that is heard;
        // without it Chrome always listens to the system's default mic.
        rec.start(track);
      } catch {
        try { rec.start(); } catch { later(listen, 1000); }
      }
    };
    listen();

    const renew = () => {
      const old = s.rec;
      s.tracker.reset();
      listen();
      try { old.abort(); } catch {}
    };

    // The meter rests while nobody sees it; the watch keeps going.
    const data = new Uint8Array(analyser.frequencyBinCount);
    const readLevel = () => {
      analyser.getByteFrequencyData(data);
      let sum = 0;
      for (const v of data) sum += v;
      return sum / data.length / 255;
    };
    const draw = () => {
      if (document.hidden) return;
      const level = readLevel();
      levelStore.set(level, level > vadThreshold);
    };
    const meter = setInterval(draw, METER_MS);
    s.cancels.add(() => clearInterval(meter));
    const watch = () => {
      const now = Date.now();
      const talking = readLevel() > Math.max(vadThreshold * 4, 0.04);
      if (!talking) s.talkingSince = null;
      else s.talkingSince ??= now;
      if (!anySound) {
        analyser.getFloatTimeDomainData(samples);
        anySound = s.lastResultAt > 0 || samples.some((v) => v !== 0);
        setSilent(!anySound && now - begun > SILENT_AFTER_MS);
      }
      const quiet = !talking && now - s.lastResultAt > 3000;
      if ((quiet && now - s.recStartedAt > RENEW_AFTER_MS) || (s.talkingSince && now - s.talkingSince > STUCK_AFTER_MS && now - s.recStartedAt > STUCK_AFTER_MS)) {
        s.talkingSince = null;
        renew();
      }
      later(watch, WATCH_MS);
    };
    later(watch, WATCH_MS);

    // Unplugged while in use: on with another one if there is one, and back to this one when it returns.
    stream.getAudioTracks()[0].addEventListener('ended', () => {
      if (s.stopped) return;
      stop();
      setProblem('no_mic');
      waitsForMic.current = true;
      setTimeout(() => replug.current(), 300);
    });
    return true;
  }, [selectedDeviceId, studioMicMode, sourceLang, vadThreshold, levelStore, refreshDevices, stop]);

  const replug = useRef(() => {});
  replug.current = () => {
    const s = session.current;
    if (!s) {
      if (!waitsForMic.current) return;
      void start().then((ok) => { if (!ok && !session.current) waitsForMic.current = true; });
      return;
    }
    // Another mic stood in for the chosen one, which is back now.
    if (selectedDeviceId === 'default' || s.stream.getAudioTracks()[0].getSettings().deviceId === selectedDeviceId) return;
    void navigator.mediaDevices.enumerateDevices().then((all) => {
      if (session.current === s && all.some((d) => d.kind === 'audioinput' && d.deviceId === selectedDeviceId)) void start();
    });
  };
  useEffect(() => {
    const changed = () => replug.current();
    navigator.mediaDevices?.addEventListener?.('devicechange', changed);
    return () => navigator.mediaDevices?.removeEventListener?.('devicechange', changed);
  }, []);

  const selectDevice = useCallback((id: string) => {
    setSelected(id);
    localStorage.setItem(DEVICE_KEY, id);
    if (session.current) void start(id);
  }, [start]);

  // A new spoken language or mic mode takes effect at once when the mic is on.
  const running = useRef({ sourceLang, studioMicMode });
  useEffect(() => {
    const changed = running.current.sourceLang !== sourceLang || running.current.studioMicMode !== studioMicMode;
    running.current = { sourceLang, studioMicMode };
    if (changed && session.current) void start();
  }, [sourceLang, studioMicMode, start]);

  useEffect(() => () => stop(), [stop]);

  return { isRecording, problem, silent, devices, selectedDeviceId, selectDevice, levelStore, start, stop, refreshDevices };
}

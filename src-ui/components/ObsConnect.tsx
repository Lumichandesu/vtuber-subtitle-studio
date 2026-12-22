import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, CircleAlert, Copy, GripVertical, LoaderCircle, Send, Tv } from 'lucide-react';
import type { OverlayStatus } from '../../src-server/types/schema';
import type { ObsOutcome } from '../../src-server/services/obs';
import type { UILang } from '../i18n/translations';
import { UI_TRANSLATIONS } from '../i18n/translations';
import { LAYOUT_TEXT } from '../i18n/layout';

interface ObsConnectProps {
  activePort: number;
  overlay: OverlayStatus;
  uiLang: UILang;
  onTest: () => void;
}

const RETRY_MS = 2000;

/** Three ways into OBS, easiest first: one button, a drag, or the address by hand. */
export const ObsConnect: React.FC<ObsConnectProps> = ({ activePort, overlay, uiLang, onTest }) => {
  const t = UI_TRANSLATIONS[uiLang];
  const l = LAYOUT_TEXT[uiLang].obs;
  const [outcome, setOutcome] = useState<ObsOutcome | null>(null);
  const [busy, setBusy] = useState(false);
  const [password, setPassword] = useState('');
  const [copied, setCopied] = useState(false);
  const mounted = useRef(true);
  const live = overlay.obs > 0;

  const url = `http://127.0.0.1:${activePort}/overlay`;
  // OBS reads the name and size of a dropped link from these.
  const dragUrl = `${url}?layer-name=Subtitle%20Studio&layer-width=1920&layer-height=1080`;

  const connect = useCallback(async (withPassword?: string) => {
    setBusy(true);
    try {
      const res = await fetch('/api/obs/connect', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: withPassword }) });
      if (mounted.current) setOutcome(await res.json());
    } catch {
      if (mounted.current) setOutcome({ state: 'failed', reason: '' });
    } finally {
      if (mounted.current) setBusy(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  // Once the user has asked, OBS being opened or its server switched on is all that is left to do.
  const waiting = !live && (outcome?.state === 'obs_closed' || outcome?.state === 'websocket_off');
  useEffect(() => {
    if (!waiting || busy) return;
    const timer = setTimeout(() => void connect(), RETRY_MS);
    return () => clearTimeout(timer);
  }, [waiting, busy, outcome, connect]);

  const copy = () => {
    void navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const done = outcome?.state === 'added' || outcome?.state === 'updated';

  return (
    <div className="space-y-4">
      {live ? (
        <div className="notice notice-ok items-center" role="status">
          <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span className="flex-1 font-medium">{done ? (outcome.state === 'added' ? l.added(outcome.scene) : l.updated(outcome.scene)) : l.live}</span>
          <button type="button" onClick={onTest} className="btn btn-secondary btn-sm">
            <Send className="w-3.5 h-3.5" aria-hidden="true" />
            {l.test}
          </button>
        </div>
      ) : (
        <div className="space-y-2.5">
          <button type="button" onClick={() => void connect()} disabled={busy || waiting} className="btn btn-primary btn-lg w-full">
            {busy || waiting ? <LoaderCircle className="w-5 h-5 spin" aria-hidden="true" /> : <Tv className="w-5 h-5" aria-hidden="true" />}
            <span>{busy && !waiting ? l.adding : l.add}</span>
          </button>
          {done && <p className="notice" role="status"><LoaderCircle className="w-4 h-4 shrink-0 mt-0.5 spin" aria-hidden="true" /><span>{outcome.state === 'added' ? l.added(outcome.scene) : l.updated(outcome.scene)} {l.wait}</span></p>}
          {outcome?.state === 'obs_closed' && <p className="notice notice-warn" role="status"><CircleAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" /><span>{l.closed}</span></p>}
          {outcome?.state === 'websocket_off' && (
            <div className="notice notice-warn" role="status">
              <CircleAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1">
                <p>{l.websocketOff}</p>
                <ol className="list-decimal pl-5">{l.websocketSteps.map((s) => <li key={s}>{s}</li>)}</ol>
                <p className="text-muted">{l.waiting}</p>
              </div>
            </div>
          )}
          {outcome?.state === 'needs_password' && (
            <form className="box space-y-2" onSubmit={(e) => { e.preventDefault(); if (password) void connect(password); }}>
              <p className="text-sm text-ink">{l.needsPassword}</p>
              <div className="flex gap-2">
                <input type="password" autoComplete="off" aria-label={l.passwordLabel} placeholder={l.passwordLabel} value={password} onChange={(e) => setPassword(e.target.value)} className="field flex-1" />
                <button type="submit" disabled={!password || busy} className="btn btn-primary">{l.passwordSend}</button>
              </div>
            </form>
          )}
          {outcome?.state === 'failed' && <p className="notice notice-warn" role="alert"><CircleAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" /><span>{l.failed}</span></p>}
          <p className="hint">{l.reads}</p>
        </div>
      )}

      {!live && (
        <div className="space-y-1.5">
          <p className="field-label">{l.orDrag}</p>
          <a
            href={dragUrl}
            draggable
            onClick={(e) => e.preventDefault()}
            onDragStart={(e) => {
              e.dataTransfer.setData('text/uri-list', dragUrl);
              e.dataTransfer.effectAllowed = 'copyLink';
            }}
            className="drag-card"
          >
            <GripVertical className="w-4 h-4 shrink-0" aria-hidden="true" />
            <Tv className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{l.drag}</span>
          </a>
          <p className="hint">{l.dragHint}</p>
        </div>
      )}

      <details className="group">
        <summary className="field-label cursor-pointer select-none">{l.manual}</summary>
        <div className="mt-2 space-y-2">
          <ol className="list-decimal pl-5 text-sm text-muted space-y-0.5">{l.manualSteps.map((s) => <li key={s}>{s}</li>)}</ol>
          <div className="flex gap-2">
            <input type="text" readOnly value={url} aria-label={t.overlayUrlLabel} onFocus={(e) => e.currentTarget.select()} className="field font-mono flex-1" />
            <button type="button" onClick={copy} className="btn btn-secondary" aria-live="polite">
              {copied ? <Check className="w-4 h-4" aria-hidden="true" /> : <Copy className="w-4 h-4" aria-hidden="true" />}
              <span>{copied ? t.copiedUrlBtn : t.copyUrlBtn}</span>
            </button>
          </div>
        </div>
      </details>
    </div>
  );
};

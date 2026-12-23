import React, { memo, useCallback, useState } from 'react';
import { History, Download, Trash2, Copy, Check } from 'lucide-react';
import type { SubtitlePayload } from '../types';
import { useCaptions } from '../hooks/captionStore';
import type { UILang } from '../i18n/translations';
import { UI_TRANSLATIONS } from '../i18n/translations';
import { LAYOUT_TEXT } from '../i18n/layout';
import { LIVE_TEXT } from '../i18n/live';
import type { AppEdition } from '../App';
import { ProChip } from './ui';

interface SubtitleHistoryPanelProps {
  uiLang: UILang;
  edition?: AppEdition;
  /** The stream before this one, when its lines are still there. */
  before: { lines: number; at: number } | null;
  onClear: () => void;
  onExport: (kind: 'srt' | 'vtt', stream?: 'before') => void;
}

/** Drawn again only when its own line changes, not for every word of the one being spoken. */
const Row = memo<{ sub: SubtitlePayload; copied: boolean; label: string; onCopy: (sub: SubtitlePayload) => void }>(({ sub, copied, label, onCopy }) => (
  <div className="px-3 py-2 rounded-xl bg-sunken border border-line flex items-start justify-between gap-2">
    <div className="min-w-0 flex-1">
      <p className="text-sm font-medium text-ink truncate">{sub.rawText}</p>
      <p className="text-xs text-muted truncate">
        {Object.entries(sub.translations).map(([lang, tr]) => `${lang === 'ja' ? 'JP' : lang.toUpperCase()}: ${tr}`).join('  ·  ')}
      </p>
    </div>
    <button type="button" onClick={() => onCopy(sub)} className="btn btn-ghost btn-sm btn-icon !min-w-[30px]" title={label} aria-label={label}>
      {copied ? <Check className="w-3.5 h-3.5 text-ok" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
    </button>
  </div>
));

export const SubtitleHistoryPanel: React.FC<SubtitleHistoryPanelProps> = ({
  uiLang,
  edition = 'pro',
  before,
  onClear,
  onExport,
}) => {
  const t = UI_TRANSLATIONS[uiLang];
  const l = LAYOUT_TEXT[uiLang];
  const last = LIVE_TEXT[uiLang].before;
  const history = useCaptions((c) => c.history);
  const total = useCaptions((c) => c.total);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [sure, setSure] = useState(false);

  // A whole stream's lines go with this button, so it takes two presses.
  const handleClear = () => {
    if (!sure) {
      setSure(true);
      setTimeout(() => setSure(false), 3000);
      return;
    }
    setSure(false);
    onClear();
  };

  const copyLine = useCallback((sub: SubtitlePayload) => {
    const text = `${sub.rawText}\n` + Object.entries(sub.translations || {}).map(([lang, tr]) => `[${lang}] ${tr}`).join('\n');
    navigator.clipboard.writeText(text);
    setCopiedId(sub.id);
    setTimeout(() => setCopiedId(null), 2000);
  }, []);

  return (
    <section className="order-4 lg:order-none min-w-0 panel space-y-3" aria-labelledby="history-title">
      <div className="panel-head">
        <div className="flex items-center gap-2.5 min-w-0">
          <History className="w-4 h-4 shrink-0" aria-hidden="true" />
          <h2 id="history-title" className="text-[0.9375rem] font-semibold text-ink truncate">{t.historyTitle}</h2>
          <span className="chip tabular-nums">
            {total.toLocaleString(uiLang)} {t.linesInMemory}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button type="button" onClick={() => onExport('srt')} className="btn btn-secondary btn-sm" title={t.exportSrtTitle}>
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>.SRT</span>
          </button>
          <button type="button" onClick={() => onExport('vtt')} className="btn btn-secondary btn-sm" title={t.exportVttTitle}>
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>.VTT</span>
          </button>
          {edition === 'free' && <ProChip />}
          <button type="button" onClick={handleClear} disabled={history.length === 0} className={`btn btn-sm ${sure ? 'btn-stop' : 'btn-ghost btn-icon !min-w-[30px]'}`} title={l.historyClear} aria-label={sure ? undefined : l.historyClear}>
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            {sure && <span>{l.historyClearSure}</span>}
          </button>
        </div>
      </div>

      <div className="max-h-[260px] overflow-y-auto space-y-1.5 pr-1">
        {history.length === 0 ? (
          <p className="py-5 text-center text-sm text-muted rounded-xl border border-dashed border-line-strong">{t.noHistory}</p>
        ) : (
          history.toReversed().map((sub) => (
            <Row key={sub.id} sub={sub} copied={copiedId === sub.id} label={t.copyLine} onCopy={copyLine} />
          ))
        )}
      </div>

      {before && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-line">
          <p className="text-sm text-ink">
            {last.title}{' '}
            <span className="hint tabular-nums">
              {new Date(before.at).toLocaleString(uiLang, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · {last.lines(before.lines)}
            </span>
          </p>
          <div className="flex items-center gap-1.5">
            {(['srt', 'vtt'] as const).map((kind) => (
              <button key={kind} type="button" onClick={() => onExport(kind, 'before')} className="btn btn-secondary btn-sm" aria-label={`${last.title} .${kind.toUpperCase()}`}>
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>.{kind.toUpperCase()}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};

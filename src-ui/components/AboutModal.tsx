import React, { useEffect, useState } from 'react';
import type { UILang } from '../i18n/translations';
import { UI_TRANSLATIONS } from '../i18n/translations';
import { LAYOUT_TEXT } from '../i18n/layout';
import type { AppEdition } from '../App';
import { Modal } from './Modal';

const FILES = { license: '/api/license', notices: '/api/notices' } as const;

export const AboutModal: React.FC<{ uiLang: UILang; edition: AppEdition; onClose: () => void }> = ({ uiLang, edition, onClose }) => {
  const t = UI_TRANSLATIONS[uiLang];
  const a = LAYOUT_TEXT[uiLang].about;
  const [file, setFile] = useState<keyof typeof FILES>('license');
  const [text, setText] = useState('');

  useEffect(() => {
    let shown = true;
    setText('');
    fetch(FILES[file])
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
      .then((body) => shown && setText(body), () => shown && setText(a.missing));
    return () => { shown = false; };
  }, [file, a.missing]);

  return (
    <Modal title={a.title} closeLabel={t.closeBtn} wide onClose={onClose}>
      <div className="flex items-center gap-4">
        <img src="/app-icon.svg" alt="" width={64} height={64} className="w-16 h-16 shrink-0" />
        <div>
          <p className="text-lg font-semibold text-ink">VTuber Subtitle Studio {edition === 'pro' ? 'Pro' : 'Free'} <span className="tabular-nums">{__APP_VERSION__}</span></p>
          <p className="text-sm text-muted">© 2026 Yomumi · Made by Lumichandesu</p>
        </div>
      </div>
      <ul className="list-disc pl-5 mt-5 space-y-1.5 text-[0.9375rem] leading-relaxed text-ink">
        {a[edition].map((line) => <li key={line}>{line}</li>)}
      </ul>
      <p className="mt-2 text-sm text-muted">{a.note}</p>
      <div className="seg mt-5" role="group">
        {(Object.keys(FILES) as (keyof typeof FILES)[]).map((f) => (
          <button key={f} type="button" onClick={() => setFile(f)} aria-pressed={file === f} className="seg-btn">{a[f]}</button>
        ))}
      </div>
      <pre key={file} tabIndex={0} aria-label={a[file]} lang="en" className="mt-3 h-64 overflow-auto rounded-xl border border-line bg-sunken p-4 text-xs leading-relaxed text-ink whitespace-pre-wrap">{text}</pre>
    </Modal>
  );
};

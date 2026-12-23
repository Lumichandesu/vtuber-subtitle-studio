import React, { useRef, useState } from 'react';
import { BookOpenText } from 'lucide-react';
import type { UILang } from '../i18n/translations';
import { UI_TRANSLATIONS } from '../i18n/translations';
import { MANUAL, type ManualBlock } from '../i18n/manual';
import { manualPicture } from '../lib/manualPictures';
import type { AppEdition } from '../App';
import { Modal } from './Modal';
import { ProChip } from './ui';

const Block: React.FC<{ block: ManualBlock; uiLang: UILang; onZoom: (src: string, alt: string) => void }> = ({ block, uiLang, onZoom }) => {
  if ('p' in block) return <p>{block.p}</p>;
  if ('list' in block) return <ul className="list-disc pl-5 space-y-1.5">{block.list.map((s) => <li key={s}>{s}</li>)}</ul>;
  if ('problem' in block) {
    return (
      <div>
        <h4 className="font-semibold text-ink">{block.problem}</h4>
        <p>{block.fix}</p>
      </div>
    );
  }
  const src = manualPicture(uiLang, block.pic);
  return (
    <figure className="space-y-2.5">
      {src && (
        <button type="button" onClick={() => onZoom(src, block.alt)} className="block max-w-full cursor-zoom-in rounded-xl border border-line overflow-hidden" title={UI_TRANSLATIONS[uiLang].zoomPicture}>
          <img src={src} alt={block.alt} className="block max-w-full max-h-[30rem]" />
        </button>
      )}
      <ol className="space-y-1.5">
        {block.points.map((s, i) => (
          <li key={s} className="flex items-start gap-2.5">
            <span className="manual-mark" aria-hidden="true">{i + 1}</span>
            <span>{s}</span>
          </li>
        ))}
      </ol>
    </figure>
  );
};

export const ManualModal: React.FC<{ uiLang: UILang; edition: AppEdition; onClose: () => void }> = ({ uiLang, edition, onClose }) => {
  const t = UI_TRANSLATIONS[uiLang];
  const sections = MANUAL[uiLang].filter((s) => !s.fileOnly);
  const [openId, setOpenId] = useState(sections[0].id);
  const [zoomed, setZoomed] = useState<{ src: string; alt: string } | null>(null);
  const zoom = useRef<HTMLDialogElement>(null);
  const section = sections.find((s) => s.id === openId) ?? sections[0];

  return (
    <Modal title={t.manualBtn} icon={<BookOpenText className="w-4 h-4" />} tone="step-mint" closeLabel={t.closeBtn} wide onClose={onClose}>
      <div className="grid grid-cols-1 md:grid-cols-[15rem_1fr] gap-5 md:h-[calc(100vh-10rem)]">
        <nav aria-label={t.manualBtn} className="md:overflow-y-auto">
          <ul className="space-y-1">
            {sections.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => setOpenId(s.id)}
                  aria-current={s.id === section.id ? 'page' : undefined}
                  className={`w-full text-left px-3 py-2 rounded-xl text-sm flex items-center gap-2 ${s.id === section.id ? 'bg-yblue-soft text-ink font-semibold' : 'text-muted hover:text-ink hover:bg-sunken'}`}
                >
                  <span className="flex-1">{s.title}</span>
                  {s.pro && edition === 'free' && <ProChip />}
                </button>
              </li>
            ))}
          </ul>
        </nav>
        {/* Keyed, so that every page starts at its top. */}
        <article key={section.id} tabIndex={0} className="space-y-4 text-[0.9375rem] leading-relaxed text-ink md:overflow-y-auto md:pr-3">
          <h3 className="text-xl font-semibold">{section.title}</h3>
          {section.blocks.map((b, i) => (
            <Block
              key={i}
              block={b}
              uiLang={uiLang}
              onZoom={(src, alt) => {
                setZoomed({ src, alt });
                zoom.current?.showModal();
              }}
            />
          ))}
        </article>
      </div>
      {/* The picture as large as the window allows. A press anywhere or Escape goes back to the page. */}
      <dialog
        ref={zoom}
        className="manual-zoom"
        aria-label={zoomed?.alt}
        onClick={() => zoom.current?.close()}
        onKeyDown={(e) => {
          // Without this, Escape would close the manual as well.
          e.stopPropagation();
          e.nativeEvent.stopPropagation();
        }}
        onClose={() => setZoomed(null)}
      >
        {zoomed && <img src={zoomed.src} alt={zoomed.alt} />}
      </dialog>
    </Modal>
  );
};

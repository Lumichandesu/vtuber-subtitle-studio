import React, { useState } from 'react';
import { BookOpenText } from 'lucide-react';
import type { UILang } from '../i18n/translations';
import { UI_TRANSLATIONS } from '../i18n/translations';
import { MANUAL, type ManualBlock } from '../i18n/manual';
import type { AppEdition } from '../App';
import { Modal } from './Modal';
import { ProChip } from './ui';

const Block: React.FC<{ block: ManualBlock }> = ({ block }) => {
  if ('p' in block) return <p>{block.p}</p>;
  if ('steps' in block) return <ol className="list-decimal pl-5 space-y-1.5">{block.steps.map((s) => <li key={s}>{s}</li>)}</ol>;
  if ('list' in block) return <ul className="list-disc pl-5 space-y-1.5">{block.list.map((s) => <li key={s}>{s}</li>)}</ul>;
  return (
    <div>
      <h4 className="font-semibold text-ink">{block.problem}</h4>
      <p>{block.fix}</p>
    </div>
  );
};

export const ManualModal: React.FC<{ uiLang: UILang; edition: AppEdition; onClose: () => void }> = ({ uiLang, edition, onClose }) => {
  const t = UI_TRANSLATIONS[uiLang];
  const sections = MANUAL[uiLang];
  const [openId, setOpenId] = useState(sections[0].id);
  const section = sections.find((s) => s.id === openId) ?? sections[0];

  return (
    <Modal title={t.manualBtn} icon={<BookOpenText className="w-4 h-4" />} tone="step-mint" closeLabel={t.closeBtn} wide onClose={onClose}>
      <div className="grid grid-cols-1 md:grid-cols-[15rem_1fr] gap-5 md:min-h-[26rem]">
        <nav aria-label={t.manualBtn}>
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
        <article key={section.id} className="space-y-3.5 text-[0.9375rem] leading-relaxed text-ink max-w-[42rem]">
          <h3 className="text-xl font-semibold">{section.title}</h3>
          {section.blocks.map((b, i) => <Block key={i} block={b} />)}
        </article>
      </div>
    </Modal>
  );
};

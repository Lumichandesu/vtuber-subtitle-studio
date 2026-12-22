import React, { useSyncExternalStore } from 'react';
import { meterPercent, type LevelStore } from '../hooks/levelStore';
import type { UI_TRANSLATIONS, UILang } from '../i18n/translations';

/** The mic level. It alone follows the sound, so the rest of the studio stays still while you talk. */
export const LevelMeter: React.FC<{ store: LevelStore; vadThreshold: number; t: (typeof UI_TRANSLATIONS)[UILang] }> = ({ store, vadThreshold, t }) => {
  const { percent, speaking } = useSyncExternalStore(store.subscribe, store.get, store.get);
  const open = percent > meterPercent(vadThreshold);
  return (
    <div className="flex items-center gap-2 min-w-0 flex-1">
      <div
        className="relative h-3 flex-1 min-w-[5rem] rounded-full bg-sunken border border-line-strong overflow-hidden"
        role="meter"
        aria-label={t.vuLevel}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(percent)}
      >
        <div
          className={`absolute inset-y-0 left-0 transition-[width] duration-75 ${percent > 75 ? 'bg-ypink' : open ? 'bg-yblue' : 'bg-line-strong'}`}
          style={{ width: `${percent}%` }}
        />
      </div>
      <span className={`chip chip-pink ${speaking ? 'talk-pulse' : 'invisible'}`} aria-hidden={!speaking}>{t.talkingBadge}</span>
    </div>
  );
};

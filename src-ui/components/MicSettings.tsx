import React from 'react';
import { RefreshCw } from 'lucide-react';
import type { AudioDevice, SttMode } from '../hooks/useSpeech';
import type { UILang } from '../i18n/translations';
import { UI_TRANSLATIONS } from '../i18n/translations';
import { LAYOUT_TEXT } from '../i18n/layout';
import type { AppEdition } from '../App';
import { ProChip } from './ui';

interface DevicePickerProps {
  devices: AudioDevice[];
  selected: string;
  uiLang: UILang;
  onSelect: (id: string) => void;
  onRefresh: () => void;
}

export const DevicePicker: React.FC<DevicePickerProps> = ({ devices, selected, uiLang, onSelect, onRefresh }) => {
  const t = UI_TRANSLATIONS[uiLang];
  const others = devices.filter((d) => d.deviceId !== 'default' && d.deviceId !== 'communications');
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <label htmlFor="mic-device" className="field-label">{t.selectMic}</label>
        <button type="button" onClick={onRefresh} className="btn btn-ghost btn-sm !min-h-[26px] !px-2" title={t.rescanTitle}>
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{t.rescan}</span>
        </button>
      </div>
      <select id="mic-device" value={others.some((d) => d.deviceId === selected) ? selected : 'default'} onChange={(e) => onSelect(e.target.value)} className="field">
        <option value="default">{t.defaultMic}</option>
        {others.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label}</option>)}
      </select>
    </div>
  );
};

interface MicSettingsProps extends DevicePickerProps {
  edition: AppEdition;
  sttMode: SttMode;
  studioMicMode: boolean;
  onChangeSttMode: (mode: SttMode) => void;
  onChangeStudioMic: (on: boolean) => void;
  onOpenProModal: () => void;
}

export const MicSettings: React.FC<MicSettingsProps> = ({ edition, sttMode, studioMicMode, onChangeSttMode, onChangeStudioMic, onOpenProModal, ...device }) => {
  const l = LAYOUT_TEXT[device.uiLang];
  const free = edition === 'free';
  const modes: { id: SttMode; title: string; desc: string }[] = [
    { id: 'quality', ...l.modeSentence },
    { id: 'speed', ...l.modePause },
  ];
  return (
    <div className="space-y-4">
      <DevicePicker {...device} />
      <div className="space-y-1.5" role="group" aria-labelledby="mode-label">
        <span id="mode-label" className="field-label block">{l.micModeTitle}</span>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {modes.map((m) => (
            <button key={m.id} type="button" onClick={() => onChangeSttMode(m.id)} aria-pressed={sttMode === m.id} className="tile">
              <span className="flex items-center gap-2">
                <span className="check-dot" aria-hidden="true" />
                <span className="tile-title">{m.title}</span>
              </span>
              <span className="tile-desc block pl-6">{m.desc}</span>
            </button>
          ))}
        </div>
      </div>
      <label className="flex items-start gap-2.5 cursor-pointer">
        <input type="checkbox" className="check mt-0.5" checked={studioMicMode && !free} onChange={(e) => (free ? onOpenProModal() : onChangeStudioMic(e.target.checked))} />
        <span>
          <span className="flex items-center gap-2 text-sm text-ink">{l.studioMic}{free && <ProChip />}</span>
          <span className="hint block">{l.studioMicDesc}</span>
        </span>
      </label>
    </div>
  );
};

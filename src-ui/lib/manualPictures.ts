import type { PictureId } from '../i18n/manual';
import type { UILang } from '../i18n/translations';

// Screens that look different in the two editions come from the folder of the edition being built
// (@manual, see vite.config.ts). OBS, the installer and the Pro parts are the same for both.
const files: Record<string, string> = {
  ...import.meta.glob<string>('../assets/manual/shared/*/*.webp', { eager: true, query: '?url', import: 'default' }),
  ...import.meta.glob<string>('@manual/*/*.webp', { eager: true, query: '?url', import: 'default' }),
};

const byName = new Map(Object.entries(files).map(([file, url]) => [file.split('/').slice(-2).join('/').replace('.webp', ''), url]));

export const manualPicture = (lang: UILang, id: PictureId): string | undefined => byName.get(`${lang}/${id}`);

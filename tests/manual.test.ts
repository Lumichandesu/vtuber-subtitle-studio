import { describe, expect, test } from 'bun:test';
import fs from 'fs';
import path from 'path';
import { MANUAL, type ManualBlock, type PictureId } from '../src-ui/i18n/manual';
import { SCENES, WINDOWS_SCENES } from '../scripts/e2e/manual-scenes';

const pictures = path.resolve(import.meta.dir, '../src-ui/assets/manual');
const LANGS = ['th', 'ja', 'en'] as const;
const shape = (b: ManualBlock) => ('pic' in b ? `${b.pic} ${b.points.length}` : 'list' in b ? `list ${b.list.length}` : Object.keys(b).join());

describe('the manual', () => {
  test('says the same in every language', () => {
    const outline = (lang: (typeof LANGS)[number]) => MANUAL[lang].map((s) => [s.id, s.pro, s.fileOnly, s.blocks.map(shape)]);
    for (const lang of LANGS) expect(outline(lang)).toEqual(outline('th'));
  });

  const used = MANUAL.th.flatMap((s) => s.blocks).filter((b) => 'pic' in b);

  test('has as many numbers under a picture as there are in it', () => {
    const marks = new Map<PictureId, number>(Object.entries(WINDOWS_SCENES) as [PictureId, number][]);
    for (const s of SCENES) marks.set(s.id, s.marks('th').length);
    for (const b of used) expect([b.pic, b.points.length]).toEqual([b.pic, marks.get(b.pic)!]);
    expect(used.map((b) => b.pic).sort()).toEqual([...marks.keys()].sort());
  });

  test('has every picture, for both editions and in every language', () => {
    const missing: string[] = [];
    for (const { pic } of used) {
      const folders = SCENES.find((s) => s.id === pic)?.of === 'both' ? ['pro', 'free'] : ['shared'];
      for (const folder of folders) for (const lang of LANGS) {
        const file = path.join(folder, lang, `${pic}.webp`);
        if (!fs.existsSync(path.join(pictures, file))) missing.push(file);
      }
    }
    expect(missing).toEqual([]);
  });
});

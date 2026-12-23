/**
 * What each picture of the manual shows and what its numbers point at. The words are in
 * src-ui/i18n/manual.ts; tests/manual.test.ts checks that both sides have the same numbers.
 */
import type { PictureId } from '../../src-ui/i18n/manual';
import { UI_TRANSLATIONS, type UILang } from '../../src-ui/i18n/translations';
import { LAYOUT_TEXT } from '../../src-ui/i18n/layout';
import { LIVE_TEXT } from '../../src-ui/i18n/live';
import { STUDIO_TEXT } from '../../src-ui/i18n/studio';

export type Side = 'left' | 'right' | 'top' | 'bottom';

export interface Mark {
  /** An expression that gives the element in the page, or a box in the picture as [x, y, width, height]. */
  at: string | [number, number, number, number];
  /** Where the number stands. An arrow leads from it to the thing. */
  from: Side;
  /** How long the arrow is. 0 puts the number on the edge of the ring, without an arrow. */
  arrow?: number;
  /** Room between the thing and its ring; 5 pixels when left out. */
  pad?: number;
  /** Moves the number along the edge, from 0 (start) to 1 (end); the middle when left out. */
  along?: number;
}

export interface Scene {
  id: PictureId;
  /** Which editions it is taken in; one picture serves both when it is the same (`shared`). */
  of: 'both' | 'pro' | 'shared';
  /** The part of the page that is kept, and room around it for the numbers. */
  keep: string;
  room: { left?: number; right?: number; top?: number; bottom?: number };
  /** Hides everything behind a dialog, or beside a panel. */
  alone?: 'dialog' | 'settings' | 'phrases' | 'history' | 'header';
  size: readonly [width: number, height: number];
  sharp: number;
  marks: (lang: UILang) => Mark[];
}

const q = (selector: string) => `document.querySelector(${JSON.stringify(selector)})`;
/** The smallest button, link or tab with these words. */
const press = (words: string, within = 'body') =>
  `[...document.querySelectorAll(${JSON.stringify(within)} + ' :is(button, a, summary, [role=tab])')].find((e) => e.getClientRects().length && e.innerText.includes(${JSON.stringify(words)}))`;
const field = (id: string) => `${q(`#${id}`)}?.closest('.space-y-1, .space-y-1\\\\.5')`;
const boxOf = (words: string) => `[...document.querySelectorAll('.box-title')].find((e) => e.innerText === ${JSON.stringify(words)})?.parentElement`;
const DIALOG = '[role=dialog]';
const settings = '#settings-panel';

const dialog = { keep: q(`${DIALOG}`), alone: 'dialog', size: [1280, 1100], sharp: 1.5 } as const;
const panel = { keep: `${q(settings)}.parentElement`, alone: 'settings', size: [1366, 1400], sharp: 1.5 } as const;

export const SCENES: Scene[] = [
  {
    id: 'start-language', of: 'both', ...dialog, room: { left: 84, right: 84, bottom: 30, top: 14 },
    marks: (l) => [
      { at: q(`${DIALOG} [aria-labelledby=src-lang-label]`), from: 'left', arrow: 60 },
      { at: q(`${DIALOG} [aria-labelledby=tgt-lang-label]`), from: 'right', arrow: 60 },
      { at: press(LAYOUT_TEXT[l].next, DIALOG), from: 'right', arrow: 60 },
    ],
  },
  {
    id: 'start-mic', of: 'both', ...dialog, room: { left: 84, right: 24, bottom: 30, top: 14 },
    marks: (l) => [{ at: press(LAYOUT_TEXT[l].guide.micStart, DIALOG), from: 'left', arrow: 60 }],
  },
  {
    id: 'start-heard', of: 'both', ...dialog, room: { left: 84, right: 84, bottom: 30, top: 14 },
    marks: (l) => [
      { at: q(`${DIALOG} .box[aria-live]`), from: 'left', arrow: 60 },
      { at: press(LAYOUT_TEXT[l].next, DIALOG), from: 'right', arrow: 60 },
    ],
  },
  {
    id: 'start-obs', of: 'both', ...dialog, room: { left: 84, right: 24, bottom: 30, top: 14 },
    marks: (l) => [{ at: press(LAYOUT_TEXT[l].obs.add, DIALOG), from: 'left', arrow: 60 }],
  },
  {
    id: 'main', of: 'both', keep: 'document.documentElement', size: [1366, 1190], sharp: 1.5, room: {},
    marks: (l) => [
      { at: `${q('header .status')}.parentElement`, from: 'bottom', arrow: 14, along: 0.5 },
      { at: q('main iframe') + '.parentElement', from: 'left', arrow: 0, along: 0.5 },
      { at: press(UI_TRANSLATIONS[l].stopMicBtn, 'main') + ` ?? ${press(UI_TRANSLATIONS[l].testMicBtn, 'main')}`, from: 'left', arrow: 0 },
      { at: q('[role=tablist]'), from: 'left', arrow: 0 },
      { at: `${q('#history-title')}.closest('section')`, from: 'left', arrow: 0, along: 0.3 },
      { at: press(UI_TRANSLATIONS[l].step4Btn, 'header'), from: 'right', arrow: 0 },
    ],
  },
  {
    id: 'obs-ways', of: 'both', ...dialog, room: { left: 84, right: 24, bottom: 30, top: 14 },
    marks: (l) => [
      { at: press(LAYOUT_TEXT[l].obs.add, DIALOG), from: 'left', arrow: 60 },
      { at: q(`${DIALOG} .drag-card`), from: 'left', arrow: 60 },
      { at: `${q(`${DIALOG} details`)}`, from: 'left', arrow: 60 },
    ],
  },
  {
    id: 'translator', of: 'both', ...panel, room: { left: 84, right: 14, bottom: 30, top: 14 },
    marks: (l) => [
      { at: press(STUDIO_TEXT[l].local.name, settings), from: 'left', arrow: 60 },
      { at: q(`${settings} .notice-ok`), from: 'left', arrow: 60 },
    ],
  },
  {
    id: 'key', of: 'pro', ...panel, room: { left: 84, right: 84, bottom: 30, top: 14 },
    marks: (l) => [
      { at: press(STUDIO_TEXT[l].providers.gemini.name, settings), from: 'right', arrow: 60 },
      { at: press(STUDIO_TEXT[l].providers.gemini.linkText, settings), from: 'left', arrow: 60 },
      { at: q('#api-key'), from: 'left', arrow: 60 },
      { at: press(STUDIO_TEXT[l].keySave, settings), from: 'right', arrow: 60 },
    ],
  },
  {
    id: 'mic', of: 'both', ...panel, room: { left: 84, right: 84, bottom: 30, top: 14 },
    marks: (l) => [
      { at: q('#mic-device'), from: 'left', arrow: 60 },
      { at: press(UI_TRANSLATIONS[l].rescan, settings), from: 'right', arrow: 60 },
      { at: q('[aria-labelledby=mode-label]'), from: 'left', arrow: 60 },
    ],
  },
  {
    id: 'look', of: 'both', ...panel, room: { left: 84, right: 14, bottom: 30, top: 14 },
    marks: (l) => [
      { at: q('[aria-labelledby=preset-label]'), from: 'left', arrow: 60 },
      { at: q('#font-select'), from: 'left', arrow: 60 },
      { at: boxOf(UI_TRANSLATIONS[l].sizeGroupLabel), from: 'left', arrow: 60 },
      { at: boxOf(UI_TRANSLATIONS[l].colorGroupLabel), from: 'left', arrow: 60 },
      { at: `${q('#place-label')}.parentElement`, from: 'left', arrow: 60 },
      { at: field('s-fade'), from: 'left', arrow: 60 },
    ],
  },
  {
    id: 'live', of: 'both', ...panel, room: { left: 84, right: 84, bottom: 30, top: 14 },
    marks: (l) => [
      { at: `document.querySelectorAll('${settings} li button[aria-pressed]')[0]`, from: 'right', arrow: 60 },
      { at: `document.querySelectorAll('${settings} li button[aria-pressed]')[1]`, from: 'right', arrow: 60 },
      { at: q('#hidden-word'), from: 'left', arrow: 60 },
      { at: press(LIVE_TEXT[l].hidden.add, settings), from: 'right', arrow: 60 },
    ],
  },
  {
    id: 'phrases', of: 'pro', keep: `${q('#phrases-title')}.closest('section')`, alone: 'phrases', size: [1366, 1100], sharp: 1.5, room: { left: 84, right: 14, bottom: 30, top: 14 },
    marks: () => [
      { at: `${q('#phrases-title')}.closest('section').querySelector('.tile')`, from: 'left', arrow: 60 },
      { at: `${q('#phrases-title')}.closest('section').querySelector('.panel-head button')`, from: 'top', arrow: 0, along: 0 },
    ],
  },
  {
    id: 'glossary', of: 'pro', ...dialog, room: { left: 14, right: 84, bottom: 30, top: 14 },
    marks: (l) => [
      { at: `${q(`${DIALOG} form`)}.querySelectorAll('input')[0]`, from: 'top', arrow: 0, along: 0 },
      { at: `${q(`${DIALOG} form`)}.querySelectorAll('input')[1]`, from: 'top', arrow: 0, along: 0 },
      { at: press(UI_TRANSLATIONS[l].addTermBtn, DIALOG), from: 'right', arrow: 60 },
    ],
  },
  {
    id: 'export', of: 'pro', keep: `${q('#history-title')}.closest('section')`, alone: 'history', size: [1366, 1100], sharp: 1.5, room: { left: 14, right: 14, bottom: 14, top: 70 },
    marks: () => [{ at: press('.SRT', 'main'), from: 'top', arrow: 40 }],
  },
  {
    id: 'status', of: 'both', keep: `${q('header .status')}.parentElement`, alone: 'header', size: [1366, 700], sharp: 2, room: { left: 40, right: 40, bottom: 84, top: 20 },
    marks: () => [0, 1, 2].map((n) => ({ at: `document.querySelectorAll('header .status')[${n}]`, from: 'bottom' as const, arrow: 34, pad: 2 })),
  },
];

/** Pictures of other programs: the installer, Chrome's question and OBS. How many numbers each has. */
export const WINDOWS_SCENES: Partial<Record<PictureId, number>> = {
  'install-warning': 1, 'install-run': 1, 'install-start': 1, 'install-open': 2, 'start-allow': 2, 'obs-menu': 2, 'obs-websocket': 2, 'obs-done': 2,
};

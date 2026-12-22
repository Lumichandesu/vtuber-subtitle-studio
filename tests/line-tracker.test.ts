import { describe, expect, it } from 'bun:test';
import { downloadOrder } from '../src-ui/lib/localTranslator';
import { LineTracker, type HeardLine } from '../src-ui/lib/lineTracker';

const r = (transcript: string, isFinal = false) => ({ isFinal, 0: { transcript } });
function track() {
  const lines: HeardLine[] = [];
  return { lines, tracker: new LineTracker('s', (l) => lines.push(l)) };
}

describe('from recogniser results to lines', () => {
  it('keeps one id from the first word to the finished sentence', () => {
    const { lines, tracker } = track();
    tracker.results(0, [r('皆さん')]);
    tracker.results(0, [r('皆さんこんにちは'), r(' 配信へ')]);
    tracker.results(0, [r('皆さんこんにちは 配信へようこそ', true)]);
    tracker.results(1, [r('皆さんこんにちは 配信へようこそ', true), r('今日は')]);
    expect(lines.map((l) => [l.id, l.seq, l.text, l.isFinal])).toEqual([
      ['s_1', 1, '皆さん', false],
      ['s_1', 2, '皆さんこんにちは 配信へ', false],
      ['s_1', 3, '皆さんこんにちは 配信へようこそ', true],
      ['s_2', 1, '今日は', false],
    ]);
  });

  it('a short pause finishes the line, and more words open the same one again', () => {
    const { lines, tracker } = track();
    tracker.results(0, [r('so today')]);
    tracker.pause();
    tracker.results(0, [r('so today')]);
    tracker.results(0, [r('so today we play')]);
    tracker.results(0, [r('So today we play.', true)]);
    expect(lines.map((l) => [l.id, l.text, l.isFinal])).toEqual([
      ['s_1', 'so today', false],
      ['s_1', 'so today', true],
      ['s_1', 'so today we play', false],
      ['s_1', 'So today we play.', true],
    ]);
  });

  it('says nothing twice and nothing empty', () => {
    const { lines, tracker } = track();
    tracker.results(0, [r('  ')]);
    tracker.results(0, [r('hi')]);
    tracker.results(0, [r('hi')]);
    tracker.reset();
    tracker.reset();
    expect(lines.map((l) => [l.text, l.isFinal])).toEqual([['hi', false], ['hi', true]]);
  });
});

describe('downloading the browser\'s translator', () => {
  it('asks first for the pair that brings every language along', () => {
    expect(downloadOrder([['en', 'th'], ['en', 'ja']])).toEqual([['th', 'ja'], ['en', 'th'], ['en', 'ja']]);
    expect(downloadOrder([['ja', 'th'], ['ja', 'en']])).toEqual([['ja', 'th'], ['ja', 'en']]);
    expect(downloadOrder([['ja', 'en'], ['ja', 'th']])).toEqual([['ja', 'th'], ['ja', 'en']]);
    expect(downloadOrder([['th', 'en']])).toEqual([['th', 'en']]);
  });
});

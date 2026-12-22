/**
 * Turns the recogniser's results into lines with a steady id.
 *
 * Chrome reports the words of an unfinished sentence as one or more unfinished results and then
 * one finished result. All unfinished results together are the current line. A line keeps its id
 * from its first word to its final text, so the overlay updates it in place, the history holds
 * one entry per sentence, and a late answer for old words can be told apart.
 */

export interface HeardLine {
  id: string;
  seq: number;
  text: string;
  isFinal: boolean;
}

export interface RecognitionResultLike {
  isFinal: boolean;
  0: { transcript: string };
}

export class LineTracker {
  private lineNo = 0;
  private current: { id: string; seq: number; text: string; isFinal: boolean } | null = null;

  constructor(
    private readonly prefix: string,
    private readonly emit: (line: HeardLine) => void,
  ) {}

  /** One recogniser event. */
  results(resultIndex: number, results: ArrayLike<RecognitionResultLike>) {
    let open = '';
    for (let i = resultIndex; i < results.length; i++) {
      const text = results[i][0]?.transcript ?? '';
      if (results[i].isFinal) {
        this.say(text, true);
        this.current = null;
        open = '';
      } else {
        open += text;
      }
    }
    if (open.trim()) this.say(open, false);
  }

  /** Ends the line as it stands, after a pause or when the recogniser stops. More words of the same sentence reopen it. */
  pause() {
    if (this.current && !this.current.isFinal) this.say(this.current.text, true);
  }

  /** The recogniser stopped: what was open is finished, and the next words start a new line. */
  reset() {
    this.pause();
    this.current = null;
  }

  private say(raw: string, isFinal: boolean) {
    const text = raw.trim();
    if (!text) return;
    this.current ??= { id: `${this.prefix}_${++this.lineNo}`, seq: 0, text: '', isFinal: false };
    const line = this.current;
    if (line.text === text && line.isFinal === isFinal) return;
    // A paused line that comes back with the same words stays finished.
    if (line.text === text && line.isFinal) return;
    line.seq++;
    line.text = text;
    line.isFinal = isFinal;
    this.emit({ ...line });
  }
}

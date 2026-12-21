// POLISH (slice 4): the caption queue (pure, tested in node:
// tests/polish.test.mjs). polish.js draws it and puts it on the window:
//
//   window.__captions.show(text, { speaker, kind, ms })
//     kind: 'speech' (a spoken line: shown when captions are on)
//           'sound'  (an important sound, "[a wolf howls, close]": shown when
//                     sound captions are on)
//           'story'  (a line the game tells you: always with captions on)
//     speaker: a name shown before the line (speech)
//     ms: how long it stays (otherwise from the length of the line)
//   window.__captions.clear()
//
// At most MAX lines show at once; a new speech line pushes out the oldest
// sound first. The same sound again within a moment only renews it (no stack
// of "[footsteps]"), and the same spoken line is not shown twice.

export const MAX_LINES = 3;
export const KINDS = { speech: 3, story: 2, sound: 1 };   // a higher number is kept longer when room is short

export function captionMs(text, kind = 'speech') {
  const n = String(text || '').length;
  const base = kind === 'sound' ? 2200 : 2600;
  return Math.max(base, Math.min(9000, base + n * 55));
}

export class CaptionQueue {
  constructor(max = MAX_LINES) { this.max = max; this.lines = []; this.t = 0; this.ver = 0; this.seq = 0; }
  // opts.speech / opts.sound: whether those kinds show at all (the settings)
  show(text, o = {}, allow = { speech: true, sound: true }) {
    const t = String(text == null ? '' : text).trim();
    if (!t) return null;
    const kind = KINDS[o.kind] ? o.kind : 'speech';
    if ((kind === 'speech' || kind === 'story') && allow.speech === false) return null;
    if (kind === 'sound' && allow.sound === false) return null;
    const speaker = o.speaker ? String(o.speaker) : '';
    const ms = o.ms > 0 ? o.ms : captionMs(t, kind);
    const same = this.lines.find((l) => l.text === t && l.speaker === speaker);
    if (same) { same.until = Math.max(same.until, this.t + ms); this.ver++; return same; }
    const line = { id: ++this.seq, text: t, speaker, kind, at: this.t, until: this.t + ms };
    this.lines.push(line);
    while (this.lines.length > this.max) {
      // drop the least important, then the oldest
      let wi = 0;
      for (let i = 1; i < this.lines.length; i++) {
        const a = this.lines[i], w = this.lines[wi];
        if (KINDS[a.kind] < KINDS[w.kind] || (KINDS[a.kind] === KINDS[w.kind] && a.at < w.at)) wi = i;
      }
      this.lines.splice(wi, 1);
    }
    this.ver++;
    return line;
  }
  // dt in seconds. Returns true when the list changed.
  tick(dt) {
    this.t += dt * 1000;
    let gone = false;
    for (let i = this.lines.length - 1; i >= 0; i--) if (this.lines[i].until <= this.t) { this.lines.splice(i, 1); gone = true; }
    if (gone) this.ver++;
    return gone;
  }
  clear() { if (this.lines.length) { this.lines.length = 0; this.ver++; } }
  // what to draw, oldest at the top; fade: 0..1 in the last 400 ms
  visible() { return this.lines.map((l) => ({ ...l, fade: Math.max(0, Math.min(1, (l.until - this.t) / 400)) })); }
}

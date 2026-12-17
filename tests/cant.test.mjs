import test from 'node:test';
import assert from 'node:assert/strict';
import { LEXICON, STARTER_WORDS, HIDDEN_IDIOMS, compileVerse, detectIdiom, choirStage } from '../src/engine/cant.js';

test('LEXICON has all 40 words and 8 starters matching CANT.md', () => {
  assert.equal(Object.keys(LEXICON).length, 40);
  assert.equal(STARTER_WORDS.length, 8);
  assert.equal(HIDDEN_IDIOMS.length, 15);
});

test('compileVerse: Coincidental vs Vulgar Paradox, Far Side shelter & Orichalcum silencing', () => {
  const quiet = compileVerse({
    focus: 'orichalcum',
    clauses: [{ verb: 'WAKE', noun: 'EMBER', vector: 'TOUCH', marks: ['SOFT'] }],
  }, { watched: 1, sheltered: true, nearFire: true });
  assert.equal(quiet.valid, true);
  assert.equal(quiet.vulgarity, 'COINCIDENTAL');

  const loud = compileVerse({
    focus: 'none',
    clauses: [{ verb: 'HUSH', noun: 'DREAD', vector: 'RING', marks: ['LONG'] }],
  }, { watched: 1, sheltered: false, inWink: true });
  assert.equal(loud.valid, true);
  assert.equal(loud.vulgarity, 'VULGAR');
  assert.equal(loud.powerMult, 3.0);
  assert.ok(loud.audibilityDelta > quiet.audibilityDelta * 25, 'Vulgar Unnamed spell in open Wink is vastly louder than Coincidental Orichalcum spell');

  const farSide = compileVerse({
    focus: 'none',
    clauses: [{ verb: 'HUSH', noun: 'DREAD', vector: 'RING', marks: ['LONG'] }],
  }, { watched: 0, sheltered: false, inWink: false });
  assert.ok(farSide.audibilityDelta < loud.audibilityDelta * 0.15, 'Far Side drastically blunts Choir audibility');
});

test('detectIdiom: recognizes Hidden True Idioms cleanly', () => {
  const qb = detectIdiom([
    { verb: 'REND', noun: 'STONE', vector: 'TOUCH', marks: [] },
    { link: 'THEN', verb: 'PUSH', noun: 'FORCE', vector: 'TOUCH', marks: [] },
  ]);
  assert.equal(qb?.id, 'quarry_blast');

  const sc = detectIdiom([
    { verb: 'PULL', noun: 'VEIN', vector: 'FIELD', marks: ['DEEP'] },
    { link: 'AND', verb: 'WAKE', noun: 'STORM', vector: 'FIELD', marks: [] },
  ]);
  assert.equal(sc?.id, 'star_call');

  const nd = detectIdiom([
    { verb: 'BIND', noun: 'HOLLOW', vector: 'ANCHOR', marks: ['DEEP'] },
    { link: 'WHEN', verb: 'SEE', noun: 'DREAD', vector: 'RING', marks: [] },
  ]);
  assert.equal(nd?.id, 'nail_drive');

  assert.equal(choirStage(0).id, 'unheard');
  assert.equal(choirStage(950).id, 'eye_turns');
});

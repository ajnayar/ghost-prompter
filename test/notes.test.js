const test = require('node:test');
const assert = require('node:assert/strict');
const {
  DEFAULT_SCRIPT,
  parseSpeakerNotes,
  countSpokenWords,
  tokenizeLine,
  estimateDurationSeconds,
  formatDuration,
} = require('../lib/notes');

test('parseSpeakerNotes splits default script into 4 slide sections with spoken word counts', () => {
  const sections = parseSpeakerNotes(DEFAULT_SCRIPT);
  assert.equal(sections.length, 4);
  assert.equal(sections[0].title, 'Slide 1');
  assert.equal(sections[3].title, 'Slide 4');
  assert.ok(sections[0].wordCount > 20);
});

test('countSpokenWords excludes stage cue brackets like [PAUSE] and [CLICK]', () => {
  assert.equal(countSpokenWords('Hello world [PAUSE 2s] **today** [CLICK]'), 3);
});

test('tokenizeLine parses plain text, bold emphasis, and typed cue badges', () => {
  const tokens = tokenizeLine('Say **hello** [PAUSE 2s] then [CLICK] for [DEMO] and [SMILE]');
  assert.deepEqual(tokens, [
    { type: 'text', value: 'Say ' },
    { type: 'strong', value: 'hello' },
    { type: 'text', value: ' ' },
    { type: 'cue', value: 'PAUSE 2s', variant: 'pause' },
    { type: 'text', value: ' then ' },
    { type: 'cue', value: 'CLICK', variant: 'slide' },
    { type: 'text', value: ' for ' },
    { type: 'cue', value: 'DEMO', variant: 'action' },
    { type: 'text', value: ' and ' },
    { type: 'cue', value: 'SMILE', variant: 'info' },
  ]);
});

test('estimateDurationSeconds and formatDuration calculate accurate pacing', () => {
  assert.equal(estimateDurationSeconds(40, 40), 60);
  assert.equal(estimateDurationSeconds(140, 140), 60);
  assert.equal(estimateDurationSeconds(280, 140), 120);
  assert.equal(formatDuration(125), '02:05');
  assert.equal(formatDuration(0), '00:00');
});

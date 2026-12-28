/**
 * Pure speaker notes parsing utilities.
 * Splits detailed Markdown speaker notes into navigable slide sections,
 * extracts visual cue tags like [PAUSE], [CLICK], [SMILE], [DEMO],
 * and estimates speaking duration at a configurable WPM.
 */

const DEFAULT_SCRIPT = `## Slide 1
Good morning everyone, and thank you for joining today's walkthrough.

Before we jump into the architecture, let's walk through the main onboarding bottleneck our teams ran into over the last two quarters.

Keep the pacing steady here and point to the left side of the slide as we introduce the baseline numbers.

---

## Slide 2
Over the past two quarters, self-serve adoption grew 3.4x while onboarding support tickets dropped by 42%.

Three changes drove most of that improvement:
- Setup time dropped from 25 minutes to under 4 minutes
- Zero-config integrations connected directly to existing tools
- Regional reliability improvements cut transient errors across every region

---

## Slide 3
Now let's walk through the live product flow step by step.

Give the screen a moment to settle before clicking into the workspace setup view so everyone can follow along.

---

## Slide 4
To wrap up, v2.0 launches next month with zero migration downtime and backward-compatible APIs.

I'd love to open the floor for questions—feel free to unmute or drop them in the chat.`;

/**
 * Parse raw Markdown speaker notes into structured slide sections.
 * Sections are split by `## Heading` lines or `---` horizontal rules.
 */
function parseSpeakerNotes(rawText) {
  const text = (rawText || '').replace(/\r\n/g, '\n').trim();
  if (!text) {
    return [{ id: 'section-0', index: 0, title: 'Notes', lines: [], wordCount: 0 }];
  }

  const rawLines = text.split('\n');
  const sections = [];
  let current = null;

  const pushCurrent = () => {
    if (!current) return;
    // Trim leading/trailing blank lines inside section
    while (current.lines.length > 0 && current.lines[0].trim() === '') current.lines.shift();
    while (current.lines.length > 0 && current.lines[current.lines.length - 1].trim() === '') current.lines.pop();
    if (current.title || current.lines.length > 0) {
      current.wordCount = countSpokenWords(current.lines.join(' '));
      sections.push(current);
    }
  };

  for (const line of rawLines) {
    const headingMatch = line.match(/^\s*#{1,3}\s+(.+?)\s*$/);
    const dividerMatch = line.match(/^\s*---+\s*$/);

    if (headingMatch) {
      pushCurrent();
      current = {
        id: `section-${sections.length}`,
        index: sections.length,
        title: headingMatch[1].trim(),
        lines: [],
        wordCount: 0,
      };
    } else if (dividerMatch) {
      pushCurrent();
      current = null;
    } else {
      if (!current) {
        if (line.trim() === '') continue;
        current = {
          id: `section-${sections.length}`,
          index: sections.length,
          title: `Slide ${sections.length + 1}`,
          lines: [],
          wordCount: 0,
        };
      }
      current.lines.push(line);
    }
  }
  pushCurrent();

  if (sections.length === 0) {
    return [{ id: 'section-0', index: 0, title: 'Notes', lines: [], wordCount: 0 }];
  }

  return sections.map((sec, idx) => ({
    ...sec,
    id: `section-${idx}`,
    index: idx,
    title: sec.title || `Slide ${idx + 1}`,
  }));
}

/**
 * Count spoken words (ignoring bracketed cues like [PAUSE] or [CLICK]).
 */
function countSpokenWords(text) {
  if (!text) return 0;
  const cleaned = text
    .replace(/\[[^\]]+\]/g, ' ')
    .replace(/[*_`#>~-]/g, ' ')
    .trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

/**
 * Tokenize a single note line into plain text, **bold** emphasis, and [CUE] badges.
 * Produces structured tokens so the renderer can safely build DOM nodes without innerHTML XSS.
 */
function tokenizeLine(line) {
  const tokens = [];
  const pattern = /(\*\*[^*]+\*\*|\[[^\]]+\])/g;
  let lastIndex = 0;
  let match;

  while ((match = pattern.exec(line)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ type: 'text', value: line.slice(lastIndex, match.index) });
    }
    const raw = match[0];
    if (raw.startsWith('**') && raw.endsWith('**')) {
      tokens.push({ type: 'strong', value: raw.slice(2, -2) });
    } else if (raw.startsWith('[') && raw.endsWith(']')) {
      const label = raw.slice(1, -1).trim();
      const upper = label.toUpperCase();
      let variant = 'info';
      if (upper.includes('PAUSE') || upper.includes('BREATHE') || upper.includes('WAIT')) {
        variant = 'pause';
      } else if (upper.includes('CLICK') || upper.includes('SLIDE') || upper.includes('NEXT')) {
        variant = 'slide';
      } else if (upper.includes('DEMO') || upper.includes('ACTION') || upper.includes('SHOW')) {
        variant = 'action';
      }
      tokens.push({ type: 'cue', value: label, variant });
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < line.length) {
    tokens.push({ type: 'text', value: line.slice(lastIndex) });
  }
  return tokens;
}

/**
 * Estimate speaking time in seconds given word count and words per minute.
 */
function estimateDurationSeconds(wordCount, wpm = 140) {
  if (!wordCount || wordCount <= 0) return 0;
  const safeWpm = Math.max(40, Math.min(260, wpm || 140));
  return Math.round((wordCount / safeWpm) * 60);
}

function formatDuration(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

module.exports = {
  DEFAULT_SCRIPT,
  parseSpeakerNotes,
  countSpokenWords,
  tokenizeLine,
  estimateDurationSeconds,
  formatDuration,
};

import { barBeatToTick, tickToSeconds } from '../audio/midiParser';
import type {
  ChordMark,
  LyricLine,
  LyricToken,
  MidiNote,
  MidiTrack,
  ParsedSong,
} from '../types/music';

/**
 * Exact syllable-to-MIDI-note map for Underneath_the_Tree_C_Dur_Band.mid
 * Verified against 05_Gesang_Noten_und_Liedtext.pdf and MIDI Track 1 (Gesang).
 */

const CHORUS_BASE_SYLLABLES: string[] = [
  // Bars 5-6 (0..6)
  "You're", 'here', '—', 'where', 'you', 'should', 'be.',
  // Bars 7-8 (7..17)
  'Snow', 'is', 'fall-', '-ing', 'as', 'the', 'car-', '-ol-', '-ers', 'sing.', 'It',
  // Bars 9-10 (18..25)
  'just', 'was-', "-n't", 'the', 'same,', '—', '—', 'a-',
  // Bars 11-12 (26..33)
  '-lone', 'on', 'Christ-', '-mas', 'day.', '—', '—', '—',
  // Bars 13-14 (34..41)
  'Pres-', '-ents,', 'what', 'a', 'beau-', '-ti-', '-ful', 'sight.',
  // Bars 15-16 (42..52)
  "Don't", 'mean', 'a', 'thing', 'if', 'you', "ain't", 'hold-', '-ing', 'me', 'tight.',
  // Bars 17-18 (53..59)
  "You're", 'all', 'that', 'I', 'need', '—', '—',
  // Bars 19-20 (60..67)
  'un-', '-der-', '-neath', 'the', 'tree.', '—', '—', '—',
];

const VERSE_1_SYLLABLES: string[] = [
  // Bar 21 (0)
  '—',
  // Bar 22 (1..7)
  "I'm", 'gon-', '-na', 'hold', '—', '—', 'you',
  // Bar 23 (8..12)
  '—', '—', 'close.', '—', '—',
  // Bar 24 (13..14)
  '—', '',
  // Bar 25 (15..20)
  'Make', 'sure', 'that', 'you', 'know', '—',
  // Bar 26 (21..22)
  '—', '',
  // Bar 27 (23..27)
  'I', 'was', 'lost', 'be-', '-fore',
  // Bar 28 (28..31)
  '—', '—', '—', '—',
  // Bar 29 (32)
  'you.',
  // Bar 30 (33..39)
  'Christ-', '-mas', 'was', 'cold', '—', 'and', '—',
  // Bar 31 (40..44)
  '—', '—', 'gray.', '—', '—',
  // Bar 32 (45..46)
  '—', 'An-',
  // Bar 33 (47..52)
  '-oth-', '-er', 'hol-', '-i-', '-day', '—',
  // Bar 34 (53..54)
  '—', 'a-',
  // Bar 35 (55..59)
  '-lone', 'to', 'cel-', '-e-', '-brate.',
  // Bar 36 (60..64)
  '—', '—', '—', 'But', 'then,',
];

const VERSE_2_SYLLABLES: string[] = [
  // Bar 59 (0)
  '—',
  // Bar 60 (1..7)
  'what', 'I', 'was', 'look-', '-ing', '—', 'for.',
  // Bar 61 (8..12)
  '—', '—', '—', '—', '—',
  // Bar 62 (13..14)
  '—', 'A',
  // Bar 63 (15..20)
  'love', "that's", 'meant', 'for', 'me,', '—',
  // Bar 64 (21..22)
  '—', 'a',
  // Bar 65 (23..27)
  'heart', "that's", 'mine', 'com-', '-plete-',
  // Bar 66 (28..31)
  '—', '—', '—', '—',
  // Bar 67 (32)
  '-ly.',
  // Bar 68 (33..39)
  'Knocked', 'me', 'right', 'off', '—', 'my', '—',
  // Bar 69 (40..44)
  '—', '—', 'feet.', '—', '—',
  // Bar 70 (45..46)
  '—', 'And',
  // Bar 71 (47..52)
  'this', 'year', 'I', 'will', 'fall', '—',
  // Bar 72 (53..54)
  '—', 'with',
  // Bar 73 (55..59)
  'no', 'wor-', '-ries', 'at', 'all.',
  // Bar 74 (60..64)
  '—', '—', '—', "'Cause", 'you',
];

const PRE_CHORUS_1_SYLLABLES: string[] = [
  '—', 'one', 'day,', '—', '',
  'ev-', "-'ry-", '-thing', 'changed.', '—',
  "You're", 'all', 'I', 'need', '—', '—', '—',
  'un-', '-der-', '-neath', 'the', 'tree.', '—',
];

const PRE_CHORUS_2_SYLLABLES: string[] = [
  '—', 'are', 'near', '—', 'and',
  'ev-', "-'ry-", "-thing's", 'clear.', '—',
  "You're", 'all', 'I', 'need', '—', '—', '—',
  'un-', '-der-', '-neath', 'the', 'tree.', '—',
];

const BRIDGE_SYLLABLES: string[] = [
  '—', 'one', 'day,', '—',
  'ev-', "-'ry-", '-thing', 'changed.', '—',
  "You're", 'all', 'I', 'need', '—', '—', '—',
  'un-', '-der-', '-neath', 'the', 'tree.', '—', '—',
];

const OUTRO_SYLLABLES: string[] = [
  '—', '—', 'All', '—', '—',
  '—', '—', 'of', 'me.', '—',
  'un-', '-der-', '-neath', '—', '—', '—',
  'un-', '-der-', '-neath', '—', 'the', 'tree.', '—', '—',
];

const SECTION_HINTS: Record<string, { hint: string; dynamics: string }> = {
  Intro: { hint: '4 Takte Klavier-Intro — Takt 4 Band-Auftakt!', dynamics: 'mp → f' },
  'Chorus 1': { hint: 'Volle Band — klar & strahlend singen!', dynamics: 'f' },
  'Verse 1': { hint: 'Entspannter Groove — entspannt erzählen', dynamics: 'mf' },
  'Pre-Chorus 1': { hint: 'Steigerung auf „underneath the tree!“', dynamics: 'mf → f' },
  'Chorus 2': { hint: 'Volle Band — am Ende Auftakt „I found…“', dynamics: 'f' },
  'Verse 2': { hint: '2. Strophe — locker im Swing bleiben', dynamics: 'mf' },
  'Pre-Chorus 2': { hint: 'Steigerung zurück in Chorus 3!', dynamics: 'mf → f' },
  'Chorus 3': { hint: 'Refrain vor dem Instrumental-Solo', dynamics: 'f' },
  'Solo (Coda I)': { hint: '16 Takte Band-Solo — Einsatz Takt 112 Schlag 4: „And then…“', dynamics: 'f' },
  'Bridge (ruhig)': { hint: 'Gänsehaut-Moment! Ruhig starten → hoch & kraftvoll auf E5!', dynamics: 'mp → f' },
  'Chorus 4': { hint: 'Großes Finale! Am Ende Auftakt „tonight!“', dynamics: 'f' },
  'Outro (1. Durchgang)': { hint: '„All of me… underneath, underneath the tree“ (1/2)', dynamics: 'f' },
  'Outro (2. Durchgang)': { hint: '„All of me… underneath, underneath the tree“ (2/2)', dynamics: 'f' },
  'Schlussakkord (C)': { hint: '„…tree!“ gemeinsam 4 Schläge aushalten!', dynamics: 'f' },
};

// Chord progressions relative to section start (1-based bar offset, beat, symbol)
const CHORUS_CHORDS: [number, number, string][] = [
  [0, 1, 'C'],
  [2, 1, 'Em'],
  [4, 1, 'B♭'],
  [6, 1, 'Dm7'],
  [7, 1, 'Fm'],
  [7, 3, 'G7'],
  [8, 1, 'C'],
  [10, 1, 'Em'],
  [12, 1, 'B♭'],
  [14, 1, 'Dm7'],
  [15, 1, 'Fm'],
  [15, 3, 'G7'],
];

const VERSE_CHORDS: [number, number, string][] = [
  [0, 1, 'C'],
  [2, 1, 'Em'],
  [3, 4, 'E♭m'],
  [4, 1, 'Dm'],
  [6, 1, 'Fm'],
  [7, 1, 'G7sus'],
  [8, 1, 'C'],
  [10, 1, 'Em'],
  [11, 4, 'E♭m'],
  [12, 1, 'Dm'],
  [14, 1, 'Fm'],
  [15, 1, 'G7sus'],
  [15, 3, 'Em/G'],
];

const PRE_CHORUS_CHORDS: [number, number, string][] = [
  [0, 1, 'F♯m7♭5'],
  [1, 1, 'Fm'],
  [2, 1, 'C/E'],
  [2, 3, 'E/G♯'],
  [3, 1, 'Am'],
  [3, 3, 'C/E'],
  [4, 1, 'D7'],
  [5, 1, 'G5'],
];

const OUTRO_CHORDS: [number, number, string][] = [
  [0, 1, 'C'],
  [2, 1, 'Em'],
  [4, 1, 'B♭'],
  [6, 1, 'Dm7'],
  [7, 1, 'Fm'],
  [7, 3, 'G7'],
];

interface PhraseSpec {
  sectionName: string;
  startNoteIdx: number;
  endNoteIdx: number; // inclusive
  pickupFromPrevSection?: { sectionName: string; indices: number[] };
}

function buildLineFromNotes(
  id: string,
  sectionName: string,
  notes: MidiNote[]
): LyricLine | null {
  const tokens: LyricToken[] = [];
  for (const n of notes) {
    const raw = (n.lyric ?? '').trim();
    if (!raw || raw === '—') {
      // Extend previous token's end time across sustained/tied notes
      if (tokens.length > 0) {
        tokens[tokens.length - 1].endTime = Math.max(tokens[tokens.length - 1].endTime, n.endTime);
      }
      continue;
    }
    const clean = raw.replace(/^-/, '').replace(/-$/, '');
    const joinNext = raw.endsWith('-');
    tokens.push({
      text: clean,
      startTime: n.startTime,
      endTime: n.endTime,
      noteId: n.id,
      joinNext,
    });
  }
  if (tokens.length === 0) return null;

  let text = '';
  for (let i = 0; i < tokens.length; i++) {
    text += tokens[i].text;
    if (i < tokens.length - 1 && !tokens[i].joinNext) {
      text += ' ';
    }
  }

  return {
    id,
    sectionName,
    startTime: tokens[0].startTime,
    endTime: tokens[tokens.length - 1].endTime,
    text,
    tokens,
  };
}

export function enrichUnderneathTheTree(song: ParsedSong): ParsedSong {
  const tpqn = song.ticksPerQuarter;
  const vocalTrack = song.tracks[song.defaultVocalTrackIndex];

  // Friendly German display names for the 7 band tracks
  const friendlyNames: Record<string, string> = {
    'Gesang (Melodie - C-Dur)': 'Gesang (Melodie)',
    'Klavier - Rechte Hand (C-Dur)': 'Klavier (Rechte Hand)',
    'Klavier - Linke Hand (C-Dur)': 'Klavier (Linke Hand)',
    'Gitarre 1 - LEICHT (3 Finger, keine Achtel)': 'Gitarre 1 (Leicht)',
    'Gitarre 2 - Triad-Akkorde (D-G-B)': 'Gitarre 2 (Akkorde)',
    'E-Bass (C-Dur)': 'E-Bass',
    'Schlagzeug (Drums)': 'Schlagzeug (Drums)',
  };

  for (const t of song.tracks) {
    if (friendlyNames[t.name]) {
      t.displayName = friendlyNames[t.name];
    }
  }

  // Enrich sections with hints & dynamics
  for (const sec of song.sections) {
    const info = SECTION_HINTS[sec.name];
    if (info) {
      sec.hint = info.hint;
      sec.dynamics = info.dynamics;
    }
  }

  // Build chord marks aligned to exact bars
  const chords: ChordMark[] = [];
  const addChords = (baseBar: number, list: [number, number, string][]) => {
    for (const [offset, beat, symbol] of list) {
      const bar = baseBar + offset;
      const tick = barBeatToTick(bar, beat, tpqn, 4);
      chords.push({
        bar,
        beat,
        time: tickToSeconds(tick, song.tempos, tpqn),
        symbol,
      });
    }
  };

  addChords(1, [
    [0, 1, 'C'],
    [0, 3, 'Em6/B'],
    [1, 1, 'Am7'],
    [1, 3, 'C/G'],
    [2, 1, 'Fm'],
    [3, 1, 'G5'],
  ]);
  addChords(5, CHORUS_CHORDS);
  addChords(21, VERSE_CHORDS);
  addChords(37, PRE_CHORUS_CHORDS);
  addChords(43, CHORUS_CHORDS);
  addChords(59, VERSE_CHORDS);
  addChords(75, PRE_CHORUS_CHORDS);
  addChords(81, CHORUS_CHORDS);
  addChords(97, CHORUS_CHORDS);
  addChords(113, PRE_CHORUS_CHORDS);
  addChords(119, CHORUS_CHORDS);
  addChords(135, OUTRO_CHORDS);
  addChords(143, OUTRO_CHORDS);
  addChords(151, [[0, 1, 'C']]);

  song.chords = chords;

  if (!vocalTrack) return song;

  // Group vocal notes by section
  const secNotes = new Map<string, MidiNote[]>();
  for (const sec of song.sections) {
    const ns = vocalTrack.notes.filter((n) => n.startTick >= sec.startTick && n.startTick < sec.endTick);
    secNotes.set(sec.name, ns);
  }

  const assignSyllables = (sectionName: string, syllables: string[]) => {
    const ns = secNotes.get(sectionName);
    if (!ns) return;
    for (let i = 0; i < Math.min(ns.length, syllables.length); i++) {
      ns[i].lyric = syllables[i];
    }
  };

  assignSyllables('Chorus 1', [...CHORUS_BASE_SYLLABLES, 'To-', '-night,']);
  assignSyllables('Verse 1', VERSE_1_SYLLABLES);
  assignSyllables('Pre-Chorus 1', PRE_CHORUS_1_SYLLABLES);
  assignSyllables('Chorus 2', [...CHORUS_BASE_SYLLABLES, 'I', 'found']);
  assignSyllables('Verse 2', VERSE_2_SYLLABLES);
  assignSyllables('Pre-Chorus 2', PRE_CHORUS_2_SYLLABLES);
  assignSyllables('Chorus 3', CHORUS_BASE_SYLLABLES);
  assignSyllables('Solo (Coda I)', ['And', 'then']);
  assignSyllables('Bridge (ruhig)', BRIDGE_SYLLABLES);
  assignSyllables('Chorus 4', [...CHORUS_BASE_SYLLABLES, 'to-', '-night.']);
  assignSyllables('Outro (1. Durchgang)', OUTRO_SYLLABLES);
  assignSyllables('Outro (2. Durchgang)', OUTRO_SYLLABLES);
  assignSyllables('Schlussakkord (C)', ['tree!']);

  // Build synced Karaoke lyric lines
  const lines: LyricLine[] = [];

  const pushCue = (id: string, sectionName: string, startTime: number, endTime: number, text: string) => {
    lines.push({
      id,
      sectionName,
      startTime,
      endTime,
      text,
      tokens: [{ text, startTime, endTime }],
      isCue: true,
    });
  };

  const introSec = song.sections.find((s) => s.name === 'Intro');
  if (introSec) {
    pushCue('cue-intro', 'Intro', introSec.startTime, introSec.endTime - 0.1, '🎹 Klavier-Intro (4 Takte) — mach dich bereit!');
  }

  const addPhrases = (specs: PhraseSpec[]) => {
    for (const spec of specs) {
      const ns = secNotes.get(spec.sectionName) ?? [];
      const collected: MidiNote[] = [];
      if (spec.pickupFromPrevSection) {
        const prevNs = secNotes.get(spec.pickupFromPrevSection.sectionName) ?? [];
        for (const idx of spec.pickupFromPrevSection.indices) {
          if (prevNs[idx]) collected.push(prevNs[idx]);
        }
      }
      for (let i = spec.startNoteIdx; i <= spec.endNoteIdx; i++) {
        if (ns[i]) collected.push(ns[i]);
      }
      const line = buildLineFromNotes(`line-${lines.length}`, spec.sectionName, collected);
      if (line) lines.push(line);
    }
  };

  const chorusPhrases = (name: string): PhraseSpec[] => [
    { sectionName: name, startNoteIdx: 0, endNoteIdx: 6 }, // You're here where you should be.
    { sectionName: name, startNoteIdx: 7, endNoteIdx: 16 }, // Snow is falling as the carolers sing.
    { sectionName: name, startNoteIdx: 17, endNoteIdx: 33 }, // It just wasn't the same, alone on Christmas day.
    { sectionName: name, startNoteIdx: 34, endNoteIdx: 41 }, // Presents, what a beautiful sight.
    { sectionName: name, startNoteIdx: 42, endNoteIdx: 52 }, // Don't mean a thing if you ain't holding me tight.
    { sectionName: name, startNoteIdx: 53, endNoteIdx: 67 }, // You're all that I need underneath the tree.
  ];

  // Chorus 1
  addPhrases(chorusPhrases('Chorus 1'));

  // Verse 1
  addPhrases([
    {
      sectionName: 'Verse 1',
      startNoteIdx: 0,
      endNoteIdx: 13,
      pickupFromPrevSection: { sectionName: 'Chorus 1', indices: [68, 69] },
    }, // Tonight, I'm gonna hold you close.
    { sectionName: 'Verse 1', startNoteIdx: 15, endNoteIdx: 32 }, // Make sure that you know, I was lost before you.
    { sectionName: 'Verse 1', startNoteIdx: 33, endNoteIdx: 45 }, // Christmas was cold and gray.
    { sectionName: 'Verse 1', startNoteIdx: 46, endNoteIdx: 62 }, // Another holiday alone to celebrate.
  ]);

  // Pre-Chorus 1
  addPhrases([
    {
      sectionName: 'Pre-Chorus 1',
      startNoteIdx: 0,
      endNoteIdx: 9,
      pickupFromPrevSection: { sectionName: 'Verse 1', indices: [63, 64] },
    }, // But then, one day, ev'rything changed.
    { sectionName: 'Pre-Chorus 1', startNoteIdx: 10, endNoteIdx: 22 }, // You're all I need underneath the tree.
  ]);

  // Chorus 2
  addPhrases(chorusPhrases('Chorus 2'));

  // Verse 2
  addPhrases([
    {
      sectionName: 'Verse 2',
      startNoteIdx: 0,
      endNoteIdx: 13,
      pickupFromPrevSection: { sectionName: 'Chorus 2', indices: [68, 69] },
    }, // I found what I was looking for.
    { sectionName: 'Verse 2', startNoteIdx: 14, endNoteIdx: 32 }, // A love that's meant for me, a heart that's mine completely.
    { sectionName: 'Verse 2', startNoteIdx: 33, endNoteIdx: 45 }, // Knocked me right off my feet.
    { sectionName: 'Verse 2', startNoteIdx: 46, endNoteIdx: 62 }, // And this year I will fall with no worries at all.
  ]);

  // Pre-Chorus 2
  addPhrases([
    {
      sectionName: 'Pre-Chorus 2',
      startNoteIdx: 0,
      endNoteIdx: 9,
      pickupFromPrevSection: { sectionName: 'Verse 2', indices: [63, 64] },
    }, // 'Cause you are near, and ev'rything's clear.
    { sectionName: 'Pre-Chorus 2', startNoteIdx: 10, endNoteIdx: 22 }, // You're all I need underneath the tree.
  ]);

  // Chorus 3
  addPhrases(chorusPhrases('Chorus 3'));

  // Solo cue
  const soloSec = song.sections.find((s) => s.name === 'Solo (Coda I)');
  if (soloSec) {
    const soloNotes = secNotes.get('Solo (Coda I)') ?? [];
    const cueEnd = soloNotes[0] ? soloNotes[0].startTime - 0.15 : soloSec.endTime - 0.5;
    pushCue('cue-solo', 'Solo (Coda I)', soloSec.startTime, cueEnd, '🎷 Instrumental-Solo (16 Takte) — Einsatz: „And then…“');
  }

  // Bridge
  addPhrases([
    {
      sectionName: 'Bridge (ruhig)',
      startNoteIdx: 0,
      endNoteIdx: 8,
      pickupFromPrevSection: { sectionName: 'Solo (Coda I)', indices: [0, 1] },
    }, // And then one day, ev'rything changed.
    { sectionName: 'Bridge (ruhig)', startNoteIdx: 9, endNoteIdx: 22 }, // You're all I need underneath the tree!
  ]);

  // Chorus 4 (including "tonight." on final line)
  addPhrases([
    { sectionName: 'Chorus 4', startNoteIdx: 0, endNoteIdx: 6 },
    { sectionName: 'Chorus 4', startNoteIdx: 7, endNoteIdx: 16 },
    { sectionName: 'Chorus 4', startNoteIdx: 17, endNoteIdx: 33 },
    { sectionName: 'Chorus 4', startNoteIdx: 34, endNoteIdx: 41 },
    { sectionName: 'Chorus 4', startNoteIdx: 42, endNoteIdx: 52 },
    { sectionName: 'Chorus 4', startNoteIdx: 53, endNoteIdx: 69 }, // You're all that I need underneath the tree tonight.
  ]);

  // Outro 1 & 2
  addPhrases([
    { sectionName: 'Outro (1. Durchgang)', startNoteIdx: 0, endNoteIdx: 9 }, // All of me.
    { sectionName: 'Outro (1. Durchgang)', startNoteIdx: 10, endNoteIdx: 23 }, // underneath, underneath the tree.
    { sectionName: 'Outro (2. Durchgang)', startNoteIdx: 0, endNoteIdx: 9 }, // All of me.
    { sectionName: 'Outro (2. Durchgang)', startNoteIdx: 10, endNoteIdx: 23 }, // underneath, underneath the tree.
    { sectionName: 'Schlussakkord (C)', startNoteIdx: 0, endNoteIdx: 0 }, // tree!
  ]);

  lines.sort((a, b) => a.startTime - b.startTime);
  song.lyricLines = lines;

  // Annotate exact sheet-music TAB positions (matching MusicXML & PDFs) for Guitar 1, Guitar 2 Triads (D-G-B), and E-Bass
  annotateUnderneathTheTreeTabs(song);

  // Add the super-easy Melody Guitar arrangement from 01_Gitarre_1_ganz_einfach_TAB_und_Bausteine.pdf
  addSuperEasyMelodyGuitarTrack(song);

  return song;
}

const GUITAR_1_EXACT_TABS: Record<number, { string: number; fret: number }> = {
  55: { string: 3, fret: 0 }, // G3
  56: { string: 3, fret: 1 }, // Ab3
  57: { string: 3, fret: 2 }, // A3
  58: { string: 3, fret: 3 }, // Bb3
  59: { string: 2, fret: 0 }, // B3
  60: { string: 2, fret: 1 }, // C4
  62: { string: 2, fret: 3 }, // D4
  64: { string: 1, fret: 0 }, // E4
  65: { string: 1, fret: 1 }, // F4
  67: { string: 1, fret: 3 }, // G4
};

const GUITAR_2_DGB_TRIAD_TABS: Record<string, { string: number; fret: number }[]> = {
  '53,56,60': [{ string: 4, fret: 3 }, { string: 3, fret: 1 }, { string: 2, fret: 1 }], // Fm
  '55,59,62': [{ string: 4, fret: 5 }, { string: 3, fret: 4 }, { string: 2, fret: 3 }], // G
  '55,60,64': [{ string: 4, fret: 5 }, { string: 3, fret: 5 }, { string: 2, fret: 5 }], // C
  '55,59,64': [{ string: 4, fret: 5 }, { string: 3, fret: 4 }, { string: 2, fret: 5 }], // Em
  '53,58,62': [{ string: 4, fret: 3 }, { string: 3, fret: 3 }, { string: 2, fret: 3 }], // Bb
  '53,57,62': [{ string: 4, fret: 3 }, { string: 3, fret: 2 }, { string: 2, fret: 3 }], // Dm
  '54,58,63': [{ string: 4, fret: 4 }, { string: 3, fret: 3 }, { string: 2, fret: 4 }], // Ebm
  '54,57,60': [{ string: 4, fret: 4 }, { string: 3, fret: 2 }, { string: 2, fret: 1 }], // F#m7b5
  '56,59,64': [{ string: 4, fret: 6 }, { string: 3, fret: 4 }, { string: 2, fret: 5 }], // E
  '57,60,64': [{ string: 4, fret: 7 }, { string: 3, fret: 5 }, { string: 2, fret: 5 }], // Am
  '54,57,62': [{ string: 4, fret: 4 }, { string: 3, fret: 2 }, { string: 2, fret: 3 }], // D
};

const BASS_EXACT_TABS: Record<number, { string: number; fret: number }> = {
  28: { string: 4, fret: 0 }, // E1
  29: { string: 4, fret: 1 }, // F1
  30: { string: 4, fret: 2 }, // F#1
  31: { string: 4, fret: 3 }, // G1
  32: { string: 4, fret: 4 }, // Ab1
  33: { string: 3, fret: 0 }, // A1
  34: { string: 3, fret: 1 }, // Bb1
  36: { string: 3, fret: 3 }, // C2
  38: { string: 2, fret: 0 }, // D2
  39: { string: 2, fret: 1 }, // Eb2
  40: { string: 2, fret: 2 }, // E2
};

function annotateUnderneathTheTreeTabs(song: ParsedSong): void {
  for (const track of song.tracks) {
    const lower = track.name.toLowerCase();
    if (lower.includes('gitarre 1') && !lower.includes('ganz einfach')) {
      track.exclusiveGroup = 'guitar-1';
      for (const n of track.notes) {
        const pos = GUITAR_1_EXACT_TABS[n.pitch];
        if (pos) {
          n.string = pos.string;
          n.fret = pos.fret;
        }
      }
    } else if (lower.includes('gitarre 2') || lower.includes('triad')) {
      // Group simultaneous triad notes by startTick
      let i = 0;
      while (i < track.notes.length) {
        const group: MidiNote[] = [track.notes[i]];
        let j = i + 1;
        while (j < track.notes.length && Math.abs(track.notes[j].startTick - track.notes[i].startTick) <= 10) {
          group.push(track.notes[j]);
          j++;
        }
        group.sort((a, b) => a.pitch - b.pitch);
        const key = group.map((n) => n.pitch).join(',');
        const positions = GUITAR_2_DGB_TRIAD_TABS[key];
        if (positions && positions.length === group.length) {
          for (let k = 0; k < group.length; k++) {
            group[k].string = positions[k].string;
            group[k].fret = positions[k].fret;
          }
        }
        i = j;
      }
    } else if (track.category === 'bass') {
      for (const n of track.notes) {
        const pos = BASS_EXACT_TABS[n.pitch];
        if (pos) {
          n.string = pos.string;
          n.fret = pos.fret;
        }
      }
    }
  }
}

const SUPER_EASY_GUITAR_TRACK_NAME = 'Gitarre 1 - GANZ EINFACH (G/B-Saite, Ganze & Halbe)';

interface SuperEasyStep {
  barOffset: number; // 0-based offset within building block
  beat: number; // 1-based beat within 4/4 bar
  durationBeats: number; // 2 = half note, 4 = whole note
  stringNumber: number; // 2 = B string (open 59), 3 = G string (open 55)
  fret: number; // 0..3
}

// Exact building blocks from 01_Gitarre_1_ganz_einfach_TAB_und_Bausteine.pdf:
// Baustein A (8 bars, 12 notes): G2-G0 | G0 | G2-G0 | G0 | B3 | B3-B1 | B1 | G1-G0
const SUPER_EASY_BAUSTEIN_A: SuperEasyStep[] = [
  { barOffset: 0, beat: 1, durationBeats: 2, stringNumber: 3, fret: 2 }, // A3 (G-Saite Bund 2)
  { barOffset: 0, beat: 3, durationBeats: 2, stringNumber: 3, fret: 0 }, // G3 (G-Saite leer)
  { barOffset: 1, beat: 1, durationBeats: 4, stringNumber: 3, fret: 0 }, // G3
  { barOffset: 2, beat: 1, durationBeats: 2, stringNumber: 3, fret: 2 }, // A3
  { barOffset: 2, beat: 3, durationBeats: 2, stringNumber: 3, fret: 0 }, // G3
  { barOffset: 3, beat: 1, durationBeats: 4, stringNumber: 3, fret: 0 }, // G3
  { barOffset: 4, beat: 1, durationBeats: 4, stringNumber: 2, fret: 3 }, // D4 (B-Saite Bund 3)
  { barOffset: 5, beat: 1, durationBeats: 2, stringNumber: 2, fret: 3 }, // D4
  { barOffset: 5, beat: 3, durationBeats: 2, stringNumber: 2, fret: 1 }, // C4 (B-Saite Bund 1)
  { barOffset: 6, beat: 1, durationBeats: 4, stringNumber: 2, fret: 1 }, // C4
  { barOffset: 7, beat: 1, durationBeats: 2, stringNumber: 3, fret: 1 }, // Ab3 (G-Saite Bund 1)
  { barOffset: 7, beat: 3, durationBeats: 2, stringNumber: 3, fret: 0 }, // G3
];

// Baustein B (6 bars, 8 notes, Pre-Chorus 1, Pre-Chorus 2 & Bridge): G2 | G1 | G0-G1 | G2-G0 | G2 | G0
const SUPER_EASY_BAUSTEIN_B: SuperEasyStep[] = [
  { barOffset: 0, beat: 1, durationBeats: 4, stringNumber: 3, fret: 2 }, // A3
  { barOffset: 1, beat: 1, durationBeats: 4, stringNumber: 3, fret: 1 }, // Ab3
  { barOffset: 2, beat: 1, durationBeats: 2, stringNumber: 3, fret: 0 }, // G3
  { barOffset: 2, beat: 3, durationBeats: 2, stringNumber: 3, fret: 1 }, // Ab3
  { barOffset: 3, beat: 1, durationBeats: 2, stringNumber: 3, fret: 2 }, // A3
  { barOffset: 3, beat: 3, durationBeats: 2, stringNumber: 3, fret: 0 }, // G3
  { barOffset: 4, beat: 1, durationBeats: 4, stringNumber: 3, fret: 2 }, // A3
  { barOffset: 5, beat: 1, durationBeats: 4, stringNumber: 3, fret: 0 }, // G3
];

const GUITAR_OPEN_MIDI_BY_STRING: Record<number, number> = {
  1: 64, // e
  2: 59, // B
  3: 55, // G
  4: 50, // D
  5: 45, // A
  6: 40, // E
};

function addSuperEasyMelodyGuitarTrack(song: ParsedSong): void {
  if (song.tracks.some((t) => t.name === SUPER_EASY_GUITAR_TRACK_NAME)) return;

  const tpqn = song.ticksPerQuarter;
  const trackIndex = song.tracks.length;

  let maxNoteId = 0;
  for (const t of song.tracks) {
    for (const n of t.notes) {
      if (n.id > maxNoteId) maxNoteId = n.id;
    }
  }
  let nextId = maxNoteId + 1;

  const notes: MidiNote[] = [];

  const pushNote = (
    bar: number,
    beat: number,
    durationBeats: number,
    stringNumber: number,
    fret: number,
    fullSustain = false
  ) => {
    const startTick = barBeatToTick(bar, beat, tpqn, 4);
    const fillFactor = fullSustain ? 1.0 : durationBeats >= 4 ? 0.96 : 0.94;
    const endTick = startTick + Math.round(durationBeats * tpqn * fillFactor);
    const startTime = tickToSeconds(startTick, song.tempos, tpqn);
    const endTime = tickToSeconds(endTick, song.tempos, tpqn);
    const pitch = GUITAR_OPEN_MIDI_BY_STRING[stringNumber] + fret;

    notes.push({
      id: nextId++,
      trackIndex,
      channel: 7,
      pitch,
      velocity: 96,
      startTick,
      endTick,
      startTime,
      endTime,
      duration: Math.max(0.05, endTime - startTime),
      string: stringNumber,
      fret,
    });
  };

  const pushBlock = (startBar: number, steps: SuperEasyStep[]) => {
    for (const step of steps) {
      pushNote(startBar + step.barOffset, step.beat, step.durationBeats, step.stringNumber, step.fret);
    }
  };

  // Intro: Bars 1-3 Pause, Bar 4 G-Saite leer (Ganze Note)
  pushNote(4, 1, 4, 3, 0);

  // Refrain 1 (2x A: T.5, T.13) + Strophe 1 (2x A: T.21, T.29)
  pushBlock(5, SUPER_EASY_BAUSTEIN_A);
  pushBlock(13, SUPER_EASY_BAUSTEIN_A);
  pushBlock(21, SUPER_EASY_BAUSTEIN_A);
  pushBlock(29, SUPER_EASY_BAUSTEIN_A);

  // Pre-Chorus 1 (1x B: T.37)
  pushBlock(37, SUPER_EASY_BAUSTEIN_B);

  // Refrain 2 (2x A: T.43, T.51) + Strophe 2 (2x A: T.59, T.67)
  pushBlock(43, SUPER_EASY_BAUSTEIN_A);
  pushBlock(51, SUPER_EASY_BAUSTEIN_A);
  pushBlock(59, SUPER_EASY_BAUSTEIN_A);
  pushBlock(67, SUPER_EASY_BAUSTEIN_A);

  // Pre-Chorus 2 (1x B: T.75)
  pushBlock(75, SUPER_EASY_BAUSTEIN_B);

  // Refrain 3 (2x A: T.81, T.89) + Saxophon-Solo (2x A: T.97, T.105)
  pushBlock(81, SUPER_EASY_BAUSTEIN_A);
  pushBlock(89, SUPER_EASY_BAUSTEIN_A);
  pushBlock(97, SUPER_EASY_BAUSTEIN_A);
  pushBlock(105, SUPER_EASY_BAUSTEIN_A);

  // Bridge (1x B: T.113)
  pushBlock(113, SUPER_EASY_BAUSTEIN_B);

  // Refrain 4 (2x A: T.119, T.127) + Outro (2x A: T.135, T.143)
  pushBlock(119, SUPER_EASY_BAUSTEIN_A);
  pushBlock(127, SUPER_EASY_BAUSTEIN_A);
  pushBlock(135, SUPER_EASY_BAUSTEIN_A);
  pushBlock(143, SUPER_EASY_BAUSTEIN_A);

  // Schluss (T.151: B-Saite, 1. Bund – Ganze Note lang klingen lassen!)
  pushNote(151, 1, 4, 2, 1, true);

  let minPitch = 127;
  let maxPitch = 0;
  for (const n of notes) {
    if (n.pitch < minPitch) minPitch = n.pitch;
    if (n.pitch > maxPitch) maxPitch = n.pitch;
  }

  const superEasyTrack: MidiTrack = {
    index: trackIndex,
    name: SUPER_EASY_GUITAR_TRACK_NAME,
    displayName: 'Gitarre 1 (Ganz einfach)',
    channel: 7,
    program: 25,
    isDrum: false,
    category: 'guitar-acoustic',
    notes,
    minPitch,
    maxPitch,
    color: '#2dd4bf',
    defaultMuted: true,
    exclusiveGroup: 'guitar-1',
  };

  song.tracks.push(superEasyTrack);
}

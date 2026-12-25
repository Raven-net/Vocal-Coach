import { barBeatToTick, tickToSeconds } from '../audio/midiParser';
import type {
  ChordMark,
  LyricLine,
  LyricToken,
  MidiNote,
  ParsedSong,
} from '../types/music';

/**
 * Exact syllable map, synced Karaoke phrases, chord timeline, section hints,
 * and sheet-music TAB string assignments for Californication_Band.mid
 * (verified against Vocal.pdf, Rythm_Guitar.pdf, Solo_Guitar.pdf, Bass.pdf,
 * Synth.pdf, Drums.pdf, and Chords_Lyrics.pdf).
 */

const VOCAL_SYLLABLES: string[] = [
  "Psy-", "-chic", "spies", "from", "Chi-", "-na,", "try", "to", "steal", "your",
  "mind's", "e-", "-la-", "-tion", "And", "lit-", "-tle", "girls", "from", "Swe-",
  "-den,", "dreams", "of", "sil-", "-ver", "screen", "quo-", "-ta-", "-tion", "And",
  "if", "you", "want", "these", "kind", "of", "dreams,", "it's", "Ca-", "-li-",
  "-for-", "-ni-", "-ca-", "—", "-tion", "It's", "the", "edge", "of", "the",
  "world,", "and", "all", "of", "west-", "-ern", "ci-", "-vi-", "-li-", "-za-",
  "-tion", "The", "sun", "may", "rise", "in", "the", "East,", "at", "least",
  "it", "set-", "-tles", "in", "the", "fi-", "-nal", "lo-", "-ca-", "-tion",
  "It's", "un-", "-der-", "-stood", "that", "Hol-", "-ly-", "-wood", "sells", "Ca-",
  "-li-", "-for-", "-ni-", "-ca-", "—", "-tion", "Pay", "your", "sur-", "-geon",
  "ve-", "-ry", "well", "to", "break", "the", "spell", "of", "a-", "-ging",
  "Ce-", "-le-", "-bri-", "-ty", "skin,", "is", "this", "your", "chin,", "or",
  "is", "that", "war", "you're", "wa-", "-ging", "First", "born", "u-", "-ni-",
  "-co-", "-rn", "—", "Hard", "core", "soft", "po-", "-rn", "Dream", "of",
  "Ca-", "-li-", "-for-", "-ni-", "-ca-", "-tion", "Dream", "of", "Ca-", "-li-",
  "-for-", "-ni-", "-ca-", "-tion", "Dream", "of", "Ca-", "-li-", "-for-", "-ni-",
  "-ca-", "-tion", "Dream", "of", "Ca-", "-li-", "-for-", "-ni-", "-ca-", "-ti-",
  "-on", "Mar-", "-ry", "me", "girl,", "be", "my", "fai-", "-ry", "to",
  "the", "world,", "be", "my", "ve-", "-ry", "own", "con-", "-stel-", "-la-",
  "-tion", "A", "tee-", "-nage", "bride", "with", "a", "ba-", "-by", "in-",
  "-side,", "get-", "-ting", "high", "—", "on", "in-", "-for-", "-ma-", "-tion",
  "And", "buy", "me", "a", "star", "on", "the", "bou-", "-le-", "-vard,",
  "it's", "Ca-", "-li-", "-for-", "-ni-", "-ca-", "—", "-tion", "Space", "may",
  "be", "the", "fi-", "-nal", "fron-", "-tier,", "but", "it's", "made", "in",
  "—", "a", "Hol-", "-ly-", "-wood", "base-", "-ment", "Co-", "-bain,", "can",
  "you", "hear", "the", "sphe-", "-res,", "sing-", "-ing", "songs", "off", "sta-",
  "-tion", "to", "sta-", "-tion", "And", "Al-", "-de-", "-raan's", "not", "far",
  "a-", "-way,", "it's", "Ca-", "-li-", "-for-", "-ni-", "-ca-", "—", "-tion",
  "Born", "and", "raised", "by", "those", "who", "praise", "con-", "-trol", "of",
  "po-", "-pu-", "-la-", "-tion", "Ev-", "-e-", "-ry-", "-bo-", "-dy's", "been",
  "there", "and", "I", "don't", "—", "mean", "on", "va-", "-ca-", "-tion",
  "First", "born", "u-", "-ni-", "-co-", "-rn", "—", "Hard", "core", "soft",
  "po-", "-rn", "Dream", "of", "Ca-", "-li-", "-for-", "-ni-", "-ca-", "-tion",
  "Dream", "of", "Ca-", "-li-", "-for-", "-ni-", "-ca-", "-ti-", "-on", "Dream",
  "of", "Ca-", "-li-", "-for-", "-ni-", "-ca-", "-tion", "Dream", "of", "Ca-",
  "-li-", "-for-", "-ni-", "-ca-", "-ti-", "-on", "De-", "-struc-", "-tion", "leads",
  "to", "a", "ve-", "-ry", "rough", "road,", "but", "it", "al-", "-so",
  "breeds", "cre-", "-a-", "-tion", "And", "earth-", "-quakes", "are", "to", "a",
  "girl's", "gui-", "-tar,", "they're", "just", "a-", "-no-", "-ther", "good", "vi-",
  "-bra-", "—", "-tion", "And", "ti-", "-dal", "waves", "could-", "-n't", "save",
  "the", "world", "from", "Ca-", "-li-", "-for-", "-ni-", "-ca-", "—", "-tion",
  "Pay", "your", "sur-", "-geon", "ve-", "-ry", "well", "to", "break", "the",
  "spell", "of", "a-", "-ging", "Si-", "-cker", "than", "the", "rest,", "there",
  "is", "no", "test,", "but", "this", "is", "what", "you're", "cra-", "-ving",
  "First", "born", "u-", "-ni-", "-co-", "-rn", "—", "Hard", "core", "soft",
  "po-", "-rn", "Dream", "of", "Ca-", "-li-", "-for-", "-ni-", "-ca-", "-tion",
  "Dream", "of", "Ca-", "-li-", "-for-", "-ni-", "-ca-", "-ti-", "-on", "Dream",
  "of", "Ca-", "-li-", "-for-", "-ni-", "-ca-", "-tion", "Dream", "of", "Ca-",
  "-li-", "-for-", "-ni-", "-ca-", "-ti-", "-on",
];

const VOCAL_PHRASE_RANGES: [number, number][] = [
  [0,5], [6,13], [14,20], [21,28], [29,36], [37,44],
  [45,50], [51,60], [61,67], [68,79], [80,87], [88,95],
  [96,102], [103,109], [110,118], [119,125], [126,132], [133,137],
  [138,145], [146,153], [154,161], [162,170], [171,181], [182,190],
  [191,200], [201,209], [210,219], [220,227], [228,235], [236,246],
  [247,254], [255,263], [264,271], [272,279], [280,286], [287,293],
  [294,302], [303,309], [310,316], [317,321], [322,329], [330,338],
  [339,346], [347,355], [356,365], [366,373], [374,382], [383,392],
  [393,401], [402,409], [410,416], [417,423], [424,432], [433,439],
  [440,446], [447,451], [452,459], [460,468], [469,476], [477,485],
];

// Exact 1-based string index per sorted MIDI note (fret = pitch - openMidi[string])
const RHYTHM_GUITAR_STRINGS = [
  "5422653354226533542265335422653354226533542265335424653565354243215422653354226533542265335422653354",
  "2465356535424321543215432154321543215432154321543215432154321643216432164321643216432164321643216432",
  "1643216432164321543215432154321543215432154321543215432154321643216432164321643216432164321643216432",
  "1643216432164321543215432154321543215432154321543216432164321643216432164321643216432164321643216432",
  "1543215432154321543215432154321543216432164321643216432164321643216432164321643216432154321543215432",
  "1543215432154321543216432164321643216432164321643216432164321643216432154321543215432154321543215432",
  "1543216432164321643216432164321643216432164321643216432154321543215432154321654321654321654321654321",
  "4321432143214321543215432154321543215432154321543215432154321543216543216543214321432143214321432143",
  "2143214321543215432154321543216543216543216543216543214321432143214321543215432154321543215432154321",
  "5432154321543215432165432165432143215422653354226533542265335422653354246535653542432154226533542265",
  "3354226533542265335424653565354321321321321543215432154321543215432154321543215432154321643216432164",
  "3216432164321643216432164321643216432164321543215432154321543215432154321543215432154321643216432164",
  "3216432164321643216432164321643216432164321543215432154321543215432154321543216432164321643216432164",
  "3216432164321643216432164321543215432154321543215432154321543216432164321643216432164321643216432164",
  "3216432164321543215432154321543215432154321543216432164321643216432164321643216432164321643216432154",
  "3215432154321543215432154321543216432164321643216432164321643216432164321643216432154321543215432154",
  "3216543216543216543216543214321432143214321543215432154321543215432154321543215432154321543216543216",
  "5432143214321432143214321432143214321543215432154321543216543216543216543216543214321432143214321543",
  "2154321543215432154321543215432154321543215432165432165432143216543216543216543214321432143216543216",
  "5432165432143214321432154321543214321432165432654325432543265432165432165432143214321432165432165432",
  "1654321432143214321543215432143214321654326543254325432543215432143214321654326543254325432543215432",
  "1432143216543265432543254325422653354226533542265335422653354246535653543213215432154321543215432154",
  "3215432154321543215432164321643216432164321643216432164321643216432164321643215432154321543215432154",
  "3215432154321543215432164321643216432164321643216432164321643216432164321643215432154321543215432154",
  "3215432154321643216432164321643216432164321643216432164321643215432154321543215432154321543215432164",
  "3216432164321643216432164321643216432164321643215432154321543215432154321543215432164321643216432164",
  "3216432164321643216432164321643215432154321543215432154321543215432164321643216432164321643216432164",
  "3216432164321643215432154321543215432165432165432165432165432143214321432143215432154321543215432154",
  "3215432154321543215432154321654321654321432143214321432143214321432143215432154321543215432165432165",
  "43216543216543214321432143214321543215432154321543215432154321543215432154321543216543216543214321",
].join('');

const SOLO_GUITAR_STRINGS = "21333213333333344443333421112111111112122222222222111212221112";

const BASS_STRINGS = [
  "2211111233112221111123311122111112331122211111233111221111123311222111112331113334444443322111112331",
  "1222111112331112211111233112221111123311133344444433222222222233333311222222222223333311111222222222",
  "2333333112222222222233333311222222222223333311132222222222333333333333443333444334233333333333344334",
  "4443343332211111233112221111123311122111112331122211111233111334444433221111123311222111112331112211",
  "1112331122211111233111333444444332222222222333333112222222222233333311222222222223333331122222222222",
  "3333311122222222223333331122222222222333333333333443333444334233331213334433444433433331313113333333",
  "3131311333333443233212432343431313113333333313131133333344323321243234344323321243234344323321243234",
  "3422111112331122211111233111221111123311222111112331113344444433332222222222333333112222222222233333",
  "3333222222222233333311222222222223333331122222222222333331111122222222222333333333333443333444334233",
  "3312133344334444334333",
].join('');

const GUITAR_OPEN_MIDI: Record<number, number> = {
  1: 64, // e
  2: 59, // B
  3: 55, // G
  4: 50, // D
  5: 45, // A
  6: 40, // E
};

const BASS_OPEN_MIDI: Record<number, number> = {
  1: 43, // G
  2: 38, // D
  3: 33, // A
  4: 28, // E
};

const SECTION_HINTS: Record<string, { hint: string; dynamics: string }> = {
  Intro: { hint: '8 Takte Arpeggio-Intro (Am – Fmaj7/C) — Drums & Synth ab Takt 5', dynamics: 'mp → mf' },
  'Verse 1': { hint: 'Ruhig & entspannt erzählen („Psychic spies from China…“)', dynamics: 'mf' },
  'Bridge 1': { hint: "4 Takte Instrumental-Bridge mit Synth — Takt 18 Auftakt „It's the…“", dynamics: 'mf' },
  'Verse 2': { hint: 'Locker im Groove bleiben („…edge of the world…“)', dynamics: 'mf' },
  'Bridge 2': { hint: 'Gitarren-Strumming & treibender Bass setzen ein!', dynamics: 'mf → f' },
  'Pre-Chorus 1': { hint: 'Steigerung: „Pay your surgeon very well… First born unicorn!“', dynamics: 'f' },
  'Chorus 1': { hint: 'Volle Band & offene Akkorde — „Dream of Californication!“', dynamics: 'f' },
  'Interlude 1': { hint: '4 Takte ruhiges Arpeggio & Synth-Swells', dynamics: 'mp' },
  'Verse 3': { hint: '3. Strophe („Marry me girl…“) — klar & rhythmisch', dynamics: 'mf' },
  'Interlude 2': { hint: '4 Takte Instrumental-Zwischenspiel mit Synth', dynamics: 'mp' },
  'Verse 4': { hint: '4. Strophe („Space may be the final frontier…“)', dynamics: 'mf' },
  'Bridge 3': { hint: '4 Takte Strumming-Bridge — Energie aufbauen!', dynamics: 'mf → f' },
  'Pre-Chorus 2': { hint: '„Born and raised…“ — Bass-Oktavslide am Ende!', dynamics: 'f' },
  'Chorus 2': { hint: 'Refrain vor dem großen Gitarren-Solo', dynamics: 'f' },
  Solo: { hint: '16 Takte Gitarren-Solo in fis-Moll (F♯m – Dmaj7 – Bm – D – A – E)', dynamics: 'f' },
  'Interlude 3': { hint: '4 Takte leises Arpeggio — Drums kommen Takt 104 Schlag 4 zurück!', dynamics: 'mp' },
  'Verse 5': { hint: 'Letzte Strophe („Destruction leads to a very rough road…“)', dynamics: 'mf' },
  'Bridge 4': { hint: '4 Takte Strumming-Bridge mit Bass-Walkdown', dynamics: 'mf → f' },
  'Pre-Chorus 3': { hint: '„Pay your surgeon… Sicker than the rest…“ — Finale vorbereiten!', dynamics: 'f' },
  'Outro-Chorus': { hint: 'Großer Schluss-Refrain mit Synth-Melodie — Dm am Ende ausklingen lassen!', dynamics: 'ff' },
};

const AM_FMAJ7_4BAR: [number, number, string][] = [
  [0, 1, 'Am'],
  [1, 1, 'Fmaj7/C'],
  [2, 1, 'Am'],
  [3, 1, 'Fmaj7/C'],
];

const VERSE_CHORDS: [number, number, string][] = [
  [0, 1, 'Am'],
  [1, 1, 'Fmaj7/C'],
  [2, 1, 'Am'],
  [3, 1, 'Fmaj7/C'],
  [4, 1, 'C'],
  [4, 3, 'G7'],
  [5, 1, 'Fmaj7/C'],
  [5, 3, 'Dm'],
];

const CHORUS_CHORDS: [number, number, string][] = [
  [0, 1, 'C'],
  [0, 3, 'G7'],
  [1, 1, 'Dm'],
  [1, 3, 'Am'],
  [2, 1, 'C'],
  [2, 3, 'G7'],
  [3, 1, 'Dm'],
  [4, 1, 'C'],
  [4, 3, 'G7'],
  [5, 1, 'Dm'],
  [5, 3, 'Am'],
  [6, 1, 'C'],
  [6, 3, 'G7'],
  [7, 1, 'Dm'],
];

const SOLO_CHORDS: [number, number, string][] = [
  [0, 1, 'F♯m'],
  [1, 1, 'Dmaj7'],
  [2, 1, 'F♯m'],
  [3, 1, 'Dmaj7'],
  [4, 1, 'Bm'],
  [4, 3, 'D'],
  [5, 1, 'A'],
  [5, 3, 'E'],
  [6, 1, 'F♯m'],
  [7, 1, 'Dmaj7'],
  [8, 1, 'F♯m'],
  [9, 1, 'Dmaj7'],
  [10, 1, 'Bm'],
  [10, 3, 'D'],
  [11, 1, 'A'],
  [11, 3, 'E'],
  [12, 1, 'Bm'],
  [12, 3, 'D'],
  [13, 1, 'A'],
  [13, 3, 'E'],
  [14, 1, 'Bm'],
  [14, 3, 'D'],
  [15, 1, 'A'],
  [15, 3, 'E'],
];

function buildLineFromNotes(
  id: string,
  sectionName: string | undefined,
  notes: MidiNote[]
): LyricLine | null {
  const tokens: LyricToken[] = [];
  for (const n of notes) {
    const raw = (n.lyric ?? '').trim();
    if (!raw || raw === '—') {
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

function applyStringMap(
  notes: MidiNote[],
  stringDigits: string,
  openMidiMap: Record<number, number>
): void {
  if (notes.length !== stringDigits.length) return;
  for (let i = 0; i < notes.length; i++) {
    const strNum = Number(stringDigits[i]);
    const openMidi = openMidiMap[strNum];
    if (openMidi === undefined) continue;
    const fret = notes[i].pitch - openMidi;
    if (fret >= 0 && fret <= 20) {
      notes[i].string = strNum;
      notes[i].fret = fret;
    }
  }
}

export function enrichCalifornication(song: ParsedSong): ParsedSong {
  const tpqn = song.ticksPerQuarter;

  // Friendly German display names & distinct mixer colors for all 6 tracks
  for (const t of song.tracks) {
    const lower = t.name.toLowerCase();
    if (t.category === 'vocal') {
      t.displayName = 'Gesang (Melodie)';
      t.color = '#34d399';
    } else if (lower.includes('rhythmus') || lower.includes('rhythm')) {
      t.displayName = 'Rhythmus-Gitarre';
      t.color = '#f59e0b';
      applyStringMap(t.notes, RHYTHM_GUITAR_STRINGS, GUITAR_OPEN_MIDI);
    } else if (lower.includes('solo')) {
      t.displayName = 'Solo-Gitarre';
      t.color = '#ec4899';
      applyStringMap(t.notes, SOLO_GUITAR_STRINGS, GUITAR_OPEN_MIDI);
    } else if (t.category === 'bass') {
      t.displayName = 'E-Bass';
      t.color = '#a855f7';
      applyStringMap(t.notes, BASS_STRINGS, BASS_OPEN_MIDI);
    } else if (t.category === 'synth') {
      t.displayName = 'Synth';
      t.color = '#22d3ee';
    } else if (t.isDrum) {
      t.displayName = 'Schlagzeug (Drums)';
      t.color = '#f97316';
    }
  }

  // Ensure defaultGuitarTrackIndex points to Rhythmus-Gitarre
  const rhythmIdx = song.tracks.findIndex(
    (t) => !t.isDrum && t.displayName === 'Rhythmus-Gitarre'
  );
  if (rhythmIdx !== -1) {
    song.defaultGuitarTrackIndex = rhythmIdx;
  }

  // Enrich sections with hints & dynamics
  for (const sec of song.sections) {
    const info = SECTION_HINTS[sec.name];
    if (info) {
      sec.hint = info.hint;
      sec.dynamics = info.dynamics;
    }
  }

  // Build exact chord marks aligned to all 130 bars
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

  addChords(1, AM_FMAJ7_4BAR);
  addChords(5, AM_FMAJ7_4BAR);
  addChords(9, VERSE_CHORDS);
  addChords(15, AM_FMAJ7_4BAR);
  addChords(19, VERSE_CHORDS);
  addChords(25, AM_FMAJ7_4BAR);
  addChords(29, AM_FMAJ7_4BAR);
  addChords(33, AM_FMAJ7_4BAR);
  addChords(37, CHORUS_CHORDS);
  addChords(45, AM_FMAJ7_4BAR);
  addChords(49, VERSE_CHORDS);
  addChords(55, AM_FMAJ7_4BAR);
  addChords(59, VERSE_CHORDS);
  addChords(65, AM_FMAJ7_4BAR);
  addChords(69, AM_FMAJ7_4BAR);
  addChords(73, AM_FMAJ7_4BAR);
  addChords(77, CHORUS_CHORDS);
  addChords(85, SOLO_CHORDS);
  addChords(101, AM_FMAJ7_4BAR);
  addChords(105, VERSE_CHORDS);
  addChords(111, AM_FMAJ7_4BAR);
  addChords(115, AM_FMAJ7_4BAR);
  addChords(119, AM_FMAJ7_4BAR);
  addChords(123, CHORUS_CHORDS);
  song.chords = chords;

  // Map exact syllables & build synced Karaoke lines + instrumental cues
  const vocalTrack = song.tracks[song.defaultVocalTrackIndex];
  if (!vocalTrack) return song;

  for (let i = 0; i < Math.min(vocalTrack.notes.length, VOCAL_SYLLABLES.length); i++) {
    vocalTrack.notes[i].lyric = VOCAL_SYLLABLES[i];
  }

  const lines: LyricLine[] = [];
  const findSectionName = (time: number): string | undefined => {
    for (let i = song.sections.length - 1; i >= 0; i--) {
      if (time >= song.sections[i].startTime - 0.05) return song.sections[i].name;
    }
    return song.sections[0]?.name;
  };

  for (let p = 0; p < VOCAL_PHRASE_RANGES.length; p++) {
    const [startIdx, endIdx] = VOCAL_PHRASE_RANGES[p];
    const slice = vocalTrack.notes.slice(startIdx, endIdx + 1);
    if (slice.length === 0) continue;
    const line = buildLineFromNotes(
      `cal-line-${p}`,
      findSectionName(slice[0].startTime),
      slice
    );
    if (line) lines.push(line);
  }

  const pushCue = (
    id: string,
    sectionName: string,
    startBar: number,
    endBar: number,
    text: string,
    startBeat = 1,
    endBeat = 4.6
  ) => {
    const startTick = barBeatToTick(startBar, startBeat, tpqn, 4);
    const endTick = barBeatToTick(endBar, endBeat, tpqn, 4);
    const startTime = tickToSeconds(startTick, song.tempos, tpqn);
    const endTime = tickToSeconds(endTick, song.tempos, tpqn);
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

  pushCue('cal-cue-intro', 'Intro', 1, 8, '🎸 Gitarren- & Bass-Intro (8 Takte) — Einsatz Takt 9!');
  pushCue(
    'cal-cue-bridge1',
    'Bridge 1',
    15,
    18,
    "🎸 Instrumental-Bridge (4 Takte) — Einsatz Takt 18: „It's the…“",
    2.2,
    3.6
  );
  pushCue('cal-cue-bridge2', 'Bridge 2', 25, 28, '🎸 Gitarren-Strumming setzt ein (4 Takte) — mach dich bereit!');
  pushCue('cal-cue-int1', 'Interlude 1', 45, 48, '🎸 Interlude (4 Takte) — ruhiges Arpeggio & Synth');
  pushCue(
    'cal-cue-int2',
    'Interlude 2',
    55,
    58,
    '🎸 Interlude (4 Takte) — Einsatz Takt 59: „Space may be…“',
    2.2,
    4.6
  );
  pushCue('cal-cue-bridge3', 'Bridge 3', 65, 68, '🎸 Strumming-Bridge (4 Takte) — Einsatz Takt 69!', 2.2, 4.6);
  pushCue('cal-cue-solo', 'Solo', 85, 100, '🎸 Gitarren-Solo in fis-Moll (16 Takte) — genieß das Solo!');
  pushCue('cal-cue-int3', 'Interlude 3', 101, 104, '🎸 Interlude (4 Takte) — Einsatz Takt 105: „Destruction leads…“');
  pushCue(
    'cal-cue-bridge4',
    'Bridge 4',
    111,
    114,
    '🎸 Strumming-Bridge (4 Takte) — letzter Pre-Chorus kommt!',
    2.2,
    4.6
  );

  lines.sort((a, b) => a.startTime - b.startTime);
  song.lyricLines = lines;

  return song;
}

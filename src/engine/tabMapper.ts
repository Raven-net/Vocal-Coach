import {
  BASS_STANDARD_STRINGS,
  GUITAR_STANDARD_STRINGS,
  type ChordMark,
  type MidiNote,
  type StringConfig,
  type TabChordGroup,
  type TabNote,
} from '../types/music';

export interface MappedTabTrack {
  strings: StringConfig[];
  tabNotes: TabNote[];
  groups: TabChordGroup[];
}

const MAX_FRET = 20;
const CHORD_CLUSTER_SEC = 0.028;

const PITCH_CLASS_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

export function getInstrumentStrings(mode: 'guitar' | 'bass'): StringConfig[] {
  return mode === 'bass' ? BASS_STANDARD_STRINGS : GUITAR_STANDARD_STRINGS;
}

/**
 * Clamp a MIDI pitch into the playable range of the given string tuning by folding octaves.
 */
export function clampPitchToInstrument(
  midi: number,
  strings: StringConfig[],
  maxFret = MAX_FRET
): number {
  const minMidi = strings[strings.length - 1].openMidi;
  const maxMidi = strings[0].openMidi + maxFret;
  let p = Math.round(midi);
  while (p < minMidi) p += 12;
  while (p > maxMidi) p -= 12;
  return Math.max(minMidi, Math.min(maxMidi, p));
}

/**
 * Find the most natural (stringNumber, fret) for a single live-played MIDI note.
 * If a preferred string can play this pitch cleanly within frets 0..20, prioritize proximity to it.
 */
export function findBestLiveFretPosition(
  midi: number,
  strings: StringConfig[],
  preferredString?: number,
  preferredFret?: number
): { stringNumber: number; fret: number } | null {
  const rounded = Math.round(midi);
  let best: { stringNumber: number; fret: number; cost: number } | null = null;

  for (const s of strings) {
    const fret = rounded - s.openMidi;
    if (fret < 0 || fret > MAX_FRET + 2) continue;

    let cost = fret * 0.55;
    if (fret === 0) cost -= 0.4;
    if (preferredString !== undefined) {
      if (s.stringNumber === preferredString) {
        cost -= 3.5;
      } else {
        cost += Math.abs(s.stringNumber - preferredString) * 0.7;
      }
    }
    if (preferredFret !== undefined) {
      cost += Math.abs(fret - preferredFret) * 0.65;
    }

    if (!best || cost < best.cost) {
      best = { stringNumber: s.stringNumber, fret, cost };
    }
  }

  return best ? { stringNumber: best.stringNumber, fret: best.fret } : null;
}

/**
 * Infer a readable chord name from 2+ simultaneous MIDI pitches when no ChordMark exists.
 */
export function inferChordLabel(pitches: number[]): string | undefined {
  const pcs = [...new Set(pitches.map((p) => ((p % 12) + 12) % 12))];
  if (pcs.length < 2) return undefined;

  if (pcs.length === 2) {
    for (const root of pcs) {
      const other = (pcs.find((x) => x !== root)! - root + 12) % 12;
      if (other === 7) return `${PITCH_CLASS_NAMES[root]}5`;
    }
    return undefined;
  }

  const patterns: { intervals: number[]; suffix: string }[] = [
    { intervals: [0, 4, 7], suffix: '' },
    { intervals: [0, 3, 7], suffix: 'm' },
    { intervals: [0, 3, 6], suffix: 'dim' },
    { intervals: [0, 4, 8], suffix: 'aug' },
    { intervals: [0, 5, 7], suffix: 'sus4' },
    { intervals: [0, 2, 7], suffix: 'sus2' },
  ];

  for (const root of pcs) {
    const rel = new Set(pcs.map((pc) => (pc - root + 12) % 12));
    for (const pat of patterns) {
      if (pat.intervals.every((iv) => rel.has(iv))) {
        return `${PITCH_CLASS_NAMES[root]}${pat.suffix}`;
      }
    }
  }
  return undefined;
}

interface CandidateAssignment {
  positions: { stringNumber: number; fret: number }[];
  staticCost: number;
  handFret: number; // average non-zero fret (or 0 if all open)
  avgString: number;
  stringSetKey: string;
}

function generateGroupCandidates(
  pitches: number[],
  strings: StringConfig[]
): CandidateAssignment[] {
  const results: CandidateAssignment[] = [];

  // Possible (string, fret) options per pitch
  const perNoteOpts: { stringNumber: number; fret: number }[][] = pitches.map((p) => {
    const opts: { stringNumber: number; fret: number }[] = [];
    for (const s of strings) {
      const fret = p - s.openMidi;
      if (fret >= 0 && fret <= MAX_FRET) {
        opts.push({ stringNumber: s.stringNumber, fret });
      }
    }
    return opts;
  });

  const usedStrings = new Set<number>();
  const current: { stringNumber: number; fret: number }[] = [];

  const backtrack = (idx: number, minNonZero: number, maxNonZero: number) => {
    if (idx === pitches.length) {
      const span = maxNonZero >= minNonZero ? maxNonZero - minNonZero : 0;
      const nonZeroFrets = current.filter((c) => c.fret > 0).map((c) => c.fret);
      const handFret =
        nonZeroFrets.length > 0
          ? nonZeroFrets.reduce((a, b) => a + b, 0) / nonZeroFrets.length
          : 0;
      const avgString = current.reduce((a, b) => a + b.stringNumber, 0) / current.length;

      // Check string adjacency for chords (strongly prefer contiguous string sets like D-G-B)
      const sortedStrs = current.map((c) => c.stringNumber).sort((a, b) => a - b);
      let stringGaps = 0;
      for (let i = 1; i < sortedStrs.length; i++) {
        stringGaps += Math.max(0, sortedStrs[i] - sortedStrs[i - 1] - 1);
      }

      // Open string bonus for single notes, gentle low-position preference
      let staticCost = handFret * 0.48 + span * 1.45 + stringGaps * 2.6;
      if (current.length === 1) {
        if (current[0].fret === 0) staticCost -= 0.7;
        // Slight penalty for very high frets on thick strings
        if (current[0].fret > 7) staticCost += (current[0].fret - 7) * 0.35;
      } else {
        // Penalize mixing open string with high fretted notes (> fret 4) in a chord
        const hasOpen = current.some((c) => c.fret === 0);
        if (hasOpen && maxNonZero > 4) staticCost += 3.0;
      }

      results.push({
        positions: current.map((c) => ({ ...c })),
        staticCost,
        handFret,
        avgString,
        stringSetKey: sortedStrs.join('-'),
      });
      return;
    }

    const opts = perNoteOpts[idx];
    for (const opt of opts) {
      if (usedStrings.has(opt.stringNumber)) continue;
      const nextMin = opt.fret > 0 ? Math.min(minNonZero, opt.fret) : minNonZero;
      const nextMax = opt.fret > 0 ? Math.max(maxNonZero, opt.fret) : maxNonZero;
      // Enforce human left-hand span (<= 4 frets for chords)
      if (pitches.length > 1 && nextMax >= nextMin && nextMax - nextMin > 4) continue;

      usedStrings.add(opt.stringNumber);
      current.push(opt);
      backtrack(idx + 1, nextMin, nextMax);
      current.pop();
      usedStrings.delete(opt.stringNumber);
    }
  };

  backtrack(0, Infinity, -Infinity);

  // If strict chord span <= 4 found nothing (rare wide piano chord), relax span once
  if (results.length === 0 && pitches.length > 1) {
    const fallback: { stringNumber: number; fret: number }[] = [];
    const used = new Set<number>();
    for (const opts of perNoteOpts) {
      const pick = opts.find((o) => !used.has(o.stringNumber)) ?? opts[0];
      if (pick) {
        used.add(pick.stringNumber);
        fallback.push(pick);
      }
    }
    if (fallback.length === pitches.length) {
      const avgF = fallback.reduce((a, b) => a + b.fret, 0) / fallback.length;
      const avgS = fallback.reduce((a, b) => a + b.stringNumber, 0) / fallback.length;
      results.push({
        positions: fallback,
        staticCost: avgF * 0.6 + 8,
        handFret: avgF,
        avgString: avgS,
        stringSetKey: fallback
          .map((c) => c.stringNumber)
          .sort((a, b) => a - b)
          .join('-'),
      });
    }
  }

  results.sort((a, b) => a.staticCost - b.staticCost);
  return results.slice(0, 14);
}

function findChordMarkAt(time: number, chords?: ChordMark[]): string | undefined {
  if (!chords || chords.length === 0) return undefined;
  let best: ChordMark | undefined;
  for (let i = 0; i < chords.length; i++) {
    const c = chords[i];
    if (c.time <= time + 0.14) {
      best = c;
    } else {
      break;
    }
  }
  return best?.symbol;
}

/**
 * Convert a MIDI track's notes into an ergonomic, playable Guitar (6-string) or Bass (4-string)
 * Tablature sequence using explicit TAB annotations when available (transpose === 0) and
 * Viterbi dynamic programming otherwise.
 */
export function mapNotesToTab(
  notes: MidiNote[],
  mode: 'guitar' | 'bass',
  transpose = 0,
  chords?: ChordMark[]
): MappedTabTrack {
  const strings = getInstrumentStrings(mode);
  if (notes.length === 0) {
    return { strings, tabNotes: [], groups: [] };
  }

  const sorted = [...notes].sort((a, b) => a.startTime - b.startTime || a.pitch - b.pitch);

  // 1. Cluster simultaneous notes into chord groups
  const rawGroups: MidiNote[][] = [];
  for (const n of sorted) {
    const last = rawGroups[rawGroups.length - 1];
    if (last && Math.abs(n.startTime - last[0].startTime) <= CHORD_CLUSTER_SEC) {
      last.push(n);
    } else {
      rawGroups.push([n]);
    }
  }

  // 2. Prepare each group: transpose + clamp pitches + cap polyphony to string count
  interface PreparedGroup {
    notes: MidiNote[];
    effectivePitches: number[];
    candidates: CandidateAssignment[];
    startTime: number;
  }

  const prepared: PreparedGroup[] = [];

  for (const rg of rawGroups) {
    // Deduplicate pitches within the same simultaneous onset
    const seenPitch = new Set<number>();
    const deduped: { note: MidiNote; effPitch: number }[] = [];
    for (const n of rg) {
      const effPitch = clampPitchToInstrument(n.pitch + transpose, strings);
      if (seenPitch.has(effPitch)) continue;
      seenPitch.add(effPitch);
      deduped.push({ note: n, effPitch });
    }
    deduped.sort((a, b) => a.effPitch - b.effPitch);

    // For bass, keep lowest root note if someone selects a polyphonic track (like piano)
    const maxVoices = mode === 'bass' ? 1 : strings.length;
    const trimmed = deduped.slice(0, maxVoices);

    const groupNotes = trimmed.map((x) => x.note);
    const effectivePitches = trimmed.map((x) => x.effPitch);

    // Check if explicit TAB annotations exist and are valid for this tuning (transpose === 0)
    const allHaveExplicit =
      transpose === 0 &&
      groupNotes.every((n, idx) => {
        if (n.string === undefined || n.fret === undefined) return false;
        const sCfg = strings.find((s) => s.stringNumber === n.string);
        if (!sCfg) return false;
        return sCfg.openMidi + n.fret === effectivePitches[idx] && n.fret >= 0 && n.fret <= MAX_FRET;
      });

    let candidates: CandidateAssignment[];
    if (allHaveExplicit) {
      const positions = groupNotes.map((n) => ({
        stringNumber: n.string!,
        fret: n.fret!,
      }));
      const nonZero = positions.filter((p) => p.fret > 0).map((p) => p.fret);
      const handFret = nonZero.length ? nonZero.reduce((a, b) => a + b, 0) / nonZero.length : 0;
      const avgString = positions.reduce((a, b) => a + b.stringNumber, 0) / positions.length;
      candidates = [
        {
          positions,
          staticCost: 0,
          handFret,
          avgString,
          stringSetKey: positions
            .map((p) => p.stringNumber)
            .sort((a, b) => a - b)
            .join('-'),
        },
      ];
    } else {
      candidates = generateGroupCandidates(effectivePitches, strings);
    }

    if (candidates.length === 0) continue;

    prepared.push({
      notes: groupNotes,
      effectivePitches,
      candidates,
      startTime: groupNotes[0].startTime,
    });
  }

  if (prepared.length === 0) {
    return { strings, tabNotes: [], groups: [] };
  }

  // 3. Viterbi dynamic programming to minimize awkward hand & string jumps across the song
  const dpCosts: number[][] = [];
  const dpPrev: number[][] = [];

  dpCosts.push(prepared[0].candidates.map((c) => c.staticCost));
  dpPrev.push(prepared[0].candidates.map(() => -1));

  for (let g = 1; g < prepared.length; g++) {
    const prevGrp = prepared[g - 1];
    const currGrp = prepared[g];
    const timeGap = Math.max(0, currGrp.startTime - prevGrp.startTime);
    // Larger time pauses allow relaxed hand shifts
    const shiftWeight = timeGap > 1.2 ? 0.35 : timeGap > 0.5 ? 0.8 : 1.35;

    const costs = new Array<number>(currGrp.candidates.length).fill(Infinity);
    const prevIdx = new Array<number>(currGrp.candidates.length).fill(0);

    for (let ci = 0; ci < currGrp.candidates.length; ci++) {
      const curr = currGrp.candidates[ci];
      let bestCost = Infinity;
      let bestPi = 0;

      for (let pi = 0; pi < prevGrp.candidates.length; pi++) {
        const prev = prevGrp.candidates[pi];
        let trans = 0;

        // Fret hand-position shift (ignore if either is purely open string)
        if (curr.handFret > 0 && prev.handFret > 0) {
          trans += Math.abs(curr.handFret - prev.handFret) * 0.95 * shiftWeight;
        }
        // String proximity
        trans += Math.abs(curr.avgString - prev.avgString) * 0.45;
        // Bonus for keeping chords on the same string set (e.g. D-G-B triads!)
        if (curr.positions.length >= 2 && prev.positions.length >= 2 && curr.stringSetKey !== prev.stringSetKey) {
          trans += 2.2 * shiftWeight;
        }

        const total = dpCosts[g - 1][pi] + trans + curr.staticCost;
        if (total < bestCost) {
          bestCost = total;
          bestPi = pi;
        }
      }

      costs[ci] = bestCost;
      prevIdx[ci] = bestPi;
    }

    dpCosts.push(costs);
    dpPrev.push(prevIdx);
  }

  // 4. Backtrack optimal path
  const chosenIdx = new Array<number>(prepared.length).fill(0);
  const lastRow = dpCosts[prepared.length - 1];
  let bestLast = 0;
  for (let i = 1; i < lastRow.length; i++) {
    if (lastRow[i] < lastRow[bestLast]) bestLast = i;
  }
  chosenIdx[prepared.length - 1] = bestLast;
  for (let g = prepared.length - 2; g >= 0; g--) {
    chosenIdx[g] = dpPrev[g + 1][chosenIdx[g + 1]];
  }

  // 5. Materialize TabNotes & TabChordGroups
  const tabNotes: TabNote[] = [];
  const groups: TabChordGroup[] = [];

  for (let g = 0; g < prepared.length; g++) {
    const pg = prepared[g];
    const cand = pg.candidates[chosenIdx[g]];
    const chordSize = pg.notes.length;
    const startTime = Math.min(...pg.notes.map((n) => n.startTime));
    const endTime = Math.max(...pg.notes.map((n) => n.endTime));
    const chordSymbol =
      chordSize >= 2
        ? findChordMarkAt(startTime, chords) ?? inferChordLabel(pg.effectivePitches)
        : undefined;

    const groupTabNotes: TabNote[] = pg.notes.map((n, idx) => ({
      noteId: n.id,
      pitch: pg.effectivePitches[idx],
      stringNumber: cand.positions[idx].stringNumber,
      fret: cand.positions[idx].fret,
      startTime: n.startTime,
      endTime: n.endTime,
      duration: n.duration,
      chordGroupId: g,
      chordSize,
      chordSymbol,
    }));

    // Sort chord notes from highest string (1) to lowest string (6) for crisp rendering
    groupTabNotes.sort((a, b) => a.stringNumber - b.stringNumber);

    groups.push({
      id: g,
      startTime,
      endTime,
      duration: Math.max(0.04, endTime - startTime),
      notes: groupTabNotes,
      chordSymbol,
    });

    for (const tn of groupTabNotes) {
      tabNotes.push(tn);
    }
  }

  return { strings, tabNotes, groups };
}

import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { midiToFrequency, parseMidiBuffer } from '../audio/midiParser';
import { detectChordMatch, detectPitchYIN } from '../audio/pitchDetector';
import { BUILT_IN_SONGS } from '../data/builtInSongs';
import { enrichCalifornication } from '../data/californication';
import { parseLrcLyrics } from '../data/songStorage';
import { enrichUnderneathTheTree } from '../data/underneathTheTree';
import { VocalScoringEngine } from '../engine/scoringEngine';
import { mapNotesToTab } from '../engine/tabMapper';
import { TabScoringEngine } from '../engine/tabScoringEngine';

function synthVocalWave(freq: number, sampleRate = 48000, length = 2048, noiseAmp = 0.005): Float32Array {
  const buf = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const t = i / sampleRate;
    // Realistic vocal spectrum: fundamental + 2nd + 3rd harmonic + subtle noise
    const fundamental = 0.65 * Math.sin(2 * Math.PI * freq * t);
    const h2 = 0.25 * Math.sin(2 * Math.PI * freq * 2 * t + 0.4);
    const h3 = 0.1 * Math.sin(2 * Math.PI * freq * 3 * t + 1.1);
    const noise = noiseAmp * (Math.sin(i * 12.9898) * 43758.5453 % 1);
    buf[i] = (fundamental + h2 + h3) * 0.45 + noise;
  }
  return buf;
}

describe('MIDI Parser & Underneath the Tree enrichment', () => {
  it('parses all 7 tracks, 14 sections, 160 BPM, and maps synced lyrics accurately', () => {
    const midiPath = path.resolve(__dirname, '../../public/songs/Underneath_the_Tree_C_Dur_Band.mid');
    const raw = fs.readFileSync(midiPath);
    const ab = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);

    const parsed = parseMidiBuffer(ab, {
      id: 'underneath-the-tree-c-dur',
      title: 'Underneath the Tree',
      artist: 'Kelly Clarkson',
      keyLabel: 'C-Dur • 160 BPM',
      isBuiltIn: true,
    });
    enrichUnderneathTheTree(parsed);

    expect(parsed.initialBpm).toBe(160);
    expect(parsed.totalBars).toBe(151);
    expect(parsed.tracks.length).toBe(8); // 7 MIDI band tracks + Gitarre 1 (Ganz einfach)
    expect(parsed.sections.length).toBe(14);
    expect(parsed.defaultVocalTrackIndex).toBe(0);

    const vocalTrack = parsed.tracks[parsed.defaultVocalTrackIndex];
    expect(vocalTrack.category).toBe('vocal');
    expect(vocalTrack.notes.length).toBeGreaterThanOrEqual(527);
    expect(vocalTrack.minPitch).toBe(60); // C4
    expect(vocalTrack.maxPitch).toBe(76); // E5

    // Verify first and last vocal lyrics
    expect(vocalTrack.notes[0].lyric).toBe("You're");
    expect(vocalTrack.notes[1].lyric).toBe('here');
    expect(vocalTrack.notes[vocalTrack.notes.length - 1].lyric).toBe('tree!');

    // Verify Karaoke lines and chord marks exist
    expect(parsed.lyricLines.length).toBeGreaterThan(35);
    expect(parsed.chords.length).toBeGreaterThan(80);
    expect(parsed.lyricLines.some((l) => l.text.includes("You're here where you should be."))).toBe(true);
    expect(parsed.lyricLines.some((l) => l.text.includes("Tonight, I'm gonna hold you close."))).toBe(true);
    expect(parsed.lyricLines.some((l) => l.text.includes('All of me.'))).toBe(true);
  });

  it('parses Californication (all 6 tracks, 20 sections, 96 BPM, 130 bars) and maps lyrics, chords, and exact TABs', () => {
    const midiPath = path.resolve(__dirname, '../../public/songs/Californication_Band.mid');
    const raw = fs.readFileSync(midiPath);
    const ab = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);

    const calEntry = BUILT_IN_SONGS.find((s) => s.id === 'californication-am');
    expect(calEntry).toBeDefined();

    const parsed = parseMidiBuffer(ab, {
      id: calEntry!.id,
      title: calEntry!.title,
      artist: calEntry!.artist,
      keyLabel: calEntry!.keyLabel,
      isBuiltIn: true,
    });
    enrichCalifornication(parsed);

    expect(parsed.initialBpm).toBe(96);
    expect(parsed.totalBars).toBe(130);
    expect(parsed.tracks.length).toBe(6);
    expect(parsed.sections.length).toBe(20);
    expect(parsed.defaultVocalTrackIndex).toBe(0);
    expect(parsed.defaultGuitarTrackIndex).toBe(1);
    expect(parsed.defaultBassTrackIndex).toBe(3);

    // Track display names & categories
    expect(parsed.tracks.map((t) => t.displayName)).toEqual([
      'Gesang (Melodie)',
      'Rhythmus-Gitarre',
      'Solo-Gitarre',
      'E-Bass',
      'Synth',
      'Schlagzeug (Drums)',
    ]);

    // Vocal track verification (F3=53 .. E4=64)
    const vocalTrack = parsed.tracks[0];
    expect(vocalTrack.category).toBe('vocal');
    expect(vocalTrack.notes.length).toBe(486);
    expect(vocalTrack.minPitch).toBe(53);
    expect(vocalTrack.maxPitch).toBe(64);
    expect(vocalTrack.notes[0].lyric).toBe('Psy-');
    expect(vocalTrack.notes[vocalTrack.notes.length - 1].lyric).toBe('-on');

    // Synced Karaoke lines, instrumental cues & chord timeline
    expect(parsed.lyricLines.length).toBeGreaterThanOrEqual(69);
    expect(parsed.chords.length).toBeGreaterThan(140);
    expect(parsed.lyricLines.some((l) => l.text.includes('Psychic spies from China,'))).toBe(true);
    expect(parsed.lyricLines.some((l) => l.text.includes('First born unicorn'))).toBe(true);
    expect(parsed.lyricLines.some((l) => l.text.includes('Hard core soft porn'))).toBe(true);
    expect(parsed.lyricLines.some((l) => l.text.includes('Dream of Californication'))).toBe(true);
    expect(parsed.lyricLines.some((l) => l.isCue && l.text.includes('Gitarren-Solo'))).toBe(true);

    // Rhythm Guitar TAB mapping: every note has explicit sheet-music (string, fret)
    const rhythmTrack = parsed.tracks[1];
    expect(rhythmTrack.notes.every((n) => n.string !== undefined && n.fret !== undefined)).toBe(true);
    const rhythmTab = mapNotesToTab(rhythmTrack.notes, 'guitar', 0, parsed.chords);
    expect(rhythmTab.strings.length).toBe(6);
    expect(rhythmTab.tabNotes.length).toBe(rhythmTrack.notes.length);
    // Bar 1 Am arpeggio: A0 (5,0), D2 (4,2), B0 (2,0), B1 (2,1)
    expect(rhythmTab.tabNotes.slice(0, 4).map((n) => [n.stringNumber, n.fret])).toEqual([
      [5, 0],
      [4, 2],
      [2, 0],
      [2, 1],
    ]);
    // Bar 2 Fmaj7 arpeggio: E1 (6,1), A3 (5,3), G0 (3,0), G2 (3,2)
    expect(rhythmTab.tabNotes.slice(4, 8).map((n) => [n.stringNumber, n.fret])).toEqual([
      [6, 1],
      [5, 3],
      [3, 0],
      [3, 2],
    ]);

    // Solo Guitar TAB mapping (Bars 85-101)
    const soloTrack = parsed.tracks[2];
    expect(soloTrack.category).toBe('guitar-electric');
    expect(soloTrack.notes.every((n) => n.string !== undefined && n.fret !== undefined)).toBe(true);
    const soloTab = mapNotesToTab(soloTrack.notes, 'guitar', 0, parsed.chords);
    expect(soloTab.tabNotes.length).toBe(soloTrack.notes.length);
    // Bar 85 opening: B10 (2,10), e9 (1,9), G11 (3,11), G13 bend (3,13)
    expect(soloTab.tabNotes.slice(0, 4).map((n) => [n.stringNumber, n.fret])).toEqual([
      [2, 10],
      [1, 9],
      [3, 11],
      [3, 13],
    ]);
    // Final resolution note on Bar 101: B10 (A4 = 69)
    expect(soloTab.tabNotes[soloTab.tabNotes.length - 1]).toMatchObject({
      stringNumber: 2,
      fret: 10,
      pitch: 69,
    });

    // E-Bass TAB mapping: every note has explicit sheet-music (string, fret) including fret 20 octave slide
    const bassTrack = parsed.tracks[3];
    expect(bassTrack.category).toBe('bass');
    expect(bassTrack.notes.every((n) => n.string !== undefined && n.fret !== undefined)).toBe(true);
    const bassTab = mapNotesToTab(bassTrack.notes, 'bass', 0, parsed.chords);
    expect(bassTab.strings.length).toBe(4);
    expect(bassTab.tabNotes.length).toBe(bassTrack.notes.length);
    // Bar 1 iconic Flea riff: D7, D7, G9, G9, G7-G9-G7 triplet, D10
    expect(bassTab.tabNotes.slice(0, 8).map((n) => [n.stringNumber, n.fret])).toEqual([
      [2, 7],
      [2, 7],
      [1, 9],
      [1, 9],
      [1, 7],
      [1, 9],
      [1, 7],
      [2, 10],
    ]);
    // Iconic Bar 76 & 122 octave slide up to A-string fret 20 (F3 = 53)
    expect(bassTab.tabNotes.some((n) => n.stringNumber === 3 && n.fret === 20 && n.pitch === 53)).toBe(true);
  });
});

describe('YIN Vocal Pitch Detector', () => {
  it('detects harmonic vocal pitches from C3 to E5 within 5 cents accuracy', () => {
    const testMidis = [48, 55, 60, 62, 64, 65, 67, 69, 71, 72, 74, 76]; // C3..E5
    for (const targetMidi of testMidis) {
      const freq = midiToFrequency(targetMidi);
      const buf = synthVocalWave(freq, 48000, 2048);
      const res = detectPitchYIN(buf, 48000);
      expect(res.midi).not.toBeNull();
      const centsError = Math.abs((res.midi! - targetMidi) * 100);
      expect(centsError).toBeLessThan(5);
      expect(res.clarity).toBeGreaterThan(0.9);
    }
  });

  it('rejects silence cleanly', () => {
    const silent = new Float32Array(2048);
    const res = detectPitchYIN(silent, 48000);
    expect(res.midi).toBeNull();
    expect(res.frequency).toBeNull();
  });

  it('detects extended vocal octave range from low C2 to high E6 within 5 cents accuracy', () => {
    const testMidis = [36, 40, 43, 48, 60, 72, 76, 81, 84, 88]; // C2..E6
    for (const targetMidi of testMidis) {
      const freq = midiToFrequency(targetMidi);
      const buf = synthVocalWave(freq, 48000, 2048);
      const res = detectPitchYIN(buf, 48000);
      expect(res.midi).not.toBeNull();
      const centsError = Math.abs((res.midi! - targetMidi) * 100);
      expect(centsError).toBeLessThan(5);
      expect(res.clarity).toBeGreaterThan(0.9);
    }
  });
});

describe('VocalScoringEngine', () => {
  const sampleNotes = [
    {
      id: 1,
      trackIndex: 0,
      channel: 0,
      pitch: 69, // A4
      velocity: 100,
      startTick: 0,
      endTick: 480,
      startTime: 1.0,
      endTime: 2.0,
      duration: 1.0,
      lyric: "You're",
    },
    {
      id: 2,
      trackIndex: 0,
      channel: 0,
      pitch: 67, // G4
      velocity: 100,
      startTick: 480,
      endTick: 960,
      startTime: 2.2,
      endTime: 3.2,
      duration: 1.0,
      lyric: 'here',
    },
  ];

  it('paints green hit slices and passes note when sung accurately', () => {
    const engine = new VocalScoringEngine();
    engine.setVocalNotes(sampleNotes);

    for (let t = 1.0; t <= 2.1; t += 0.05) {
      engine.recordFrame({
        songTime: t,
        isPlaying: true,
        sungMidi: 69.08, // +8 cents (well inside ±42 cents)
        frequency: midiToFrequency(69.08),
        clarity: 0.96,
        rms: 0.1,
        transpose: 0,
        tolerance: 'normal',
        octaveAgnostic: false,
      });
    }

    const ev = engine.getEvaluation(1);
    expect(ev).toBeDefined();
    expect(ev!.completed).toBe(true);
    expect(ev!.passed).toBe(true);
    expect(ev!.slices.some((s) => s.status === 'hit')).toBe(true);

    const summary = engine.getSummary();
    expect(summary.notesPassed).toBe(1);
    expect(summary.currentStreak).toBe(1);
    expect(summary.accuracyPercent).toBeGreaterThanOrEqual(95);
  });

  it('supports octave-agnostic mode for singing an octave lower', () => {
    const engine = new VocalScoringEngine();
    engine.setVocalNotes(sampleNotes);

    const { sample } = engine.recordFrame({
      songTime: 1.4,
      isPlaying: true,
      sungMidi: 57.0, // A3 (one octave below A4=69)
      frequency: midiToFrequency(57.0),
      clarity: 0.95,
      rms: 0.1,
      transpose: 0,
      tolerance: 'normal',
      octaveAgnostic: true,
    });

    expect(sample.status).toBe('hit');
    expect(Math.abs(sample.centsOff)).toBeLessThan(1);
  });

  it('scores vocal octave shifts strictly and combines with semitone transpose', () => {
    const engine = new VocalScoringEngine();
    engine.setVocalNotes(sampleNotes);

    // octaveShift: -1 -> target A4 (69) shifts to A3 (57)
    const downHit = engine.recordFrame({
      songTime: 1.4,
      isPlaying: false,
      sungMidi: 57.0,
      frequency: midiToFrequency(57.0),
      clarity: 0.95,
      rms: 0.1,
      transpose: 0,
      octaveShift: -1,
      tolerance: 'normal',
      octaveAgnostic: false,
    });
    expect(downHit.sample.status).toBe('hit');
    expect(Math.abs(downHit.sample.centsOff)).toBeLessThan(1);

    const downMiss = engine.recordFrame({
      songTime: 1.4,
      isPlaying: false,
      sungMidi: 69.0, // original octave must miss when strict octaveShift is -1
      frequency: midiToFrequency(69.0),
      clarity: 0.95,
      rms: 0.1,
      transpose: 0,
      octaveShift: -1,
      tolerance: 'normal',
      octaveAgnostic: false,
    });
    expect(downMiss.sample.status).toBe('miss');

    // octaveShift: +1 -> target A4 (69) shifts to A5 (81)
    const upHit = engine.recordFrame({
      songTime: 1.4,
      isPlaying: false,
      sungMidi: 81.0,
      frequency: midiToFrequency(81.0),
      clarity: 0.95,
      rms: 0.1,
      transpose: 0,
      octaveShift: 1,
      tolerance: 'normal',
      octaveAgnostic: false,
    });
    expect(upHit.sample.status).toBe('hit');

    // Combined transpose: -2 and octaveShift: -1 -> A4 (69) shifts to G3 (55)
    const combinedHit = engine.recordFrame({
      songTime: 1.4,
      isPlaying: false,
      sungMidi: 55.0,
      frequency: midiToFrequency(55.0),
      clarity: 0.95,
      rms: 0.1,
      transpose: -2,
      octaveShift: -1,
      tolerance: 'normal',
      octaveAgnostic: false,
    });
    expect(combinedHit.sample.status).toBe('hit');
    expect(Math.abs(combinedHit.sample.centsOff)).toBeLessThan(1);
  });

  it('parses LRC lyric files cleanly', () => {
    const lines = parseLrcLyrics('[00:05.50]You are here\n[00:08.25]Snow is falling');
    expect(lines.length).toBe(2);
    expect(lines[0].text).toBe('You are here');
    expect(lines[0].startTime).toBeCloseTo(5.5, 2);
    expect(lines[1].startTime).toBeCloseTo(8.25, 2);
  });
});

function synthBassWave(
  freq: number,
  sampleRate = 48000,
  length = 4096,
  fundamentalGain = 0.55,
  h2Gain = 0.45
): Float32Array {
  const buf = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const t = i / sampleRate;
    const f1 = fundamentalGain * Math.sin(2 * Math.PI * freq * t);
    const f2 = h2Gain * Math.sin(2 * Math.PI * freq * 2 * t + 0.35);
    const f3 = 0.18 * Math.sin(2 * Math.PI * freq * 3 * t + 0.8);
    buf[i] = (f1 + f2 + f3) * 0.4;
  }
  return buf;
}

function synthGuitarChord(midis: number[], sampleRate = 48000, length = 4096): Float32Array {
  const buf = new Float32Array(length);
  for (const m of midis) {
    const freq = midiToFrequency(m);
    for (let i = 0; i < length; i++) {
      const t = i / sampleRate;
      buf[i] +=
        (0.55 * Math.sin(2 * Math.PI * freq * t) +
          0.32 * Math.sin(2 * Math.PI * freq * 2 * t + 0.2) +
          0.13 * Math.sin(2 * Math.PI * freq * 3 * t + 0.9)) /
        midis.length;
    }
  }
  for (let i = 0; i < length; i++) buf[i] *= 0.45;
  return buf;
}

describe('Guitar & Bass Tablature Mapper', () => {
  it('maps Underneath the Tree Guitar 1, Guitar 2 Triads (D-G-B), and E-Bass accurately', () => {
    const midiPath = path.resolve(__dirname, '../../public/songs/Underneath_the_Tree_C_Dur_Band.mid');
    const raw = fs.readFileSync(midiPath);
    const ab = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
    const parsed = parseMidiBuffer(ab, {
      id: 'underneath-the-tree-c-dur',
      title: 'Underneath the Tree',
      isBuiltIn: true,
    });
    enrichUnderneathTheTree(parsed);

    expect(parsed.defaultGuitarTrackIndex).toBe(3);
    expect(parsed.defaultBassTrackIndex).toBe(5);

    // Gitarre 1 (Leicht): strings 1..3, frets 0..3
    const g1 = mapNotesToTab(parsed.tracks[3].notes, 'guitar', 0, parsed.chords);
    expect(g1.strings.length).toBe(6);
    expect(g1.tabNotes.length).toBeGreaterThan(400);
    expect(g1.tabNotes.every((n) => n.stringNumber >= 1 && n.stringNumber <= 3)).toBe(true);
    expect(g1.tabNotes.every((n) => n.fret >= 0 && n.fret <= 3)).toBe(true);

    // Gitarre 2 (Triads D-G-B): 3-note chords on strings 2, 3, 4, frets 1..7
    const g2 = mapNotesToTab(parsed.tracks[4].notes, 'guitar', 0, parsed.chords);
    expect(g2.groups.length).toBe(503);
    expect(g2.groups.every((g) => g.notes.length === 3)).toBe(true);
    expect(g2.tabNotes.every((n) => n.stringNumber >= 2 && n.stringNumber <= 4)).toBe(true);
    expect(g2.tabNotes.every((n) => n.fret >= 1 && n.fret <= 7)).toBe(true);
    expect(g2.groups[0].chordSymbol).toBeDefined();

    // E-Bass: 4 strings, strings 2..4, frets 0..4
    const bass = mapNotesToTab(parsed.tracks[5].notes, 'bass', 0, parsed.chords);
    expect(bass.strings.length).toBe(4);
    expect(bass.tabNotes.length).toBeGreaterThan(500);
    expect(bass.tabNotes.every((n) => n.stringNumber >= 2 && n.stringNumber <= 4)).toBe(true);
    expect(bass.tabNotes.every((n) => n.fret >= 0 && n.fret <= 4)).toBe(true);

    // Gitarre 1 (Ganz einfach) from 01_Gitarre_1_ganz_einfach_TAB_und_Bausteine.pdf:
    // 218 notes total (Intro T.4 + 16x Baustein A + 3x Baustein B + Schluss T.151), only G (3) & B (2) strings, frets 0..3
    const superEasyTrack = parsed.tracks.find((t) => t.displayName === 'Gitarre 1 (Ganz einfach)');
    expect(superEasyTrack).toBeDefined();
    expect(superEasyTrack!.defaultMuted).toBe(true);
    expect(superEasyTrack!.exclusiveGroup).toBe('guitar-1');
    expect(superEasyTrack!.notes.length).toBe(218);

    const g1Easy = mapNotesToTab(superEasyTrack!.notes, 'guitar', 0, parsed.chords);
    expect(g1Easy.tabNotes.length).toBe(218);
    expect(g1Easy.groups.length).toBe(218); // strictly monophonic (whole & half notes)
    expect(g1Easy.tabNotes.every((n) => n.stringNumber === 2 || n.stringNumber === 3)).toBe(true);
    expect(g1Easy.tabNotes.every((n) => n.fret >= 0 && n.fret <= 3)).toBe(true);

    // Spot-check exact PDF notes:
    // Note 0: Intro T.4 Beat 1 -> G-Saite leer (string 3, fret 0, MIDI 55)
    expect(superEasyTrack!.notes[0]).toMatchObject({ startTick: 3 * 4 * 480, string: 3, fret: 0, pitch: 55 });
    // Note 1..2: Refrain 1 T.5 (Baustein A start) -> G2 (Beat 1), G0 (Beat 3)
    expect(superEasyTrack!.notes[1]).toMatchObject({ startTick: 4 * 4 * 480, string: 3, fret: 2, pitch: 57 });
    expect(superEasyTrack!.notes[2]).toMatchObject({ startTick: (4 * 4 + 2) * 480, string: 3, fret: 0, pitch: 55 });
    // Note 7: Refrain 1 T.9 (Bb) -> B-Saite Bund 3 (string 2, fret 3, MIDI 62)
    expect(superEasyTrack!.notes[7]).toMatchObject({ startTick: 8 * 4 * 480, string: 2, fret: 3, pitch: 62 });
    // Note 49: Pre-Chorus 1 T.37 (Baustein B start) -> G-Saite Bund 2 (string 3, fret 2, MIDI 57)
    expect(superEasyTrack!.notes[49]).toMatchObject({ startTick: 36 * 4 * 480, string: 3, fret: 2, pitch: 57 });
    // Note 56: Pre-Chorus 1 T.42 (Baustein B end, G5) -> G-Saite Bund 0 (string 3, fret 0, MIDI 55)
    expect(superEasyTrack!.notes[56]).toMatchObject({ startTick: 41 * 4 * 480, string: 3, fret: 0, pitch: 55 });
    // Last note (217): Schluss T.151 -> B-Saite Bund 1 (string 2, fret 1, MIDI 60)
    expect(superEasyTrack!.notes[217]).toMatchObject({ startTick: 150 * 4 * 480, string: 2, fret: 1, pitch: 60 });
  });

  it('computes ergonomic Viterbi guitar & bass tabs for transposed / arbitrary MIDI notes', () => {
    const customNotes = [
      { id: 1, trackIndex: 0, channel: 0, pitch: 40, velocity: 100, startTick: 0, endTick: 480, startTime: 0, endTime: 0.5, duration: 0.5 },
      { id: 2, trackIndex: 0, channel: 0, pitch: 45, velocity: 100, startTick: 480, endTick: 960, startTime: 0.5, endTime: 1.0, duration: 0.5 },
      { id: 3, trackIndex: 0, channel: 0, pitch: 48, velocity: 100, startTick: 960, endTick: 1440, startTime: 1.0, endTime: 1.5, duration: 0.5 },
      // C major chord (C3, E3, G3)
      { id: 4, trackIndex: 0, channel: 0, pitch: 48, velocity: 100, startTick: 1440, endTick: 1920, startTime: 1.5, endTime: 2.0, duration: 0.5 },
      { id: 5, trackIndex: 0, channel: 0, pitch: 52, velocity: 100, startTick: 1440, endTick: 1920, startTime: 1.5, endTime: 2.0, duration: 0.5 },
      { id: 6, trackIndex: 0, channel: 0, pitch: 55, velocity: 100, startTick: 1440, endTick: 1920, startTime: 1.5, endTime: 2.0, duration: 0.5 },
    ];

    const mapped = mapNotesToTab(customNotes, 'guitar', 0);
    expect(mapped.groups.length).toBe(4);
    expect(mapped.groups[0].notes[0]).toMatchObject({ stringNumber: 6, fret: 0 }); // open low E
    expect(mapped.groups[1].notes[0]).toMatchObject({ stringNumber: 5, fret: 0 }); // open A
    // Chord must use 3 distinct strings and infer chord label "C"
    const chord = mapped.groups[3];
    expect(chord.notes.length).toBe(3);
    expect(new Set(chord.notes.map((n) => n.stringNumber)).size).toBe(3);
    expect(chord.chordSymbol).toBe('C');
  });
});

describe('E-Bass Low-Frequency YIN & Guitar Polyphonic Chord Detection', () => {
  it('detects E-Bass fundamentals from low E1 (41.2Hz) to G2 at 48kHz and 96kHz (iRig HD2)', () => {
    const bassMidis = [28, 29, 31, 33, 36, 38, 40, 43]; // E1, F1, G1, A1, C2, D2, E2, G2
    for (const sr of [48000, 96000]) {
      const len = sr === 96000 ? 8192 : 4096;
      for (const m of bassMidis) {
        const buf = synthBassWave(midiToFrequency(m), sr, len);
        const res = detectPitchYIN(buf, sr, { bassMode: true });
        expect(res.midi).not.toBeNull();
        expect(Math.abs((res.midi! - m) * 100)).toBeLessThan(6);
      }
    }
  });

  it('locks onto low Bass E1 even with weak fundamental while never falsely halving real E2', () => {
    // Weak-fundamental E1 (41.2Hz): 2nd harmonic stronger than fundamental
    const weakE1 = synthBassWave(midiToFrequency(28), 48000, 4096, 0.28, 0.72);
    const resE1 = detectPitchYIN(weakE1, 48000, { bassMode: true });
    expect(resE1.midi).not.toBeNull();
    expect(Math.round(resE1.midi!)).toBe(28);

    // Genuine E2 (82.4Hz): zero energy at 41.2Hz — must stay at E2 (40)!
    const realE2 = synthBassWave(midiToFrequency(40), 48000, 4096, 0.65, 0.35);
    const resE2 = detectPitchYIN(realE2, 48000, { bassMode: true });
    expect(resE2.midi).not.toBeNull();
    expect(Math.round(resE2.midi!)).toBe(40);
  });

  it('recognizes matching Guitar D-G-B triad chords and rejects wrong chords', () => {
    const fm = [53, 56, 60]; // F3, Ab3, C4
    const gMaj = [55, 59, 62]; // G3, B3, D4
    const cMaj = [55, 60, 64]; // G3, C4, E4

    const fmAudio = synthGuitarChord(fm, 48000, 4096);
    const hitFm = detectChordMatch(fmAudio, 48000, fm, { tolerance: 'normal' });
    expect(hitFm.status).toBe('hit');
    expect(hitFm.matched).toBe(true);

    const gAudio = synthGuitarChord(gMaj, 48000, 4096);
    const hitG = detectChordMatch(gAudio, 48000, gMaj, { tolerance: 'normal' });
    expect(hitG.status).toBe('hit');
    expect(hitG.matched).toBe(true);

    // Wrong chord (playing C major or G major when Fm is targeted)
    const wrongC = detectChordMatch(synthGuitarChord(cMaj, 48000, 4096), 48000, fm, {
      tolerance: 'normal',
    });
    expect(wrongC.matched).toBe(false);
    expect(wrongC.status).not.toBe('hit');

    const wrongG = detectChordMatch(gAudio, 48000, fm, { tolerance: 'normal' });
    expect(wrongG.status).toBe('miss');
    expect(wrongG.matched).toBe(false);
  });
});

describe('TabScoringEngine', () => {
  it('scores plucked Bass notes and strummed Guitar triads cleanly', () => {
    const notes = [
      // Single note G3 at t=1.0..1.8
      { id: 10, trackIndex: 0, channel: 0, pitch: 55, velocity: 100, startTick: 0, endTick: 480, startTime: 1.0, endTime: 1.8, duration: 0.8 },
      // Fm triad at t=2.0..2.8
      { id: 11, trackIndex: 0, channel: 0, pitch: 53, velocity: 100, startTick: 480, endTick: 960, startTime: 2.0, endTime: 2.8, duration: 0.8 },
      { id: 12, trackIndex: 0, channel: 0, pitch: 56, velocity: 100, startTick: 480, endTick: 960, startTime: 2.0, endTime: 2.8, duration: 0.8 },
      { id: 13, trackIndex: 0, channel: 0, pitch: 60, velocity: 100, startTick: 480, endTick: 960, startTime: 2.0, endTime: 2.8, duration: 0.8 },
    ];
    const mapped = mapNotesToTab(notes, 'guitar', 0);
    const engine = new TabScoringEngine();
    engine.setGroups(mapped.groups);

    // Pluck G3 cleanly for 0.2s then let it naturally decay (unvoiced) — must still pass!
    for (let t = 1.0; t <= 1.9; t += 0.04) {
      const ringing = t <= 1.25;
      engine.recordFrame({
        songTime: t,
        isPlaying: true,
        playedMidi: ringing ? 55.04 : null,
        frequency: ringing ? midiToFrequency(55.04) : null,
        clarity: ringing ? 0.95 : 0,
        rms: ringing ? 0.12 : 0.001,
        tolerance: 'normal',
        octaveAgnostic: false,
      });
    }

    // Strum Fm triad cleanly
    const fmBuf = synthGuitarChord([53, 56, 60], 48000, 4096);
    for (let t = 2.0; t <= 2.95; t += 0.04) {
      const ringing = t <= 2.4;
      engine.recordFrame({
        songTime: t,
        isPlaying: true,
        playedMidi: null,
        frequency: null,
        clarity: 0,
        rms: ringing ? 0.14 : 0.001,
        timeDomainBuffer: ringing ? fmBuf : new Float32Array(4096),
        sampleRate: 48000,
        minRms: 0.01,
        tolerance: 'normal',
        octaveAgnostic: false,
      });
    }

    const summary = engine.getSummary();
    expect(summary.notesAttempted).toBe(2);
    expect(summary.notesPassed).toBe(2);
    expect(summary.bestStreak).toBe(2);
    expect(summary.accuracyPercent).toBe(100);
    expect(summary.stars).toBe(3);
  });
});

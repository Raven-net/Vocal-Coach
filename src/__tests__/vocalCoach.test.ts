import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { midiToFrequency, parseMidiBuffer } from '../audio/midiParser';
import { detectPitchYIN } from '../audio/pitchDetector';
import { parseLrcLyrics } from '../data/songStorage';
import { enrichUnderneathTheTree } from '../data/underneathTheTree';
import { VocalScoringEngine } from '../engine/scoringEngine';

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
    expect(parsed.tracks.length).toBe(7);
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

  it('parses LRC lyric files cleanly', () => {
    const lines = parseLrcLyrics('[00:05.50]You are here\n[00:08.25]Snow is falling');
    expect(lines.length).toBe(2);
    expect(lines[0].text).toBe('You are here');
    expect(lines[0].startTime).toBeCloseTo(5.5, 2);
    expect(lines[1].startTime).toBeCloseTo(8.25, 2);
  });
});

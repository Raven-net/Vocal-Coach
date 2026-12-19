export interface TempoEvent {
  tick: number;
  bpm: number;
  microsecondsPerQuarter: number;
  time: number; // seconds at 1.0x speed
}

export interface TimeSignatureEvent {
  tick: number;
  time: number;
  numerator: number;
  denominator: number;
}

export interface MidiNote {
  id: number;
  trackIndex: number;
  channel: number;
  pitch: number; // MIDI note 0-127
  velocity: number; // 0-127
  startTick: number;
  endTick: number;
  startTime: number; // seconds at 1.0x speed
  endTime: number; // seconds at 1.0x speed
  duration: number; // seconds at 1.0x speed
  lyric?: string;
}

export type InstrumentCategory =
  | 'vocal'
  | 'piano'
  | 'guitar-acoustic'
  | 'guitar-electric'
  | 'bass'
  | 'drums'
  | 'synth';

export interface MidiTrack {
  index: number;
  name: string;
  displayName: string;
  channel: number;
  program: number;
  isDrum: boolean;
  category: InstrumentCategory;
  notes: MidiNote[];
  minPitch: number;
  maxPitch: number;
  color: string;
}

export interface SongSection {
  id: string;
  name: string;
  startTick: number;
  endTick: number;
  startTime: number;
  endTime: number;
  startBar: number;
  endBar: number;
  hint?: string;
  dynamics?: string;
}

export interface ChordMark {
  bar: number;
  beat: number; // 1-based
  time: number; // computed from song tempo map
  symbol: string;
}

export interface LyricToken {
  text: string;
  startTime: number;
  endTime: number;
  noteId?: number;
  joinNext?: boolean; // hyphenated syllable
}

export interface LyricLine {
  id: string;
  sectionName?: string;
  startTime: number;
  endTime: number;
  text: string;
  tokens: LyricToken[];
  isCue?: boolean; // e.g., instrumental cue
}

export interface ParsedSong {
  id: string;
  title: string;
  artist?: string;
  keyLabel?: string;
  isBuiltIn?: boolean;
  ticksPerQuarter: number;
  duration: number; // seconds at 1.0x
  totalBars: number;
  initialBpm: number;
  timeSignatures: TimeSignatureEvent[];
  tempos: TempoEvent[];
  tracks: MidiTrack[];
  defaultVocalTrackIndex: number;
  sections: SongSection[];
  chords: ChordMark[];
  lyricLines: LyricLine[];
  vocalMinPitch: number;
  vocalMaxPitch: number;
}

export interface TrackMixState {
  muted: boolean;
  solo: boolean;
  volume: number; // 0.0 to 1.0
}

export type PitchStatus = 'hit' | 'close' | 'miss' | 'unvoiced';

export interface PitchSample {
  time: number; // song time in seconds
  midi: number | null; // continuous fractional MIDI note
  frequency: number | null;
  clarity: number;
  rms: number;
  status: PitchStatus;
  centsOff: number; // signed cents relative to active target note
}

export interface NoteSlice {
  startFrac: number; // 0..1 within note
  endFrac: number;
  status: PitchStatus;
}

export interface NoteEvaluation {
  noteId: number;
  slices: NoteSlice[];
  hitTime: number;
  voicedTime: number;
  evaluatedTime: number;
  totalDuration: number;
  completed: boolean;
  passed: boolean;
}

export type TolerancePreset = 'easy' | 'normal' | 'pro';

export interface PracticeSettings {
  speed: number; // 0.5 to 1.15
  transpose: number; // -6 to +6 semitones
  tolerance: TolerancePreset;
  octaveAgnostic: boolean;
  showLyrics: boolean;
  showNoteNames: boolean;
  countIn: boolean;
  metronome: boolean;
  echoCancellation: boolean;
  micSensitivity: number; // 0.005 to 0.04 RMS threshold
}

export const TOLERANCE_CENTS: Record<TolerancePreset, number> = {
  easy: 65,
  normal: 42,
  pro: 25,
};

export interface ScoreSummary {
  accuracyPercent: number;
  notesPassed: number;
  notesAttempted: number;
  totalVocalNotes: number;
  currentStreak: number;
  bestStreak: number;
  stars: 0 | 1 | 2 | 3;
}

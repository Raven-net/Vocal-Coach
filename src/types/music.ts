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

export type PracticeMode = 'vocal' | 'guitar' | 'bass';

export interface StringConfig {
  stringNumber: number; // 1 = highest/thinnest string (e on guitar, G on bass)
  label: string;
  openMidi: number; // sounding MIDI pitch
  color: string;
  thickness: number;
}

export const GUITAR_STANDARD_STRINGS: StringConfig[] = [
  { stringNumber: 1, label: 'e', openMidi: 64, color: '#38bdf8', thickness: 1.3 },
  { stringNumber: 2, label: 'B', openMidi: 59, color: '#34d399', thickness: 1.6 },
  { stringNumber: 3, label: 'G', openMidi: 55, color: '#fbbf24', thickness: 2.0 },
  { stringNumber: 4, label: 'D', openMidi: 50, color: '#fb923c', thickness: 2.5 },
  { stringNumber: 5, label: 'A', openMidi: 45, color: '#f472b6', thickness: 3.1 },
  { stringNumber: 6, label: 'E', openMidi: 40, color: '#a78bfa', thickness: 3.7 },
];

export const BASS_STANDARD_STRINGS: StringConfig[] = [
  { stringNumber: 1, label: 'G', openMidi: 43, color: '#fbbf24', thickness: 2.1 },
  { stringNumber: 2, label: 'D', openMidi: 38, color: '#fb923c', thickness: 2.9 },
  { stringNumber: 3, label: 'A', openMidi: 33, color: '#f472b6', thickness: 3.7 },
  { stringNumber: 4, label: 'E', openMidi: 28, color: '#a78bfa', thickness: 4.6 },
];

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
  string?: number; // optional explicit 1-based string hint (e.g. from TAB/MusicXML)
  fret?: number; // optional explicit 0-based fret hint
}

export interface TabNote {
  noteId: number;
  pitch: number; // effective sounding target MIDI pitch (after transpose + playable range clamp)
  stringNumber: number; // 1..6 (guitar) or 1..4 (bass)
  fret: number; // 0..22
  startTime: number;
  endTime: number;
  duration: number;
  chordGroupId: number;
  chordSize: number;
  chordSymbol?: string;
}

export interface TabChordGroup {
  id: number;
  startTime: number;
  endTime: number;
  duration: number;
  notes: TabNote[];
  chordSymbol?: string;
}

export interface AudioDeviceOption {
  deviceId: string;
  label: string;
  kind: 'audioinput' | 'audiooutput';
  isIRig?: boolean;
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
  defaultMuted?: boolean;
  exclusiveGroup?: string;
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
  defaultGuitarTrackIndex: number;
  defaultBassTrackIndex: number;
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
  vocalOctaveShift: number; // -2 to +2 octaves for vocal target, PitchHighway & vocal guide
  tolerance: TolerancePreset;
  octaveAgnostic: boolean;
  showLyrics: boolean;
  showNoteNames: boolean;
  countIn: boolean;
  metronome: boolean;
  echoCancellation: boolean;
  instrumentEchoCancellation: boolean;
  micSensitivity: number; // 0.005 to 0.04 RMS threshold
  inputDeviceId: string; // 'default' or specific MediaDeviceInfo.deviceId (e.g. iRig HD2)
  outputDeviceId: string; // 'default' or specific audiooutput deviceId (e.g. iRig 3.5mm or speakers)
  directMonitoring: boolean; // software amp-thru monitoring for e-guitar / e-bass
  monitorVolume: number; // 0.0 to 1.4
  flipStrings: boolean; // false = standard Yousician/TAB (high e/G on top), true = low E on top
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

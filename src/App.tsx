import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Cable,
  Captions,
  ChevronDown,
  Flame,
  Guitar,
  ListMusic,
  Mic,
  MicOff,
  Music2,
  Pause,
  Play,
  Radio,
  Repeat,
  RotateCcw,
  Sliders,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { midiToNoteName, parseMidiBuffer } from './audio/midiParser';
import { MidiSynthEngine } from './audio/midiSynth';
import {
  listAudioDevices,
  MicrophonePitchEngine,
  type MicState,
} from './audio/pitchDetector';
import { AudioSetupSheet } from './components/AudioSetupSheet';
import { FretboardHighway } from './components/FretboardHighway';
import { KaraokeBar } from './components/KaraokeBar';
import { PitchHighway } from './components/PitchHighway';
import { ScoreModal } from './components/ScoreModal';
import { SectionAndSettingsSheet } from './components/SectionAndSettingsSheet';
import { SongLibrarySheet } from './components/SongLibrarySheet';
import { TrackMixerSheet } from './components/TrackMixerSheet';
import {
  deleteStoredSong,
  listStoredSongs,
  parseLrcLyrics,
  saveStoredSong,
  type StoredCustomSong,
} from './data/songStorage';
import {
  BUILT_IN_SONGS,
  DEFAULT_BUILTIN_SONG_ID,
  findBuiltInSong,
} from './data/builtInSongs';
import { VocalScoringEngine } from './engine/scoringEngine';
import { mapNotesToTab } from './engine/tabMapper';
import { TabScoringEngine } from './engine/tabScoringEngine';
import type {
  AudioDeviceOption,
  ParsedSong,
  PitchSample,
  PracticeMode,
  PracticeSettings,
  ScoreSummary,
  SongSection,
  TrackMixState,
} from './types/music';

const AUDIO_PREFS_KEY = 'bandcoach-audio-prefs-v1';

const DEFAULT_SETTINGS: PracticeSettings = {
  speed: 1.0,
  transpose: 0,
  vocalOctaveShift: 0,
  tolerance: 'normal',
  octaveAgnostic: false,
  showLyrics: true,
  showNoteNames: false,
  countIn: true,
  metronome: false,
  echoCancellation: true,
  instrumentEchoCancellation: false, // Direct iRig HD2 DI mode by default!
  micSensitivity: 0.012,
  inputDeviceId: 'default',
  outputDeviceId: 'default',
  directMonitoring: false,
  monitorVolume: 0.75,
  flipStrings: false,
};

function loadSavedAudioSettings(): Partial<PracticeSettings> {
  try {
    const raw = window.localStorage.getItem(AUDIO_PREFS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<PracticeSettings>;
    return {
      inputDeviceId: typeof parsed.inputDeviceId === 'string' ? parsed.inputDeviceId : undefined,
      outputDeviceId: typeof parsed.outputDeviceId === 'string' ? parsed.outputDeviceId : undefined,
      directMonitoring:
        typeof parsed.directMonitoring === 'boolean' ? parsed.directMonitoring : undefined,
      monitorVolume: typeof parsed.monitorVolume === 'number' ? parsed.monitorVolume : undefined,
      flipStrings: typeof parsed.flipStrings === 'boolean' ? parsed.flipStrings : undefined,
      instrumentEchoCancellation:
        typeof parsed.instrumentEchoCancellation === 'boolean'
          ? parsed.instrumentEchoCancellation
          : undefined,
    };
  } catch {
    return {};
  }
}

function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, '0')}`;
}

function createDefaultMix(song: ParsedSong): TrackMixState[] {
  return song.tracks.map((t) => ({
    muted: Boolean(t.defaultMuted),
    solo: false,
    volume:
      t.category === 'vocal'
        ? 0.85
        : t.category === 'drums'
          ? 0.72
          : t.category === 'bass'
            ? 0.82
            : t.category === 'piano'
              ? 0.76
              : 0.68,
  }));
}

export default function App() {
  // Song & Practice Mode state
  const [song, setSong] = useState<ParsedSong | null>(null);
  const [customSongs, setCustomSongs] = useState<StoredCustomSong[]>([]);
  const [activeSongId, setActiveSongId] = useState<string>(DEFAULT_BUILTIN_SONG_ID);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [practiceMode, setPracticeMode] = useState<PracticeMode>('vocal');

  // Playback & Mix state
  const [activeTrackIndex, setActiveTrackIndex] = useState<number>(0);
  const [mixStates, setMixStates] = useState<TrackMixState[]>([]);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [countInBeat, setCountInBeat] = useState<number | null>(null);
  const [loopSectionId, setLoopSectionId] = useState<string | null>(null);
  const [settings, setSettings] = useState<PracticeSettings>(() => ({
    ...DEFAULT_SETTINGS,
    ...loadSavedAudioSettings(),
  }));

  // Audio devices & Mic/Interface UI telemetry (throttled ~18Hz)
  const [audioDevices, setAudioDevices] = useState<AudioDeviceOption[]>([]);
  const [micState, setMicState] = useState<MicState>('idle');
  const [micError, setMicError] = useState<string | null>(null);
  const [activeDeviceLabel, setActiveDeviceLabel] = useState<string>('');
  const [uiSongTime, setUiSongTime] = useState<number>(0);
  const [liveNoteLabel, setLiveNoteLabel] = useState<string | null>(null);
  const [liveMidi, setLiveMidi] = useState<number | null>(null);
  const [liveFrequency, setLiveFrequency] = useState<number | null>(null);
  const [liveCents, setLiveCents] = useState<number>(0);
  const [liveRms, setLiveRms] = useState<number>(0);
  const [liveStatus, setLiveStatus] = useState<PitchSample['status']>('unvoiced');
  const [summary, setSummary] = useState<ScoreSummary>({
    accuracyPercent: 0,
    notesPassed: 0,
    notesAttempted: 0,
    totalVocalNotes: 0,
    currentStreak: 0,
    bestStreak: 0,
    stars: 0,
  });
  const [trackActivity, setTrackActivity] = useState<number[]>([]);

  // Drawers / Modals
  const [mixerOpen, setMixerOpen] = useState(false);
  const [sheetTab, setSheetTab] = useState<'sections' | 'settings' | null>(null);
  const [audioSetupOpen, setAudioSetupOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [scoreModalOpen, setScoreModalOpen] = useState(false);

  // Audio engines & mutable high-frequency refs
  const synthRef = useRef<MidiSynthEngine | null>(null);
  const micRef = useRef<MicrophonePitchEngine | null>(null);
  const vocalScorerRef = useRef<VocalScoringEngine>(new VocalScoringEngine());
  const tabScorerRef = useRef<TabScoringEngine>(new TabScoringEngine());
  const latestSampleRef = useRef<PitchSample | null>(null);
  const activityRef = useRef<number[]>([]);

  const settingsRef = useRef<PracticeSettings>(settings);
  settingsRef.current = settings;
  const isPlayingRef = useRef<boolean>(isPlaying);
  isPlayingRef.current = isPlaying;
  const micStateRef = useRef<MicState>(micState);
  micStateRef.current = micState;
  const practiceModeRef = useRef<PracticeMode>(practiceMode);
  practiceModeRef.current = practiceMode;
  const audioDevicesRef = useRef<AudioDeviceOption[]>(audioDevices);
  audioDevicesRef.current = audioDevices;

  // Initialize engines once
  if (!synthRef.current) {
    synthRef.current = new MidiSynthEngine();
  }
  if (!micRef.current) {
    micRef.current = new MicrophonePitchEngine();
  }

  const refreshAudioDevices = useCallback(async () => {
    const list = await listAudioDevices();
    setAudioDevices(list);
  }, []);

  // Persist audio/fretboard preferences cleanly
  useEffect(() => {
    try {
      window.localStorage.setItem(
        AUDIO_PREFS_KEY,
        JSON.stringify({
          inputDeviceId: settings.inputDeviceId,
          outputDeviceId: settings.outputDeviceId,
          directMonitoring: settings.directMonitoring,
          monitorVolume: settings.monitorVolume,
          flipStrings: settings.flipStrings,
          instrumentEchoCancellation: settings.instrumentEchoCancellation,
        })
      );
    } catch {
      // ignore storage quota / private mode
    }
  }, [
    settings.inputDeviceId,
    settings.outputDeviceId,
    settings.directMonitoring,
    settings.monitorVolume,
    settings.flipStrings,
    settings.instrumentEchoCancellation,
  ]);

  // Listen to USB audio hot-plug (e.g. plugging in iRig HD2)
  useEffect(() => {
    void refreshAudioDevices();
    const md = navigator.mediaDevices;
    if (!md?.addEventListener) return;
    const onChange = () => void refreshAudioDevices();
    md.addEventListener('devicechange', onChange);
    return () => md.removeEventListener('devicechange', onChange);
  }, [refreshAudioDevices]);

  // Helper to resolve best track index for a song + mode
  const getDefaultTrackForMode = useCallback((parsed: ParsedSong, mode: PracticeMode): number => {
    if (mode === 'guitar') return parsed.defaultGuitarTrackIndex;
    if (mode === 'bass') return parsed.defaultBassTrackIndex;
    return parsed.defaultVocalTrackIndex;
  }, []);

  // Helper to start/restart audio input with current mode & iRig HD2 preferences
  const startAudioInput = useCallback(
    async (overrideMode?: PracticeMode) => {
      const mic = micRef.current;
      if (!mic) return false;
      const mode = overrideMode ?? practiceModeRef.current;
      const cfg = settingsRef.current;

      // Auto-prefer detected iRig HD2 input when playing Guitar/Bass and user hasn't picked another explicit device
      let chosenInputId = cfg.inputDeviceId;
      if (mode !== 'vocal' && (!chosenInputId || chosenInputId === 'default')) {
        const iRigIn = audioDevicesRef.current.find((d) => d.kind === 'audioinput' && d.isIRig);
        if (iRigIn) {
          chosenInputId = iRigIn.deviceId;
        }
      }

      setMicState('requesting');
      setMicError(null);

      const ok = await mic.start({
        mode,
        deviceId: chosenInputId,
        outputDeviceId: cfg.outputDeviceId,
        echoCancellation:
          mode === 'vocal' ? cfg.echoCancellation : cfg.instrumentEchoCancellation,
        directMonitoring: cfg.directMonitoring,
        monitorVolume: cfg.monitorVolume,
      });

      setMicState(ok ? 'active' : 'error');
      setMicError(ok ? null : mic.getError());
      setActiveDeviceLabel(ok ? mic.getActiveDeviceLabel() : '');

      // Now that browser audio permission is granted, refresh labels (reveals "iRig HD 2" etc.)
      if (ok) {
        void refreshAudioDevices();
      }
      return ok;
    },
    [refreshAudioDevices]
  );

  // Load a parsed song into synth + scoring engines
  const activateParsedSong = useCallback(
    (parsed: ParsedSong) => {
      const defaultMix = createDefaultMix(parsed);
      const tIdx = getDefaultTrackForMode(parsed, practiceModeRef.current);
      setSong(parsed);
      setActiveSongId(parsed.id);
      setActiveTrackIndex(tIdx);
      setMixStates(defaultMix);
      setLoopSectionId(null);
      setIsPlaying(false);
      setCountInBeat(null);
      setUiSongTime(0);
      setScoreModalOpen(false);

      activityRef.current = new Array(parsed.tracks.length).fill(0);
      setTrackActivity([...activityRef.current]);

      synthRef.current?.loadSong(parsed, defaultMix);
      synthRef.current?.setSpeed(settingsRef.current.speed);
      synthRef.current?.setTranspose(settingsRef.current.transpose);
      synthRef.current?.setVocalOctaveShift(
        practiceModeRef.current === 'vocal' ? settingsRef.current.vocalOctaveShift : 0,
        practiceModeRef.current === 'vocal' ? tIdx : null
      );
      synthRef.current?.setMetronome(settingsRef.current.metronome);
      void synthRef.current?.setOutputDevice(settingsRef.current.outputDeviceId);

      const vNotes = parsed.tracks[tIdx]?.notes ?? [];
      vocalScorerRef.current.setVocalNotes(vNotes);
      tabScorerRef.current.reset();
      setSummary(
        practiceModeRef.current === 'vocal'
          ? vocalScorerRef.current.getSummary()
          : tabScorerRef.current.getSummary()
      );
    },
    [getDefaultTrackForMode]
  );

  // Load any built-in song (Underneath the Tree, Californication, ...) from public/songs
  const loadBuiltInSong = useCallback(
    async (songId: string = DEFAULT_BUILTIN_SONG_ID) => {
      const entry = findBuiltInSong(songId) ?? BUILT_IN_SONGS[0];
      try {
        setLoadError(null);
        const res = await fetch(entry.midiUrl);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buf = await res.arrayBuffer();
        const parsed = parseMidiBuffer(buf, {
          id: entry.id,
          title: entry.title,
          artist: entry.artist,
          keyLabel: entry.keyLabel,
          isBuiltIn: true,
        });
        entry.enrich(parsed);
        activateParsedSong(parsed);
      } catch (err) {
        setLoadError(
          `Standard-MIDI „${entry.title}“ konnte nicht geladen werden (${err instanceof Error ? err.message : 'Unbekannter Fehler'}).`
        );
      }
    },
    [activateParsedSong]
  );

  useEffect(() => {
    void loadBuiltInSong();
    void listStoredSongs().then(setCustomSongs);

    return () => {
      synthRef.current?.dispose();
      micRef.current?.stop();
    };
  }, [loadBuiltInSong]);

  // Wire synth callbacks
  useEffect(() => {
    synthRef.current?.setCallbacks({
      onCountIn: (beat) => setCountInBeat(beat),
      onTrackActivity: (trackIdx, vel) => {
        if (trackIdx < activityRef.current.length) {
          activityRef.current[trackIdx] = Math.max(activityRef.current[trackIdx], vel);
        }
      },
      onLoopRestart: () => {
        vocalScorerRef.current.reset();
        tabScorerRef.current.reset();
        setSummary(
          practiceModeRef.current === 'vocal'
            ? vocalScorerRef.current.getSummary()
            : tabScorerRef.current.getSummary()
        );
      },
      onEnded: () => {
        setIsPlaying(false);
        setSummary(
          practiceModeRef.current === 'vocal'
            ? vocalScorerRef.current.getSummary()
            : tabScorerRef.current.getSummary()
        );
        setScoreModalOpen(true);
      },
    });
  }, []);

  // Sync scalar settings to synth & mic engines
  useEffect(() => {
    synthRef.current?.setSpeed(settings.speed);
    synthRef.current?.setTranspose(settings.transpose);
    synthRef.current?.setVocalOctaveShift(
      practiceMode === 'vocal' ? settings.vocalOctaveShift : 0,
      practiceMode === 'vocal' ? activeTrackIndex : null
    );
    synthRef.current?.setMetronome(settings.metronome);
    micRef.current?.setSensitivity(settings.micSensitivity);
    micRef.current?.setDirectMonitoring(settings.directMonitoring, settings.monitorVolume);
  }, [
    settings.speed,
    settings.transpose,
    settings.vocalOctaveShift,
    settings.metronome,
    settings.micSensitivity,
    settings.directMonitoring,
    settings.monitorVolume,
    practiceMode,
    activeTrackIndex,
  ]);

  // Sync audio output sink (e.g., iRig HD2 3.5mm jack vs Laptop speakers)
  useEffect(() => {
    void synthRef.current?.setOutputDevice(settings.outputDeviceId);
    void micRef.current?.setOutputDevice(settings.outputDeviceId);
  }, [settings.outputDeviceId]);

  // Restart active audio input seamlessly when input device or echo cancellation changes
  const prevInputConfigRef = useRef({
    echo: settings.echoCancellation,
    instEcho: settings.instrumentEchoCancellation,
    inputDeviceId: settings.inputDeviceId,
  });
  useEffect(() => {
    const prev = prevInputConfigRef.current;
    const changed =
      prev.echo !== settings.echoCancellation ||
      prev.instEcho !== settings.instrumentEchoCancellation ||
      prev.inputDeviceId !== settings.inputDeviceId;
    if (changed) {
      prevInputConfigRef.current = {
        echo: settings.echoCancellation,
        instEcho: settings.instrumentEchoCancellation,
        inputDeviceId: settings.inputDeviceId,
      };
      if (micStateRef.current === 'active') {
        void startAudioInput();
      }
    }
  }, [
    settings.echoCancellation,
    settings.instrumentEchoCancellation,
    settings.inputDeviceId,
    startAudioInput,
  ]);

  // Active track notes & mapped Guitar/Bass tablature
  const activeTrackNotes = useMemo(() => {
    if (!song) return [];
    return song.tracks[activeTrackIndex]?.notes ?? [];
  }, [song, activeTrackIndex]);

  const mappedTab = useMemo(() => {
    if (!song || practiceMode === 'vocal') return null;
    return mapNotesToTab(activeTrackNotes, practiceMode, settings.transpose, song.chords);
  }, [song, activeTrackNotes, practiceMode, settings.transpose]);

  // Keep scoring engines synced with active track / mode / transpose
  useEffect(() => {
    if (!song) return;
    if (practiceMode === 'vocal') {
      vocalScorerRef.current.setVocalNotes(activeTrackNotes);
      setSummary(vocalScorerRef.current.getSummary());
    } else if (mappedTab) {
      tabScorerRef.current.setGroups(mappedTab.groups);
      setSummary(tabScorerRef.current.getSummary());
    }
  }, [song, practiceMode, activeTrackNotes, mappedTab]);

  // Switch between Gesang / Gitarre / E-Bass
  const handleSwitchPracticeMode = useCallback(
    (nextMode: PracticeMode) => {
      if (nextMode === practiceMode) return;
      setPracticeMode(nextMode);
      practiceModeRef.current = nextMode;
      setScoreModalOpen(false);

      if (song) {
        const nextTrackIdx = getDefaultTrackForMode(song, nextMode);
        setActiveTrackIndex(nextTrackIdx);
        const t = song.tracks[nextTrackIdx];
        if (t && nextMode === 'vocal') {
          setSong((prev) =>
            prev ? { ...prev, vocalMinPitch: t.minPitch, vocalMaxPitch: t.maxPitch } : prev
          );
        }
      }

      // Seamlessly reconfigure active audio input DSP (e.g. 4096-pt bass pipeline vs vocal)
      if (micStateRef.current === 'active') {
        void startAudioInput(nextMode);
      }
    },
    [practiceMode, song, getDefaultTrackForMode, startAudioInput]
  );

  // Select any track as the active practice track (and keep exclusive variants like Gitarre 1 Leicht/Ganz einfach mutually exclusive in the mix)
  const handleSelectPracticeTrack = useCallback(
    (idx: number) => {
      if (!song || !song.tracks[idx]) return;
      const prevTrack = song.tracks[activeTrackIndex];
      const nextTrack = song.tracks[idx];
      setActiveTrackIndex(idx);

      if (nextTrack.exclusiveGroup) {
        setMixStates((prev) => {
          const prevAnySolo = prev.some((m) => m.solo);
          const sameGroupSwitch = prevTrack?.exclusiveGroup === nextTrack.exclusiveGroup;
          const prevWasAudible =
            prev[activeTrackIndex] !== undefined
              ? prevAnySolo
                ? prev[activeTrackIndex].solo
                : !prev[activeTrackIndex].muted
              : true;
          const nextShouldBeAudible = sameGroupSwitch ? prevWasAudible : true;

          const next = prev.map((m, i) => {
            const tr = song.tracks[i];
            if (!tr || tr.exclusiveGroup !== nextTrack.exclusiveGroup) return m;
            if (i === idx) {
              return prevAnySolo
                ? { ...m, solo: nextShouldBeAudible, muted: false }
                : { ...m, muted: !nextShouldBeAudible };
            }
            return { ...m, muted: true, solo: false };
          });
          synthRef.current?.setMixStates(next);
          return next;
        });
      }

      if (practiceMode === 'vocal') {
        setSong((prev) =>
          prev ? { ...prev, vocalMinPitch: nextTrack.minPitch, vocalMaxPitch: nextTrack.maxPitch } : prev
        );
      }
    },
    [song, activeTrackIndex, practiceMode]
  );

  // Available guitar tracks for quick 1-tap switching (sorted easiest -> chords)
  const guitarTracks = useMemo(() => {
    if (!song) return [];
    const list = song.tracks.filter(
      (t) => !t.isDrum && (t.category === 'guitar-acoustic' || t.category === 'guitar-electric')
    );
    const rank = (name: string): number => {
      const l = name.toLowerCase();
      if (l.includes('ganz einfach')) return 0;
      if (l.includes('leicht')) return 1;
      if (l.includes('rhythmus') || l.includes('rhythm')) return 1;
      if (l.includes('akkord') || l.includes('triad')) return 2;
      if (l.includes('solo')) return 3;
      return 4;
    };
    return [...list].sort((a, b) => rank(a.displayName) - rank(b.displayName) || a.index - b.index);
  }, [song]);

  // Sync loop range to synth
  const loopRange = useMemo(() => {
    if (!song || !loopSectionId) return null;
    const sec = song.sections.find((s) => s.id === loopSectionId);
    if (!sec) return null;
    return { start: sec.startTime, end: sec.endTime };
  }, [song, loopSectionId]);

  useEffect(() => {
    synthRef.current?.setLoopRange(loopRange);
  }, [loopRange]);

  // Real-time 60fps pitch/chord detection + scoring loop (UI throttled to ~18fps)
  useEffect(() => {
    let rafId = 0;
    let lastUiSync = 0;

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      const synth = synthRef.current;
      const mic = micRef.current;
      if (!synth || !mic) return;

      const songTime = synth.getCurrentSongTime();
      const playing = isPlayingRef.current;
      const mode = practiceModeRef.current;
      const pitchRes = mic.sample();

      let sample: PitchSample;
      if (mode === 'vocal') {
        const res = vocalScorerRef.current.recordFrame({
          songTime,
          isPlaying: playing,
          sungMidi: pitchRes.midi,
          frequency: pitchRes.frequency,
          clarity: pitchRes.clarity,
          rms: pitchRes.rms,
          transpose: settingsRef.current.transpose,
          octaveShift: settingsRef.current.vocalOctaveShift,
          tolerance: settingsRef.current.tolerance,
          octaveAgnostic: settingsRef.current.octaveAgnostic,
        });
        sample = res.sample;
      } else {
        const res = tabScorerRef.current.recordFrame({
          songTime,
          isPlaying: playing,
          playedMidi: pitchRes.midi,
          frequency: pitchRes.frequency,
          clarity: pitchRes.clarity,
          rms: pitchRes.rms,
          timeDomainBuffer: mic.getTimeDomainBuffer(),
          sampleRate: mic.getSampleRate(),
          minRms: settingsRef.current.micSensitivity,
          tolerance: settingsRef.current.tolerance,
          octaveAgnostic: settingsRef.current.octaveAgnostic,
        });
        sample = res.sample;
      }

      latestSampleRef.current = sample;

      // Decay mixer activity LEDs smoothly
      for (let i = 0; i < activityRef.current.length; i++) {
        if (activityRef.current[i] > 0.01) {
          activityRef.current[i] *= 0.86;
        } else {
          activityRef.current[i] = 0;
        }
      }

      // Update React UI state at ~18Hz
      if (now - lastUiSync >= 55) {
        lastUiSync = now;
        setUiSongTime(songTime);
        setLiveRms(pitchRes.rms);
        setLiveMidi(pitchRes.midi);
        setLiveFrequency(pitchRes.frequency);
        setLiveCents(pitchRes.centsFromNearest);
        setLiveStatus(sample.status);
        setLiveNoteLabel(
          pitchRes.midi !== null ? `${midiToNoteName(Math.round(pitchRes.midi))}` : null
        );
        if (playing) {
          setSummary(
            mode === 'vocal'
              ? vocalScorerRef.current.getSummary()
              : tabScorerRef.current.getSummary()
          );
        }
        if (activityRef.current.length > 0) {
          setTrackActivity([...activityRef.current]);
        }
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  // Audio Input (Mic / iRig HD2) toggle
  const toggleMic = useCallback(async () => {
    const mic = micRef.current;
    if (!mic) return;
    if (micState === 'active') {
      mic.stop();
      setMicState('idle');
      setMicError(null);
      setActiveDeviceLabel('');
      latestSampleRef.current = null;
      return;
    }
    await startAudioInput();
  }, [micState, startAudioInput]);

  // Play / Pause
  const togglePlay = useCallback(async () => {
    const synth = synthRef.current;
    if (!synth || !song) return;

    if (synth.getIsPlaying()) {
      synth.pause();
      setIsPlaying(false);
      setCountInBeat(null);
      return;
    }

    // Auto-activate microphone / iRig input on first Play if idle
    if (
      micStateRef.current === 'idle' &&
      typeof navigator.mediaDevices?.getUserMedia === 'function'
    ) {
      await startAudioInput();
    }

    const curTime = synth.getCurrentSongTime();
    if (curTime >= song.duration - 0.2) {
      synth.seek(loopRange ? loopRange.start : 0);
      vocalScorerRef.current.reset();
      tabScorerRef.current.reset();
      setSummary(
        practiceModeRef.current === 'vocal'
          ? vocalScorerRef.current.getSummary()
          : tabScorerRef.current.getSummary()
      );
    }

    setScoreModalOpen(false);
    setIsPlaying(true);
    const shouldCountIn =
      settingsRef.current.countIn &&
      (curTime < 0.1 || (loopRange !== null && Math.abs(curTime - loopRange.start) < 0.1));
    synth.play(shouldCountIn);
  }, [song, loopRange, startAudioInput]);

  const handleRestart = useCallback(() => {
    const synth = synthRef.current;
    if (!synth) return;
    const target = loopRange ? loopRange.start : 0;
    const wasPlaying = synth.getIsPlaying();
    synth.pause();
    synth.seek(target);
    vocalScorerRef.current.reset();
    tabScorerRef.current.reset();
    setSummary(
      practiceModeRef.current === 'vocal'
        ? vocalScorerRef.current.getSummary()
        : tabScorerRef.current.getSummary()
    );
    setUiSongTime(target);
    setScoreModalOpen(false);
    if (wasPlaying) {
      setIsPlaying(true);
      synth.play(settingsRef.current.countIn);
    } else {
      setIsPlaying(false);
    }
  }, [loopRange]);

  const handleSeek = useCallback((targetTime: number) => {
    const synth = synthRef.current;
    if (!synth) return;
    synth.seek(targetTime);
    vocalScorerRef.current.resetFromTime(targetTime);
    tabScorerRef.current.resetFromTime(targetTime);
    setSummary(
      practiceModeRef.current === 'vocal'
        ? vocalScorerRef.current.getSummary()
        : tabScorerRef.current.getSummary()
    );
    setUiSongTime(targetTime);
  }, []);

  const handleJumpToSection = useCallback((sec: SongSection) => {
    const synth = synthRef.current;
    if (!synth) return;
    const wasPlaying = synth.getIsPlaying();
    synth.pause();
    synth.seek(sec.startTime);
    vocalScorerRef.current.reset();
    tabScorerRef.current.reset();
    setSummary(
      practiceModeRef.current === 'vocal'
        ? vocalScorerRef.current.getSummary()
        : tabScorerRef.current.getSummary()
    );
    setUiSongTime(sec.startTime);
    if (wasPlaying) {
      setIsPlaying(true);
      synth.play(settingsRef.current.countIn);
    }
  }, []);

  const handleToggleLoopSection = useCallback(
    (sec: SongSection) => {
      if (loopSectionId === sec.id) {
        setLoopSectionId(null);
        return;
      }
      setLoopSectionId(sec.id);
      const synth = synthRef.current;
      if (synth) {
        const cur = synth.getCurrentSongTime();
        if (cur < sec.startTime || cur > sec.endTime) {
          synth.seek(sec.startTime);
          vocalScorerRef.current.reset();
          tabScorerRef.current.reset();
          setUiSongTime(sec.startTime);
        }
      }
    },
    [loopSectionId]
  );

  // Mixer handlers
  const updateMix = useCallback((updater: (prev: TrackMixState[]) => TrackMixState[]) => {
    setMixStates((prev) => {
      const next = updater(prev);
      synthRef.current?.setMixStates(next);
      return next;
    });
  }, []);

  const handleToggleMute = useCallback(
    (idx: number) => {
      updateMix((prev) =>
        prev.map((m, i) => {
          if (i !== idx) return m;
          const anySolo = prev.some((x) => x.solo);
          if (anySolo) {
            return { ...m, solo: !m.solo, muted: false };
          }
          return { ...m, muted: !m.muted };
        })
      );
    },
    [updateMix]
  );

  const handleToggleSolo = useCallback(
    (idx: number) => {
      updateMix((prev) =>
        prev.map((m, i) => (i === idx ? { ...m, solo: !m.solo, muted: false } : m))
      );
    },
    [updateMix]
  );

  const handleVolumeChange = useCallback(
    (idx: number, volume: number) => {
      updateMix((prev) => prev.map((m, i) => (i === idx ? { ...m, volume } : m)));
    },
    [updateMix]
  );

  const handleApplyPreset = useCallback(
    (preset: 'all' | 'karaoke' | 'piano' | 'vocal-only') => {
      if (!song) return;
      updateMix((prev) =>
        prev.map((m, i) => {
          const track = song.tracks[i];
          if (!track) return m;
          if (preset === 'all') {
            const activeTr = song.tracks[activeTrackIndex];
            const muteAlternate =
              Boolean(track.defaultMuted && i !== activeTrackIndex) ||
              Boolean(
                activeTr?.exclusiveGroup &&
                  track.exclusiveGroup === activeTr.exclusiveGroup &&
                  i !== activeTrackIndex
              );
            return { ...m, muted: muteAlternate, solo: false };
          }
          if (preset === 'karaoke') {
            return { ...m, muted: i === activeTrackIndex, solo: false };
          }
          if (preset === 'piano') {
            const hasPiano = song.tracks.some((tr) => tr.category === 'piano');
            if (hasPiano) {
              return { ...m, muted: track.category !== 'piano', solo: false };
            }
            return { ...m, muted: track.category !== 'bass' && !track.isDrum, solo: false };
          }
          return { ...m, muted: i !== activeTrackIndex, solo: false };
        })
      );
    },
    [song, activeTrackIndex, updateMix]
  );

  // Quick one-tap Active Guide Track toggle right in the main bottom bar
  const anySolo = mixStates.some((m) => m.solo);
  const guideTrackAudible = useMemo(() => {
    const m = mixStates[activeTrackIndex];
    if (!m) return true;
    return anySolo ? m.solo : !m.muted;
  }, [mixStates, activeTrackIndex, anySolo]);

  const toggleGuideTrack = useCallback(() => {
    handleToggleMute(activeTrackIndex);
  }, [handleToggleMute, activeTrackIndex]);

  const audibleTrackCount = useMemo(() => {
    return mixStates.filter((m) => (anySolo ? m.solo : !m.muted)).length;
  }, [mixStates, anySolo]);

  const iRigConnected = useMemo(
    () => audioDevices.some((d) => d.isIRig),
    [audioDevices]
  );

  // Custom song import & selection
  const handleImportMidi = useCallback(
    async (midiFile: File, lrcFile?: File) => {
      const midiData = await midiFile.arrayBuffer();
      const lrcText = lrcFile ? await lrcFile.text() : undefined;
      const cleanTitle = midiFile.name.replace(/\.(mid|midi)$/i, '').replace(/[_-]+/g, ' ').trim();
      const id = `custom-${Date.now()}`;

      const parsed = parseMidiBuffer(midiData, {
        id,
        title: cleanTitle || 'Eigenes Lied',
        isBuiltIn: false,
      });
      if (lrcText) {
        parsed.lyricLines = parseLrcLyrics(lrcText);
      }

      const record: StoredCustomSong = {
        id,
        title: parsed.title,
        midiData,
        lrcText,
        addedAt: Date.now(),
      };
      await saveStoredSong(record);
      setCustomSongs((prev) => [record, ...prev]);
      activateParsedSong(parsed);
    },
    [activateParsedSong]
  );

  const handleSelectSong = useCallback(
    async (id: string) => {
      if (findBuiltInSong(id)) {
        await loadBuiltInSong(id);
        return;
      }
      const found = customSongs.find((c) => c.id === id);
      if (!found) return;
      const parsed = parseMidiBuffer(found.midiData, {
        id: found.id,
        title: found.title,
        artist: found.artist,
        isBuiltIn: false,
      });
      if (found.lrcText) {
        parsed.lyricLines = parseLrcLyrics(found.lrcText);
      }
      activateParsedSong(parsed);
    },
    [customSongs, loadBuiltInSong, activateParsedSong]
  );

  const handleDeleteCustomSong = useCallback(
    async (id: string) => {
      await deleteStoredSong(id);
      setCustomSongs((prev) => prev.filter((c) => c.id !== id));
      if (activeSongId === id) {
        await loadBuiltInSong();
      }
    },
    [activeSongId, loadBuiltInSong]
  );

  // Keyboard shortcuts for convenient laptop / iPad-keyboard practice
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'Space') {
        e.preventDefault();
        void togglePlay();
      } else if (e.key === 'l' || e.key === 'L') {
        setSettings((s) => ({ ...s, showLyrics: !s.showLyrics }));
      } else if (e.key === 'm' || e.key === 'M') {
        toggleGuideTrack();
      } else if (e.key === 'ArrowLeft' && song) {
        handleSeek(Math.max(0, (synthRef.current?.getCurrentSongTime() ?? 0) - 5));
      } else if (e.key === 'ArrowRight' && song) {
        handleSeek(Math.min(song.duration, (synthRef.current?.getCurrentSongTime() ?? 0) + 5));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [togglePlay, toggleGuideTrack, handleSeek, song]);

  // Derived current section & bar
  const currentSection = useMemo(() => {
    if (!song) return null;
    for (let i = song.sections.length - 1; i >= 0; i--) {
      if (uiSongTime >= song.sections[i].startTime - 0.05) return song.sections[i];
    }
    return song.sections[0] ?? null;
  }, [song, uiSongTime]);

  const currentBar = useMemo(() => {
    if (!song) return 1;
    const beatsPerBar = song.timeSignatures[0]?.numerator ?? 4;
    const secPerBar = (60 / song.initialBpm) * beatsPerBar;
    return Math.min(song.totalBars, Math.floor(uiSongTime / secPerBar) + 1);
  }, [song, uiSongTime]);

  const libraryItems = useMemo(
    () => [
      ...BUILT_IN_SONGS.map((b) => ({
        id: b.id,
        title: b.title,
        artist: b.artist,
        keyLabel: b.keyLabel,
        isBuiltIn: true,
      })),
      ...customSongs.map((c) => ({
        id: c.id,
        title: c.title,
        artist: c.artist,
        isBuiltIn: false,
      })),
    ],
    [customSongs]
  );

  const loopedSection = useMemo(
    () => song?.sections.find((s) => s.id === loopSectionId) ?? null,
    [song, loopSectionId]
  );

  const getSongTimeCallback = useCallback(() => synthRef.current?.getCurrentSongTime() ?? 0, []);
  const getLatestSampleCallback = useCallback(() => latestSampleRef.current, []);

  const activeGuideShortLabel =
    practiceMode === 'guitar' ? 'Gitarre' : practiceMode === 'bass' ? 'E-Bass' : 'Gesang';

  return (
    <div className="h-[100dvh] w-full flex flex-col bg-[#090d1a] text-slate-100 overflow-hidden select-none">
      {/* TOP BAR */}
      <header className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-2.5 sm:px-4 py-2 bg-[#0c1224]/95 border-b border-slate-800/80 pt-[max(0.5rem,env(safe-area-inset-top))]">
        {/* Left: Song selector pill + current section */}
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setLibraryOpen(true)}
            className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-slate-800/80 hover:bg-slate-700/80 border border-slate-700/70 transition min-w-0 active:scale-[0.98]"
            title="Lied wechseln oder MIDI laden"
          >
            <div className="w-6 h-6 rounded-lg bg-gradient-to-br from-emerald-400 to-cyan-500 flex items-center justify-center shrink-0 text-slate-950">
              <Music2 className="w-3.5 h-3.5" />
            </div>
            <div className="text-left min-w-0 max-w-[130px] sm:max-w-[200px]">
              <div className="text-xs sm:text-sm font-bold text-white truncate leading-tight">
                {song ? song.title : 'Lädt…'}
              </div>
              <div className="text-[10px] text-slate-400 truncate leading-tight flex items-center gap-1.5">
                <span className="truncate">{currentSection?.name ?? 'Intro'}</span>
                <span className="text-slate-600">•</span>
                <span className="shrink-0">T. {currentBar}</span>
              </div>
            </div>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          </button>
        </div>

        {/* Center: Practice Mode Switcher (Gesang | Gitarre | E-Bass) */}
        <div
          className="order-3 sm:order-2 w-full sm:w-auto flex items-center justify-center bg-slate-900/90 p-1 rounded-xl border border-slate-800"
          role="tablist"
          aria-label="Übe-Modus wählen"
        >
          {(
            [
              {
                id: 'vocal' as PracticeMode,
                label: 'Gesang',
                icon: <Mic className="w-3.5 h-3.5" />,
                activeClass: 'bg-emerald-500 text-slate-950 shadow-sm',
              },
              {
                id: 'guitar' as PracticeMode,
                label: 'Gitarre',
                icon: <Guitar className="w-3.5 h-3.5" />,
                activeClass: 'bg-amber-400 text-slate-950 shadow-sm',
              },
              {
                id: 'bass' as PracticeMode,
                label: 'E-Bass',
                icon: <Radio className="w-3.5 h-3.5" />,
                activeClass: 'bg-violet-400 text-slate-950 shadow-sm',
              },
            ] as const
          ).map((item) => {
            const active = practiceMode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleSwitchPracticeMode(item.id)}
                className={`flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold transition ${
                  active ? item.activeClass : 'text-slate-400 hover:text-white'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Right: Score + iRig/Audio Setup + Live Input Toggle */}
        <div className="order-2 sm:order-3 flex items-center gap-1.5 shrink-0">
          {/* Live Score Pill */}
          {summary.notesAttempted > 0 && (
            <button
              type="button"
              onClick={() => setScoreModalOpen(true)}
              className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-800/80 border border-slate-700/70 text-xs font-bold"
              title="Aktuelle Wertung anzeigen"
            >
              <span className="text-emerald-400">{summary.accuracyPercent}%</span>
              {summary.currentStreak >= 2 && (
                <span className="flex items-center gap-0.5 text-amber-400">
                  <Flame className="w-3.5 h-3.5 fill-amber-400" />
                  {summary.currentStreak}
                </span>
              )}
            </button>
          )}

          {/* iRig HD2 / Audio Routing & Chromatic Tuner Button */}
          <button
            type="button"
            onClick={() => {
              void refreshAudioDevices();
              setAudioSetupOpen(true);
            }}
            className={`relative flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-bold transition active:scale-95 ${
              iRigConnected || settings.directMonitoring
                ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300'
                : 'bg-slate-800/90 hover:bg-slate-700 border-slate-700 text-slate-200'
            }`}
            title="iRig HD2, Audio-Ausgang & Stimmgerät öffnen"
          >
            <Cable className="w-3.5 h-3.5" />
            <span className="hidden md:inline">
              {practiceMode === 'vocal' ? 'Audio' : iRigConnected ? 'iRig' : 'iRig / Tuner'}
            </span>
            {iRigConnected && (
              <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
            )}
          </button>

          {/* Input Toggle & Live Pitch Readout */}
          <button
            type="button"
            onClick={() => void toggleMic()}
            className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl border text-xs font-bold transition active:scale-95 ${
              micState === 'active'
                ? liveStatus === 'hit'
                  ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300 shadow-[0_0_12px_rgba(52,211,153,0.3)]'
                  : 'bg-sky-500/15 border-sky-500/40 text-sky-200'
                : micState === 'error'
                  ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                  : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
            }`}
            title={
              practiceMode === 'vocal'
                ? 'Mikrofon ein-/ausschalten'
                : 'iRig / Instrument-Eingang ein-/ausschalten'
            }
          >
            {micState === 'active' ? (
              <>
                <span className="relative flex h-2.5 w-2.5">
                  <span
                    className={`absolute inline-flex h-full w-full rounded-full opacity-75 ${
                      liveRms > settings.micSensitivity ? 'animate-ping bg-emerald-400' : 'bg-sky-400/50'
                    }`}
                  />
                  <span
                    className={`relative inline-flex rounded-full h-2.5 w-2.5 ${
                      liveStatus === 'hit' ? 'bg-emerald-400' : 'bg-sky-400'
                    }`}
                  />
                </span>
                {practiceMode === 'vocal' ? (
                  <Mic className="w-3.5 h-3.5" />
                ) : (
                  <Guitar className="w-3.5 h-3.5" />
                )}
                <span className="font-mono min-w-[2.2rem] text-center">
                  {liveNoteLabel ?? 'Hört…'}
                </span>
              </>
            ) : (
              <>
                <MicOff className="w-3.5 h-3.5 text-slate-400" />
                <span>
                  {micState === 'requesting'
                    ? 'Startet…'
                    : practiceMode === 'vocal'
                      ? 'Mikro an'
                      : 'Eingang an'}
                </span>
              </>
            )}
          </button>
        </div>
      </header>

      {/* Optional Mic Error or Load Error Banner */}
      {(micError || loadError) && (
        <div className="shrink-0 flex items-center justify-between gap-3 px-4 py-2 bg-rose-950/80 border-b border-rose-500/35 text-xs text-rose-200">
          <span>{micError ?? loadError}</span>
          <button
            type="button"
            onClick={() => {
              setMicError(null);
              setLoadError(null);
            }}
            className="p-1 rounded-lg hover:bg-rose-900/60"
            aria-label="Hinweis schließen"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* MAIN STAGE: Vocal PitchHighway OR Yousician-Style Guitar/Bass FretboardHighway */}
      <main className="relative flex-1 min-h-0 w-full">
        {song ? (
          practiceMode === 'vocal' ? (
            <PitchHighway
              song={song}
              vocalNotes={activeTrackNotes}
              scoringEngine={vocalScorerRef.current}
              getSongTime={getSongTimeCallback}
              getLatestSample={getLatestSampleCallback}
              isPlaying={isPlaying}
              settings={settings}
              countInBeat={countInBeat}
              loopRange={loopRange}
              onSeekToTime={handleSeek}
            />
          ) : mappedTab ? (
            <FretboardHighway
              mode={practiceMode}
              song={song}
              strings={mappedTab.strings}
              groups={mappedTab.groups}
              scoringEngine={tabScorerRef.current}
              getSongTime={getSongTimeCallback}
              getLatestSample={getLatestSampleCallback}
              isPlaying={isPlaying}
              settings={settings}
              countInBeat={countInBeat}
              loopRange={loopRange}
              onSeekToTime={handleSeek}
            />
          ) : null
        ) : (
          <div className="w-full h-full flex items-center justify-center text-sm text-slate-400">
            Lade Lied und Spuren…
          </div>
        )}

        {/* Quick Guitar Track Switcher (e.g. Gitarre 1 Ganz einfach, Gitarre 1 Leicht, Gitarre 2 Akkorde) */}
        {song && practiceMode === 'guitar' && guitarTracks.length >= 2 && (
          <div className="absolute bottom-2.5 left-14 sm:left-20 right-3 sm:right-auto z-10 flex flex-wrap items-center gap-1 p-1 rounded-2xl sm:rounded-full bg-slate-900/88 border border-slate-700/80 backdrop-blur-md shadow-lg max-w-full">
            {guitarTracks.map((gt) => {
              const selected = gt.index === activeTrackIndex;
              return (
                <button
                  key={gt.index}
                  type="button"
                  onClick={() => handleSelectPracticeTrack(gt.index)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition whitespace-nowrap ${
                    selected
                      ? 'bg-amber-400 text-slate-950 shadow'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {gt.displayName}
                </button>
              );
            })}
          </div>
        )}

        {/* Active Loop Floating Pill */}
        {loopedSection && (
          <button
            type="button"
            onClick={() => setLoopSectionId(null)}
            className="absolute top-10 right-3 z-10 flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/50 text-emerald-200 text-xs font-bold backdrop-blur-md shadow-lg transition"
          >
            <Repeat className="w-3.5 h-3.5 text-emerald-400" />
            Loop: {loopedSection.name}
            <X className="w-3.5 h-3.5 ml-0.5" />
          </button>
        )}

        {/* Subtle transpose / speed / monitor floating pills when non-default */}
        {(settings.speed !== 1.0 ||
          settings.transpose !== 0 ||
          (practiceMode === 'vocal' && settings.vocalOctaveShift !== 0) ||
          (practiceMode !== 'vocal' && settings.directMonitoring)) && (
          <button
            type="button"
            onClick={() => setSheetTab('settings')}
            className="absolute bottom-2.5 right-3 z-10 flex items-center gap-2 px-2.5 py-1 rounded-full bg-slate-900/85 border border-slate-700/80 text-[11px] font-semibold text-sky-300 backdrop-blur-md"
          >
            {settings.speed !== 1.0 && <span>Tempo {Math.round(settings.speed * 100)}%</span>}
            {settings.transpose !== 0 && (
              <span>
                Tonart {settings.transpose > 0 ? `+${settings.transpose}` : settings.transpose}
              </span>
            )}
            {practiceMode === 'vocal' && settings.vocalOctaveShift !== 0 && (
              <span className="text-emerald-300">
                Oktave{' '}
                {settings.vocalOctaveShift > 0
                  ? `+${settings.vocalOctaveShift}`
                  : settings.vocalOctaveShift}
              </span>
            )}
            {practiceMode !== 'vocal' && settings.directMonitoring && (
              <span className="text-amber-300">Monitor an</span>
            )}
          </button>
        )}
      </main>

      {/* TOGGLEABLE KARAOKE LYRICS BAR */}
      {song && (
        <KaraokeBar
          lines={song.lyricLines}
          songTime={uiSongTime}
          visible={settings.showLyrics}
        />
      )}

      {/* TIMELINE SCRUBBER */}
      {song && (
        <div className="shrink-0 px-3 sm:px-5 pt-1.5 pb-1 bg-[#0b1020] border-t border-slate-800/80">
          <div className="flex items-center gap-2.5">
            <span className="text-[11px] font-mono text-slate-400 w-9 text-right shrink-0">
              {formatTime(uiSongTime)}
            </span>
            <div className="relative flex-1 flex items-center h-6">
              {loopRange && (
                <div
                  className="absolute h-2 rounded-full bg-emerald-500/35 pointer-events-none"
                  style={{
                    left: `${(loopRange.start / song.duration) * 100}%`,
                    width: `${((loopRange.end - loopRange.start) / song.duration) * 100}%`,
                  }}
                />
              )}
              <input
                type="range"
                min={0}
                max={song.duration}
                step={0.1}
                value={Math.min(song.duration, uiSongTime)}
                onChange={(e) => handleSeek(Number(e.target.value))}
                className="relative z-10 w-full cursor-pointer"
                aria-label="Liedposition"
              />
            </div>
            <span className="text-[11px] font-mono text-slate-400 w-9 shrink-0">
              {formatTime(song.duration)}
            </span>
          </div>
        </div>
      )}

      {/* BOTTOM CONTROL DECK */}
      <footer className="shrink-0 bg-[#0b1020] px-2.5 sm:px-5 pt-1.5 pb-[max(0.65rem,env(safe-area-inset-bottom))]">
        <div className="max-w-3xl mx-auto flex items-center justify-between gap-1.5 sm:gap-3">
          {/* Left Quick Toggles: Active Guide Track Mute & Lyrics */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={toggleGuideTrack}
              className={`flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-2xl border text-[10px] sm:text-xs font-bold transition active:scale-95 ${
                guideTrackAudible
                  ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300'
                  : 'bg-slate-800/80 border-slate-700/80 text-slate-400'
              }`}
              title={`MIDI-${activeGuideShortLabel}-Spur ein- oder ausschalten (Taste M)`}
            >
              {guideTrackAudible ? (
                <Volume2 className="w-4 h-4" />
              ) : (
                <VolumeX className="w-4 h-4" />
              )}
              <span>{activeGuideShortLabel}</span>
            </button>

            <button
              type="button"
              onClick={() => setSettings((s) => ({ ...s, showLyrics: !s.showLyrics }))}
              className={`flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-2xl border text-[10px] sm:text-xs font-bold transition active:scale-95 ${
                settings.showLyrics
                  ? 'bg-sky-500/15 border-sky-500/45 text-sky-300'
                  : 'bg-slate-800/80 border-slate-700/80 text-slate-400'
              }`}
              title="Liedtext ein- oder ausblenden (Taste L)"
            >
              <Captions className="w-4 h-4" />
              <span>Text</span>
            </button>
          </div>

          {/* Center Transport: Restart + Big Play/Pause */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleRestart}
              className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-slate-800/90 hover:bg-slate-700 border border-slate-700/80 flex items-center justify-center text-slate-200 transition active:scale-95"
              title="Von vorne starten"
              aria-label="Von vorne starten"
            >
              <RotateCcw className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>

            <button
              type="button"
              onClick={() => void togglePlay()}
              disabled={!song}
              className={`w-14 h-12 sm:w-16 sm:h-12 rounded-2xl flex items-center justify-center font-bold shadow-lg transition active:scale-95 disabled:opacity-40 ${
                isPlaying
                  ? 'bg-amber-400 hover:bg-amber-300 text-slate-950 shadow-amber-500/25'
                  : 'bg-gradient-to-br from-emerald-400 to-teal-500 hover:from-emerald-300 hover:to-teal-400 text-slate-950 shadow-emerald-500/30'
              }`}
              aria-label={isPlaying ? 'Pause' : 'Abspielen'}
            >
              {isPlaying ? (
                <Pause className="w-6 h-6 fill-current" />
              ) : (
                <Play className="w-6 h-6 fill-current ml-0.5" />
              )}
            </button>
          </div>

          {/* Right Tools: Mixer, Sections, Tempo/Settings */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setMixerOpen(true)}
              className="relative flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-2xl bg-slate-800/85 hover:bg-slate-700 border border-slate-700/80 text-slate-200 text-[10px] sm:text-xs font-bold transition active:scale-95"
              title="Instrumente & Spuren mischen"
            >
              <SlidersHorizontal className="w-4 h-4 text-emerald-400" />
              <span>Mixer</span>
              {song && (
                <span className="hidden md:inline-block px-1.5 py-0.2 rounded-full bg-slate-900 text-[10px] text-slate-400">
                  {audibleTrackCount}/{song.tracks.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setSheetTab('sections')}
              className={`flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-2xl border text-[10px] sm:text-xs font-bold transition active:scale-95 ${
                loopSectionId
                  ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300'
                  : 'bg-slate-800/85 hover:bg-slate-700 border-slate-700/80 text-slate-200'
              }`}
              title="Song-Abschnitte & Loop"
            >
              <ListMusic className="w-4 h-4 text-sky-400" />
              <span>Teile</span>
            </button>

            <button
              type="button"
              onClick={() => setSheetTab('settings')}
              className="flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-2xl bg-slate-800/85 hover:bg-slate-700 border border-slate-700/80 text-slate-200 text-[10px] sm:text-xs font-bold transition active:scale-95"
              title="Tempo & Übe-Einstellungen"
            >
              <Sliders className="w-4 h-4 text-amber-400" />
              <span className="font-mono">{Math.round(settings.speed * 100)}%</span>
            </button>
          </div>
        </div>
      </footer>

      {/* SHEETS & MODALS */}
      {song && (
        <>
          <TrackMixerSheet
            open={mixerOpen}
            onClose={() => setMixerOpen(false)}
            practiceMode={practiceMode}
            tracks={song.tracks}
            mixStates={mixStates}
            vocalTrackIndex={activeTrackIndex}
            trackActivity={trackActivity}
            onToggleMute={handleToggleMute}
            onToggleSolo={handleToggleSolo}
            onVolumeChange={handleVolumeChange}
            onApplyPreset={handleApplyPreset}
            onSelectVocalTrack={handleSelectPracticeTrack}
          />

          <SectionAndSettingsSheet
            open={sheetTab !== null}
            initialTab={sheetTab ?? 'sections'}
            onClose={() => setSheetTab(null)}
            practiceMode={practiceMode}
            activeDeviceLabel={activeDeviceLabel}
            sections={song.sections}
            currentSectionId={currentSection?.id ?? null}
            loopSectionId={loopSectionId}
            initialBpm={song.initialBpm}
            vocalMinPitch={song.vocalMinPitch}
            vocalMaxPitch={song.vocalMaxPitch}
            settings={settings}
            onJumpToSection={handleJumpToSection}
            onToggleLoopSection={handleToggleLoopSection}
            onUpdateSettings={(patch) => setSettings((s) => ({ ...s, ...patch }))}
            onOpenAudioSetup={() => {
              void refreshAudioDevices();
              setAudioSetupOpen(true);
            }}
          />

          <AudioSetupSheet
            open={audioSetupOpen}
            onClose={() => setAudioSetupOpen(false)}
            mode={practiceMode}
            micState={micState}
            activeDeviceLabel={activeDeviceLabel}
            devices={audioDevices}
            settings={settings}
            liveMidi={liveMidi}
            liveFrequency={liveFrequency}
            liveCents={liveCents}
            liveRms={liveRms}
            onRefreshDevices={() => void refreshAudioDevices()}
            onToggleInput={() => void toggleMic()}
            onUpdateSettings={(patch) => setSettings((s) => ({ ...s, ...patch }))}
            onPreviewString={(openMidi) => {
              synthRef.current?.previewNote(
                openMidi,
                practiceMode === 'bass' ? 'bass' : 'guitar-electric',
                false
              );
            }}
          />

          <SongLibrarySheet
            open={libraryOpen}
            onClose={() => setLibraryOpen(false)}
            songs={libraryItems}
            activeSongId={activeSongId}
            onSelectSong={(id) => void handleSelectSong(id)}
            onImportMidi={handleImportMidi}
            onDeleteCustomSong={handleDeleteCustomSong}
            activeSong={song}
          />

          <ScoreModal
            open={scoreModalOpen}
            songTitle={song.title}
            practiceMode={practiceMode}
            summary={summary}
            onReplay={() => {
              setScoreModalOpen(false);
              handleRestart();
              synthRef.current?.play(settings.countIn);
              setIsPlaying(true);
            }}
            onClose={() => setScoreModalOpen(false)}
          />
        </>
      )}
    </div>
  );
}

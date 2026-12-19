import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Captions,
  ChevronDown,
  Flame,
  ListMusic,
  Mic,
  MicOff,
  Music2,
  Pause,
  Play,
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
import { MicrophonePitchEngine, type MicState } from './audio/pitchDetector';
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
import { enrichUnderneathTheTree } from './data/underneathTheTree';
import { VocalScoringEngine } from './engine/scoringEngine';
import type {
  ParsedSong,
  PitchSample,
  PracticeSettings,
  ScoreSummary,
  SongSection,
  TrackMixState,
} from './types/music';

const BUILTIN_SONG_ID = 'underneath-the-tree-c-dur';
const BUILTIN_MIDI_URL = './songs/Underneath_the_Tree_C_Dur_Band.mid';

const DEFAULT_SETTINGS: PracticeSettings = {
  speed: 1.0,
  transpose: 0,
  tolerance: 'normal',
  octaveAgnostic: false,
  showLyrics: true,
  showNoteNames: false,
  countIn: true,
  metronome: false,
  echoCancellation: true,
  micSensitivity: 0.012,
};

function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, '0')}`;
}

function createDefaultMix(song: ParsedSong): TrackMixState[] {
  return song.tracks.map((t) => ({
    muted: false,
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
  // Song state
  const [song, setSong] = useState<ParsedSong | null>(null);
  const [customSongs, setCustomSongs] = useState<StoredCustomSong[]>([]);
  const [activeSongId, setActiveSongId] = useState<string>(BUILTIN_SONG_ID);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Playback & Mix state
  const [vocalTrackIndex, setVocalTrackIndex] = useState<number>(0);
  const [mixStates, setMixStates] = useState<TrackMixState[]>([]);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [countInBeat, setCountInBeat] = useState<number | null>(null);
  const [loopSectionId, setLoopSectionId] = useState<string | null>(null);
  const [settings, setSettings] = useState<PracticeSettings>(DEFAULT_SETTINGS);

  // Mic & UI telemetry (throttled ~18Hz)
  const [micState, setMicState] = useState<MicState>('idle');
  const [micError, setMicError] = useState<string | null>(null);
  const [uiSongTime, setUiSongTime] = useState<number>(0);
  const [liveNoteLabel, setLiveNoteLabel] = useState<string | null>(null);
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
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [scoreModalOpen, setScoreModalOpen] = useState(false);

  // Audio engines & mutable high-frequency refs
  const synthRef = useRef<MidiSynthEngine | null>(null);
  const micRef = useRef<MicrophonePitchEngine | null>(null);
  const scorerRef = useRef<VocalScoringEngine>(new VocalScoringEngine());
  const latestSampleRef = useRef<PitchSample | null>(null);
  const activityRef = useRef<number[]>([]);
  const settingsRef = useRef<PracticeSettings>(settings);
  settingsRef.current = settings;
  const isPlayingRef = useRef<boolean>(isPlaying);
  isPlayingRef.current = isPlaying;
  const micStateRef = useRef<MicState>(micState);
  micStateRef.current = micState;

  // Initialize engines once
  if (!synthRef.current) {
    synthRef.current = new MidiSynthEngine();
  }
  if (!micRef.current) {
    micRef.current = new MicrophonePitchEngine();
  }

  // Load a parsed song into synth + scoring engine
  const activateParsedSong = useCallback((parsed: ParsedSong) => {
    const defaultMix = createDefaultMix(parsed);
    const vIdx = parsed.defaultVocalTrackIndex;
    setSong(parsed);
    setActiveSongId(parsed.id);
    setVocalTrackIndex(vIdx);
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
    synthRef.current?.setMetronome(settingsRef.current.metronome);

    const vNotes = parsed.tracks[vIdx]?.notes ?? [];
    scorerRef.current.setVocalNotes(vNotes);
    setSummary(scorerRef.current.getSummary());
  }, []);

  // Load built-in Underneath the Tree + stored custom songs on mount
  const loadBuiltInSong = useCallback(async () => {
    try {
      setLoadError(null);
      const res = await fetch(BUILTIN_MIDI_URL);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = await res.arrayBuffer();
      const parsed = parseMidiBuffer(buf, {
        id: BUILTIN_SONG_ID,
        title: 'Underneath the Tree',
        artist: 'Kelly Clarkson',
        keyLabel: 'C-Dur • 160 BPM',
        isBuiltIn: true,
      });
      enrichUnderneathTheTree(parsed);
      activateParsedSong(parsed);
    } catch (err) {
      setLoadError(
        `Standard-MIDI konnte nicht geladen werden (${err instanceof Error ? err.message : 'Unbekannter Fehler'}).`
      );
    }
  }, [activateParsedSong]);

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
        scorerRef.current.reset();
        setSummary(scorerRef.current.getSummary());
      },
      onEnded: () => {
        setIsPlaying(false);
        setSummary(scorerRef.current.getSummary());
        setScoreModalOpen(true);
      },
    });
  }, []);

  // Sync settings to synth & mic engines
  useEffect(() => {
    synthRef.current?.setSpeed(settings.speed);
    synthRef.current?.setTranspose(settings.transpose);
    synthRef.current?.setMetronome(settings.metronome);
    micRef.current?.setSensitivity(settings.micSensitivity);
  }, [settings.speed, settings.transpose, settings.metronome, settings.micSensitivity]);

  // Restart mic seamlessly if echoCancellation mode is toggled while mic is active
  const prevEchoRef = useRef(settings.echoCancellation);
  useEffect(() => {
    if (prevEchoRef.current !== settings.echoCancellation) {
      prevEchoRef.current = settings.echoCancellation;
      if (micStateRef.current === 'active') {
        void (async () => {
          setMicState('requesting');
          const ok = await micRef.current!.start(settings.echoCancellation);
          setMicState(ok ? 'active' : 'error');
          setMicError(ok ? null : micRef.current!.getError());
        })();
      }
    }
  }, [settings.echoCancellation]);

  // Update scoring engine when user picks a different vocal track
  const vocalNotes = useMemo(() => {
    if (!song) return [];
    return song.tracks[vocalTrackIndex]?.notes ?? [];
  }, [song, vocalTrackIndex]);

  const handleSelectVocalTrack = useCallback(
    (idx: number) => {
      if (!song || !song.tracks[idx]) return;
      setVocalTrackIndex(idx);
      const t = song.tracks[idx];
      setSong((prev) =>
        prev ? { ...prev, vocalMinPitch: t.minPitch, vocalMaxPitch: t.maxPitch } : prev
      );
      scorerRef.current.setVocalNotes(t.notes);
      setSummary(scorerRef.current.getSummary());
    },
    [song]
  );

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

  // Real-time 60fps pitch detection + scoring loop (UI throttled to ~18fps)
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
      const pitchRes = mic.sample();

      const { sample } = scorerRef.current.recordFrame({
        songTime,
        isPlaying: playing,
        sungMidi: pitchRes.midi,
        frequency: pitchRes.frequency,
        clarity: pitchRes.clarity,
        rms: pitchRes.rms,
        transpose: settingsRef.current.transpose,
        tolerance: settingsRef.current.tolerance,
        octaveAgnostic: settingsRef.current.octaveAgnostic,
      });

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
        setLiveStatus(sample.status);
        setLiveNoteLabel(
          pitchRes.midi !== null
            ? `${midiToNoteName(Math.round(pitchRes.midi))}`
            : null
        );
        if (playing) {
          setSummary(scorerRef.current.getSummary());
        }
        if (activityRef.current.length > 0) {
          setTrackActivity([...activityRef.current]);
        }
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  // Microphone toggle
  const toggleMic = useCallback(async () => {
    const mic = micRef.current;
    if (!mic) return;
    if (micState === 'active') {
      mic.stop();
      setMicState('idle');
      setMicError(null);
      latestSampleRef.current = null;
      return;
    }
    setMicState('requesting');
    setMicError(null);
    const ok = await mic.start(settingsRef.current.echoCancellation);
    setMicState(ok ? 'active' : 'error');
    setMicError(ok ? null : mic.getError());
  }, [micState]);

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

    // Auto-activate microphone on first Play if idle (best mobile singing flow!)
    if (micStateRef.current === 'idle' && typeof navigator.mediaDevices?.getUserMedia === 'function') {
      setMicState('requesting');
      const ok = await micRef.current!.start(settingsRef.current.echoCancellation);
      setMicState(ok ? 'active' : 'error');
      setMicError(ok ? null : micRef.current!.getError());
    }

    const curTime = synth.getCurrentSongTime();
    if (curTime >= song.duration - 0.2) {
      synth.seek(loopRange ? loopRange.start : 0);
      scorerRef.current.reset();
      setSummary(scorerRef.current.getSummary());
    }

    setScoreModalOpen(false);
    setIsPlaying(true);
    const shouldCountIn =
      settingsRef.current.countIn &&
      (curTime < 0.1 || (loopRange !== null && Math.abs(curTime - loopRange.start) < 0.1));
    synth.play(shouldCountIn);
  }, [song, loopRange]);

  const handleRestart = useCallback(() => {
    const synth = synthRef.current;
    if (!synth) return;
    const target = loopRange ? loopRange.start : 0;
    const wasPlaying = synth.getIsPlaying();
    synth.pause();
    synth.seek(target);
    scorerRef.current.reset();
    setSummary(scorerRef.current.getSummary());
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
    scorerRef.current.resetFromTime(targetTime);
    setSummary(scorerRef.current.getSummary());
    setUiSongTime(targetTime);
  }, []);

  const handleJumpToSection = useCallback((sec: SongSection) => {
    const synth = synthRef.current;
    if (!synth) return;
    const wasPlaying = synth.getIsPlaying();
    synth.pause();
    synth.seek(sec.startTime);
    scorerRef.current.reset();
    setSummary(scorerRef.current.getSummary());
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
          scorerRef.current.reset();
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
          // If any solo is active, clicking the track icon toggles its solo state intuitively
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
            return { ...m, muted: false, solo: false };
          }
          if (preset === 'karaoke') {
            return { ...m, muted: i === vocalTrackIndex, solo: false };
          }
          if (preset === 'piano') {
            return { ...m, muted: track.category !== 'piano', solo: false };
          }
          // vocal-only
          return { ...m, muted: i !== vocalTrackIndex, solo: false };
        })
      );
    },
    [song, vocalTrackIndex, updateMix]
  );

  // Quick one-tap Vocal Guide toggle right in the main bar
  const anySolo = mixStates.some((m) => m.solo);
  const vocalGuideAudible = useMemo(() => {
    const m = mixStates[vocalTrackIndex];
    if (!m) return true;
    return anySolo ? m.solo : !m.muted;
  }, [mixStates, vocalTrackIndex, anySolo]);

  const toggleVocalGuide = useCallback(() => {
    handleToggleMute(vocalTrackIndex);
  }, [handleToggleMute, vocalTrackIndex]);

  const audibleTrackCount = useMemo(() => {
    return mixStates.filter((m) => (anySolo ? m.solo : !m.muted)).length;
  }, [mixStates, anySolo]);

  // Custom song import & selection
  const handleImportMidi = useCallback(
    async (midiFile: File, lrcFile?: File) => {
      const midiData = await midiFile.arrayBuffer();
      const lrcText = lrcFile ? await lrcFile.text() : undefined;
      const cleanTitle = midiFile.name.replace(/\.(mid|midi)$/i, '').replace(/[_-]+/g, ' ').trim();
      const id = `custom-${Date.now()}`;

      // Validate parsing before saving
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
      if (id === BUILTIN_SONG_ID) {
        await loadBuiltInSong();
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

  // Keyboard shortcuts for convenient desktop/iPad-keyboard practice
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'Space') {
        e.preventDefault();
        void togglePlay();
      } else if (e.key === 'l' || e.key === 'L') {
        setSettings((s) => ({ ...s, showLyrics: !s.showLyrics }));
      } else if (e.key === 'm' || e.key === 'M') {
        toggleVocalGuide();
      } else if (e.key === 'ArrowLeft' && song) {
        handleSeek(Math.max(0, (synthRef.current?.getCurrentSongTime() ?? 0) - 5));
      } else if (e.key === 'ArrowRight' && song) {
        handleSeek(Math.min(song.duration, (synthRef.current?.getCurrentSongTime() ?? 0) + 5));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [togglePlay, toggleVocalGuide, handleSeek, song]);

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
      {
        id: BUILTIN_SONG_ID,
        title: 'Underneath the Tree',
        artist: 'Kelly Clarkson',
        keyLabel: 'C-Dur • 160 BPM',
        isBuiltIn: true,
      },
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

  return (
    <div className="h-[100dvh] w-full flex flex-col bg-[#090d1a] text-slate-100 overflow-hidden select-none">
      {/* TOP BAR */}
      <header className="shrink-0 flex items-center justify-between gap-2 px-3 sm:px-4 py-2 bg-[#0c1224]/95 border-b border-slate-800/80 pt-[max(0.5rem,env(safe-area-inset-top))]">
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
            <div className="text-left min-w-0">
              <div className="text-xs sm:text-sm font-bold text-white truncate leading-tight">
                {song ? song.title : 'Lädt…'}
              </div>
              <div className="text-[10px] text-slate-400 truncate leading-tight flex items-center gap-1.5">
                <span>{currentSection?.name ?? 'Intro'}</span>
                <span className="text-slate-600">•</span>
                <span>Takt {currentBar}</span>
              </div>
            </div>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          </button>
        </div>

        {/* Center/Right: Live Pitch Tuner + Score + Mic Toggle */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Live Score Pill */}
          {summary.notesAttempted > 0 && (
            <button
              type="button"
              onClick={() => setScoreModalOpen(true)}
              className="hidden xs:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-800/80 border border-slate-700/70 text-xs font-bold"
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

          {/* Mic Toggle & Live Pitch Readout */}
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
            title="Handymikrofon ein-/ausschalten"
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
                <Mic className="w-3.5 h-3.5" />
                <span className="font-mono min-w-[2.2rem] text-center">
                  {liveNoteLabel ?? 'Hört…'}
                </span>
              </>
            ) : (
              <>
                <MicOff className="w-3.5 h-3.5 text-slate-400" />
                <span>{micState === 'requesting' ? 'Startet…' : 'Mikro an'}</span>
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

      {/* MAIN PITCH HIGHWAY STAGE */}
      <main className="relative flex-1 min-h-0 w-full">
        {song ? (
          <PitchHighway
            song={song}
            vocalNotes={vocalNotes}
            scoringEngine={scorerRef.current}
            getSongTime={getSongTimeCallback}
            getLatestSample={getLatestSampleCallback}
            isPlaying={isPlaying}
            settings={settings}
            countInBeat={countInBeat}
            loopRange={loopRange}
            onSeekToTime={handleSeek}
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-sm text-slate-400">
            Lade Lied und Spuren…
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

        {/* Subtle transpose / speed floating pills when non-default */}
        {(settings.speed !== 1.0 || settings.transpose !== 0) && (
          <button
            type="button"
            onClick={() => setSheetTab('settings')}
            className="absolute bottom-2.5 right-3 z-10 flex items-center gap-2 px-2.5 py-1 rounded-full bg-slate-900/80 border border-slate-700/80 text-[11px] font-semibold text-sky-300 backdrop-blur-md"
          >
            {settings.speed !== 1.0 && <span>Tempo {Math.round(settings.speed * 100)}%</span>}
            {settings.transpose !== 0 && (
              <span>
                Tonart {settings.transpose > 0 ? `+${settings.transpose}` : settings.transpose}
              </span>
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
              {/* Loop highlight on scrubber */}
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

      {/* BOTTOM CONTROL DECK (Mobile Thumb-Friendly!) */}
      <footer className="shrink-0 bg-[#0b1020] px-2.5 sm:px-5 pt-1.5 pb-[max(0.65rem,env(safe-area-inset-bottom))]">
        <div className="max-w-3xl mx-auto flex items-center justify-between gap-1.5 sm:gap-3">
          {/* Left Quick Toggles: Vocal Guide & Lyrics */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={toggleVocalGuide}
              className={`flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-2xl border text-[10px] sm:text-xs font-bold transition active:scale-95 ${
                vocalGuideAudible
                  ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300'
                  : 'bg-slate-800/80 border-slate-700/80 text-slate-400'
              }`}
              title="MIDI-Gesangsstimme ein- oder ausschalten (Taste M)"
            >
              {vocalGuideAudible ? (
                <Volume2 className="w-4 h-4" />
              ) : (
                <VolumeX className="w-4 h-4" />
              )}
              <span>Gesang</span>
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
            tracks={song.tracks}
            mixStates={mixStates}
            vocalTrackIndex={vocalTrackIndex}
            trackActivity={trackActivity}
            onToggleMute={handleToggleMute}
            onToggleSolo={handleToggleSolo}
            onVolumeChange={handleVolumeChange}
            onApplyPreset={handleApplyPreset}
            onSelectVocalTrack={handleSelectVocalTrack}
          />

          <SectionAndSettingsSheet
            open={sheetTab !== null}
            initialTab={sheetTab ?? 'sections'}
            onClose={() => setSheetTab(null)}
            sections={song.sections}
            currentSectionId={currentSection?.id ?? null}
            loopSectionId={loopSectionId}
            initialBpm={song.initialBpm}
            settings={settings}
            onJumpToSection={handleJumpToSection}
            onToggleLoopSection={handleToggleLoopSection}
            onUpdateSettings={(patch) => setSettings((s) => ({ ...s, ...patch }))}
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

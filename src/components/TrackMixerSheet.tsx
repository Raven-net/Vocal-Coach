import React from 'react';
import {
  Drum,
  Guitar,
  Mic,
  Music2,
  Piano,
  Radio,
  Volume2,
  VolumeX,
  X,
  CheckCircle2,
} from 'lucide-react';
import type { InstrumentCategory, MidiTrack, PracticeMode, TrackMixState } from '../types/music';

interface TrackMixerSheetProps {
  open: boolean;
  onClose: () => void;
  practiceMode?: PracticeMode;
  tracks: MidiTrack[];
  mixStates: TrackMixState[];
  vocalTrackIndex: number;
  trackActivity: number[];
  onToggleMute: (index: number) => void;
  onToggleSolo: (index: number) => void;
  onVolumeChange: (index: number, volume: number) => void;
  onApplyPreset: (preset: 'all' | 'karaoke' | 'piano' | 'vocal-only') => void;
  onSelectVocalTrack: (index: number) => void;
}

function TrackIcon({ category }: { category: InstrumentCategory }) {
  switch (category) {
    case 'vocal':
      return <Mic className="w-4 h-4" />;
    case 'piano':
      return <Piano className="w-4 h-4" />;
    case 'guitar-acoustic':
    case 'guitar-electric':
      return <Guitar className="w-4 h-4" />;
    case 'bass':
      return <Radio className="w-4 h-4" />;
    case 'drums':
      return <Drum className="w-4 h-4" />;
    default:
      return <Music2 className="w-4 h-4" />;
  }
}

export const TrackMixerSheet: React.FC<TrackMixerSheetProps> = ({
  open,
  onClose,
  practiceMode = 'vocal',
  tracks,
  mixStates,
  vocalTrackIndex,
  trackActivity,
  onToggleMute,
  onToggleSolo,
  onVolumeChange,
  onApplyPreset,
  onSelectVocalTrack,
}) => {
  if (!open) return null;

  const anySolo = mixStates.some((m) => m.solo);
  const hasPiano = tracks.some((t) => t.category === 'piano');
  const activeRoleBadge =
    practiceMode === 'guitar'
      ? 'Gitarren-Spur'
      : practiceMode === 'bass'
        ? 'Bass-Spur'
        : 'Sing-Spur';
  const activeRoleShort =
    practiceMode === 'guitar' ? 'Gitarre' : practiceMode === 'bass' ? 'E-Bass' : 'Gesang';

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm animate-fade-in">
      <div className="absolute inset-0" onClick={onClose} />
      <div className="relative w-full sm:max-w-lg max-h-[86dvh] flex flex-col bg-[#0e1529] border border-slate-700/80 rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Volume2 className="w-5 h-5 text-emerald-400" />
              Band-Mixer &amp; Spuren
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Schalte einzelne Band-Instrumente oder deine Übe-Spur frei zu oder ab
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full bg-slate-800/80 text-slate-300 hover:bg-slate-700 hover:text-white transition"
            aria-label="Mixer schließen"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Quick Presets */}
        <div className="px-4 py-3 bg-slate-900/60 border-b border-slate-800/80">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <button
              type="button"
              onClick={() => onApplyPreset('all')}
              className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-100 border border-slate-700/70 transition active:scale-95"
            >
              🎵 Alle Spuren
            </button>
            <button
              type="button"
              onClick={() => onApplyPreset('karaoke')}
              className="px-3 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-xs font-semibold text-emerald-300 border border-emerald-500/35 transition active:scale-95"
            >
              {practiceMode === 'vocal'
                ? '🌟 Karaoke (Band)'
                : `🎸 Ohne ${activeRoleShort}`}
            </button>
            <button
              type="button"
              onClick={() => onApplyPreset('piano')}
              className="px-3 py-2 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 text-xs font-semibold text-sky-300 border border-sky-500/35 transition active:scale-95"
            >
              {hasPiano ? '🎹 Nur Klavier' : '🥁 Bass & Drums'}
            </button>
            <button
              type="button"
              onClick={() => onApplyPreset('vocal-only')}
              className="px-3 py-2 rounded-xl bg-violet-500/15 hover:bg-violet-500/25 text-xs font-semibold text-violet-300 border border-violet-500/35 transition active:scale-95"
            >
              {practiceMode === 'vocal' ? '🎤 Nur Melodie' : `🎯 Nur ${activeRoleShort}`}
            </button>
          </div>
        </div>

        {/* Track List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {tracks.map((track, idx) => {
            const mix = mixStates[idx] ?? { muted: false, solo: false, volume: 0.8 };
            const isAudible = anySolo ? mix.solo : !mix.muted;
            const isVocalTarget = idx === vocalTrackIndex;
            const activity = trackActivity[idx] ?? 0;

            return (
              <div
                key={`${track.index}-${track.name}`}
                className={`p-3 rounded-2xl border transition ${
                  isAudible
                    ? 'bg-slate-800/65 border-slate-700/80'
                    : 'bg-slate-900/50 border-slate-800/60 opacity-65'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  {/* Track On/Off Toggle */}
                  <button
                    type="button"
                    onClick={() => onToggleMute(idx)}
                    className={`w-10 h-10 shrink-0 rounded-xl flex items-center justify-center transition active:scale-95 ${
                      isAudible
                        ? 'text-slate-950 shadow-md'
                        : 'bg-slate-800 text-slate-500 border border-slate-700'
                    }`}
                    style={isAudible ? { backgroundColor: track.color } : undefined}
                    title={isAudible ? 'Spur stumm schalten' : 'Spur einschalten'}
                  >
                    {isAudible ? <TrackIcon category={track.category} /> : <VolumeX className="w-4 h-4" />}
                  </button>

                  {/* Track Name & Activity */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm text-white truncate">
                        {track.displayName}
                      </span>
                      {isVocalTarget && (
                        <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/35">
                          <CheckCircle2 className="w-3 h-3" />
                          {activeRoleBadge}
                        </span>
                      )}
                      {/* Live activity pulse dot */}
                      <span
                        className="shrink-0 w-2 h-2 rounded-full transition-opacity duration-100"
                        style={{
                          backgroundColor: track.color,
                          opacity: isAudible && activity > 0.05 ? Math.min(1, 0.35 + activity) : 0.12,
                        }}
                      />
                    </div>
                    <div className="flex items-center gap-2 mt-1.5">
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={Math.round(mix.volume * 100)}
                        onChange={(e) => onVolumeChange(idx, Number(e.target.value) / 100)}
                        className="flex-1 h-1.5 accent-emerald-400 bg-slate-700 rounded-lg cursor-pointer"
                        aria-label={`Lautstärke ${track.displayName}`}
                      />
                      <span className="w-9 text-right text-[11px] font-mono text-slate-400">
                        {Math.round(mix.volume * 100)}%
                      </span>
                    </div>
                  </div>

                  {/* Solo & Set-as-Vocal buttons */}
                  <div className="flex flex-col gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onToggleSolo(idx)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition active:scale-95 ${
                        mix.solo
                          ? 'bg-amber-400 text-slate-950 border-amber-300 shadow-sm'
                          : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-white'
                      }`}
                      title="Nur diese Spur hören (Solo)"
                    >
                      Solo
                    </button>
                    {!track.isDrum && !isVocalTarget && (
                      <button
                        type="button"
                        onClick={() => onSelectVocalTrack(idx)}
                        className="px-2 py-0.5 rounded-lg text-[10px] font-semibold bg-slate-800/90 text-slate-400 border border-slate-700/70 hover:text-emerald-300 hover:border-emerald-500/40 transition"
                        title="Diese Spur als aktive Übe-Spur auswählen"
                      >
                        {practiceMode === 'vocal' ? 'Als Gesang' : 'Üben'}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer tip */}
        <div className="px-5 py-3 bg-slate-900/80 border-t border-slate-800 text-xs text-slate-400 flex items-center justify-between">
          <span>
            {practiceMode === 'vocal'
              ? 'Tipp: „Gesang (Melodie)“ ausschalten, sobald die Melodie sitzt!'
              : `Tipp: Schalte die MIDI-${activeRoleShort}-Spur stumm, um live über die Band zu spielen!`}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs transition"
          >
            Fertig
          </button>
        </div>
      </div>
    </div>
  );
};

import React, { useRef, useState } from 'react';
import { FileAudio, Music, Plus, Trash2, Upload, X, Check } from 'lucide-react';
import type { ParsedSong } from '../types/music';

interface SongLibraryItem {
  id: string;
  title: string;
  artist?: string;
  keyLabel?: string;
  isBuiltIn?: boolean;
  trackCount?: number;
  hasLyrics?: boolean;
}

interface SongLibrarySheetProps {
  open: boolean;
  onClose: () => void;
  songs: SongLibraryItem[];
  activeSongId: string;
  onSelectSong: (id: string) => void;
  onImportMidi: (midiFile: File, lrcFile?: File) => Promise<void>;
  onDeleteCustomSong: (id: string) => Promise<void>;
  activeSong?: ParsedSong | null;
}

export const SongLibrarySheet: React.FC<SongLibrarySheetProps> = ({
  open,
  onClose,
  songs,
  activeSongId,
  onSelectSong,
  onImportMidi,
  onDeleteCustomSong,
}) => {
  const midiInputRef = useRef<HTMLInputElement | null>(null);
  const lrcInputRef = useRef<HTMLInputElement | null>(null);
  const [pendingMidi, setPendingMidi] = useState<File | null>(null);
  const [pendingLrc, setPendingLrc] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleConfirmImport = async () => {
    if (!pendingMidi) return;
    setImporting(true);
    setError(null);
    try {
      await onImportMidi(pendingMidi, pendingLrc ?? undefined);
      setPendingMidi(null);
      setPendingLrc(null);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'MIDI-Datei konnte nicht geladen werden.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm">
      <div className="absolute inset-0" onClick={onClose} />
      <div className="relative w-full sm:max-w-lg max-h-[86dvh] flex flex-col bg-[#0e1529] border border-slate-700/80 rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Music className="w-5 h-5 text-sky-400" />
              Meine Lieder
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Wähle ein Lied oder lade eigene MIDI-Dateien zum Üben
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full bg-slate-800/80 text-slate-300 hover:bg-slate-700 hover:text-white transition"
            aria-label="Liederliste schließen"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Song List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {songs.map((song) => {
            const isActive = song.id === activeSongId;
            return (
              <div
                key={song.id}
                className={`flex items-center gap-3 p-3 rounded-2xl border transition ${
                  isActive
                    ? 'bg-emerald-500/12 border-emerald-500/50'
                    : 'bg-slate-800/55 border-slate-800 hover:border-slate-700'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    onSelectSong(song.id);
                    onClose();
                  }}
                  className="flex-1 flex items-center gap-3 text-left min-w-0"
                >
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      isActive
                        ? 'bg-emerald-500 text-slate-950'
                        : 'bg-slate-900 text-sky-400 border border-slate-700'
                    }`}
                  >
                    {isActive ? <Check className="w-5 h-5" /> : <FileAudio className="w-5 h-5" />}
                  </div>
                  <div className="min-w-0">
                    <div className="font-bold text-sm text-white truncate">{song.title}</div>
                    <div className="text-xs text-slate-400 flex items-center gap-2 flex-wrap">
                      {song.artist && <span>{song.artist}</span>}
                      {song.keyLabel && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-900 text-[10px] text-amber-300 font-semibold">
                          {song.keyLabel}
                        </span>
                      )}
                      {song.isBuiltIn && (
                        <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-[10px] text-sky-300 font-semibold">
                          Familien-Band • Liedtext
                        </span>
                      )}
                    </div>
                  </div>
                </button>
                {!song.isBuiltIn && (
                  <button
                    type="button"
                    onClick={() => void onDeleteCustomSong(song.id)}
                    className="p-2 rounded-xl text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition"
                    title="Lied entfernen"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            );
          })}

          {/* Import Card */}
          <div className="mt-4 p-4 rounded-2xl bg-slate-900/75 border border-dashed border-slate-700">
            <div className="text-sm font-bold text-white flex items-center gap-2 mb-1">
              <Plus className="w-4 h-4 text-emerald-400" />
              Neues Lied importieren (.mid)
            </div>
            <p className="text-xs text-slate-400 mb-3">
              Wähle eine MIDI-Datei (alle Spuren werden automatisch im Mixer angezeigt). Optional kannst du auch eine passende <code className="text-slate-300">.lrc</code>-Liedtextdatei dazu laden.
            </p>

            <input
              ref={midiInputRef}
              type="file"
              accept=".mid,.midi,audio/midi,audio/x-midi"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0] ?? null;
                setPendingMidi(file);
                setError(null);
              }}
            />
            <input
              ref={lrcInputRef}
              type="file"
              accept=".lrc,.txt,text/plain"
              className="hidden"
              onChange={(e) => {
                setPendingLrc(e.target.files?.[0] ?? null);
              }}
            />

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => midiInputRef.current?.click()}
                className="flex-1 min-w-[140px] flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-white transition"
              >
                <Upload className="w-4 h-4 text-sky-400" />
                {pendingMidi ? pendingMidi.name : 'MIDI-Datei wählen'}
              </button>

              <button
                type="button"
                onClick={() => lrcInputRef.current?.click()}
                className="px-3 py-2.5 rounded-xl bg-slate-800/70 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-300 transition"
              >
                {pendingLrc ? pendingLrc.name : '+ .lrc Text (optional)'}
              </button>
            </div>

            {error && <p className="mt-2 text-xs text-rose-400">{error}</p>}

            {pendingMidi && (
              <button
                type="button"
                disabled={importing}
                onClick={() => void handleConfirmImport()}
                className="mt-3 w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-bold text-xs transition"
              >
                {importing ? 'Wird geladen…' : 'Lied speichern & öffnen'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

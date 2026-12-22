import React, { useState } from 'react';
import {
  Cable,
  ChevronRight,
  Gauge,
  Headphones,
  ListMusic,
  Repeat,
  Sliders,
  Speaker,
  X,
} from 'lucide-react';
import { midiToNoteName } from '../audio/midiParser';
import type { PracticeMode, PracticeSettings, SongSection, TolerancePreset } from '../types/music';

interface SectionAndSettingsSheetProps {
  open: boolean;
  initialTab: 'sections' | 'settings';
  onClose: () => void;
  practiceMode?: PracticeMode;
  activeDeviceLabel?: string;
  sections: SongSection[];
  currentSectionId: string | null;
  loopSectionId: string | null;
  initialBpm: number;
  vocalMinPitch?: number;
  vocalMaxPitch?: number;
  settings: PracticeSettings;
  onJumpToSection: (section: SongSection) => void;
  onToggleLoopSection: (section: SongSection) => void;
  onUpdateSettings: (patch: Partial<PracticeSettings>) => void;
  onOpenAudioSetup?: () => void;
}

export const SectionAndSettingsSheet: React.FC<SectionAndSettingsSheetProps> = ({
  open,
  initialTab,
  onClose,
  practiceMode = 'vocal',
  activeDeviceLabel,
  sections,
  currentSectionId,
  loopSectionId,
  initialBpm,
  vocalMinPitch,
  vocalMaxPitch,
  settings,
  onJumpToSection,
  onToggleLoopSection,
  onUpdateSettings,
  onOpenAudioSetup,
}) => {
  const [tab, setTab] = useState<'sections' | 'settings'>(initialTab);

  React.useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  if (!open) return null;

  const currentBpm = Math.round(initialBpm * settings.speed);
  const totalVocalShift = settings.transpose + settings.vocalOctaveShift * 12;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm">
      <div className="absolute inset-0" onClick={onClose} />
      <div className="relative w-full sm:max-w-lg max-h-[86dvh] flex flex-col bg-[#0e1529] border border-slate-700/80 rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden">
        {/* Header with tabs */}
        <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-800">
          <div className="flex items-center gap-1.5 bg-slate-900/90 p-1 rounded-2xl border border-slate-800">
            <button
              type="button"
              onClick={() => setTab('sections')}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold transition ${
                tab === 'sections'
                  ? 'bg-sky-500 text-slate-950 shadow'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <ListMusic className="w-4 h-4" />
              Abschnitte
            </button>
            <button
              type="button"
              onClick={() => setTab('settings')}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold transition ${
                tab === 'settings'
                  ? 'bg-emerald-500 text-slate-950 shadow'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Sliders className="w-4 h-4" />
              Übe-Einstellungen
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full bg-slate-800/80 text-slate-300 hover:bg-slate-700 hover:text-white transition"
            aria-label="Schließen"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        {tab === 'sections' ? (
          <div className="flex-1 overflow-y-auto p-4 space-y-2">
            <p className="text-xs text-slate-400 mb-2">
              Tippe auf einen Abschnitt zum Springen oder auf <strong className="text-emerald-300">Loop</strong>, um genau diesen Teil in Dauerschleife zu üben.
            </p>
            {sections.map((sec) => {
              const isCurrent = sec.id === currentSectionId;
              const isLooped = sec.id === loopSectionId;
              return (
                <div
                  key={sec.id}
                  className={`flex items-center gap-2 p-2.5 rounded-2xl border transition ${
                    isLooped
                      ? 'bg-emerald-500/12 border-emerald-500/50'
                      : isCurrent
                        ? 'bg-sky-500/12 border-sky-500/45'
                        : 'bg-slate-800/50 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onJumpToSection(sec);
                      onClose();
                    }}
                    className="flex-1 text-left min-w-0 px-1"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm text-white truncate">{sec.name}</span>
                      <span className="text-[11px] font-mono text-slate-400 shrink-0">
                        T. {sec.startBar}–{sec.endBar}
                      </span>
                      {sec.dynamics && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-900/90 text-[10px] font-semibold text-amber-300 shrink-0">
                          {sec.dynamics}
                        </span>
                      )}
                    </div>
                    {sec.hint && (
                      <p className="text-xs text-slate-400 truncate mt-0.5">{sec.hint}</p>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleLoopSection(sec)}
                    className={`shrink-0 flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-bold border transition active:scale-95 ${
                      isLooped
                        ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                        : 'bg-slate-800 text-slate-300 border-slate-700 hover:text-white'
                    }`}
                    title="Diesen Abschnitt in Schleife üben"
                  >
                    <Repeat className="w-3.5 h-3.5" />
                    Loop
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-4 space-y-5">
            {/* Tempo / Speed */}
            <div className="p-3.5 rounded-2xl bg-slate-800/55 border border-slate-700/60">
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm font-bold text-white flex items-center gap-2">
                  <Gauge className="w-4 h-4 text-sky-400" />
                  Übe-Tempo
                </span>
                <span className="text-xs font-mono font-bold text-sky-300">
                  {Math.round(settings.speed * 100)}% ({currentBpm} BPM)
                </span>
              </div>
              <input
                type="range"
                min={50}
                max={115}
                step={5}
                value={Math.round(settings.speed * 100)}
                onChange={(e) => onUpdateSettings({ speed: Number(e.target.value) / 100 })}
                className="w-full h-2 accent-sky-400 bg-slate-700 rounded-lg cursor-pointer"
              />
              <div className="grid grid-cols-4 gap-2 mt-2.5">
                {[0.7, 0.8, 0.9, 1.0].map((sp) => (
                  <button
                    key={sp}
                    type="button"
                    onClick={() => onUpdateSettings({ speed: sp })}
                    className={`py-1.5 rounded-xl text-xs font-bold border transition ${
                      Math.abs(settings.speed - sp) < 0.01
                        ? 'bg-sky-500 text-slate-950 border-sky-400'
                        : 'bg-slate-900/70 text-slate-300 border-slate-700 hover:text-white'
                    }`}
                  >
                    {Math.round(sp * 100)}%
                  </button>
                ))}
              </div>
            </div>

            {/* Pitch Tolerance */}
            <div className="p-3.5 rounded-2xl bg-slate-800/55 border border-slate-700/60">
              <div className="text-sm font-bold text-white mb-2">Pitch-Genauigkeit (Grün-Bereich)</div>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'easy', label: 'Leicht', sub: '±65 Cent' },
                    { id: 'normal', label: 'Normal', sub: '±42 Cent' },
                    { id: 'pro', label: 'Profi', sub: '±25 Cent' },
                  ] as { id: TolerancePreset; label: string; sub: string }[]
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onUpdateSettings({ tolerance: item.id })}
                    className={`py-2 px-2 rounded-xl border text-center transition ${
                      settings.tolerance === item.id
                        ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                        : 'bg-slate-900/70 border-slate-700 text-slate-300 hover:text-white'
                    }`}
                  >
                    <div className="text-xs font-bold">{item.label}</div>
                    <div className="text-[10px] text-slate-400">{item.sub}</div>
                  </button>
                ))}
              </div>
            </div>

            {/* Speaker vs Headphones mode (Vocal) OR iRig HD2 / Audio Setup Shortcut */}
            {onOpenAudioSetup && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAudioSetup();
                }}
                className="w-full p-3.5 rounded-2xl bg-emerald-500/10 hover:bg-emerald-500/18 border border-emerald-500/35 flex items-center justify-between gap-3 text-left transition"
              >
                <div className="min-w-0">
                  <div className="text-sm font-bold text-emerald-300 flex items-center gap-2">
                    <Cable className="w-4 h-4 shrink-0" />
                    iRig HD2, Audio-Ausgang &amp; Stimmgerät
                  </div>
                  <div className="text-xs text-slate-300 truncate mt-0.5">
                    {activeDeviceLabel
                      ? `Aktiver Eingang: ${activeDeviceLabel}`
                      : 'Eingang (iRig HD2), Ausgang (3,5 mm / Lautsprecher) & Tuner konfigurieren'}
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-emerald-400 shrink-0" />
              </button>
            )}

            {practiceMode === 'vocal' && (
              <div className="p-3.5 rounded-2xl bg-slate-800/55 border border-slate-700/60">
                <div className="text-sm font-bold text-white mb-1">Wiedergabe-Modus (Gesang)</div>
                <p className="text-xs text-slate-400 mb-2.5">
                  Ohne Kopfhörer filtert der Echo-Schutz die Handy-Musik aus dem Mikrofon. Mit Kopfhörern ist der Studio-Modus noch genauer!
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ echoCancellation: true })}
                    className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border text-xs font-bold transition ${
                      settings.echoCancellation
                        ? 'bg-sky-500/20 border-sky-400 text-sky-300'
                        : 'bg-slate-900/70 border-slate-700 text-slate-300'
                    }`}
                  >
                    <Speaker className="w-4 h-4" />
                    Lautsprecher
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ echoCancellation: false })}
                    className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border text-xs font-bold transition ${
                      !settings.echoCancellation
                        ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                        : 'bg-slate-900/70 border-slate-700 text-slate-300'
                    }`}
                  >
                    <Headphones className="w-4 h-4" />
                    Kopfhörer (Studio)
                  </button>
                </div>
              </div>
            )}

            {/* Transpose & Vocal Octave Shift */}
            <div className="p-3.5 rounded-2xl bg-slate-800/55 border border-slate-700/60 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-bold text-white">Tonhöhe (Transponieren)</div>
                  <div className="text-xs text-slate-400">
                    {settings.transpose === 0
                      ? 'Original-Tonart (ganzer Song, 0 Halbtöne)'
                      : `${settings.transpose > 0 ? '+' : ''}${settings.transpose} Halbtöne (ganzer Song)`}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ transpose: Math.max(-6, settings.transpose - 1) })}
                    className="w-9 h-9 rounded-xl bg-slate-900 border border-slate-700 text-white font-bold hover:bg-slate-700"
                  >
                    −
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ transpose: 0 })}
                    className="px-2.5 h-9 rounded-xl bg-slate-900 border border-slate-700 text-xs font-mono text-slate-300 hover:text-white"
                  >
                    {settings.transpose > 0 ? `+${settings.transpose}` : settings.transpose}
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ transpose: Math.min(6, settings.transpose + 1) })}
                    className="w-9 h-9 rounded-xl bg-slate-900 border border-slate-700 text-white font-bold hover:bg-slate-700"
                  >
                    +
                  </button>
                </div>
              </div>

              {practiceMode === 'vocal' && (
                <div className="border-t border-slate-700/60 pt-3">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <div className="text-sm font-bold text-white">Gesangs-Oktave</div>
                    {vocalMinPitch !== undefined && vocalMaxPitch !== undefined && (
                      <span className="px-2 py-0.5 rounded-lg bg-slate-900/90 border border-slate-700/80 text-[11px] font-mono font-semibold text-emerald-300 shrink-0">
                        {midiToNoteName(vocalMinPitch + totalVocalShift)} –{' '}
                        {midiToNoteName(vocalMaxPitch + totalVocalShift)}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-400 mb-2.5">
                    {settings.vocalOctaveShift === 0
                      ? 'Original-Oktave'
                      : `${settings.vocalOctaveShift > 0 ? '+' : ''}${settings.vocalOctaveShift} ${Math.abs(settings.vocalOctaveShift) === 1 ? 'Oktave' : 'Oktaven'} (${settings.vocalOctaveShift > 0 ? '+' : ''}${settings.vocalOctaveShift * 12} Halbtöne)`}
                    {' • Band bleibt im normalen Klangbereich'}
                    {settings.transpose !== 0 && settings.vocalOctaveShift !== 0 && (
                      <span className="text-sky-300">
                        {` • Gesamt: ${totalVocalShift > 0 ? '+' : ''}${totalVocalShift} HT`}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {([-2, -1, 0, 1, 2] as const).map((oct) => {
                      const active = settings.vocalOctaveShift === oct;
                      const label = oct === 0 ? '0' : `${oct > 0 ? '+' : ''}${oct} Okt`;
                      return (
                        <button
                          key={oct}
                          type="button"
                          onClick={() => onUpdateSettings({ vocalOctaveShift: oct })}
                          className={`py-2 px-1 rounded-xl border text-xs font-bold transition ${
                            active
                              ? 'bg-emerald-500 text-slate-950 border-emerald-400 shadow'
                              : 'bg-slate-900/70 text-slate-300 border-slate-700 hover:text-white'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Toggles */}
            <div className="p-3.5 rounded-2xl bg-slate-800/55 border border-slate-700/60 space-y-3">
              {(
                [
                  {
                    key: 'countIn',
                    label: 'Einzähler (1 – 2 – 3 – 4)',
                    sub: 'Zählt vor dem Start 4 Schläge ein',
                  },
                  {
                    key: 'metronome',
                    label: 'Metronom-Klick',
                    sub: 'Leiser Takt-Klick im Hintergrund',
                  },
                  {
                    key: 'showNoteNames',
                    label: practiceMode === 'vocal' ? 'Notennamen auf Balken' : 'Notennamen an Bünden',
                    sub:
                      practiceMode === 'vocal'
                        ? 'Zeigt C4, G4, A4 direkt in den Noten'
                        : 'Zeigt zusätzlich den Tonnamen (z. B. G, C, F) unter der Bundzahl',
                  },
                  ...(practiceMode !== 'vocal'
                    ? ([
                        {
                          key: 'flipStrings',
                          label: 'Saiten spiegeln (tiefe E-Saite oben)',
                          sub: 'Standard ist wie bei TAB / Yousician (hohe Saite oben)',
                        },
                      ] as const)
                    : []),
                  {
                    key: 'octaveAgnostic',
                    label: 'Oktave egal',
                    sub: 'Zählt den Ton auch eine Oktave tiefer/höher als grün',
                  },
                ] as const
              ).map((row) => {
                const checked = settings[row.key];
                return (
                  <div key={row.key} className="flex items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold text-white">{row.label}</div>
                      <div className="text-xs text-slate-400">{row.sub}</div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={checked}
                      onClick={() => onUpdateSettings({ [row.key]: !checked })}
                      className={`w-12 h-7 rounded-full p-1 transition-colors shrink-0 ${
                        checked ? 'bg-emerald-500' : 'bg-slate-700'
                      }`}
                    >
                      <span
                        className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                          checked ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                );
              })}

              {/* Mic sensitivity */}
              <div className="pt-2 border-t border-slate-700/60">
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="font-semibold text-white">Mikrofon-Schwelle (Störgeräusch-Filter)</span>
                  <span className="text-slate-400 font-mono">
                    {settings.micSensitivity <= 0.008
                      ? 'Sehr empfindlich'
                      : settings.micSensitivity <= 0.016
                        ? 'Normal'
                        : 'Unempfindlich'}
                  </span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={35}
                  value={Math.round(settings.micSensitivity * 1000)}
                  onChange={(e) => onUpdateSettings({ micSensitivity: Number(e.target.value) / 1000 })}
                  className="w-full h-1.5 accent-emerald-400 bg-slate-700 rounded-lg cursor-pointer"
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

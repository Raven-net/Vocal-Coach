import React from 'react';
import {
  Activity,
  Cable,
  Check,
  Headphones,
  Mic,
  Radio,
  RefreshCw,
  Speaker,
  Volume2,
  X,
} from 'lucide-react';
import { midiToNoteName } from '../audio/midiParser';
import { supportsOutputDeviceSelection, type MicState } from '../audio/pitchDetector';
import {
  BASS_STANDARD_STRINGS,
  GUITAR_STANDARD_STRINGS,
  type AudioDeviceOption,
  type PracticeMode,
  type PracticeSettings,
} from '../types/music';

interface AudioSetupSheetProps {
  open: boolean;
  onClose: () => void;
  mode: PracticeMode;
  micState: MicState;
  activeDeviceLabel: string;
  devices: AudioDeviceOption[];
  settings: PracticeSettings;
  liveMidi: number | null;
  liveFrequency: number | null;
  liveCents: number;
  liveRms: number;
  onRefreshDevices: () => void;
  onToggleInput: () => void;
  onUpdateSettings: (patch: Partial<PracticeSettings>) => void;
  onPreviewString: (openMidi: number) => void;
}

export const AudioSetupSheet: React.FC<AudioSetupSheetProps> = ({
  open,
  onClose,
  mode,
  micState,
  activeDeviceLabel,
  devices,
  settings,
  liveMidi,
  liveFrequency,
  liveCents,
  liveRms,
  onRefreshDevices,
  onToggleInput,
  onUpdateSettings,
  onPreviewString,
}) => {
  if (!open) return null;

  const inputDevices = devices.filter((d) => d.kind === 'audioinput');
  const outputDevices = devices.filter((d) => d.kind === 'audiooutput');
  const iRigInput = inputDevices.find((d) => d.isIRig);
  const iRigOutput = outputDevices.find((d) => d.isIRig);
  const canSelectOutput = supportsOutputDeviceSelection();

  const tunerStrings =
    mode === 'bass'
      ? [...BASS_STANDARD_STRINGS].reverse() // E A D G (low to high left-to-right)
      : [...GUITAR_STANDARD_STRINGS].reverse(); // E A D G B e

  // Find closest open string when tuning Guitar / Bass
  let closestStringNum: number | null = null;
  let closestCents = liveCents;
  if (liveMidi !== null && mode !== 'vocal') {
    let bestDist = Infinity;
    for (const s of tunerStrings) {
      const dist = Math.abs(liveMidi - s.openMidi);
      if (dist < bestDist) {
        bestDist = dist;
        closestStringNum = s.stringNumber;
      }
    }
    if (bestDist <= 2.5 && closestStringNum !== null) {
      const targetStr = tunerStrings.find((s) => s.stringNumber === closestStringNum)!;
      closestCents = Math.round((liveMidi - targetStr.openMidi) * 100);
    } else {
      closestStringNum = null;
    }
  }

  const clampedCents = Math.max(-50, Math.min(50, closestCents));
  const needlePercent = 50 + clampedCents; // 0%..100%
  const isInTune = liveMidi !== null && Math.abs(clampedCents) <= 7;

  // Input level meter (0..100%)
  const levelPercent = Math.min(100, Math.round(Math.sqrt(Math.max(0, liveRms) * 14) * 100));

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm">
      <div className="absolute inset-0" onClick={onClose} />
      <div className="relative w-full sm:max-w-lg max-h-[88dvh] flex flex-col bg-[#0e1529] border border-slate-700/80 rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Cable className="w-5 h-5 text-emerald-400" />
              iRig HD2, Audio &amp; Stimmgerät
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Eingang, Audioausgabe (iRig 3,5 mm / Lautsprecher) &amp; Live-Tuner
            </p>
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

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Quick iRig Detected Banner */}
          {(iRigInput || iRigOutput) && (
            <div className="p-3 rounded-2xl bg-emerald-500/12 border border-emerald-500/40 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
                  <Radio className="w-3.5 h-3.5 shrink-0" />
                  iRig Audio-Interface erkannt!
                </div>
                <p className="text-[11px] text-emerald-100/80 truncate mt-0.5">
                  {iRigInput?.label ?? iRigOutput?.label}
                </p>
              </div>
              {iRigInput && settings.inputDeviceId !== iRigInput.deviceId && (
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ inputDeviceId: iRigInput.deviceId })}
                  className="shrink-0 px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs transition"
                >
                  Als Eingang wählen
                </button>
              )}
            </div>
          )}

          {/* LIVE CHROMATIC TUNER & LEVEL METER */}
          <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-700/70">
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm font-bold text-white flex items-center gap-2">
                <Activity className="w-4 h-4 text-sky-400" />
                Live-Stimmgerät &amp; Signalpegel
              </span>
              <button
                type="button"
                onClick={onToggleInput}
                className={`px-3 py-1 rounded-xl text-xs font-bold border transition ${
                  micState === 'active'
                    ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                    : 'bg-sky-500 hover:bg-sky-400 border-sky-400 text-slate-950'
                }`}
              >
                {micState === 'active' ? 'Eingang aktiv' : 'Eingang starten'}
              </button>
            </div>

            {/* Big Tuner Readout */}
            <div className="flex items-center justify-between gap-4 px-3 py-2.5 rounded-xl bg-[#080d1a] border border-slate-800">
              <div className="min-w-[5.5rem]">
                <div
                  className={`text-3xl font-black font-mono leading-none ${
                    liveMidi === null
                      ? 'text-slate-600'
                      : isInTune
                        ? 'text-emerald-400 drop-shadow-[0_0_12px_rgba(52,211,153,0.55)]'
                        : 'text-amber-300'
                  }`}
                >
                  {liveMidi !== null ? midiToNoteName(Math.round(liveMidi)) : '—'}
                </div>
                <div className="text-[11px] font-mono text-slate-400 mt-1">
                  {liveFrequency !== null ? `${liveFrequency.toFixed(1)} Hz` : 'Saite anschlagen'}
                </div>
              </div>

              {/* Precision Cents Bar */}
              <div className="flex-1">
                <div className="flex justify-between text-[10px] font-mono text-slate-500 mb-1">
                  <span>♭ tief</span>
                  <span className={isInTune ? 'text-emerald-400 font-bold' : 'text-slate-400'}>
                    {liveMidi === null
                      ? '0 ct'
                      : isInTune
                        ? 'Perfekt!'
                        : `${clampedCents > 0 ? '+' : ''}${clampedCents} ct`}
                  </span>
                  <span>hoch ♯</span>
                </div>
                <div className="relative h-3 rounded-full bg-slate-800 overflow-hidden">
                  {/* Center green zone */}
                  <div className="absolute top-0 bottom-0 left-[43%] right-[43%] bg-emerald-500/25" />
                  <div className="absolute top-0 bottom-0 left-1/2 w-0.5 bg-slate-400/60 -translate-x-1/2" />
                  {/* Live needle */}
                  {liveMidi !== null && (
                    <div
                      className={`absolute top-0.5 bottom-0.5 w-2.5 rounded-full -translate-x-1/2 transition-all duration-75 ${
                        isInTune ? 'bg-emerald-400 shadow-[0_0_8px_#4ade80]' : 'bg-amber-400'
                      }`}
                      style={{ left: `${needlePercent}%` }}
                    />
                  )}
                </div>
              </div>
            </div>

            {/* String Reference Buttons (tap to hear reference tone!) */}
            {mode !== 'vocal' && (
              <div className="mt-3">
                <div className="text-[11px] text-slate-400 mb-1.5">
                  Stimm-Töne ({mode === 'bass' ? 'E-Bass 4-Saiter: E–A–D–G' : 'Gitarre 6-Saiter: E–A–D–G–B–e'}) — zum Anhören tippen:
                </div>
                <div
                  className={`grid gap-1.5 ${
                    mode === 'bass' ? 'grid-cols-4' : 'grid-cols-6'
                  }`}
                >
                  {tunerStrings.map((s) => {
                    const isMatched = closestStringNum === s.stringNumber;
                    return (
                      <button
                        key={s.stringNumber}
                        type="button"
                        onClick={() => onPreviewString(s.openMidi)}
                        className={`py-2 rounded-xl border text-center transition active:scale-95 ${
                          isMatched && isInTune
                            ? 'bg-emerald-500/25 border-emerald-400 text-emerald-300'
                            : isMatched
                              ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                              : 'bg-slate-800/80 border-slate-700 hover:border-slate-500 text-white'
                        }`}
                        title={`Referenzton ${midiToNoteName(s.openMidi)} abspielen`}
                      >
                        <div className="text-sm font-black leading-none" style={{ color: isMatched ? undefined : s.color }}>
                          {s.label}
                        </div>
                        <div className="text-[9px] font-mono text-slate-400 mt-0.5">
                          {midiToNoteName(s.openMidi)}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Input Level Meter */}
            <div className="mt-3 pt-2.5 border-t border-slate-800">
              <div className="flex items-center justify-between text-[11px] mb-1">
                <span className="text-slate-400">
                  Eingangspegel {activeDeviceLabel ? `(${activeDeviceLabel})` : ''}
                </span>
                <span className="font-mono text-slate-400">{levelPercent}%</span>
              </div>
              <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-75 ${
                    levelPercent > 88
                      ? 'bg-rose-500'
                      : levelPercent > 65
                        ? 'bg-amber-400'
                        : 'bg-emerald-400'
                  }`}
                  style={{ width: `${levelPercent}%` }}
                />
              </div>
            </div>
          </div>

          {/* AUDIO INPUT DEVICE SELECTION (iRig HD2) */}
          <div className="p-3.5 rounded-2xl bg-slate-800/55 border border-slate-700/60 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-white flex items-center gap-2">
                <Mic className="w-4 h-4 text-emerald-400" />
                Audio-Eingang (Gitarre / Bass / Mikro)
              </span>
              <button
                type="button"
                onClick={onRefreshDevices}
                className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-900 hover:bg-slate-700 text-[11px] text-slate-300 border border-slate-700 transition"
                title="Geräteliste aktualisieren"
              >
                <RefreshCw className="w-3 h-3" />
                Suchen
              </button>
            </div>

            {inputDevices.length > 0 ? (
              <div className="space-y-1.5">
                {inputDevices.map((dev) => {
                  const selected =
                    settings.inputDeviceId === dev.deviceId ||
                    (settings.inputDeviceId === 'default' && dev.deviceId === 'default');
                  return (
                    <button
                      key={dev.deviceId}
                      type="button"
                      onClick={() => onUpdateSettings({ inputDeviceId: dev.deviceId })}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left text-xs transition ${
                        selected
                          ? 'bg-emerald-500/18 border-emerald-400 text-white font-semibold'
                          : 'bg-slate-900/70 border-slate-700/80 text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      <span className="truncate flex items-center gap-2">
                        {dev.isIRig && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/25 text-emerald-300 text-[10px] font-bold shrink-0">
                            iRig
                          </span>
                        )}
                        <span className="truncate">{dev.label}</span>
                      </span>
                      {selected && <Check className="w-4 h-4 text-emerald-400 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-slate-400">
                Tippe oben auf <strong className="text-sky-300">Eingang starten</strong>, um alle angeschlossenen USB-Interfaces (z. B. iRig HD2) anzuzeigen.
              </p>
            )}

            {/* Direct Interface vs Acoustic Room Mic */}
            {mode !== 'vocal' && (
              <div className="pt-2 border-t border-slate-700/60">
                <div className="text-xs font-semibold text-slate-200 mb-1.5">
                  Signal-Verarbeitung (Gitarre &amp; Bass)
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ instrumentEchoCancellation: false })}
                    className={`flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl border text-xs font-bold transition ${
                      !settings.instrumentEchoCancellation
                        ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                        : 'bg-slate-900/70 border-slate-700 text-slate-300'
                    }`}
                  >
                    <Cable className="w-3.5 h-3.5" />
                    Direkt / iRig HD2
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ instrumentEchoCancellation: true })}
                    className={`flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl border text-xs font-bold transition ${
                      settings.instrumentEchoCancellation
                        ? 'bg-sky-500/20 border-sky-400 text-sky-300'
                        : 'bg-slate-900/70 border-slate-700 text-slate-300'
                    }`}
                  >
                    <Speaker className="w-3.5 h-3.5" />
                    Raum-Mikro (Akustik)
                  </button>
                </div>
                <p className="text-[11px] text-slate-400 mt-1.5">
                  Im Modus <strong className="text-emerald-300">Direkt / iRig HD2</strong> sind Echo-Filter &amp; Rauschunterdrückung deaktiviert – perfekt für saubere Bass-Töne &amp; Akkorde ohne Störung durch die Band-Ausgabe!
                </p>
              </div>
            )}
          </div>

          {/* AUDIO OUTPUT DEVICE SELECTION (iRig 3.5mm jack vs Laptop Speakers) */}
          <div className="p-3.5 rounded-2xl bg-slate-800/55 border border-slate-700/60 space-y-2.5">
            <div className="text-sm font-bold text-white flex items-center gap-2">
              <Headphones className="w-4 h-4 text-sky-400" />
              Audio-Ausgabe (Band-Spuren &amp; Monitoring)
            </div>
            <p className="text-xs text-slate-400">
              Wähle, ob die anderen Spuren über die <strong className="text-slate-200">3,5-mm-Klinke am iRig HD2</strong> oder über die <strong className="text-slate-200">Laptop-Lautsprecher</strong> ausgegeben werden sollen.
            </p>

            {canSelectOutput && outputDevices.length > 0 ? (
              <div className="space-y-1.5">
                {outputDevices.map((dev) => {
                  const selected =
                    settings.outputDeviceId === dev.deviceId ||
                    (settings.outputDeviceId === 'default' && dev.deviceId === 'default');
                  return (
                    <button
                      key={dev.deviceId}
                      type="button"
                      onClick={() => onUpdateSettings({ outputDeviceId: dev.deviceId })}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left text-xs transition ${
                        selected
                          ? 'bg-sky-500/18 border-sky-400 text-white font-semibold'
                          : 'bg-slate-900/70 border-slate-700/80 text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      <span className="truncate flex items-center gap-2">
                        {dev.isIRig && (
                          <span className="px-1.5 py-0.5 rounded bg-sky-500/25 text-sky-300 text-[10px] font-bold shrink-0">
                            iRig 3,5mm
                          </span>
                        )}
                        <span className="truncate">{dev.label}</span>
                      </span>
                      {selected && <Check className="w-4 h-4 text-sky-400 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="p-2.5 rounded-xl bg-slate-900/70 border border-slate-700/70 text-xs text-slate-300">
                Dein Browser nutzt automatisch das Standard-Ausgabegerät deines Systems (in Windows/macOS oder iPadOS kannst du dort direkt zwischen <strong>iRig HD2 (3,5 mm)</strong> und <strong>Lautsprecher</strong> wechseln). In Chrome &amp; Edge kannst du das Ausgabegerät direkt hier umschalten.
              </div>
            )}
          </div>

          {/* OPTIONAL DIRECT SOFTWARE MONITORING (for Guitar / Bass) */}
          {mode !== 'vocal' && (
            <div className="p-3.5 rounded-2xl bg-slate-800/55 border border-slate-700/60 space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-bold text-white flex items-center gap-2">
                    <Volume2 className="w-4 h-4 text-amber-400" />
                    Eigenes Instrument mithören (Monitor)
                  </div>
                  <div className="text-xs text-slate-400 mt-0.5">
                    Mischt deine E-Gitarre / deinen E-Bass mit warmem Clean-Amp-Sound in die Audio-Ausgabe (nur mit iRig/Kabel einschalten).
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.directMonitoring}
                  onClick={() => onUpdateSettings({ directMonitoring: !settings.directMonitoring })}
                  className={`w-12 h-7 rounded-full p-1 transition-colors shrink-0 ${
                    settings.directMonitoring ? 'bg-amber-400' : 'bg-slate-700'
                  }`}
                >
                  <span
                    className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                      settings.directMonitoring ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {settings.directMonitoring && (
                <div className="pt-1">
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="text-slate-300 font-semibold">Monitor-Lautstärke</span>
                    <span className="font-mono text-amber-300">
                      {Math.round(settings.monitorVolume * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={140}
                    step={5}
                    value={Math.round(settings.monitorVolume * 100)}
                    onChange={(e) =>
                      onUpdateSettings({ monitorVolume: Number(e.target.value) / 100 })
                    }
                    className="w-full h-1.5 accent-amber-400 bg-slate-700 rounded-lg cursor-pointer"
                  />
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-slate-900/85 border-t border-slate-800 flex items-center justify-between gap-2">
          <span className="text-[11px] text-slate-400">
            Tipp: Am iRig HD2 den Gain-Regler so einstellen, dass die LED grün/gelb leuchtet.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 px-4 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs transition"
          >
            Fertig
          </button>
        </div>
      </div>
    </div>
  );
};

import React from 'react';
import { Award, RotateCcw, Sparkles, Star, X } from 'lucide-react';
import type { PracticeMode, ScoreSummary } from '../types/music';

interface ScoreModalProps {
  open: boolean;
  songTitle: string;
  practiceMode?: PracticeMode;
  summary: ScoreSummary;
  onReplay: () => void;
  onClose: () => void;
}

export const ScoreModal: React.FC<ScoreModalProps> = ({
  open,
  songTitle,
  practiceMode = 'vocal',
  summary,
  onReplay,
  onClose,
}) => {
  if (!open) return null;

  const isInstrument = practiceMode !== 'vocal';
  const message =
    summary.stars === 3
      ? isInstrument
        ? 'Mega gespielt! Du triffst die Bünde & das Timing wie ein Profi!'
        : 'Mega gesungen! Du triffst die Töne wie ein Profi!'
      : summary.stars === 2
        ? isInstrument
          ? 'Richtig stark! Noch ein paar Durchgänge und jeder Bund sitzt perfekt!'
          : 'Richtig stark! Noch ein paar Runden und es sitzen alle Töne!'
        : summary.stars === 1
          ? 'Super Start! Probier mal 80% Tempo oder übe einzelne Abschnitte im Loop.'
          : isInstrument
            ? 'Tipp: Schließe dein iRig HD2 an und aktiviere den Eingang — grüne Bünde zeigen Treffer!'
            : 'Tipp: Schalte das Mikrofon ein und singe mit — grüne Balken zeigen perfekte Töne!';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <div className="relative w-full max-w-md bg-gradient-to-b from-[#131d38] to-[#0b1123] border border-slate-700/80 rounded-3xl p-6 shadow-2xl text-center">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 p-2 rounded-full bg-slate-800/80 text-slate-400 hover:text-white transition"
          aria-label="Schließen"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-bold mb-3">
          <Sparkles className="w-3.5 h-3.5" />
          Durchgang geschafft!
        </div>

        <h2 className="text-xl font-extrabold text-white">{songTitle}</h2>

        {/* Stars */}
        <div className="flex items-center justify-center gap-3 my-5">
          {[1, 2, 3].map((idx) => {
            const lit = summary.stars >= idx;
            return (
              <Star
                key={idx}
                className={`w-11 h-11 transition-transform ${
                  lit
                    ? 'text-amber-400 fill-amber-400 drop-shadow-[0_0_16px_rgba(251,191,36,0.55)] scale-110'
                    : 'text-slate-700'
                }`}
              />
            );
          })}
        </div>

        <p className="text-sm text-slate-300 mb-5">{message}</p>

        {/* Stats grid */}
        <div className="grid grid-cols-3 gap-2.5 mb-6">
          <div className="p-3 rounded-2xl bg-slate-900/75 border border-slate-800">
            <div className="text-2xl font-extrabold text-emerald-400">
              {summary.accuracyPercent}%
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">Genauigkeit</div>
          </div>
          <div className="p-3 rounded-2xl bg-slate-900/75 border border-slate-800">
            <div className="text-2xl font-extrabold text-sky-400">
              {summary.notesPassed}
              <span className="text-sm text-slate-500 font-semibold">/{summary.notesAttempted}</span>
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              {isInstrument ? 'Noten getroffen' : 'Töne getroffen'}
            </div>
          </div>
          <div className="p-3 rounded-2xl bg-slate-900/75 border border-slate-800">
            <div className="text-2xl font-extrabold text-amber-400 flex items-center justify-center gap-1">
              <Award className="w-5 h-5" />
              {summary.bestStreak}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">Beste Serie</div>
          </div>
        </div>

        <div className="flex gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-3 rounded-2xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-sm transition"
          >
            Weiter üben
          </button>
          <button
            type="button"
            onClick={onReplay}
            className="flex-1 py-3 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 transition"
          >
            <RotateCcw className="w-4 h-4" />
            Nochmal!
          </button>
        </div>
      </div>
    </div>
  );
};

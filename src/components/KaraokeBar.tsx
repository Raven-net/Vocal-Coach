import React from 'react';
import type { LyricLine } from '../types/music';

interface KaraokeBarProps {
  lines: LyricLine[];
  songTime: number;
  visible: boolean;
}

export const KaraokeBar: React.FC<KaraokeBarProps> = ({ lines, songTime, visible }) => {
  if (!visible) return null;

  if (lines.length === 0) {
    return (
      <div className="px-4 py-2 bg-[#0d1428]/95 border-t border-slate-800/80 text-center text-xs text-slate-400">
        Für dieses Lied ist noch kein Liedtext hinterlegt (optional .lrc-Datei in der Song-Liste laden).
      </div>
    );
  }

  // Find active line (prefer real sung lyrics over instrumental cues; anticipate sung lines by 0.4s)
  let activeIdx = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i];
    const lead = l.isCue ? 0 : 0.4;
    const trail = l.isCue ? 0 : 0.18;
    if (songTime >= l.startTime - lead && songTime <= l.endTime + trail) {
      activeIdx = i;
      break;
    }
  }

  let nextIdx = -1;
  if (activeIdx === -1) {
    nextIdx = lines.findIndex((l) => l.startTime > songTime);
    if (nextIdx === -1) activeIdx = lines.length - 1;
  } else if (activeIdx + 1 < lines.length) {
    nextIdx = activeIdx + 1;
  }

  const activeLine = activeIdx >= 0 ? lines[activeIdx] : null;
  const nextLine = nextIdx >= 0 ? lines[nextIdx] : null;

  return (
    <div className="px-3 sm:px-6 py-2 sm:py-2.5 bg-gradient-to-b from-[#0c1327] to-[#090e1d] border-t border-slate-800/80 select-none">
      <div className="max-w-3xl mx-auto flex flex-col items-center justify-center min-h-[44px] sm:min-h-[52px]">
        {activeLine ? (
          activeLine.isCue ? (
            <p className="text-sm sm:text-base font-medium text-sky-300 text-center tracking-wide">
              {activeLine.text}
            </p>
          ) : (
            <p className="text-base sm:text-xl font-bold text-center leading-snug tracking-tight flex flex-wrap justify-center">
              {activeLine.tokens.map((tok, idx) => {
                const isPast = songTime > tok.endTime;
                const isNow = songTime >= tok.startTime - 0.04 && songTime <= tok.endTime + 0.04;
                const spacing = idx < activeLine.tokens.length - 1 && !tok.joinNext ? '\u00A0' : '';
                return (
                  <span
                    key={`${activeLine.id}-${idx}`}
                    className={
                      isNow
                        ? 'text-emerald-400 drop-shadow-[0_0_10px_rgba(74,222,128,0.65)] scale-[1.03] transition-transform duration-75'
                        : isPast
                          ? 'text-emerald-200/80'
                          : 'text-slate-100/90'
                    }
                  >
                    {tok.text}
                    {spacing}
                  </span>
                );
              })}
            </p>
          )
        ) : (
          <p className="text-sm text-slate-400 italic text-center">…</p>
        )}

        {nextLine && (
          <p className="mt-0.5 text-xs sm:text-sm text-slate-400/85 text-center truncate max-w-full">
            <span className="text-slate-500 mr-1.5 text-[10px] uppercase tracking-wider font-semibold">
              Danach:
            </span>
            {nextLine.text}
          </p>
        )}
      </div>
    </div>
  );
};

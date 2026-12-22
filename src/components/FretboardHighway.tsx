import React, { useEffect, useRef } from 'react';
import { midiToNoteName } from '../audio/midiParser';
import { findBestLiveFretPosition } from '../engine/tabMapper';
import type { TabScoringEngine } from '../engine/tabScoringEngine';
import type {
  ParsedSong,
  PitchSample,
  PracticeSettings,
  StringConfig,
  TabChordGroup,
} from '../types/music';

interface Sparkle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

interface FretboardHighwayProps {
  mode: 'guitar' | 'bass';
  song: ParsedSong;
  strings: StringConfig[];
  groups: TabChordGroup[];
  scoringEngine: TabScoringEngine;
  getSongTime: () => number;
  getLatestSample: () => PitchSample | null;
  isPlaying: boolean;
  settings: PracticeSettings;
  countInBeat: number | null;
  loopRange: { start: number; end: number } | null;
  onSeekToTime?: (songTime: number) => void;
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export const FretboardHighway: React.FC<FretboardHighwayProps> = ({
  mode,
  song,
  strings,
  groups,
  scoringEngine,
  getSongTime,
  getLatestSample,
  isPlaying,
  settings,
  countInBeat,
  loopRange,
  onSeekToTime,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sparklesRef = useRef<Sparkle[]>([]);
  const lastSparkleGroupRef = useRef<number>(-1);
  const lastContinuousSparkleRef = useRef<number>(0);
  const stringVibRef = useRef<Map<number, number>>(new Map()); // stringNumber -> vibration energy (0..1)

  const propsRef = useRef({
    mode,
    song,
    strings,
    groups,
    scoringEngine,
    getSongTime,
    getLatestSample,
    isPlaying,
    settings,
    countInBeat,
    loopRange,
  });
  propsRef.current = {
    mode,
    song,
    strings,
    groups,
    scoringEngine,
    getSongTime,
    getLatestSample,
    isPlaying,
    settings,
    countInBeat,
    loopRange,
  };

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    let width = container.clientWidth || 360;
    let height = container.clientHeight || 280;

    const updateSize = () => {
      const rect = container.getBoundingClientRect();
      width = Math.max(240, rect.width);
      height = Math.max(180, rect.height);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    };

    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(container);

    let rafId = 0;
    let lastFrameTs = performance.now();

    const draw = (ts: number) => {
      rafId = requestAnimationFrame(draw);
      const dt = Math.min(0.05, (ts - lastFrameTs) / 1000);
      lastFrameTs = ts;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const {
        mode: curMode,
        song: curSong,
        strings: curStrings,
        groups: curGroups,
        scoringEngine: scorer,
        getSongTime: readTime,
        getLatestSample: readSample,
        isPlaying: playing,
        settings: cfg,
        countInBeat: cBeat,
        loopRange: loop,
      } = propsRef.current;

      const dpr = canvas.width / width;
      ctx.save();
      ctx.scale(dpr, dpr);

      const songTime = readTime();
      const latestSample = readSample();
      const activeGroup = scorer.getActiveGroup(songTime);
      const activeEval = activeGroup ? scorer.getGroupEvaluation(activeGroup.id) : undefined;
      const isHittingNow = Boolean(
        activeGroup &&
          ((latestSample && latestSample.status === 'hit') || activeEval?.passed)
      );

      // Visual string ordering: standard Yousician/TAB has string 1 (high e / G) at top,
      // flipped mode places low E at top.
      const orderedStrings = cfg.flipStrings ? [...curStrings].reverse() : curStrings;
      const numStrings = orderedStrings.length;

      // Layout metrics
      const railW = width < 480 ? 50 : 62;
      const topBarH = 34;
      const neckMarginY = Math.max(20, Math.min(44, height * 0.08));
      const plotX = railW;
      const plotW = width - railW;
      const neckTop = topBarH + neckMarginY;
      const neckBottom = height - neckMarginY;
      const neckH = Math.max(100, neckBottom - neckTop);

      // Vertical position for each string (with generous inner padding so badges never clip)
      const innerPadY = Math.min(34, neckH / (numStrings * 1.9));
      const usableNeckH = Math.max(60, neckH - innerPadY * 2);
      const stringSpacing = numStrings > 1 ? usableNeckH / (numStrings - 1) : 0;

      const stringIndexMap = new Map<number, number>();
      orderedStrings.forEach((s, idx) => stringIndexMap.set(s.stringNumber, idx));

      const stringToY = (stringNumber: number): number => {
        const idx = stringIndexMap.get(stringNumber) ?? 0;
        return neckTop + innerPadY + idx * stringSpacing;
      };

      // Generous, crisp fret-number badge sizing scaled to string spacing
      const badgeRadius = Math.max(
        13,
        Math.min(curMode === 'bass' ? 23 : 20, stringSpacing * 0.37)
      );

      // Horizontal timeline scaling (smooth right -> left motion)
      const pxPerSec = Math.max(135, Math.min(255, plotW / 3.9));
      const playheadX = plotX + Math.max(70, Math.min(plotW * 0.24, 210));
      const timeToX = (t: number): number => playheadX + (t - songTime) * pxPerSec;

      const visibleStart = songTime - (playheadX - plotX) / pxPerSec - 0.6;
      const visibleEnd = songTime + (width - playheadX) / pxPerSec + 0.6;

      // Determine live played (string, fret) for single-note player feedback
      let livePos: { stringNumber: number; fret: number } | null = null;
      if (latestSample && latestSample.midi !== null) {
        const prefNote = activeGroup?.notes.length === 1 ? activeGroup.notes[0] : undefined;
        livePos = findBestLiveFretPosition(
          latestSample.midi,
          curStrings,
          prefNote?.stringNumber,
          prefNote?.fret
        );
      }

      // Update string vibration decay + excite hit/live strings
      for (const s of curStrings) {
        const curV = stringVibRef.current.get(s.stringNumber) ?? 0;
        stringVibRef.current.set(s.stringNumber, curV > 0.01 ? curV * Math.pow(0.08, dt) : 0);
      }
      if (activeGroup && isHittingNow) {
        for (const n of activeGroup.notes) {
          stringVibRef.current.set(n.stringNumber, 1.0);
        }
      } else if (livePos && latestSample && latestSample.rms > cfg.micSensitivity) {
        const prev = stringVibRef.current.get(livePos.stringNumber) ?? 0;
        stringVibRef.current.set(livePos.stringNumber, Math.max(prev, 0.55));
      }

      // 1. Deep Studio Background
      const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
      bgGrad.addColorStop(0, '#070a14');
      bgGrad.addColorStop(0.5, '#0b0f1e');
      bgGrad.addColorStop(1, '#070a14');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // 2. Guitar / Bass Fretboard Neck Surface (warm dark rosewood/ebony sheen)
      const neckGrad = ctx.createLinearGradient(0, neckTop, 0, neckBottom);
      neckGrad.addColorStop(0, '#17131e');
      neckGrad.addColorStop(0.15, '#1e1722');
      neckGrad.addColorStop(0.5, '#221a25');
      neckGrad.addColorStop(0.85, '#1d1620');
      neckGrad.addColorStop(1, '#14101a');
      ctx.fillStyle = neckGrad;
      ctx.fillRect(plotX, neckTop, plotW, neckH);

      // Subtle fretboard inlays (soft pearloid diamond/dot shimmer along center)
      ctx.fillStyle = 'rgba(248, 250, 252, 0.025)';
      const midNeckY = neckTop + neckH / 2;
      for (let ix = plotX + 120; ix < width; ix += 220) {
        ctx.beginPath();
        ctx.arc(ix, midNeckY, 7, 0, Math.PI * 2);
        ctx.fill();
      }

      // Top & bottom fretboard binding rails (cream/warm ivory accents)
      ctx.fillStyle = 'rgba(245, 222, 179, 0.22)';
      ctx.fillRect(plotX, neckTop - 2, plotW, 2.5);
      ctx.fillRect(plotX, neckBottom, plotW, 2.5);

      // Clip scrollable stage
      ctx.save();
      ctx.beginPath();
      ctx.rect(plotX, 0, plotW, height);
      ctx.clip();

      // 3. Loop Range Overlay
      if (loop) {
        const lx1 = timeToX(loop.start);
        const lx2 = timeToX(loop.end);
        ctx.fillStyle = 'rgba(2, 6, 23, 0.5)';
        if (lx1 > plotX) {
          ctx.fillRect(plotX, topBarH, Math.max(0, Math.min(width, lx1) - plotX), height - topBarH);
        }
        if (lx2 < width) {
          const sx = Math.max(plotX, lx2);
          ctx.fillRect(sx, topBarH, width - sx, height - topBarH);
        }
        ctx.strokeStyle = 'rgba(52, 211, 153, 0.65)';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        if (lx1 >= plotX && lx1 <= width) {
          ctx.beginPath();
          ctx.moveTo(lx1, topBarH);
          ctx.lineTo(lx1, height);
          ctx.stroke();
        }
        if (lx2 >= plotX && lx2 <= width) {
          ctx.beginPath();
          ctx.moveTo(lx2, topBarH);
          ctx.lineTo(lx2, height);
          ctx.stroke();
        }
        ctx.setLineDash([]);
      }

      // 4. Bar & Beat Vertical Gridlines (scrolling like moving frets/measures)
      const beatsPerBar = curSong.timeSignatures[0]?.numerator ?? 4;
      const secPerBeat = 60 / curSong.initialBpm;
      const secPerBar = secPerBeat * beatsPerBar;
      const firstBar = Math.max(0, Math.floor(visibleStart / secPerBar));
      const lastBar = Math.min(curSong.totalBars + 1, Math.ceil(visibleEnd / secPerBar));

      for (let b = firstBar; b <= lastBar; b++) {
        const barTime = b * secPerBar;
        const bx = timeToX(barTime);

        // Metallic bar divider across fretboard
        ctx.beginPath();
        ctx.moveTo(bx, neckTop);
        ctx.lineTo(bx, neckBottom);
        ctx.strokeStyle = 'rgba(226, 232, 240, 0.16)';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        // Subtle beat subdivisions
        for (let beat = 1; beat < beatsPerBar; beat++) {
          const beatX = timeToX(barTime + beat * secPerBeat);
          ctx.beginPath();
          ctx.moveTo(beatX, neckTop);
          ctx.lineTo(beatX, neckBottom);
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.055)';
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }

      // 5. Top Bar: Bar numbers, Chords, Section tags
      ctx.fillStyle = 'rgba(9, 13, 26, 0.9)';
      ctx.fillRect(plotX, 0, plotW, topBarH);
      ctx.beginPath();
      ctx.moveTo(plotX, topBarH);
      ctx.lineTo(width, topBarH);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
      ctx.lineWidth = 1;
      ctx.stroke();

      for (let b = firstBar; b <= lastBar; b++) {
        const bx = timeToX(b * secPerBar);
        ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';
        ctx.font = '600 10px ui-sans-serif, system-ui, sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${b + 1}`, bx + 4, topBarH * 0.52);
      }

      for (const ch of curSong.chords) {
        if (ch.time < visibleStart - 1 || ch.time > visibleEnd + 1) continue;
        const cx = timeToX(ch.time);
        ctx.fillStyle = '#fde68a';
        ctx.font = '800 12px ui-sans-serif, system-ui, sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(ch.symbol, cx + 22, topBarH * 0.52);
      }

      for (const sec of curSong.sections) {
        if (sec.startTime < visibleStart - 1 || sec.startTime > visibleEnd + 1) continue;
        const sx = timeToX(sec.startTime);
        ctx.beginPath();
        ctx.moveTo(sx, topBarH);
        ctx.lineTo(sx, neckBottom);
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.font = '700 10px ui-sans-serif, system-ui, sans-serif';
        const tagW = ctx.measureText(sec.name).width + 14;
        const tagY = Math.max(topBarH + 4, neckTop - 22);
        roundRectPath(ctx, sx + 5, tagY, tagW, 18, 9);
        ctx.fillStyle = 'rgba(14, 116, 144, 0.48)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = '#e0f2fe';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(sec.name, sx + 12, tagY + 9);
      }

      // 6. The 6 Guitar / 4 Bass Strings (with realistic thickness & live vibration!)
      const activeStringSet = new Set(activeGroup?.notes.map((n) => n.stringNumber) ?? []);
      for (const s of orderedStrings) {
        const y = stringToY(s.stringNumber);
        const vib = stringVibRef.current.get(s.stringNumber) ?? 0;
        const isTargeted = activeStringSet.has(s.stringNumber);
        const isHitString = isTargeted && isHittingNow;

        // Subtle shadow beneath each string for depth
        ctx.beginPath();
        ctx.moveTo(plotX, y + 2);
        ctx.lineTo(width, y + 2);
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
        ctx.lineWidth = s.thickness + 1;
        ctx.stroke();

        // String glow when active or vibrating
        if (vib > 0.08 || isTargeted) {
          ctx.beginPath();
          ctx.moveTo(plotX, y);
          ctx.lineTo(width, y);
          ctx.strokeStyle = isHitString ? '#4ade80' : s.color;
          ctx.globalAlpha = isHitString ? 0.38 : isTargeted ? 0.2 : vib * 0.26;
          ctx.lineWidth = s.thickness + 8;
          ctx.stroke();
          ctx.globalAlpha = 1;
        }

        // Main metallic/colored string line (with smooth damped vibration wave!)
        ctx.beginPath();
        if (vib > 0.06) {
          const amp = vib * 3.4;
          const phase = ts * 0.095 + s.stringNumber * 1.7;
          ctx.moveTo(plotX, y);
          const step = 14;
          for (let sx = plotX; sx <= width; sx += step) {
            const dist = Math.abs(sx - playheadX);
            const env = Math.exp(-dist / 260);
            const dy = Math.sin(phase + sx * 0.045) * amp * env;
            ctx.lineTo(sx, y + dy);
          }
        } else {
          ctx.moveTo(plotX, y);
          ctx.lineTo(width, y);
        }

        const strGrad = ctx.createLinearGradient(0, y - s.thickness, 0, y + s.thickness);
        if (isHitString) {
          strGrad.addColorStop(0, '#bbf7d0');
          strGrad.addColorStop(0.5, '#4ade80');
          strGrad.addColorStop(1, '#16a34a');
        } else {
          // Subtle metallic sheen tinted by the string's color identity
          strGrad.addColorStop(0, '#f1f5f9');
          strGrad.addColorStop(0.55, s.color);
          strGrad.addColorStop(1, '#475569');
        }
        ctx.strokeStyle = strGrad;
        ctx.lineWidth = s.thickness;
        ctx.stroke();
      }

      // 7. Playhead Vertical Target Line + Per-String Target Rings
      const beamGrad = ctx.createLinearGradient(playheadX - 18, 0, playheadX + 18, 0);
      beamGrad.addColorStop(0, 'rgba(56, 189, 248, 0)');
      beamGrad.addColorStop(
        0.5,
        isHittingNow ? 'rgba(74, 222, 128, 0.28)' : 'rgba(248, 250, 252, 0.12)'
      );
      beamGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = beamGrad;
      ctx.fillRect(playheadX - 18, neckTop, 36, neckH);

      ctx.beginPath();
      ctx.moveTo(playheadX, neckTop - 2);
      ctx.lineTo(playheadX, neckBottom + 2);
      ctx.strokeStyle = isHittingNow ? '#4ade80' : 'rgba(248, 250, 252, 0.72)';
      ctx.lineWidth = isHittingNow ? 3 : 2;
      ctx.stroke();

      // Target sockets on each string at playhead
      for (const s of orderedStrings) {
        const sy = stringToY(s.stringNumber);
        const isTarget = activeStringSet.has(s.stringNumber);
        ctx.beginPath();
        ctx.arc(playheadX, sy, badgeRadius * 0.78, 0, Math.PI * 2);
        ctx.fillStyle =
          isTarget && isHittingNow
            ? 'rgba(34, 197, 94, 0.25)'
            : isTarget
              ? 'rgba(255, 255, 255, 0.09)'
              : 'rgba(9, 13, 26, 0.65)';
        ctx.fill();
        ctx.lineWidth = isTarget ? 2.2 : 1.4;
        ctx.strokeStyle =
          isTarget && isHittingNow
            ? '#4ade80'
            : isTarget
              ? s.color
              : 'rgba(148, 163, 184, 0.35)';
        ctx.stroke();
      }

      // 8. Scrolling Fret-Number Notes & Chords (Right -> Left, Yousician Style!)
      const stringCfgByNum = new Map(curStrings.map((s) => [s.stringNumber, s]));
      let visibleGroupCount = 0;
      let lastChordPillRightX = -Infinity;
      let lastChordPillSymbol = '';

      for (let gi = 0; gi < curGroups.length; gi++) {
        const grp = curGroups[gi];
        if (grp.endTime < visibleStart) continue;
        if (grp.startTime > visibleEnd) break;
        visibleGroupCount++;

        const ev = scorer.getGroupEvaluation(grp.id);
        const isActive = activeGroup?.id === grp.id;
        const isPast = grp.endTime < songTime - 0.03;
        const isPassed = Boolean(ev?.passed);
        const isMissedPast = Boolean(isPast && !isPassed && ev?.completed);

        const x1 = timeToX(grp.startTime);
        const x2 = timeToX(grp.endTime);
        const tailLen = Math.max(0, x2 - x1 - badgeRadius * 0.5);

        // If chord (2+ simultaneous notes), draw vertical connector bar linking strings + chord pill
        if (grp.notes.length >= 2) {
          const ys = grp.notes.map((n) => stringToY(n.stringNumber));
          const minY = Math.min(...ys);
          const maxY = Math.max(...ys);

          ctx.beginPath();
          ctx.moveTo(x1, minY);
          ctx.lineTo(x1, maxY);
          ctx.strokeStyle = isPassed
            ? 'rgba(74, 222, 128, 0.9)'
            : isMissedPast
              ? 'rgba(251, 113, 133, 0.45)'
              : isActive
                ? 'rgba(255, 255, 255, 0.9)'
                : 'rgba(226, 232, 240, 0.48)';
          ctx.lineWidth = isPassed || isActive ? 4 : 3;
          ctx.stroke();

          // Chord name pill floating above the highest note of the chord (deduplicated on fast repeated strums)
          if (grp.chordSymbol) {
            ctx.font = '800 11px ui-sans-serif, system-ui, sans-serif';
            const cw = Math.max(26, ctx.measureText(grp.chordSymbol).width + 12);
            const pillLeft = x1 - cw / 2;
            const isNewChord = grp.chordSymbol !== lastChordPillSymbol;
            const hasRoom = pillLeft >= lastChordPillRightX + 6;
            if (isNewChord || hasRoom) {
              const ch = 18;
              const cy = Math.max(neckTop + 4, minY - badgeRadius - ch - 4);
              roundRectPath(ctx, pillLeft, cy, cw, ch, 6);
              ctx.fillStyle = isPassed
                ? 'rgba(22, 163, 74, 0.92)'
                : isActive
                  ? 'rgba(245, 158, 11, 0.92)'
                  : 'rgba(15, 23, 42, 0.88)';
              ctx.fill();
              ctx.strokeStyle = isPassed
                ? '#86efac'
                : isActive
                  ? '#fde68a'
                  : 'rgba(251, 191, 36, 0.55)';
              ctx.lineWidth = 1.1;
              ctx.stroke();

              ctx.fillStyle = isPassed || isActive ? '#052e16' : '#fde68a';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(grp.chordSymbol, x1, cy + ch / 2 + 0.5);
              lastChordPillRightX = pillLeft + cw;
              lastChordPillSymbol = grp.chordSymbol;
            }
          }
        }

        // Draw sustain tails first, then crisp fret-number badges on top
        for (const note of grp.notes) {
          const sCfg = stringCfgByNum.get(note.stringNumber);
          const baseColor = sCfg?.color ?? '#38bdf8';
          const y = stringToY(note.stringNumber);
          const noteHit = isPassed || Boolean(ev?.matchedNoteIds.has(note.noteId));

          // Sustain bar/ribbon extending rightward along the string
          if (tailLen > badgeRadius * 0.75) {
            const tailH = Math.max(8, badgeRadius * 0.62);
            const tx = x1;
            const ty = y - tailH / 2;
            const tw = Math.max(6, x2 - x1 - 4);

            roundRectPath(ctx, tx, ty, tw, tailH, tailH / 2);
            ctx.fillStyle = isPassed
              ? 'rgba(34, 197, 94, 0.42)'
              : isMissedPast
                ? 'rgba(244, 63, 94, 0.18)'
                : 'rgba(15, 23, 42, 0.62)';
            ctx.fill();

            // Colored base sheen inside tail
            ctx.save();
            roundRectPath(ctx, tx, ty, tw, tailH, tailH / 2);
            ctx.clip();

            if (!isPast && !isPassed) {
              ctx.fillStyle = baseColor;
              ctx.globalAlpha = isActive ? 0.42 : 0.3;
              ctx.fillRect(tx, ty, tw, tailH);
              ctx.globalAlpha = 1;
            }

            // Paint evaluated accuracy slices along the sustain tail
            if (ev && ev.slices.length > 0) {
              for (const sl of ev.slices) {
                if (sl.status === 'unvoiced') continue;
                const sx = tx + sl.startFrac * tw;
                const sw = Math.max(3, (sl.endFrac - sl.startFrac) * tw + 1);
                ctx.fillStyle =
                  sl.status === 'hit'
                    ? '#4ade80'
                    : sl.status === 'close'
                      ? '#fbbf24'
                      : '#fb7185';
                ctx.fillRect(sx, ty, sw, tailH);
              }
            }
            ctx.restore();

            roundRectPath(ctx, tx, ty, tw, tailH, tailH / 2);
            ctx.strokeStyle = isPassed
              ? 'rgba(74, 222, 128, 0.85)'
              : isMissedPast
                ? 'rgba(251, 113, 133, 0.3)'
                : baseColor;
            ctx.globalAlpha = isPassed ? 0.9 : isMissedPast ? 0.5 : 0.65;
            ctx.lineWidth = 1.25;
            ctx.stroke();
            ctx.globalAlpha = 1;
          }

          // Fret-Number Head Badge (rounded pill/square like Yousician!)
          const r = badgeRadius;
          const bw = note.fret >= 10 ? r * 2.35 : r * 2.05;
          const bh = r * 1.88;
          const bx = x1 - bw / 2;
          const by = y - bh / 2;
          const corner = Math.min(10, bh * 0.42);

          // Glow halo for active or hit note
          if (isActive || (noteHit && Math.abs(songTime - grp.startTime) < 0.7)) {
            ctx.save();
            ctx.shadowColor = noteHit ? 'rgba(74, 222, 128, 0.9)' : baseColor;
            ctx.shadowBlur = noteHit ? 20 : 13;
            roundRectPath(ctx, bx, by, bw, bh, corner);
            ctx.fillStyle = noteHit ? 'rgba(34, 197, 94, 0.35)' : 'rgba(255, 255, 255, 0.14)';
            ctx.fill();
            ctx.restore();
          }

          // Main fret badge body
          roundRectPath(ctx, bx, by, bw, bh, corner);
          if (noteHit) {
            const hitGrad = ctx.createLinearGradient(bx, by, bx, by + bh);
            hitGrad.addColorStop(0, '#4ade80');
            hitGrad.addColorStop(1, '#16a34a');
            ctx.fillStyle = hitGrad;
          } else if (isMissedPast) {
            ctx.fillStyle = 'rgba(71, 31, 46, 0.85)';
          } else if (ev?.status === 'close' && isActive) {
            const closeGrad = ctx.createLinearGradient(bx, by, bx, by + bh);
            closeGrad.addColorStop(0, '#fcd34d');
            closeGrad.addColorStop(1, '#d97706');
            ctx.fillStyle = closeGrad;
          } else {
            const pillGrad = ctx.createLinearGradient(bx, by, bx, by + bh);
            pillGrad.addColorStop(0, baseColor);
            pillGrad.addColorStop(1, '#0f172a');
            ctx.fillStyle = pillGrad;
            ctx.fill();

            // Rich solid tinted inner fill so fret digit has ultra-high readability
            roundRectPath(ctx, bx + 1.5, by + 1.5, bw - 3, bh - 3, Math.max(4, corner - 1));
            ctx.fillStyle = isPast ? 'rgba(30, 41, 59, 0.88)' : baseColor;
          }
          ctx.fill();

          // Gloss top highlight
          roundRectPath(ctx, bx + 2, by + 1.5, bw - 4, bh * 0.42, Math.max(3, corner - 1));
          ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
          ctx.fill();

          // Crisp border
          roundRectPath(ctx, bx, by, bw, bh, corner);
          ctx.strokeStyle = noteHit
            ? '#bbf7d0'
            : isMissedPast
              ? 'rgba(251, 113, 133, 0.55)'
              : isActive
                ? '#ffffff'
                : 'rgba(255, 255, 255, 0.65)';
          ctx.lineWidth = isActive || noteHit ? 2.2 : 1.4;
          ctx.stroke();

          // BOLD FRET NUMBER DIGIT (e.g. 0, 1, 2, 3, 5, 12)
          const fontSize = Math.round(Math.max(13, Math.min(20, r * 1.05)));
          ctx.font = `900 ${fontSize}px ui-sans-serif, system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = isMissedPast
            ? '#fda4af'
            : isPast && !noteHit
              ? '#cbd5e1'
              : '#090d1a';
          ctx.fillText(String(note.fret), x1, y + 1);

          // Optional small note name underneath badge (when showNoteNames enabled)
          if (cfg.showNoteNames) {
            const nName = midiToNoteName(note.pitch).replace(/\d+$/, '');
            ctx.font = '700 10px ui-sans-serif, system-ui, sans-serif';
            const nw = ctx.measureText(nName).width + 8;
            const ny = y + bh / 2 + 8;
            roundRectPath(ctx, x1 - nw / 2, ny - 6.5, nw, 13, 4);
            ctx.fillStyle = 'rgba(7, 11, 23, 0.84)';
            ctx.fill();
            ctx.fillStyle = noteHit ? '#86efac' : '#e2e8f0';
            ctx.fillText(nName, x1, ny + 0.5);
          }
        }
      }

      // 8b. Upcoming Entry Cue when highway has no visible notes (Intro / Solo / Rest)
      if (visibleGroupCount === 0 && cBeat === null) {
        const nextGrp = curGroups.find((g) => g.startTime > songTime);
        if (nextGrp) {
          const secsLeft = Math.max(0, nextGrp.startTime - songTime);
          const barsLeft = Math.ceil(secsLeft / secPerBar);
          const cx = playheadX + (width - playheadX) * 0.5;
          const cy = neckTop + neckH * 0.5;
          const instrName = curMode === 'bass' ? 'E-Bass' : 'Gitarre';
          const firstNote = nextGrp.notes[0];
          const firstStrLabel = stringCfgByNum.get(firstNote.stringNumber)?.label ?? '';
          const preview =
            nextGrp.notes.length >= 2 && nextGrp.chordSymbol
              ? ` (Akkord ${nextGrp.chordSymbol})`
              : ` (${firstStrLabel}-Saite, Bund ${firstNote.fret})`;
          const msg = `${instrName} startet in ${barsLeft} ${barsLeft === 1 ? 'Takt' : 'Takten'}${preview}`;

          ctx.font = '700 13px ui-sans-serif, system-ui, sans-serif';
          const tw = ctx.measureText(msg).width;
          const boxW = Math.min(plotW - 24, tw + 34);
          const boxH = 40;
          roundRectPath(ctx, cx - boxW / 2, cy - boxH / 2, boxW, boxH, 14);
          ctx.fillStyle = 'rgba(9, 13, 26, 0.88)';
          ctx.fill();
          ctx.strokeStyle = 'rgba(251, 191, 36, 0.5)';
          ctx.lineWidth = 1.3;
          ctx.stroke();

          ctx.fillStyle = '#fef3c7';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(msg, cx, cy);
        }
      }

      // 9. Celebratory Green Sparkles on Hit!
      if (playing && activeGroup && isHittingNow) {
        const isNewGroupHit = activeGroup.id !== lastSparkleGroupRef.current;
        const canEmitContinuous = ts - lastContinuousSparkleRef.current > 55;
        if (isNewGroupHit || canEmitContinuous) {
          lastSparkleGroupRef.current = activeGroup.id;
          lastContinuousSparkleRef.current = ts;
          const burstCount = isNewGroupHit ? 6 : 2;
          for (const note of activeGroup.notes) {
            const sy = stringToY(note.stringNumber);
            for (let k = 0; k < burstCount; k++) {
              const angle = Math.random() * Math.PI * 2;
              const speed = 35 + Math.random() * 85;
              sparklesRef.current.push({
                x: playheadX,
                y: sy,
                vx: Math.cos(angle) * speed - 25,
                vy: Math.sin(angle) * speed,
                life: 0,
                maxLife: 0.38 + Math.random() * 0.25,
                size: 2.2 + Math.random() * 2.8,
                color: Math.random() > 0.35 ? '#4ade80' : '#fef08a',
              });
            }
          }
        }
      }

      const nextSparkles: Sparkle[] = [];
      for (const sp of sparklesRef.current) {
        sp.life += dt;
        if (sp.life >= sp.maxLife) continue;
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        const alpha = 1 - sp.life / sp.maxLife;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, sp.size * alpha, 0, Math.PI * 2);
        ctx.fillStyle = sp.color;
        ctx.globalAlpha = alpha * 0.92;
        ctx.fill();
        nextSparkles.push(sp);
      }
      ctx.globalAlpha = 1;
      sparklesRef.current = nextSparkles;

      // 10. Live Played Note Feedback Badge at Playhead (for single-note playing & tuning feedback!)
      if (livePos && latestSample && latestSample.midi !== null) {
        const isChordActive = Boolean(activeGroup && activeGroup.notes.length >= 2);
        if (!isChordActive) {
          const ly = stringToY(livePos.stringNumber);
          const isHit = latestSample.status === 'hit';
          const isMiss = activeGroup !== null && latestSample.status === 'miss';
          const isClose = activeGroup !== null && latestSample.status === 'close';
          const ringColor = isHit
            ? '#4ade80'
            : isClose
              ? '#fbbf24'
              : isMiss
                ? '#fb7185'
                : '#38bdf8';

          // Glowing ring right at playhead on the detected string
          ctx.beginPath();
          ctx.arc(playheadX, ly, badgeRadius + 4, 0, Math.PI * 2);
          ctx.strokeStyle = ringColor;
          ctx.lineWidth = 2.6;
          ctx.stroke();

          // If not currently sitting on a hit target, show compact detected fret pill to the left of playhead
          if (!isHit) {
            const label =
              activeGroup && activeGroup.notes.length === 1
                ? `${livePos.fret} (${latestSample.centsOff < 0 ? '↑' : '↓'})`
                : `Bund ${livePos.fret}`;
            ctx.font = '800 10px ui-sans-serif, system-ui, sans-serif';
            const lw = ctx.measureText(label).width + 12;
            const lx = Math.max(plotX + 4, playheadX - badgeRadius - lw - 6);
            roundRectPath(ctx, lx, ly - 10, lw, 20, 7);
            ctx.fillStyle = 'rgba(9, 13, 26, 0.9)';
            ctx.fill();
            ctx.strokeStyle = ringColor;
            ctx.lineWidth = 1.4;
            ctx.stroke();
            ctx.fillStyle = ringColor;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(label, lx + lw / 2, ly + 0.5);
          }
        }
      }

      ctx.restore(); // end scrollable stage clip

      // 11. Left Headstock & Nut Rail (String Labels e-B-G-D-A-E / G-D-A-E)
      const railGrad = ctx.createLinearGradient(0, 0, railW, 0);
      railGrad.addColorStop(0, '#070b17');
      railGrad.addColorStop(0.86, '#0d1326');
      railGrad.addColorStop(1, '#1a1f35');
      ctx.fillStyle = railGrad;
      ctx.fillRect(0, 0, railW, height);

      // Authentic ivory/bone guitar nut bar along the right edge of the rail
      const nutGrad = ctx.createLinearGradient(railW - 5, neckTop, railW, neckTop);
      nutGrad.addColorStop(0, '#cbd5e1');
      nutGrad.addColorStop(0.5, '#fef3c7');
      nutGrad.addColorStop(1, '#94a3b8');
      ctx.fillStyle = nutGrad;
      ctx.fillRect(railW - 5, neckTop - 2, 5, neckH + 4);

      // Rail Header Caption
      ctx.fillStyle = 'rgba(226, 232, 240, 0.6)';
      ctx.font = '800 9px ui-sans-serif, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(curMode === 'bass' ? 'BASS' : 'SAITE', (railW - 4) / 2, topBarH / 2);

      // String peg circles
      for (const s of orderedStrings) {
        const y = stringToY(s.stringNumber);
        const isTarget = activeStringSet.has(s.stringNumber);
        const isLive = livePos?.stringNumber === s.stringNumber;
        const pegR = Math.min(17, Math.max(12, badgeRadius * 0.82));
        const px = (railW - 5) / 2;

        ctx.beginPath();
        ctx.arc(px, y, pegR, 0, Math.PI * 2);
        if (isTarget && isHittingNow) {
          ctx.fillStyle = '#22c55e';
        } else if (isTarget || isLive) {
          ctx.fillStyle = s.color;
        } else {
          ctx.fillStyle = 'rgba(15, 23, 42, 0.95)';
        }
        ctx.fill();

        ctx.lineWidth = isTarget || isLive ? 2 : 1.5;
        ctx.strokeStyle = isTarget && isHittingNow ? '#bbf7d0' : s.color;
        ctx.stroke();

        ctx.fillStyle = isTarget || isLive ? '#090d1a' : s.color;
        ctx.font = `900 ${Math.round(pegR * 0.92)}px ui-sans-serif, system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(s.label, px, y + 0.5);
      }

      // 12. Count-In Center Overlay (1 • 2 • 3 • 4)
      if (cBeat !== null) {
        ctx.fillStyle = 'rgba(7, 11, 23, 0.5)';
        ctx.fillRect(plotX, topBarH, plotW, height - topBarH);

        const cx = plotX + plotW / 2;
        const cy = neckTop + neckH / 2;
        ctx.beginPath();
        ctx.arc(cx, cy, 44, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(16, 185, 129, 0.22)';
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#34d399';
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.font = '800 40px ui-sans-serif, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(cBeat), cx, cy + 2);

        ctx.fillStyle = '#a7f3d0';
        ctx.font = '700 12px ui-sans-serif, system-ui, sans-serif';
        ctx.fillText('EINZÄHLEN...', cx, cy + 62);
      }

      ctx.restore();
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, []);

  // Tap on top timeline strip to seek smoothly
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!onSeekToTime || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    if (y <= 36) {
      const railW = rect.width < 480 ? 50 : 62;
      const plotW = rect.width - railW;
      const pxPerSec = Math.max(135, Math.min(255, plotW / 3.9));
      const playheadX = railW + Math.max(70, Math.min(plotW * 0.24, 210));
      const curTime = getSongTime();
      const targetTime = Math.max(
        0,
        Math.min(song.duration, curTime + (x - playheadX) / pxPerSec)
      );
      onSeekToTime(targetTime);
    }
  };

  return (
    <div ref={containerRef} className="relative w-full h-full select-none overflow-hidden">
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        className="block w-full h-full touch-none"
      />
    </div>
  );
};

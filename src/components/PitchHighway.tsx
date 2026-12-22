import React, { useEffect, useRef } from 'react';
import { midiToNoteName } from '../audio/midiParser';
import type { VocalScoringEngine } from '../engine/scoringEngine';
import type {
  MidiNote,
  ParsedSong,
  PitchSample,
  PitchStatus,
  PracticeSettings,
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

interface PitchHighwayProps {
  song: ParsedSong;
  vocalNotes: MidiNote[];
  scoringEngine: VocalScoringEngine;
  getSongTime: () => number;
  getLatestSample: () => PitchSample | null;
  isPlaying: boolean;
  settings: PracticeSettings;
  countInBeat: number | null;
  loopRange: { start: number; end: number } | null;
  onSeekToTime?: (songTime: number) => void;
}

const WHITE_KEYS = new Set([0, 2, 4, 5, 7, 9, 11]);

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

function statusColor(status: PitchStatus): string {
  switch (status) {
    case 'hit':
      return '#4ade80';
    case 'close':
      return '#fbbf24';
    case 'miss':
      return '#fb7185';
    default:
      return '#38bdf8';
  }
}

export const PitchHighway: React.FC<PitchHighwayProps> = ({
  song,
  vocalNotes,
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
  const lastSparkleAtRef = useRef<number>(0);

  // Store latest props in refs so the 60fps RAF loop never restarts unnecessarily
  const propsRef = useRef({
    song,
    vocalNotes,
    scoringEngine,
    getSongTime,
    getLatestSample,
    isPlaying,
    settings,
    countInBeat,
    loopRange,
  });
  propsRef.current = {
    song,
    vocalNotes,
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
    let height = container.clientHeight || 260;

    const updateSize = () => {
      const rect = container.getBoundingClientRect();
      width = Math.max(240, rect.width);
      height = Math.max(160, rect.height);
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
        song: curSong,
        vocalNotes: notes,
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
      const activeNote = scorer.getActiveNote(songTime);
      const isHittingNow = Boolean(activeNote && latestSample && latestSample.status === 'hit');

      // Layout metrics
      const railW = width < 480 ? 42 : 52;
      const topBarH = 30;
      const bottomPad = 14;
      const plotX = railW;
      const plotW = width - railW;
      const plotY = topBarH;
      const plotH = height - topBarH - bottomPad;

      // Pitch range (dynamic around vocal track + transpose + vocal octave shift)
      const vocalShift = cfg.transpose + cfg.vocalOctaveShift * 12;
      const minPitch = curSong.vocalMinPitch + vocalShift - 2.5;
      const maxPitch = curSong.vocalMaxPitch + vocalShift + 2.5;
      const pitchSpan = Math.max(12, maxPitch - minPitch);
      const semitoneH = plotH / pitchSpan;
      const noteBarH = Math.max(14, Math.min(26, semitoneH * 0.86));

      const pitchToY = (midi: number): number => {
        const frac = (midi - minPitch) / pitchSpan;
        return plotY + plotH - frac * plotH;
      };

      // Timeline scaling: ~145–210 px per second of song time (scales gently with width)
      const pxPerSec = Math.max(115, Math.min(220, plotW / 4.2));
      const playheadX = plotX + Math.max(68, Math.min(plotW * 0.28, 220));
      const timeToX = (t: number): number => playheadX + (t - songTime) * pxPerSec;

      const visibleStart = songTime - (playheadX - plotX) / pxPerSec - 0.5;
      const visibleEnd = songTime + (width - playheadX) / pxPerSec + 0.5;

      // 1. Background gradient
      const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
      bgGrad.addColorStop(0, '#070b17');
      bgGrad.addColorStop(0.5, '#0b1224');
      bgGrad.addColorStop(1, '#080d1b');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // 2. Pitch lane horizontal bands (piano-roll feel)
      const loInt = Math.floor(minPitch);
      const hiInt = Math.ceil(maxPitch);
      for (let p = loInt; p <= hiInt; p++) {
        const yCenter = pitchToY(p);
        const yTop = yCenter - semitoneH / 2;
        const pc = ((p % 12) + 12) % 12;
        const isWhite = WHITE_KEYS.has(pc);

        if (isWhite) {
          ctx.fillStyle = 'rgba(148, 163, 184, 0.032)';
          ctx.fillRect(plotX, yTop, plotW, semitoneH);
        }

        // Subtle C / G guide lines
        ctx.beginPath();
        ctx.moveTo(plotX, yCenter);
        ctx.lineTo(width, yCenter);
        if (pc === 0) {
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.16)';
          ctx.lineWidth = 1;
        } else if (pc === 7) {
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
          ctx.lineWidth = 1;
        } else {
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.035)';
          ctx.lineWidth = 1;
        }
        ctx.stroke();
      }

      // 3. Loop range overlay (if active)
      if (loop) {
        const lx1 = timeToX(loop.start);
        const lx2 = timeToX(loop.end);
        ctx.fillStyle = 'rgba(2, 6, 23, 0.45)';
        if (lx1 > plotX) {
          ctx.fillRect(plotX, plotY, Math.max(0, Math.min(width, lx1) - plotX), plotH);
        }
        if (lx2 < width) {
          const sx = Math.max(plotX, lx2);
          ctx.fillRect(sx, plotY, width - sx, plotH);
        }
        // Loop boundary markers
        ctx.strokeStyle = 'rgba(52, 211, 153, 0.6)';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        if (lx1 >= plotX && lx1 <= width) {
          ctx.beginPath();
          ctx.moveTo(lx1, plotY);
          ctx.lineTo(lx1, plotY + plotH);
          ctx.stroke();
        }
        if (lx2 >= plotX && lx2 <= width) {
          ctx.beginPath();
          ctx.moveTo(lx2, plotY);
          ctx.lineTo(lx2, plotY + plotH);
          ctx.stroke();
        }
        ctx.setLineDash([]);
      }

      // 4. Measure & Beat vertical gridlines
      const beatsPerBar = curSong.timeSignatures[0]?.numerator ?? 4;
      const secPerBeat = 60 / curSong.initialBpm;
      const secPerBar = secPerBeat * beatsPerBar;
      const firstBar = Math.max(0, Math.floor(visibleStart / secPerBar));
      const lastBar = Math.min(curSong.totalBars + 1, Math.ceil(visibleEnd / secPerBar));

      ctx.save();
      ctx.beginPath();
      ctx.rect(plotX, 0, plotW, height);
      ctx.clip();

      for (let b = firstBar; b <= lastBar; b++) {
        const barTime = b * secPerBar;
        const bx = timeToX(barTime);

        // Bar line
        ctx.beginPath();
        ctx.moveTo(bx, plotY);
        ctx.lineTo(bx, plotY + plotH);
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
        ctx.lineWidth = 1;
        ctx.stroke();

        // Subtle beat subdivisions
        for (let beat = 1; beat < beatsPerBar; beat++) {
          const beatX = timeToX(barTime + beat * secPerBeat);
          ctx.beginPath();
          ctx.moveTo(beatX, plotY);
          ctx.lineTo(beatX, plotY + plotH);
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.045)';
          ctx.lineWidth = 1;
          ctx.stroke();
        }

        // Bar number in top header
        ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';
        ctx.font = '600 10px ui-sans-serif, system-ui, sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${b + 1}`, bx + 4, topBarH * 0.52);
      }

      // 5. Top bar background + Chord marks & Section flags
      ctx.fillStyle = 'rgba(9, 14, 28, 0.82)';
      ctx.fillRect(plotX, 0, plotW, topBarH);
      ctx.beginPath();
      ctx.moveTo(plotX, topBarH);
      ctx.lineTo(width, topBarH);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Re-draw bar numbers cleanly on top of header bar
      for (let b = firstBar; b <= lastBar; b++) {
        const bx = timeToX(b * secPerBar);
        ctx.fillStyle = 'rgba(148, 163, 184, 0.42)';
        ctx.font = '600 10px ui-sans-serif, system-ui, sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${b + 1}`, bx + 4, topBarH * 0.52);
      }

      // Chords in header
      for (const ch of curSong.chords) {
        if (ch.time < visibleStart - 1 || ch.time > visibleEnd + 1) continue;
        const cx = timeToX(ch.time);
        ctx.fillStyle = '#fde68a';
        ctx.font = '700 12px ui-sans-serif, system-ui, sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(ch.symbol, cx + 22, topBarH * 0.52);
      }

      // Section vertical accents + badges
      for (const sec of curSong.sections) {
        if (sec.startTime < visibleStart - 1 || sec.startTime > visibleEnd + 1) continue;
        const sx = timeToX(sec.startTime);
        ctx.beginPath();
        ctx.moveTo(sx, plotY);
        ctx.lineTo(sx, plotY + plotH);
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        // Floating section tag inside upper highway
        ctx.font = '700 10px ui-sans-serif, system-ui, sans-serif';
        const tagW = ctx.measureText(sec.name).width + 14;
        roundRectPath(ctx, sx + 5, plotY + 6, tagW, 18, 9);
        ctx.fillStyle = 'rgba(14, 116, 144, 0.45)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = '#e0f2fe';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(sec.name, sx + 12, plotY + 15);
      }

      // 6. Target Vocal Note Pills (Yousician-style slice-by-slice green fill!)
      let visibleNoteCount = 0;
      for (let i = 0; i < notes.length; i++) {
        const note = notes[i];
        if (note.endTime < visibleStart) continue;
        if (note.startTime > visibleEnd) break;
        visibleNoteCount++;

        const targetPitch = note.pitch + vocalShift;
        const x1 = timeToX(note.startTime);
        const x2 = timeToX(note.endTime);
        const barW = Math.max(8, x2 - x1 - 2);
        const yCenter = pitchToY(targetPitch);
        const yTop = yCenter - noteBarH / 2;
        const radius = Math.min(noteBarH / 2, 10);

        const isActive = activeNote?.id === note.id;
        const isPast = note.endTime < songTime;
        const ev = scorer.getEvaluation(note.id);

        // Outer glow for active note or passed note
        if (isActive) {
          ctx.save();
          ctx.shadowColor = isHittingNow ? 'rgba(74, 222, 128, 0.75)' : 'rgba(56, 189, 248, 0.55)';
          ctx.shadowBlur = isHittingNow ? 18 : 12;
          roundRectPath(ctx, x1, yTop, barW, noteBarH, radius);
          ctx.fillStyle = isHittingNow ? 'rgba(34, 197, 94, 0.28)' : 'rgba(56, 189, 248, 0.22)';
          ctx.fill();
          ctx.restore();
        }

        // Base note capsule
        roundRectPath(ctx, x1, yTop, barW, noteBarH, radius);
        if (isPast) {
          ctx.fillStyle = 'rgba(30, 41, 59, 0.85)';
        } else {
          const noteGrad = ctx.createLinearGradient(x1, yTop, x1, yTop + noteBarH);
          noteGrad.addColorStop(0, isActive ? '#38bdf8' : '#2563eb');
          noteGrad.addColorStop(1, isActive ? '#0284c7' : '#1d4ed8');
          ctx.fillStyle = noteGrad;
        }
        ctx.fill();

        // Paint live accuracy slices inside clipped capsule
        if (ev && ev.slices.length > 0) {
          ctx.save();
          roundRectPath(ctx, x1, yTop, barW, noteBarH, radius);
          ctx.clip();

          // Darken already-passed portion slightly before painting hit slices
          const passedX = Math.min(x1 + barW, playheadX);
          if (passedX > x1) {
            ctx.fillStyle = 'rgba(15, 23, 42, 0.65)';
            ctx.fillRect(x1, yTop, passedX - x1, noteBarH);
          }

          for (const sl of ev.slices) {
            if (sl.status === 'unvoiced') continue;
            const sx = x1 + sl.startFrac * barW;
            const sw = Math.max(2, (sl.endFrac - sl.startFrac) * barW + 1);
            const sliceGrad = ctx.createLinearGradient(0, yTop, 0, yTop + noteBarH);
            if (sl.status === 'hit') {
              sliceGrad.addColorStop(0, '#4ade80');
              sliceGrad.addColorStop(1, '#16a34a');
            } else if (sl.status === 'close') {
              sliceGrad.addColorStop(0, '#fbbf24');
              sliceGrad.addColorStop(1, '#d97706');
            } else {
              sliceGrad.addColorStop(0, '#fb7185');
              sliceGrad.addColorStop(1, '#e11d48');
            }
            ctx.fillStyle = sliceGrad;
            ctx.fillRect(sx, yTop, sw, noteBarH);
          }
          ctx.restore();
        }

        // Top gloss highlight
        ctx.save();
        roundRectPath(ctx, x1 + 1, yTop + 1, Math.max(2, barW - 2), noteBarH * 0.42, radius);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
        ctx.fill();
        ctx.restore();

        // Crisp border
        roundRectPath(ctx, x1, yTop, barW, noteBarH, radius);
        if (ev?.completed && ev.passed) {
          ctx.strokeStyle = 'rgba(74, 222, 128, 0.9)';
          ctx.lineWidth = 1.6;
        } else if (isActive) {
          ctx.strokeStyle = isHittingNow ? '#86efac' : '#bae6fd';
          ctx.lineWidth = 1.8;
        } else {
          ctx.strokeStyle = isPast ? 'rgba(148, 163, 184, 0.25)' : 'rgba(125, 211, 252, 0.55)';
          ctx.lineWidth = 1;
        }
        ctx.stroke();

        // Optional note name inside bar (when bar is wide enough)
        if (cfg.showNoteNames && barW >= 30) {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
          ctx.font = '700 10px ui-sans-serif, system-ui, sans-serif';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(midiToNoteName(targetPitch), x1 + 6, yCenter + 0.5);
        }

        // Syllable label underneath the note pill (when lyrics enabled)
        if (cfg.showLyrics && note.lyric && note.lyric !== '—') {
          const lyY = Math.min(plotY + plotH - 8, yTop + noteBarH + 10);
          ctx.font = '600 11px ui-sans-serif, system-ui, sans-serif';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          const textW = ctx.measureText(note.lyric).width;
          // Subtle readable shadow pill
          roundRectPath(ctx, x1 - 2, lyY - 7, textW + 6, 14, 4);
          ctx.fillStyle = 'rgba(7, 11, 23, 0.72)';
          ctx.fill();

          ctx.fillStyle =
            ev?.passed || (isActive && isHittingNow)
              ? '#86efac'
              : isActive
                ? '#ffffff'
                : isPast
                  ? 'rgba(148, 163, 184, 0.65)'
                  : '#e2e8f0';
          ctx.fillText(note.lyric, x1 + 1, lyY);
        }
      }

      // 6b. Upcoming Vocal Entry Cue when highway is in an instrumental section (Intro / Solo)
      if (visibleNoteCount === 0 && cBeat === null) {
        const nextVocal = notes.find((n) => n.startTime > songTime);
        if (nextVocal) {
          const secsLeft = Math.max(0, nextVocal.startTime - songTime);
          const barsLeft = Math.ceil(secsLeft / secPerBar);
          const cx = playheadX + (width - playheadX) * 0.5;
          const cy = plotY + plotH * 0.5;
          const previewWord =
            nextVocal.lyric && nextVocal.lyric !== '—' ? ` („${nextVocal.lyric}…“)` : '';
          const msg = `Dein Gesang startet in ${barsLeft} ${barsLeft === 1 ? 'Takt' : 'Takten'}${previewWord}`;

          ctx.font = '700 13px ui-sans-serif, system-ui, sans-serif';
          const tw = ctx.measureText(msg).width;
          const boxW = Math.min(plotW - 24, tw + 32);
          const boxH = 38;
          roundRectPath(ctx, cx - boxW / 2, cy - boxH / 2, boxW, boxH, 14);
          ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
          ctx.fill();
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
          ctx.lineWidth = 1.2;
          ctx.stroke();

          ctx.fillStyle = '#bae6fd';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(msg, cx, cy);
        }
      }

      // 7. Playhead vertical beam
      const beamGrad = ctx.createLinearGradient(playheadX - 14, 0, playheadX + 14, 0);
      beamGrad.addColorStop(0, 'rgba(56, 189, 248, 0)');
      beamGrad.addColorStop(0.5, isHittingNow ? 'rgba(74, 222, 128, 0.24)' : 'rgba(56, 189, 248, 0.14)');
      beamGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = beamGrad;
      ctx.fillRect(playheadX - 14, plotY, 28, plotH);

      ctx.beginPath();
      ctx.moveTo(playheadX, plotY);
      ctx.lineTo(playheadX, plotY + plotH);
      ctx.strokeStyle = isHittingNow ? '#4ade80' : 'rgba(226, 232, 240, 0.75)';
      ctx.lineWidth = isHittingNow ? 2.5 : 1.75;
      ctx.stroke();

      // 8. Live Vocal Pitch Ribbon (History Trail to left of playhead)
      const history = scorer.getPitchHistory();
      if (history.length > 1) {
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (let i = 1; i < history.length; i++) {
          const prev = history[i - 1];
          const curr = history[i];
          if (prev.midi === null || curr.midi === null) continue;
          if (curr.time - prev.time > 0.16) continue;
          if (Math.abs(curr.midi - prev.midi) > 5.5) continue;

          const x1 = timeToX(prev.time);
          const x2 = timeToX(curr.time);
          if (x2 < plotX || x1 > playheadX + 4) continue;

          const y1 = Math.max(plotY + 4, Math.min(plotY + plotH - 4, pitchToY(prev.midi)));
          const y2 = Math.max(plotY + 4, Math.min(plotY + plotH - 4, pitchToY(curr.midi)));
          const col = statusColor(curr.status);

          // Glow stroke
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.strokeStyle = col;
          ctx.globalAlpha = 0.28;
          ctx.lineWidth = 9;
          ctx.stroke();

          // Crisp inner ribbon
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.strokeStyle = col;
          ctx.globalAlpha = 0.95;
          ctx.lineWidth = 3.2;
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }

      // 9. Celebratory Green Sparkles when hitting pitch
      if (playing && isHittingNow && activeNote && ts - lastSparkleAtRef.current > 42) {
        lastSparkleAtRef.current = ts;
        const targetY = pitchToY(activeNote.pitch + vocalShift);
        sparklesRef.current.push({
          x: playheadX,
          y: targetY + (Math.random() - 0.5) * noteBarH * 0.7,
          vx: -45 - Math.random() * 55,
          vy: (Math.random() - 0.5) * 48,
          life: 0,
          maxLife: 0.45 + Math.random() * 0.28,
          size: 2 + Math.random() * 2.6,
          color: Math.random() > 0.35 ? '#4ade80' : '#a7f3d0',
        });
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
        ctx.globalAlpha = alpha * 0.9;
        ctx.fill();
        nextSparkles.push(sp);
      }
      ctx.globalAlpha = 1;
      sparklesRef.current = nextSparkles;

      // 10. Real-Time Pitch Cursor Orb at Playhead
      if (latestSample && latestSample.midi !== null) {
        const rawY = pitchToY(latestSample.midi);
        const clampedY = Math.max(plotY + 8, Math.min(plotY + plotH - 8, rawY));
        const col = statusColor(latestSample.status);

        // Outer pulse halo
        const halo = ctx.createRadialGradient(playheadX, clampedY, 2, playheadX, clampedY, 22);
        halo.addColorStop(0, col);
        halo.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.save();
        ctx.globalAlpha = 0.42;
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(playheadX, clampedY, 22, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Main glowing orb
        ctx.beginPath();
        ctx.arc(playheadX, clampedY, 7.5, 0, Math.PI * 2);
        ctx.fillStyle = col;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();

        // Directional pitch arrow if singing off-pitch during an active note
        if (activeNote && latestSample.status !== 'hit') {
          const tooLow = latestSample.centsOff < 0; // need to sing higher -> arrow UP
          const dir = tooLow ? -1 : 1;
          const arrowY = clampedY + dir * 18;
          ctx.beginPath();
          ctx.moveTo(playheadX, arrowY + dir * 6);
          ctx.lineTo(playheadX - 5.5, arrowY - dir * 2);
          ctx.lineTo(playheadX + 5.5, arrowY - dir * 2);
          ctx.closePath();
          ctx.fillStyle = col;
          ctx.fill();
        }
      }

      ctx.restore(); // end plot clip

      // 11. Left Pitch Rail (Note Labels)
      ctx.fillStyle = 'rgba(7, 11, 23, 0.94)';
      ctx.fillRect(0, 0, railW, height);
      ctx.beginPath();
      ctx.moveTo(railW, 0);
      ctx.lineTo(railW, height);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Small "PITCH" caption in rail top corner
      ctx.fillStyle = 'rgba(148, 163, 184, 0.5)';
      ctx.font = '700 9px ui-sans-serif, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('TON', railW / 2, topBarH / 2);

      const sungNearest = latestSample?.midi !== null && latestSample?.midi !== undefined
        ? Math.round(latestSample.midi)
        : null;
      const targetNearest = activeNote ? activeNote.pitch + vocalShift : null;

      for (let p = loInt; p <= hiInt; p++) {
        const y = pitchToY(p);
        if (y < plotY + 5 || y > plotY + plotH - 5) continue;
        const pc = ((p % 12) + 12) % 12;
        const isWhite = WHITE_KEYS.has(pc);
        const isTarget = targetNearest === p;
        const isSung = sungNearest === p;

        if (!isWhite && !isTarget && !isSung && semitoneH < 17) continue;

        if (isSung || isTarget) {
          roundRectPath(ctx, 4, y - 8, railW - 8, 16, 5);
          ctx.fillStyle =
            isSung && isTarget
              ? 'rgba(34, 197, 94, 0.35)'
              : isSung
                ? 'rgba(56, 189, 248, 0.25)'
                : 'rgba(59, 130, 246, 0.25)';
          ctx.fill();
        }

        ctx.fillStyle =
          isSung && isTarget
            ? '#4ade80'
            : isSung
              ? '#7dd3fc'
              : isTarget
                ? '#93c5fd'
                : pc === 0
                  ? '#cbd5e1'
                  : 'rgba(148, 163, 184, 0.55)';
        ctx.font =
          isSung || isTarget || pc === 0
            ? '700 10px ui-sans-serif, system-ui, sans-serif'
            : '500 9px ui-sans-serif, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(midiToNoteName(p), railW / 2, y + 0.5);
      }

      // 12. Count-In Center Overlay (1 • 2 • 3 • 4)
      if (cBeat !== null) {
        ctx.fillStyle = 'rgba(7, 11, 23, 0.45)';
        ctx.fillRect(plotX, plotY, plotW, plotH);

        const cx = plotX + plotW / 2;
        const cy = plotY + plotH / 2;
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

  // Optional click/tap-drag scrubbing right on the header bar
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!onSeekToTime || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    // Allow tapping the top timeline strip (top 30px) to jump forward/back slightly
    if (y <= 32) {
      const railW = rect.width < 480 ? 42 : 52;
      const plotW = rect.width - railW;
      const pxPerSec = Math.max(115, Math.min(220, plotW / 4.2));
      const playheadX = railW + Math.max(68, Math.min(plotW * 0.28, 220));
      const curTime = getSongTime();
      const targetTime = Math.max(0, Math.min(song.duration, curTime + (x - playheadX) / pxPerSec));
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

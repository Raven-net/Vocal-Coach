import {
  TOLERANCE_CENTS,
  type MidiNote,
  type NoteEvaluation,
  type PitchSample,
  type PitchStatus,
  type ScoreSummary,
  type TolerancePreset,
} from '../types/music';

export function computeCentsDifference(
  sungMidi: number,
  targetMidi: number,
  octaveAgnostic: boolean
): number {
  let diffSemitones = sungMidi - targetMidi;
  if (octaveAgnostic) {
    // Fold into [-6, +6] semitones
    diffSemitones = ((((diffSemitones + 6) % 12) + 12) % 12) - 6;
  }
  return diffSemitones * 100;
}

export function evaluatePitchStatus(
  sungMidi: number | null,
  targetMidi: number,
  tolerance: TolerancePreset,
  octaveAgnostic: boolean
): { status: PitchStatus; centsOff: number } {
  if (sungMidi === null) {
    return { status: 'unvoiced', centsOff: 0 };
  }
  const centsOff = computeCentsDifference(sungMidi, targetMidi, octaveAgnostic);
  const absCents = Math.abs(centsOff);
  const hitLimit = TOLERANCE_CENTS[tolerance];
  const closeLimit = hitLimit * 2.25;

  if (absCents <= hitLimit) {
    return { status: 'hit', centsOff };
  }
  if (absCents <= closeLimit) {
    return { status: 'close', centsOff };
  }
  return { status: 'miss', centsOff };
}

export class VocalScoringEngine {
  private vocalNotes: MidiNote[] = [];
  private evaluations = new Map<number, NoteEvaluation>();
  private pitchHistory: PitchSample[] = [];

  private currentStreak = 0;
  private bestStreak = 0;
  private notesPassed = 0;
  private notesAttempted = 0;
  private totalHitTime = 0;
  private totalEvaluatedTime = 0;

  private lastSongTime = -1;

  public setVocalNotes(notes: MidiNote[]): void {
    this.vocalNotes = notes;
    this.reset();
  }

  public reset(): void {
    this.evaluations.clear();
    this.pitchHistory = [];
    this.currentStreak = 0;
    this.bestStreak = 0;
    this.notesPassed = 0;
    this.notesAttempted = 0;
    this.totalHitTime = 0;
    this.totalEvaluatedTime = 0;
    this.lastSongTime = -1;
  }

  public resetFromTime(songTime: number): void {
    // Keep evaluations before songTime, clear those overlapping or after
    for (const note of this.vocalNotes) {
      if (note.endTime >= songTime - 0.05) {
        this.evaluations.delete(note.id);
      }
    }
    this.pitchHistory = this.pitchHistory.filter((p) => p.time < songTime - 0.02);
    this.lastSongTime = songTime;
    this.recomputeAggregateStats();
  }

  public getEvaluation(noteId: number): NoteEvaluation | undefined {
    return this.evaluations.get(noteId);
  }

  public getPitchHistory(): PitchSample[] {
    return this.pitchHistory;
  }

  public getActiveNote(songTime: number): MidiNote | null {
    // Binary search for active vocal note at songTime
    let lo = 0;
    let hi = this.vocalNotes.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const n = this.vocalNotes[mid];
      if (songTime < n.startTime) {
        hi = mid - 1;
      } else if (songTime > n.endTime) {
        lo = mid + 1;
      } else {
        return n;
      }
    }
    return null;
  }

  /**
   * Update evaluation for the current animation frame.
   * Returns the live PitchSample (including status & centsOff relative to active note).
   */
  public recordFrame(params: {
    songTime: number;
    isPlaying: boolean;
    sungMidi: number | null;
    frequency: number | null;
    clarity: number;
    rms: number;
    transpose: number;
    octaveShift?: number;
    tolerance: TolerancePreset;
    octaveAgnostic: boolean;
  }): { sample: PitchSample; activeNote: MidiNote | null; justPassedNote: MidiNote | null } {
    const {
      songTime,
      isPlaying,
      sungMidi,
      frequency,
      clarity,
      rms,
      transpose,
      octaveShift = 0,
      tolerance,
      octaveAgnostic,
    } = params;

    const activeNote = this.getActiveNote(songTime);
    let status: PitchStatus = 'unvoiced';
    let centsOff = 0;

    if (activeNote) {
      const res = evaluatePitchStatus(
        sungMidi,
        activeNote.pitch + transpose + octaveShift * 12,
        tolerance,
        octaveAgnostic
      );
      status = res.status;
      centsOff = res.centsOff;
    } else if (sungMidi !== null) {
      status = 'unvoiced'; // free singing during rest — shown neutrally
    }

    const sample: PitchSample = {
      time: songTime,
      midi: sungMidi,
      frequency,
      clarity,
      rms,
      status,
      centsOff,
    };

    let justPassedNote: MidiNote | null = null;

    if (isPlaying) {
      const dt =
        this.lastSongTime >= 0 && songTime >= this.lastSongTime
          ? Math.min(0.1, songTime - this.lastSongTime)
          : 0.016;
      const prevTime = this.lastSongTime >= 0 ? Math.min(songTime, Math.max(songTime - 0.1, this.lastSongTime)) : songTime;
      this.lastSongTime = songTime;

      // Record pitch trail history (keep last ~8 seconds of song time)
      this.pitchHistory.push(sample);
      const cutoff = songTime - 8.5;
      while (this.pitchHistory.length > 0 && this.pitchHistory[0].time < cutoff) {
        this.pitchHistory.shift();
      }

      // Paint active note slice
      if (activeNote && dt > 0) {
        let ev = this.evaluations.get(activeNote.id);
        if (!ev) {
          ev = {
            noteId: activeNote.id,
            slices: [],
            hitTime: 0,
            voicedTime: 0,
            evaluatedTime: 0,
            totalDuration: activeNote.duration,
            completed: false,
            passed: false,
          };
          this.evaluations.set(activeNote.id, ev);
        }

        const startFrac = Math.max(0, Math.min(1, (prevTime - activeNote.startTime) / activeNote.duration));
        const endFrac = Math.max(startFrac, Math.min(1, (songTime - activeNote.startTime) / activeNote.duration));

        // Onset grace: first 60ms of a note only counts if it's a HIT (never penalizes attack slide!)
        const elapsedInNote = songTime - activeNote.startTime;
        const inGrace = elapsedInNote < Math.min(0.065, activeNote.duration * 0.25);

        if (status === 'hit') {
          ev.hitTime += dt;
          ev.voicedTime += dt;
          ev.evaluatedTime += dt;
          this.totalHitTime += dt;
          this.totalEvaluatedTime += dt;
        } else if (!inGrace) {
          if (status === 'close') {
            // Partial credit for being close
            ev.hitTime += dt * 0.35;
            ev.voicedTime += dt;
            ev.evaluatedTime += dt;
            this.totalHitTime += dt * 0.35;
            this.totalEvaluatedTime += dt;
          } else if (status === 'miss') {
            ev.voicedTime += dt;
            ev.evaluatedTime += dt;
            this.totalEvaluatedTime += dt;
          } else {
            ev.evaluatedTime += dt * 0.7;
            this.totalEvaluatedTime += dt * 0.7;
          }
        }

        // Append or extend slice for smooth canvas rendering
        if (endFrac > startFrac && (status !== 'unvoiced' || !inGrace)) {
          const last = ev.slices[ev.slices.length - 1];
          if (last && last.status === status && Math.abs(last.endFrac - startFrac) < 0.08) {
            last.endFrac = endFrac;
          } else {
            ev.slices.push({ startFrac, endFrac, status });
          }
        }
      }

      // Finalize any newly completed notes
      for (const note of this.vocalNotes) {
        if (note.endTime < songTime - 0.03) {
          let ev = this.evaluations.get(note.id);
          if (ev && !ev.completed) {
            ev.completed = true;
            const ratio = ev.evaluatedTime > 0 ? ev.hitTime / ev.evaluatedTime : 0;
            ev.passed = ratio >= 0.48 && ev.hitTime >= Math.min(0.07, note.duration * 0.35);
            this.notesAttempted++;
            if (ev.passed) {
              this.notesPassed++;
              this.currentStreak++;
              if (this.currentStreak > this.bestStreak) this.bestStreak = this.currentStreak;
              justPassedNote = note;
            } else {
              this.currentStreak = 0;
            }
          }
        } else {
          break;
        }
      }
    }

    return { sample, activeNote, justPassedNote };
  }

  private recomputeAggregateStats(): void {
    this.notesPassed = 0;
    this.notesAttempted = 0;
    this.currentStreak = 0;
    this.bestStreak = 0;
    this.totalHitTime = 0;
    this.totalEvaluatedTime = 0;

    for (const note of this.vocalNotes) {
      const ev = this.evaluations.get(note.id);
      if (!ev) continue;
      this.totalHitTime += ev.hitTime;
      this.totalEvaluatedTime += ev.evaluatedTime;
      if (ev.completed) {
        this.notesAttempted++;
        if (ev.passed) {
          this.notesPassed++;
          this.currentStreak++;
          if (this.currentStreak > this.bestStreak) this.bestStreak = this.currentStreak;
        } else {
          this.currentStreak = 0;
        }
      }
    }
  }

  public getSummary(): ScoreSummary {
    const accuracyPercent =
      this.totalEvaluatedTime > 0.05
        ? Math.min(100, Math.round((this.totalHitTime / this.totalEvaluatedTime) * 100))
        : 0;

    let stars: 0 | 1 | 2 | 3 = 0;
    if (this.notesAttempted > 0) {
      if (accuracyPercent >= 82) stars = 3;
      else if (accuracyPercent >= 62) stars = 2;
      else if (accuracyPercent >= 35) stars = 1;
    }

    return {
      accuracyPercent,
      notesPassed: this.notesPassed,
      notesAttempted: this.notesAttempted,
      totalVocalNotes: this.vocalNotes.length,
      currentStreak: this.currentStreak,
      bestStreak: this.bestStreak,
      stars,
    };
  }
}

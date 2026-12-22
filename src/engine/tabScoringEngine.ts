import { detectChordMatch } from '../audio/pitchDetector';
import { evaluatePitchStatus } from './scoringEngine';
import type {
  NoteEvaluation,
  PitchSample,
  PitchStatus,
  ScoreSummary,
  TabChordGroup,
  TolerancePreset,
} from '../types/music';

export interface TabGroupEvaluation {
  groupId: number;
  status: PitchStatus;
  hitTime: number;
  evaluatedTime: number;
  slices: NoteEvaluation['slices'];
  matchedNoteIds: Set<number>;
  completed: boolean;
  passed: boolean;
  hitFlashAt: number; // songTime when first hit (for burst/string vibration animation)
}

export class TabScoringEngine {
  private groups: TabChordGroup[] = [];
  private groupEvals = new Map<number, TabGroupEvaluation>();
  private noteToGroup = new Map<number, number>();

  private currentStreak = 0;
  private bestStreak = 0;
  private groupsPassed = 0;
  private groupsAttempted = 0;
  private totalHitWeight = 0;
  private totalEvalWeight = 0;
  private lastSongTime = -1;

  public setGroups(groups: TabChordGroup[]): void {
    this.groups = groups;
    this.noteToGroup.clear();
    for (const g of groups) {
      for (const n of g.notes) {
        this.noteToGroup.set(n.noteId, g.id);
      }
    }
    this.reset();
  }

  public reset(): void {
    this.groupEvals.clear();
    this.currentStreak = 0;
    this.bestStreak = 0;
    this.groupsPassed = 0;
    this.groupsAttempted = 0;
    this.totalHitWeight = 0;
    this.totalEvalWeight = 0;
    this.lastSongTime = -1;
  }

  public resetFromTime(songTime: number): void {
    for (const g of this.groups) {
      if (g.endTime >= songTime - 0.08) {
        this.groupEvals.delete(g.id);
      }
    }
    this.lastSongTime = songTime;
    this.recomputeAggregateStats();
  }

  public getGroupEvaluation(groupId: number): TabGroupEvaluation | undefined {
    return this.groupEvals.get(groupId);
  }

  public getNoteEvaluation(noteId: number): TabGroupEvaluation | undefined {
    const gid = this.noteToGroup.get(noteId);
    if (gid === undefined) return undefined;
    return this.groupEvals.get(gid);
  }

  /**
   * Find the active TabChordGroup at songTime, with a slight musical anticipation window
   * (~65ms before onset, clamped so adjacent eighth notes never collide) so tight strums/plucks register cleanly.
   */
  public getActiveGroup(songTime: number): TabChordGroup | null {
    if (this.groups.length === 0) return null;

    // Binary search for the last group whose startTime <= songTime + 0.07
    let lo = 0;
    let hi = this.groups.length - 1;
    let cand = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (this.groups[mid].startTime <= songTime + 0.07) {
        cand = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    if (cand === -1) return null;

    const g = this.groups[cand];
    // Respect early onset only if not still inside previous note's core
    if (songTime < g.startTime) {
      const prev = cand > 0 ? this.groups[cand - 1] : null;
      const maxLead = prev ? Math.min(0.065, Math.max(0.015, (g.startTime - prev.startTime) * 0.35)) : 0.065;
      if (g.startTime - songTime <= maxLead) {
        return g;
      }
      if (prev && songTime <= prev.endTime) {
        return prev;
      }
      return null;
    }

    if (songTime <= g.endTime + 0.04) {
      return g;
    }
    return null;
  }

  public recordFrame(params: {
    songTime: number;
    isPlaying: boolean;
    playedMidi: number | null;
    frequency: number | null;
    clarity: number;
    rms: number;
    timeDomainBuffer?: Float32Array;
    sampleRate?: number;
    minRms?: number;
    tolerance: TolerancePreset;
    octaveAgnostic: boolean;
  }): {
    sample: PitchSample;
    activeGroup: TabChordGroup | null;
    justHitGroup: TabChordGroup | null;
  } {
    const {
      songTime,
      isPlaying,
      playedMidi,
      frequency,
      clarity,
      rms,
      timeDomainBuffer,
      sampleRate = 48000,
      minRms = 0.01,
      tolerance,
      octaveAgnostic,
    } = params;

    const activeGroup = this.getActiveGroup(songTime);
    let status: PitchStatus = 'unvoiced';
    let centsOff = 0;
    let matchedNoteIdsForFrame: number[] = [];

    if (activeGroup) {
      if (activeGroup.notes.length === 1) {
        const target = activeGroup.notes[0];
        const res = evaluatePitchStatus(playedMidi, target.pitch, tolerance, octaveAgnostic);
        status = res.status;
        centsOff = res.centsOff;
        if (status === 'hit') {
          matchedNoteIdsForFrame = [target.noteId];
        }
      } else if (timeDomainBuffer && timeDomainBuffer.length > 0) {
        const targetPitches = activeGroup.notes.map((n) => n.pitch);
        const chordRes = detectChordMatch(timeDomainBuffer, sampleRate, targetPitches, {
          minRms,
          tolerance,
        });
        status = chordRes.status;
        centsOff = 0;
        if (chordRes.matchedPitches.length > 0) {
          const matchedSet = new Set(chordRes.matchedPitches);
          matchedNoteIdsForFrame = activeGroup.notes
            .filter((n) => matchedSet.has(n.pitch))
            .map((n) => n.noteId);
        }
      }
    }

    const sample: PitchSample = {
      time: songTime,
      midi: playedMidi,
      frequency,
      clarity,
      rms,
      status,
      centsOff,
    };

    let justHitGroup: TabChordGroup | null = null;

    if (isPlaying) {
      const dt =
        this.lastSongTime >= 0 && songTime >= this.lastSongTime
          ? Math.min(0.1, songTime - this.lastSongTime)
          : 0.016;
      const prevTime =
        this.lastSongTime >= 0
          ? Math.min(songTime, Math.max(songTime - 0.1, this.lastSongTime))
          : songTime;
      this.lastSongTime = songTime;

      if (activeGroup && dt > 0) {
        let ev = this.groupEvals.get(activeGroup.id);
        if (!ev) {
          ev = {
            groupId: activeGroup.id,
            status: 'unvoiced',
            hitTime: 0,
            evaluatedTime: 0,
            slices: [],
            matchedNoteIds: new Set<number>(),
            completed: false,
            passed: false,
            hitFlashAt: -1,
          };
          this.groupEvals.set(activeGroup.id, ev);
        }

        const startFrac = Math.max(
          0,
          Math.min(1, (prevTime - activeGroup.startTime) / activeGroup.duration)
        );
        const endFrac = Math.max(
          startFrac,
          Math.min(1, (songTime - activeGroup.startTime) / activeGroup.duration)
        );

        // Pick-attack grace window: first 55ms only counts hits, never penalizes pick transient
        const elapsed = songTime - activeGroup.startTime;
        const inGrace = elapsed < Math.min(0.055, activeGroup.duration * 0.25);

        for (const nid of matchedNoteIdsForFrame) {
          ev.matchedNoteIds.add(nid);
        }

        if (status === 'hit') {
          ev.hitTime += dt;
          ev.evaluatedTime += dt;
          ev.status = 'hit';
          if (ev.hitFlashAt < 0) ev.hitFlashAt = songTime;

          // Instant Yousician-style green lock on plucked string / strummed chord!
          const requiredHit = Math.min(0.048, activeGroup.duration * 0.28);
          if (!ev.passed && ev.hitTime >= requiredHit) {
            ev.passed = true;
            for (const n of activeGroup.notes) ev.matchedNoteIds.add(n.noteId);
            justHitGroup = activeGroup;
          }
        } else if (!inGrace) {
          if (status === 'close') {
            ev.hitTime += dt * 0.4;
            ev.evaluatedTime += dt;
            if (!ev.passed) ev.status = 'close';
          } else if (status === 'miss') {
            ev.evaluatedTime += dt;
            if (!ev.passed && ev.hitTime < 0.02) ev.status = 'miss';
          } else {
            // Natural plucked-string decay after already hitting is NEVER penalized!
            if (!ev.passed) {
              ev.evaluatedTime += dt * 0.55;
            }
          }
        }

        // Record slice for sustain-tail visual coloring
        if (endFrac > startFrac && (status !== 'unvoiced' || (!inGrace && !ev.passed))) {
          const paintStatus: PitchStatus = status === 'unvoiced' && ev.passed ? 'hit' : status;
          const last = ev.slices[ev.slices.length - 1];
          if (last && last.status === paintStatus && Math.abs(last.endFrac - startFrac) < 0.1) {
            last.endFrac = endFrac;
          } else {
            ev.slices.push({ startFrac, endFrac, status: paintStatus });
          }
        }
      }

      // Finalize completed groups cleanly once playhead passes them
      for (const g of this.groups) {
        if (g.endTime < songTime - 0.05) {
          let ev = this.groupEvals.get(g.id);
          if (!ev) {
            // Completely unplayed note/chord still counts as attempted (missed) once passed
            ev = {
              groupId: g.id,
              status: 'miss',
              hitTime: 0,
              evaluatedTime: Math.min(0.4, g.duration),
              slices: [],
              matchedNoteIds: new Set<number>(),
              completed: false,
              passed: false,
              hitFlashAt: -1,
            };
            this.groupEvals.set(g.id, ev);
          }
          if (!ev.completed) {
            ev.completed = true;
            if (!ev.passed) {
              const ratio = ev.evaluatedTime > 0 ? ev.hitTime / ev.evaluatedTime : 0;
              ev.passed = ratio >= 0.48 && ev.hitTime >= Math.min(0.045, g.duration * 0.25);
            }
            this.groupsAttempted++;
            this.totalEvalWeight += 1;
            if (ev.passed) {
              this.groupsPassed++;
              this.totalHitWeight += 1;
              this.currentStreak++;
              if (this.currentStreak > this.bestStreak) this.bestStreak = this.currentStreak;
            } else {
              if (ev.status === 'close') this.totalHitWeight += 0.35;
              this.currentStreak = 0;
            }
          }
        } else {
          break;
        }
      }
    }

    return { sample, activeGroup, justHitGroup };
  }

  private recomputeAggregateStats(): void {
    this.groupsPassed = 0;
    this.groupsAttempted = 0;
    this.currentStreak = 0;
    this.bestStreak = 0;
    this.totalHitWeight = 0;
    this.totalEvalWeight = 0;

    for (const g of this.groups) {
      const ev = this.groupEvals.get(g.id);
      if (!ev || !ev.completed) continue;
      this.groupsAttempted++;
      this.totalEvalWeight += 1;
      if (ev.passed) {
        this.groupsPassed++;
        this.totalHitWeight += 1;
        this.currentStreak++;
        if (this.currentStreak > this.bestStreak) this.bestStreak = this.currentStreak;
      } else {
        if (ev.status === 'close') this.totalHitWeight += 0.35;
        this.currentStreak = 0;
      }
    }
  }

  public getSummary(): ScoreSummary {
    const accuracyPercent =
      this.totalEvalWeight > 0
        ? Math.min(100, Math.round((this.totalHitWeight / this.totalEvalWeight) * 100))
        : 0;

    let stars: 0 | 1 | 2 | 3 = 0;
    if (this.groupsAttempted > 0) {
      if (accuracyPercent >= 82) stars = 3;
      else if (accuracyPercent >= 62) stars = 2;
      else if (accuracyPercent >= 35) stars = 1;
    }

    return {
      accuracyPercent,
      notesPassed: this.groupsPassed,
      notesAttempted: this.groupsAttempted,
      totalVocalNotes: this.groups.length,
      currentStreak: this.currentStreak,
      bestStreak: this.bestStreak,
      stars,
    };
  }
}

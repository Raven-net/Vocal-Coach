import { midiToFrequency } from './midiParser';
import type { InstrumentCategory, MidiNote, ParsedSong, TrackMixState } from '../types/music';

interface ActiveVoice {
  stop: (when?: number) => void;
}

export interface SynthCallbacks {
  onEnded?: () => void;
  onLoopRestart?: () => void;
  onCountIn?: (beat: number | null) => void; // 1..4 or null when finished
  onTrackActivity?: (trackIndex: number, velocity: number) => void;
}

export class MidiSynthEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private reverbSend: GainNode | null = null;
  private dryBus: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private trackGains: Map<number, GainNode> = new Map();
  private trackPanners: Map<number, StereoPannerNode> = new Map();
  private activeVoices: Set<ActiveVoice> = new Set();

  private song: ParsedSong | null = null;
  private mixStates: TrackMixState[] = [];
  private speed = 1.0;
  private transpose = 0;
  private vocalOctaveShift = 0;
  private vocalTrackIndex: number | null = null;
  private metronomeEnabled = false;
  private loopRange: { start: number; end: number } | null = null;

  private isPlaying = false;
  private isCountingIn = false;
  private countInTimerIds: number[] = [];

  // Timing anchor: songTime = anchorSongTime + (ctx.currentTime - anchorAudioTime) * speed
  private anchorAudioTime = 0;
  private anchorSongTime = 0;
  private pausedSongTime = 0;

  private schedulerId: number | null = null;
  private scheduledUntilSongTime = 0;
  private lastScheduledMetroBeat = -1;
  private callbacks: SynthCallbacks = {};
  private preferredOutputDeviceId = 'default';

  // Flattened sorted notes for fast lookahead indexing
  private sortedNotes: MidiNote[] = [];
  private nextNoteCursor = 0;

  constructor(callbacks?: SynthCallbacks) {
    if (callbacks) this.callbacks = callbacks;
  }

  public setCallbacks(callbacks: SynthCallbacks): void {
    this.callbacks = callbacks;
  }

  public ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -14;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 4;
      this.compressor.attack.value = 0.004;
      this.compressor.release.value = 0.14;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.9;

      this.dryBus = this.ctx.createGain();
      this.dryBus.gain.value = 0.88;

      this.reverbSend = this.ctx.createGain();
      this.reverbSend.gain.value = 0.16;

      this.reverbNode = this.ctx.createConvolver();
      this.reverbNode.buffer = this.createRoomImpulse(this.ctx, 0.85, 2.8);

      this.dryBus.connect(this.compressor);
      this.reverbSend.connect(this.reverbNode);
      this.reverbNode.connect(this.compressor);
      this.compressor.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      this.noiseBuffer = this.createNoiseBuffer(this.ctx);

      if (this.preferredOutputDeviceId && this.preferredOutputDeviceId !== 'default') {
        void this.applySinkId(this.preferredOutputDeviceId);
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public async setOutputDevice(deviceId: string): Promise<boolean> {
    this.preferredOutputDeviceId = deviceId || 'default';
    if (!this.ctx) return true;
    return this.applySinkId(this.preferredOutputDeviceId);
  }

  private async applySinkId(deviceId: string): Promise<boolean> {
    if (!this.ctx) return false;
    const sinkCtx = this.ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> };
    if (typeof sinkCtx.setSinkId !== 'function') return false;
    try {
      await sinkCtx.setSinkId(deviceId === 'default' ? '' : deviceId);
      return true;
    } catch {
      return false;
    }
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * 1.5);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private createRoomImpulse(ctx: AudioContext, durationSec: number, decay: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      let prev = 0;
      for (let i = 0; i < length; i++) {
        const env = Math.pow(1 - i / length, decay);
        const white = (Math.random() * 2 - 1) * env;
        // One-pole low-pass for warm room reflections
        prev = prev * 0.65 + white * 0.35;
        data[i] = prev;
      }
    }
    return impulse;
  }

  public loadSong(song: ParsedSong, initialMix: TrackMixState[]): void {
    this.stop();
    this.song = song;
    this.mixStates = initialMix.map((m) => ({ ...m }));
    this.pausedSongTime = 0;
    this.loopRange = null;

    // Flatten and sort all notes across tracks
    const all: MidiNote[] = [];
    for (const track of song.tracks) {
      for (const note of track.notes) {
        all.push(note);
      }
    }
    all.sort((a, b) => a.startTime - b.startTime || a.trackIndex - b.trackIndex);
    this.sortedNotes = all;
    this.nextNoteCursor = 0;

    if (this.ctx) {
      this.rebuildTrackNodes();
    }
  }

  private rebuildTrackNodes(): void {
    if (!this.ctx || !this.dryBus || !this.reverbSend || !this.song) return;
    for (const g of this.trackGains.values()) {
      try {
        g.disconnect();
      } catch {
        // ignore
      }
    }
    for (const p of this.trackPanners.values()) {
      try {
        p.disconnect();
      } catch {
        // ignore
      }
    }
    this.trackGains.clear();
    this.trackPanners.clear();

    for (const track of this.song.tracks) {
      const gain = this.ctx.createGain();
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = this.getDefaultPan(track.category, track.name);

      gain.connect(panner);
      panner.connect(this.dryBus);
      if (!track.isDrum && track.category !== 'bass') {
        panner.connect(this.reverbSend);
      }

      this.trackGains.set(track.index, gain);
      this.trackPanners.set(track.index, panner);
    }
    this.applyMixStates();
  }

  private getDefaultPan(cat: InstrumentCategory, name: string): number {
    const lower = name.toLowerCase();
    if (cat === 'piano') {
      if (lower.includes('link') || lower.includes('left')) return -0.18;
      if (lower.includes('recht') || lower.includes('right')) return 0.18;
    }
    if (cat === 'guitar-acoustic') return -0.3;
    if (cat === 'guitar-electric') {
      if (lower.includes('rhythmus') || lower.includes('rhythm')) return -0.28;
      if (lower.includes('solo')) return 0.25;
      return 0.3;
    }
    if (cat === 'synth') return -0.15;
    return 0;
  }

  public setMixStates(mixStates: TrackMixState[]): void {
    this.mixStates = mixStates.map((m) => ({ ...m }));
    this.applyMixStates();
  }

  private applyMixStates(): void {
    if (!this.ctx) return;
    const anySolo = this.mixStates.some((m) => m.solo);
    const now = this.ctx.currentTime;
    for (let i = 0; i < this.mixStates.length; i++) {
      const g = this.trackGains.get(i);
      if (!g) continue;
      const st = this.mixStates[i];
      const audible = anySolo ? st.solo : !st.muted;
      const target = audible ? Math.max(0, Math.min(1.2, st.volume)) : 0;
      g.gain.setTargetAtTime(target, now, 0.015);
    }
  }

  public setSpeed(newSpeed: number): void {
    const clamped = Math.max(0.4, Math.min(1.4, newSpeed));
    if (this.isPlaying && this.ctx) {
      const current = this.getCurrentSongTime();
      this.anchorSongTime = current;
      this.anchorAudioTime = this.ctx.currentTime;
    }
    this.speed = clamped;
  }

  public setTranspose(semitones: number): void {
    this.transpose = Math.max(-12, Math.min(12, Math.round(semitones)));
  }

  public setVocalOctaveShift(octaves: number, vocalTrackIndex: number | null = null): void {
    this.vocalOctaveShift = Math.max(-2, Math.min(2, Math.round(octaves)));
    this.vocalTrackIndex = vocalTrackIndex;
  }

  public setMetronome(enabled: boolean): void {
    this.metronomeEnabled = enabled;
  }

  public setLoopRange(range: { start: number; end: number } | null): void {
    this.loopRange = range;
  }

  public getIsPlaying(): boolean {
    return this.isPlaying || this.isCountingIn;
  }

  public getCurrentSongTime(): number {
    if (!this.song) return 0;
    if (!this.isPlaying || !this.ctx) return this.pausedSongTime;
    const t = this.anchorSongTime + (this.ctx.currentTime - this.anchorAudioTime) * this.speed;
    return Math.max(0, Math.min(this.song.duration, t));
  }

  public seek(songTime: number): void {
    if (!this.song) return;
    const clamped = Math.max(0, Math.min(this.song.duration, songTime));
    this.cancelCountIn();
    this.stopAllVoices();
    this.pausedSongTime = clamped;
    this.nextNoteCursor = this.findCursorForTime(clamped);
    this.scheduledUntilSongTime = clamped;
    this.lastScheduledMetroBeat = -1;

    if (this.isPlaying && this.ctx) {
      this.anchorSongTime = clamped;
      this.anchorAudioTime = this.ctx.currentTime;
    }
  }

  public play(withCountIn = false): void {
    if (!this.song) return;
    const ctx = this.ensureContext();
    if (this.trackGains.size !== this.song.tracks.length) {
      this.rebuildTrackNodes();
    }
    this.applyMixStates();

    if (this.pausedSongTime >= this.song.duration - 0.15) {
      this.pausedSongTime = this.loopRange ? this.loopRange.start : 0;
    }
    if (this.loopRange && (this.pausedSongTime < this.loopRange.start || this.pausedSongTime >= this.loopRange.end - 0.05)) {
      this.pausedSongTime = this.loopRange.start;
    }

    this.cancelCountIn();

    if (withCountIn) {
      this.startCountIn(ctx);
    } else {
      this.beginPlayback(ctx);
    }
  }

  private startCountIn(ctx: AudioContext): void {
    if (!this.song) return;
    this.isCountingIn = true;
    const bpm = this.song.initialBpm * this.speed;
    const beatSec = 60 / bpm;
    const startAudio = ctx.currentTime + 0.06;

    for (let b = 0; b < 4; b++) {
      const clickTime = startAudio + b * beatSec;
      this.scheduleClick(ctx, clickTime, b === 0);
      const delayMs = Math.max(0, (clickTime - ctx.currentTime) * 1000);
      const id = window.setTimeout(() => {
        if (!this.isCountingIn) return;
        this.callbacks.onCountIn?.(b + 1);
      }, delayMs);
      this.countInTimerIds.push(id);
    }

    const goDelayMs = Math.max(0, (startAudio + 4 * beatSec - ctx.currentTime) * 1000);
    const goId = window.setTimeout(() => {
      if (!this.isCountingIn) return;
      this.isCountingIn = false;
      this.callbacks.onCountIn?.(null);
      this.beginPlayback(ctx);
    }, goDelayMs);
    this.countInTimerIds.push(goId);
  }

  private cancelCountIn(): void {
    if (!this.isCountingIn && this.countInTimerIds.length === 0) return;
    this.isCountingIn = false;
    for (const id of this.countInTimerIds) {
      window.clearTimeout(id);
    }
    this.countInTimerIds = [];
    this.callbacks.onCountIn?.(null);
  }

  private beginPlayback(ctx: AudioContext): void {
    if (!this.song) return;
    this.isPlaying = true;
    this.anchorSongTime = this.pausedSongTime;
    this.anchorAudioTime = ctx.currentTime;
    this.nextNoteCursor = this.findCursorForTime(this.pausedSongTime);
    this.scheduledUntilSongTime = this.pausedSongTime;
    this.lastScheduledMetroBeat = -1;

    this.scheduleTick();
    if (this.schedulerId !== null) window.clearInterval(this.schedulerId);
    this.schedulerId = window.setInterval(() => this.scheduleTick(), 25);
  }

  public pause(): void {
    this.cancelCountIn();
    if (this.isPlaying) {
      this.pausedSongTime = this.getCurrentSongTime();
      this.isPlaying = false;
    }
    if (this.schedulerId !== null) {
      window.clearInterval(this.schedulerId);
      this.schedulerId = null;
    }
    this.stopAllVoices();
  }

  public stop(): void {
    this.pause();
    this.pausedSongTime = this.loopRange ? this.loopRange.start : 0;
    this.nextNoteCursor = this.findCursorForTime(this.pausedSongTime);
  }

  public dispose(): void {
    this.stop();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }

  public previewNote(midiPitch: number, category: InstrumentCategory = 'vocal', useTranspose = true): void {
    const ctx = this.ensureContext();
    if (!this.dryBus) return;
    const pitch = useTranspose
      ? Math.max(
          12,
          Math.min(
            115,
            midiPitch + this.transpose + (category === 'vocal' ? this.vocalOctaveShift * 12 : 0)
          )
        )
      : midiPitch;
    const dur = category === 'bass' ? 1.1 : category === 'guitar-electric' || category === 'guitar-acoustic' ? 0.95 : 0.45;
    this.triggerVoice(ctx, this.dryBus, category, pitch, 102, ctx.currentTime + 0.01, dur);
  }

  private findCursorForTime(songTime: number): number {
    let lo = 0;
    let hi = this.sortedNotes.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.sortedNotes[mid].startTime < songTime - 0.01) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  private scheduleTick(): void {
    if (!this.isPlaying || !this.ctx || !this.song) return;

    const nowAudio = this.ctx.currentTime;
    const currentSongTime = this.anchorSongTime + (nowAudio - this.anchorAudioTime) * this.speed;

    // Handle section loop restart
    if (this.loopRange && currentSongTime >= this.loopRange.end) {
      this.stopAllVoices();
      this.anchorSongTime = this.loopRange.start;
      this.anchorAudioTime = nowAudio;
      this.pausedSongTime = this.loopRange.start;
      this.nextNoteCursor = this.findCursorForTime(this.loopRange.start);
      this.scheduledUntilSongTime = this.loopRange.start;
      this.lastScheduledMetroBeat = -1;
      this.callbacks.onLoopRestart?.();
      return;
    }

    // Handle natural end of song
    if (currentSongTime >= this.song.duration) {
      this.pause();
      this.pausedSongTime = this.song.duration;
      this.callbacks.onEnded?.();
      return;
    }

    const lookaheadAudio = 0.14; // 140ms lookahead
    const lookaheadSong = currentSongTime + lookaheadAudio * this.speed;
    const scheduleCeiling = this.loopRange ? Math.min(lookaheadSong, this.loopRange.end) : lookaheadSong;

    // Schedule MIDI notes
    while (this.nextNoteCursor < this.sortedNotes.length) {
      const note = this.sortedNotes[this.nextNoteCursor];
      if (note.startTime > scheduleCeiling) break;
      this.nextNoteCursor++;

      // Skip notes far in the past
      if (note.startTime < currentSongTime - 0.06) continue;

      const track = this.song.tracks[note.trackIndex];
      const trackGain = this.trackGains.get(note.trackIndex);
      if (!track || !trackGain) continue;

      const startAudio = this.anchorAudioTime + (note.startTime - this.anchorSongTime) / this.speed;
      const safeStart = Math.max(nowAudio + 0.004, startAudio);
      const durAudio = Math.max(0.04, note.duration / this.speed);

      if (track.isDrum) {
        this.triggerDrum(this.ctx, trackGain, note.pitch, note.velocity, safeStart);
      } else {
        const applyVocalOctave =
          this.vocalOctaveShift !== 0 &&
          (this.vocalTrackIndex !== null
            ? note.trackIndex === this.vocalTrackIndex
            : track.category === 'vocal');
        const shiftedPitch = Math.max(
          12,
          Math.min(
            115,
            note.pitch + this.transpose + (applyVocalOctave ? this.vocalOctaveShift * 12 : 0)
          )
        );
        this.triggerVoice(
          this.ctx,
          trackGain,
          track.category,
          shiftedPitch,
          note.velocity,
          safeStart,
          durAudio
        );
      }

      // Report activity for mixer LEDs (only if track is audible)
      const mix = this.mixStates[note.trackIndex];
      const anySolo = this.mixStates.some((m) => m.solo);
      const audible = mix ? (anySolo ? mix.solo : !mix.muted) && mix.volume > 0.02 : true;
      if (audible) {
        this.callbacks.onTrackActivity?.(note.trackIndex, note.velocity / 127);
      }
    }

    // Schedule optional metronome clicks
    if (this.metronomeEnabled) {
      const beatDur = 60 / this.song.initialBpm;
      const firstBeat = Math.max(this.lastScheduledMetroBeat + 1, Math.ceil(this.scheduledUntilSongTime / beatDur));
      const lastBeat = Math.floor(scheduleCeiling / beatDur);
      for (let b = firstBeat; b <= lastBeat; b++) {
        const beatSongTime = b * beatDur;
        const beatAudio = this.anchorAudioTime + (beatSongTime - this.anchorSongTime) / this.speed;
        if (beatAudio >= nowAudio) {
          const beatsPerBar = this.song.timeSignatures[0]?.numerator ?? 4;
          this.scheduleClick(this.ctx, beatAudio, b % beatsPerBar === 0);
        }
        this.lastScheduledMetroBeat = b;
      }
    }

    this.scheduledUntilSongTime = scheduleCeiling;
  }

  private scheduleClick(ctx: AudioContext, when: number, accent: boolean): void {
    if (!this.compressor) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(accent ? 1320 : 880, when);
    osc.frequency.exponentialRampToValueAtTime(accent ? 680 : 480, when + 0.035);

    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.linearRampToValueAtTime(accent ? 0.32 : 0.2, when + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.045);

    osc.connect(gain);
    gain.connect(this.compressor);
    osc.start(when);
    osc.stop(when + 0.05);
  }

  private stopAllVoices(): void {
    const now = this.ctx?.currentTime ?? 0;
    for (const v of this.activeVoices) {
      try {
        v.stop(now);
      } catch {
        // ignore
      }
    }
    this.activeVoices.clear();
  }

  private registerVoice(stopFn: (when?: number) => void, cleanupDelaySec: number): void {
    const voice: ActiveVoice = { stop: stopFn };
    this.activeVoices.add(voice);
    window.setTimeout(() => {
      this.activeVoices.delete(voice);
    }, Math.max(100, cleanupDelaySec * 1000 + 250));
  }

  private triggerVoice(
    ctx: AudioContext,
    dest: AudioNode,
    category: InstrumentCategory,
    midiPitch: number,
    velocity: number,
    startTime: number,
    duration: number
  ): void {
    const freq = midiToFrequency(midiPitch);
    const vel = Math.max(0.12, Math.min(1, velocity / 127));

    if (category === 'vocal') {
      // Warm flute/vocal-guide tone — clear, pleasant, never piercing
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const env = ctx.createGain();
      const osc2Gain = ctx.createGain();

      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(freq, startTime);
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(freq, startTime);
      osc2Gain.gain.value = 0.28;

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(Math.max(420, Math.min(3800, freq * 3.8)), startTime);
      filter.Q.value = 0.7;

      const peak = 0.26 * vel;
      const release = 0.08;
      const stopAt = startTime + duration + release;

      env.gain.setValueAtTime(0.0001, startTime);
      env.gain.linearRampToValueAtTime(peak, startTime + 0.02);
      env.gain.setValueAtTime(peak * 0.9, startTime + Math.max(0.025, duration - 0.02));
      env.gain.exponentialRampToValueAtTime(0.0001, stopAt);

      osc1.connect(filter);
      osc2.connect(osc2Gain);
      osc2Gain.connect(filter);
      filter.connect(env);
      env.connect(dest);

      osc1.start(startTime);
      osc2.start(startTime);
      osc1.stop(stopAt + 0.02);
      osc2.stop(stopAt + 0.02);

      this.registerVoice((when) => {
        const t = when ?? ctx.currentTime;
        env.gain.cancelScheduledValues(t);
        env.gain.setTargetAtTime(0.0001, t, 0.015);
        osc1.stop(t + 0.06);
        osc2.stop(t + 0.06);
      }, duration + release);
      return;
    }

    if (category === 'piano') {
      // Rich acoustic-electric piano with hammer filter envelope
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const osc2Gain = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      const env = ctx.createGain();

      osc1.type = 'triangle';
      osc1.frequency.setValueAtTime(freq, startTime);
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(freq * 2, startTime);
      osc2Gain.gain.value = 0.28;

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(Math.min(6000, freq * (4 + vel * 4)), startTime);
      filter.frequency.exponentialRampToValueAtTime(Math.max(400, freq * 2.1), startTime + Math.min(0.45, duration + 0.1));
      filter.Q.value = 0.8;

      const peak = 0.14 * vel;
      const release = 0.14;
      const stopAt = startTime + duration + release;

      env.gain.setValueAtTime(0.0001, startTime);
      env.gain.linearRampToValueAtTime(peak, startTime + 0.006);
      env.gain.exponentialRampToValueAtTime(Math.max(0.001, peak * 0.48), startTime + Math.min(0.35, duration));
      env.gain.setTargetAtTime(0.0001, startTime + duration, 0.045);

      osc1.connect(filter);
      osc2.connect(osc2Gain);
      osc2Gain.connect(filter);
      filter.connect(env);
      env.connect(dest);

      osc1.start(startTime);
      osc2.start(startTime);
      osc1.stop(stopAt + 0.04);
      osc2.stop(stopAt + 0.04);

      this.registerVoice((when) => {
        const t = when ?? ctx.currentTime;
        env.gain.cancelScheduledValues(t);
        env.gain.setTargetAtTime(0.0001, t, 0.015);
        osc1.stop(t + 0.06);
        osc2.stop(t + 0.06);
      }, duration + release);
      return;
    }

    if (category === 'bass') {
      // Warm punchy fingered Motown bass
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const osc2Gain = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      const env = ctx.createGain();

      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(freq, startTime);
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(freq, startTime);
      osc2Gain.gain.value = 0.45;

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(850, startTime);
      filter.frequency.exponentialRampToValueAtTime(320, startTime + 0.11);
      filter.Q.value = 1.2;

      const peak = 0.34 * vel;
      const release = 0.07;
      const stopAt = startTime + duration + release;

      env.gain.setValueAtTime(0.0001, startTime);
      env.gain.linearRampToValueAtTime(peak, startTime + 0.007);
      env.gain.exponentialRampToValueAtTime(peak * 0.72, startTime + Math.min(0.18, duration));
      env.gain.setTargetAtTime(0.0001, startTime + duration, 0.025);

      osc1.connect(filter);
      osc2.connect(osc2Gain);
      osc2Gain.connect(filter);
      filter.connect(env);
      env.connect(dest);

      osc1.start(startTime);
      osc2.start(startTime);
      osc1.stop(stopAt + 0.03);
      osc2.stop(stopAt + 0.03);

      this.registerVoice((when) => {
        const t = when ?? ctx.currentTime;
        env.gain.cancelScheduledValues(t);
        env.gain.setTargetAtTime(0.0001, t, 0.012);
        osc1.stop(t + 0.05);
        osc2.stop(t + 0.05);
      }, duration + release);
      return;
    }

    if (category === 'guitar-acoustic' || category === 'guitar-electric') {
      const isAcoustic = category === 'guitar-acoustic';
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const env = ctx.createGain();

      osc.type = isAcoustic ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(freq, startTime);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(isAcoustic ? Math.min(3400, freq * 6) : Math.min(2600, freq * 5), startTime);
      filter.frequency.exponentialRampToValueAtTime(Math.max(450, freq * 1.9), startTime + 0.16);
      filter.Q.value = isAcoustic ? 1.1 : 1.5;

      const peak = (isAcoustic ? 0.13 : 0.095) * vel;
      const release = 0.09;
      const stopAt = startTime + duration + release;

      env.gain.setValueAtTime(0.0001, startTime);
      env.gain.linearRampToValueAtTime(peak, startTime + 0.004);
      env.gain.exponentialRampToValueAtTime(Math.max(0.001, peak * 0.35), startTime + Math.min(0.28, duration));
      env.gain.setTargetAtTime(0.0001, startTime + duration, 0.03);

      osc.connect(filter);
      filter.connect(env);
      env.connect(dest);

      osc.start(startTime);
      osc.stop(stopAt + 0.03);

      this.registerVoice((when) => {
        const t = when ?? ctx.currentTime;
        env.gain.cancelScheduledValues(t);
        env.gain.setTargetAtTime(0.0001, t, 0.012);
        osc.stop(t + 0.05);
      }, duration + release);
      return;
    }

    // Generic warm synth fallback
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const env = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, startTime);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(Math.min(3200, freq * 4.5), startTime);

    const peak = 0.16 * vel;
    const release = 0.1;
    const stopAt = startTime + duration + release;

    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(peak, startTime + 0.012);
    env.gain.setTargetAtTime(0.0001, startTime + duration, 0.035);

    osc.connect(filter);
    filter.connect(env);
    env.connect(dest);
    osc.start(startTime);
    osc.stop(stopAt + 0.03);

    this.registerVoice((when) => {
      const t = when ?? ctx.currentTime;
      env.gain.cancelScheduledValues(t);
      env.gain.setTargetAtTime(0.0001, t, 0.015);
      osc.stop(t + 0.05);
    }, duration + release);
  }

  private triggerDrum(
    ctx: AudioContext,
    dest: AudioNode,
    note: number,
    velocity: number,
    startTime: number
  ): void {
    const vel = Math.max(0.15, Math.min(1, velocity / 127));

    // Kick (35, 36)
    if (note === 35 || note === 36) {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(145, startTime);
      osc.frequency.exponentialRampToValueAtTime(46, startTime + 0.085);

      env.gain.setValueAtTime(0.45 * vel, startTime);
      env.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.18);

      osc.connect(env);
      env.connect(dest);
      osc.start(startTime);
      osc.stop(startTime + 0.2);
      return;
    }

    // Snare (38, 40) or Clap (39)
    if (note === 38 || note === 40 || note === 39) {
      if (this.noiseBuffer) {
        const noise = ctx.createBufferSource();
        noise.buffer = this.noiseBuffer;
        const hp = ctx.createBiquadFilter();
        hp.type = 'bandpass';
        hp.frequency.value = note === 39 ? 1400 : 1900;
        hp.Q.value = 0.7;

        const nEnv = ctx.createGain();
        nEnv.gain.setValueAtTime(0.24 * vel, startTime);
        nEnv.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.15);

        noise.connect(hp);
        hp.connect(nEnv);
        nEnv.connect(dest);
        noise.start(startTime);
        noise.stop(startTime + 0.16);
      }

      if (note !== 39) {
        const body = ctx.createOscillator();
        const bEnv = ctx.createGain();
        body.type = 'triangle';
        body.frequency.setValueAtTime(195, startTime);
        body.frequency.exponentialRampToValueAtTime(115, startTime + 0.06);
        bEnv.gain.setValueAtTime(0.22 * vel, startTime);
        bEnv.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.09);
        body.connect(bEnv);
        bEnv.connect(dest);
        body.start(startTime);
        body.stop(startTime + 0.1);
      }
      return;
    }

    // Closed / Pedal Hi-Hat (42, 44)
    if (note === 42 || note === 44) {
      if (!this.noiseBuffer) return;
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 7200;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.11 * vel, startTime);
      env.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.05);

      noise.connect(hp);
      hp.connect(env);
      env.connect(dest);
      noise.start(startTime);
      noise.stop(startTime + 0.055);
      return;
    }

    // Open Hi-Hat (46) / Crash (49, 57) / Ride (51, 59)
    if (note === 46 || note === 49 || note === 51 || note === 57 || note === 59) {
      if (!this.noiseBuffer) return;
      const isCrash = note === 49 || note === 57;
      const decay = isCrash ? 0.85 : note === 51 || note === 59 ? 0.35 : 0.24;
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = isCrash ? 4800 : 6200;

      const env = ctx.createGain();
      env.gain.setValueAtTime((isCrash ? 0.16 : 0.12) * vel, startTime);
      env.gain.exponentialRampToValueAtTime(0.0001, startTime + decay);

      noise.connect(hp);
      hp.connect(env);
      env.connect(dest);
      noise.start(startTime);
      noise.stop(startTime + decay + 0.02);
      return;
    }

    // Toms (41, 43, 45, 47, 48, 50) & Rim/Stick (37)
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'sine';
    const baseFreq = note === 37 ? 780 : 80 + (note - 40) * 14;
    const dur = note === 37 ? 0.04 : 0.16;
    osc.frequency.setValueAtTime(baseFreq * 1.4, startTime);
    osc.frequency.exponentialRampToValueAtTime(baseFreq, startTime + dur * 0.7);
    env.gain.setValueAtTime(0.2 * vel, startTime);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);
    osc.connect(env);
    env.connect(dest);
    osc.start(startTime);
    osc.stop(startTime + dur + 0.02);
  }
}

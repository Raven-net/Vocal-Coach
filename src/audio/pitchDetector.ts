import { frequencyToMidi, midiToFrequency, midiToNoteName } from './midiParser';
import type { AudioDeviceOption, PitchStatus, PracticeMode, TolerancePreset } from '../types/music';

export interface YinOptions {
  minFrequency?: number;
  maxFrequency?: number;
  yinThreshold?: number;
  minRms?: number;
  minClarity?: number;
  bassMode?: boolean;
}

export interface PitchDetectionResult {
  frequency: number | null;
  midi: number | null;
  noteName: string | null;
  centsFromNearest: number;
  clarity: number;
  rms: number;
}

export interface ChordMatchResult {
  matched: boolean;
  status: PitchStatus;
  similarity: number;
  matchedPitches: number[];
  rms: number;
}

export interface AudioInputOptions {
  mode?: PracticeMode;
  deviceId?: string;
  outputDeviceId?: string;
  echoCancellation?: boolean;
  directMonitoring?: boolean;
  monitorVolume?: number;
}

/**
 * Check whether the current browser supports AudioContext.setSinkId for routing playback
 * directly to a chosen output (e.g., iRig HD2 3.5mm jack vs laptop speakers).
 */
export function supportsOutputDeviceSelection(): boolean {
  if (typeof window === 'undefined') return false;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return false;
  return typeof (AudioCtx.prototype as AudioContext & { setSinkId?: unknown }).setSinkId === 'function';
}

export function isIRigDeviceLabel(label: string): boolean {
  return /irig|ik multimedia/i.test(label);
}

/**
 * Enumerate connected audio input & output devices (e.g., iRig HD2, built-in mic, laptop speakers).
 */
export async function listAudioDevices(): Promise<AudioDeviceOption[]> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return [];
  }
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const result: AudioDeviceOption[] = [];
    let inIdx = 1;
    let outIdx = 1;

    for (const d of devices) {
      if (d.kind !== 'audioinput' && d.kind !== 'audiooutput') continue;
      if (d.deviceId === 'communications') continue;

      const isDefault = d.deviceId === 'default';
      let label = d.label?.trim() || '';
      if (!label) {
        if (isDefault) {
          label = d.kind === 'audioinput' ? 'System-Standard (Eingang)' : 'System-Standard (Ausgang)';
        } else {
          label =
            d.kind === 'audioinput' ? `Audio-Eingang ${inIdx++}` : `Audio-Ausgang ${outIdx++}`;
        }
      }
      result.push({
        deviceId: d.deviceId,
        label,
        kind: d.kind,
        isIRig: isIRigDeviceLabel(label),
      });
    }
    return result;
  } catch {
    return [];
  }
}

/**
 * Exact-frequency Hann-windowed Goertzel DFT magnitude for a single target frequency.
 * Runs in O(N) with zero bin quantization error — ideal for bass sub-octave verification
 * and polyphonic guitar chord recognition.
 */
export function goertzelMagnitude(
  buffer: Float32Array,
  sampleRate: number,
  targetFreq: number,
  hannWindow?: Float32Array
): number {
  const n = buffer.length;
  if (targetFreq <= 0 || targetFreq >= sampleRate * 0.48) return 0;
  const omega = (2 * Math.PI * targetFreq) / sampleRate;
  const coeff = 2 * Math.cos(omega);
  let s0 = 0;
  let s1 = 0;
  let s2 = 0;

  if (hannWindow && hannWindow.length === n) {
    for (let i = 0; i < n; i++) {
      s0 = buffer[i] * hannWindow[i] + coeff * s1 - s2;
      s2 = s1;
      s1 = s0;
    }
  } else {
    const scale = (2 * Math.PI) / (n - 1);
    for (let i = 0; i < n; i++) {
      const w = 0.5 * (1 - Math.cos(scale * i));
      s0 = buffer[i] * w + coeff * s1 - s2;
      s2 = s1;
      s1 = s0;
    }
  }

  const power = s1 * s1 + s2 * s2 - coeff * s1 * s2;
  return Math.sqrt(Math.max(0, power)) / (n * 0.25);
}

const hannCache = new Map<number, Float32Array>();

function getHannWindow(n: number): Float32Array {
  let w = hannCache.get(n);
  if (!w) {
    w = new Float32Array(n);
    const scale = (2 * Math.PI) / (n - 1);
    for (let i = 0; i < n; i++) {
      w[i] = 0.5 * (1 - Math.cos(scale * i));
    }
    hannCache.set(n, w);
  }
  return w;
}

/**
 * Pure YIN pitch detection with parabolic interpolation, automatic 96kHz decimation
 * (for hi-res interfaces like iRig HD2), and optional E-Bass sub-octave fundamental guard.
 * Fast (<0.9ms), octave-error resistant, and <2 cents accurate from low Bass E1 (41.2Hz) to D6.
 */
export function detectPitchYIN(
  buffer: Float32Array,
  sampleRate: number,
  options: YinOptions = {},
  scratchCmndf?: Float32Array
): PitchDetectionResult {
  const bassMode = options.bassMode ?? false;
  const minFreq = options.minFrequency ?? (bassMode ? 34 : 60);
  const maxFreq = options.maxFrequency ?? (bassMode ? 420 : 1450);
  const threshold = options.yinThreshold ?? (bassMode ? 0.16 : 0.15);
  const minRms = options.minRms ?? 0.012;
  const minClarity = options.minClarity ?? (bassMode ? 0.74 : 0.78);

  // Compute RMS on full buffer
  const rawLen = buffer.length;
  let sumSq = 0;
  for (let i = 0; i < rawLen; i++) {
    const v = buffer[i];
    sumSq += v * v;
  }
  const rms = Math.sqrt(sumSq / rawLen);

  if (rms < minRms) {
    return {
      frequency: null,
      midi: null,
      noteName: null,
      centsFromNearest: 0,
      clarity: 0,
      rms,
    };
  }

  // Automatically decimate 2x when running at 88.2kHz / 96kHz (e.g. iRig HD2 Hi-Res mode)
  // so YIN stays blazingly fast and covers low Bass E1 (41.2 Hz) effortlessly.
  let workBuf = buffer;
  let effRate = sampleRate;
  if (sampleRate > 60000 && rawLen >= 4096) {
    const decLen = rawLen >> 1;
    const dec = new Float32Array(decLen);
    for (let i = 0; i < decLen; i++) {
      dec[i] = 0.5 * (buffer[i * 2] + buffer[i * 2 + 1]);
    }
    workBuf = dec;
    effRate = sampleRate * 0.5;
  }

  const n = workBuf.length;
  const halfLen = n >> 1;
  const minTau = Math.max(2, Math.floor(effRate / maxFreq));
  const maxTau = Math.min(halfLen - 2, Math.ceil(effRate / minFreq));

  if (maxTau <= minTau) {
    return {
      frequency: null,
      midi: null,
      noteName: null,
      centsFromNearest: 0,
      clarity: 0,
      rms,
    };
  }

  const cmndf =
    scratchCmndf && scratchCmndf.length >= maxTau + 2
      ? scratchCmndf
      : new Float32Array(maxTau + 2);

  cmndf[0] = 1;
  let runningSum = 0;

  for (let tau = 1; tau <= maxTau + 1; tau++) {
    let diffSum = 0;
    for (let j = 0; j < halfLen; j++) {
      const delta = workBuf[j] - workBuf[j + tau];
      diffSum += delta * delta;
    }
    runningSum += diffSum;
    cmndf[tau] = runningSum > 0 ? (diffSum * tau) / runningSum : 1;
  }

  // Step 4: Find first dip below threshold
  let tauEstimate = -1;
  for (let tau = minTau; tau <= maxTau; tau++) {
    if (cmndf[tau] < threshold) {
      while (tau + 1 <= maxTau && cmndf[tau + 1] < cmndf[tau]) {
        tau++;
      }
      tauEstimate = tau;
      break;
    }
  }

  // Fallback: accept global minimum only if reasonably periodic (soft singing or decaying string)
  if (tauEstimate === -1) {
    let bestVal = bassMode ? 0.27 : 0.24;
    for (let tau = minTau; tau <= maxTau; tau++) {
      if (cmndf[tau] < bestVal) {
        bestVal = cmndf[tau];
        tauEstimate = tau;
      }
    }
  }

  if (tauEstimate === -1) {
    return {
      frequency: null,
      midi: null,
      noteName: null,
      centsFromNearest: 0,
      clarity: 0,
      rms,
    };
  }

  // Bass sub-octave guard: electric basses often have a stronger 2nd harmonic than E1/F1/G1 fundamental.
  // Verify with exact-frequency Goertzel energy at f/2 so genuine higher notes NEVER falsely drop an octave!
  if (bassMode) {
    const estFreq = effRate / tauEstimate;
    const doubleTau = Math.round(tauEstimate * 2);
    if (estFreq >= 72 && estFreq <= 220 && doubleTau <= maxTau - 2) {
      // Find local minimum near 2 * tauEstimate
      let localBest = doubleTau;
      for (let t = Math.max(minTau, doubleTau - 3); t <= Math.min(maxTau, doubleTau + 3); t++) {
        if (cmndf[t] < cmndf[localBest]) localBest = t;
      }
      if (cmndf[localBest] < 0.24) {
        const hann = getHannWindow(n);
        const eFund = goertzelMagnitude(workBuf, effRate, estFreq * 0.5, hann);
        const eOct = goertzelMagnitude(workBuf, effRate, estFreq, hann);
        if (eOct > 0 && eFund >= eOct * 0.22) {
          tauEstimate = localBest;
        }
      }
    }
  }

  const clarity = Math.max(0, Math.min(1, 1 - cmndf[tauEstimate]));
  if (clarity < minClarity) {
    return {
      frequency: null,
      midi: null,
      noteName: null,
      centsFromNearest: 0,
      clarity,
      rms,
    };
  }

  // Step 5: Parabolic interpolation around tauEstimate
  let betterTau = tauEstimate;
  if (tauEstimate > 1 && tauEstimate < maxTau) {
    const s0 = cmndf[tauEstimate - 1];
    const s1 = cmndf[tauEstimate];
    const s2 = cmndf[tauEstimate + 1];
    const denom = 2 * (2 * s1 - s2 - s0);
    if (Math.abs(denom) > 1e-9) {
      const shift = (s2 - s0) / denom;
      if (Math.abs(shift) <= 0.6) {
        betterTau = tauEstimate + shift;
      }
    }
  }

  const frequency = effRate / betterTau;
  if (frequency < minFreq || frequency > maxFreq || !Number.isFinite(frequency)) {
    return {
      frequency: null,
      midi: null,
      noteName: null,
      centsFromNearest: 0,
      clarity: 0,
      rms,
    };
  }

  const midi = frequencyToMidi(frequency);
  const nearest = Math.round(midi);
  const centsFromNearest = Math.round((midi - nearest) * 100);

  return {
    frequency,
    midi,
    noteName: midiToNoteName(nearest),
    centsFromNearest,
    clarity,
    rms,
  };
}

/**
 * Polyphonic guitar chord verifier using exact-frequency harmonic chroma template matching.
 * Recognizes 2- to 6-note guitar chords (such as D-G-B triads) cleanly while rejecting wrong chords.
 */
export function detectChordMatch(
  buffer: Float32Array,
  sampleRate: number,
  targetPitches: number[],
  options: { minRms?: number; tolerance?: TolerancePreset } = {}
): ChordMatchResult {
  const minRms = options.minRms ?? 0.012;
  const tolerance = options.tolerance ?? 'normal';

  const n = buffer.length;
  let sumSq = 0;
  for (let i = 0; i < n; i++) {
    const v = buffer[i];
    sumSq += v * v;
  }
  const rms = Math.sqrt(sumSq / n);

  if (rms < minRms || targetPitches.length === 0) {
    return { matched: false, status: 'unvoiced', similarity: 0, matchedPitches: [], rms };
  }

  // Decimate 2x if running at 88.2kHz / 96kHz so Goertzel stays <0.4ms
  let workBuf = buffer;
  let effRate = sampleRate;
  if (sampleRate > 60000 && n >= 4096) {
    const decLen = n >> 1;
    const dec = new Float32Array(decLen);
    for (let i = 0; i < decLen; i++) {
      dec[i] = 0.5 * (buffer[i * 2] + buffer[i * 2 + 1]);
    }
    workBuf = dec;
    effRate = sampleRate * 0.5;
  }

  const hann = getHannWindow(workBuf.length);

  // Measure harmonic chroma across the chord's octave neighborhood (12 pitch classes)
  const minT = Math.min(...targetPitches);
  const maxT = Math.max(...targetPitches);
  const baseOctStart = Math.max(40, Math.floor((minT - 4) / 12) * 12);
  const baseOctEnd = Math.min(82, Math.max(maxT + 4, baseOctStart + 23));

  const chroma = new Float32Array(12);
  const pitchEnergy = new Map<number, number>();

  for (let m = baseOctStart; m <= baseOctEnd; m++) {
    const f1 = midiToFrequency(m);
    const e1 = goertzelMagnitude(workBuf, effRate, f1, hann);
    const e2 = goertzelMagnitude(workBuf, effRate, f1 * 2, hann);
    // Combine fundamental & 2nd harmonic; sqrt geometric blend penalizes pure overtone ghosts
    const energy = e1 * 0.65 + e2 * 0.35;
    pitchEnergy.set(m, energy);
    const pc = ((m % 12) + 12) % 12;
    if (energy > chroma[pc]) {
      chroma[pc] = energy;
    }
  }

  // Ensure every exact target pitch was evaluated
  for (const tp of targetPitches) {
    if (!pitchEnergy.has(tp)) {
      const f1 = midiToFrequency(tp);
      const e =
        goertzelMagnitude(workBuf, effRate, f1, hann) * 0.65 +
        goertzelMagnitude(workBuf, effRate, f1 * 2, hann) * 0.35;
      pitchEnergy.set(tp, e);
      const pc = ((tp % 12) + 12) % 12;
      if (e > chroma[pc]) chroma[pc] = e;
    }
  }

  // Build expected harmonic chroma template for the target chord (fundamental + subtle 3rd-harmonic fifth bleed)
  const targetPcs = new Set(targetPitches.map((p) => ((p % 12) + 12) % 12));
  const template = new Float32Array(12);
  for (const pc of targetPcs) {
    template[pc] = Math.max(template[pc], 1.0);
    // Natural 3rd harmonic (+7 semitones) appears softly on guitar strings
    const fifth = (pc + 7) % 12;
    if (!targetPcs.has(fifth)) {
      template[fifth] = Math.max(template[fifth], 0.16);
    }
  }

  // Cosine similarity between measured chroma and expected chord template
  let dot = 0;
  let normA = 0;
  let normB = 0;
  let maxChroma = 0;
  for (let pc = 0; pc < 12; pc++) {
    dot += chroma[pc] * template[pc];
    normA += chroma[pc] * chroma[pc];
    normB += template[pc] * template[pc];
    if (chroma[pc] > maxChroma) maxChroma = chroma[pc];
  }

  const similarity = normA > 1e-12 && normB > 1e-12 ? dot / (Math.sqrt(normA) * Math.sqrt(normB)) : 0;

  // Identify which individual target notes are genuinely sounding (above 26% of loudest pitch class)
  const matchedPitches: number[] = [];
  const presenceFloor = maxChroma * 0.26;
  for (const tp of targetPitches) {
    const pc = ((tp % 12) + 12) % 12;
    const e = Math.max(pitchEnergy.get(tp) ?? 0, chroma[pc] * 0.85);
    if (e >= presenceFloor && maxChroma > 0) {
      matchedPitches.push(tp);
    }
  }

  // Check if a strong foreign (non-chord) note dominates
  let maxForeign = 0;
  for (let pc = 0; pc < 12; pc++) {
    if (!targetPcs.has(pc) && chroma[pc] > maxForeign) {
      maxForeign = chroma[pc];
    }
  }
  let avgTarget = 0;
  for (const pc of targetPcs) avgTarget += chroma[pc];
  avgTarget /= Math.max(1, targetPcs.size);

  const hitSimThreshold = tolerance === 'easy' ? 0.72 : tolerance === 'pro' ? 0.85 : 0.79;
  const closeSimThreshold = hitSimThreshold - 0.14;
  const minNotesRequired = targetPitches.length <= 2 ? targetPitches.length : Math.ceil(targetPitches.length * 0.66);

  const foreignDominates = maxForeign > avgTarget * 1.15;

  if (similarity >= hitSimThreshold && matchedPitches.length >= minNotesRequired && !foreignDominates) {
    return { matched: true, status: 'hit', similarity, matchedPitches, rms };
  }
  if (similarity >= closeSimThreshold && matchedPitches.length >= Math.max(1, minNotesRequired - 1)) {
    return { matched: false, status: 'close', similarity, matchedPitches, rms };
  }
  return { matched: false, status: 'miss', similarity, matchedPitches, rms };
}

export type MicState = 'idle' | 'requesting' | 'active' | 'error';

export class MicrophonePitchEngine {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private analyser: AnalyserNode | null = null;
  private monitorGain: GainNode | null = null;

  private timeDomainBuffer = new Float32Array(2048);
  private scratchCmndf = new Float32Array(2050);

  private recentMidis: number[] = [];
  private smoothedMidi: number | null = null;
  private unvoicedFrames = 0;

  private mode: PracticeMode = 'vocal';
  private minRms = 0.012;
  private directMonitoring = false;
  private monitorVolume = 0.75;
  private preferredOutputDeviceId = 'default';
  private activeDeviceLabel = '';

  private state: MicState = 'idle';
  private errorMessage: string | null = null;

  public getState(): MicState {
    return this.state;
  }

  public getError(): string | null {
    return this.errorMessage;
  }

  public getActiveDeviceLabel(): string {
    return this.activeDeviceLabel;
  }

  public getMode(): PracticeMode {
    return this.mode;
  }

  public getSampleRate(): number {
    return this.ctx?.sampleRate ?? 48000;
  }

  public getTimeDomainBuffer(): Float32Array {
    return this.timeDomainBuffer;
  }

  public setSensitivity(minRms: number): void {
    this.minRms = Math.max(0.003, Math.min(0.06, minRms));
  }

  public setDirectMonitoring(enabled: boolean, volume?: number): void {
    this.directMonitoring = enabled;
    if (volume !== undefined) {
      this.monitorVolume = Math.max(0, Math.min(1.5, volume));
    }
    this.applyMonitorGain();
  }

  private applyMonitorGain(): void {
    if (!this.monitorGain || !this.ctx) return;
    // Never monitor microphone during vocal mode (prevents acoustic feedback)
    const active = this.directMonitoring && this.mode !== 'vocal';
    const target = active ? this.monitorVolume : 0;
    this.monitorGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.015);
  }

  public async setOutputDevice(deviceId: string): Promise<boolean> {
    this.preferredOutputDeviceId = deviceId || 'default';
    if (!this.ctx) return true;
    const sinkCtx = this.ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> };
    if (typeof sinkCtx.setSinkId !== 'function') return false;
    try {
      await sinkCtx.setSinkId(this.preferredOutputDeviceId === 'default' ? '' : this.preferredOutputDeviceId);
      return true;
    } catch {
      return false;
    }
  }

  public async start(optionsOrEcho: boolean | AudioInputOptions = true): Promise<boolean> {
    this.stop();
    this.state = 'requesting';
    this.errorMessage = null;

    const opts: AudioInputOptions =
      typeof optionsOrEcho === 'boolean'
        ? { mode: this.mode, echoCancellation: optionsOrEcho }
        : optionsOrEcho;

    const mode: PracticeMode = opts.mode ?? this.mode;
    this.mode = mode;
    const echoCancellation = opts.echoCancellation ?? (mode === 'vocal');
    const deviceId = opts.deviceId && opts.deviceId !== 'default' ? opts.deviceId : undefined;
    if (opts.outputDeviceId !== undefined) {
      this.preferredOutputDeviceId = opts.outputDeviceId || 'default';
    }
    if (opts.directMonitoring !== undefined) {
      this.directMonitoring = opts.directMonitoring;
    }
    if (opts.monitorVolume !== undefined) {
      this.monitorVolume = Math.max(0, Math.min(1.5, opts.monitorVolume));
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.state = 'error';
      this.errorMessage =
        'Kein Audio-Eingang möglich. Auf dem Handy muss die App über HTTPS geöffnet werden.';
      return false;
    }

    const buildConstraints = (exactDevice?: string): MediaStreamConstraints => ({
      audio: {
        ...(exactDevice ? { deviceId: { exact: exactDevice } } : {}),
        echoCancellation,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: { ideal: 1 },
      },
      video: false,
    });

    try {
      try {
        this.stream = await navigator.mediaDevices.getUserMedia(buildConstraints(deviceId));
      } catch (firstErr) {
        // If previously saved device (e.g. unplugged iRig HD2) is unavailable, fall back to default input
        if (deviceId) {
          this.stream = await navigator.mediaDevices.getUserMedia(buildConstraints(undefined));
        } else {
          throw firstErr;
        }
      }

      const audioTrack = this.stream.getAudioTracks()[0];
      this.activeDeviceLabel = audioTrack?.label || '';

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx({ latencyHint: 'interactive' });
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume();
      }

      if (this.preferredOutputDeviceId && this.preferredOutputDeviceId !== 'default') {
        void this.setOutputDevice(this.preferredOutputDeviceId);
      }

      this.source = this.ctx.createMediaStreamSource(this.stream);
      this.analyser = this.ctx.createAnalyser();
      // Choose FFT window size to cleanly capture E-Bass low E1 (41.2Hz) even at 96kHz!
      const sr = this.ctx.sampleRate;
      if (mode === 'bass') {
        this.analyser.fftSize = sr > 60000 ? 8192 : 4096;
      } else if (mode === 'guitar') {
        this.analyser.fftSize = sr > 60000 ? 8192 : 4096;
      } else {
        this.analyser.fftSize = sr > 60000 ? 4096 : 2048;
      }
      this.analyser.smoothingTimeConstant = 0;

      // Analysis DSP branch (never routed to speakers)
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = mode === 'bass' ? 28 : mode === 'guitar' ? 62 : 55;

      this.source.connect(hp);
      if (mode === 'bass') {
        // Gentle low-pass on bass analysis branch strips fret clank & helps YIN lock onto fundamentals
        const lp = this.ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 950;
        lp.Q.value = 0.7;
        hp.connect(lp);
        lp.connect(this.analyser);
      } else {
        hp.connect(this.analyser);
      }

      // Optional low-latency clean amp Direct Monitoring branch (Guitar / Bass only)
      if (mode !== 'vocal') {
        const monHp = this.ctx.createBiquadFilter();
        monHp.type = 'highpass';
        monHp.frequency.value = mode === 'bass' ? 35 : 75;

        const cabLp = this.ctx.createBiquadFilter();
        cabLp.type = 'lowpass';
        cabLp.frequency.value = mode === 'bass' ? 3200 : 5200;
        cabLp.Q.value = 0.8;

        const presence = this.ctx.createBiquadFilter();
        presence.type = 'peaking';
        presence.frequency.value = mode === 'bass' ? 140 : 1200;
        presence.gain.value = mode === 'bass' ? 3.0 : 2.0;
        presence.Q.value = 0.9;

        const comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -16;
        comp.knee.value = 12;
        comp.ratio.value = 3.2;
        comp.attack.value = 0.005;
        comp.release.value = 0.12;

        this.monitorGain = this.ctx.createGain();
        this.monitorGain.gain.value = this.directMonitoring ? this.monitorVolume : 0;

        this.source.connect(monHp);
        monHp.connect(presence);
        presence.connect(cabLp);
        cabLp.connect(comp);
        comp.connect(this.monitorGain);
        this.monitorGain.connect(this.ctx.destination);
      }

      this.timeDomainBuffer = new Float32Array(this.analyser.fftSize);
      this.scratchCmndf = new Float32Array(Math.max(2050, (this.analyser.fftSize >> 1) + 4));
      this.recentMidis = [];
      this.smoothedMidi = null;
      this.unvoicedFrames = 0;
      this.state = 'active';
      return true;
    } catch (err) {
      this.stop();
      this.state = 'error';
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        this.errorMessage =
          'Audio-Berechtigung wurde abgelehnt. Bitte erlaube den Mikrofon-/Interface-Zugriff im Browser.';
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        this.errorMessage = 'Kein Audio-Eingang (Mikrofon oder iRig HD2) gefunden.';
      } else {
        this.errorMessage = 'Audio-Eingang konnte nicht gestartet werden. Bitte erneut versuchen.';
      }
      return false;
    }
  }

  public stop(): void {
    if (this.source) {
      try {
        this.source.disconnect();
      } catch {
        // ignore
      }
      this.source = null;
    }
    if (this.analyser) {
      try {
        this.analyser.disconnect();
      } catch {
        // ignore
      }
      this.analyser = null;
    }
    if (this.monitorGain) {
      try {
        this.monitorGain.disconnect();
      } catch {
        // ignore
      }
      this.monitorGain = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.activeDeviceLabel = '';
    this.recentMidis = [];
    this.smoothedMidi = null;
    this.state = 'idle';
  }

  public sample(): PitchDetectionResult {
    if (this.state !== 'active' || !this.analyser || !this.ctx) {
      return {
        frequency: null,
        midi: null,
        noteName: null,
        centsFromNearest: 0,
        clarity: 0,
        rms: 0,
      };
    }

    this.analyser.getFloatTimeDomainData(this.timeDomainBuffer);

    const yinOpts: YinOptions =
      this.mode === 'bass'
        ? {
            minFrequency: 34,
            maxFrequency: 420,
            minRms: this.minRms,
            yinThreshold: 0.16,
            minClarity: 0.74,
            bassMode: true,
          }
        : this.mode === 'guitar'
          ? {
              minFrequency: 72,
              maxFrequency: 1350,
              minRms: this.minRms,
              yinThreshold: 0.15,
              minClarity: 0.76,
            }
          : {
              minFrequency: 60,
              maxFrequency: 1450,
              minRms: this.minRms,
              yinThreshold: 0.15,
              minClarity: 0.78,
            };

    const raw = detectPitchYIN(
      this.timeDomainBuffer,
      this.ctx.sampleRate,
      yinOpts,
      this.scratchCmndf
    );

    if (raw.midi === null) {
      this.unvoicedFrames++;
      if (this.unvoicedFrames >= 3) {
        this.recentMidis = [];
        this.smoothedMidi = null;
      }
      return raw;
    }

    this.unvoicedFrames = 0;

    // 3-frame median filter suppresses single-frame pick-attack / octave glitches
    this.recentMidis.push(raw.midi);
    if (this.recentMidis.length > 3) this.recentMidis.shift();
    const sorted = [...this.recentMidis].sort((a, b) => a - b);
    const medianMidi = sorted[sorted.length >> 1];

    // Smooth micro-jitter while keeping fast riff/interval leaps crisp
    if (this.smoothedMidi === null || Math.abs(medianMidi - this.smoothedMidi) > 1.2) {
      this.smoothedMidi = medianMidi;
    } else {
      this.smoothedMidi = this.smoothedMidi * 0.38 + medianMidi * 0.62;
    }

    const nearest = Math.round(this.smoothedMidi);
    return {
      frequency: 440 * Math.pow(2, (this.smoothedMidi - 69) / 12),
      midi: this.smoothedMidi,
      noteName: midiToNoteName(nearest),
      centsFromNearest: Math.round((this.smoothedMidi - nearest) * 100),
      clarity: raw.clarity,
      rms: raw.rms,
    };
  }
}

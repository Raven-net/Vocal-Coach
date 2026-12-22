import type {
  InstrumentCategory,
  LyricLine,
  MidiNote,
  MidiTrack,
  ParsedSong,
  SongSection,
  TempoEvent,
  TimeSignatureEvent,
} from '../types/music';

interface RawMetaEvent {
  tick: number;
  type: number;
  data: Uint8Array;
}

interface RawNote {
  trackIndex: number;
  channel: number;
  pitch: number;
  velocity: number;
  startTick: number;
  endTick: number;
}

interface RawTrack {
  name: string;
  notes: RawNote[];
  channels: Set<number>;
  programs: number[];
  lyrics: { tick: number; text: string }[];
  markers: { tick: number; text: string }[];
  tempos: { tick: number; usPerQuarter: number }[];
  timeSigs: { tick: number; numerator: number; denominator: number }[];
  maxTick: number;
}

const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const NOTE_NAMES_DE = ['C', 'C#', 'D', 'Es', 'E', 'F', 'F#', 'G', 'As', 'A', 'B', 'H'];

export function midiToNoteName(midi: number, german = false): string {
  const rounded = Math.round(midi);
  const name = (german ? NOTE_NAMES_DE : NOTE_NAMES)[((rounded % 12) + 12) % 12];
  const octave = Math.floor(rounded / 12) - 1;
  return `${name}${octave}`;
}

export function midiToFrequency(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function frequencyToMidi(freq: number): number {
  return 69 + 12 * Math.log2(freq / 440);
}

function decodeText(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('iso-8859-1').decode(bytes);
  }
}

function classifyTrack(
  name: string,
  channel: number,
  program: number
): { category: InstrumentCategory; displayName: string; color: string } {
  const lower = name.toLowerCase();
  if (channel === 9 || lower.includes('drum') || lower.includes('schlagzeug') || lower.includes('perc')) {
    return { category: 'drums', displayName: name || 'Schlagzeug', color: '#f97316' };
  }
  if (
    lower.includes('gesang') ||
    lower.includes('vocal') ||
    lower.includes('voice') ||
    lower.includes('melodie') ||
    lower.includes('melody') ||
    lower.includes('lead') ||
    lower.includes('sing')
  ) {
    return { category: 'vocal', displayName: name || 'Gesang (Melodie)', color: '#34d399' };
  }
  if (lower.includes('bass') || (program >= 32 && program <= 39)) {
    return { category: 'bass', displayName: name || 'E-Bass', color: '#a855f7' };
  }
  if (lower.includes('klavier') || lower.includes('piano') || (program >= 0 && program <= 7)) {
    const isLeft = lower.includes('link') || lower.includes('left') || lower.includes('lh');
    return {
      category: 'piano',
      displayName: name || (isLeft ? 'Klavier (LH)' : 'Klavier'),
      color: isLeft ? '#60a5fa' : '#38bdf8',
    };
  }
  if (
    lower.includes('gitarre 1') ||
    lower.includes('acoustic') ||
    lower.includes('akustik') ||
    program === 24 ||
    program === 25
  ) {
    return { category: 'guitar-acoustic', displayName: name || 'Akustik-Gitarre', color: '#f59e0b' };
  }
  if (lower.includes('gitarre') || lower.includes('guitar') || (program >= 26 && program <= 31)) {
    return { category: 'guitar-electric', displayName: name || 'E-Gitarre', color: '#ec4899' };
  }
  return { category: 'synth', displayName: name || `Spur ${channel + 1}`, color: '#22d3ee' };
}

function buildTempoMap(
  rawTempos: { tick: number; usPerQuarter: number }[],
  tpqn: number
): TempoEvent[] {
  const sorted = [...rawTempos].sort((a, b) => a.tick - b.tick);
  // Deduplicate same tick (keep last)
  const dedup: { tick: number; usPerQuarter: number }[] = [];
  for (const t of sorted) {
    if (dedup.length > 0 && dedup[dedup.length - 1].tick === t.tick) {
      dedup[dedup.length - 1] = t;
    } else {
      dedup.push(t);
    }
  }
  if (dedup.length === 0 || dedup[0].tick > 0) {
    dedup.unshift({ tick: 0, usPerQuarter: 500000 }); // default 120 BPM
  }

  const result: TempoEvent[] = [];
  let currentTime = 0;
  let lastTick = 0;
  let lastUs = dedup[0].usPerQuarter;

  for (let i = 0; i < dedup.length; i++) {
    const ev = dedup[i];
    if (i > 0) {
      const dtTicks = ev.tick - lastTick;
      currentTime += (dtTicks / tpqn) * (lastUs / 1_000_000);
    }
    result.push({
      tick: ev.tick,
      microsecondsPerQuarter: ev.usPerQuarter,
      bpm: Math.round((60_000_000 / ev.usPerQuarter) * 100) / 100,
      time: currentTime,
    });
    lastTick = ev.tick;
    lastUs = ev.usPerQuarter;
  }
  return result;
}

export function tickToSeconds(tick: number, tempos: TempoEvent[], tpqn: number): number {
  let lo = 0;
  let hi = tempos.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (tempos[mid].tick <= tick) lo = mid;
    else hi = mid - 1;
  }
  const t = tempos[lo];
  return t.time + ((tick - t.tick) / tpqn) * (t.microsecondsPerQuarter / 1_000_000);
}

export function barBeatToTick(
  bar: number,
  beat: number,
  tpqn: number,
  beatsPerBar = 4
): number {
  return Math.round(((bar - 1) * beatsPerBar + (beat - 1)) * tpqn);
}

function detectVocalTrackIndex(tracks: MidiTrack[]): number {
  if (tracks.length === 0) return 0;

  // 1. Explicit name match
  const byName = tracks.findIndex((t) => !t.isDrum && t.category === 'vocal' && t.notes.length > 0);
  if (byName !== -1) return byName;

  // 2. Score non-drum tracks by vocal suitability (mid-high register C3-G5, monophonic ratio, note count)
  let bestIdx = 0;
  let bestScore = -Infinity;
  for (let i = 0; i < tracks.length; i++) {
    const t = tracks[i];
    if (t.isDrum || t.notes.length === 0) continue;
    const avgPitch = t.notes.reduce((sum, n) => sum + n.pitch, 0) / t.notes.length;
    // Count simultaneous note starts (polyphony penalty)
    let simultaneous = 0;
    for (let j = 1; j < t.notes.length; j++) {
      if (Math.abs(t.notes[j].startTick - t.notes[j - 1].startTick) < 15) {
        simultaneous++;
      }
    }
    const monoRatio = 1 - simultaneous / Math.max(1, t.notes.length);
    const registerScore = avgPitch >= 55 && avgPitch <= 78 ? 2 : avgPitch >= 48 && avgPitch <= 84 ? 1 : -1;
    const score = monoRatio * 4 + registerScore + Math.min(1, t.notes.length / 100);
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function detectGuitarTrackIndex(tracks: MidiTrack[], fallbackIdx: number): number {
  if (tracks.length === 0) return 0;
  // Prefer explicit guitar tracks (acoustic/easy first, then electric)
  const explicit = tracks.findIndex(
    (t) => !t.isDrum && (t.category === 'guitar-acoustic' || t.category === 'guitar-electric') && t.notes.length > 0
  );
  if (explicit !== -1) return explicit;

  // Fallback: non-drum, non-bass track in guitar pitch register (E2=40..E5=76)
  let bestIdx = fallbackIdx;
  let bestScore = -Infinity;
  for (let i = 0; i < tracks.length; i++) {
    const t = tracks[i];
    if (t.isDrum || t.category === 'bass' || t.notes.length === 0) continue;
    const avgPitch = t.notes.reduce((sum, n) => sum + n.pitch, 0) / t.notes.length;
    const regScore = avgPitch >= 45 && avgPitch <= 70 ? 2 : 0;
    const score = regScore + Math.min(1, t.notes.length / 100);
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function detectBassTrackIndex(tracks: MidiTrack[], fallbackIdx: number): number {
  if (tracks.length === 0) return 0;
  // Prefer explicit bass track
  const explicit = tracks.findIndex((t) => !t.isDrum && t.category === 'bass' && t.notes.length > 0);
  if (explicit !== -1) return explicit;

  // Fallback: lowest average pitch non-drum track
  let bestIdx = fallbackIdx;
  let lowestAvg = Infinity;
  for (let i = 0; i < tracks.length; i++) {
    const t = tracks[i];
    if (t.isDrum || t.notes.length === 0) continue;
    const avgPitch = t.notes.reduce((sum, n) => sum + n.pitch, 0) / t.notes.length;
    if (avgPitch < lowestAvg) {
      lowestAvg = avgPitch;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function parseMidiBuffer(
  buffer: ArrayBuffer,
  options: { id: string; title: string; artist?: string; keyLabel?: string; isBuiltIn?: boolean }
): ParsedSong {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  let pos = 0;

  const readAscii = (len: number): string => {
    let out = '';
    for (let i = 0; i < len; i++) out += String.fromCharCode(bytes[pos++]);
    return out;
  };
  const readU32 = (): number => {
    const v = view.getUint32(pos, false);
    pos += 4;
    return v;
  };
  const readU16 = (): number => {
    const v = view.getUint16(pos, false);
    pos += 2;
    return v;
  };
  const readVarLen = (): number => {
    let v = 0;
    for (let i = 0; i < 4; i++) {
      const b = bytes[pos++];
      v = (v << 7) | (b & 0x7f);
      if ((b & 0x80) === 0) break;
    }
    return v;
  };

  const headerId = readAscii(4);
  if (headerId !== 'MThd') {
    throw new Error('Ungültige MIDI-Datei: MThd-Header fehlt.');
  }
  const headerLen = readU32();
  const format = readU16();
  const numTracks = readU16();
  const division = readU16();
  if (division & 0x8000) {
    throw new Error('SMPTE-Zeitformat wird nicht unterstützt.');
  }
  const tpqn = division;
  pos = 8 + headerLen;

  const rawTracks: RawTrack[] = [];
  const allTempos: { tick: number; usPerQuarter: number }[] = [];
  const allTimeSigs: { tick: number; numerator: number; denominator: number }[] = [];
  const allMarkers: { tick: number; text: string }[] = [];
  const allEmbeddedLyrics: { tick: number; text: string }[] = [];

  let songTitleFromMeta = '';

  for (let t = 0; t < numTracks && pos < bytes.length; t++) {
    const chunkId = readAscii(4);
    const chunkLen = readU32();
    const chunkEnd = Math.min(bytes.length, pos + chunkLen);

    if (chunkId !== 'MTrk') {
      pos = chunkEnd;
      continue;
    }

    let tick = 0;
    let runningStatus = 0;
    const activeNotes = new Map<string, RawNote[]>();
    const rawTrack: RawTrack = {
      name: '',
      notes: [],
      channels: new Set(),
      programs: [],
      lyrics: [],
      markers: [],
      tempos: [],
      timeSigs: [],
      maxTick: 0,
    };

    const metas: RawMetaEvent[] = [];

    while (pos < chunkEnd) {
      const delta = readVarLen();
      tick += delta;
      if (tick > rawTrack.maxTick) rawTrack.maxTick = tick;
      if (pos >= chunkEnd) break;

      let status = bytes[pos];
      if (status & 0x80) {
        pos++;
        if (status < 0xf0) runningStatus = status;
      } else {
        status = runningStatus;
      }

      if (status === 0xff) {
        const metaType = bytes[pos++];
        const metaLen = readVarLen();
        const data = bytes.subarray(pos, pos + metaLen);
        pos += metaLen;
        metas.push({ tick, type: metaType, data });
      } else if (status === 0xf0 || status === 0xf7) {
        const syxLen = readVarLen();
        pos += syxLen;
      } else {
        const cmd = status & 0xf0;
        const ch = status & 0x0f;
        rawTrack.channels.add(ch);
        if (cmd === 0xc0) {
          const program = bytes[pos++];
          rawTrack.programs.push(program);
        } else if (cmd === 0xd0) {
          pos++;
        } else if (cmd === 0x80 || cmd === 0x90 || cmd === 0xa0 || cmd === 0xb0 || cmd === 0xe0) {
          const d1 = bytes[pos++];
          const d2 = bytes[pos++];
          if (cmd === 0x90 && d2 > 0) {
            const key = `${ch}:${d1}`;
            const queue = activeNotes.get(key) ?? [];
            queue.push({
              trackIndex: t,
              channel: ch,
              pitch: d1,
              velocity: d2,
              startTick: tick,
              endTick: tick,
            });
            activeNotes.set(key, queue);
          } else if (cmd === 0x80 || (cmd === 0x90 && d2 === 0)) {
            const key = `${ch}:${d1}`;
            const queue = activeNotes.get(key);
            if (queue && queue.length > 0) {
              const note = queue.shift()!;
              note.endTick = Math.max(tick, note.startTick + Math.round(tpqn * 0.1));
              rawTrack.notes.push(note);
            }
          }
        }
      }
    }

    // Close any lingering unclosed notes cleanly at maxTick
    for (const queue of activeNotes.values()) {
      for (const note of queue) {
        note.endTick = Math.max(rawTrack.maxTick, note.startTick + tpqn);
        rawTrack.notes.push(note);
      }
    }

    for (const m of metas) {
      if (m.type === 0x03) {
        const txt = decodeText(m.data).trim();
        if (txt) {
          rawTrack.name = txt;
          if (t === 0 && rawTrack.notes.length === 0) songTitleFromMeta = txt;
        }
      } else if (m.type === 0x51 && m.data.length === 3) {
        const us = (m.data[0] << 16) | (m.data[1] << 8) | m.data[2];
        allTempos.push({ tick: m.tick, usPerQuarter: us });
      } else if (m.type === 0x58 && m.data.length >= 2) {
        allTimeSigs.push({ tick: m.tick, numerator: m.data[0], denominator: 1 << m.data[1] });
      } else if (m.type === 0x06) {
        const txt = decodeText(m.data).trim();
        if (txt) allMarkers.push({ tick: m.tick, text: txt });
      } else if (m.type === 0x05) {
        const txt = decodeText(m.data);
        if (txt) {
          rawTrack.lyrics.push({ tick: m.tick, text: txt });
          allEmbeddedLyrics.push({ tick: m.tick, text: txt });
        }
      }
    }

    pos = chunkEnd;
    rawTracks.push(rawTrack);
  }

  // Handle Format 0 (split channels into separate tracks for mixer usability!)
  let workingTracks = rawTracks;
  if (format === 0 && rawTracks.length === 1 && rawTracks[0].channels.size > 1) {
    const src = rawTracks[0];
    const byCh = new Map<number, RawTrack>();
    for (const n of src.notes) {
      let rt = byCh.get(n.channel);
      if (!rt) {
        rt = {
          name: n.channel === 9 ? 'Schlagzeug (Drums)' : `Kanal ${n.channel + 1}`,
          notes: [],
          channels: new Set([n.channel]),
          programs: [],
          lyrics: [],
          markers: [],
          tempos: [],
          timeSigs: [],
          maxTick: src.maxTick,
        };
        byCh.set(n.channel, rt);
      }
      rt.notes.push(n);
    }
    workingTracks = [...byCh.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([, rt]) => rt);
  }

  const tempos = buildTempoMap(allTempos, tpqn);
  const timeSignatures: TimeSignatureEvent[] =
    allTimeSigs.length > 0
      ? allTimeSigs
          .sort((a, b) => a.tick - b.tick)
          .map((ts) => ({
            ...ts,
            time: tickToSeconds(ts.tick, tempos, tpqn),
          }))
      : [{ tick: 0, time: 0, numerator: 4, denominator: 4 }];

  let globalMaxTick = 0;
  let nextNoteId = 0;
  const tracks: MidiTrack[] = [];

  for (const rt of workingTracks) {
    if (rt.maxTick > globalMaxTick) globalMaxTick = rt.maxTick;
    if (rt.notes.length === 0) continue;

    const trackIdx = tracks.length;
    const channel = rt.notes[0].channel;
    const program = rt.programs[0] ?? 0;
    const { category, displayName, color } = classifyTrack(rt.name, channel, program);

    rt.notes.sort((a, b) => a.startTick - b.startTick || a.pitch - b.pitch);
    let minPitch = 127;
    let maxPitch = 0;

    const notes: MidiNote[] = rt.notes.map((n) => {
      if (n.pitch < minPitch) minPitch = n.pitch;
      if (n.pitch > maxPitch) maxPitch = n.pitch;
      if (n.endTick > globalMaxTick) globalMaxTick = n.endTick;
      const startTime = tickToSeconds(n.startTick, tempos, tpqn);
      const endTime = tickToSeconds(n.endTick, tempos, tpqn);
      return {
        id: nextNoteId++,
        trackIndex: trackIdx,
        channel: n.channel,
        pitch: n.pitch,
        velocity: n.velocity,
        startTick: n.startTick,
        endTick: n.endTick,
        startTime,
        endTime,
        duration: Math.max(0.03, endTime - startTime),
      };
    });

    tracks.push({
      index: trackIdx,
      name: rt.name || displayName,
      displayName,
      channel,
      program,
      isDrum: channel === 9 || category === 'drums',
      category,
      notes,
      minPitch,
      maxPitch,
      color,
    });
  }

  const beatsPerBar = timeSignatures[0]?.numerator ?? 4;
  const ticksPerBar = tpqn * beatsPerBar * (4 / (timeSignatures[0]?.denominator ?? 4));
  const totalBars = Math.max(1, Math.ceil(globalMaxTick / ticksPerBar));
  const duration = tickToSeconds(globalMaxTick, tempos, tpqn) + 0.5;

  // Build sections from markers (or 8-bar chunks if MIDI has no markers)
  const sortedMarkers = [...allMarkers].sort((a, b) => a.tick - b.tick);
  const sections: SongSection[] = [];
  if (sortedMarkers.length > 0) {
    for (let i = 0; i < sortedMarkers.length; i++) {
      const m = sortedMarkers[i];
      const nextTick = i + 1 < sortedMarkers.length ? sortedMarkers[i + 1].tick : globalMaxTick;
      const startBar = Math.floor(m.tick / ticksPerBar) + 1;
      const endBar = Math.max(startBar, Math.ceil(nextTick / ticksPerBar));
      sections.push({
        id: `sec-${i}`,
        name: m.text,
        startTick: m.tick,
        endTick: nextTick,
        startTime: tickToSeconds(m.tick, tempos, tpqn),
        endTime: tickToSeconds(nextTick, tempos, tpqn),
        startBar,
        endBar,
      });
    }
  } else {
    const chunkBars = 8;
    for (let bar = 1; bar <= totalBars; bar += chunkBars) {
      const endBar = Math.min(totalBars, bar + chunkBars - 1);
      const sTick = (bar - 1) * ticksPerBar;
      const eTick = Math.min(globalMaxTick, endBar * ticksPerBar);
      sections.push({
        id: `sec-${bar}`,
        name: `Takte ${bar}–${endBar}`,
        startTick: sTick,
        endTick: eTick,
        startTime: tickToSeconds(sTick, tempos, tpqn),
        endTime: tickToSeconds(eTick, tempos, tpqn),
        startBar: bar,
        endBar,
      });
    }
  }

  const defaultVocalTrackIndex = detectVocalTrackIndex(tracks);
  const defaultGuitarTrackIndex = detectGuitarTrackIndex(tracks, defaultVocalTrackIndex);
  const defaultBassTrackIndex = detectBassTrackIndex(tracks, defaultVocalTrackIndex);
  const vocalTrack = tracks[defaultVocalTrackIndex];

  // Attach embedded MIDI lyrics (if present in user-imported MIDI files)
  const lyricLines: LyricLine[] = [];
  if (allEmbeddedLyrics.length > 0 && vocalTrack) {
    const sortedLyrics = [...allEmbeddedLyrics].sort((a, b) => a.tick - b.tick);
    let currentLineTokens: LyricLine['tokens'] = [];
    let lineStart = 0;

    const flushLine = () => {
      if (currentLineTokens.length === 0) return;
      const text = currentLineTokens.map((t) => t.text).join('').replace(/\s+/g, ' ').trim();
      if (text) {
        lyricLines.push({
          id: `emb-${lyricLines.length}`,
          startTime: lineStart,
          endTime: currentLineTokens[currentLineTokens.length - 1].endTime,
          text,
          tokens: currentLineTokens,
        });
      }
      currentLineTokens = [];
    };

    for (let i = 0; i < sortedLyrics.length; i++) {
      const ev = sortedLyrics[i];
      const tSec = tickToSeconds(ev.tick, tempos, tpqn);
      const nextSec =
        i + 1 < sortedLyrics.length
          ? tickToSeconds(sortedLyrics[i + 1].tick, tempos, tpqn)
          : tSec + 0.6;
      const raw = ev.text;
      const startsNewLine = raw.startsWith('\n') || raw.startsWith('\r') || raw.startsWith('/') || raw.startsWith('\\');
      const cleaned = raw.replace(/^[\r\n/\\]+/, '');
      if (startsNewLine && currentLineTokens.length > 0) {
        flushLine();
      }
      if (!cleaned.trim()) continue;
      if (currentLineTokens.length === 0) lineStart = tSec;

      // Match closest vocal note
      let nearestNote: MidiNote | undefined;
      let bestDist = 0.15;
      for (const n of vocalTrack.notes) {
        const d = Math.abs(n.startTime - tSec);
        if (d < bestDist) {
          bestDist = d;
          nearestNote = n;
        }
      }
      if (nearestNote && !nearestNote.lyric) {
        nearestNote.lyric = cleaned.trim();
      }
      currentLineTokens.push({
        text: cleaned,
        startTime: tSec,
        endTime: Math.max(tSec + 0.15, Math.min(nextSec, tSec + 1.5)),
        noteId: nearestNote?.id,
      });
      if (currentLineTokens.length >= 12 || cleaned.endsWith('\n')) {
        flushLine();
      }
    }
    flushLine();
  }

  return {
    id: options.id,
    title: options.title || songTitleFromMeta || 'Unbenanntes Lied',
    artist: options.artist,
    keyLabel: options.keyLabel,
    isBuiltIn: options.isBuiltIn,
    ticksPerQuarter: tpqn,
    duration,
    totalBars,
    initialBpm: Math.round(tempos[0]?.bpm ?? 120),
    timeSignatures,
    tempos,
    tracks,
    defaultVocalTrackIndex,
    defaultGuitarTrackIndex,
    defaultBassTrackIndex,
    sections,
    chords: [],
    lyricLines,
    vocalMinPitch: vocalTrack ? vocalTrack.minPitch : 60,
    vocalMaxPitch: vocalTrack ? vocalTrack.maxPitch : 76,
  };
}

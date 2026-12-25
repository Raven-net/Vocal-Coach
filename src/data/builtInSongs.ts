import type { ParsedSong } from '../types/music';
import { enrichCalifornication } from './californication';
import { enrichUnderneathTheTree } from './underneathTheTree';

export interface BuiltInSongEntry {
  id: string;
  title: string;
  artist: string;
  keyLabel: string;
  midiUrl: string;
  enrich: (song: ParsedSong) => ParsedSong;
}

export const BUILT_IN_SONGS: BuiltInSongEntry[] = [
  {
    id: 'underneath-the-tree-c-dur',
    title: 'Underneath the Tree',
    artist: 'Kelly Clarkson',
    keyLabel: 'C-Dur • 160 BPM',
    midiUrl: './songs/Underneath_the_Tree_C_Dur_Band.mid',
    enrich: enrichUnderneathTheTree,
  },
  {
    id: 'californication-am',
    title: 'Californication',
    artist: 'Red Hot Chili Peppers',
    keyLabel: 'a-Moll • 96 BPM',
    midiUrl: './songs/Californication_Band.mid',
    enrich: enrichCalifornication,
  },
];

export const DEFAULT_BUILTIN_SONG_ID = BUILT_IN_SONGS[0].id;

export function findBuiltInSong(id: string): BuiltInSongEntry | undefined {
  return BUILT_IN_SONGS.find((s) => s.id === id);
}

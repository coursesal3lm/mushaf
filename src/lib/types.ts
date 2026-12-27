export type MistakeType = 'h' | 'n' | 'j' | 'g';

export interface WordRef {
  s: number;
  a: number;
  w: number;
}

export interface MistakeEntry {
  s?: number;
  a?: number;
  w?: number;
  words?: WordRef[];
  t: MistakeType;
}

export type JumpKind = 'surah' | 'juz' | 'page';

export interface MushafData {
  v: number;
  bismillah: string;
  surahs: string[][];
  surahAr: string[];
  pageJuz: number[];
  rubAyahs: string[];
  breaks: Record<string, number[]>;
}

export interface SurahInfo {
  name: string;
  ayahs: number;
}

export interface PageLineData {
  lines: [number, number][][];
}

declare global {
  interface Window {
    __MUSHAF_DATA__?: MushafData;
    SURAHS?: SurahInfo[];
    getPageData?: () => PageLineData[];
    buildPageOfAyahIndex?: () => Record<string, number>;
    juzStart?: (n: number) => { surah: number; ayah: number } | null;
    toArabicNumerals?: (v: string | number) => string;
    esc?: (v: string) => string;
  }
}

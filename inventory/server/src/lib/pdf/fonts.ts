import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

/** Inter for Latin, Noto Sans Bengali for Bangla names (trd.md §5.7). WOFF files from @fontsource. */
export const FONTS = {
  regular: require.resolve('@fontsource/inter/files/inter-latin-400-normal.woff'),
  semibold: require.resolve('@fontsource/inter/files/inter-latin-600-normal.woff'),
  bengali: require.resolve('@fontsource/noto-sans-bengali/files/noto-sans-bengali-bengali-400-normal.woff'),
  bengaliSemibold: require.resolve('@fontsource/noto-sans-bengali/files/noto-sans-bengali-bengali-600-normal.woff'),
} as const;

const BENGALI = /[\u0980-\u09FF]/u;
export const hasBengali = (text: string): boolean => BENGALI.test(text);

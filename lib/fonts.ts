import { Inter, Plus_Jakarta_Sans } from 'next/font/google';

export const fontDisplay = Plus_Jakarta_Sans({
  subsets: ['latin', 'latin-ext'],
  weight: ['600', '700', '800'],
  display: 'swap',
  adjustFontFallback: true,
  variable: '--font-display-face',
  fallback: ['-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'sans-serif'],
  preload: true,
});

export const fontText = Inter({
  subsets: ['latin', 'latin-ext'],
  weight: ['400', '500', '600', '700', '800'],
  display: 'swap',
  adjustFontFallback: true,
  variable: '--font-text-face',
  fallback: ['-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
  preload: true,
});

export const fontVariableClassName = `${fontDisplay.variable} ${fontText.variable}`;

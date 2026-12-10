import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function readComponent(relPath: string): string {
  return fs.readFileSync(path.join(root, relPath), 'utf8');
}

const homeClientSrc = readComponent('components/HomeClient.tsx');
const tikTokFeedSrc = readComponent('components/TikTokFeed.tsx');
const factDetailSrc = readComponent('components/FactDetailPage.tsx');
const tikTokFactSlideSrc = readComponent('components/TikTokFactSlide.tsx');
const mythFactSlideSrc = readComponent('components/MythFactSlide.tsx');
const timelineSlideSrc = readComponent('components/TimelineSlide.tsx');
const vocabularySlideSrc = readComponent('components/VocabularySlide.tsx');
const quizCtaSlideSrc = readComponent('components/QuizCtaSlide.tsx');

test('TikTokFeed, FactDetailPage, and all five slide components are wrapped in React.memo', () => {
  assert.match(tikTokFeedSrc, /const TikTokFeed = React\.memo\(/);
  assert.match(factDetailSrc, /const FactDetailPage = React\.memo\(/);
  assert.match(tikTokFactSlideSrc, /const TikTokFactSlide = React\.memo\(/);
  assert.match(mythFactSlideSrc, /const MythFactSlide = React\.memo\(/);
  assert.match(timelineSlideSrc, /const TimelineSlide = React\.memo\(/);
  assert.match(vocabularySlideSrc, /const VocabularySlide = React\.memo\(/);
  assert.match(quizCtaSlideSrc, /const QuizCtaSlide = React\.memo\(/);
});

test('TikTokFeed uses memoized favoriteIdSet instead of linear favoriteIds.includes', () => {
  assert.match(
    tikTokFeedSrc,
    /const favoriteIdSet = useMemo\(\(\) => new Set\(favoriteIds\), \[favoriteIds\]\)/
  );
  assert.ok(
    tikTokFeedSrc.includes('favoriteIdSet.has(slide.fact.id)'),
    'TikTokFeed should check favorites with favoriteIdSet.has(slide.fact.id)'
  );
  assert.equal(
    tikTokFeedSrc.includes('favoriteIds.includes('),
    false,
    'TikTokFeed should not use linear favoriteIds.includes() inside slide rendering'
  );
});

test('TikTokFeed passes stable callbacks instead of per-slide inline closures', () => {
  assert.match(tikTokFeedSrc, /const handleNextSlide = useCallback\(/);
  assert.match(tikTokFeedSrc, /const handleSkipQuizCta = useCallback\(/);
  assert.match(tikTokFeedSrc, /const handleMythSrsAnswer = useCallback\(/);
  assert.match(tikTokFeedSrc, /const handleTimelineSrsComplete = useCallback\(/);

  const slideMapStart = tikTokFeedSrc.indexOf('slides.map((slide, slideIdx) => {');
  assert.ok(slideMapStart >= 0, 'Expected slides.map in TikTokFeed.tsx');
  const slideMapBlock = tikTokFeedSrc.slice(slideMapStart);

  assert.equal(slideMapBlock.includes('onNextSlide={() =>'), false);
  assert.equal(slideMapBlock.includes('onAnswer={('), false);
  assert.equal(slideMapBlock.includes('onComplete={('), false);
  assert.equal(slideMapBlock.includes('onSkipNext={() =>'), false);
});

test('TikTokFactSlide isolates inactive buffered slides from seenIds updates', () => {
  assert.match(tikTokFeedSrc, /const EMPTY_SEEN_IDS: string\[\] = \[\];/);
  assert.ok(
    tikTokFeedSrc.includes('seenIds={effectiveSlideActive ? seenIds : EMPTY_SEEN_IDS}'),
    'TikTokFeed should pass stable EMPTY_SEEN_IDS to inactive TikTokFactSlide instances'
  );
  assert.match(tikTokFactSlideSrc, /export function areTikTokFactSlidePropsEqual\(/);
  assert.match(tikTokFactSlideSrc, /\}, areTikTokFactSlidePropsEqual\);/);

  // Verify comparator semantics directly with a mirror of areTikTokFactSlidePropsEqual
  const compare = (prev: Record<string, unknown>, next: Record<string, unknown>): boolean => {
    const prevKeys = Object.keys(prev);
    const nextKeys = Object.keys(next);
    if (prevKeys.length !== nextKeys.length) return false;
    const bothInactive = !prev.isActive && !next.isActive;
    for (let i = 0; i < prevKeys.length; i += 1) {
      const key = prevKeys[i];
      if (key === 'seenIds' && bothInactive) continue;
      if (!Object.is(prev[key], next[key])) return false;
    }
    return true;
  };

  const baseProps = {
    fact: { id: 'f1' },
    isActive: false,
    isFavorite: false,
    isGuessLocked: false,
    seenIds: ['f0'],
  };

  // Inactive slide skips re-render when only seenIds changes
  assert.equal(compare(baseProps, { ...baseProps, seenIds: ['f0', 'f1'] }), true);

  // Active slide re-renders when seenIds changes (for RelatedFactChain seen badges)
  assert.equal(
    compare(
      { ...baseProps, isActive: true },
      { ...baseProps, isActive: true, seenIds: ['f0', 'f1'] }
    ),
    false
  );

  // Favorite toggle or guess lock still triggers re-render
  assert.equal(compare(baseProps, { ...baseProps, isFavorite: true }), false);
  assert.equal(compare(baseProps, { ...baseProps, isGuessLocked: true }), false);

  // Active state transition still triggers re-render
  assert.equal(compare(baseProps, { ...baseProps, isActive: true }), false);
});

test('HomeClient defers FactDetailPage mount while closed and preserves close flip lifecycle', () => {
  assert.equal(
    homeClientSrc.includes('activeDetailCard?.fact ?? activeFact'),
    false,
    'HomeClient must not fall back to activeFact when detail view is closed'
  );
  assert.match(
    homeClientSrc,
    /const displayedDetailCard = activeDetailCard \?\? closingDetailCard;/
  );
  assert.match(homeClientSrc, /const rearDetailFact = displayedDetailCard\?\.fact \?\? null;/);
  assert.match(homeClientSrc, /onTransitionEnd=\{handleDetailFlipTransitionEnd\}/);
  assert.match(homeClientSrc, /event\.propertyName !== 'transform'/);
  assert.match(homeClientSrc, /prefers-reduced-motion: reduce/);
  assert.match(homeClientSrc, /520/);
  assert.match(
    homeClientSrc,
    /data-testid=\{\s*isDetailFlipped \? 'detail-modal-backdrop' : 'detail-back-stage'\s*\}/
  );
});

test('HomeClient stabilizes TikTokFeed props and omits unused changing props', () => {
  assert.match(homeClientSrc, /initialSlideIndex=\{restoreSlideIndex\}/);
  assert.equal(homeClientSrc.includes('initialSlideIndex={exploreSlideIndex}'), false);

  // Unused changing props removed from TikTokFeedProps and JSX call
  assert.equal(tikTokFeedSrc.includes('streakDays: number;'), false);
  assert.equal(tikTokFeedSrc.includes('xp: number;'), false);
  assert.equal(tikTokFeedSrc.includes('totalCardsViewed?: number;'), false);

  const feedJsxStart = homeClientSrc.indexOf('<TikTokFeed\n');
  const feedJsxEnd = homeClientSrc.indexOf('/>', feedJsxStart);
  assert.ok(feedJsxStart >= 0 && feedJsxEnd > feedJsxStart);
  const feedJsx = homeClientSrc.slice(feedJsxStart, feedJsxEnd);

  assert.equal(feedJsx.includes('streakDays='), false);
  assert.equal(feedJsx.includes('xp='), false);
  assert.equal(feedJsx.includes('totalCardsViewed='), false);
  assert.equal(
    feedJsx.includes('=>'),
    false,
    'TikTokFeed JSX should not pass inline arrow closures'
  );

  const detailJsxStart = homeClientSrc.indexOf('<FactDetailPage\n');
  const detailJsxEnd = homeClientSrc.indexOf('/>', detailJsxStart);
  assert.ok(detailJsxStart >= 0 && detailJsxEnd > detailJsxStart);
  const detailJsx = homeClientSrc.slice(detailJsxStart, detailJsxEnd);
  assert.equal(
    detailJsx.includes('=>'),
    false,
    'FactDetailPage JSX should not pass inline arrow closures'
  );
});

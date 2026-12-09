import { defineConfig } from 'eslint/config';
import js from '@eslint/js';
import tseslint from 'typescript-eslint';

const cikTokenPlugin = {
  rules: {
    'no-raw-palette': {
      meta: {
        type: 'problem',
        docs: {
          description:
            'Ban bg-white, text-slate-*, dark:text-*, and raw hex outside token definitions.',
        },
        schema: [],
        messages: {
          banned:
            'Use semantic cik tokens. bg-white, text-slate-*, dark:text-*, and raw hex are not allowed in components.',
        },
      },
      create(context) {
        const banned =
          /(?:^|[\s"'`])(?:bg-white\b|text-slate-|dark:text-)|#(?:[0-9A-Fa-f]{8}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{3,4})\b/;
        const check = (raw, node) => {
          if (typeof raw !== 'string' || raw.length === 0) return;
          if (banned.test(raw)) context.report({ node, messageId: 'banned' });
        };
        return {
          Literal(node) {
            if (typeof node.value === 'string') check(node.value, node);
          },
          TemplateElement(node) {
            check(node.value.raw, node);
          },
        };
      },
    },
    /**
     * Prevents new hardcoded tr/en UI copy ternaries in components/ and app/.
     * Legitimate non-copy helpers (BCP-47 locale tags like 'tr-TR'/'en-US',
     * ISO country codes like 'TR'/'US', Language narrowing 'tr'/'en', and
     * URL path slugs starting with '/') are automatically exempted.
     * For any other non-copy formatting/routing helper, use a narrow inline
     * exception with a reason:
     *   // eslint-disable-next-line cik/no-bilingual-ternary -- routing/formatting helper
     */
    'no-bilingual-ternary': {
      meta: {
        type: 'problem',
        docs: {
          description:
            'Disallow hardcoded tr/en bilingual comparisons in UI components; use UiStrings from i18n/locales/*.json instead.',
        },
        schema: [],
        messages: {
          banned:
            'Do not hardcode tr/en bilingual ternaries in UI components. Add keys to i18n/locales/*.json and read from UiStrings.',
        },
      },
      create(context) {
        const BILINGUAL_FLAG_RE = /^is(?:Tr|En|Turkish|English)$/;
        const BCP47_OR_LANG_RE = /^[a-z]{2}(?:-[A-Z]{2})?$/;
        const COUNTRY_CODE_RE = /^[A-Z]{2}$/;

        const isTrEnLiteral = (node) =>
          node && node.type === 'Literal' && (node.value === 'tr' || node.value === 'en');

        const unwrapUnaryNot = (node) => {
          let cur = node;
          while (cur && cur.type === 'UnaryExpression' && cur.operator === '!') {
            cur = cur.argument;
          }
          return cur;
        };

        const isTrEnComparison = (node) => {
          const expr = unwrapUnaryNot(node);
          if (!expr) return false;
          if (
            expr.type === 'BinaryExpression' &&
            (expr.operator === '===' ||
              expr.operator === '!==' ||
              expr.operator === '==' ||
              expr.operator === '!=')
          ) {
            return isTrEnLiteral(expr.left) || isTrEnLiteral(expr.right);
          }
          return false;
        };

        const isBilingualFlag = (node) => {
          const expr = unwrapUnaryNot(node);
          return Boolean(expr && expr.type === 'Identifier' && BILINGUAL_FLAG_RE.test(expr.name));
        };

        const isNonCopyLiteral = (node) => {
          if (!node) return false;
          if (node.type === 'Identifier' && node.name === 'undefined') return true;
          if (node.type === 'ConditionalExpression') {
            return isNonCopyLiteral(node.consequent) && isNonCopyLiteral(node.alternate);
          }
          if (node.type !== 'Literal') return false;
          if (typeof node.value === 'number' || typeof node.value === 'boolean' || node.value === null) {
            return true;
          }
          if (typeof node.value !== 'string') return false;
          const v = node.value;
          return (
            BCP47_OR_LANG_RE.test(v) ||
            COUNTRY_CODE_RE.test(v) ||
            v.startsWith('/')
          );
        };

        return {
          ConditionalExpression(node) {
            if (!isTrEnComparison(node.test) && !isBilingualFlag(node.test)) return;
            if (isNonCopyLiteral(node.consequent) && isNonCopyLiteral(node.alternate)) return;
            context.report({ node, messageId: 'banned' });
          },
          VariableDeclarator(node) {
            if (
              node.id &&
              node.id.type === 'Identifier' &&
              BILINGUAL_FLAG_RE.test(node.id.name) &&
              node.init &&
              isTrEnComparison(node.init)
            ) {
              context.report({ node, messageId: 'banned' });
            }
          },
        };
      },
    },
  },
};

/**
 * Legacy files still containing hardcoded tr/en UI ternaries.
 * Remove files from this list as they are migrated to i18n/locales/*.json.
 * New files in components/ and app/ are automatically checked by cik/no-bilingual-ternary.
 */
const LEGACY_BILINGUAL_FILES = [
  'app/about/page.tsx',
  'app/api/ai/generate-card/route.ts',
  'app/api/auth/request-otp/route.ts',
  'app/api/auth/verify-otp/route.ts',
  'app/api/contact/route.ts',
  'app/api/cron/weekly-digest/route.ts',
  'app/api/og/daily/route.tsx',
  'app/api/og/duel/route.tsx',
  'app/api/og/learn/[pair]/[slug]/route.tsx',
  'app/challenge/[code]/page.tsx',
  'app/collections/[slug]/page.tsx',
  'app/contact/page.tsx',
  'app/learn/[pair]/[wordSlug]/page.tsx',
  'app/privacy/page.tsx',
  'app/terms/page.tsx',
  'components/AdSlot.tsx',
  'components/CategoryArchiveView.tsx',
  'components/ChallengeArenaClient.tsx',
  'components/ClilWordDrawer.tsx',
  'components/ContactInteractiveSection.tsx',
  'components/CookieBanner.tsx',
  'components/DailyGuessCard.tsx',
  'components/DailySprintLanding.tsx',
  'components/DailyTripleGame.tsx',
  'components/DesktopFeedSideRail.tsx',
  'components/DesktopLeftNav.tsx',
  'components/DiplomaProfileModal.tsx',
  'components/DuelInviteLanding.tsx',
  'components/ErrorFallbackView.tsx',
  'components/FactDetailPage.tsx',
  'components/FactDetailPageContent.tsx',
  'components/FriendLeaguePanel.tsx',
  'components/GiphyReactionPicker.tsx',
  'components/GuessWidget.tsx',
  'components/HomeClient.tsx',
  'components/HomeScreen.tsx',
  'components/LeaderboardModal.tsx',
  'components/LearnWordCardInteractive.tsx',
  'components/MediaMotionToggle.tsx',
  'components/MemoryQuizCard.tsx',
  'components/MiniOnboardingHint.tsx',
  'components/MythFactSlide.tsx',
  'components/NativeAdSlide.tsx',
  'components/NotFoundView.tsx',
  'components/NotificationsBell.tsx',
  'components/NotificationsSheet.tsx',
  'components/OfflineManager.tsx',
  'components/PoweredByGiphyBadge.tsx',
  'components/PrivacyPolicyView.tsx',
  'components/PwaInstallGuideModal.tsx',
  'components/QuizHubModal.tsx',
  'components/ShareResultModal.tsx',
  'components/SingleFactView.tsx',
  'components/SiteTrustFooter.tsx',
  'components/StickyAdBanner.tsx',
  'components/StoryShareModal.tsx',
  'components/TikTokFactSlide.tsx',
  'components/TikTokFeed.tsx',
  'components/TimelineSlide.tsx',
  'components/TopicRadarChart.tsx',
  'components/TrustPageShell.tsx',
  'components/VocabularySlide.tsx',
  'components/WelcomeExploreModal.tsx',
  'components/onboarding/ConsentStrip.tsx',
  'components/profile/ProfileHeader.tsx',
  'components/profile/ProfileTabs.tsx',
  'components/profile/SavedList.tsx',
  'components/stories/ScrollyStoryPlayer.tsx',
  'components/stories/StudioProUpgradeModal.tsx',
];

/**
 * Legacy screens still carry the pre-Çıkartma palette. W1–W9 own those files.
 * The ban applies to every other file under components/, including components/cikartma.
 */
const LEGACY_PALETTE_FILES = [
  'components/LazyAuthPrompt.tsx',
  'components/LeaderboardModal.tsx',
  'components/MemoryQuizCard.tsx',
  'components/ContactInteractiveSection.tsx',
  'components/CookieBanner.tsx',
  'components/DailySprintLanding.tsx',
  'components/DesktopFeedSideRail.tsx',
  'components/DiplomaProfileModal.tsx',
  'components/DuelInviteLanding.tsx',
  'components/DuelModal.tsx',
  'components/FloatingBackground.tsx',
  'components/FullBleedReelsCanvas.tsx',
  'components/GiphyReactionPicker.tsx',
  'components/GuessWidget.tsx',
  'components/HomeClient.tsx',
  'components/BrandLogo.tsx',
  'components/CategoryMotionArt.tsx',
  'components/QuizHubModal.tsx',
  'components/ShareResultModal.tsx',
  'components/StickyAdBanner.tsx',
  'components/StoryShareModal.tsx',
  'components/TikTokFactSlide.tsx',
  'components/TikTokFeed.tsx',
  'components/TopicRadarChart.tsx',
  'components/NativeAdSlide.tsx',
  'components/NotificationsBell.tsx',
  'components/PoweredByGiphyBadge.tsx',
  'components/ProfileHeaderTools.tsx',
  'components/PwaInstallGuideModal.tsx',
  'components/QuizCtaSlide.tsx',
];

export default defineConfig(
  {
    ignores: ['.next/**', 'node_modules/**', 'out/**', 'public/sw.js'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.mjs', '**/*.js'],
    languageOptions: {
      globals: {
        AbortController: 'readonly',
        AbortSignal: 'readonly',
        Buffer: 'readonly',
        URL: 'readonly',
        URLSearchParams: 'readonly',
        clearTimeout: 'readonly',
        console: 'readonly',
        fetch: 'readonly',
        process: 'readonly',
        setTimeout: 'readonly',
      },
    },
  },
  {
    files: ['scripts/**/*.{cjs,mjs,js}'],
    languageOptions: {
      globals: {
        require: 'readonly',
        module: 'readonly',
        __dirname: 'readonly',
        __filename: 'readonly',
        process: 'readonly',
        console: 'readonly',
        localStorage: 'readonly',
        window: 'readonly',
        document: 'readonly',
        fetch: 'readonly',
        URL: 'readonly',
        URLSearchParams: 'readonly',
        Buffer: 'readonly',
        AbortController: 'readonly',
        AbortSignal: 'readonly',
        setTimeout: 'readonly',
        clearTimeout: 'readonly',
      },
    },
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
    },
  },
  {
    files: ['**/*.cjs'],
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
    },
  },
  {
    files: ['components/**/*.{ts,tsx}'],
    ignores: LEGACY_PALETTE_FILES,
    plugins: { cik: cikTokenPlugin },
    rules: {
      'cik/no-raw-palette': 'error',
    },
  },
  {
    files: ['components/**/*.{ts,tsx}', 'app/**/*.{ts,tsx}'],
    ignores: LEGACY_BILINGUAL_FILES.map((filePath) =>
      filePath.replace(/([\\[\]])/g, '\\$1')
    ),
    plugins: { cik: cikTokenPlugin },
    rules: {
      'cik/no-bilingual-ternary': 'error',
    },
  },
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': [
        'warn',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      'no-empty': ['error', { allowEmptyCatch: false }],
    },
  },
  {
    files: ['app/api/**/*.{ts,tsx}', 'lib/**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      'no-empty': ['error', { allowEmptyCatch: false }],
    },
  }
);

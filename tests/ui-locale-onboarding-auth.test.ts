import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const LOCALES = ['tr', 'en', 'es', 'de', 'fr', 'it', 'pt', 'ja', 'ko', 'ar', 'ru', 'zh'] as const;

const REQUIRED_NEW_KEYS = [
  'privacyPolicyLabel',
  'privacyShortLabel',
  'cookieNoticeAria',
  'welcomeValueProp',
  'welcomeTitle',
  'welcomeCta',
  'welcomeTagline',
  'welcomeNicknameLabel',
  'welcomeRollBtn',
  'welcomeContinuingAs',
  'welcomeLeaveBlankFor',
  'welcomeDismissAria',
  'authReasonQuiz',
  'authReasonSave',
  'authReasonLeaderboard',
  'authReasonDefault',
  'authNudgeQuiz',
  'authNudgeSave',
  'authNudgeLeaderboard',
  'authNudgeDefault',
  'authNudgeConnect',
  'authNudgeNotNow',
  'authModalTitleEmail',
  'authModalTitleCode',
  'authModalTitleMerge',
  'authModalSubtitleCode',
  'authModalSubtitleMerge',
  'authModalXpHint',
  'authModalCloseAria',
  'authEmailLabel',
  'authEmailPlaceholder',
  'authSendCodeBtn',
  'authSendingBtn',
  'authNoPasswordNote',
  'authDevCodeLabel',
  'authDevCodeFill',
  'authCodeLabel',
  'authChangeEmailBtn',
  'authVerifyBtn',
  'authVerifyingBtn',
  'authResendIn',
  'authDidntReceiveCode',
  'authResendBtn',
  'authExistingAccountTitle',
  'authGuestDeviceTitle',
  'authDayStreakUnit',
  'authSavedLikedUnit',
  'authSavedCountUnit',
  'authKeepExistingBtn',
  'authMergeBothBtn',
  'authErrInvalidEmail',
  'authErrDisposableEmail',
  'authErrCooldown',
  'authErrCooldownMoment',
  'authErrCooldownSeconds',
  'authErrInvalidCode',
  'authErrCodeLength',
  'authErrCodeExpired',
  'authErrTooManyAttempts',
  'authErrMailUnavailable',
  'authErrNetwork',
  'authErrVerificationFailed',
  'otpEmailSubject',
  'otpEmailPreheader',
  'otpEmailHeadline',
  'otpEmailIntro',
  'otpEmailCodeLabel',
  'otpEmailPlainCodeLine',
  'otpEmailValidityNote',
  'otpEmailIgnoreNote',
  'otpEmailContactLabel',
] as const;

test('all 12 locale JSON files contain every onboarding, privacy, welcome, auth, and OTP email key', () => {
  const enDict = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'i18n/locales/en.json'), 'utf8')
  ) as Record<string, string>;
  const enKeys = Object.keys(enDict);

  for (const lang of LOCALES) {
    const dict = JSON.parse(
      fs.readFileSync(path.join(ROOT, `i18n/locales/${lang}.json`), 'utf8')
    ) as Record<string, string>;

    for (const key of enKeys) {
      assert.equal(typeof dict[key], 'string', `${lang}.json missing key "${key}"`);
      assert.ok(dict[key].trim().length > 0, `${lang}.json has empty value for "${key}"`);
    }

    for (const key of REQUIRED_NEW_KEYS) {
      assert.ok(key in dict, `${lang}.json missing required key "${key}"`);
    }

    if (lang !== 'en') {
      assert.notEqual(
        dict.onboardingStep1Title,
        enDict.onboardingStep1Title,
        `${lang}.json onboardingStep1Title should be localized`
      );
      assert.notEqual(
        dict.welcomeTitle,
        enDict.welcomeTitle,
        `${lang}.json welcomeTitle should be localized`
      );
      assert.notEqual(
        dict.authModalTitleEmail,
        enDict.authModalTitleEmail,
        `${lang}.json authModalTitleEmail should be localized`
      );
      assert.notEqual(
        dict.otpEmailSubject,
        enDict.otpEmailSubject,
        `${lang}.json otpEmailSubject should be localized`
      );
    }
  }
});

test('onboarding, consent, cookie, welcome, and auth components do not read legacy translations[lang]', () => {
  const migratedFiles = [
    'components/MiniOnboardingHint.tsx',
    'components/onboarding/OnboardingFlow.tsx',
    'components/onboarding/SliderDemo.tsx',
    'components/onboarding/ConsentStrip.tsx',
    'components/onboarding/CategoryPick.tsx',
    'components/CookieBanner.tsx',
    'components/WelcomeExploreModal.tsx',
    'components/LazyAuthPrompt.tsx',
  ];

  for (const relPath of migratedFiles) {
    const src = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
    assert.ok(
      !src.includes('translations['),
      `${relPath} must not read legacy translations[lang]`
    );
    assert.ok(
      src.includes('useUiLocale'),
      `${relPath} must consume useUiLocale`
    );
  }
});

test('RTL and privacy link requirements are wired in OnboardingFlow, SliderDemo, ConsentStrip, and CookieBanner', () => {
  const flowSrc = fs.readFileSync(
    path.join(ROOT, 'components/onboarding/OnboardingFlow.tsx'),
    'utf8'
  );
  assert.ok(flowSrc.includes('lang={uiLang}'), 'OnboardingFlow should set lang={uiLang}');
  assert.ok(flowSrc.includes('dir={dir}'), 'OnboardingFlow should set dir={dir}');

  const sliderSrc = fs.readFileSync(
    path.join(ROOT, 'components/onboarding/SliderDemo.tsx'),
    'utf8'
  );
  assert.ok(sliderSrc.includes("isRtl ? 'origin-right' : 'origin-left'"));
  assert.ok(sliderSrc.includes('isRtl ? travel - ratio * travel : ratio * travel'));
  assert.ok(sliderSrc.includes('isRtl ? -10 : 10'));

  const consentSrc = fs.readFileSync(
    path.join(ROOT, 'components/onboarding/ConsentStrip.tsx'),
    'utf8'
  );
  assert.ok(consentSrc.includes('/privacy?lang=${encodeURIComponent(uiLang)}'));

  const bannerSrc = fs.readFileSync(path.join(ROOT, 'components/CookieBanner.tsx'), 'utf8');
  assert.ok(bannerSrc.includes('/privacy?lang=${encodeURIComponent(uiLang)}'));
});

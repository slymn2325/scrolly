import { getCategoryMeta } from '@/i18n/translations';
import { getLanguageMeta, type EnabledLanguageCode } from '@/lib/languages';
import { signScopedToken, verifyScopedToken } from '@/lib/requestSecurity';
import type { FactCard } from '@/types/fact';
import type { VocabularyCard } from '@/types/vocabulary';
import { buildFactHref, getFactPrimarySlug } from '@/utils/factsData';
import { PUBLIC_SITE_ORIGIN } from '@/utils/viralShare';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface DigestCopy {
  subject: string;
  preheader: string;
  heading: string;
  intro: string;
  missBadgePrefix: string;
  readBtn: string;
  vocabSectionTitle: string;
  vocabCta: string;
  footerNote: string;
  unsubscribeLabel: string;
  unsubscribeText: string;
}

export interface DigestFactItem {
  fact: FactCard;
  avgAccuracy: number | null;
}

const DIGEST_COPY: Partial<Record<EnabledLanguageCode, DigestCopy>> = {
  tr: {
    subject: 'Scrolly Haftalık Özet: En Çok Yanılınan 5 Gerçek + 1 Dil Kartı',
    preheader: 'Bu hafta topluluğun en çok yanıldığı 5 şaşırtıcı bilgi ve haftanın kelimesi.',
    heading: 'En Çok Yanılınan 5 Gerçek + 1 Dil Kartı',
    intro: 'Geçen hafta Scrolly keşifçilerinin tahminlerinde en çok yanıldığı 5 bilimsel gerçeği ve haftanın dil kartını senin için seçtik.',
    missBadgePrefix: 'Ortalama isabet',
    readBtn: 'Kartı Keşfet →',
    vocabSectionTitle: 'Haftanın Dil Kartı',
    vocabCta: 'Word Lab’da Dinle →',
    footerNote: 'Bu e-postayı Scrolly haftalık özet aboneliğin açık olduğu için aldın.',
    unsubscribeLabel: 'Abonelikten çık',
    unsubscribeText: 'Haftalık özetten tek tıkla çık',
  },
  en: {
    subject: 'Scrolly Weekly Digest: Top 5 Most-Missed Facts + 1 Word Card',
    preheader: 'The 5 surprising facts explorers missed most this week, plus 1 curated word card.',
    heading: 'Top 5 Most-Missed Facts + 1 Word Card',
    intro: 'Here are the 5 primary-source discoveries that surprised the Scrolly community most this week, along with your featured Word Lab card.',
    missBadgePrefix: 'Avg accuracy',
    readBtn: 'Explore Card →',
    vocabSectionTitle: 'Word Card of the Week',
    vocabCta: 'Practice in Word Lab →',
    footerNote: 'You received this weekly digest because weekly digest emails are enabled on your Scrolly profile.',
    unsubscribeLabel: 'Unsubscribe',
    unsubscribeText: 'Unsubscribe from weekly digest',
  },
  es: {
    subject: 'Resumen Semanal de Scrolly: 5 Datos Más Fallados + 1 Tarjeta de Idioma',
    preheader: 'Los 5 descubrimientos más sorprendentes de esta semana y una tarjeta de vocabulario.',
    heading: '5 Datos Más Sorprendentes + 1 Tarjeta de Idioma',
    intro: 'Seleccionamos los 5 datos científicos donde más falló la comunidad esta semana junto a tu tarjeta semanal.',
    missBadgePrefix: 'Precisión media',
    readBtn: 'Explorar →',
    vocabSectionTitle: 'Tarjeta de Idioma de la Semana',
    vocabCta: 'Practicar →',
    footerNote: 'Recibiste este resumen porque activaste el resumen semanal en Scrolly.',
    unsubscribeLabel: 'Cancelar suscripción',
    unsubscribeText: 'Cancelar suscripción al resumen semanal',
  },
  de: {
    subject: 'Scrolly Wochenrückblick: 5 Meistunterschätzte Fakten + 1 Sprachkarte',
    preheader: 'Die 5 überraschendsten Fakten der Woche und deine Sprachkarte.',
    heading: '5 Meistunterschätzte Fakten + 1 Sprachkarte',
    intro: 'Diese 5 geprüften Fakten haben die Scrolly-Community diese Woche am meisten überrascht.',
    missBadgePrefix: 'Ø Trefferquote',
    readBtn: 'Entdecken →',
    vocabSectionTitle: 'Sprachkarte der Woche',
    vocabCta: 'Im Sprachlabor üben →',
    footerNote: 'Du erhältst diese Mail, weil dein wöchentlicher Scrolly-Digest aktiv ist.',
    unsubscribeLabel: 'Abbestellen',
    unsubscribeText: 'Wöchentlichen Digest abbestellen',
  },
};

export function getDigestCopy(lang: EnabledLanguageCode): DigestCopy {
  return DIGEST_COPY[lang] ?? DIGEST_COPY.en!;
}

export function escapeHtml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function stripHeaderBreaks(value: string): string {
  return String(value || '').replace(/[\r\n\0]+/g, ' ').trim();
}

export function encodeDigestUnsubscribeToken(email: string): string {
  const normalized = String(email || '').trim().toLowerCase();
  if (!EMAIL_PATTERN.test(normalized)) {
    throw new Error('Invalid email address for digest unsubscribe token');
  }
  const encoded = Buffer.from(normalized, 'utf8').toString('base64url');
  return signScopedToken('digest_unsubscribe', encoded);
}

export function verifyDigestUnsubscribeToken(token: string | null | undefined): string | null {
  const verifiedPayload = verifyScopedToken('digest_unsubscribe', token);
  if (!verifiedPayload) return null;
  try {
    const decoded = Buffer.from(verifiedPayload, 'base64url').toString('utf8').trim().toLowerCase();
    if (!EMAIL_PATTERN.test(decoded)) return null;
    return decoded;
  } catch {
    return null;
  }
}

export function buildDigestUnsubscribeUrl(
  email: string,
  lang: EnabledLanguageCode = 'en',
  origin: string = PUBLIC_SITE_ORIGIN
): string {
  const token = encodeDigestUnsubscribeToken(email);
  const langParam = lang === 'tr' ? 'tr' : 'en';
  const base = origin.replace(/\/+$/, '');
  return `${base}/api/digest/unsubscribe?token=${encodeURIComponent(token)}&lang=${langParam}`;
}

function resolveFactCopyForLang(fact: FactCard, lang: EnabledLanguageCode) {
  const translated = fact.translations?.[lang];
  const base = lang === 'tr' ? fact.tr : fact.en;
  const title = (translated?.title || base.title || fact.en.title).trim();
  const summary = (translated?.factText || base.factText || fact.en.factText).trim();
  const source = (
    translated?.sourceName ||
    base.sourceName ||
    fact.sourceName ||
    base.sourceHint ||
    'Scrolly'
  ).trim();
  const catMeta = getCategoryMeta(fact.category);
  const catLabel = catMeta.label[lang] ?? catMeta.label.en;
  const slug = getFactPrimarySlug(fact);
  const href = `${PUBLIC_SITE_ORIGIN}${buildFactHref(slug, lang === 'tr' ? 'tr' : 'en')}`;
  return { title, summary, source, emoji: fact.emoji || catMeta.emoji, catLabel, href };
}

export function buildWeeklyDigestEmail(params: {
  lang: EnabledLanguageCode;
  facts: DigestFactItem[];
  vocab: VocabularyCard | null;
  unsubscribeUrl?: string;
}): { subject: string; html: string; text: string } {
  const { lang, facts, vocab, unsubscribeUrl } = params;
  const copy = getDigestCopy(lang);
  const dir = getLanguageMeta(lang)?.dir ?? 'ltr';
  const safeUnsubscribeUrl = unsubscribeUrl ? stripHeaderBreaks(unsubscribeUrl) : '';

  const factHtmlRows = facts
    .map((item, idx) => {
      const f = resolveFactCopyForLang(item.fact, lang);
      const statBadge =
        item.avgAccuracy !== null
          ? `<span style="display:inline-block;margin-left:8px;padding:3px 10px;border-radius:999px;background-color:#FEE2E2;color:#991B1B;font-size:11px;font-weight:700;">${escapeHtml(copy.missBadgePrefix)}: %${item.avgAccuracy}</span>`
          : '';
      return `
        <tr>
          <td style="padding:0 0 14px 0;">
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#F8FAFC;border:1px solid #E2E8F0;border-radius:16px;">
              <tr>
                <td style="padding:16px 18px;">
                  <div style="font-size:11px;font-weight:800;color:#4F46E5;text-transform:uppercase;letter-spacing:0.05em;">
                    #${idx + 1} · ${escapeHtml(f.emoji)} ${escapeHtml(f.catLabel)}
                    ${statBadge}
                  </div>
                  <h2 style="margin:8px 0 6px 0;font-size:17px;font-weight:800;line-height:1.35;color:#0F172A;">
                    ${escapeHtml(f.title)}
                  </h2>
                  <p style="margin:0 0 10px 0;font-size:14px;line-height:1.55;color:#475569;">
                    ${escapeHtml(f.summary)}
                  </p>
                  <div style="font-size:12px;font-weight:700;">
                    <a href="${escapeHtml(f.href)}" style="color:#4F46E5;text-decoration:none;">${escapeHtml(copy.readBtn)}</a>
                    <span style="color:#64748B;"> · ${escapeHtml(f.source)}</span>
                  </div>
                </td>
              </tr>
            </table>
          </td>
        </tr>`;
    })
    .join('\n');

  const vocabTargetUrl =
    lang === 'en'
      ? `${PUBLIC_SITE_ORIGIN}/en/?category=vocabulary`
      : `${PUBLIC_SITE_ORIGIN}/?category=vocabulary`;

  const vocabBlockHtml = vocab
    ? `
      <tr>
        <td style="padding:6px 0 18px 0;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#0F172A;border:1.5px solid #312E81;border-radius:18px;color:#F8FAFC;">
            <tr>
              <td style="padding:20px;">
                <div style="font-size:11px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;color:#818CF8;">
                  🌐 ${escapeHtml(copy.vocabSectionTitle)} · ${escapeHtml((vocab.cefrLevel || 'B2').toUpperCase())}
                </div>
                <div style="margin:8px 0 4px 0;font-size:26px;font-weight:800;color:#F8FAFC;">
                  ${escapeHtml(vocab.word)}
                  <span style="font-size:15px;font-weight:600;color:#A5B4FC;margin-left:8px;">${escapeHtml(vocab.romanization || vocab.phonetic)}</span>
                </div>
                <div style="margin:0 0 8px 0;font-size:16px;font-weight:700;color:#34D399;">
                  ${escapeHtml(lang === 'en' ? vocab.definitionEn : vocab.meaningTr || vocab.definitionEn)}
                </div>
                <p style="margin:0 0 12px 0;font-size:13px;line-height:1.5;color:#CBD5E1;">
                  “${escapeHtml(vocab.exampleEn)}”
                </p>
                <a href="${escapeHtml(vocabTargetUrl)}" style="display:inline-block;padding:10px 18px;border-radius:12px;background-color:#4F46E5;color:#FFFFFF;font-size:12px;font-weight:800;text-decoration:none;">
                  ${escapeHtml(copy.vocabCta)}
                </a>
              </td>
            </tr>
          </table>
        </td>
      </tr>`
    : '';

  const unsubscribeFooterHtml = safeUnsubscribeUrl
    ? ` · <a href="${escapeHtml(safeUnsubscribeUrl)}" style="font-size:12px;font-weight:700;color:#64748B;text-decoration:underline;">${escapeHtml(copy.unsubscribeLabel)}</a>`
    : '';

  const html = `<!DOCTYPE html>
<html lang="${escapeHtml(lang)}" dir="${dir}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${escapeHtml(copy.subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#F8FAFC;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0F172A;">
  <div style="display:none;max-height:0;max-width:0;opacity:0;overflow:hidden;">${escapeHtml(copy.preheader)}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#F8FAFC;">
    <tr>
      <td align="center" style="padding:28px 14px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px;background-color:#FFFFFF;border:1px solid #E2E8F0;border-radius:20px;overflow:hidden;">
          <tr>
            <td style="padding:24px 24px 18px 24px;border-bottom:1px solid #E2E8F0;">
              <div style="font-size:12px;font-weight:800;letter-spacing:0.08em;color:#4F46E5;">SCROLLY WEEKLY DIGEST</div>
              <h1 style="margin:6px 0 8px 0;font-size:22px;font-weight:800;line-height:1.25;color:#0F172A;">${escapeHtml(copy.heading)}</h1>
              <p style="margin:0;font-size:14px;line-height:1.55;color:#475569;">${escapeHtml(copy.intro)}</p>
            </td>
          </tr>
          <tr>
            <td style="padding:20px 24px 8px 24px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                ${factHtmlRows}
                ${vocabBlockHtml}
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 24px 22px 24px;border-top:1px solid #E2E8F0;background-color:#F8FAFC;text-align:center;">
              <p style="margin:0 0 8px 0;font-size:12px;color:#64748B;">${escapeHtml(copy.footerNote)}</p>
              <a href="${escapeHtml(PUBLIC_SITE_ORIGIN)}" style="font-size:12px;font-weight:800;color:#4F46E5;text-decoration:none;">scrolly.live</a>${unsubscribeFooterHtml}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const textLines = [
    copy.heading,
    '',
    copy.intro,
    '',
    ...facts.map((item, idx) => {
      const f = resolveFactCopyForLang(item.fact, lang);
      return `${idx + 1}. ${f.title}\n${f.summary}\n${f.href}`;
    }),
    ...(vocab
      ? [
          '',
          `${copy.vocabSectionTitle}: ${vocab.word} (${vocab.romanization || vocab.phonetic}) — ${
            lang === 'en' ? vocab.definitionEn : vocab.meaningTr || vocab.definitionEn
          }`,
          vocabTargetUrl,
        ]
      : []),
    '',
    copy.footerNote,
    ...(safeUnsubscribeUrl ? [`${copy.unsubscribeText}: ${safeUnsubscribeUrl}`] : []),
  ];

  return {
    subject: copy.subject,
    html,
    text: textLines.join('\n'),
  };
}

import type { Language } from '../i18n/translations.ts';
import type { GuestMergeMode } from '../types/auth.ts';

export function mapOtpError(
  code: string | undefined,
  lang: Language,
  cooldownSec?: number
): string {
  switch (code) {
    case 'invalid_email':
      return lang === 'tr'
        ? 'Lütfen geçerli bir e-posta adresi gir.'
        : 'Please enter a valid email address.';
    case 'disposable_email':
      return lang === 'tr'
        ? 'Geçici/tek kullanımlık e-posta adresleri kabul edilmiyor.'
        : 'Disposable or temporary email domains are not allowed.';
    case 'cooldown':
    case 'rate_limited':
      return lang === 'tr'
        ? `Çok sık deneme yapıldı. ${cooldownSec ? `${cooldownSec} sn` : 'Biraz'} sonra tekrar dene.`
        : `Please wait ${cooldownSec ? `${cooldownSec}s` : 'a moment'} before trying again.`;
    case 'invalid_code':
    case 'code_mismatch':
      return lang === 'tr'
        ? 'Kod hatalı. Lütfen 6 haneli kodu kontrol et.'
        : 'Incorrect code. Please check the 6-digit code and try again.';
    case 'code_expired':
      return lang === 'tr'
        ? 'Bu kodun süresi doldu. Yeni kod isteyebilirsin.'
        : 'This code has expired. Request a fresh one.';
    case 'too_many_attempts':
      return lang === 'tr'
        ? 'Çok fazla hatalı deneme. Yeni bir doğrulama kodu iste.'
        : 'Too many invalid attempts. Please request a new code.';
    case 'mail_unavailable':
    case 'delivery_failed':
      return lang === 'tr'
        ? 'E-posta servisi şu anda yanıt vermiyor. Lütfen biraz sonra tekrar dene.'
        : 'Email delivery is temporarily unavailable. Please try again shortly.';
    case 'merge_failed':
      return lang === 'tr'
        ? 'İlerlemen şu anda birleştirilemedi. Bağlantını kontrol edip tekrar dene.'
        : 'Could not merge your progress right now. Check your connection and try again.';
    case 'unauthenticated':
      return lang === 'tr'
        ? 'Doğrulama oturumun sona erdi. Lütfen kapatıp e-postanı yeniden doğrula.'
        : 'Your verification session expired. Please close and verify your email again.';
    case 'user_not_found':
      return lang === 'tr'
        ? 'Hesabın şu anda bulunamadı. Lütfen biraz sonra tekrar dene.'
        : 'We could not find your account right now. Please try again in a moment.';
    case 'network_error':
      return lang === 'tr'
        ? 'Bağlantı kurulamadı. İnternetini kontrol edip tekrar dene.'
        : 'Could not reach server. Check your connection and try again.';
    case 'verification_failed':
    case undefined:
    default:
      return lang === 'tr'
        ? 'İşlem tamamlanamadı. Bağlantını kontrol edip tekrar dene.'
        : 'Could not complete request. Check your connection and try again.';
  }
}

export function formatAuthLinkToast(
  mode: GuestMergeMode,
  xp: number,
  lang: Language
): string {
  const formattedXp = xp.toLocaleString();
  if (mode === 'keep_existing') {
    return lang === 'tr'
      ? `Hesap bağlandı · Mevcut ilerlemen yüklendi (${formattedXp} XP)`
      : `Account linked · Existing progress loaded (${formattedXp} XP)`;
  }
  return lang === 'tr'
    ? `Hesap bağlandı · ${formattedXp} XP senkronize edildi`
    : `Account linked · ${formattedXp} XP synced`;
}

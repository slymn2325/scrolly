import type { StoryLanguage } from '@/types/story';

export type StudioApiAction = 'generate' | 'publish' | 'delete' | 'subscribers';

export interface FormatStudioApiErrorInput {
  action: StudioApiAction;
  errorCode?: string | null;
  status?: number;
  language: StoryLanguage;
  messageTr?: string;
  messageEn?: string;
}

interface LocalizedMessage {
  tr: string;
  en: string;
}

const ERROR_CODE_MESSAGES: Record<string, LocalizedMessage> = {
  generation_failed: {
    tr: 'Kartlar şu anda oluşturulamadı. Metni biraz kısaltıp tekrar deneyebilir veya “Boş Kart” ile manuel devam edebilirsin.',
    en: 'We could not generate cards right now. Try shortening your input or continue manually with “Blank Card”.',
  },
  invalid_url: {
    tr: 'Girdiğin bağlantı geçerli görünmüyor. https:// ile başlayan herkese açık bir sayfa adresi girip tekrar dene.',
    en: 'That web address does not look valid. Enter a public page URL starting with https:// and try again.',
  },
  unsupported_protocol: {
    tr: 'Yalnızca http:// veya https:// ile başlayan herkese açık web sayfaları desteklenir.',
    en: 'Only public web pages starting with http:// or https:// are supported.',
  },
  credentials_not_allowed: {
    tr: 'Kullanıcı adı veya şifre içeren bağlantılar desteklenmez. Herkese açık bir sayfa adresi gir.',
    en: 'Links containing usernames or passwords are not supported. Use a public page URL instead.',
  },
  port_not_allowed: {
    tr: 'Özel port içeren bağlantılar okunamaz. Standart bir web adresi girip tekrar dene.',
    en: 'Links with custom port numbers cannot be imported. Use a standard web address and try again.',
  },
  blocked_private_host: {
    tr: 'Yerel veya özel ağ adreslerinden içerik alınamaz. Herkese açık bir web sayfası adresi gir.',
    en: 'Private or local network addresses cannot be imported. Enter a public web page URL.',
  },
  blocked_private_ip: {
    tr: 'Özel ağ IP adreslerinden içerik alınamaz. Herkese açık bir web sayfası adresi gir.',
    en: 'Private network addresses cannot be imported. Enter a public web page URL.',
  },
  dns_resolution_failed: {
    tr: 'Bu web sitesine ulaşılamadı. Adresi kontrol edip tekrar dene veya metni doğrudan yapıştır.',
    en: 'We could not reach that website. Check the address and try again, or paste the article text directly.',
  },
  content_too_short: {
    tr: 'Girdiğin içerik kart üretmek için çok kısa. En az birkaç cümle ekleyip tekrar dene.',
    en: 'Your content is too short to build a deck. Add a few more sentences and try again.',
  },
  empty_content: {
    tr: 'Lütfen bir makale bağlantısı gir veya metni yapıştır.',
    en: 'Please enter a public article link or paste some text first.',
  },
  invalid_input_type: {
    tr: 'Lütfen Metin veya URL modunu seçip tekrar dene.',
    en: 'Please choose Text or URL mode and try again.',
  },
  rate_limited: {
    tr: 'Çok hızlı istek gönderildi. Lütfen kısa bir süre bekleyip tekrar dene.',
    en: 'Too many requests in a short time. Please wait a moment and try again.',
  },
  story_limit_reached: {
    tr: 'Başlangıç planında en fazla 3 aktif hikâye yayınlayabilirsin. Devam etmek için Hikâyeler sekmesinden eski bir hikâyeyi sil veya mevcut bir hikâyeyi düzenle.',
    en: 'You have reached the Starter limit of 3 active stories. Delete an older story in Mine or edit an existing one to continue.',
  },
  daily_circuit_breaker: {
    tr: 'Günlük AI üretim kapasitesi doldu. Manuel olarak kart ekleyip hikâyeni ücretsiz tamamlayabilirsin.',
    en: 'Daily AI generation capacity is full. You can still add and edit cards manually for free.',
  },
  monthly_ai_limit_reached: {
    tr: 'Aylık AI üretim hakkın doldu. Manuel kart ekleyerek hikâyeni ücretsiz oluşturmaya devam edebilirsin.',
    en: 'You have used all monthly AI credits. You can continue adding cards manually for free.',
  },
  unauthorized: {
    tr: 'Oturumun sona ermiş görünüyor. Lütfen tekrar giriş yapıp işlemi yeniden dene.',
    en: 'Your session has expired. Please sign in again and retry your action.',
  },
  forbidden: {
    tr: 'Bu hikâye üzerinde işlem yapma yetkin yok. Doğru hesapla giriş yaptığını kontrol et.',
    en: 'You do not have permission to access this story. Check that you are signed in to the right account.',
  },
  not_found: {
    tr: 'Bu hikâye artık bulunamıyor. Sayfayı yenileyip güncel hikâye listeni kontrol et.',
    en: 'This story could not be found anymore. Refresh to see your latest story list.',
  },
  invalid_id: {
    tr: 'Geçersiz hikâye seçildi. Lütfen listeden tekrar seçip dene.',
    en: 'The selected story is invalid. Please pick a story from your list and try again.',
  },
  invalid_title: {
    tr: 'Lütfen en az 2 karakter uzunluğunda bir hikâye başlığı gir.',
    en: 'Please enter a story title with at least 2 characters.',
  },
  invalid_cards: {
    tr: 'Yayınlamak için en az 1 geçerli kart gerekli. Kart başlıklarını kontrol edip tekrar dene.',
    en: 'At least 1 valid card is required to publish. Check your card content and try again.',
  },
  invalid_json: {
    tr: 'İstek gönderilirken beklenmeyen bir sorun oluştu. Sayfayı yenileyip tekrar dene.',
    en: 'Something went wrong while sending your changes. Refresh the page and try again.',
  },
  payload_too_large: {
    tr: 'Hikâye içeriği izin verilen boyutu aşıyor. Bazı kart metinlerini kısaltıp tekrar dene.',
    en: 'Your story content exceeds the maximum size. Shorten a few cards and try again.',
  },
  story_create_failed: {
    tr: 'Hikâye şu anda yayınlanamadı. Birkaç saniye bekleyip tekrar dene.',
    en: 'We could not publish your story right now. Wait a few seconds and try again.',
  },
  story_update_failed: {
    tr: 'Değişikliklerin şu anda kaydedilemedi. Birkaç saniye bekleyip tekrar dene.',
    en: 'We could not save your changes right now. Wait a few seconds and try again.',
  },
  story_delete_failed: {
    tr: 'Hikâye şu anda silinemedi. Lütfen birkaç saniye sonra tekrar dene.',
    en: 'We could not delete this story right now. Please try again in a few seconds.',
  },
  stories_fetch_failed: {
    tr: 'Hikâyelerin şu anda yüklenemedi. Lütfen sayfayı yenileyip tekrar dene.',
    en: 'We could not load your stories right now. Please refresh and try again.',
  },
  subscribers_fetch_failed: {
    tr: 'Abone listesi şu anda yüklenemedi. Lütfen tekrar dene.',
    en: 'We could not load your subscribers right now. Please try again.',
  },
};

function statusFallbackMessage(
  action: StudioApiAction,
  status: number | undefined,
  language: StoryLanguage
): string {
  const isTr = language === 'tr';

  if (status === 401) {
    return isTr ? ERROR_CODE_MESSAGES.unauthorized.tr : ERROR_CODE_MESSAGES.unauthorized.en;
  }
  if (status === 403) {
    return isTr ? ERROR_CODE_MESSAGES.forbidden.tr : ERROR_CODE_MESSAGES.forbidden.en;
  }
  if (status === 404) {
    return isTr ? ERROR_CODE_MESSAGES.not_found.tr : ERROR_CODE_MESSAGES.not_found.en;
  }
  if (status === 413) {
    return isTr ? ERROR_CODE_MESSAGES.payload_too_large.tr : ERROR_CODE_MESSAGES.payload_too_large.en;
  }
  if (status === 429) {
    return isTr ? ERROR_CODE_MESSAGES.rate_limited.tr : ERROR_CODE_MESSAGES.rate_limited.en;
  }
  if (status === 400 || status === 422) {
    if (action === 'generate') {
      return isTr
        ? 'Girdiğin içerik veya bağlantı okunamadı. Farklı bir sayfa adresi deneyebilir veya metni doğrudan yapıştırabilirsin.'
        : 'We could not read that link or text. Try a different public URL or paste the article text directly.';
    }
    if (action === 'publish') {
      return isTr
        ? 'Bazı hikâye alanları eksik veya geçersiz görünüyor. Başlık ve kartları kontrol edip tekrar dene.'
        : 'Some story details look incomplete or invalid. Check your title and cards, then try again.';
    }
  }

  switch (action) {
    case 'generate':
      return isTr ? ERROR_CODE_MESSAGES.generation_failed.tr : ERROR_CODE_MESSAGES.generation_failed.en;
    case 'publish':
      return isTr ? ERROR_CODE_MESSAGES.story_create_failed.tr : ERROR_CODE_MESSAGES.story_create_failed.en;
    case 'delete':
      return isTr ? ERROR_CODE_MESSAGES.story_delete_failed.tr : ERROR_CODE_MESSAGES.story_delete_failed.en;
    case 'subscribers':
      return isTr
        ? ERROR_CODE_MESSAGES.subscribers_fetch_failed.tr
        : ERROR_CODE_MESSAGES.subscribers_fetch_failed.en;
  }
}

export function formatStudioApiError({
  action,
  errorCode,
  status,
  language,
  messageTr,
  messageEn,
}: FormatStudioApiErrorInput): string {
  const serverLocalized = language === 'tr' ? messageTr?.trim() : messageEn?.trim();
  if (serverLocalized) {
    return serverLocalized;
  }

  const normalizedCode = typeof errorCode === 'string' ? errorCode.trim().toLowerCase() : '';
  if (normalizedCode && ERROR_CODE_MESSAGES[normalizedCode]) {
    return language === 'tr'
      ? ERROR_CODE_MESSAGES[normalizedCode].tr
      : ERROR_CODE_MESSAGES[normalizedCode].en;
  }

  return statusFallbackMessage(action, status, language);
}

'use client';

import React, { useId, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookCheck,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Mail,
  Send,
} from 'lucide-react';
import { FormField, FormLiveRegion } from '@/components/cikartma';
import type { Language } from '@/i18n/translations';

interface ContactInteractiveSectionProps {
  lang: Language;
}

const SUBJECT_OPTIONS: Record<Language, readonly string[]> = {
  tr: [
    'Genel Soru',
    'Bilimsel Kaynak Düzeltmesi',
    'Reklam & İş Birliği',
    'Teknik Destek',
  ],
  en: [
    'General Inquiry',
    'Scientific Source Correction',
    'Advertising & Partnership',
    'Technical Support',
  ],
};

const OFFICIAL_EMAIL = 'contact@scrolly.live';

export default function ContactInteractiveSection({ lang }: ContactInteractiveSectionProps) {
  const isEn = lang === 'en';
  const subjects = SUBJECT_OPTIONS[lang];

  const [copied, setCopied] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [subject, setSubject] = useState<string>(subjects[0]);
  const [message, setMessage] = useState('');
  const [website, setWebsite] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{
    name?: string;
    email?: string;
    message?: string;
  }>({});
  const [submittedInfo, setSubmittedInfo] = useState<{
    subject: string;
    mailtoHref: string;
  } | null>(null);

  const errorBannerId = useId();
  const nameInputRef = useRef<HTMLInputElement>(null);
  const emailInputRef = useRef<HTMLInputElement>(null);
  const messageInputRef = useRef<HTMLTextAreaElement>(null);

  const activeSubject = subjects.includes(subject) ? subject : subjects[0];

  const directMailtoHref = useMemo(() => {
    const mailSubject = encodeURIComponent(`[Scrolly] ${activeSubject}`);
    const bodyLines = [
      name ? `${isEn ? 'Name' : 'Ad Soyad'}: ${name}` : '',
      email ? `${isEn ? 'Reply Email' : 'Yanıt E-postası'}: ${email}` : '',
      message ? `\n${message}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    const mailBody = encodeURIComponent(bodyLines);
    return `mailto:${OFFICIAL_EMAIL}?subject=${mailSubject}${mailBody ? `&body=${mailBody}` : ''}`;
  }, [activeSubject, email, isEn, message, name]);

  const handleCopyEmail = async () => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(OFFICIAL_EMAIL);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = OFFICIAL_EMAIL;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMsg(null);
    setFieldErrors({});
    setSubmittedInfo(null);

    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    const trimmedMessage = message.trim();

    const nextErrors: { name?: string; email?: string; message?: string } = {};
    if (trimmedName.length < 2) {
      nextErrors.name = isEn
        ? 'Please enter your full name.'
        : 'Lütfen adınızı ve soyadınızı girin.';
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmedEmail)) {
      nextErrors.email = isEn
        ? 'Please enter a valid email address.'
        : 'Lütfen geçerli bir e-posta adresi girin.';
    }
    if (trimmedMessage.length < 5) {
      nextErrors.message = isEn
        ? 'Please write a message of at least 5 characters.'
        : 'Lütfen en az 5 karakterlik bir mesaj yazın.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      setErrorMsg(nextErrors.name ?? nextErrors.email ?? nextErrors.message ?? null);
      if (nextErrors.name) {
        nameInputRef.current?.focus();
      } else if (nextErrors.email) {
        emailInputRef.current?.focus();
      } else if (nextErrors.message) {
        messageInputRef.current?.focus();
      }
      return;
    }

    const fallbackMailto = directMailtoHref;
    setIsSubmitting(true);

    try {
      const response = await fetch('/api/contact', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: trimmedName,
          email: trimmedEmail,
          subject: activeSubject,
          message: trimmedMessage,
          lang,
          website,
        }),
      });

      const data = (await response.json()) as { ok?: boolean; error?: string };
      if (!response.ok || !data.ok) {
        setErrorMsg(
          data.error ||
            (isEn
              ? 'Could not send message. You can write directly to contact@scrolly.live.'
              : 'Mesaj gönderilemedi. Doğrudan contact@scrolly.live adresine yazabilirsiniz.')
        );
        return;
      }

      setSubmittedInfo({
        subject: activeSubject,
        mailtoHref: fallbackMailto,
      });
      setName('');
      setEmail('');
      setMessage('');
    } catch {
      setErrorMsg(
        isEn
          ? 'Network error occurred. Please try again or email contact@scrolly.live directly.'
          : 'Bağlantı hatası oluştu. Lütfen tekrar deneyin veya doğrudan contact@scrolly.live adresine e-posta gönderin.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div lang={isEn ? 'en-US' : 'tr-TR'} className="space-y-6">
      {/* Official Email Card & Editorial Guidance */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-2xl border border-cik-line bg-cik-surface-2 p-4 shadow-e1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              lang={isEn ? 'en-US' : 'tr-TR'}
              className="flex min-w-0 items-center gap-1.5 text-[11px] font-extrabold tracking-wide text-cik-cta"
            >
              <Mail className="h-3.5 w-3.5 shrink-0" />
              <span className="min-w-0">
                {(isEn ? 'Official Email' : 'Resmi Kurumsal E-posta').toLocaleUpperCase(
                  isEn ? 'en-US' : 'tr-TR'
                )}
              </span>
            </div>
            <span className="shrink-0 whitespace-nowrap rounded-full bg-cik-mint px-2.5 py-0.5 text-[10px] font-extrabold text-cik-mint-text">
              {isEn ? '24–48h Reply' : '24–48 Saat Yanıt'}
            </span>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-cik-line bg-cik-bg-elevated px-3 py-2.5">
            <a
              href={`mailto:${OFFICIAL_EMAIL}`}
              data-testid="contact-email-link"
              className="text-sm font-extrabold text-cik-cta underline underline-offset-4 transition hover:opacity-80"
            >
              {OFFICIAL_EMAIL}
            </a>
            <button
              type="button"
              onClick={handleCopyEmail}
              data-testid="contact-copy-email-btn"
              className="inline-flex items-center gap-1.5 rounded-lg border border-cik-line bg-cik-pink px-2.5 py-1.5 text-xs font-extrabold text-cik-cta transition hover:brightness-95"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-cik-mint-text" />
                  <span>{isEn ? 'Copied!' : 'Kopyalandı!'}</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>{isEn ? 'Copy' : 'Kopyala'}</span>
                </>
              )}
            </button>
          </div>

          <p className="mt-2.5 text-xs leading-relaxed text-cik-text-2">
            {isEn
              ? 'Single official contact channel for editorial review, scientific source updates, AdSense/advertising compliance, privacy requests, and legal notices.'
              : 'Editöryal geri bildirimler, bilimsel kaynak güncellemeleri, reklam ve iş birlikleri, gizlilik talepleri ve yasal bildirimler için tek resmi iletişim adresimizdir.'}
          </p>
        </div>

        <div className="rounded-2xl border border-cik-line bg-cik-butter p-4">
          <div
            lang={isEn ? 'en-US' : 'tr-TR'}
            className="flex items-center gap-2 text-xs font-extrabold tracking-wider text-cik-butter-text"
          >
            <BookCheck className="h-4 w-4 shrink-0" />
            <span>
              {(isEn ? 'Source & Citation Review' : 'Kaynak ve Atıf İncelemesi').toLocaleUpperCase(
                isEn ? 'en-US' : 'tr-TR'
              )}
            </span>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-cik-butter-text">
            {isEn
              ? 'When reporting a factual issue, please include the card URL (e.g., https://scrolly.live/fact/...) and a link to the updated peer-reviewed paper or official agency source.'
              : 'Bir bilgi kartında düzeltme önerirken lütfen kart bağlantısını (ör. https://scrolly.live/fact/...) ve güncel akademik veya kurumsal referans bağlantısını paylaşın.'}
          </p>
          <a
            href={`mailto:${OFFICIAL_EMAIL}?subject=${encodeURIComponent(
              isEn ? '[Scrolly] Scientific Source Correction' : '[Scrolly] Bilimsel Kaynak Düzeltmesi'
            )}`}
            className="mt-3 inline-flex items-center gap-1 text-xs font-extrabold text-cik-butter-text underline underline-offset-4 hover:opacity-80"
          >
            <span>
              {isEn ? 'Open Email Client for Source Report' : 'Kaynak Bildirimi İçin E-posta Aç'}
            </span>
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>

      {/* Interactive Contact Form */}
      <section className="rounded-2xl border border-cik-line bg-cik-surface-2 p-5">
        <div className="mb-4 space-y-1">
          <h2 className="font-display text-lg font-bold text-cik-text">
            {isEn ? 'Send a Direct Message' : 'Doğrudan Mesaj Gönderin'}
          </h2>
          <p className="text-xs text-cik-text-2">
            {isEn
              ? 'Messages submitted below are routed to our editorial desk and replied to via contact@scrolly.live.'
              : 'Aşağıdaki form üzerinden gönderilen tüm mesajlar editöryal ekibimize ulaşır ve contact@scrolly.live üzerinden yanıtlanır.'}
          </p>
        </div>

        <FormLiveRegion
          politeness="polite"
          tone="success"
          testId="contact-success-banner"
          className="mb-4 rounded-2xl p-4"
          icon={
            submittedInfo ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-cik-mint-text" aria-hidden="true" />
            ) : undefined
          }
        >
          {submittedInfo ? (
            <div className="space-y-1.5">
              <p className="font-extrabold leading-relaxed">
                {isEn
                  ? 'Your message has been received. We will get back to you shortly via contact@scrolly.live.'
                  : 'Mesajınız alındı, en kısa sürede contact@scrolly.live üzerinden dönüş yapılacaktır.'}
              </p>
              <a
                href={submittedInfo.mailtoHref}
                className="inline-flex items-center gap-1 font-bold text-cik-mint-text underline underline-offset-4"
              >
                <span>
                  {isEn
                    ? `Send an email copy directly to ${OFFICIAL_EMAIL}`
                    : `İsterseniz e-posta uygulamanızla ${OFFICIAL_EMAIL} adresine kopya gönderin`}
                </span>
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            </div>
          ) : null}
        </FormLiveRegion>

        <FormLiveRegion
          id={errorBannerId}
          politeness="assertive"
          tone="error"
          message={errorMsg}
          testId="contact-error-banner"
          className="mb-4"
          icon={<AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
        />

        <form noValidate onSubmit={handleSubmit} data-testid="contact-form" className="space-y-4">
          <div aria-hidden="true" hidden inert>
            <input
              type="text"
              name="website"
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
              tabIndex={-1}
              autoComplete="off"
              aria-hidden="true"
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label={isEn ? 'Full Name' : 'Ad / Soyad'}
              labelClassName="text-cik-text"
              error={fieldErrors.name}
              describedBy={errorMsg && fieldErrors.name ? errorBannerId : undefined}
            >
              {(fieldProps) => (
                <input
                  {...fieldProps}
                  ref={nameInputRef}
                  type="text"
                  name="name"
                  autoComplete="name"
                  required
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (fieldErrors.name) {
                      setFieldErrors((prev) => ({ ...prev, name: undefined }));
                    }
                    if (errorMsg) setErrorMsg(null);
                  }}
                  data-testid="contact-name-input"
                  placeholder={isEn ? 'e.g. Alex Taylor' : 'Örn. Deniz Yılmaz'}
                  className="w-full rounded-xl border border-cik-line bg-cik-bg-elevated px-3.5 py-2.5 text-sm text-cik-text transition-colors duration-150 focus:border-cik-cta focus:outline-none focus:ring-2 focus:ring-cik-focus"
                />
              )}
            </FormField>

            <FormField
              label={isEn ? 'Your Email Address' : 'E-posta Adresiniz'}
              labelClassName="text-cik-text"
              error={fieldErrors.email}
              describedBy={errorMsg && fieldErrors.email ? errorBannerId : undefined}
            >
              {(fieldProps) => (
                <input
                  {...fieldProps}
                  ref={emailInputRef}
                  type="email"
                  name="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (fieldErrors.email) {
                      setFieldErrors((prev) => ({ ...prev, email: undefined }));
                    }
                    if (errorMsg) setErrorMsg(null);
                  }}
                  data-testid="contact-email-input"
                  placeholder="name@example.com"
                  className="w-full rounded-xl border border-cik-line bg-cik-bg-elevated px-3.5 py-2.5 text-sm text-cik-text transition-colors duration-150 focus:border-cik-cta focus:outline-none focus:ring-2 focus:ring-cik-focus"
                />
              )}
            </FormField>
          </div>

          <FormField
            label={isEn ? 'Topic' : 'Konu'}
            labelClassName="text-cik-text"
          >
            {(fieldProps) => (
              <select
                {...fieldProps}
                name="subject"
                value={activeSubject}
                onChange={(e) => setSubject(e.target.value)}
                data-testid="contact-subject-select"
                className="w-full rounded-xl border border-cik-line bg-cik-bg-elevated px-3.5 py-2.5 text-sm font-semibold text-cik-text transition-colors duration-150 focus:border-cik-cta focus:outline-none focus:ring-2 focus:ring-cik-focus"
              >
                {subjects.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            )}
          </FormField>

          <FormField
            label={isEn ? 'Message' : 'Mesajınız'}
            labelClassName="text-cik-text"
            error={fieldErrors.message}
            describedBy={errorMsg && fieldErrors.message ? errorBannerId : undefined}
          >
            {(fieldProps) => (
              <textarea
                {...fieldProps}
                ref={messageInputRef}
                name="message"
                required
                rows={4}
                value={message}
                onChange={(e) => {
                  setMessage(e.target.value);
                  if (fieldErrors.message) {
                    setFieldErrors((prev) => ({ ...prev, message: undefined }));
                  }
                  if (errorMsg) setErrorMsg(null);
                }}
                data-testid="contact-message-input"
                placeholder={
                  isEn
                    ? 'Write your question, source URL, or partnership details...'
                    : 'Sorunuzu, bilimsel kaynak bağlantısını veya iş birliği detaylarını yazın...'
                }
                className="w-full rounded-xl border border-cik-line bg-cik-bg-elevated px-3.5 py-2.5 text-sm text-cik-text transition-colors duration-150 focus:border-cik-cta focus:outline-none focus:ring-2 focus:ring-cik-focus"
              />
            )}
          </FormField>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <a
              href={directMailtoHref}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-cik-cta underline underline-offset-4 hover:opacity-80"
            >
              <Mail className="h-3.5 w-3.5" />
              <span>
                {isEn
                  ? `Or open mail client (${OFFICIAL_EMAIL})`
                  : `Veya e-posta uygulamasıyla gönder (${OFFICIAL_EMAIL})`}
              </span>
            </a>

            <button
              type="submit"
              disabled={isSubmitting}
              data-testid="contact-submit-btn"
              className="inline-flex items-center gap-2 rounded-full bg-cik-cta px-5 py-2.5 text-xs font-extrabold text-cik-on-cta shadow-sticker transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Send className="h-3.5 w-3.5" />
              <span>
                {isSubmitting
                  ? isEn
                    ? 'Sending...'
                    : 'Gönderiliyor...'
                  : isEn
                    ? 'Send Message'
                    : 'Mesajı Gönder'}
              </span>
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

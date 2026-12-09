export {
  buildSignedSessionCookieValue,
  canonicalizeEmail,
  isValidEmailFormat,
  normalizeEmail,
  OTP_COOLDOWN_SECONDS,
  OTP_HOURLY_EMAIL_LIMIT,
  OTP_HOURLY_IP_LIMIT,
  OTP_MAX_ATTEMPTS,
  OTP_TTL_SECONDS,
  readSessionCookieFromRequest,
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SECONDS,
  shouldUseSecureCookie,
} from '@/lib/auth/crypto';

export {
  getSessionUserFromRequest,
  getSessionUserFromToken,
  getUserById,
  mergeGuestDataIntoUser,
  requestOtpChallenge,
  revokeSessionFromRequest,
  verifyOtpAndCreateSession,
  type RequestOtpOutcome,
  type VerifyOtpOutcome,
} from '@/lib/auth/sessionService';

export function hasEmailProviderCredentials() {
  return Boolean(
    process.env.EMAIL_DELIVERY_ENDPOINT ||
      process.env.EMAIL_DELIVERY_TOKEN ||
      process.env.RESEND_API_KEY ||
      process.env.GMAIL_USER ||
      process.env.GMAIL_APP_PASSWORD,
  );
}

export function isEmailSenderConfigured() {
  if (process.env.ALERT_DELIVERY_ENABLED !== 'true') return false;

  const provider = process.env.EMAIL_DELIVERY_PROVIDER?.trim().toLowerCase();
  const hasSender = Boolean(process.env.EMAIL_FROM_ADDRESS?.trim());
  const gmailUser = process.env.GMAIL_USER?.trim();
  const gmailAppPassword = process.env.GMAIL_APP_PASSWORD?.replace(/\s+/g, '');
  const gmailConfigured = Boolean(
    gmailUser && gmailAppPassword,
  );
  const httpConfigured = Boolean(
    process.env.EMAIL_DELIVERY_ENDPOINT?.trim() &&
      process.env.EMAIL_DELIVERY_TOKEN?.trim(),
  );

  if (!hasSender) return false;
  const resendKey = process.env.RESEND_API_KEY?.trim();
  if (provider === 'resend' || (!provider && resendKey)) return Boolean(resendKey);
  if (provider === 'gmail' || (!provider && (gmailUser || gmailAppPassword)))
    return gmailConfigured;
  if (provider === 'http') return httpConfigured;
  if (provider) return false;
  return httpConfigured;
}

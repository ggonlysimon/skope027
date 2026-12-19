const ALLOWED_CHECKOUT_HOSTS = [
  'lemonsqueezy.com',
  'paddle.com',
  'getsafepay.com',
  'payfast.pk',
  'gopayfast.com',
  'stripe.com',
  'gumroad.com',
  'polar.sh',
  'payoneer.com',
];

const TIER_ENV_KEYS: Array<{ tier: string; envKey: string }> = [
  { tier: 'Starter One-Page', envKey: 'CARD_LINK_STARTER' },
  { tier: 'Business Landing', envKey: 'CARD_LINK_STANDARD' },
  { tier: 'Multi-Page Site', envKey: 'CARD_LINK_GROWTH' },
  { tier: 'Interactive Brand Site', envKey: 'CARD_LINK_STUDIO' },
  { tier: 'Flagship Custom Build', envKey: 'CARD_LINK_FLAGSHIP' },
];

function isTrustedCheckoutUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();
    return ALLOWED_CHECKOUT_HOSTS.some(
      (allowed) => host === allowed || host.endsWith('.' + allowed)
    );
  } catch {
    return false;
  }
}

export interface CardCheckoutConfig {
  enabled: boolean;
  links: Record<string, string>;
}

export function getCardCheckoutConfig(): CardCheckoutConfig {
  const links: Record<string, string> = {};
  for (const { tier, envKey } of TIER_ENV_KEYS) {
    const raw = (process.env[envKey] || '').trim();
    if (raw && isTrustedCheckoutUrl(raw)) {
      links[tier] = raw;
    }
  }
  return {
    enabled: Object.keys(links).length > 0,
    links,
  };
}

import crypto from 'node:crypto';

const TIERS = new Map<string, { pkr: string; usd: string }>([
  ['Starter One-Page', { pkr: 'Rs 1,400', usd: '$4.99' }],
  ['Business Landing', { pkr: 'Rs 2,800', usd: '$9.99' }],
  ['Multi-Page Site', { pkr: 'Rs 4,200', usd: '$14.99' }],
  ['Interactive Brand Site', { pkr: 'Rs 5,700', usd: '$19.99' }],
  ['Flagship Custom Build', { pkr: 'Rs 13,600', usd: '$49' }],
]);

const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX_REQUESTS = 10;
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const bucket = rateBuckets.get(ip);
  if (!bucket || now > bucket.resetAt) {
    rateBuckets.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return false;
  }
  bucket.count += 1;
  return bucket.count > RATE_MAX_REQUESTS;
}

function cleanText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function isValidDiscordWebhook(urlString: string): boolean {
  try {
    const parsed = new URL(urlString);
    if (parsed.protocol !== 'https:') return false;
    return (
      (parsed.hostname === 'discord.com' || parsed.hostname === 'discordapp.com') &&
      parsed.pathname.startsWith('/api/webhooks/')
    );
  } catch {
    return false;
  }
}

export interface OrderApiResult {
  status: number;
  body: Record<string, unknown>;
}

export async function processOrderSubmission(
  rawBody: unknown,
  clientIp: string
): Promise<OrderApiResult> {
  if (isRateLimited(clientIp)) {
    return {
      status: 429,
      body: {
        error: 'Too many order attempts. Please wait a few minutes or message us on Discord.',
      },
    };
  }

  const body =
    rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody)
      ? (rawBody as Record<string, unknown>)
      : {};

  const rawId = cleanText(body.id, 32);
  const tier = cleanText(body.tier, 64);
  const business = cleanText(body.business, 120);
  const city = cleanText(body.city, 80);
  const contact = cleanText(body.contact, 120);
  const tid = cleanText(body.tid, 32)
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase();
  const notes = cleanText(body.notes, 1000);
  const rawMethod = cleanText(body.paymentMethod, 40);
  const paymentMethod =
    rawMethod === 'International (USD)'
      ? 'International (USD)'
      : rawMethod === 'Card (Visa / Mastercard)'
        ? 'Card (Visa / Mastercard)'
        : 'Local UBL (PKR)';

  const tierInfo = TIERS.get(tier);
  if (!tierInfo) {
    return {
      status: 400,
      body: { error: 'Please select a valid website package.' },
    };
  }

  if (!business || !city || !contact) {
    return {
      status: 400,
      body: {
        error: 'Please enter your business name, city, and contact details.',
      },
    };
  }

  if (!/^[A-Z0-9]{6,24}$/.test(tid)) {
    return {
      status: 400,
      body: {
        error: 'Please enter a valid Transaction / Reference ID (6 to 24 letters or numbers).',
      },
    };
  }

  const orderId = /^[a-zA-Z0-9_-]{4,32}$/.test(rawId)
    ? rawId
    : 'SKP-' + crypto.randomInt(10000, 100000);

  const order = {
    id: orderId,
    tier,
    usd: tierInfo.usd,
    pkr: tierInfo.pkr,
    paymentMethod,
    business,
    city,
    contact,
    tid,
    notes,
    createdAt: new Date().toISOString(),
  };

  const webhookUrl = (process.env.DISCORD_WEBHOOK_URL || '').trim();
  if (!webhookUrl) {
    return {
      status: 200,
      body: {
        ok: true,
        delivered: false,
        order,
      },
    };
  }

  if (!isValidDiscordWebhook(webhookUrl)) {
    return {
      status: 500,
      body: {
        error: 'Order delivery is misconfigured on the server. Please use Discord directly.',
      },
    };
  }

  const fields = [
    { name: 'Order ID', value: order.id, inline: true },
    { name: 'Package', value: `${order.tier} (${order.usd} / ${order.pkr})`, inline: true },
    { name: 'Method', value: order.paymentMethod, inline: true },
    { name: 'City', value: order.city, inline: true },
    { name: 'Business', value: order.business, inline: true },
    { name: 'Contact', value: order.contact, inline: true },
    { name: 'Payment Ref / TID', value: order.tid || 'Not provided yet', inline: true },
  ];

  if (order.notes) {
    fields.push({ name: 'Project Notes', value: order.notes, inline: false });
  }

  try {
    const discordRes = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        allowed_mentions: { parse: [] },
        embeds: [
          {
            title: `New Website Order · ${order.id}`,
            color: 0x111111,
            fields,
            footer: { text: 'Skope Website Order · UBL Account 1092251847861' },
            timestamp: order.createdAt,
          },
        ],
      }),
    });

    if (!discordRes.ok) {
      return {
        status: 502,
        body: {
          error: 'Could not forward order to Discord right now. Please try again or use Discord directly.',
        },
      };
    }

    return {
      status: 200,
      body: {
        ok: true,
        delivered: true,
        order,
      },
    };
  } catch {
    return {
      status: 502,
      body: {
        error: 'Could not reach Discord right now. Please try again or use Discord directly.',
      },
    };
  }
}

// scripts/fetch-whisper.js
require('dotenv').config({ path: '.env.local' });

const fs = require('fs');
const path = require('path');

const API_URL = 'https://e5n.cc/api/v1/accounts/111136231674527355/statuses?exclude_replies=true&exclude_reblogs=true&limit=15';
const SNAPSHOT_PATH = path.join(__dirname, '..', 'assets', 'data', 'whisper', 'statuses.json');

function pickAccount(account) {
  if (!account) return null;
  return {
    avatar: account.avatar || '',
    display_name: account.display_name || '',
    acct: account.acct || '',
    followers_count: account.followers_count,
    following_count: account.following_count,
    statuses_count: account.statuses_count,
  };
}

function pickMedia(media) {
  if (!Array.isArray(media)) return [];
  return media
    .filter((item) => item && (item.url || item.preview_url))
    .map((item) => {
      const meta = item.meta || {};
      const original = meta.original || {};
      const small = meta.small || {};
      const width = Number(original.width || small.width || 0);
      const height = Number(original.height || small.height || 0);
      return {
        id: item.id,
        type: item.type || 'image',
        url: item.url || item.preview_url || '',
        preview_url: item.preview_url || item.url || '',
        description: item.description || '',
        blurhash: item.blurhash || '',
        ...(width > 0 && height > 0 ? { width, height } : {}),
      };
    });
}

function normalizeStatus(status) {
  if (!status) return null;
  const normalized = {
    id: status.id,
    created_at: status.created_at,
    url: status.url || '',
    content: status.content || '',
    sensitive: !!status.sensitive,
    spoiler_text: status.spoiler_text || '',
    account: pickAccount(status.account),
    media_attachments: pickMedia(status.media_attachments),
    reblog: status.reblog ? normalizeStatus(status.reblog) : null,
    quote: status.quote && status.quote.quoted_status
      ? { quoted_status: normalizeStatus(status.quote.quoted_status) }
      : null,
  };
  return normalized;
}

async function main() {
  console.log('Fetching Mastodon whisper snapshot...');

  try {
    const response = await fetch(API_URL, {
      headers: {
        'Accept': 'application/json',
        'User-Agent': 'eallion.com-build/1.0 (+https://eallion.com)',
      },
      signal: AbortSignal.timeout ? AbortSignal.timeout(15000) : undefined,
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const raw = await response.json();
    if (!Array.isArray(raw) || raw.length === 0) {
      throw new Error('unexpected response format');
    }

    const statuses = raw.map(normalizeStatus).filter(Boolean);
    if (statuses.length === 0) {
      throw new Error('no usable statuses');
    }

    const payload = {
      generated_at: new Date().toISOString(),
      account: pickAccount(raw[0].account),
      statuses,
    };

    const dir = path.dirname(SNAPSHOT_PATH);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${SNAPSHOT_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(payload));
    fs.renameSync(tmpPath, SNAPSHOT_PATH);

    console.log(`✓ Whisper snapshot saved (${statuses.length} statuses): ${SNAPSHOT_PATH}`);
  } catch (error) {
    // Keep the previous snapshot so builds never fail because Mastodon is unavailable.
    console.warn(`✗ Whisper snapshot fetch failed, keeping existing snapshot: ${error.message}`);
    process.exitCode = 0;
  }
}

main();

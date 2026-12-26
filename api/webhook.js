// Instagram comment -> private reply DM. One file, no dependencies.
// GET  /api/webhook  = Meta's one-time webhook verification
// POST /api/webhook  = comment events from Instagram
import crypto from 'node:crypto';
import { KEYWORDS } from '../config/keywords.js';

const handled = new Map(); // comment id -> promise of "needs retry"; skips Meta's retries while the function is warm

// Private reply errors that no retry can fix: already replied, older than 7 days, not eligible.
// Only 2534025 is in Meta's docs; an unlisted code just means a few harmless extra retries.
const FINAL_SUBCODES = [2534023, 2534024, 2534025];

export async function GET(request) {
  const q = new URL(request.url).searchParams;
  if (q.get('hub.mode') === 'subscribe' && q.get('hub.verify_token') === process.env.IG_VERIFY_TOKEN) {
    return new Response(q.get('hub.challenge'));
  }
  return new Response('Forbidden', { status: 403 });
}

export async function POST(request) {
  const raw = await request.text();
  if (!validSignature(raw, request.headers.get('x-hub-signature-256'))) {
    console.warn(JSON.stringify({ event: 'bad_signature', time: new Date().toISOString() }));
    return new Response('Invalid signature', { status: 401 });
  }

  const body = JSON.parse(raw);
  let retry = false;
  for (const entry of body.entry ?? []) {
    for (const change of entry.changes ?? []) {
      if (change.field === 'comments' && await handleComment(entry.id, change.value)) retry = true;
    }
  }
  // Any non-200 makes Meta redeliver, for up to 36 hours
  return retry ? new Response('DM failed, please retry', { status: 500 }) : new Response('OK');
}

export function validSignature(raw, header) {
  if (!header || !process.env.IG_APP_SECRET) return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', process.env.IG_APP_SECRET).update(raw).digest('hex');
  const a = Buffer.from(header);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function findKeyword(text) {
  return KEYWORDS.find((k) => new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(k.keyword)}($|[^\\p{L}\\p{N}])`, 'iu').test(text));
}

// Returns true if the DM failed and Meta should redeliver the comment
async function handleComment(myAccountId, c) {
  if (!c?.id || !c.text || !c.from) return false;
  if (c.from.id === myAccountId) return false; // ignore my own comments (and the bot's public replies)
  const match = findKeyword(c.text);
  if (!match) return false;
  if (!handled.has(c.id)) handled.set(c.id, reply(myAccountId, c, match)); // one DM per comment
  const retry = await handled.get(c.id);
  if (retry) handled.delete(c.id);
  return retry;
}

async function reply(myAccountId, c, match) {
  const log = {
    event: 'trigger',
    time: new Date().toISOString(),
    commenter: c.from.username,
    commenter_id: c.from.id,
    keyword: match.keyword,
    comment_id: c.id,
    media_id: c.media?.id,
  };

  try {
    await graph(`/${myAccountId}/messages`, { recipient: { comment_id: c.id }, message: { text: match.dm } });
    log.dm = 'success';
  } catch (err) {
    log.dm = 'fail';
    log.error = err.message;
    log.error_code = err.meta?.code;
    log.error_subcode = err.meta?.error_subcode;
    log.retry = !FINAL_SUBCODES.includes(err.meta?.error_subcode);
  }

  if (log.dm === 'success' && match.publicReply?.length && process.env.PUBLIC_REPLY !== 'off') {
    const message = match.publicReply[Math.floor(Math.random() * match.publicReply.length)];
    try {
      await graph(`/${c.id}/replies`, { message });
      log.public_reply = 'success';
    } catch (err) {
      log.public_reply = 'fail';
      log.public_reply_error = err.message;
    }
  }

  console.log(JSON.stringify(log));
  return log.retry ?? false;
}

async function graph(path, payload) {
  const token = process.env.IG_ACCESS_TOKEN;
  // Instagram-login tokens start with "IG"; Unified-login system-user tokens go through graph.facebook.com
  const host = token.startsWith('IG') ? 'graph.instagram.com' : 'graph.facebook.com';
  const res = await fetch(`https://${host}/${process.env.GRAPH_VERSION || 'v24.0'}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(8000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) {
    throw Object.assign(new Error(data.error?.message || `HTTP ${res.status}`), { meta: data.error });
  }
  return data;
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

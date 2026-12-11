// Instagram comment -> private reply DM. One file, no dependencies.
// GET  /api/webhook  = Meta's one-time webhook verification
// POST /api/webhook  = comment events from Instagram
import crypto from 'node:crypto';
import { KEYWORDS } from '../config/keywords.js';

const handled = new Set(); // skips Meta's retries while the function is warm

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
  for (const entry of body.entry ?? []) {
    for (const change of entry.changes ?? []) {
      if (change.field === 'comments') await handleComment(entry.id, change.value);
    }
  }
  return new Response('OK');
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

async function handleComment(myAccountId, c) {
  if (!c?.id || !c.text || !c.from) return;
  if (c.from.id === myAccountId) return;      // ignore my own comments (and the bot's public replies)
  if (handled.has(c.id)) return;              // one DM per comment
  const match = findKeyword(c.text);
  if (!match) return;
  handled.add(c.id);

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
}

async function graph(path, payload) {
  const token = process.env.IG_ACCESS_TOKEN;
  // Instagram-login tokens start with "IG"; Unified-login system-user tokens go through graph.facebook.com
  const host = token.startsWith('IG') ? 'graph.instagram.com' : 'graph.facebook.com';
  const res = await fetch(`https://${host}/${process.env.GRAPH_VERSION || 'v24.0'}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw new Error(data.error?.message || `HTTP ${res.status}`);
  return data;
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Offline smoke test: fakes Instagram's API, sends signed webhooks to the handler.
import crypto from 'node:crypto';
import assert from 'node:assert/strict';

process.env.IG_APP_SECRET = 'test-secret';
process.env.IG_ACCESS_TOKEN = 'test-token';
process.env.IG_VERIFY_TOKEN = 'verify-me';

const calls = [];
globalThis.fetch = async (url, opts) => {
  calls.push({ url, body: JSON.parse(opts.body) });
  return new Response(JSON.stringify({ id: 'ok' }), { status: 200 });
};

const { GET, POST, findKeyword } = await import('../api/webhook.js');
const ME = '17841400000000000';

const sign = (raw) => 'sha256=' + crypto.createHmac('sha256', 'test-secret').update(raw).digest('hex');
const comment = (id, text, fromId = '999') => JSON.stringify({
  object: 'instagram',
  entry: [{ id: ME, time: 1, changes: [{ field: 'comments', value: { id, text, from: { id: fromId, username: 'fan' }, media: { id: 'm1' } } }] }],
});
const post = (raw, sig = sign(raw)) =>
  POST(new Request('https://x/api/webhook', { method: 'POST', body: raw, headers: { 'x-hub-signature-256': sig } }));

// Webhook verification
assert.equal(await (await GET(new Request('https://x/api/webhook?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=42'))).text(), '42');
assert.equal((await GET(new Request('https://x/api/webhook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=42'))).status, 403);

// Keyword matching
for (const t of ['GOAL', 'goal', 'Goal!', 'I want the goal map please', '🔥GOAL🔥']) assert.ok(findKeyword(t), t);
assert.equal(findKeyword('planner please').keyword, 'PLANNER');
for (const t of ['plan', 'goals', 'planning', 'explain', 'nice post']) assert.ok(!findKeyword(t), t);

// Bad signature rejected, nothing sent
assert.equal((await post(comment('c0', 'GOAL'), 'sha256=nope')).status, 401);
assert.equal(calls.length, 0);

// Keyword comment -> DM + public reply
assert.equal((await post(comment('c1', 'goal pls'))).status, 200);
assert.equal(calls[0].url, `https://graph.facebook.com/v24.0/${ME}/messages`);
assert.deepEqual(calls[0].body.recipient, { comment_id: 'c1' });
assert.match(calls[1].url, /\/c1\/replies$/);

// Same comment again (Meta retry) -> nothing new
await post(comment('c1', 'goal pls'));
assert.equal(calls.length, 2);

// My own comment and non-keyword comments -> ignored
await post(comment('c2', 'GOAL', ME));
await post(comment('c3', 'love this'));
assert.equal(calls.length, 2);

// Instagram-login token -> graph.instagram.com
process.env.IG_ACCESS_TOKEN = 'IGAAtest';
await post(comment('c4', 'GOAL'));
assert.equal(calls[2].url, `https://graph.instagram.com/v24.0/${ME}/messages`);

console.log('All tests passed');

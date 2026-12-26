// Offline smoke test: fakes Instagram's API, sends signed webhooks to the handler.
import crypto from 'node:crypto';
import assert from 'node:assert/strict';

process.env.IG_APP_SECRET = 'test-secret';
process.env.IG_ACCESS_TOKEN = 'test-token';
process.env.IG_VERIFY_TOKEN = 'verify-me';

const calls = [];
const queue = []; // next fake API results, in order; empty = success
globalThis.fetch = async (url, opts) => {
  assert.ok(opts.signal instanceof AbortSignal, 'every API call needs a timeout');
  calls.push({ url, body: JSON.parse(opts.body) });
  const next = await queue.shift();
  if (next instanceof Error) throw next;
  return new Response(JSON.stringify(next?.body ?? { id: 'ok' }), { status: next?.status ?? 200 });
};
const apiError = (status, error) => ({ status, body: { error: { message: 'nope', ...error } } });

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

// Retryable DM failure -> 500 so Meta redelivers, and the redelivery sends the DM
const retryable = {
  'http 503': { status: 503, body: {} },
  'network error': new TypeError('fetch failed'),
  timeout: new DOMException('timed out', 'TimeoutError'),
  'rate limit': apiError(400, { code: 4 }),
  'bad token': apiError(401, { code: 190 }),
  'unlisted subcode': apiError(400, { code: 100, error_subcode: 1 }),
  '200 with error body': apiError(200, {}),
};
for (const [name, failure] of Object.entries(retryable)) {
  const before = calls.length;
  queue.push(failure);
  assert.equal((await post(comment(name, 'GOAL'))).status, 500, name);
  assert.equal((await post(comment(name, 'GOAL'))).status, 200, name);
  assert.equal(calls.length - before, 3, name); // failed DM, good DM, public reply
}

// Missing token -> 500, not a silent loss
delete process.env.IG_ACCESS_TOKEN;
assert.equal((await post(comment('c5', 'GOAL'))).status, 500);
process.env.IG_ACCESS_TOKEN = 'test-token';

// Final failure (already replied, too old, not eligible) -> 200, never tried again
for (const error_subcode of [2534023, 2534024, 2534025]) {
  const before = calls.length;
  queue.push(apiError(400, { code: 100, error_subcode }));
  assert.equal((await post(comment(`final-${error_subcode}`, 'GOAL'))).status, 200);
  assert.equal((await post(comment(`final-${error_subcode}`, 'GOAL'))).status, 200);
  assert.equal(calls.length - before, 1);
}

// Redelivery while the first send is still running -> one attempt, both see the failure
{
  const before = calls.length;
  let finish;
  queue.push(new Promise((resolve) => { finish = resolve; }));
  const both = [post(comment('c6', 'GOAL')), post(comment('c6', 'GOAL'))];
  setTimeout(() => finish({ status: 503, body: {} }), 20);
  assert.deepEqual((await Promise.all(both)).map((r) => r.status), [500, 500]);
  assert.equal(calls.length - before, 1);
}

// One of two comments fails -> 500, and only that one is sent again
{
  const pair = JSON.parse(comment('c7', 'GOAL'));
  pair.entry.push(...JSON.parse(comment('c8', 'GOAL')).entry);
  const before = calls.length;
  queue.push({ status: 503, body: {} });
  assert.equal((await post(JSON.stringify(pair))).status, 500);
  assert.equal((await post(JSON.stringify(pair))).status, 200);
  const dms = calls.slice(before).filter((c) => c.body.recipient).map((c) => c.body.recipient.comment_id);
  assert.deepEqual(dms, ['c7', 'c8', 'c7']);
}

// Failed public reply -> still 200, the DM is not sent twice
queue.push({ status: 200 }, { status: 503, body: {} });
assert.equal((await post(comment('c9', 'GOAL'))).status, 200);

console.log('All tests passed');

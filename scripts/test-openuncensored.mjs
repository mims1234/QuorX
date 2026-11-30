// Copyright 2026 The QuorX authors. SPDX-License-Identifier: Apache-2.0
// OpenUncensored against a fake server on this computer: its chat models as a source (priced from its own list), its
// balance, and its pictures (generate, edit) and image-to-video clips (create, poll, download) through the media
// catalogue the tools use. No network, no keys, no money.
import './test-home.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');
const MP4 = Buffer.from('000000186674797069736f6d0000020069736f6d69736f32', 'hex');
const seen = []; // { method, url, auth, body }
let polls = 0;
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const raw = Buffer.concat(chunks), type = req.headers['content-type'] || '';
    const body = /json/.test(type) && raw.length ? JSON.parse(raw) : null;
    seen.push({ method: req.method, url: req.url, auth: req.headers.authorization || '', body });
    const json = (code, j) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(j)); };
    if (req.url === '/models.dev') return json(200, {});
    // Its lists are public: no key needed.
    if (req.url === '/v1/models') return json(200, { object: 'list', data: [
      { id: 'deepseek-v4.1-flash-1017-uncensored', object: 'model', created: 1796006557, owned_by: 'deepseek', modality: 'text', input_modalities: ['text', 'image'], context_length: 1048576, pricing: { prompt: '0.00000028', completion: '0.00000112' }, available: true },
      { id: 'glm-5.3-flash-uncensored-thinking', owned_by: 'zai', modality: 'text', input_modalities: ['text'], context_length: 200000, pricing: { prompt: '0.00000011', completion: '0.00000045' }, available: true },
      { id: 'gone-model', owned_by: 'x', modality: 'text', pricing: { prompt: '0.000001', completion: '0.000002' }, available: false },
      { id: 'odd-price', owned_by: 'x', modality: 'text', pricing: { prompt: 'abc' }, available: true },
    ] });
    if (req.url === '/v1/images/models') return json(200, { object: 'list', data: [
      { id: 'z-image-turbo', name: 'Z-Image Turbo', description: 'Fast photorealistic model.', price_per_image_usd: 0.01, operations: ['generate'] },
      { id: 'qwen-edit-uncensored', name: 'Qwen Edit', price_per_image_usd: 0.04, operations: ['generate', 'edit'], max_input_images: 3 },
    ] });
    if (req.url === '/v1/videos/models') return json(200, { object: 'list', data: [
      { id: 'wan-2.2-enhanced-image-to-video', name: 'Wan 2.2 Enhanced', input_image: 'required', seconds: [5, 8], resolutions: ['720p', '480p'], audio: false, price_per_clip_usd: 0.4,
        prices: [{ seconds: 5, resolution: '720p', usd: 0.4 }, { seconds: 5, resolution: '480p', usd: 0.2 }, { seconds: 8, resolution: '720p', usd: 0.64 }, { seconds: 8, resolution: '480p', usd: 0.32 }] },
      { id: 'ovi-image-to-video', name: 'Ovi', input_image: 'required', seconds: [5], resolutions: [], audio: true, price_per_clip_usd: 0.22, prices: [{ seconds: 5, resolution: null, usd: 0.22 }] },
    ] });
    if (/bad-key/.test(req.headers.authorization || '')) return json(401, { error: { message: 'Invalid API key', type: 'invalid_request_error', code: 'invalid_api_key' } });
    if (req.url === '/v1/credits') return json(200, { object: 'credits', data: { remaining_usd: 24.97, balance_usd: 24.98, pending_usage_usd: 0.01, currency: 'usd', top_up_url: 'https://openuncensored.com/credits' } });
    if (req.url === '/v1/chat/completions') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ id: 'c1', choices: [{ delta: { content: 'Hi from OpenUncensored.' } }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 1000, completion_tokens: 100 } })}\n\n`);
      return res.end('data: [DONE]\n\n');
    }
    if (req.method === 'POST' && (req.url === '/v1/images/generations' || req.url === '/v1/images/edits')) return json(200, { created: 1, data: [{ b64_json: PNG.toString('base64') }], ou: { model: body?.model } });
    if (req.method === 'POST' && req.url === '/v1/videos') return json(200, { id: 'video_1', object: 'video', status: 'queued', progress: 0 });
    if (req.url === '/v1/videos/video_1') {
      polls++;
      return json(200, polls < 2 ? { id: 'video_1', status: 'in_progress', progress: 40 } : { id: 'video_1', status: 'completed', progress: 100, ou: { price_usd: 0.2 } });
    }
    if (req.url === '/v1/videos/video_1/content') { res.writeHead(200, { 'Content-Type': 'video/mp4' }); return res.end(MP4); }
    json(404, { error: { message: `no route ${req.url}` } });
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}`;
process.env.QX_MODELS_DEV = `${BASE}/models.dev`;
process.env.QX_OU_POLL_MS = '20';
delete process.env.OPENUNCENSORED_API_KEY;
test.after(() => server.close());

const D = await import('../server/directapi.js');
const S = await import('../server/sources.js');
const O = await import('../server/openuncensored.js');
const M = await import('../server/mediacat.js');
const OR = await import('../server/openrouter.js');
const V = await import('../server/video.js');
const KEY = 'ou-test-0123456789abcdef', opts = { key: KEY, base: `${BASE}/v1` };
const sig = () => new AbortController().signal;
const on = () => { S.setSourceOptions('openuncensored-api', { base: `${BASE}/v1` }); S.setSourceKey('openuncensored-api', KEY); S.setSourceOn('openuncensored-api', true); };
const off = () => { S.setSourceOn('openuncensored-api', false); S.removeSourceKey('openuncensored-api'); };

test('OpenUncensored is a provider in Settings, with its key, address and balance', () => {
  const def = S.SOURCES['openuncensored-api'];
  assert.equal(def.name, 'OpenUncensored');
  assert.equal(def.base, 'https://api.openuncensored.com/v1');
  assert.equal(def.env, 'OPENUNCENSORED_API_KEY');
  assert.equal(def.billing, 'paid');
  assert.equal(def.routable, false, 'its models never take the place of OpenRouter’s');
});

test('its chat models: priced per token from its own list, owner as maker, what each reads; unavailable and unpriced ones handled', async () => {
  const list = await D.directModels('openuncensored-api', opts);
  assert.deepEqual(list.map((m) => m.id), ['openuncensored-api/deepseek-v4.1-flash-1017-uncensored', 'openuncensored-api/glm-5.3-flash-uncensored-thinking', 'openuncensored-api/odd-price'], 'one no host can serve is left out');
  const [ds, glm, odd] = list;
  assert.deepEqual([ds.price, ds.maker, ds.ctx, ds.in, ds.created], [[0.28, 1.12], 'deepseek', 1048576, ['text', 'image'], 1796006557]);
  assert.equal(ds.price[0] * 1, 0.28);
  assert.deepEqual([glm.maker, glm.in, glm.reasoning], ['z-ai', ['text'], true]);
  assert.equal(odd.priceUnknown, true, 'a price it can’t read stays unknown');
  const out = await D.directStream('openuncensored-api', { model: ds.id, messages: [{ role: 'user', content: 'hi' }] }, sig(), null, null, { info: ds, key: KEY, base: `${BASE}/v1` });
  assert.equal(out.text, 'Hi from OpenUncensored.');
  const req = seen.findLast((x) => x.url === '/v1/chat/completions');
  assert.deepEqual([req.body.model, req.auth], ['deepseek-v4.1-flash-1017-uncensored', `Bearer ${KEY}`]);
});

test('its balance shows in the plan panel, and a wrong key fails the check (its model list is public)', async () => {
  const a = await D.directAccount('openuncensored-api', opts);
  assert.deepEqual([a.credits.left, a.credits.balance, a.credits.reserved], [24.97, 24.98, 0.01]);
  assert.equal(S.failureKind(await D.directAccount('openuncensored-api', { ...opts, key: 'bad-key-0123456789' }).catch((e) => e)), 'auth');
});

test('its picture and video lists, in the media catalogues’ shape, with its prices', async () => {
  const img = await O.ouImageModels(opts), vid = await O.ouVideoModels(opts);
  assert.deepEqual(img.map((m) => [m.id, m.perImage, m.params.input_references?.max ?? 0]), [['openuncensored-api/z-image-turbo', 0.01, 0], ['openuncensored-api/qwen-edit-uncensored', 0.04, 3]]);
  assert.deepEqual(vid.map((m) => [m.id, m.durations, m.resolutions, m.frames, m.needsFrame]), [
    ['openuncensored-api/wan-2.2-enhanced-image-to-video', [5, 8], ['720p', '480p'], ['first_frame'], true],
    ['openuncensored-api/ovi-image-to-video', [5], [], ['first_frame'], true],
  ]);
  assert.equal(O.tablePrice(vid[0].priceTable, '480p', 8), 0.32, 'the exact length and size');
  assert.equal(O.tablePrice(vid[0].priceTable, '720p', 6), 0.4, 'the nearest length');
  assert.equal(O.tablePrice(vid[1].priceTable, '480p', 5), 0.22, 'a model with no sizes');
});

test('the cost before approval comes from its price table', async () => {
  const { estimateFor } = await import('../server/agent.js');
  on();
  OR.primeCatalogue('videos', []);
  OR.primeCatalogue('images', []);
  try {
    const T0 = { video: { resolution: '480p', seconds: 5 }, image: { resolution: '1K' } };
    const clip = await estimateFor('video', 'openuncensored-api/wan-2.2-enhanced-image-to-video', { seconds: 8, resolution: '720p' }, T0);
    assert.deepEqual([clip.est, clip.basis], [0.64, 'catalogue price']);
    assert.equal((await estimateFor('image', 'openuncensored-api/z-image-turbo', {}, T0)).est, 0.01);
  } finally { off(); }
});

test('a picture: sized from the shape asked for; reference pictures go to its edits endpoint', async () => {
  const r = await O.ouImage({ model: 'openuncensored-api/z-image-turbo', prompt: 'a fox', aspect_ratio: '16:9' }, sig(), opts);
  assert.match(r.images[0], /^data:image\/png;base64,/);
  assert.deepEqual(seen.findLast((x) => x.url === '/v1/images/generations').body, { model: 'z-image-turbo', prompt: 'a fox', n: 1, size: '1536x1024', response_format: 'b64_json' });
  const ref = `data:image/png;base64,${PNG.toString('base64')}`;
  await O.ouImage({ model: 'openuncensored-api/qwen-edit-uncensored', prompt: 'make it night', input_references: [{ type: 'image_url', image_url: { url: ref } }] }, sig(), opts);
  const edit = seen.findLast((x) => x.url === '/v1/images/edits').body;
  assert.deepEqual([edit.model, edit.images, edit.size], ['qwen-edit-uncensored', [ref], '1024x1024']);
  assert.deepEqual([O.sizeFor('9:16'), O.sizeFor('1:1'), O.sizeFor('')], ['1024x1536', '1024x1024', '1024x1024']);
});

test('a clip: needs a start picture; created, polled and downloaded at its billed cost', async () => {
  const [spec] = await O.ouVideoModels(opts);
  assert.match(V.videoBody({ model: spec.id, prompt: 'waves', secs: 5, res: '480p', spec }).error, /needs a start picture/);
  const start = `data:image/png;base64,${PNG.toString('base64')}`;
  const vb = V.videoBody({ model: spec.id, prompt: 'waves', secs: 6, res: '480p', spec, firstFrame: start });
  polls = 0;
  const statuses = [];
  const r = await O.ouVideo(vb.body, sig(), (s) => statuses.push(s), opts, spec);
  assert.deepEqual(seen.findLast((x) => x.url === '/v1/videos').body, { model: 'wan-2.2-enhanced-image-to-video', prompt: 'waves', image: start, seconds: 5, resolution: '480p' }, 'the nearest length it offers');
  assert.match(r.url, /^data:video\/mp4;base64,/);
  assert.deepEqual([r.usage.cost, r.bytes, statuses.at(-1)], [0.2, MP4.length, 'completed']);
  assert.ok(seen.findLast((x) => x.url === '/v1/videos/video_1/content').auth === `Bearer ${KEY}`);
});

test('the media catalogue: OpenUncensored joins only when switched on; each call goes where its id says', async () => {
  OR.primeCatalogue('images', [{ id: 'openai/gpt-5-image', kind: 'image', params: {} }]);
  OR.primeCatalogue('videos', [{ id: 'google/veo-3.1', kind: 'video', frames: [] }]);
  assert.deepEqual((await M.imageModels()).map((m) => m.id), ['openai/gpt-5-image'], 'off: OpenRouter’s only');
  on();
  try {
    assert.deepEqual((await M.imageModels()).map((m) => m.id), ['openai/gpt-5-image', 'openuncensored-api/z-image-turbo', 'openuncensored-api/qwen-edit-uncensored']);
    assert.ok((await M.videoModels()).some((m) => m.id === 'openuncensored-api/ovi-image-to-video'));
    const before = seen.length;
    await M.generateImage({ model: 'openuncensored-api/z-image-turbo', prompt: 'a fox' }, sig());
    assert.ok(seen.slice(before).some((x) => x.url === '/v1/images/generations' && x.auth === `Bearer ${KEY}`), 'the saved key and address are used');
  } finally { off(); }
});

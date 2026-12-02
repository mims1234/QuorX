// Copyright 2026 The QuorX authors. SPDX-License-Identifier: Apache-2.0
// ElevenLabs against a fake server on this computer: the provider and its plan (credits used of the month's), the
// voice library, speech models priced from their credits a character, speech, Eleven Music and sound effects through
// the media catalogue the tools use, and the sound_effect tool in a reply. No network, no keys, no money.
import './test-home.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

const MP3 = Buffer.from('fffb9064000000000000000000000000', 'hex');
const seen = []; // { method, url, key, body }
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const raw = Buffer.concat(chunks), type = req.headers['content-type'] || '';
    const body = /json/.test(type) && raw.length ? JSON.parse(raw) : null;
    const key = req.headers['xi-api-key'] || '';
    seen.push({ method: req.method, url: req.url, key, body });
    const json = (code, j) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(j)); };
    const audio = () => { res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'request-id': 'req_1' }); res.end(MP3); };
    if (/bad-key/.test(key)) return json(401, { detail: { status: 'invalid_api_key', message: 'Invalid API key' } });
    if (/spent-key/.test(key)) return json(401, { detail: { status: 'quota_exceeded', message: 'This request exceeds your quota.' } });
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/v1/user/subscription') return json(200, { tier: 'creator', status: 'active', character_count: 25000, character_limit: 100000, next_character_count_reset_unix: 1798761600, voice_limit: 30 });
    if (u.pathname === '/v1/models') return json(200, [
      { model_id: 'eleven_multilingual_v2', name: 'Eleven Multilingual v2', can_do_text_to_speech: true, model_rates: { character_cost_multiplier: 1 }, languages: [{ language_id: 'en' }, { language_id: 'ar' }], maximum_text_length_per_request: 10000 },
      { model_id: 'eleven_flash_v2_5', name: 'Eleven Flash v2.5', can_do_text_to_speech: true, model_rates: { character_cost_multiplier: 0.5 }, languages: [{ language_id: 'en' }] },
      { model_id: 'eleven_english_sts_v2', name: 'Speech to speech', can_do_text_to_speech: false, model_rates: { character_cost_multiplier: 1 } },
      { model_id: 'eleven_secret', name: 'Alpha', can_do_text_to_speech: true, requires_alpha_access: true },
    ]);
    if (u.pathname === '/v2/voices') {
      if (!u.searchParams.get('next_page_token')) return json(200, { voices: [{ voice_id: 'JBFqnCBsd6RMkjVDRZzb', name: 'George', category: 'premade', labels: { accent: 'british' } }, { voice_id: 'myclone0001', name: 'Imran Narrator - warm', category: 'cloned' }], has_more: true, next_page_token: 'p2' });
      return json(200, { voices: [{ voice_id: 'EXAVITQu4vr4xnSDxMaL', name: 'Sarah', category: 'premade' }, { voice_id: 'bad id!', name: 'Broken' }], has_more: false });
    }
    if (req.method === 'POST' && u.pathname.startsWith('/v1/text-to-speech/')) return audio();
    if (req.method === 'POST' && u.pathname === '/v1/music') return audio();
    if (req.method === 'POST' && u.pathname === '/v1/sound-generation') return audio();
    json(404, { detail: `no route ${req.url}` });
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}`;
process.env.QX_ELEVENLABS_BASE = BASE;
delete process.env.ELEVENLABS_API_KEY;
test.after(() => server.close());

const S = await import('../server/sources.js');
const E = await import('../server/elevenlabs.js');
const M = await import('../server/mediacat.js');
const OR = await import('../server/openrouter.js');
const { estimateFor, soundEstimate, answerApproval } = await import('../server/agent.js');
const { reply, run, toolResults } = await import('./agent-harness.mjs');
const KEY = 'sk_test0123456789abcdef0123456789', opts = { key: KEY };
const sig = () => new AbortController().signal;
const on = () => { S.setSourceKey('elevenlabs-api', KEY); S.setSourceOn('elevenlabs-api', true); };
const off = () => { S.setSourceOn('elevenlabs-api', false); S.removeSourceKey('elevenlabs-api'); E.clearElLists(); };

test('ElevenLabs is a media-only provider in Settings, on a plan, with its key and no chat models', async () => {
  const def = S.SOURCES['elevenlabs-api'];
  assert.deepEqual([def.name, def.billing, def.media, def.env, def.needsKey], ['ElevenLabs', 'plan', true, 'ELEVENLABS_API_KEY', true]);
  on();
  try {
    const st = (await S.sourceStatus({ versions: false })).find((x) => x.id === 'elevenlabs-api');
    assert.deepEqual([st.on, st.media, st.account, st.models], [true, true, true, 0]);
    assert.deepEqual(await S.sourceModels({ refresh: true }).then((l) => l.filter((m) => m.source === 'elevenlabs-api')), [], 'nothing joins the chat pickers');
    const t = await S.testSource('elevenlabs-api');
    assert.deepEqual([t.ok, t.media, t.plan, t.voices], [true, true, 'Creator', 3]);
  } finally { off(); }
});

test('its plan: the tier, and the month’s credits used, as a window that names its unit and its reset', async () => {
  const a = await E.elAccount(opts);
  assert.equal(a.plan, 'Creator');
  assert.deepEqual(a.windows, [{ label: 'Credits this month', percent: 25, used: 25000, cap: 100000, unit: 'credits', over: false, resetAt: 1798761600000 }]);
  assert.equal(seen.findLast((x) => x.url === '/v1/user/subscription').key, KEY, 'the key goes in xi-api-key');
  assert.equal(S.failureKind(await E.elAccount({ key: 'bad-key-0123456789' }).catch((e) => e)), 'auth');
  const spent = await E.elAccount({ key: 'spent-key-0123456789' }).catch((e) => e);
  assert.equal(spent.kind, 'quota');
  assert.match(spent.message, /credits for this month are used up/);
  await assert.rejects(E.elAccount({}), /Add your ElevenLabs key first/);
});

test('the voice library: every page, own voices first, bad ids left out; a voice is found by name, short name or id', async () => {
  const v = await E.elVoices(opts);
  assert.deepEqual(v.map((x) => x.name), ['Imran Narrator - warm', 'George', 'Sarah']);
  assert.equal(E.voiceIdFor(v, 'george'), 'JBFqnCBsd6RMkjVDRZzb');
  assert.equal(E.voiceIdFor(v, 'Imran Narrator'), 'myclone0001', 'the name before " - "');
  assert.equal(E.voiceIdFor(v, 'EXAVITQu4vr4xnSDxMaL'), 'EXAVITQu4vr4xnSDxMaL');
  assert.equal(E.voiceIdFor(v, 'nobody'), null);
});

test('its speech models: text-to-speech ones only, priced from their credits a character, with the voices', async () => {
  const list = await E.elSpeechModels(opts);
  assert.deepEqual(list.map((m) => [m.id, m.creditsPerChar, m.price[0]]), [['elevenlabs-api/eleven_multilingual_v2', 1, 80], ['elevenlabs-api/eleven_flash_v2_5', 0.5, 40]]);
  assert.deepEqual(list[0].voices, ['Imran Narrator - warm', 'George', 'Sarah']);
  assert.equal(list[0].maxChars, 10000);
  assert.deepEqual(await E.elSpeechModels({}), [], 'no key, no list');
});

test('speech, music and sound effects: what each sends, and audio back', async () => {
  const sp = await E.elSynthesize({ model: 'elevenlabs-api/eleven_flash_v2_5', input: 'Marhaba.', voice: 'George', speed: 1.5 }, sig(), opts);
  assert.match(sp.url, /^data:audio\/mpeg;base64,/);
  const tts = seen.findLast((x) => x.url.startsWith('/v1/text-to-speech/'));
  assert.equal(tts.url, '/v1/text-to-speech/JBFqnCBsd6RMkjVDRZzb?output_format=mp3_44100_128');
  assert.deepEqual(tts.body, { text: 'Marhaba.', model_id: 'eleven_flash_v2_5', voice_settings: { speed: 1.2 } }, 'speed kept within what it takes');
  const before = seen.length;
  await assert.rejects(E.elSynthesize({ model: 'elevenlabs-api/eleven_flash_v2_5', input: 'x', voice: 'Zed' }, sig(), opts), /no voice "Zed" in your library[\s\S]*Nothing was charged/);
  assert.ok(!seen.slice(before).some((x) => x.method === 'POST'), 'an unknown voice never reaches a paid call');
  const mu = await E.elMusic({ model: 'elevenlabs-api/music_v2', prompt: 'calm oud', style: 'ambient', lyrics: 'la la', instrumental: true, seconds: 900 }, sig(), opts);
  assert.equal(mu.secs, 300, 'at most 5 minutes');
  assert.deepEqual(seen.findLast((x) => x.url.startsWith('/v1/music')).body, { prompt: 'calm oud\n\nStyle: ambient', music_length_ms: 300000, model_id: 'music_v2', force_instrumental: true }, 'no lyrics for an instrumental');
  const so = await E.elSound({ text: 'door slams', seconds: 0.1, loop: true, influence: 0.6 }, sig(), opts);
  assert.equal(so.secs, 0.5);
  assert.deepEqual(seen.findLast((x) => x.url.startsWith('/v1/sound-generation')).body, { text: 'door slams', model_id: 'eleven_text_to_sound_v2', duration_seconds: 0.5, loop: true, prompt_influence: 0.6 });
  await E.elSound({ text: 'rain' }, sig(), opts);
  assert.equal(seen.findLast((x) => x.url.startsWith('/v1/sound-generation')).body.duration_seconds, undefined, 'no length: it picks its own');
});

test('the media catalogues: ElevenLabs joins only when switched on; each call goes where its id says', async () => {
  OR.primeCatalogue('speech', [{ id: 'elevenlabs/eleven-flash-v2.5', kind: 'speech', price: [50, 0], voices: ['george'] }]);
  OR.primeCatalogue('music', [{ id: 'google/lyria-3-clip-preview', kind: 'music', perUse: 0.04 }]);
  assert.deepEqual((await M.speechModels()).map((m) => m.id), ['elevenlabs/eleven-flash-v2.5'], 'off: OpenRouter’s only');
  assert.equal(M.soundOn(), false);
  on();
  try {
    assert.deepEqual((await M.speechModels()).map((m) => m.id), ['elevenlabs/eleven-flash-v2.5', 'elevenlabs-api/eleven_multilingual_v2', 'elevenlabs-api/eleven_flash_v2_5']);
    assert.deepEqual((await M.musicModels()).map((m) => m.id), ['google/lyria-3-clip-preview', 'elevenlabs-api/music_v2_5', 'elevenlabs-api/music_v2', 'elevenlabs-api/music_v1']);
    assert.equal(M.soundOn(), true);
    const before = seen.length;
    await M.synthesize({ model: 'elevenlabs-api/eleven_multilingual_v2', input: 'Hi', voice: 'Sarah' }, sig());
    assert.ok(seen.slice(before).some((x) => x.url.startsWith('/v1/text-to-speech/EXAVITQu4vr4xnSDxMaL') && x.key === KEY), 'the saved key is used');
    await M.composeMusic({ model: 'elevenlabs-api/music_v1', prompt: 'a jingle', seconds: 10 }, sig());
    assert.equal(seen.findLast((x) => x.url.startsWith('/v1/music')).body.music_length_ms, 10000);
    // Prices before approval: speech from its credits a character, music by length.
    const T0 = { speech: { voices: {} }, music: {} };
    const sp = await estimateFor('speech', 'elevenlabs-api/eleven_flash_v2_5', { text: 'x'.repeat(1000) }, T0);
    assert.deepEqual([sp.est, sp.basis], [0.04, 'list price']);
    assert.match(sp.detail, /1000 characters \(≈500 credits of your ElevenLabs plan\)/);
    const mu = await estimateFor('music', 'elevenlabs-api/music_v2', { seconds: 120 }, T0);
    assert.deepEqual([mu.est, mu.secs], [0.3, 120]);
    assert.match(mu.detail, /120-second song, from your ElevenLabs plan's credits/);
    assert.equal((await estimateFor('music', 'elevenlabs-api/music_v2', {}, T0)).secs, 30, 'its default length');
  } finally { off(); }
});

test('sound effects: priced by length (its own length counted as 10 s)', () => {
  assert.deepEqual([soundEstimate({ seconds: 30 }).est, soundEstimate({}).est, soundEstimate({ seconds: 99 }).secs], [0.06, 0.02, 30]);
  assert.match(soundEstimate({ seconds: 4, loop: true }).detail, /^a 4-second sound effect, looping, from your ElevenLabs plan's credits$/);
});

test('sound_effect in a reply: offered with 🎵 Music when ElevenLabs is on, approved on its own card, saved as audio', async () => {
  OR.primeCatalogue('music', [{ id: 'test/song', name: 'Song', kind: 'music', perUse: 0.04, length: 'clip' }]);
  OR.primeCatalogue('images', []); OR.primeCatalogue('videos', []); OR.primeCatalogue('speech', []);
  const settings = { approval: 'strict', mediaEnabled: true, videoMode: 'off', tools: { browser: { on: false }, music: { on: true, pick: 'fixed', models: ['test/song'] } } };
  const cards = [], made = [];
  const { bodies } = await run((body, i) => [
    reply('', [['sound_effect', { prompt: 'heavy door slams in a stone hall', seconds: 3, why: 'the scene needs it' }]]),
    reply('Done.')][i], {
    chatId: `el-${Date.now().toString(36)}`, settings, soundOn: () => true,
    makeSound: async (b) => { made.push(b); return { url: 'data:audio/mpeg;base64,AAAA', ms: 3, secs: b.seconds }; },
    onEvent: (e, id) => { if (e.t === 'approval') { cards.push(e); setTimeout(() => answerApproval(id, e.id, { approve: true }), 10); } } });
  const tool = bodies[0].tools.find((t) => t.function.name === 'sound_effect');
  assert.ok(tool, 'offered');
  assert.match(bodies[0].messages[0].content, /sound_effect \(sound effects\)/);
  assert.deepEqual(cards.map((c) => [c.tool, c.model, c.est, c.options.length]), [['sound_effect', 'elevenlabs-api/eleven_text_to_sound_v2', 0.006, 1]]);
  assert.deepEqual(made, [{ text: 'heavy door slams in a stone hall', seconds: 3, loop: false, influence: undefined }]);
  assert.match(String(toolResults(bodies[1]).at(-1)), /Sound effect made on ElevenLabs \(≈\$0\.0060 of your plan's credits, 3 ms, 3 s\)[\s\S]*assets\/generated\//);
  // ElevenLabs off: no tool.
  const offRun = await run(() => reply('Done.'), { settings, soundOn: () => false });
  assert.ok(!offRun.bodies[0].tools.some((t) => t.function.name === 'sound_effect'));
});

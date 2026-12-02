// Copyright 2026 The QuorX authors. SPDX-License-Identifier: Apache-2.0
// ElevenLabs on the user's own plan, with the key saved for it in ⚙ Settings → Providers: voices for speak, read
// aloud and the assistant, Eleven Music for compose_music, and sound effects (sound_effect). Every call is paid from
// the plan's monthly credits, not from OpenRouter. Docs: elevenlabs.io/docs/api-reference.
//   - Model ids are `elevenlabs-api/<model_id>`, so the media tools (agent.js) and mediacat.js know where a call goes.
//     (OpenRouter's `elevenlabs/…` models are other ids and keep running there.)
//   - The key goes in the xi-api-key header. GET /v1/user/subscription is free: it is the key check and the plan
//     panel (the tier, credits used of the month's and when they reset).
//   - Speech models come from GET /v1/models (can_do_text_to_speech), each with its credits per character
//     (model_rates.character_cost_multiplier). The voices are the account's own library from GET /v2/voices: cloned,
//     designed and saved voices as well as ElevenLabs' premade ones. A voice is named in calls; the id is looked up.
//   - Speech: POST /v1/text-to-speech/{voice_id}. Music: POST /v1/music (prompt + music_length_ms). Sound effects:
//     POST /v1/sound-generation. Each answers with the audio itself (mp3).
//   - Prices: a plan call costs credits, so QuorX counts each one at ElevenLabs' public API list price toward chat
//     budgets (speech $0.08 per 1,000 characters at one credit a character, music $0.15 and sound $0.12 a minute).

export const EL_ID = 'elevenlabs-api';
const PREFIX = `${EL_ID}/`;
export const isElModel = (id) => String(id || '').startsWith(PREFIX);
const bare = (id) => String(id || '').slice(PREFIX.length);
const NAME = 'ElevenLabs';
export const EL_BASE = process.env.QX_ELEVENLABS_BASE || 'https://api.elevenlabs.io'; // tests point it at a fake server

// ---------- requests ----------
async function call(base, path, { key, method = 'GET', body, signal, ms = 60000, raw = false } = {}) {
  if (!key) throw Object.assign(new Error(`Add your ${NAME} key first (⚙ Settings → Providers → ${NAME}).`), { kind: 'auth' });
  const sig = signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms);
  const r = await fetch(`${base || EL_BASE}${path}`, { method, signal: sig, headers: { 'xi-api-key': key, 'User-Agent': 'QuorX', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(raw ? { Accept: 'audio/mpeg' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  if (raw && r.ok) return r;
  const t = await r.text();
  let j = null; try { j = JSON.parse(t); } catch { /* not JSON */ }
  if (!r.ok) throw elError(r.status, j, t, Number(r.headers.get('retry-after')) || 0);
  return j ?? {};
}
/** An ElevenLabs error ({ detail: { status, message } }, a detail string, or FastAPI's list) as one Error with a kind. */
export function elError(status, j, text = '', retryAfter = 0) {
  const d = j?.detail;
  const code = String((d && typeof d === 'object' && !Array.isArray(d) && d.status) || '');
  const msg = String((typeof d === 'string' && d) || (Array.isArray(d) && d.map((x) => x?.msg).filter(Boolean).join('; ')) || d?.message || j?.message
    || (/^\s*</.test(text) ? '' : text.slice(0, 300)) || `HTTP ${status}`).slice(0, 400);
  // Running out of credits comes as a 401 with quota_exceeded, so the code is read before the status.
  const kind = status === 402 || /quota_exceeded|insufficient|payment/.test(code) ? 'quota'
    : status === 401 || status === 403 || /invalid_api_key|missing_permissions/.test(code) ? 'auth' : status === 429 ? 'rate' : undefined;
  const hint = kind === 'quota' ? ' Your plan’s credits for this month are used up, or this needs a higher plan.'
    : /missing_permissions/.test(code) ? ' The key lacks a permission: in ElevenLabs → API keys, allow text to speech, sound effects, music, voices and user read.' : '';
  return Object.assign(new Error(`${NAME}: ${msg}${hint}`), { status, code, retryAfter, ...(kind ? { kind } : {}) });
}

// ---------- the plan (free to ask; the key check too) ----------
const tierName = (t) => String(t || '').replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\bTier\b/i, '').trim().slice(0, 40);
/**
 * The plan in the shape the ⚙ Providers plan panel reads (sources.js sourceAccount): the tier, and the month's credits
 * as a window (used of the limit, when they reset). Credits are not money, so the window names its unit.
 */
export async function elAccount({ key, base } = {}) {
  const j = await call(base, '/v1/user/subscription', { key, ms: 15000 });
  const used = Math.max(0, Number(j.character_count) || 0), cap = Math.max(0, Number(j.character_limit) || 0);
  const reset = Number(j.next_character_count_reset_unix) || 0;
  const percent = cap ? Math.max(0, Math.min(100, (used / cap) * 100)) : 0;
  return {
    plan: tierName(j.tier) || null, status: String(j.status || ''),
    windows: cap ? [{ label: 'Credits this month', percent, used, cap, unit: 'credits', over: used >= cap, resetAt: reset ? reset * 1000 : null }] : [],
    checked: Date.now(),
  };
}

// ---------- lists (an hour; the voices ten minutes, so a new clone shows soon) ----------
const lists = new Map(); // `${what}|${key tail}` → { at, p }
export function clearElLists() { lists.clear(); }
function cachedList(what, key, ttl, load) {
  const k = `${what}|${String(key || '').slice(-8)}`;
  const c = lists.get(k);
  if (c && Date.now() - c.at < ttl) return c.p;
  const p = load();
  lists.set(k, { at: Date.now(), p });
  p.catch(() => lists.delete(k));
  return p;
}
const words = (s, n = 200) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

/** The account's voices: [{ id, name, category, labels }], its own (cloned, designed, saved) first. */
export function elVoices({ key, base } = {}) {
  return cachedList('voices', key, 600e3, async () => {
    const out = [];
    let token = '';
    for (let page = 0; page < 5; page++) {
      const j = await call(base, `/v2/voices?page_size=100&include_total_count=false${token ? `&next_page_token=${encodeURIComponent(token)}` : ''}`, { key, ms: 20000 });
      for (const v of Array.isArray(j.voices) ? j.voices : []) {
        if (!/^[\w-]{6,64}$/.test(String(v?.voice_id || ''))) continue;
        out.push({ id: v.voice_id, name: words(v.name, 60) || v.voice_id, category: String(v.category || ''), labels: v.labels && typeof v.labels === 'object' ? v.labels : {} });
      }
      if (!j.has_more || !j.next_page_token) break;
      token = String(j.next_page_token);
    }
    const own = (v) => (v.category === 'premade' ? 1 : 0);
    return out.sort((a, b) => own(a) - own(b));
  });
}
/**
 * A voice's id from a name or an id: exact name (any case), else a name that starts with it ("George" for "George -
 * warm narrator"), else an id itself. Null when none fits.
 */
export function voiceIdFor(voices, want) {
  const w = String(want || '').trim().toLowerCase();
  if (!w) return null;
  const hit = voices.find((v) => v.name.toLowerCase() === w) || voices.find((v) => v.id.toLowerCase() === w)
    || voices.find((v) => v.name.toLowerCase().split(/\s+[-–—(|]\s*|\s*[-–—(|]\s+/)[0] === w) || voices.find((v) => v.name.toLowerCase().startsWith(w));
  return hit ? hit.id : null;
}

// $ per million characters at one credit a character (ElevenLabs' API list: $0.08 per 1,000).
const USD_PER_M_CHARS = 80;
/** Its speech models in the shape of OpenRouter's speech catalogue (openrouter.js speechModels), with the voices. */
export async function elSpeechModels({ key, base } = {}) {
  if (!key) return [];
  const [models, voices] = await Promise.all([
    cachedList('models', key, 3600e3, () => call(base, '/v1/models', { key, ms: 20000 })),
    elVoices({ key, base }).catch(() => []),
  ]);
  const names = [...new Set(voices.map((v) => v.name))];
  return (Array.isArray(models) ? models : []).filter((m) => m?.can_do_text_to_speech && /^[\w.-]{1,80}$/.test(String(m.model_id || '')) && !m.requires_alpha_access)
    .map((m) => {
      const mult = Number(m.model_rates?.character_cost_multiplier);
      const credits = Number.isFinite(mult) && mult > 0 && mult < 20 ? mult : 1;
      const langs = Array.isArray(m.languages) ? m.languages.length : 0;
      const max = Number(m.maximum_text_length_per_request) || 0;
      return {
        id: PREFIX + m.model_id, name: `${words(m.name, 60) || m.model_id}`, kind: 'speech', source: EL_ID, created: 0, ctx: null,
        in: ['text'], out: ['speech'], price: [USD_PER_M_CHARS * credits, 0], creditsPerChar: credits, voices: names, voiceCount: voices.length,
        ...(max ? { maxChars: max } : {}),
        desc: `${words(m.description) || 'Text to speech.'} On your ${NAME} plan: ${credits} credit${credits === 1 ? '' : 's'} a character${langs ? `, ${langs} languages` : ''}; ${voices.length} voices from your library.`,
      };
    });
}

// Eleven Music (POST /v1/music): the models its docs name, newest first. 3 seconds to 5 minutes a song.
const MUSIC = [['music_v2_5', 'Eleven Music v2.5'], ['music_v2', 'Eleven Music v2'], ['music_v1', 'Eleven Music v1']];
export const MUSIC_USD_PER_MIN = 0.15;
export const SOUND_USD_PER_MIN = 0.12;
export const MUSIC_SECS = { min: 3, max: 300, dflt: 30 };
export const SOUND_SECS = { min: 0.5, max: 30, dflt: 5 };
/** Its music models in the shape of the music catalogue (openrouter.js musicModels), priced by length. */
export async function elMusicModels({ key } = {}) {
  if (!key) return [];
  return MUSIC.map(([id, name]) => ({
    id: PREFIX + id, name, kind: 'music', source: EL_ID, created: 0, ctx: null, in: ['text'], out: ['audio'], price: [0, 0],
    perMinute: MUSIC_USD_PER_MIN, length: `${MUSIC_SECS.min} s to ${MUSIC_SECS.max / 60} min, as asked (seconds)`, lengths: MUSIC_SECS,
    desc: `Songs and instrumentals from a description, with lyrics if given. On your ${NAME} plan, paid from its credits (about $${MUSIC_USD_PER_MIN} a minute at the API list price).`,
  }));
}
/** The price of a clip of `secs` seconds at `perMinute`. */
export const minutePrice = (perMinute, secs) => Math.round(perMinute * (Math.max(0, Number(secs) || 0) / 60) * 1e6) / 1e6;
/** A length in seconds within { min, max }, else the default. */
export function clampSecs(v, { min, max, dflt }) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.max(min, Math.min(max, n)) : dflt;
}

// ---------- making audio ----------
async function audioOf(r) {
  const buf = Buffer.from(await r.arrayBuffer());
  if (!buf.length) throw new Error(`${NAME}: the audio came back empty`);
  const mime = String(r.headers.get('content-type') || '').split(';')[0];
  return { buf, mime: /^audio\//.test(mime) ? mime : 'audio/mpeg' };
}
const MP3 = '?output_format=mp3_44100_128';

/**
 * Text read aloud. Takes what openrouter.js synthesize takes ({ model, input, voice, speed }) and returns what it
 * returns ({ url: dataUrl, ms, bytes }). A voice name not in the library fails before anything is charged.
 */
export async function elSynthesize({ model, input, voice, speed }, signal, { key, base } = {}) {
  const t = Date.now();
  const voices = await elVoices({ key, base });
  const id = voiceIdFor(voices, voice) || (!voice ? voices[0]?.id : null);
  if (!id) throw Object.assign(new Error(`${NAME}: no voice "${voice}" in your library. Your voices: ${voices.slice(0, 30).map((v) => v.name).join(', ')}. Nothing was charged.`), { kind: 'input' });
  const s = Number(speed);
  const body = { text: String(input || '').slice(0, 10000), model_id: bare(model), ...(Number.isFinite(s) && s > 0 && s !== 1 ? { voice_settings: { speed: Math.max(0.7, Math.min(1.2, s)) } } : {}) };
  const r = await call(base, `/v1/text-to-speech/${encodeURIComponent(id)}${MP3}`, { key, method: 'POST', body, signal, ms: 180e3, raw: true });
  const { buf, mime } = await audioOf(r);
  return { url: `data:${mime};base64,${buf.toString('base64')}`, ms: Date.now() - t, bytes: buf.length, generationId: r.headers.get('request-id') || null };
}

/** Eleven Music takes one prompt: the description, with the style, the name and the words to sing folded in. */
export function elMusicPrompt({ prompt, lyrics, title, style, instrumental }) {
  return [String(prompt || '').trim(), style && `Style: ${String(style).trim()}`, title && `Title: ${String(title).trim()}`,
    instrumental !== true && lyrics && `Lyrics:\n${String(lyrics).trim()}`].filter(Boolean).join('\n\n').slice(0, 4100);
}
/** A song. Takes compose_music's fields plus seconds; returns what openrouter.js composeMusic returns. */
export async function elMusic({ model, prompt, lyrics, title, style, instrumental, seconds }, signal, { key, base } = {}) {
  const t = Date.now();
  const secs = clampSecs(seconds, MUSIC_SECS);
  const body = { prompt: elMusicPrompt({ prompt, lyrics, title, style, instrumental }), music_length_ms: Math.round(secs * 1000), model_id: bare(model), ...(instrumental === true ? { force_instrumental: true } : {}) };
  const r = await call(base, `/v1/music${MP3}`, { key, method: 'POST', body, signal, ms: 10 * 60e3, raw: true });
  const { buf, mime } = await audioOf(r);
  return { url: `data:${mime};base64,${buf.toString('base64')}`, usage: {}, ms: Date.now() - t, bytes: buf.length, secs };
}

/** A sound effect: { text, seconds (0.5–30, or none for its own length), loop, influence (0–1) } → { url, ms, bytes, secs }. */
export async function elSound({ text, seconds, loop, influence }, signal, { key, base } = {}) {
  const t = Date.now();
  const secs = seconds == null || seconds === '' ? null : clampSecs(seconds, SOUND_SECS);
  const inf = Number(influence);
  const body = { text: String(text || '').slice(0, 1000), model_id: 'eleven_text_to_sound_v2', ...(secs ? { duration_seconds: secs } : {}), ...(loop === true ? { loop: true } : {}),
    ...(Number.isFinite(inf) && inf >= 0 && inf <= 1 ? { prompt_influence: inf } : {}) };
  const r = await call(base, `/v1/sound-generation${MP3}`, { key, method: 'POST', body, signal, ms: 180e3, raw: true });
  const { buf, mime } = await audioOf(r);
  return { url: `data:${mime};base64,${buf.toString('base64')}`, ms: Date.now() - t, bytes: buf.length, secs };
}

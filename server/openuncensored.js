// Copyright 2026 The QuorX authors. SPDX-License-Identifier: Apache-2.0
// OpenUncensored's pictures and videos, with the key saved for it in ⚙ Settings → Providers (its chat models run as
// an API source: directapi.js). Docs: openuncensored.com/docs.
//   - Model ids are `openuncensored-api/<model>`, so the media tools (agent.js) and mediacat.js know where a call goes.
//   - Its lists are public (no key): GET /v1/images/models and /v1/videos/models, each with its prices.
//   - Pictures answer at once (OpenAI's Images API, b64_json). A model whose operations include `edit` also works
//     from reference pictures (POST /v1/images/edits with a JSON `images` array of data URLs).
//   - Videos animate a start picture (image-to-video only): POST /v1/videos, poll GET /v1/videos/{id} until
//     completed, then download /v1/videos/{id}/content. A failed clip costs nothing.

export const OU_ID = 'openuncensored-api';
const PREFIX = `${OU_ID}/`;
export const isOuModel = (id) => String(id || '').startsWith(PREFIX);
const bare = (id) => String(id || '').slice(PREFIX.length);
const NAME = 'OpenUncensored';

// ---------- requests ----------
async function call(url, { key, method = 'GET', body, signal, ms = 60000, raw = false, needKey = true } = {}) {
  if (needKey && !key) throw Object.assign(new Error(`Add your ${NAME} key first (⚙ Settings → Providers → ${NAME}).`), { kind: 'auth' });
  const sig = signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms);
  const r = await fetch(url, { method, signal: sig, headers: { ...(key ? { Authorization: `Bearer ${key}` } : {}), 'User-Agent': 'QuorX', 'X-Title': 'QuorX', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  if (raw && r.ok) return r;
  const t = await r.text();
  let j = null; try { j = JSON.parse(t); } catch { /* not JSON */ }
  if (!r.ok || (j?.error && typeof j.error === 'object' && !j.status)) {
    const e = j?.error && typeof j.error === 'object' ? j.error : {};
    const msg = String(e.message || j?.message || (/^\s*</.test(t) ? '' : t.slice(0, 300)) || `HTTP ${r.status}`).slice(0, 400);
    const kind = r.status === 401 || r.status === 403 ? 'auth' : r.status === 402 ? 'quota' : r.status === 429 ? 'rate' : undefined;
    throw Object.assign(new Error(`${NAME}: ${msg}`), { status: r.status, code: e.code, retryAfter: Number(r.headers.get('retry-after')) || 0, ...(kind ? { kind } : {}) });
  }
  return j ?? {};
}
const wait = (ms, signal) => new Promise((ok, no) => {
  const k = setTimeout(ok, ms);
  signal?.addEventListener('abort', () => { clearTimeout(k); no(new Error('aborted')); }, { once: true });
});
// Tests poll faster (QX_OU_POLL_MS).
const POLL_MS = Number(process.env.QX_OU_POLL_MS) || 0;
const usdOf = (x) => (Number.isFinite(Number(x)) && Number(x) >= 0 && Number(x) < 100 ? Number(x) : undefined);

// ---------- model lists ----------
const lists = new Map(); // `${what}|${base}` → { at, p }
export function clearOuLists() { lists.clear(); }
function listOf(what, base) {
  const k = `${what}|${base}`;
  const c = lists.get(k);
  if (c && Date.now() - c.at < 3600e3) return c.p;
  const p = call(`${base}/${what}/models`, { needKey: false, ms: 20000 })
    .then((j) => (Array.isArray(j?.data) ? j.data : []).filter((m) => /^[\w.:@+-]{1,120}$/.test(String(m?.id || ''))));
  lists.set(k, { at: Date.now(), p });
  p.catch(() => lists.delete(k));
  return p;
}
const fromOu = { source: OU_ID, created: 0, ctx: null, price: [0, 0] };
const words = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 200);
const editsOf = (m) => (Array.isArray(m.operations) && m.operations.includes('edit') ? Math.max(1, Math.min(10, Number(m.max_input_images) || 1)) : 0);

/** Its picture models, in the shape of OpenRouter's image catalogue (openrouter.js imageModels), with its prices. */
export async function ouImageModels({ base }) {
  const list = await listOf('images', base);
  return list.map((m) => {
    const perImage = usdOf(m.price_per_image_usd) ?? null, refs = editsOf(m);
    return {
      ...fromOu, id: PREFIX + m.id, name: words(m.name) || m.id, kind: 'image', perImage, ...(perImage ? {} : { priceUnknown: true }),
      in: refs ? ['text', 'image'] : ['text'], out: ['image'], params: refs ? { input_references: { type: 'range', min: 0, max: refs } } : {},
      desc: `${words(m.description) || 'Pictures'} On ${NAME}${perImage ? `, $${perImage} a picture` : ''}${refs ? `; works from up to ${refs} reference picture${refs > 1 ? 's' : ''}` : ''}.`,
    };
  });
}
/** Its video models (each animates a start picture), in the shape of OpenRouter's video catalogue, with its prices. */
export async function ouVideoModels({ base }) {
  const list = await listOf('videos', base);
  return list.map((m) => {
    const perClip = usdOf(m.price_per_clip_usd);
    // Its exact price for each length and size; agent.js videoPrice reads it before the flat price per clip.
    const priceTable = (Array.isArray(m.prices) ? m.prices : []).filter((p) => Number(p?.seconds) > 0 && usdOf(p?.usd) !== undefined)
      .map((p) => ({ seconds: Number(p.seconds), resolution: p.resolution ? String(p.resolution) : null, usd: Number(p.usd) }));
    const durations = (Array.isArray(m.seconds) ? m.seconds : []).map(Number).filter((s) => s > 0 && s <= 60);
    const resolutions = (Array.isArray(m.resolutions) ? m.resolutions : []).map(String).filter((r) => /^\d{3,4}p$/i.test(r));
    return {
      ...fromOu, id: PREFIX + m.id, name: words(m.name) || m.id, kind: 'video', ...(perClip !== undefined || priceTable.length ? {} : { priceUnknown: true }),
      in: ['text', 'image'], out: ['video'], skus: perClip !== undefined ? { per_clip: String(perClip) } : {}, priceTable,
      resolutions, durations, aspects: [], frames: ['first_frame'], needsFrame: m.input_image === 'required', audio: false, seed: false, refMedia: [],
      desc: `${words(m.description) || 'Videos from a picture.'} On ${NAME}; it needs a start picture${m.audio ? ' and makes its own sound' : ''}.`,
    };
  });
}
/** The price of one clip from its table: the exact length and size, else the nearest length at that size. */
export function tablePrice(table, res, secs) {
  const rows = (table || []).filter((p) => !p.resolution || !res || p.resolution === res);
  const pool = rows.length ? rows : table || [];
  if (!pool.length) return null;
  return pool.reduce((a, b) => (Math.abs(b.seconds - secs) < Math.abs(a.seconds - secs) ? b : a)).usd;
}

// ---------- pictures ----------
// Its sizes (OpenAI's): a square, a portrait and a landscape.
export function sizeFor(aspect) {
  const m = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(String(aspect || ''));
  if (!m) return '1024x1024';
  const r = Number(m[1]) / Number(m[2]);
  return r > 1.15 ? '1536x1024' : r < 0.87 ? '1024x1536' : '1024x1024';
}
/**
 * One picture. body: what agent.js builds for OpenRouter's Image API ({ model, prompt, aspect_ratio, input_references }).
 * Returns what generateImage in openrouter.js returns: { images: [dataUrl], usage: { cost? }, ms }.
 */
export async function ouImage(body, signal, { key, base }) {
  const t = Date.now(), model = bare(body.model);
  const req = { model, prompt: String(body.prompt || '').slice(0, 8000), n: 1, size: sizeFor(body.aspect_ratio), response_format: 'b64_json' };
  const refs = (body.input_references || []).map((r) => r?.image_url?.url).filter((u) => /^(data:image\/|https:\/\/)/i.test(String(u || '')));
  const at = refs.length ? 'edits' : 'generations';
  if (refs.length) req.images = refs.slice(0, 10);
  // Pictures can take up to 4 minutes on its API host.
  const j = await call(`${base}/images/${at}`, { key, method: 'POST', body: req, signal, ms: 5 * 60e3 });
  const d = (Array.isArray(j?.data) ? j.data : []).find((x) => x?.b64_json || x?.url);
  if (!d) throw new Error(`${NAME}: no picture returned`);
  let url = d.b64_json ? `data:image/png;base64,${d.b64_json}` : String(d.url);
  if (/^https:\/\//i.test(url)) {
    const r = await fetch(url, { signal }).catch(() => null);
    if (!r?.ok) throw new Error(`${NAME}: picture download failed`);
    const mime = String(r.headers.get('content-type') || '').split(';')[0];
    url = `data:${/^image\//.test(mime) ? mime : 'image/png'};base64,${Buffer.from(await r.arrayBuffer()).toString('base64')}`;
  } else if (d.b64_json) {
    // Its pictures can be JPEG or WebP: the first bytes say which.
    const head = Buffer.from(String(d.b64_json).slice(0, 24), 'base64');
    const mime = head[0] === 0xff && head[1] === 0xd8 ? 'image/jpeg' : head.slice(8, 12).toString() === 'WEBP' ? 'image/webp' : 'image/png';
    url = `data:${mime};base64,${d.b64_json}`;
  }
  const cost = usdOf(j?.ou?.price_usd ?? j?.ou?.cost_usd);
  return { images: [url], usage: { ...(cost !== undefined ? { cost } : {}) }, ms: Date.now() - t };
}

// ---------- videos ----------
/** The request body for one clip. firstUrl: the start picture as a data or https URL. */
export function ouVideoBody(body, firstUrl, spec = null) {
  const req = { model: bare(body.model), prompt: String(body.prompt || '').slice(0, 4000), image: firstUrl };
  const secs = Math.round(Number(body.duration)) || 0;
  if (secs) req.seconds = spec?.durations?.length ? spec.durations.reduce((a, b) => (Math.abs(b - secs) < Math.abs(a - secs) ? b : a)) : secs;
  // A size only where the model lists it (Ovi lists none and keeps its own).
  if (body.resolution && (!spec || spec.resolutions?.includes(String(body.resolution)))) req.resolution = String(body.resolution);
  return req;
}
/**
 * One clip. body: what video.js videoBody builds (frame_images carries the start picture). Returns what generateVideo
 * in openrouter.js returns: { url: dataUrl, usage: { cost? }, ms, bytes }.
 */
export async function ouVideo(body, signal, onStatus, { key, base }, spec = null) {
  const t = Date.now();
  const first = body.frame_images?.find((f) => f.frame_type === 'first_frame')?.image_url?.url;
  if (!first) throw new Error(`${NAME}: ${bare(body.model)} needs a start picture (it animates a picture into a clip). Nothing was charged.`);
  const job = await call(`${base}/videos`, { key, method: 'POST', body: ouVideoBody(body, first, spec), signal, ms: 120000 });
  if (!job?.id) throw new Error(`${NAME}: the video wasn't started (no id returned)`);
  const url = `${base}/videos/${encodeURIComponent(job.id)}`, every = POLL_MS || 6000, limit = 20 * 60e3;
  let st = job;
  for (;;) {
    if (st.status === 'completed') break;
    if (st.status === 'failed') throw new Error(`${NAME}: ${st.error?.message || st.error || 'the video failed'} (nothing was charged)`);
    if (Date.now() - t > limit) throw new Error(`${NAME}: the video timed out after ${Math.round(limit / 60000)} minutes`);
    await wait(every, signal);
    try { st = await call(url, { key, signal, ms: 30000 }); } catch (e) {
      if (e.status === 429 || e.status >= 500 || e.name === 'TimeoutError') continue;
      throw e;
    }
    onStatus?.(st.status, Date.now() - t, st.progress);
  }
  const r = await call(`${url}/content`, { key, signal, ms: 300000, raw: true }).catch(async (e) => {
    if (!st?.ou?.download_url) throw e;
    const d = await fetch(st.ou.download_url, { signal });
    if (!d.ok) throw e;
    return d;
  });
  const buf = Buffer.from(await r.arrayBuffer());
  if (!buf.length) throw new Error(`${NAME}: the video came back empty`);
  const cost = usdOf(st?.ou?.price_usd);
  return { url: `data:video/mp4;base64,${buf.toString('base64')}`, usage: { ...(cost !== undefined ? { cost } : {}) }, ms: Date.now() - t, bytes: buf.length };
}

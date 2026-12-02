// Copyright 2026 The QuorX authors. SPDX-License-Identifier: Apache-2.0
// The media catalogues the tools and pickers use: OpenRouter's pictures, videos, music and voices, plus those of each
// media source the user switched on with a key (ToAPIs: toapis.js; OpenUncensored: openuncensored.js; ElevenLabs:
// elevenlabs.js). A model id says where a call goes: `toapis-api/…` runs on ToAPIs, `openuncensored-api/…` on
// OpenUncensored, `elevenlabs-api/…` on ElevenLabs, anything else on OpenRouter. A source that fails to list leaves
// the other lists as they are.
import * as OR from './openrouter.js';
import { sourceOn, keyFor, baseFor } from './sources.js';
import { TOAPIS_ID, isToapisModel, toapisImageModels, toapisVideoModels, toapisMusicModels, toapisImage, toapisVideo, toapisMusic } from './toapis.js';
import { OU_ID, isOuModel, ouImageModels, ouVideoModels, ouImage, ouVideo } from './openuncensored.js';
import { EL_ID, isElModel, elSpeechModels, elMusicModels, elSynthesize, elMusic, elSound } from './elevenlabs.js';

const creds = (id) => ({ key: keyFor(id)?.key, base: baseFor(id) });
const withSources = async (orList, extra) => {
  const on = extra.filter(([id]) => sourceOn(id));
  if (!on.length) return orList;
  const own = await orList.catch(() => []); // OpenRouter down: the sources' models still show
  const more = await Promise.all(on.map(([id, list]) => list(creds(id)).catch(() => [])));
  return [...own, ...more.flat()];
};

export const imageModels = () => withSources(OR.imageModels(), [[TOAPIS_ID, toapisImageModels], [OU_ID, ouImageModels]]);
export const videoModels = () => withSources(OR.videoModels(), [[TOAPIS_ID, toapisVideoModels], [OU_ID, ouVideoModels]]);
export const musicModels = () => withSources(OR.musicModels(), [[TOAPIS_ID, toapisMusicModels], [EL_ID, elMusicModels]]);
export const speechModels = () => withSources(OR.speechModels(), [[EL_ID, elSpeechModels]]);

export const generateImage = (body, signal) => (isToapisModel(body?.model) ? toapisImage(body, signal, creds(TOAPIS_ID))
  : isOuModel(body?.model) ? ouImage(body, signal, creds(OU_ID)) : OR.generateImage(body, signal));
export const generateVideo = async (body, signal, onStatus) => {
  if (isToapisModel(body?.model)) return toapisVideo(body, signal, onStatus, creds(TOAPIS_ID));
  if (isOuModel(body?.model)) {
    // Its lengths and sizes (from the cached list), so a clip asks only for what the model offers.
    const spec = (await ouVideoModels(creds(OU_ID)).catch(() => [])).find((m) => m.id === body.model) || null;
    return ouVideo(body, signal, onStatus, creds(OU_ID), spec);
  }
  return OR.generateVideo(body, signal, onStatus);
};
export const composeMusic = (args, signal) => (isToapisModel(args?.model) ? toapisMusic(args, signal, creds(TOAPIS_ID))
  : isElModel(args?.model) ? elMusic(args, signal, creds(EL_ID)) : OR.composeMusic(args, signal));
export const synthesize = (args, signal) => (isElModel(args?.model) ? elSynthesize(args, signal, creds(EL_ID)) : OR.synthesize(args, signal));
/** Sound effects run on ElevenLabs only: whether it is on, and one effect. */
export const soundOn = () => sourceOn(EL_ID);
export const makeSound = (args, signal) => elSound(args, signal, creds(EL_ID));

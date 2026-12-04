// 영상 원본 파일(.canvavideo, 영상 계약 §6). 자체 STORE ZIP: manifest.json, project.json, media/<id>.mp4|.mov|.webm, memes/<id>.webp,
// sounds/<id>.wav(압축 없음). 내장 밈·효과음·음악은 ID로만 참조하므로 넣지 않는다. 사용자 밈과 사용자 소리(2026-12-04)는 다른 컴퓨터에서도
// 열리도록 바이트를 넣는다. 열기는 검사를 모두 통과한 뒤에만 새 작품 후보를 돌려준다.
import { readImageHeader, sha256Hex } from '../assets/imageHeader';
import { fail, type Failure } from '../domain/types';
import { VIDEO_LIMITS, VIDEO_SCHEMA_VERSION } from '../domain/videoLimits';
import { storedVideoProject } from '../domain/videoProject';
import type { BuiltinCatalog, Media, MediaMime, UserMeme, VideoProject } from '../domain/videoTypes';
import { validateVideoProject } from '../domain/videoValidate';
import { mediaId } from '../storage/mediaHash';
import { readStoreZip, writeStoreZip } from '../storage/storeZip';
import { referencedMedia } from './videoDatabase';
import { soundId, wavMatches } from './wav';

export const VIDEO_FORMAT = 'canvavideo';
const EXTENSION: Record<MediaMime, string> = { 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm' };
const MEDIA_ENTRY = /^media\/([0-9a-f]{64})\.(mp4|mov|webm)$/;
const MEME_ENTRY = /^memes\/([0-9a-f]{64})\.webp$/;
const SOUND_ENTRY = /^sounds\/([0-9a-f]{64})\.wav$/;
export const soundEntryName = (id: string) => `sounds/${id}.wav`;
const invalid = (message: string) => fail('INVALID_VALUE', message);
export const mediaEntryName = (media: Media) => `media/${media.id}.${EXTENSION[media.mime]}`;
export const memeEntryName = (meme: UserMeme) => `memes/${meme.id}.webp`;

export type MediaResolver = (id: string) => Promise<Blob | undefined>;

// 원본 파일 예상 크기(영상·사용자 밈·사용자 소리 바이트 합 + 1MiB). 저장 전에 보여 주고 확인을 받는다.
export const expectedFileBytes = (project: VideoProject) => referencedMedia(project).reduce((sum, media) => sum + media.byteLength, 0)
  + (project.memeManifest ?? []).reduce((sum, meme) => sum + meme.byteLength, 0) + (project.soundManifest ?? []).reduce((sum, sound) => sum + sound.byteLength, 0) + 1024 * 1024;

// resolveMeme: 사용자 밈 바이트. sounds: 사용자 소리 바이트(OPFS sounds/). 작품이 쓰는데 바이트가 없으면 저장하지 않는다(ASSET_MISSING).
export async function serializeVideoProject(project: VideoProject, resolve: MediaResolver, options: { forceZip64?: boolean; signal?: AbortSignal; resolveMeme?: MediaResolver; sounds?: MediaResolver } = {}): Promise<{ ok: true; blob: Blob } | Failure> {
  const media = referencedMedia(project);
  // ZIP64 대용량 시험 전까지의 임시 상한(계약 §6).
  if (media.reduce((sum, item) => sum + item.byteLength, 0) > VIDEO_LIMITS.originalFileMediaBytes) return fail('LIMIT_EXCEEDED', '영상이 커서 원본 파일로 저장할 수 없어요. 이 컴퓨터에는 자동 저장돼 있어요.');
  const entries = [
    { name: 'manifest.json', blob: new Blob([JSON.stringify({ format: VIDEO_FORMAT, schemaVersion: VIDEO_SCHEMA_VERSION })]) },
    { name: 'project.json', blob: new Blob([JSON.stringify({ ...storedVideoProject(project), mediaManifest: media })]) },
  ];
  for (const item of media) {
    const blob = await resolve(item.id);
    if (!blob || blob.size !== item.byteLength) return fail('ASSET_MISSING', '영상 자료를 찾을 수 없어 저장하지 못했어요.');
    entries.push({ name: mediaEntryName(item), blob });
  }
  for (const meme of project.memeManifest ?? []) {
    const blob = await options.resolveMeme?.(meme.id);
    if (!blob || blob.size !== meme.byteLength) return fail('ASSET_MISSING', '밈 자료를 찾을 수 없어 저장하지 못했어요.');
    entries.push({ name: memeEntryName(meme), blob });
  }
  for (const sound of project.soundManifest ?? []) {
    const blob = await options.sounds?.(sound.id);
    if (!blob || blob.size !== sound.byteLength) return fail('ASSET_MISSING', '내 효과음 파일을 찾을 수 없어 저장하지 못했어요.');
    entries.push({ name: soundEntryName(sound.id), blob });
  }
  try { return { ok: true, blob: await writeStoreZip(entries, options) }; }
  catch (error) { return error instanceof DOMException && error.name === 'AbortError' ? fail('CANCELLED', '원본 저장을 멈췄어요.') : fail('EXPORT_FAILED', '원본 파일을 만들지 못했어요.'); }
}

async function readJson(blob: Blob): Promise<{ value: unknown } | { tooBig: true } | { broken: true }> {
  if (blob.size > VIDEO_LIMITS.zipJsonBytes) return { tooBig: true };
  try { return { value: JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await blob.arrayBuffer())) as unknown }; }
  catch { return { broken: true }; }
}

export type VideoCandidate = { ok: true; project: VideoProject; media: Map<string, Blob>; memes: Map<string, Blob>; sounds: Map<string, Blob> };

// 새 작품 후보를 돌려준다. 영상 항목은 해시를 다시 계산해 파일명·문서와 비교한다. 바이트를 저장소에 넣는 일은 부르는 쪽이 한다.
export async function deserializeVideoProject(file: Blob, newId: () => string, catalog: BuiltinCatalog, signal?: AbortSignal): Promise<VideoCandidate | Failure> {
  const read = await readStoreZip(file, VIDEO_LIMITS.zipEntries).catch(() => ({ ok: false as const, reason: 'read' }));
  if (!read.ok) return read.reason === 'too-many' ? fail('LIMIT_EXCEEDED', '작품 파일 안의 항목이 너무 많아요.')
    : read.reason === 'compressed' || read.reason === 'encrypted' ? invalid('영상 작품 파일을 읽지 못했어요. 압축되거나 암호가 걸린 파일이에요.')
    : invalid('영상 작품 파일을 읽지 못했어요. 파일이 손상됐어요.');
  const byName = new Map(read.entries.map(entry => [entry.name, entry]));
  for (const name of byName.keys()) if (name !== 'manifest.json' && name !== 'project.json' && !MEDIA_ENTRY.test(name) && !MEME_ENTRY.test(name) && !SOUND_ENTRY.test(name)) return invalid('작품 파일에 허용되지 않은 항목이 있어요.');
  const manifestEntry = byName.get('manifest.json'), projectEntry = byName.get('project.json');
  if (!manifestEntry || !projectEntry) return invalid('영상 작품 파일이 아니에요.');

  const manifest = await readJson(manifestEntry.blob), parsed = await readJson(projectEntry.blob);
  if ('tooBig' in manifest || 'tooBig' in parsed) return fail('LIMIT_EXCEEDED', '작품 파일의 문서가 너무 커요.');
  const head = 'value' in manifest ? manifest.value as { format?: unknown; schemaVersion?: unknown } | null : null;
  if (!head || typeof head !== 'object' || head.format !== VIDEO_FORMAT || typeof head.schemaVersion !== 'number') return invalid('영상 작품 파일이 아니에요.');
  if (head.schemaVersion > VIDEO_SCHEMA_VERSION) return fail('UNSUPPORTED_VERSION', '더 새로운 버전에서 만든 작품이라 열 수 없어요.');
  if (!('value' in parsed)) return invalid('영상 작품 파일을 읽지 못했어요.');
  const checked = validateVideoProject(parsed.value, catalog);
  if (!checked.ok) return checked;
  const { project } = checked;

  // 파일 안의 영상 목록과 문서의 자료 목록이 정확히 같아야 한다.
  const expected = new Map(project.mediaManifest.map(media => [mediaEntryName(media), media]));
  const present = [...byName.keys()].filter(name => MEDIA_ENTRY.test(name));
  if (present.length !== expected.size || present.some(name => !expected.has(name))) return fail('ASSET_MISSING', '작품 파일의 영상 자료가 문서와 맞지 않아요.');
  const media = new Map<string, Blob>();
  for (const [name, item] of expected) {
    const entry = byName.get(name)!;
    if (entry.size !== item.byteLength) return fail('ASSET_INVALID', '영상 파일 크기가 문서와 달라요.');
    let id: string;
    try { id = await mediaId(entry.blob, signal); } catch { return signal?.aborted ? fail('CANCELLED', '원본 열기를 멈췄어요.') : fail('ASSET_INVALID', '작품 파일의 영상을 읽지 못했어요.'); }
    if (id !== item.id) return fail('ASSET_INVALID', '영상 파일 내용이 문서와 달라요.');
    media.set(item.id, entry.blob);
  }
  // 사용자 밈: 파일 안의 밈 목록과 문서의 목록이 정확히 같아야 하고, 바이트의 해시·형식·크기가 문서와 같아야 한다.
  // 남이 만든 파일일 수 있으므로 WebP 머리의 그림 크기까지 풀기 전에 본다(docs/VIDEO_USER_MEME_REVIEW.md 조건 05·06).
  const expectedMemes = new Map((project.memeManifest ?? []).map(meme => [memeEntryName(meme), meme]));
  const presentMemes = [...byName.keys()].filter(name => MEME_ENTRY.test(name));
  if (presentMemes.length !== expectedMemes.size || presentMemes.some(name => !expectedMemes.has(name))) return fail('ASSET_MISSING', '작품 파일의 밈 자료가 문서와 맞지 않아요.');
  const memes = new Map<string, Blob>();
  for (const [name, item] of expectedMemes) {
    const entry = byName.get(name)!;
    if (entry.size !== item.byteLength) return fail('ASSET_INVALID', '밈 파일 크기가 문서와 달라요.');
    const bytes = new Uint8Array(await entry.blob.arrayBuffer());
    if (await sha256Hex(bytes) !== item.id) return fail('ASSET_INVALID', '밈 파일 내용이 문서와 달라요.');
    const header = readImageHeader(bytes);
    if (!header || header.mime !== 'image/webp' || header.animated || header.width !== item.width || header.height !== item.height) return fail('ASSET_INVALID', '밈 그림이 문서와 달라요.');
    memes.set(item.id, new Blob([bytes], { type: 'image/webp' }));
  }
  // 사용자 소리: 파일 안의 소리 목록과 문서의 soundManifest가 정확히 같아야 하고, 바이트의 SHA-256이 id와 같고, WAV 머리가 저장 형식이어야 한다.
  const expectedSounds = new Map((project.soundManifest ?? []).map(sound => [soundEntryName(sound.id), sound]));
  const presentSounds = [...byName.keys()].filter(name => SOUND_ENTRY.test(name));
  if (presentSounds.length !== expectedSounds.size || presentSounds.some(name => !expectedSounds.has(name))) return fail('ASSET_MISSING', '작품 파일의 내 효과음이 문서와 맞지 않아요.');
  const sounds = new Map<string, Blob>();
  for (const [name, sound] of expectedSounds) {
    const entry = byName.get(name)!;
    if (entry.size !== sound.byteLength) return fail('ASSET_INVALID', '내 효과음 파일 크기가 문서와 달라요.');
    const bytes = new Uint8Array(await entry.blob.arrayBuffer());
    if (await soundId(bytes) !== sound.id || !wavMatches(bytes, sound)) return fail('ASSET_INVALID', '내 효과음 파일 내용이 문서와 달라요.');
    sounds.set(sound.id, entry.blob);
  }
  // 새 작품으로 가져온다. 파일의 revision은 출처 정보일 뿐이므로 0에서 시작한다.
  return { ok: true, project: { ...project, id: newId(), revision: 0 }, media, memes, sounds };
}

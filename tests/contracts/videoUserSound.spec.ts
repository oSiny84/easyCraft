import { test, expect } from '@playwright/test';
import { createHash } from 'node:crypto';
import JSZip from 'jszip';
import { validateVideoProject } from '../../src/domain/videoValidate';
import type { UserSound, VideoProject } from '../../src/domain/videoTypes';
import { sniffAudio } from '../../src/video/sniff';
import { deserializeVideoProject, serializeVideoProject } from '../../src/video/videoFile';
import { mediaId } from '../../src/storage/mediaHash';
import { writeStoreZip } from '../../src/storage/storeZip';
import { nextId } from './helpers';
import { catalog, mediaA, runVideo, startVideo, twoClips } from './videoHelpers';
import { makeWav } from './wavHelpers';

// 효과음 2단계(docs/VIDEO_SOUND_EFFECTS_REVIEW.md 조건 06·08·09·10): 사용자 소리 정보(soundManifest)를 작품 문서에 두고,
// 명령·검사·원본 파일(.canvavideo의 sounds/ 항목)이 그 목록으로 확인한다. 소리 파일 판별(sniffAudio).

const sha = (data: Buffer) => createHash('sha256').update(data).digest('hex');
// 바이트 없이 문서만 시험할 때 쓰는 사용자 소리 정보.
const fake = (char: string, durationMs: number, channels: 1 | 2 = 2): UserSound => ({ id: char.repeat(64 / char.length), byteLength: 44 + durationMs * 48 * channels * 2, durationMs, channels });
const addUser = (sound: UserSound, startMs: number) => ({ type: 'addSound' as const, soundId: sound.id, startMs, volume: 1 as const, userSound: sound });
const saved = (project: VideoProject) => JSON.parse(JSON.stringify(project));

test('addSound(사용자 소리): 소리 정보를 작품 문서에 같이 등록하고, 되돌리면 등록도 돌아간다', () => {
  const { store } = twoClips();
  const sound = fake('a', 4000);
  expect(runVideo(store, addUser(sound, 1000))).toMatchObject({ ok: true, changed: true });
  const p = store.getProject();
  expect(p.soundManifest).toEqual([sound]);
  expect(p.overlays.at(-1)).toMatchObject({ type: 'sound', soundId: sound.id, startMs: 1000, durationMs: 4000, volume: 1 });
  expect(validateVideoProject(saved(p), catalog).ok).toBe(true);
  // 같은 소리를 또 넣으면 목록은 하나 그대로다.
  runVideo(store, addUser(sound, 5000));
  expect(store.getProject().soundManifest).toHaveLength(1);
  store.undo(); store.undo();
  expect(saved(store.getProject()).soundManifest).toBeUndefined();
  store.redo();
  expect(store.getProject().soundManifest).toEqual([sound]);
});

test('사용자 소리를 쓰는 효과음을 모두 지우면 목록도 빠져 저장 모양이 전과 같아진다(앞 버전에서 열린다)', () => {
  const { store } = twoClips();
  runVideo(store, addUser(fake('b', 500), 0));
  runVideo(store, { type: 'deleteOverlay', overlayId: store.getProject().overlays[0].id });
  const stored = saved(store.getProject());
  expect('soundManifest' in stored).toBe(false);
  expect(Object.keys(stored).sort()).toEqual(['audio', 'clips', 'createdAt', 'fps', 'id', 'kind', 'mediaManifest', 'orientation', 'overlays', 'revision', 'schemaVersion', 'title', 'updatedAt']);
});

test('조각을 지워 그 위의 사용자 효과음이 사라지면 목록에서도 빠진다', () => {
  const { store, a } = twoClips();
  runVideo(store, addUser(fake('c', 800), 2000));
  runVideo(store, { type: 'deleteClip', clipId: a.id });
  expect(store.getProject().overlays).toHaveLength(0);
  expect(saved(store.getProject()).soundManifest).toBeUndefined();
});

test('목록에 없는 64자리 ID, ID가 다른 소리 정보, 길이가 다른 요소는 넣지 않는다', () => {
  const { store } = twoClips();
  const sound = fake('d', 1000);
  expect(runVideo(store, { type: 'addSound', soundId: sound.id, startMs: 0, volume: 1 })).toMatchObject({ ok: false, code: 'ASSET_MISSING' });
  expect(runVideo(store, { ...addUser(sound, 0), soundId: 'e'.repeat(64) })).toMatchObject({ ok: false, code: 'INVALID_VALUE' });
  runVideo(store, addUser(sound, 0));
  const p = saved(store.getProject());
  p.overlays[0].durationMs = 2000;
  expect(validateVideoProject(p, catalog)).toMatchObject({ ok: false, code: 'INVALID_VALUE' });
});

test('검사: 소리 정보의 필드·길이 상한(15초)·바이트 수·중복을 확인한다', () => {
  const { store } = twoClips();
  runVideo(store, addUser(fake('f', 1000), 0));
  const base = saved(store.getProject());
  const withSound = (patch: Partial<UserSound> & Record<string, unknown>) => ({ ...base, soundManifest: [{ ...base.soundManifest[0], ...patch }] });
  expect(validateVideoProject(withSound({ durationMs: 15_001, byteLength: 44 + 15_001 * 192 }), catalog)).toMatchObject({ ok: false, code: 'LIMIT_EXCEEDED' });
  expect(validateVideoProject(withSound({ durationMs: 99, byteLength: 44 + 99 * 192 }), catalog)).toMatchObject({ ok: false, code: 'ASSET_INVALID' });
  expect(validateVideoProject(withSound({ byteLength: 1234 }), catalog)).toMatchObject({ ok: false, code: 'ASSET_INVALID' });
  expect(validateVideoProject(withSound({ channels: 3 as never }), catalog)).toMatchObject({ ok: false, code: 'ASSET_INVALID' });
  expect(validateVideoProject(withSound({ name: 'my.mp3' }), catalog)).toMatchObject({ ok: false, code: 'ASSET_INVALID' });
  expect(validateVideoProject(withSound({ id: 'sfx-pop' }), catalog)).toMatchObject({ ok: false, code: 'ASSET_INVALID' });
  expect(validateVideoProject({ ...base, soundManifest: [base.soundManifest[0], base.soundManifest[0]] }, catalog)).toMatchObject({ ok: false, code: 'ASSET_INVALID' });
  expect(validateVideoProject({ ...base, soundManifest: 'x' }, catalog)).toMatchObject({ ok: false, code: 'INVALID_VALUE' });
});

test('한 작품의 사용자 소리는 30종까지다', () => {
  const { store } = twoClips();
  const hex = '0123456789abcdef';
  for (let i = 0; i < 30; i++) expect(runVideo(store, addUser(fake(hex[i % 16] + hex[Math.floor(i / 16)], 200), 100)), String(i)).toMatchObject({ ok: true });
  expect(runVideo(store, addUser({ ...fake('9', 200), id: 'ff'.repeat(32) }, 100))).toMatchObject({ ok: false, code: 'LIMIT_EXCEEDED' });
});

test('소리 파일 판별: WAV·MP3·OGG·FLAC은 소리, MP4·WebM 머리와 그 밖의 바이트는 아니다', () => {
  const bytes = (...values: (number | string)[]) => Uint8Array.from(values.flatMap(value => typeof value === 'string' ? [...value].map(char => char.charCodeAt(0)) : [value]));
  expect(sniffAudio(bytes('RIFF', 0, 0, 0, 0, 'WAVE', 'fmt '))).toBe('wav');
  expect(sniffAudio(bytes('ID3', 4, 0, 0, 0, 0, 0, 0, 0, 0))).toBe('mp3');
  expect(sniffAudio(bytes(0xff, 0xfb, 0x90, 0x64, 0, 0, 0, 0, 0, 0, 0, 0))).toBe('mp3');
  expect(sniffAudio(bytes('OggS', 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0))).toBe('ogg');
  expect(sniffAudio(bytes('fLaC', 0, 0, 0, 34, 0, 0, 0, 0, 0, 0, 0, 0))).toBe('flac');
  expect(sniffAudio(bytes(0, 0, 0, 32, 'ftypisom', 0, 0, 0, 0))).toBeNull();
  expect(sniffAudio(bytes(0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0, 0, 0))).toBeNull();
  expect(sniffAudio(bytes('RIFF', 0, 0, 0, 0, 'WEBPVP8 '))).toBeNull();
  expect(sniffAudio(bytes('hello world!'))).toBeNull();
});

// 실제 영상·WAV 바이트가 든 작품. 영상 id는 조각 해시라 원본을 열 때 다시 계산해 비교한다.
async function realMedia(fill: number, byteLength = 1000) {
  const bytes = Buffer.alloc(byteLength, fill);
  return { media: { ...mediaA, id: await mediaId(new Blob([bytes])), byteLength }, bytes };
}
async function projectWithSound() {
  const { media, bytes } = await realMedia(7);
  const wav = makeWav(48 * 700, 1);
  const sound: UserSound = { id: sha(wav), byteLength: wav.length, durationMs: 700, channels: 1 };
  const store = startVideo();
  runVideo(store, { type: 'addClip', media });
  expect(runVideo(store, addUser(sound, 3000))).toMatchObject({ ok: true });
  return { project: store.getProject(), media, bytes, wav, sound };
}
async function zipOf(project: VideoProject, media: { id: string }, bytes: Buffer, sounds: [string, Buffer][]) {
  return writeStoreZip([
    { name: 'manifest.json', blob: new Blob([JSON.stringify({ format: 'canvavideo', schemaVersion: 1 })]) },
    { name: 'project.json', blob: new Blob([JSON.stringify(project)]) },
    { name: `media/${media.id}.mp4`, blob: new Blob([bytes]) },
    ...sounds.map(([id, wav]) => ({ name: `sounds/${id}.wav`, blob: new Blob([wav]) })),
  ]);
}

test('원본 파일: 사용자 소리를 sounds/<id>.wav로 함께 넣고, 열면 같은 문서와 바이트가 나온다', async () => {
  const { project, media, bytes, wav, sound } = await projectWithSound();
  const written = await serializeVideoProject(project, async id => id === media.id ? new Blob([bytes]) : undefined, { sounds: async id => id === sound.id ? new Blob([wav]) : undefined });
  if (!written.ok) throw new Error(written.message);
  const zip = await JSZip.loadAsync(Buffer.from(await written.blob.arrayBuffer()));
  expect(Object.keys(zip.files)).toContain(`sounds/${sound.id}.wav`);
  const opened = await deserializeVideoProject(written.blob, nextId, catalog);
  if (!opened.ok) throw new Error(opened.message);
  expect(opened.project.soundManifest).toEqual([sound]);
  expect(Buffer.from(await opened.sounds.get(sound.id)!.arrayBuffer()).equals(wav)).toBe(true);
  // 소리 바이트를 찾지 못하면 저장하지 않는다.
  expect(await serializeVideoProject(project, async () => new Blob([bytes]), { sounds: async () => undefined })).toMatchObject({ ok: false, code: 'ASSET_MISSING' });
});

test('원본 파일 열기 실패: 소리 항목이 없거나, 한 바이트가 바뀌었거나, WAV 머리가 틀리면 열지 않는다', async () => {
  const { project, media, bytes, wav, sound } = await projectWithSound();
  expect(await deserializeVideoProject(await zipOf(project, media, bytes, [[sound.id, wav]]), nextId, catalog)).toMatchObject({ ok: true });
  expect(await deserializeVideoProject(await zipOf(project, media, bytes, []), nextId, catalog)).toMatchObject({ ok: false, code: 'ASSET_MISSING' });
  const flipped = Buffer.from(wav); flipped[100] ^= 1;
  expect(await deserializeVideoProject(await zipOf(project, media, bytes, [[sound.id, flipped]]), nextId, catalog)).toMatchObject({ ok: false, code: 'ASSET_INVALID' });
  // 머리가 44.1kHz인 WAV(문서의 id는 그 바이트의 해시로 맞춘다)는 형식 검사에서 거부한다.
  const wrongRate = Buffer.from(wav); wrongRate.writeUInt32LE(44100, 24);
  const wrongId = sha(wrongRate);
  const changed = { ...project, soundManifest: [{ ...sound, id: wrongId }], overlays: project.overlays.map(item => item.type === 'sound' ? { ...item, soundId: wrongId } : item) };
  expect(await deserializeVideoProject(await zipOf(changed, media, bytes, [[wrongId, wrongRate]]), nextId, catalog)).toMatchObject({ ok: false, code: 'ASSET_INVALID' });
});

test('원본 파일 항목 수: 영상 20개와 사용자 소리를 함께 넣어도 저장·열기가 된다(항목 상한을 올렸다)', async () => {
  const store = startVideo();
  const bytes = new Map<string, Buffer>();
  for (let i = 0; i < 20; i++) { const real = await realMedia(i + 1); bytes.set(real.media.id, real.bytes); expect(runVideo(store, { type: 'addClip', media: real.media })).toMatchObject({ ok: true }); }
  const wavs = [makeWav(4800, 1, () => 0.1), makeWav(4800, 1, () => 0.2), makeWav(4800, 1, () => 0.3)];
  const sounds = wavs.map(wav => ({ id: sha(wav), byteLength: wav.length, durationMs: 100, channels: 1 as const }));
  for (const sound of sounds) expect(runVideo(store, addUser(sound, 0))).toMatchObject({ ok: true });
  const project = store.getProject();
  expect(project.mediaManifest).toHaveLength(20);
  const written = await serializeVideoProject(project, async id => new Blob([bytes.get(id)!]), { sounds: async id => new Blob([wavs[sounds.findIndex(sound => sound.id === id)]]) });
  if (!written.ok) throw new Error(written.message);
  expect(await deserializeVideoProject(written.blob, nextId, catalog)).toMatchObject({ ok: true });
});

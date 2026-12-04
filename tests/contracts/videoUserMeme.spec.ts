import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import type { VideoCommand } from '../../src/commands/videoApply';
import { storedVideoProject } from '../../src/domain/videoProject';
import { validateVideoProject } from '../../src/domain/videoValidate';
import type { UserMeme, VideoProject } from '../../src/domain/videoTypes';
import { checkMemeItem } from '../../src/video/builtins';
import { catalog, lastOverlay, runVideo, twoClips } from './videoHelpers';

// 사용자 밈(2026-12-04, docs/VIDEO_USER_MEME_REVIEW.md 조건 01·08): 작품 문서의 memeManifest에 등록하고,
// 자막·밈이 더는 쓰지 않으면 목록에서 빼며, 다 빠지면 저장본에 필드가 남지 않아 v0.0.8 이하도 그 작품을 연다.

const userMeme = (seed = 'd', patch: Partial<UserMeme> = {}): UserMeme => ({ id: seed.repeat(64), kind: 'sticker', mime: 'image/webp', byteLength: 12_345, width: 400, height: 300, durationMs: 0, ...patch });
const addUser = (meme: UserMeme, startMs = 1000): VideoCommand => ({ type: 'addMeme', memeId: meme.id, memeKind: 'sticker', x: 480, y: 200, width: 320, height: 240, startMs, durationMs: 3000, soundOn: false, userMeme: meme });
// 저장소·원본 파일에 들어가는 모양(JSON으로 바꾸면 undefined 값은 빠진다).
const asStored = (project: VideoProject) => JSON.parse(JSON.stringify(storedVideoProject(project)));

test('사용자 밈을 넣으면 같은 명령에서 등록되고, 마지막 밈을 지우면 목록 필드가 저장본에서 사라진다', () => {
  const { store } = twoClips();
  const meme = userMeme();
  expect(runVideo(store, addUser(meme))).toMatchObject({ ok: true, changed: true });
  expect(store.getProject().memeManifest).toEqual([meme]);
  expect(validateVideoProject(asStored(store.getProject()), catalog)).toMatchObject({ ok: true });

  expect(runVideo(store, { type: 'deleteOverlay', overlayId: lastOverlay(store) })).toMatchObject({ ok: true });
  expect(store.getProject().memeManifest).toBeUndefined();
  const stored = storedVideoProject(store.getProject());
  expect('memeManifest' in stored).toBe(false);
  expect(Object.keys(asStored(store.getProject()))).not.toContain('memeManifest');

  // 되돌리면 목록도 돌아오고, 다시 하면 다시 빠진다(공통 틀이 내용을 펼쳐 덮어도 예전 목록이 남지 않는다).
  store.undo();
  expect(store.getProject().memeManifest).toEqual([meme]);
  store.redo();
  expect(store.getProject().memeManifest).toBeUndefined();
  store.undo(); store.undo();
  expect(store.getProject().overlays).toEqual([]);
  expect(store.getProject().memeManifest).toBeUndefined();
});

test('같은 그림은 한 번만 등록하고, 하나를 지워도 다른 밈이 쓰면 남는다', () => {
  const { store } = twoClips();
  const meme = userMeme();
  runVideo(store, addUser(meme, 0));
  runVideo(store, addUser(meme, 5000));
  runVideo(store, { type: 'duplicateOverlay', overlayId: lastOverlay(store) });
  expect(store.getProject().memeManifest).toEqual([meme]);
  runVideo(store, { type: 'deleteOverlay', overlayId: store.getProject().overlays[0].id });
  expect(store.getProject().memeManifest).toEqual([meme]);
});

test('조각을 지워 밈이 함께 사라져도 목록에서 빠진다', () => {
  const { store, b } = twoClips();
  runVideo(store, addUser(userMeme(), 11_000));
  expect(store.getProject().memeManifest).toHaveLength(1);
  expect(runVideo(store, { type: 'deleteClip', clipId: b.id })).toMatchObject({ ok: true, adjustedOverlays: 1 });
  expect(store.getProject().overlays).toEqual([]);
  expect(store.getProject().memeManifest).toBeUndefined();
});

test('내장 밈과 사용자 밈을 함께 쓸 수 있고, 내장 밈만 지우면 사용자 밈 목록은 그대로다', () => {
  const { store } = twoClips();
  runVideo(store, { type: 'addMeme', memeId: 'cat-hop', memeKind: 'sticker', x: 480, y: 200, width: 320, height: 320, startMs: 0, durationMs: 3000, soundOn: true });
  const builtinId = lastOverlay(store);
  runVideo(store, addUser(userMeme(), 4000));
  runVideo(store, { type: 'deleteOverlay', overlayId: builtinId });
  expect(store.getProject().memeManifest).toHaveLength(1);
});

test('잘못된 사용자 밈 명령은 문서를 바꾸지 않는다', () => {
  const { store } = twoClips();
  const before = store.getProject();
  const bad: [VideoCommand, string][] = [
    [{ ...addUser(userMeme()), memeId: 'e'.repeat(64) }, 'INVALID_VALUE'],
    [addUser(userMeme('d', { mime: 'image/png' as 'image/webp' })), 'ASSET_INVALID'],
    [addUser(userMeme('d', { durationMs: 2000 })), 'ASSET_INVALID'],
    [addUser(userMeme('d', { width: 1281 })), 'ASSET_INVALID'],
    [addUser(userMeme('d', { width: 900, height: 100 })), 'ASSET_INVALID'],
    [addUser(userMeme('d', { byteLength: 9 * 1024 * 1024 })), 'ASSET_INVALID'],
    [addUser({ ...userMeme(), extra: 1 } as UserMeme), 'ASSET_INVALID'],
    // 비율이 등록한 그림과 다르다(400×300인데 320×320).
    [{ ...addUser(userMeme()), height: 320 }, 'INVALID_VALUE'],
    // 목록에 없는 64자리 ID를 userMeme 없이 쓴다.
    [{ type: 'addMeme', memeId: 'f'.repeat(64), memeKind: 'sticker', x: 480, y: 200, width: 320, height: 240, startMs: 0, durationMs: 3000, soundOn: false }, 'ASSET_MISSING'],
  ];
  for (const [command, code] of bad) expect(runVideo(store, command), JSON.stringify(command).slice(0, 80)).toMatchObject({ ok: false, code });
  expect(store.getProject()).toBe(before);
});

test('한 작품의 사용자 밈은 50가지까지다', () => {
  const { store } = twoClips();
  // 1초씩 0.3초 간격으로 놓아 같은 시각에 보이는 스티커가 4개를 넘지 않게 한다(동시 상한은 내장 스티커와 같다).
  const at = (i: number): VideoCommand => ({ ...addUser(userMeme('a', { id: i.toString(16).padStart(64, '0') }), i * 300), durationMs: 1000 });
  for (let i = 0; i < 50; i++) expect(runVideo(store, at(i)), String(i)).toMatchObject({ ok: true });
  expect(store.getProject().memeManifest).toHaveLength(50);
  expect(runVideo(store, { ...at(50), startMs: 15_000 })).toMatchObject({ ok: false, code: 'LIMIT_EXCEEDED' });
});

test('저장본 검사: 쓰지 않는 항목·빈 목록·내장 ID와 겹치는 항목·모르는 형식은 열지 않는다', () => {
  const { store } = twoClips();
  runVideo(store, addUser(userMeme()));
  const good = asStored(store.getProject());
  expect(validateVideoProject(good, catalog)).toMatchObject({ ok: true });
  const unused = { ...good, memeManifest: [...good.memeManifest, userMeme('e')] };
  expect(validateVideoProject(unused, catalog)).toMatchObject({ ok: false, code: 'INVALID_VALUE' });
  expect(validateVideoProject({ ...good, memeManifest: [] }, catalog)).toMatchObject({ ok: false, code: 'INVALID_VALUE' });
  expect(validateVideoProject({ ...good, memeManifest: undefined, overlays: good.overlays }, catalog)).toMatchObject({ ok: false, code: 'ASSET_MISSING' });
  const twice = { ...good, memeManifest: [good.memeManifest[0], good.memeManifest[0]] };
  expect(validateVideoProject(twice, catalog)).toMatchObject({ ok: false, code: 'ASSET_INVALID' });
  const builtin = { ...good, memeManifest: [{ ...good.memeManifest[0], id: 'cat-hop' }] };
  expect(validateVideoProject(builtin, catalog)).toMatchObject({ ok: false });
  const moving = { ...good, memeManifest: [{ ...good.memeManifest[0], durationMs: 1500 }] };
  expect(validateVideoProject(moving, catalog)).toMatchObject({ ok: false, code: 'ASSET_INVALID' });
});

test('사용자 밈을 쓰지 않은 작품의 저장본에는 memeManifest가 없다(v0.0.8 이하가 연다)', () => {
  const { store } = twoClips();
  runVideo(store, { type: 'renameProject', title: '밈 없음' });
  // 편집을 거치면 메모리의 작품에는 키가 undefined로 생긴다. 저장 형태에서는 빠져야 한다.
  expect('memeManifest' in store.getProject()).toBe(true);
  expect('memeManifest' in storedVideoProject(store.getProject())).toBe(false);
  expect(Object.keys(asStored(store.getProject())).sort()).toEqual(['audio', 'clips', 'createdAt', 'fps', 'id', 'kind', 'mediaManifest', 'orientation', 'overlays', 'revision', 'schemaVersion', 'title', 'updatedAt']);
});

test('내장 밈 목록은 사용자 밈 ID 모양(64자리 hex)을 받지 않는다', () => {
  const memes = JSON.parse(fs.readFileSync('public/memes/manifest.json', 'utf8'));
  const good = memes.assets[0]; const sfx = new Set<string>(['sfx-pop']);
  expect(checkMemeItem(good, sfx)).toBe(true);
  expect(checkMemeItem({ ...good, id: 'a'.repeat(64) }, sfx)).toBe(false);
});

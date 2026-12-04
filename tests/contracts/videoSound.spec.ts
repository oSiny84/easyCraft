import { test, expect } from '@playwright/test';
import { totalMs } from '../../src/domain/timeline';
import { validateVideoProject } from '../../src/domain/videoValidate';
import { caption, catalog, lastOverlay, meme, runVideo, sound, twoClips, videoContent } from './videoHelpers';

// 효과음 따로 넣기 1단계(docs/VIDEO_SOUND_EFFECTS_REVIEW.md 조건 01·02·03, 영상 계약 §2·§3·§4):
// 소리 요소('sound')의 명령, 시간 규칙(길이 = 소리 길이, 영상 끝 넘김 허용), 겹침 요소 따라가기, 좌표 명령 거부.
// 작품: 영상 A 10초(0~10초) + 영상 B 6초(10~16초).

test('addSound: 재생 막대 시각에 소리 길이로 들어가고, 되돌리기·다시 하기가 한 번이다', () => {
  const { store } = twoClips();
  const before = videoContent(store.getProject());
  const result = runVideo(store, sound('sfx-ding', 2000));
  expect(result).toMatchObject({ ok: true, changed: true, focus: { kind: 'overlay' } });
  expect(store.getProject().overlays.at(-1)).toEqual({ id: lastOverlay(store), type: 'sound', startMs: 2000, durationMs: 1200, soundId: 'sfx-ding', volume: 1 });
  expect(validateVideoProject(store.getProject(), catalog).ok).toBe(true);
  store.undo();
  expect(videoContent(store.getProject())).toEqual(before);
  store.redo();
  expect(store.getProject().overlays).toHaveLength(1);
});

test('1초보다 짧은 효과음(250ms)도 넣을 수 있다', () => {
  const { store } = twoClips();
  expect(runVideo(store, sound('sfx-pop', 0))).toMatchObject({ ok: true });
  expect(store.getProject().overlays[0]).toMatchObject({ durationMs: 250 });
});

test('작품 끝을 넘는 효과음도 넣을 수 있다(작품 끝에서 잘려 나온다)', () => {
  const { store } = twoClips();
  expect(runVideo(store, sound('sfx-ding', 15_500))).toMatchObject({ ok: true });
  expect(validateVideoProject(store.getProject(), catalog).ok).toBe(true);
  // 시작은 작품 안이어야 한다.
  expect(runVideo(store, sound('sfx-pop', 16_000))).toMatchObject({ ok: false, code: 'INVALID_VALUE' });
});

test('영상이 없으면, 목록에 없는 소리면, 크기 값이 틀리면 넣지 않는다', () => {
  const empty = twoClips().store;
  runVideo(empty, { type: 'deleteClip', clipId: empty.getProject().clips[0].id });
  runVideo(empty, { type: 'deleteClip', clipId: empty.getProject().clips[0].id });
  expect(runVideo(empty, sound('sfx-pop', 0))).toMatchObject({ ok: false, code: 'INVALID_VALUE' });
  const { store } = twoClips();
  expect(runVideo(store, { type: 'addSound', soundId: 'no-such', startMs: 0, volume: 1 })).toMatchObject({ ok: false, code: 'ASSET_MISSING' });
  expect(runVideo(store, { type: 'addSound', soundId: 'sfx-pop', startMs: 0, volume: 0.7 as never })).toMatchObject({ ok: false, code: 'INVALID_VALUE' });
  expect(store.getProject().overlays).toHaveLength(0);
});

test('검사: 길이가 소리 길이와 다르거나 좌표가 붙은 소리 요소는 거부한다', () => {
  const { store } = twoClips();
  runVideo(store, sound('sfx-ding', 2000));
  const p = store.getProject();
  const withLength = { ...p, overlays: [{ ...p.overlays[0], durationMs: 3000 }] };
  expect(validateVideoProject(withLength, catalog)).toMatchObject({ ok: false, code: 'INVALID_VALUE' });
  const withX = { ...p, overlays: [{ ...p.overlays[0], x: 0 }] };
  expect(validateVideoProject(withX, catalog)).toMatchObject({ ok: false, code: 'INVALID_VALUE' });
  const unknown = { ...p, overlays: [{ ...p.overlays[0], soundId: 'no-such' }] };
  expect(validateVideoProject(unknown, catalog)).toMatchObject({ ok: false, code: 'ASSET_MISSING' });
});

test('setSoundVolume: 작게·크게가 명령 하나이고 같은 값이면 바뀌지 않는다', () => {
  const { store } = twoClips();
  runVideo(store, sound('sfx-ding', 2000));
  const id = lastOverlay(store);
  expect(runVideo(store, { type: 'setSoundVolume', overlayId: id, volume: 0.5 })).toMatchObject({ ok: true, changed: true });
  expect(store.getProject().overlays[0]).toMatchObject({ volume: 0.5 });
  expect(runVideo(store, { type: 'setSoundVolume', overlayId: id, volume: 0.5 })).toMatchObject({ ok: true, changed: false });
  store.undo();
  expect(store.getProject().overlays[0]).toMatchObject({ volume: 1 });
  runVideo(store, caption(0));
  expect(runVideo(store, { type: 'setSoundVolume', overlayId: lastOverlay(store), volume: 0.5 })).toMatchObject({ ok: false, code: 'INVALID_VALUE' });
});

test('setOverlayTime: 소리는 시작만 옮기고 길이는 소리 길이 그대로다', () => {
  const { store } = twoClips();
  runVideo(store, sound('sfx-pop', 2000));
  const id = lastOverlay(store);
  expect(runVideo(store, { type: 'setOverlayTime', overlayId: id, startMs: 5000, durationMs: 250 })).toMatchObject({ ok: true, changed: true });
  expect(runVideo(store, { type: 'setOverlayTime', overlayId: id, startMs: 5000, durationMs: 1000 })).toMatchObject({ ok: false, code: 'INVALID_VALUE' });
  expect(store.getProject().overlays[0]).toMatchObject({ startMs: 5000, durationMs: 250 });
});

test('효과음은 화면에서 옮기거나 크기를 바꾸거나 복제하지 않는다(좌표가 없다)', () => {
  const { store } = twoClips();
  runVideo(store, sound('sfx-ding', 2000));
  const id = lastOverlay(store);
  const before = videoContent(store.getProject());
  expect(runVideo(store, { type: 'moveOverlay', overlayId: id, x: 10, y: 10 })).toMatchObject({ ok: false, code: 'INVALID_VALUE' });
  expect(runVideo(store, { type: 'resizeOverlay', overlayId: id, x: 10, y: 10, width: 100, height: 100 })).toMatchObject({ ok: false, code: 'INVALID_VALUE' });
  expect(runVideo(store, { type: 'duplicateOverlay', overlayId: id })).toMatchObject({ ok: false, code: 'INVALID_VALUE' });
  expect(runVideo(store, { type: 'setMemeSound', overlayId: id, soundOn: false })).toMatchObject({ ok: false, code: 'INVALID_VALUE' });
  expect(videoContent(store.getProject())).toEqual(before);
  // 지우기·앞뒤 순서는 다른 겹침 요소와 같다.
  expect(runVideo(store, { type: 'deleteOverlay', overlayId: id })).toMatchObject({ ok: true, changed: true });
});

test('따라가기: 앞 조각을 지우면 뒤 조각 위의 효과음이 같은 장면을 따라 앞으로 온다', () => {
  const { store, a } = twoClips();
  runVideo(store, sound('sfx-ding', 12_000));
  runVideo(store, { type: 'deleteClip', clipId: a.id });
  expect(store.getProject().overlays[0]).toMatchObject({ startMs: 2000, durationMs: 1200 });
});

test('따라가기: 조각 순서를 바꾸면 효과음이 조각과 함께 움직인다', () => {
  const { store, a } = twoClips();
  runVideo(store, sound('sfx-pop', 1000));
  runVideo(store, { type: 'reorderClip', clipId: a.id, toIndex: 1 });
  expect(store.getProject().overlays[0]).toMatchObject({ startMs: 7000, durationMs: 250 });
});

test('따라가기: 효과음이 있던 구간을 다듬어 없애면 효과음도 지워지고 안내 수에 든다', () => {
  const { store, a } = twoClips();
  runVideo(store, sound('sfx-pop', 9000));
  const result = runVideo(store, { type: 'trimClip', clipId: a.id, inMs: 0, outMs: 8000 });
  expect(result).toMatchObject({ ok: true, adjustedOverlays: 1 });
  expect(store.getProject().overlays).toHaveLength(0);
});

// 조건 02의 핵심: 자막·밈은 영상 끝을 넘으면 줄이고 1초 미만이면 지우지만, 효과음은 길이 그대로 남는다.
test('따라가기: 작품이 짧아져 효과음이 끝을 넘어도 지우거나 줄이지 않는다', () => {
  const { store, b } = twoClips();
  runVideo(store, sound('sfx-ding', 9500));
  runVideo(store, caption(9500, 1000));
  const result = runVideo(store, { type: 'deleteClip', clipId: b.id });
  expect(totalMs(store.getProject().clips)).toBe(10_000);
  const [left] = store.getProject().overlays;
  expect(store.getProject().overlays).toHaveLength(1);
  expect(left).toMatchObject({ type: 'sound', startMs: 9500, durationMs: 1200 });
  // 자막은 0.5초로 줄어 1초보다 짧아져 지워졌다.
  expect(result).toMatchObject({ ok: true, adjustedOverlays: 1 });
  expect(validateVideoProject(store.getProject(), catalog).ok).toBe(true);
});

test('효과음은 동시 밈 수 상한에 들지 않고, 같은 시각에 여러 개 겹칠 수 있다', () => {
  const { store } = twoClips();
  runVideo(store, meme('dog-bark', 0)); runVideo(store, meme('dog-bark', 0));
  for (let i = 0; i < 6; i++) expect(runVideo(store, sound('sfx-pop', 500))).toMatchObject({ ok: true });
  expect(store.getProject().overlays).toHaveLength(8);
});

test('효과음을 쓰지 않은 작품은 문서 모양이 전과 같다(앞 버전에서 열린다)', () => {
  const { store } = twoClips();
  runVideo(store, caption(0));
  expect(store.getProject().overlays.every(overlay => overlay.type !== 'sound')).toBe(true);
  // 저장하는 모양(JSON). 메모리에는 빈 soundManifest 자리가 undefined로 남을 수 있고 저장할 때 빠진다.
  expect(Object.keys(JSON.parse(JSON.stringify(store.getProject()))).sort()).toEqual(['audio', 'clips', 'createdAt', 'fps', 'id', 'kind', 'mediaManifest', 'orientation', 'overlays', 'revision', 'schemaVersion', 'title', 'updatedAt']);
});

import { test, expect } from '@playwright/test';
import { clipLength, frameTime, stepFrame, totalMs } from '../../src/domain/timeline';
import { SHORTS_MAX_MS, tooLongForShorts } from '../../src/domain/videoLimits';
import { validateVideoProject } from '../../src/domain/videoValidate';
import { frameRect, sameShape } from '../../src/video/compose';
import { nextId } from './helpers';
import { caption, catalog, lastOverlay, mediaA, runVideo, startVideo, twoClips, videoContent } from './videoHelpers';

// 2026-12-05에 더한 기능 5가지의 계산·명령·검사(영상 계약 §2·§3·§4):
// 쇼츠 길이 안내, 한 장면씩 옮기기, 화면 꽉 채우기(Clip.fit), 조각 복제(duplicateClip), 자막 테두리 글씨(backdrop 'outline').

test('쇼츠 길이 안내: 세로 작품이 3분을 넘을 때만 알린다(3분 0초는 알리지 않고, 가로 작품은 알리지 않는다)', () => {
  expect(SHORTS_MAX_MS).toBe(180_000);
  expect(tooLongForShorts('portrait', 180_000)).toBe(false);
  expect(tooLongForShorts('portrait', 180_001)).toBe(true);
  expect(tooLongForShorts('portrait', 0)).toBe(false);
  expect(tooLongForShorts('landscape', 600_000)).toBe(false);
});

test('한 장면씩 옮기기: 프레임 시각 식을 따르고, 프레임 사이에 있으면 그 프레임에서 세며, 처음과 끝에서 멈춘다', () => {
  // 30fps: 프레임 1 = 33.333ms, 프레임 2 = 66.666ms(계약 §3 floor(k × 1,000,000 / fps) / 1000).
  expect(frameTime(1, 30)).toBe(33.333);
  expect(stepFrame(0, 1, 30, 2000)).toBe(33.333);
  // 프레임 1의 시각(33.333)에서 한 장면 뒤는 프레임 2, 한 장면 앞은 프레임 0이다. 내림 오차 때문에 프레임 0으로 잘못 세면 뒤로 가도 제자리다.
  expect(stepFrame(33.333, 1, 30, 2000)).toBe(66.666);
  expect(stepFrame(33.333, -1, 30, 2000)).toBe(0);
  // 프레임 사이(50ms는 프레임 1 안)에서는 그 프레임을 기준으로 센다.
  expect(stepFrame(50, 1, 30, 2000)).toBe(66.666);
  expect(stepFrame(50, -1, 30, 2000)).toBe(0);
  // 1초 옮기기는 fps개다.
  expect(stepFrame(0, 30, 30, 2000)).toBe(1000);
  expect(stepFrame(1500, -24, 24, 2000)).toBe(500);
  // 처음보다 앞, 끝보다 뒤로는 가지 않는다. 2초·30fps의 마지막 프레임은 59번(1966.666ms)이다.
  expect(stepFrame(0, -1, 30, 2000)).toBe(0);
  expect(stepFrame(1990, 1, 30, 2000)).toBe(1966.666);
  expect(stepFrame(2000, 1, 30, 2000)).toBe(1966.666);
  expect(stepFrame(2000, -1, 30, 2000)).toBe(1933.333);
  // 영상이 없으면 0이다.
  expect(stepFrame(0, 1, 30, 0)).toBe(0);
});

test('꽉 채우기 계산: 다 보이게는 화면 안에, 꽉 채우기는 화면을 덮게 가운데로 맞춘다', () => {
  const near = (box: { x: number; y: number; w: number; h: number }, want: number[]) => [box.x, box.y, box.w, box.h].forEach((value, i) => expect(value).toBeCloseTo(want[i], 1));
  // 가로 녹화(1920×1080)를 쇼츠 화면(720×1280)에: 다 보이게는 높이 405(화면의 32%), 꽉 채우기는 가로가 넘쳐 양옆 777.8씩 잘린다.
  near(frameRect(1920, 1080, 720, 1280, 'contain'), [0, 437.5, 720, 405]);
  near(frameRect(1920, 1080, 720, 1280, 'cover'), [-777.8, 0, 2275.6, 1280]);
  // 세로 영상을 가로 화면에: 꽉 채우기는 위아래가 잘린다.
  near(frameRect(1080, 1920, 1280, 720, 'contain'), [437.5, 0, 405, 720]);
  near(frameRect(1080, 1920, 1280, 720, 'cover'), [0, -777.8, 1280, 2275.6]);
  // 비율이 같으면 둘이 같다.
  expect(frameRect(640, 360, 1280, 720, 'cover')).toEqual(frameRect(640, 360, 1280, 720, 'contain'));
  expect(sameShape({ width: 640, height: 360 }, { width: 1280, height: 720 })).toBe(true);
  expect(sameShape({ width: 1920, height: 1088 }, { width: 1280, height: 720 })).toBe(true);
  expect(sameShape({ width: 1920, height: 1080 }, { width: 720, height: 1280 })).toBe(false);
  expect(sameShape({ width: 1440, height: 1080 }, { width: 1280, height: 720 })).toBe(false);
});

test('꽉 채우기 명령: 켜면 fit이 생기고 끄면 필드가 없어지며, 자른 조각이 물려받고, 자막 시각은 바뀌지 않는다', () => {
  const { store, a, b } = twoClips();
  runVideo(store, caption(4000, 2000, 'A 4초'));
  runVideo(store, caption(12_000, 2000, 'B 2초'));
  const times = () => store.getProject().overlays.map(item => item.startMs);
  expect(runVideo(store, { type: 'setClipFit', clipId: a.id, fit: 'cover' })).toMatchObject({ ok: true, changed: true, focus: { kind: 'clip', id: a.id } });
  expect(store.getProject().clips[0].fit).toBe('cover');
  expect('fit' in store.getProject().clips[1]).toBe(false);
  expect(times()).toEqual([4000, 12_000]);
  expect(validateVideoProject(store.getProject(), catalog).ok).toBe(true);
  // 같은 값은 바뀐 것 없음이다.
  expect(runVideo(store, { type: 'setClipFit', clipId: a.id, fit: 'cover' })).toMatchObject({ ok: true, changed: false });
  expect(runVideo(store, { type: 'setClipFit', clipId: b.id, fit: 'contain' })).toMatchObject({ ok: true, changed: false });
  // 자르면 앞뒤 조각이 모두 꽉 채우기다.
  runVideo(store, { type: 'splitClip', clipId: a.id, atMs: 6000 });
  expect(store.getProject().clips.map(clip => clip.fit)).toEqual(['cover', 'cover', undefined]);
  // 끄면 필드가 없어진다(저장 형태에 'contain'을 쓰지 않는다).
  expect(runVideo(store, { type: 'setClipFit', clipId: a.id, fit: 'contain' })).toMatchObject({ ok: true, changed: true });
  expect('fit' in store.getProject().clips[0]).toBe(false);
  expect(store.getProject().clips[1].fit).toBe('cover');
  // 되돌리면 다시 꽉 채우기다.
  store.undo();
  expect(store.getProject().clips[0].fit).toBe('cover');
});

test('꽉 채우기 검사: 정해진 값만 받고, 저장 형태에서 contain과 모르는 값은 거부한다', () => {
  const { store, a } = twoClips();
  expect(runVideo(store, { type: 'setClipFit', clipId: a.id, fit: 'stretch' as never })).toMatchObject({ ok: false, code: 'INVALID_VALUE' });
  expect(runVideo(store, { type: 'setClipFit', clipId: nextId(), fit: 'cover' })).toMatchObject({ ok: false, code: 'INVALID_VALUE' });
  const p = store.getProject();
  const withFit = (fit: unknown) => validateVideoProject({ ...p, clips: [{ ...p.clips[0], fit }, p.clips[1]] }, catalog);
  expect(withFit('cover')).toMatchObject({ ok: true });
  expect(withFit('contain')).toMatchObject({ ok: false, code: 'INVALID_VALUE' });
  expect(withFit('stretch')).toMatchObject({ ok: false, code: 'INVALID_VALUE' });
  expect(withFit(undefined)).toMatchObject({ ok: false, code: 'INVALID_VALUE' });
});

test('조각 복제: 바로 뒤에 같은 조각이 새 id로 들어가고, 원래 조각 위 자막은 남고 뒤쪽 자막은 복제한 길이만큼 밀린다', () => {
  const { store, a, b } = twoClips();
  runVideo(store, { type: 'setClipSpeed', clipId: a.id, speed: 2 });
  runVideo(store, { type: 'setClipMuted', clipId: a.id, muted: true });
  runVideo(store, { type: 'setClipFit', clipId: a.id, fit: 'cover' });
  // A는 2배라 작품 5초. 자막 하나는 A 위(2초), 하나는 B 위(5 + 2 = 7초).
  runVideo(store, caption(2000, 2000, 'A 위'));
  runVideo(store, caption(7000, 2000, 'B 위'));
  const before = videoContent(store.getProject());
  const result = runVideo(store, { type: 'duplicateClip', clipId: a.id });
  expect(result).toMatchObject({ ok: true, changed: true });
  const clips = store.getProject().clips;
  expect(clips).toHaveLength(3);
  expect(clips[0].id).toBe(a.id);
  expect(clips[2].id).toBe(b.id);
  expect(clips[1].id).not.toBe(a.id);
  expect(result).toMatchObject({ focus: { kind: 'clip', id: clips[1].id } });
  // 빠르기·소리 끄기·화면 맞춤·구간이 그대로다.
  expect({ ...clips[1], id: a.id }).toEqual(clips[0]);
  expect(clips[1]).toMatchObject({ speed: 2, muted: true, fit: 'cover', inMs: 0, outMs: 10_000 });
  expect(totalMs(clips)).toBe(16_000);
  // A 위 자막은 제자리, B 위 자막은 복제한 조각 길이(5초)만큼 뒤로.
  expect(store.getProject().overlays.map(item => item.startMs)).toEqual([2000, 12_000]);
  expect((result as { adjustedOverlays?: number }).adjustedOverlays ?? 0).toBe(0);
  expect(validateVideoProject(store.getProject(), catalog).ok).toBe(true);
  // 되돌리면 조각과 자막 시각이 모두 돌아온다.
  store.undo();
  expect(videoContent(store.getProject())).toEqual(before);
});

test('조각 복제 상한: 조각 50개와 작품 길이 한도를 넘으면 거부하고 작품은 그대로다', () => {
  const many = startVideo();
  for (let i = 0; i < 50; i++) expect(runVideo(many, { type: 'addClip', media: mediaA })).toMatchObject({ ok: true });
  const full = videoContent(many.getProject());
  expect(runVideo(many, { type: 'duplicateClip', clipId: many.getProject().clips[0].id })).toMatchObject({ ok: false, code: 'LIMIT_EXCEEDED' });
  expect(videoContent(many.getProject())).toEqual(full);

  // 400초 조각을 복제하면 800초로 기본 한도 10분을 넘는다.
  const long = startVideo();
  runVideo(long, { type: 'addClip', media: { ...mediaA, id: 'd'.repeat(64), durationMs: 400_000 } });
  const clip = long.getProject().clips[0];
  expect(clipLength(clip)).toBe(400_000);
  expect(runVideo(long, { type: 'duplicateClip', clipId: clip.id })).toMatchObject({ ok: false, code: 'LIMIT_EXCEEDED' });
  expect(long.getProject().clips).toHaveLength(1);
  expect(runVideo(long, { type: 'duplicateClip', clipId: nextId() })).toMatchObject({ ok: false, code: 'INVALID_VALUE' });
});

test('자막 테두리: backdrop에 outline을 쓸 수 있고, 모르는 값은 명령과 검사가 모두 거부한다', () => {
  const { store } = twoClips();
  expect(runVideo(store, { ...caption(0), backdrop: 'outline' })).toMatchObject({ ok: true });
  expect(store.getProject().overlays[0]).toMatchObject({ type: 'caption', backdrop: 'outline' });
  const id = lastOverlay(store);
  expect(runVideo(store, { type: 'updateCaption', overlayId: id, backdrop: 'band' })).toMatchObject({ ok: true, changed: true });
  expect(runVideo(store, { type: 'updateCaption', overlayId: id, backdrop: 'outline' })).toMatchObject({ ok: true, changed: true });
  expect(runVideo(store, { type: 'updateCaption', overlayId: id, backdrop: 'glow' as never })).toMatchObject({ ok: false, code: 'INVALID_VALUE' });
  expect(store.getProject().overlays[0]).toMatchObject({ backdrop: 'outline' });
  const p = store.getProject();
  expect(validateVideoProject(p, catalog)).toMatchObject({ ok: true });
  expect(validateVideoProject({ ...p, overlays: [{ ...p.overlays[0], backdrop: 'glow' }] }, catalog)).toMatchObject({ ok: false, code: 'INVALID_VALUE' });
});

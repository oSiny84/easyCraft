// 작품 시각 계산(영상 계약 §3). 시각은 모두 정수 밀리초다. DOM에 의존하지 않는다.
import type { Clip, Overlay, VideoFps } from './videoTypes';
import { VIDEO_FPS, VIDEO_LIMITS } from './videoLimits';

// 조각의 작품 안 길이 = round((outMs − inMs) / speed). speed가 없으면 1배(계약 §3).
export const clipSpeed = (clip: Clip) => clip.speed ?? 1;
export const clipLength = (clip: Clip) => Math.round((clip.outMs - clip.inMs) / clipSpeed(clip));
// 조각 안 원본 시각 sourceMs가 조각 시작에서 작품 시간으로 얼마나 뒤인지(정수 ms).
export const workOffset = (clip: Clip, sourceMs: number) => Math.round((sourceMs - clip.inMs) / clipSpeed(clip));
export const totalMs = (clips: readonly Clip[]) => clips.reduce((sum, clip) => sum + clipLength(clip), 0);

// 각 조각의 작품 안 시작 시각.
export function clipStarts(clips: readonly Clip[]) {
  const starts: number[] = []; let at = 0;
  for (const clip of clips) { starts.push(at); at += clipLength(clip); }
  return starts;
}

// 작품 시각 t를 보여 주는 조각과 그 조각의 원본 시각 inMs + (t − start) × speed(소수일 수 있다). start ≤ t < start + 길이. 범위 밖이면 null.
export function locate(clips: readonly Clip[], t: number): { index: number; clip: Clip; sourceMs: number } | null {
  let start = 0;
  for (let index = 0; index < clips.length; index++) {
    const clip = clips[index], length = clipLength(clip);
    if (t >= start && t < start + length) return { index, clip, sourceMs: clip.inMs + (t - start) * clipSpeed(clip) };
    start += length;
  }
  return null;
}

// 프레임 k의 작품 시각(계약 §3): floor(k × 1,000,000 / fps) / 1000 ms.
export const frameTime = (k: number, fps: number) => Math.floor((k * 1_000_000) / fps) / 1000;

// 한 장면씩 옮기기(2026-12-05): 재생 시각 timeMs가 속한 프레임에서 delta 프레임만큼 옮긴 프레임의 시각.
// 첫 프레임과 마지막 프레임(시각이 total보다 작은 마지막 프레임) 밖으로 나가지 않는다. total이 0이면 0이다.
export function stepFrame(timeMs: number, delta: number, fps: number, total: number): number {
  if (total <= 0) return 0;
  const last = Math.ceil((total * fps) / 1000) - 1;
  // frameTime은 k × 1000 / fps보다 최대 0.001ms 작으므로 그만큼 더해 지금 프레임 번호를 구한다.
  // 끝까지 재생해 시각이 total이면 화면에는 마지막 프레임이 보이므로 마지막 프레임에서 센다.
  const now = Math.min(last, Math.floor(((Math.max(0, timeMs) + 0.001) * fps) / 1000));
  return frameTime(Math.max(0, Math.min(last, now + delta)), fps);
}

// 영상 프레임률을 작품 fps로 바꾼다: 40 이하가 될 때까지 절반으로 줄이고 24·25·30 중 가장 가까운 값으로(60→30, 29.97→30, 23.976→24).
export function normalizeFps(fps: number): VideoFps {
  let value = Number.isFinite(fps) && fps > 0 ? fps : 30;
  while (value > 40) value /= 2;
  return VIDEO_FPS.reduce((best, candidate) => Math.abs(candidate - value) < Math.abs(best - value) ? candidate : best, VIDEO_FPS[0]);
}

// [startMs, startMs + durationMs) 구간이 겹치면 같은 시각에 보인다.
export const overlaps = (a: Overlay, b: Overlay) => a.startMs < b.startMs + b.durationMs && b.startMs < a.startMs + a.durationMs;

export const memeLimit = (kind: 'sticker' | 'clip') => kind === 'clip' ? VIDEO_LIMITS.concurrentClips : VIDEO_LIMITS.concurrentStickers;

// 어느 시각에든 같은 종류의 밈이 상한보다 많이 보이면 그 종류를 돌려준다. 겹침 수의 최댓값은 어떤 밈의 시작 시각에서 나온다.
export function concurrencyProblem(overlays: readonly Overlay[]): 'sticker' | 'clip' | null {
  for (const kind of ['clip', 'sticker'] as const) {
    const memes = overlays.filter(item => item.type === 'meme' && item.memeKind === kind);
    for (const meme of memes) {
      const visible = memes.filter(other => other.startMs <= meme.startMs && meme.startMs < other.startMs + other.durationMs).length;
      if (visible > memeLimit(kind)) return kind;
    }
  }
  return null;
}

// 밈 안 시각 m = (t − startMs) mod L(계약 §3). 반복 경계에서 L 직전 값 다음에 0이 온다.
export const memeTime = (elapsedMs: number, lengthMs: number) => lengthMs > 0 ? ((elapsedMs % lengthMs) + lengthMs) % lengthMs : 0;

// 정렬된 프레임 시각 목록에서 시각 at 이하인 가장 늦은 프레임의 번호. 없으면 0(첫 프레임).
// 스티커는 at = m(허용치 없음), 밈 영상은 at = m + 1ms로 부른다(계약 §3). 시각 단위는 부르는 쪽이 맞춘다.
export function frameAtOrBefore(timestamps: readonly number[], at: number) {
  let low = 0, high = timestamps.length - 1, found = 0;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (timestamps[mid] <= at) { found = mid; low = mid + 1; } else high = mid - 1;
  }
  return found;
}

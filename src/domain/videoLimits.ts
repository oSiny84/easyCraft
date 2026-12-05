// 영상 계약 §5의 초기 상한. 슬라이드 LIMITS와 따로 둔다(캔버스 크기·자막 글자 수가 다르다). 글꼴·크기·줄 간격·색은 LIMITS를 참조한다.
import type { Backdrop, ClipFit, ClipSpeed, MediaMime, Orientation, SoundVolume, VideoFps, Volume } from './videoTypes';

const MiB = 1024 * 1024, GiB = 1024 * MiB;
export const VIDEO_LIMITS = {
  titleCodePoints: 100, captionCodePoints: 200,
  // 작품 길이·영상 길이·파일 크기 한도는 설정이다(videoLength.ts limitsFor, 기본 10분·2GiB·4GiB).
  mediaSideMax: 3840,
  clips: 50, overlays: 300, media: 20,
  clipMinMs: 100, splitMarginMs: 100,
  overlayMinMs: 1000, overlayMaxMs: 60_000,
  captionWidthMin: 16, memeWidthMin: 32, memeHeightMin: 32, memeAspectTolerance: 0.001,
  concurrentClips: 2, concurrentStickers: 4,
  undoEntries: 500, undoBytes: 32 * MiB,
  // 원본 파일 항목: manifest.json, project.json, 영상 20개, 사용자 밈 50개, 사용자 소리 30개.
  zipEntries: 102, zipJsonBytes: 10 * MiB,
  // 사용자 밈(2026-12-04). 저장하는 그림은 긴 변 1280 이하 WebP다. 받는 원본은 각 변 8192, 3,600만 화소, 30MiB 이하, 가로세로 비율 8:1 이내.
  userMemes: 50, userMemeSideMax: 1280, userMemeBytesMax: 8 * MiB,
  userMemeInputBytesMax: 30 * MiB, userMemeInputSideMax: 8192, userMemeInputPixelsMax: 36_000_000, userMemeAspectMax: 8,
  // 사용자 소리(효과음 2단계): 작품당 종류 수, 길이(가져올 때 원본 길이로 거르고, 앞뒤 무음을 자른 뒤 저장 길이), 가져올 파일 크기.
  userSounds: 30, userSoundMinMs: 100, userSoundMaxMs: 15_000, userSoundFileBytes: 20 * MiB,
  // 원본 파일 임시 상한(계약 §6). ZIP64 대용량 시험을 마치면 없앤다.
  originalFileMediaBytes: 1 * GiB,
} as const;

export const CANVAS: Record<Orientation, { width: number; height: number }> = { landscape: { width: 1280, height: 720 }, portrait: { width: 720, height: 1280 } };
export const VIDEO_FPS: readonly VideoFps[] = [24, 25, 30];
export const VOLUMES: readonly Volume[] = [0, 0.5, 1];
// 효과음 크기: 작게·크게. 끄려면 지운다.
export const SOUND_VOLUMES: readonly SoundVolume[] = [0.5, 1];
// 사용자 소리를 저장하는 형식(48kHz 16비트 PCM WAV).
export const SOUND_RATE = 48000;
export const CLIP_SPEEDS: readonly ClipSpeed[] = [0.5, 1, 1.5, 2, 4];
export const CLIP_FITS: readonly ClipFit[] = ['contain', 'cover'];
export const BACKDROPS: readonly Backdrop[] = ['none', 'band', 'outline'];
// YouTube는 3분 이하이고 정사각형이거나 세로인 영상만 쇼츠로 분류한다(2024-10-15 이후 올린 영상, YouTube 도움말).
// 만들기를 막는 상한이 아니라 안내 기준이다. 세로 작품이 이 길이를 넘으면 편집 화면과 내보내기 결과 창에서 알려 준다.
export const SHORTS_MAX_MS = 180_000;
export const tooLongForShorts = (orientation: Orientation, totalMs: number) => orientation === 'portrait' && totalMs > SHORTS_MAX_MS;
export const MEDIA_MIMES: readonly MediaMime[] = ['video/mp4', 'video/quicktime', 'video/webm'];
export const VIDEO_SCHEMA_VERSION = 1;
export const DEFAULT_AUDIO = { originalVolume: 1, musicId: null, musicVolume: 0.5 } as const;

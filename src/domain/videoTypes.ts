// 영상 작품의 저장 형태. docs/video-contracts.md §2가 기준이다.
import type { TextAlign } from './types';

export type Orientation = 'landscape' | 'portrait';
export type VideoFps = 24 | 25 | 30;
export type Volume = 0 | 0.5 | 1;

// 조각 재생 속도. 1배는 저장하지 않는다(speed가 없으면 1배, 계약 §2).
export type ClipSpeed = 0.5 | 1 | 1.5 | 2 | 4;
// 원본 영상 안의 구간. 작품 안 시작 시각은 앞 조각 길이의 합으로 계산하고 저장하지 않는다.
export type Clip = { id: string; mediaId: string; inMs: number; outMs: number; muted: boolean; speed?: ClipSpeed };

type OverlayBase = { id: string; startMs: number; durationMs: number; x: number; y: number; width: number };
export type Backdrop = 'none' | 'band';
export type CaptionOverlay = OverlayBase & {
  type: 'caption'; text: string; fontId: string; fontSize: number; bold: boolean; color: string; align: TextAlign; lineHeight: number; backdrop: Backdrop;
};
export type MemeKind = 'sticker' | 'clip';
export type MemeOverlay = OverlayBase & { type: 'meme'; height: number; memeId: string; memeKind: MemeKind; soundOn: boolean };
// overlays 배열 앞쪽이 뒤에 그려지고 뒤쪽이 앞에 그려진다(자막과 밈을 한 배열에 둔다).
export type Overlay = CaptionOverlay | MemeOverlay;

export type AudioSettings = { originalVolume: Volume; musicId: string | null; musicVolume: Volume };

export type MediaMime = 'video/mp4' | 'video/quicktime' | 'video/webm';
// id는 원본 바이트의 조각 해시(storage/mediaHash.ts)다. 실제 바이트는 문서 밖(OPFS)에 둔다.
export type Media = {
  id: string; mime: MediaMime; byteLength: number; durationMs: number; width: number; height: number; rotation: 0 | 90 | 180 | 270;
  fps: number; hasAudio: boolean; videoCodec: string; audioCodec: string | null;
};

// 사용자가 넣은 밈(2026-12-04, 영상 계약 §2 memeManifest). id는 저장한 바이트의 SHA-256(64자리 hex)이고 바이트는 문서 밖(OPFS memes/)에 둔다.
// 1단계는 멈춘 그림만 받으며 항상 WebP로 다시 만들어 저장한다(kind 'sticker', durationMs 0). 움직이는 그림은 2단계에서 넓힌다.
export type UserMemeMime = 'image/webp';
export type UserMeme = { id: string; kind: 'sticker'; mime: UserMemeMime; byteLength: number; width: number; height: number; durationMs: number };

// 되돌리기가 복원하는 내용. revision·updatedAt은 내용과 분리한다.
// memeManifest: 자막·밈이 쓰는 사용자 밈 목록. 하나도 없으면 값이 undefined이고 저장할 때 필드를 빼서 앞 버전도 이 작품을 연다.
// 키를 없애지 않고 undefined로 두는 이유: 공통 틀(history.ts)이 내용을 작품 위에 펼쳐 덮으므로, 키가 없으면 예전 목록이 남는다.
export type VideoProjectContent = { title: string; orientation: Orientation; fps: VideoFps; clips: Clip[]; overlays: Overlay[]; audio: AudioSettings; mediaManifest: Media[]; memeManifest?: UserMeme[] };
export type VideoProject = VideoProjectContent & { schemaVersion: 1; kind: 'video'; id: string; revision: number; createdAt: string; updatedAt: string };

export type VideoProjectSummary = {
  projectId: string; kind: 'video'; title: string; updatedAt: string; revision: number; durationMs: number; thumbnailRevision: number | null; thumbnail: Blob | null;
};

// 내장 밈 목록의 항목 중 문서 검사에 필요한 값. 목록 자체는 앱 파일이다(계약 §2, V6에서 public/memes/manifest.json).
export type MemeInfo = { id: string; kind: MemeKind; width: number; height: number; durationMs: number };
export type BuiltinCatalog = { meme: (id: string) => MemeInfo | undefined; hasMusic: (id: string) => boolean };

// 명령 결과가 가리키는 요소. 되돌리기 뒤 UI가 이 요소를 선택하고 재생 막대를 그 시작으로 옮긴다(계약 §4).
export type VideoFocus = { kind: 'clip' | 'overlay'; id: string } | null;

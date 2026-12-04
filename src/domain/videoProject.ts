// 새 영상 작품. 방향(가로 영상·쇼츠)은 만들 때 고르고 바뀌지 않는다. 프레임률은 첫 영상이 들어올 때 정한다(영상 계약 §2).
import { DEFAULT_AUDIO, VIDEO_SCHEMA_VERSION } from './videoLimits';
import type { BuiltinCatalog, Orientation, VideoProject } from './videoTypes';

export function createVideoProject(newId: () => string, now: () => string, title = '내 영상', orientation: Orientation = 'landscape'): VideoProject {
  const at = now();
  return { schemaVersion: VIDEO_SCHEMA_VERSION, kind: 'video', id: newId(), title, revision: 0, createdAt: at, updatedAt: at, orientation, fps: 30, clips: [], overlays: [], audio: { ...DEFAULT_AUDIO }, mediaManifest: [] };
}

// 내장 밈·음악 목록. V6에서 public/memes/manifest.json·public/sounds/manifest.json을 읽어 채운다.
// 그 전에는 비어 있으므로 밈·음악을 참조하는 문서는 ASSET_MISSING으로 열리지 않는다(계약 §5: 목록에 없는 ID 거부).
export const EMPTY_CATALOG: BuiltinCatalog = { meme: () => undefined, hasMusic: () => false, sfx: () => undefined };

// 저장소에 넣는 형태. 사용자 밈·사용자 소리가 없으면 memeManifest·soundManifest 키를 뺀다(편집 중에는 undefined 값으로 남아 있다).
// v0.0.8 이하는 모르는 키가 있는 작품을 열지 않으므로, 사용자 밈·소리를 쓰지 않은 작품은 앞 버전에서도 열리게 한다.
export function storedVideoProject(project: VideoProject): VideoProject {
  let stored = project;
  for (const key of ['memeManifest', 'soundManifest'] as const) {
    if (stored[key] !== undefined || !(key in stored)) continue;
    const { [key]: _none, ...rest } = stored;
    stored = rest as VideoProject;
  }
  return stored;
}

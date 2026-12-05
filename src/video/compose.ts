// 한 프레임 합성(영상 계약 §7 composeFrame). 미리보기(scale 1)와 내보내기 Worker(scale 1.5)가 같은 함수를 쓴다.
// 영상 프레임을 조각의 맞춤(다 보이게 contain·꽉 채우기 cover)대로 그리고, 그 시각에 보이는 자막·밈을 overlays 배열 순서(뒤쪽이 위)대로 겹친다.
// DOM을 쓰지 않는다. 자막 그림은 메인 스레드에서 미리 만들어 assets로 받는다(captionImage.ts).
import type { ClipFit, MemeOverlay, Overlay } from '../domain/videoTypes';

export type Drawable = CanvasImageSource & { width?: number; height?: number; displayWidth?: number; displayHeight?: number };
// 자막 그림과 그 그림이 놓일 논리 좌표 상자(띠 여백 포함).
export type CaptionImage = { image: CanvasImageSource; left: number; top: number; width: number; height: number };
export type ComposeAssets = {
  caption: (overlay: Overlay) => CaptionImage | null;
  // 보이기 시작한 뒤 지난 시간 elapsed(ms)의 그림. 밈 길이로 반복하는 계산(timeline.ts memeTime)은 그림을 주는 쪽이 한다.
  // 아직 준비되지 않았으면 null이고 그 밈은 이 프레임에서 그리지 않는다.
  meme: (overlay: MemeOverlay, elapsed: number) => CanvasImageSource | null;
};
type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

// 겹침 요소는 startMs ≤ t < startMs + durationMs인 프레임에 보인다(끝은 포함하지 않는다, 계약 §3). t는 정수 ms다.
export const isVisible = (overlay: Overlay, t: number) => overlay.startMs <= t && t < overlay.startMs + overlay.durationMs;

// 영상 프레임이 화면(width × height)에 놓일 상자(계약 §3). 비율을 지키고 가운데에 맞춘다.
// contain은 화면 안에 다 들어가게(남는 곳은 검정), cover는 화면을 가득 덮게 맞춘다(넘친 부분은 화면 밖이라 잘린다. x나 y가 음수가 된다).
// 미리보기·내보내기·작은 그림이 모두 이 함수를 쓴다. 한 곳만 다른 식을 쓰면 화면에서 본 것과 파일이 달라진다.
export function frameRect(sourceWidth: number, sourceHeight: number, width: number, height: number, fit: ClipFit) {
  const scale = fit === 'cover' ? Math.max(width / sourceWidth, height / sourceHeight) : Math.min(width / sourceWidth, height / sourceHeight);
  const w = sourceWidth * scale, h = sourceHeight * scale;
  return { x: (width - w) / 2, y: (height - h) / 2, w, h };
}

// 영상과 화면의 가로세로 비율이 1% 안으로 같은지. 같으면 꽉 채워도 달라지는 것이 없어 화면이 단추를 끈다.
export const sameShape = (a: { width: number; height: number }, b: { width: number; height: number }) => Math.abs((a.width / a.height) / (b.width / b.height) - 1) <= 0.01;

export function drawFrame(ctx: Context, source: CanvasImageSource | null, sourceWidth: number, sourceHeight: number, width: number, height: number, fit: ClipFit) {
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, width, height);
  if (!source || !sourceWidth || !sourceHeight) return;
  const box = frameRect(sourceWidth, sourceHeight, width, height, fit);
  ctx.drawImage(source, box.x, box.y, box.w, box.h);
}

// 이미 영상 프레임이 그려진 캔버스 위에 겹침 요소를 그린다. scale은 논리 좌표 → 캔버스 픽셀 배율이다.
// 그린 요소의 id를 돌려준다(시험에서 미리보기의 보이는 시각을 확인한다).
export function drawOverlays(ctx: Context, overlays: readonly Overlay[], t: number, assets: ComposeAssets, scale: number, hiddenId?: string | null): string[] {
  const drawn: string[] = [];
  for (const overlay of overlays) {
    // 효과음은 소리만 있고 화면에 그리지 않는다.
    if (overlay.type === 'sound' || overlay.id === hiddenId || !isVisible(overlay, t)) continue;
    if (overlay.type === 'caption') {
      const picture = assets.caption(overlay);
      if (picture) { ctx.drawImage(picture.image, picture.left * scale, picture.top * scale, picture.width * scale, picture.height * scale); drawn.push(overlay.id); }
    } else {
      const picture = assets.meme(overlay, t - overlay.startMs);
      if (picture) { ctx.drawImage(picture, overlay.x * scale, overlay.y * scale, overlay.width * scale, overlay.height * scale); drawn.push(overlay.id); }
    }
  }
  return drawn;
}

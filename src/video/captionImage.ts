// 자막 그림(영상 계약 §3 자막). 줄 배치는 슬라이드와 같은 layoutText를 쓰므로 DOM이 있는 메인 스레드에서만 만든다.
// 미리보기는 scale 1, 내보내기는 scale 1.5로 같은 함수가 그린다. 반투명 띠는 글씨 영역 + 논리 8px 여백, 모서리 8, rgba(0,0,0,0.5).
// 글씨 테두리(outline)는 띠 없이 글씨 둘레에 선을 그린다.
import { fontCss, TEXT_LANG } from '../rendering/text/fonts';
import { displayLines, layoutText } from '../rendering/text/layoutText';
import type { CaptionOverlay } from '../domain/videoTypes';
import type { CaptionImage } from './compose';

export const CAPTION_PAD = 8;

// 글씨 테두리(backdrop 'outline', 2026-12-05). 굵기는 글자 크기의 0.16배(최소 4, 논리 px)이고 절반은 글자 밖으로 나간다.
// 색은 글씨가 밝으면 검정, 어두우면 흰색이다(밝기 = 0.299R + 0.587G + 0.114B, 절반 이상이면 밝다).
export const outlineWidth = (caption: Pick<CaptionOverlay, 'fontSize'>) => Math.max(4, caption.fontSize * 0.16);
export function outlineColor(color: string) {
  const value = parseInt(color.slice(1), 16);
  const brightness = 0.299 * ((value >> 16) & 255) + 0.587 * ((value >> 8) & 255) + 0.114 * (value & 255);
  return brightness >= 127.5 ? '#000000' : '#FFFFFF';
}
// 자막 그림의 여백. 띠·배경 없음은 8이고, 테두리는 글자 밖으로 나가는 굵기의 절반 + 1이 8보다 크면 그만큼 넓힌다(모자라면 큰 글씨의 테두리가 그림 가장자리에서 잘린다).
export const captionPad = (caption: Pick<CaptionOverlay, 'fontSize' | 'backdrop'>) => caption.backdrop === 'outline' ? Math.max(CAPTION_PAD, Math.ceil(outlineWidth(caption) / 2) + 1) : CAPTION_PAD;

// 자막이 차지하는 논리 상자(여백 포함). 선택 테두리는 여백 없는 글씨 상자를 쓴다.
export function captionBox(caption: CaptionOverlay) {
  const height = layoutText(caption).height, pad = captionPad(caption);
  return { left: caption.x - pad, top: caption.y - pad, width: caption.width + pad * 2, height: height + pad * 2 };
}

export function renderCaption(caption: CaptionOverlay, scale: number): CaptionImage {
  const box = captionBox(caption), pad = captionPad(caption);
  const canvas = document.createElement('canvas'); canvas.lang = TEXT_LANG;
  canvas.width = Math.max(1, Math.ceil(box.width * scale)); canvas.height = Math.max(1, Math.ceil(box.height * scale));
  const ctx = canvas.getContext('2d')!; ctx.scale(scale, scale);
  const layout = layoutText(caption);
  if (caption.backdrop === 'band') {
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.beginPath(); ctx.roundRect(0, 0, box.width, box.height, 8); ctx.fill();
  }
  ctx.fillStyle = caption.color; ctx.font = fontCss(caption); ctx.textBaseline = 'alphabetic';
  // 슬라이드 renderSlide와 같은 세로 위치 규칙(줄 상자 안 위아래 여백 균등).
  const metrics = ctx.measureText('가');
  const baseline = (layout.lineHeight - (metrics.fontBoundingBoxAscent + metrics.fontBoundingBoxDescent)) / 2 + metrics.fontBoundingBoxAscent;
  const lines = displayLines(layout, caption.align).map((line, i) => {
    const free = caption.width - ctx.measureText(line).width;
    return { line, x: pad + (caption.align === 'center' ? free / 2 : caption.align === 'right' ? free : 0), y: pad + i * layout.lineHeight + baseline };
  });
  // 테두리를 모든 줄에 먼저 그리고 글씨를 그 위에 채운다(줄 간격이 좁아도 아랫줄 테두리가 윗줄 글씨를 덮지 않는다).
  if (caption.backdrop === 'outline') {
    ctx.strokeStyle = outlineColor(caption.color); ctx.lineWidth = outlineWidth(caption); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    for (const { line, x, y } of lines) ctx.strokeText(line, x, y);
  }
  for (const { line, x, y } of lines) ctx.fillText(line, x, y);
  return { image: canvas, ...box };
}

// 같은 자막 내용·서식·배율은 한 번만 그린다(미리보기에서 매 프레임 다시 그리지 않는다).
const cache = new Map<string, CaptionImage>();
export function cachedCaption(caption: CaptionOverlay, scale: number) {
  const key = JSON.stringify([caption.text, caption.width, caption.fontId, caption.fontSize, caption.bold, caption.color, caption.align, caption.lineHeight, caption.backdrop, caption.x, caption.y, scale]);
  let image = cache.get(key);
  if (!image) {
    image = renderCaption(caption, scale);
    if (cache.size > 300) cache.delete(cache.keys().next().value!);
    cache.set(key, image);
  }
  return image;
}

// 글꼴이 바뀌면(조각 파일 도착) 줄 폭이 달라지므로 그린 그림을 버린다.
if (typeof document !== 'undefined') document.fonts?.addEventListener('loadingdone', () => cache.clear());

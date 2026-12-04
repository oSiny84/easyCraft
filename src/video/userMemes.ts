// 사용자 밈 받기(2026-12-04, docs/VIDEO_USER_MEME_REVIEW.md 조건 06). 붙여넣기·파일 가져오기가 같은 길을 쓴다.
// 헤더로 형식·크기를 먼저 보고(풀지 않는다) → 상한 검사 → 방향을 맞춰 풀기 → 긴 변 1280 이하로 줄이기 → WebP로 다시 만들기 → 해시.
// 항상 다시 만들므로 사진의 촬영 위치 같은 숨은 정보와 원래 파일 이름이 남지 않는다. 슬라이드 사진 넣기(src/assets/importAsset.ts)와 같은 순서다.
// 1단계는 멈춘 그림만 받는다. 움직이는 GIF·WebP·PNG는 첫 장면만 들어간다고 알린다.
import { isHeic, readImageHeader, sha256Hex } from '../assets/imageHeader';
import { fail, type Failure } from '../domain/types';
import { VIDEO_LIMITS } from '../domain/videoLimits';
import type { UserMeme } from '../domain/videoTypes';
import { checkUserMeme } from '../domain/videoValidate';
import { addToLibrary } from './memeLibrary';
import { storeUserMeme } from './mediaStore';

const WEBP_QUALITY = 0.9;
export const USER_MEME_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif,.png,.jpg,.jpeg,.webp,.gif';
type Header = { mime: string; width: number; height: number; animated: boolean };

// GIF 머리: 'GIF87a'·'GIF89a' 뒤에 논리 화면 폭·높이(little-endian 16비트). 움직이는지는 알 수 없어 GIF는 늘 첫 장면만 쓴다고 본다.
function readGifHeader(bytes: Uint8Array): Header | null {
  if (bytes.length < 10 || bytes[0] !== 0x47 || bytes[1] !== 0x49 || bytes[2] !== 0x46 || bytes[3] !== 0x38 || (bytes[4] !== 0x37 && bytes[4] !== 0x39) || bytes[5] !== 0x61) return null;
  return { mime: 'image/gif', width: bytes[6] | (bytes[7] << 8), height: bytes[8] | (bytes[9] << 8), animated: true };
}

export type PreparedMeme = { ok: true; meme: UserMeme; blob: Blob; note: string };

export async function prepareUserMeme(file: Blob): Promise<PreparedMeme | Failure> {
  if (file.size < 1) return fail('ASSET_INVALID', '빈 파일이에요.');
  if (file.size > VIDEO_LIMITS.userMemeInputBytesMax) return fail('LIMIT_EXCEEDED', '그림 파일이 너무 커요. 30MB 이하 그림을 골라 주세요.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (isHeic(bytes)) return fail('ASSET_INVALID', 'HEIC 사진은 넣을 수 없어요. JPEG나 PNG로 바꿔서 넣어 주세요.');
  // SVG·BMP 등은 받지 않는다. SVG는 스크립트를 담을 수 있다.
  const header: Header | null = readImageHeader(bytes) ?? readGifHeader(bytes);
  if (!header) return fail('ASSET_INVALID', 'PNG·JPEG·WebP·GIF 그림만 밈으로 넣을 수 있어요.');
  const { width, height } = header;
  if (width < 1 || height < 1 || width > VIDEO_LIMITS.userMemeInputSideMax || height > VIDEO_LIMITS.userMemeInputSideMax || width * height > VIDEO_LIMITS.userMemeInputPixelsMax) return fail('LIMIT_EXCEEDED', '그림 크기가 너무 커요.');
  if (Math.max(width / height, height / width) > VIDEO_LIMITS.userMemeAspectMax) return fail('ASSET_INVALID', '너무 길쭉한 그림은 밈으로 넣을 수 없어요.');

  let bitmap: ImageBitmap;
  // 브라우저가 EXIF 방향을 적용해 푼다. 움직이는 그림은 첫 장면이 나온다.
  try { bitmap = await createImageBitmap(new Blob([bytes], { type: header.mime }), { imageOrientation: 'from-image' }); }
  catch { return fail('ASSET_INVALID', '그림을 읽지 못했어요. 파일이 손상됐을 수 있어요.'); }
  try {
    const ratio = Math.min(1, VIDEO_LIMITS.userMemeSideMax / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * ratio)); canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
    const context = canvas.getContext('2d')!;
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', WEBP_QUALITY));
    const size = { width: canvas.width, height: canvas.height };
    canvas.width = canvas.height = 0;
    // 미리보기·내보내기가 WebP로 푼다. 브라우저가 WebP를 만들지 못하면(PNG로 대신 주면) 받지 않는다.
    if (!blob || blob.type !== 'image/webp') return fail('ASSET_INVALID', '이 브라우저에서는 그림을 밈으로 바꾸지 못했어요. Chrome이나 Edge를 써 주세요.');
    const stored = new Uint8Array(await blob.arrayBuffer());
    const meme: UserMeme = { id: await sha256Hex(stored), kind: 'sticker', mime: 'image/webp', byteLength: stored.length, width: size.width, height: size.height, durationMs: 0 };
    const problem = checkUserMeme(meme);
    if (problem) return problem;
    return { ok: true, meme, blob: new Blob([stored], { type: 'image/webp' }), note: header.animated ? '움직이는 그림은 아직 첫 장면만 들어가요.' : '' };
  } finally { bitmap.close(); }
}

export type ImportedMeme = { ok: true; meme: UserMeme; note: string };

// 그림을 받아 바이트를 저장하고 내 밈 보관함에 넣는다. 작품에 넣는 일(addMeme 명령)은 부르는 쪽이 한다.
// 바이트를 먼저 저장한다. 보관함에 넣기 전에 멈추면 바이트만 남고 다음 정리 때 지워진다.
export async function importUserMeme(file: Blob): Promise<ImportedMeme | Failure> {
  const prepared = await prepareUserMeme(file);
  if (!prepared.ok) return prepared;
  const stored = await storeUserMeme(prepared.meme.id, prepared.blob);
  if (!stored.ok) return stored.code === 'STORAGE_FULL' ? fail('STORAGE_FULL', '이 컴퓨터에 밈을 넣을 자리가 부족해요.') : fail(stored.code, '이 컴퓨터에 밈을 저장하지 못했어요.');
  try { await addToLibrary(prepared.meme); }
  catch { return fail('STORAGE_UNAVAILABLE', '내 밈 보관함에 넣지 못했어요.'); }
  return { ok: true, meme: prepared.meme, note: prepared.note };
}

// 파일 앞부분으로 컨테이너 종류를 본다(영상 계약 §6 가져오기 2단계). MP4·MOV는 4바이트 뒤 'ftyp', WebM·Matroska는 EBML 머리 1A 45 DF A3.
// 확장자·파일 형식 표시는 믿지 않는다. DOM에 의존하지 않는다.
import type { MediaMime } from '../domain/videoTypes';

export type Container = 'isobmff' | 'ebml' | null;

export function sniffContainer(head: Uint8Array): Container {
  if (head.length >= 8 && head[4] === 0x66 && head[5] === 0x74 && head[6] === 0x79 && head[7] === 0x70) return 'isobmff';
  if (head.length >= 4 && head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return 'ebml';
  return null;
}

// 컨테이너 읽기 라이브러리가 알려 준 MIME을 문서에 저장하는 3종으로 줄인다. Matroska(.mkv) 등은 받지 않는다.
export function documentMime(formatMime: string): MediaMime | null {
  const base = formatMime.split(';')[0].trim().toLowerCase();
  return base === 'video/mp4' || base === 'video/quicktime' || base === 'video/webm' ? base : null;
}

// 소리 파일의 종류(효과음 2단계, 계약 §6 소리 가져오기). WAV(RIFF…WAVE), MP3(ID3 머리 또는 MPEG 프레임 동기 FF Ex/Fx), OGG(OggS), FLAC(fLaC).
// MP4·WebM 머리('ftyp'·EBML)는 여기서 소리로 보지 않는다. 그런 파일은 영상 가져오기가 열어 보고, 영상 트랙이 없고 소리만 있으면 소리로 넘긴다.
export type AudioKind = 'wav' | 'mp3' | 'ogg' | 'flac';
export function sniffAudio(head: Uint8Array): AudioKind | null {
  const text = (from: number, length: number) => String.fromCharCode(...head.subarray(from, from + length));
  if (head.length >= 12 && text(0, 4) === 'RIFF' && text(8, 4) === 'WAVE') return 'wav';
  if (head.length >= 4 && text(0, 4) === 'OggS') return 'ogg';
  if (head.length >= 4 && text(0, 4) === 'fLaC') return 'flac';
  if (head.length >= 3 && text(0, 3) === 'ID3') return 'mp3';
  // MPEG 오디오 프레임: 11비트 동기(FF E0 이상), 레이어 값 00(예약)이 아님.
  if (head.length >= 2 && head[0] === 0xff && (head[1] & 0xe0) === 0xe0 && (head[1] & 0x06) !== 0) return 'mp3';
  return null;
}

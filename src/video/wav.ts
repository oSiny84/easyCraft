// 사용자 소리의 저장 형식(효과음 2단계, 영상 계약 §6 소리 가져오기): 48kHz 16비트 PCM WAV, 머리 44바이트.
// 가져오기 Worker가 쓰고, 원본 파일 열기가 머리를 다시 확인한다. DOM에 의존하지 않는다.
import { SOUND_RATE } from '../domain/videoLimits';
import type { UserSound } from '../domain/videoTypes';

export const WAV_HEADER_BYTES = 44;

// Float32 채널(−1~1)을 16비트 PCM WAV 바이트로 만든다. channels가 1이면 left만 쓴다.
export function encodeWav(left: Float32Array, right: Float32Array, channels: 1 | 2): Uint8Array {
  const frames = left.length;
  const bytes = new Uint8Array(WAV_HEADER_BYTES + frames * channels * 2);
  const view = new DataView(bytes.buffer);
  const text = (at: number, value: string) => { for (let i = 0; i < value.length; i++) bytes[at + i] = value.charCodeAt(i); };
  text(0, 'RIFF'); view.setUint32(4, bytes.length - 8, true); text(8, 'WAVE'); text(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, channels, true); view.setUint32(24, SOUND_RATE, true);
  view.setUint32(28, SOUND_RATE * channels * 2, true); view.setUint16(32, channels * 2, true); view.setUint16(34, 16, true);
  text(36, 'data'); view.setUint32(40, frames * channels * 2, true);
  const pcm = (value: number) => Math.max(-32768, Math.min(32767, Math.round(value * 32767)));
  for (let i = 0, at = WAV_HEADER_BYTES; i < frames; i++) {
    view.setInt16(at, pcm(left[i]), true); at += 2;
    if (channels === 2) { view.setInt16(at, pcm(right[i]), true); at += 2; }
  }
  return bytes;
}

// 머리가 이 앱이 쓰는 형식(PCM 16비트 48kHz, 채널 수·데이터 길이가 소리 정보와 같음)인지 본다.
export function wavMatches(head: Uint8Array, sound: UserSound): boolean {
  if (head.length < WAV_HEADER_BYTES) return false;
  const view = new DataView(head.buffer, head.byteOffset, WAV_HEADER_BYTES);
  const text = (at: number, length: number) => String.fromCharCode(...head.subarray(at, at + length));
  return text(0, 4) === 'RIFF' && text(8, 4) === 'WAVE' && text(12, 4) === 'fmt ' && view.getUint32(16, true) === 16 && view.getUint16(20, true) === 1
    && view.getUint16(22, true) === sound.channels && view.getUint32(24, true) === SOUND_RATE && view.getUint16(34, true) === 16
    && text(36, 4) === 'data' && view.getUint32(40, true) === sound.byteLength - WAV_HEADER_BYTES && view.getUint32(4, true) === sound.byteLength - 8;
}

export const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map(value => value.toString(16).padStart(2, '0')).join('');
// 사용자 소리 id: WAV 바이트 전체의 SHA-256(소리 파일은 3MB 이하라 한 번에 계산한다).
export const soundId = async (bytes: BufferSource) => hex(await crypto.subtle.digest('SHA-256', bytes));

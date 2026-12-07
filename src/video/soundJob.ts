// 소리 가져오기(효과음 2단계, 영상 계약 §6 소리 가져오기). mediaWorker 안에서 돈다(Mediabunny는 Worker에만 들어간다).
// 순서: 앞부분으로 소리 파일인지 확인 → 컨테이너를 열어 영상 트랙이 없고 소리 트랙이 있는지 → 길이를 먼저 읽어 15초 넘으면 풀지 않고 거부
// → 이 PC가 풀 수 있는지 → 48kHz로 풀기(audioMix.ts AudioReader, 내보내기와 같은 다시 표본화) → 앞뒤 무음 자르기 → 봉우리 0.9로 맞추기
// → 48kHz 16비트 WAV로 다시 만들기(원본의 태그·이름·사진이 빠진다) → SHA-256 id → OPFS sounds/<id>. 어느 단계가 실패해도 남기는 파일이 없다.
import { ALL_FORMATS, BlobSource, Input } from 'mediabunny';
import type { ErrorCode } from '../domain/types';
import { SOUND_RATE, VIDEO_LIMITS } from '../domain/videoLimits';
import type { UserSound } from '../domain/videoTypes';
import { AudioReader } from './audioMix';
import { directory } from './mediaStore';
import { sniffAudio, sniffContainer } from './sniff';
import { encodeWav, soundId } from './wav';

export class SoundStop extends Error { constructor(readonly code: ErrorCode, message: string) { super(message); } }
export const TOO_LONG_SOUND = '효과음은 15초까지 넣을 수 있어요. 더 짧은 소리를 골라 주세요.';

// 무음으로 보는 크기(−50dBFS)와 자를 때 앞뒤에 남기는 여유(5ms). 봉우리를 맞추는 크기.
const SILENCE = 0.003, PAD_FRAMES = Math.round(SOUND_RATE * 0.005), PEAK = 0.9;

type SyncHandle = { write(data: Uint8Array, options: { at: number }): number; truncate(size: number): void; flush(): void; close(): void };

// 앞뒤 무음을 자르고(여유 5ms) 봉우리를 PEAK로 맞춘다. 100ms보다 짧아지면 100ms를 남긴다. 소리가 없으면 null.
// start: 원래 소리에서 남긴 부분이 시작하는 표본 번호(목소리 녹음은 이만큼 뒤에 넣어야 말한 자리에 맞는다).
export function shapeSound(left: Float32Array, right: Float32Array) {
  const frames = left.length;
  const loud = (i: number) => Math.abs(left[i]) > SILENCE || Math.abs(right[i]) > SILENCE;
  let first = 0; while (first < frames && !loud(first)) first++;
  if (first === frames) return null;
  let last = frames - 1; while (last > first && !loud(last)) last--;
  let start = Math.max(0, first - PAD_FRAMES), end = Math.min(frames, last + 1 + PAD_FRAMES);
  const least = Math.round((VIDEO_LIMITS.userSoundMinMs / 1000) * SOUND_RATE);
  if (end - start < least) { end = Math.min(frames, start + least); start = Math.max(0, end - least); }
  const l = left.slice(start, end), r = right.slice(start, end);
  let peak = 0; for (let i = 0; i < l.length; i++) peak = Math.max(peak, Math.abs(l[i]), Math.abs(r[i]));
  const gain = PEAK / peak;
  for (let i = 0; i < l.length; i++) { l[i] *= gain; r[i] *= gain; }
  return { left: l, right: r, start };
}

async function readFacts(file: Blob) {
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  if (!sniffAudio(head) && !sniffContainer(head)) throw new SoundStop('ASSET_INVALID', '영상이나 소리 파일이 아니에요.');
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  try {
    try { await input.getFormat(); } catch { throw new SoundStop('ASSET_INVALID', '소리 파일을 읽지 못했어요. 파일이 손상됐을 수 있어요.'); }
    if (await input.getPrimaryVideoTrack().catch(() => null)) throw new SoundStop('ASSET_INVALID', '영상이 든 파일이에요. 영상 도구에서 넣어 주세요.');
    const track = await input.getPrimaryAudioTrack().catch(() => null);
    if (!track) throw new SoundStop('ASSET_INVALID', '소리가 들어 있지 않은 파일이에요.');
    let seconds: number, channels: number;
    try { seconds = await track.computeDuration(); channels = await track.getNumberOfChannels(); }
    catch { throw new SoundStop('ASSET_INVALID', '소리 파일을 읽지 못했어요. 파일이 손상됐을 수 있어요.'); }
    // 길이는 풀기 전에 본다. 긴 노래를 통째로 풀어 메모리를 쓰지 않기 위해서다.
    if (!Number.isFinite(seconds) || seconds * 1000 < VIDEO_LIMITS.userSoundMinMs) throw new SoundStop('ASSET_INVALID', '소리가 너무 짧아요.');
    if (seconds * 1000 > VIDEO_LIMITS.userSoundMaxMs + 1) throw new SoundStop('LIMIT_EXCEEDED', TOO_LONG_SOUND);
    if (!(await track.canDecode())) throw new SoundStop('MEDIA_UNSUPPORTED', '이 소리는 이 컴퓨터에서 읽을 수 없어요. MP3나 WAV 파일로 넣어 주세요.');
    return { seconds, channels: channels === 1 ? 1 as const : 2 as const };
  } finally { input.dispose(); }
}

// OPFS sounds/<id>에 쓴다. 임시 이름으로 쓴 뒤 옮겨, 쓰다 멈춘 파일이 그 id로 남지 않게 한다. 같은 바이트가 있으면 그대로 둔다.
async function store(id: string, bytes: Uint8Array) {
  const sounds = await directory('sounds');
  const existing = await sounds.getFileHandle(id).catch(() => null);
  if (existing && (await existing.getFile()).size === bytes.length) return;
  const temp = await directory('tmp'); const tempName = `${crypto.randomUUID()}.part`;
  const handle = await temp.getFileHandle(tempName, { create: true });
  try {
    const sync = await (handle as unknown as { createSyncAccessHandle(): Promise<SyncHandle> }).createSyncAccessHandle();
    try { sync.truncate(0); sync.write(bytes, { at: 0 }); sync.flush(); } finally { sync.close(); }
    if (existing) await sounds.removeEntry(id);
    const movable = handle as FileSystemFileHandle & { move?: (parent: FileSystemDirectoryHandle, name: string) => Promise<void> };
    if (movable.move) await movable.move(sounds, id);
    else { const target = await (await sounds.getFileHandle(id, { create: true })).createWritable(); await target.write(bytes as BufferSource); await target.close(); await temp.removeEntry(tempName); }
  } catch (error) {
    await temp.removeEntry(tempName).catch(() => undefined);
    if (error instanceof DOMException && error.name === 'QuotaExceededError') throw new SoundStop('STORAGE_FULL', '이 컴퓨터에 소리를 넣을 자리가 부족해요.');
    throw error;
  }
}

// leadMs: 앞에서 잘라 낸 무음 길이(2026-12-05 목소리 녹음). 소리 정보(UserSound)에는 넣지 않는다.
export async function importSoundFile(file: Blob, isCancelled: () => boolean): Promise<{ sound: UserSound; leadMs: number }> {
  const facts = await readFacts(file);
  const frames = Math.ceil(facts.seconds * SOUND_RATE);
  const left = new Float32Array(frames), right = new Float32Array(frames);
  const reader = await AudioReader.open(file);
  try { await reader.addTo(left, right, 0, frames, 1); }
  catch { throw new SoundStop('ASSET_INVALID', '소리 파일을 읽지 못했어요. 파일이 손상됐을 수 있어요.'); }
  finally { reader.close(); }
  if (isCancelled()) throw new SoundStop('CANCELLED', '소리 넣기를 멈췄어요.');
  const shaped = shapeSound(left, right);
  if (!shaped) throw new SoundStop('ASSET_INVALID', '소리가 들리지 않는 파일이에요.');
  const bytes = encodeWav(shaped.left, shaped.right, facts.channels);
  const id = await soundId(bytes as BufferSource);
  await store(id, bytes);
  return { sound: { id, byteLength: bytes.length, durationMs: Math.round((shaped.left.length / SOUND_RATE) * 1000), channels: facts.channels }, leadMs: Math.round((shaped.start / SOUND_RATE) * 1000) };
}

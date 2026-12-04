// 사용자 소리 바이트 저장소(효과음 2단계, 영상 계약 §6): OPFS canvacraft-video/sounds/<id>. id는 WAV 바이트의 SHA-256이다.
// 가져오기는 Worker(soundJob.ts)가 쓰고, 여기서는 읽기·원본 파일에서 꺼낸 바이트 넣기·정리를 한다.
// v0.0.8 이하의 정리 코드(removeMediaExcept)는 media·tmp만 보므로 이 폴더를 지우지 않는다.
import { fail, type Failure } from '../domain/types';
import { directory, hasRoomFor } from './mediaStore';

const ID = /^[0-9a-f]{64}$/;

export async function readSound(id: string): Promise<File | undefined> {
  if (!ID.test(id)) return undefined;
  try { return await (await (await directory('sounds')).getFileHandle(id)).getFile(); } catch { return undefined; }
}

export async function listSoundIds(): Promise<string[]> {
  const sounds = await directory('sounds'); const ids: string[] = [];
  for await (const [name] of (sounds as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) ids.push(name);
  return ids;
}

// 원본 파일에서 꺼내 해시·머리를 확인한 바이트를 그 id로 넣는다(videoFile.ts deserializeVideoProject가 확인한다).
export async function storeVerifiedSound(id: string, source: Blob): Promise<{ ok: true } | Failure> {
  if (!ID.test(id)) return fail('ASSET_INVALID', '내 효과음 ID가 올바르지 않아요.');
  try {
    const sounds = await directory('sounds');
    const existing = await sounds.getFileHandle(id).catch(() => null);
    if (existing && (await existing.getFile()).size === source.size) return { ok: true };
    if (!(await hasRoomFor(source.size))) return fail('STORAGE_FULL', '이 컴퓨터에 소리를 넣을 자리가 부족해요.');
    const writable = await (await sounds.getFileHandle(id, { create: true })).createWritable();
    try { await writable.write(await source.arrayBuffer()); await writable.close(); }
    catch (error) { await writable.abort().catch(() => undefined); throw error; }
    return { ok: true };
  } catch (error) {
    if (error instanceof DOMException && error.name === 'QuotaExceededError') return fail('STORAGE_FULL', '이 컴퓨터에 소리를 넣을 자리가 부족해요.');
    return fail('STORAGE_UNAVAILABLE', '이 컴퓨터에 소리를 저장하지 못했어요.');
  }
}

// 쓰이지 않는 소리를 지운다. used는 모든 작품의 soundManifest와 보관함의 id를 합친 것이다. 배타 영상 catalog 잠금 안에서만 부른다.
export async function removeSoundsExcept(used: ReadonlySet<string>): Promise<number> {
  const sounds = await directory('sounds'); let removed = 0;
  for (const id of await listSoundIds()) if (!used.has(id)) { await sounds.removeEntry(id); removed++; }
  return removed;
}

// 내보내기 메인 스레드 쪽(영상 계약 §7 exportVideo, §8 출력 순서). 스냅숏을 받아 글꼴·자막 그림(1.5배)·내장 밈/소리를 준비하고
// mediaWorker에 넘긴다. 진행률·취소를 중계하고, 끝나면 OPFS 임시 파일을 File로 돌려준다. 출력 중 편집은 스냅숏에 섞이지 않는다.
import { fail, type Failure } from '../domain/types';
import type { VideoProject } from '../domain/videoTypes';
import { fontCss } from '../rendering/text/fonts';
import { builtinBlob, type Builtins } from './builtins';
import { renderCaption } from './captionImage';
import type { ExportDone, ExportMeme, ExportRequest, ExportSound } from './exportJob';
import { memeSources } from './memePreview';
import { directory } from './mediaStore';
import { readSound } from './soundStore';
import type { ImportReply } from './mediaWorker';

export const EXPORT_SCALE = 1.5;
export type ExportResult = { ok: true; file: File; container: 'mp4' | 'webm'; bytes: number; durationMs: number; frames: number } | Failure;

export async function exportVideo(project: VideoProject, builtins: Builtins | null, options: { signal?: AbortSignal; onProgress?: (done: number, total: number) => void } = {}): Promise<ExportResult> {
  // 글꼴: 자막 글자에 필요한 조각을 먼저 받는다. 대체 글꼴로 만든 파일을 정상으로 내지 않는다.
  const captions = project.overlays.filter(overlay => overlay.type === 'caption');
  try {
    for (const caption of captions) await document.fonts.load(fontCss(caption), caption.text);
    if (!captions.every(caption => document.fonts.check(fontCss(caption), caption.text))) return fail('FONT_UNAVAILABLE', '글꼴을 불러오지 못했어요. 다시 시도해 주세요.');
  } catch { return fail('FONT_UNAVAILABLE', '글꼴을 불러오지 못했어요. 다시 시도해 주세요.'); }
  const images: ExportRequest['captions'] = [];
  for (const caption of captions) {
    const picture = renderCaption(caption, EXPORT_SCALE);
    images.push({ id: caption.id, image: await createImageBitmap(picture.image as HTMLCanvasElement), left: picture.left, top: picture.top, width: picture.width, height: picture.height });
  }
  // 밈: 내장 밈은 해시를 확인한 파일, 사용자 밈은 저장소의 파일을 넘긴다(미리보기와 같은 목록, memeSources). 효과음은 내장 밈에만 있다.
  const memes: ExportMeme[] = [];
  const sources = new Map(memeSources(builtins?.memes ?? [], project.memeManifest ?? []).map(source => [source.id, source]));
  for (const memeId of new Set(project.overlays.flatMap(overlay => overlay.type === 'meme' ? [overlay.memeId] : []))) {
    const source = sources.get(memeId);
    const blob = source && await source.load();
    if (!source || !blob) { images.forEach(caption => caption.image.close()); return fail('ASSET_MISSING', '밈 자료를 불러오지 못했어요. 다시 시도해 주세요.'); }
    const item = builtins?.memes.find(entry => entry.id === memeId);
    memes.push({ id: source.id, kind: source.kind, durationMs: source.durationMs, mime: source.mime, blob, soundId: item?.soundId ?? null });
  }
  // 효과음: 효과음 요소와 소리 켠 밈이 쓰는 소리만, 소리 ID마다 한 번.
  const soundIds = new Set<string>();
  for (const overlay of project.overlays) {
    if (overlay.type === 'sound') soundIds.add(overlay.soundId);
    else if (overlay.type === 'meme' && overlay.soundOn) { const soundId = memes.find(meme => meme.id === overlay.memeId)?.soundId; if (soundId) soundIds.add(soundId); }
  }
  const sounds: ExportSound[] = [];
  for (const soundId of soundIds) {
    // 사용자 소리(64자리 hex)는 저장소에서, 내장 효과음은 앱 파일(해시 확인)에서 받는다. 길이만큼 풀어 둔다(사용자 소리는 15초까지, 작품당 30종).
    const user = project.soundManifest?.find(entry => entry.id === soundId);
    const item = user ? null : builtins?.sfx.find(entry => entry.id === soundId);
    const blob = user ? await readSound(soundId) : item && await builtinBlob('sounds', item);
    const durationMs = user?.durationMs ?? item?.durationMs;
    if (!blob || durationMs === undefined || (user && blob.size !== user.byteLength)) { images.forEach(caption => caption.image.close()); return fail('ASSET_MISSING', '효과음을 불러오지 못했어요. 다시 시도해 주세요.'); }
    sounds.push({ id: soundId, blob, durationMs });
  }
  let music: ExportRequest['music'] = null;
  if (project.audio.musicId) {
    const item = builtins?.music.find(entry => entry.id === project.audio.musicId);
    const blob = item && await builtinBlob('sounds', item);
    if (!item || !blob) { images.forEach(caption => caption.image.close()); return fail('ASSET_MISSING', '배경음악을 불러오지 못했어요. 다시 시도해 주세요.'); }
    music = { blob, durationMs: item.durationMs };
  }
  if (options.signal?.aborted) { images.forEach(caption => caption.image.close()); return fail('CANCELLED', '내보내기를 멈췄어요.'); }

  const worker = new Worker(new URL('./mediaWorker.ts', import.meta.url), { type: 'module' });
  try {
    const reply = await new Promise<ExportDone | Failure>(resolve => {
      const onAbort = () => worker.postMessage({ type: 'cancel' });
      options.signal?.addEventListener('abort', onAbort, { once: true });
      worker.onmessage = (event: MessageEvent<ImportReply>) => {
        const message = event.data;
        if (message.type === 'progress') { options.onProgress?.(message.done, message.total); return; }
        options.signal?.removeEventListener('abort', onAbort);
        if (message.type === 'fail') resolve(fail(message.code, message.message));
        else if ('container' in message) resolve(message);
        else resolve(fail('EXPORT_FAILED', '영상 파일을 만들지 못했어요.'));
      };
      worker.onerror = () => resolve(fail('EXPORT_FAILED', '영상 파일을 만들지 못했어요. 새로고침한 뒤 다시 시도해 주세요.'));
      const request: ExportRequest = { type: 'export', project, captions: images, memes, sounds, music };
      worker.postMessage(request, images.map(caption => caption.image));
    });
    if (!('container' in reply)) return reply;
    const file = await (await (await directory('tmp')).getFileHandle(reply.file)).getFile();
    return { ok: true, file, container: reply.container, bytes: reply.bytes, durationMs: reply.durationMs, frames: reply.frames };
  } finally { worker.terminate(); }
}

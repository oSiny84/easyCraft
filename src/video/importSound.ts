// 소리 가져오기 메인 쪽(효과음 2단계, 영상 계약 §6 소리 가져오기). 크기·남은 자리를 먼저 보고, 나머지는 Worker(soundJob.ts)가 한다.
// 결과 UserSound를 돌려주면 화면이 보관함에 넣고 addSound를 보낸다. 실패하면 작품·보관함은 그대로이고 바이트도 남기지 않는다.
// 원본 파일명은 어디에도 남기지 않는다(화면에는 '내 소리 n'으로 보인다).
import { fail, type Failure } from '../domain/types';
import { VIDEO_LIMITS } from '../domain/videoLimits';
import type { UserSound } from '../domain/videoTypes';
import { hasRoomFor } from './mediaStore';
import type { ImportReply, ImportRequest } from './mediaWorker';

// leadMs: 앞에서 잘라 낸 무음 길이. 목소리 녹음이 말을 시작한 자리에 소리를 넣을 때 쓴다.
export async function importSound(file: Blob): Promise<{ ok: true; sound: UserSound; leadMs: number } | Failure> {
  if (file.size === 0) return fail('ASSET_INVALID', '빈 파일이에요.');
  if (file.size > VIDEO_LIMITS.userSoundFileBytes) return fail('LIMIT_EXCEEDED', '소리 파일이 너무 커요. 20MB까지, 15초 이내의 효과음을 넣어 주세요.');
  // 저장하는 WAV는 15초 스테레오여도 3MB 이하다.
  if (!(await hasRoomFor(3 * 1024 * 1024))) return fail('STORAGE_FULL', '이 컴퓨터에 소리를 넣을 자리가 부족해요.');
  const worker = new Worker(new URL('./mediaWorker.ts', import.meta.url), { type: 'module' });
  try {
    return await new Promise(resolve => {
      worker.onmessage = (event: MessageEvent<ImportReply>) => {
        const reply = event.data;
        if (reply.type === 'progress') return;
        resolve(reply.type === 'soundDone' ? { ok: true, sound: reply.sound, leadMs: reply.leadMs } : reply.type === 'fail' ? fail(reply.code, reply.message) : fail('STORAGE_UNAVAILABLE', '소리를 넣지 못했어요.'));
      };
      worker.onerror = () => resolve(fail('STORAGE_UNAVAILABLE', '소리를 넣지 못했어요. 새로고침한 뒤 다시 시도해 주세요.'));
      worker.postMessage({ type: 'importSound', file } satisfies ImportRequest);
    });
  } finally { worker.terminate(); }
}

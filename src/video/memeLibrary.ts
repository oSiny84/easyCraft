// 이 컴퓨터의 "내 밈" 보관함(2026-12-04, docs/VIDEO_USER_MEME_REVIEW.md 조건 03). 새 IndexedDB canvacraft-video-memes 버전 1.
// 영상 작품 데이터베이스(canvacraft-video 버전 1)는 올리지 않는다. 올리면 앞 버전으로 되돌렸을 때 영상 편집기가 열리지 않는다.
// 보관함은 기기별 상태라 작품 문서·되돌리기 기록과 따로 둔다. 바이트는 OPFS canvacraft-video/memes/<id>에 있다(mediaStore.ts).
import type { UserMeme } from '../domain/videoTypes';
import { checkUserMeme } from '../domain/videoValidate';

const DB_NAME = 'canvacraft-video-memes', VERSION = 1, STORE = 'memes';
export type LibraryMeme = { id: string; meme: UserMeme; addedAt: string };

function request<T>(req: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
}
function done(tx: IDBTransaction) {
  return new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onabort = tx.onerror = () => reject(tx.error); });
}
function open() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const opening = indexedDB.open(DB_NAME, VERSION);
    opening.onupgradeneeded = () => { opening.result.createObjectStore(STORE, { keyPath: 'id' }); };
    opening.onsuccess = () => resolve(opening.result); opening.onerror = () => reject(opening.error);
  });
}

// 최근에 넣은 것이 앞에 온다. 형식이 맞지 않는 항목은 보이지 않는다(지우지는 않는다).
export async function listLibrary(): Promise<LibraryMeme[]> {
  const db = await open();
  try {
    const rows = await request<LibraryMeme[]>(db.transaction(STORE).objectStore(STORE).getAll());
    return rows.filter(row => row && row.id === row.meme?.id && !checkUserMeme(row.meme) && typeof row.addedAt === 'string').sort((a, b) => b.addedAt.localeCompare(a.addedAt));
  } finally { db.close(); }
}

// 같은 그림을 다시 넣으면 넣은 시각만 새로 해 맨 앞으로 온다.
export async function addToLibrary(meme: UserMeme, addedAt = new Date().toISOString()) {
  const db = await open();
  try {
    const tx = db.transaction(STORE, 'readwrite'); const finished = done(tx);
    tx.objectStore(STORE).put({ id: meme.id, meme, addedAt } satisfies LibraryMeme);
    await finished;
  } finally { db.close(); }
}

// 보관함에서만 뺀다. 작품이 쓰는 밈의 바이트는 남고, 쓰는 작품이 없으면 다음 정리 때 지워진다(조건 04).
export async function removeFromLibrary(id: string) {
  const db = await open();
  try {
    const tx = db.transaction(STORE, 'readwrite'); const finished = done(tx);
    tx.objectStore(STORE).delete(id);
    await finished;
  } finally { db.close(); }
}

export async function libraryIds(): Promise<Set<string>> {
  const db = await open();
  try { return new Set(await request(db.transaction(STORE).objectStore(STORE).getAllKeys()) as string[]); }
  finally { db.close(); }
}

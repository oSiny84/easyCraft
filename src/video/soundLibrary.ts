// "내 효과음" 보관함(효과음 2단계, 영상 계약 §6). 이 컴퓨터에서 가져온 소리 목록이며 작품과 따로 남아 다른 작품에서도 쓴다.
// 새 IndexedDB canvacraft-video-library 버전 1. canvacraft-video 데이터베이스의 버전은 올리지 않는다(올리면 앞 버전이 영상 편집기를 열지 못한다).
// 저장 칸 memes는 사용자 밈 넣기(docs/VIDEO_USER_MEME_REVIEW.md)를 위해 미리 만들어 둔 빈 칸이다. 나중에 칸을 더하려고 버전을 올리지 않게 하기 위해서다.
// 원본 파일명은 저장하지 않는다. 이름은 "내 소리 n"이고 n은 넣은 순서로 정해져 지운 뒤에도 바뀌지 않는다.
import type { UserSound } from '../domain/videoTypes';

const DB_NAME = 'canvacraft-video-library', VERSION = 1;
export type LibrarySound = UserSound & { name: string; number: number; addedAt: string };

function request<T>(req: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
}
function done(tx: IDBTransaction) {
  return new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onabort = tx.onerror = () => reject(tx.error); });
}

export function openLibrary() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, VERSION);
    open.onupgradeneeded = () => {
      open.result.createObjectStore('sounds', { keyPath: 'id' });
      open.result.createObjectStore('memes', { keyPath: 'id' });
    };
    open.onsuccess = () => resolve(open.result); open.onerror = () => reject(open.error);
  });
}

export async function listLibrarySounds(): Promise<LibrarySound[]> {
  const db = await openLibrary();
  try { return (await request<LibrarySound[]>(db.transaction('sounds').objectStore('sounds').getAll())).sort((a, b) => a.number - b.number); }
  finally { db.close(); }
}

// 넣는다. 같은 id가 있으면 그 항목을 그대로 돌려준다.
export async function addLibrarySound(sound: UserSound): Promise<LibrarySound> {
  const db = await openLibrary();
  try {
    const tx = db.transaction('sounds', 'readwrite'); const finished = done(tx);
    const store = tx.objectStore('sounds');
    const existing = await request<LibrarySound | undefined>(store.get(sound.id));
    if (existing) { await finished; return existing; }
    // 번호는 지금까지 쓴 가장 큰 번호 + 1. 지운 번호는 다시 쓰지 않도록 마지막 번호를 따로 기억한다.
    const all = await request<LibrarySound[]>(store.getAll());
    const last = Number(localStorageNumber()) || 0;
    const number = Math.max(last, ...all.map(item => item.number), 0) + 1;
    const item: LibrarySound = { id: sound.id, byteLength: sound.byteLength, durationMs: sound.durationMs, channels: sound.channels, name: `내 소리 ${number}`, number, addedAt: new Date().toISOString() };
    store.put(item);
    await finished;
    saveLocalNumber(number);
    return item;
  } finally { db.close(); }
}

// 보관함에서만 뺀다. 바이트는 어느 작품도 쓰지 않을 때 작품 목록의 정리가 지운다(soundStore.ts removeSoundsExcept).
export async function removeLibrarySound(id: string) {
  const db = await openLibrary();
  try { const tx = db.transaction('sounds', 'readwrite'); const finished = done(tx); tx.objectStore('sounds').delete(id); await finished; }
  finally { db.close(); }
}

export async function librarySoundIds(): Promise<string[]> {
  const db = await openLibrary();
  try { return (await request(db.transaction('sounds').objectStore('sounds').getAllKeys())) as string[]; }
  finally { db.close(); }
}

// 마지막으로 쓴 번호. 읽지 못해도 보관함에 남은 번호로 이어 간다.
const NUMBER_KEY = 'canvacraft.video.soundNumber';
function localStorageNumber() { try { return localStorage.getItem(NUMBER_KEY); } catch { return null; } }
function saveLocalNumber(number: number) { try { localStorage.setItem(NUMBER_KEY, String(number)); } catch { /* 번호만 이어지지 않는다. */ } }

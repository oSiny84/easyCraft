import { test, expect, type Page } from '@playwright/test';

// 사용자 밈 저장(2026-12-04, docs/VIDEO_USER_MEME_REVIEW.md 조건 02·03·04·06). 브라우저 안에서 모듈을 직접 부른다.
// 시험 그림은 페이지의 캔버스로 그때 만든다(공개 저장소에 남의 그림을 올리지 않는다, 조건 11).

async function ready(page: Page) {
  await page.goto('/');
  await expect(page.getByRole('button', { name: '영상 만들기' })).toBeVisible();
}

const SETUP = `
  const memes = await import('/src/video/userMemes.ts');
  const library = await import('/src/video/memeLibrary.ts');
  const media = await import('/src/video/mediaStore.ts');
  const db = await import('/src/video/videoDatabase.ts');
  const { createVideoProject, EMPTY_CATALOG } = await import('/src/domain/videoProject.ts');
  const { createVideoStore } = await import('/src/state/videoStore.ts');
  // 단색 그림. type은 'image/png'·'image/jpeg'.
  const picture = async (width, height, type = 'image/png', color = '#e03131') => {
    const canvas = new OffscreenCanvas(width, height); const ctx = canvas.getContext('2d');
    ctx.fillStyle = color; ctx.fillRect(0, 0, width, height);
    return canvas.convertToBlob({ type });
  };
  const memeFiles = async () => { const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('canvacraft-video', { create: true }); const names = []; for await (const [name] of (await root.getDirectoryHandle('memes', { create: true })).entries()) names.push(name); return names; };
  const describe = (id, byteLength) => ({ id, mime: 'video/webm', byteLength, durationMs: 5000, width: 640, height: 360, rotation: 0, fps: 30, hasAudio: false, videoCodec: 'vp09.00.10.08', audioCodec: null });
  // 영상 1개와 사용자 밈 1개를 쓰는 작품.
  const projectWith = async meme => {
    const bytes = new Blob([crypto.getRandomValues(new Uint8Array(4096))]);
    const stored = await media.storeMedia(bytes);
    const store = createVideoStore(createVideoProject(() => crypto.randomUUID(), () => new Date().toISOString()), { catalog: EMPTY_CATALOG });
    const run = command => { const p = store.getProject(); return store.dispatch(p.id, p.revision, command); };
    run({ type: 'addClip', media: describe(stored.id, 4096) });
    const height = Math.round(320 * meme.height / meme.width * 100) / 100;
    const added = run({ type: 'addMeme', memeId: meme.id, memeKind: 'sticker', x: 100, y: 100, width: 320, height, startMs: 0, durationMs: 1000, soundOn: false, userMeme: meme });
    return { store, run, added };
  };
`;
const run = <T>(page: Page, body: string): Promise<T> => page.evaluate(`(async () => { ${SETUP} ${body} })()`) as Promise<T>;

test('그림을 받으면 긴 변 1280 이하 WebP로 다시 만들어 memes/에 저장하고 보관함에 넣는다', async ({ page }) => {
  await ready(page);
  const result = await run<any>(page, `
    const small = await memes.importUserMeme(await picture(600, 300));
    const big = await memes.importUserMeme(await picture(2000, 1000, 'image/jpeg', '#1c7ed6'));
    const again = await memes.importUserMeme(await picture(600, 300));
    const file = await media.readUserMeme(small.meme.id);
    const head = new TextDecoder('latin1').decode(new Uint8Array(await file.slice(0, 16).arrayBuffer()));
    return { small, big, again, head, size: file.size, files: (await memeFiles()).sort(), library: (await library.listLibrary()).map(row => row.id) };
  `);
  expect(result.small).toMatchObject({ ok: true, meme: { kind: 'sticker', mime: 'image/webp', width: 600, height: 300, durationMs: 0 } });
  expect(result.big).toMatchObject({ ok: true, meme: { width: 1280, height: 640 } });
  expect(result.head.slice(0, 4) + result.head.slice(8, 12)).toBe('RIFFWEBP');
  expect(result.size).toBe(result.small.meme.byteLength);
  // 같은 그림은 같은 id다. 파일은 둘, 보관함도 둘(최근 것이 앞).
  expect(result.again.meme.id).toBe(result.small.meme.id);
  expect(result.files).toEqual([result.small.meme.id, result.big.meme.id].sort());
  expect(result.library).toEqual([result.small.meme.id, result.big.meme.id]);
});

test('앞 버전의 정리(media/만 지움)와 이 버전의 정리 뒤에도 보관함·작품의 밈은 남는다', async ({ page }) => {
  await ready(page);
  const result = await run<any>(page, `
    const kept = (await memes.importUserMeme(await picture(400, 400, 'image/png', '#2f9e44'))).meme;
    const used = (await memes.importUserMeme(await picture(500, 250, 'image/png', '#f08c00'))).meme;
    const loose = (await memes.importUserMeme(await picture(300, 300, 'image/png', '#7048e8'))).meme;
    const { store } = await projectWith(used);
    const saved = await db.saveVideoProject(store.getProject());
    // v0.0.8 이하의 정리: 작품이 쓰는 영상만 남기고 media/·tmp/를 지운다. memes/는 모른다.
    await media.removeMediaExcept(new Set(store.getProject().mediaManifest.map(item => item.id)));
    const afterOld = (await memeFiles()).sort();
    // 보관함에서 used·loose를 뺀다. used는 작품이 써서 남고, loose는 쓰는 곳이 없어 지워진다.
    await library.removeFromLibrary(used.id); await library.removeFromLibrary(loose.id);
    await db.removeOrphanMedia();
    const afterNew = (await memeFiles()).sort();
    return { saved, ids: { kept: kept.id, used: used.id, loose: loose.id }, afterOld, afterNew };
  `);
  expect(result.saved).toMatchObject({ ok: true });
  const { kept, used, loose } = result.ids;
  expect(result.afterOld).toEqual([kept, used, loose].sort());
  expect(result.afterNew).toEqual([kept, used].sort());
});

test('영상 작품 데이터베이스 버전은 1 그대로이고, 보관함은 새 데이터베이스(버전 1)에 있다', async ({ page }) => {
  await ready(page);
  const result = await run<any>(page, `
    await memes.importUserMeme(await picture(200, 200));
    const { store } = await projectWith((await library.listLibrary())[0].meme);
    await db.saveVideoProject(store.getProject());
    return (await indexedDB.databases()).filter(item => item.name.startsWith('canvacraft-video')).map(item => [item.name, item.version]).sort();
  `);
  expect(result).toEqual([['canvacraft-video', 1], ['canvacraft-video-memes', 1]]);
});

test('저장·열기: 밈 바이트가 없으면 저장하지 않고 열지 않는다. 사용자 밈이 없는 작품의 저장본에는 memeManifest가 없다', async ({ page }) => {
  await ready(page);
  const result = await run<any>(page, `
    const meme = (await memes.importUserMeme(await picture(400, 200))).meme;
    const { store, run } = await projectWith(meme);
    const saved = await db.saveVideoProject(store.getProject());
    const opened = await db.openVideoProject(store.getProject().id, EMPTY_CATALOG);
    const raw = await new Promise(resolve => { const req = indexedDB.open('canvacraft-video'); req.onsuccess = () => { const get = req.result.transaction('projects').objectStore('projects').get(store.getProject().id); get.onsuccess = () => { resolve(get.result); req.result.close(); }; }; });
    // 밈을 지우면 목록이 빠지고, 저장본에도 키가 없다.
    run({ type: 'deleteOverlay', overlayId: store.getProject().overlays[0].id });
    await db.saveVideoProject(store.getProject());
    const plain = await new Promise(resolve => { const req = indexedDB.open('canvacraft-video'); req.onsuccess = () => { const get = req.result.transaction('projects').objectStore('projects').get(store.getProject().id); get.onsuccess = () => { resolve(get.result); req.result.close(); }; }; });
    // 밈 바이트를 지운 작품은 저장도 열기도 안 된다.
    const other = await projectWith(meme);
    await db.saveVideoProject(other.store.getProject());
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('canvacraft-video');
    await (await root.getDirectoryHandle('memes')).removeEntry(meme.id);
    other.run({ type: 'renameProject', title: '다시' });
    const savedMissing = await db.saveVideoProject(other.store.getProject());
    const openedMissing = await db.openVideoProject(other.store.getProject().id, EMPTY_CATALOG);
    return { saved, opened: opened.ok && opened.project.memeManifest, rawKeys: Object.keys(raw), plainKeys: Object.keys(plain), savedMissing, openedMissing };
  `);
  expect(result.saved).toMatchObject({ ok: true });
  expect(result.opened).toHaveLength(1);
  expect(result.rawKeys).toContain('memeManifest');
  expect(result.plainKeys).not.toContain('memeManifest');
  expect(result.savedMissing).toMatchObject({ ok: false, code: 'ASSET_MISSING' });
  expect(result.openedMissing).toMatchObject({ ok: false, code: 'ASSET_MISSING' });
});

test('들어온 파일 검사: 그림이 아닌 파일·SVG·너무 큰 그림·길쭉한 그림은 아무것도 남기지 않고, 사진의 위치 정보는 빠진다', async ({ page }) => {
  await ready(page);
  const result = await run<any>(page, `
    const results = {};
    results.text = await memes.importUserMeme(new Blob(['hello, this is not a picture'], { type: 'image/png' }));
    results.svg = await memes.importUserMeme(new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>alert(1)</script></svg>'], { type: 'image/svg+xml' }));
    // PNG 머리만 9000×9000이라고 적은 파일. 풀지 않고 거부해야 한다.
    const png = new Uint8Array(await (await picture(10, 10)).arrayBuffer());
    const view = new DataView(png.buffer); view.setUint32(16, 9000); view.setUint32(20, 9000);
    results.huge = await memes.importUserMeme(new Blob([png], { type: 'image/png' }));
    results.long = await memes.importUserMeme(await picture(900, 100));
    results.empty = await memes.importUserMeme(new Blob([]));
    const before = (await memeFiles()).length;
    // JPEG에 위치 정보(APP1 Exif)를 끼워 넣는다. 저장한 WebP에 그 글자가 없어야 한다.
    const jpeg = new Uint8Array(await (await picture(320, 240, 'image/jpeg', '#0b7285')).arrayBuffer());
    const secret = new TextEncoder().encode('Exif\\0\\0GPS-SECRET-37.5665N-126.9780E');
    const app1 = new Uint8Array(4 + secret.length); app1.set([0xff, 0xe1, (secret.length + 2) >> 8, (secret.length + 2) & 255]); app1.set(secret, 4);
    const tagged = new Uint8Array(jpeg.length + app1.length); tagged.set(jpeg.subarray(0, 2)); tagged.set(app1, 2); tagged.set(jpeg.subarray(2), 2 + app1.length);
    const hasSecret = bytes => new TextDecoder('latin1').decode(bytes).includes('GPS-SECRET');
    const photo = await memes.importUserMeme(new Blob([tagged], { type: 'image/jpeg' }));
    const stored = photo.ok ? new Uint8Array(await (await media.readUserMeme(photo.meme.id)).arrayBuffer()) : null;
    return { results, before, input: hasSecret(tagged), photo: photo.ok, leaked: stored ? hasSecret(stored) : null, library: (await library.listLibrary()).length };
  `);
  expect(result.results.text).toMatchObject({ ok: false, code: 'ASSET_INVALID' });
  expect(result.results.svg).toMatchObject({ ok: false, code: 'ASSET_INVALID' });
  expect(result.results.huge).toMatchObject({ ok: false, code: 'LIMIT_EXCEEDED' });
  expect(result.results.long).toMatchObject({ ok: false, code: 'ASSET_INVALID' });
  expect(result.results.empty).toMatchObject({ ok: false, code: 'ASSET_INVALID' });
  expect(result.before).toBe(0);
  expect(result).toMatchObject({ input: true, photo: true, leaked: false, library: 1 });
});

test('원본 파일: 사용자 밈 바이트가 memes/<id>.webp로 들어가 다른 컴퓨터에서도 열리고, 바뀌거나 빠진 밈은 열지 않는다', async ({ page }) => {
  await ready(page);
  const result = await run<any>(page, `
    const file = await import('/src/video/videoFile.ts');
    const zip = await import('/src/storage/storeZip.ts');
    const meme = (await memes.importUserMeme(await picture(480, 360, 'image/png', '#c2255c'))).meme;
    const { store } = await projectWith(meme);
    const project = store.getProject();
    const noResolver = await file.serializeVideoProject(project, media.readMedia);
    const made = await file.serializeVideoProject(project, media.readMedia, { resolveMeme: media.readUserMeme });
    // 내려받은 파일처럼 바이트를 복사해 둔다(저장소 파일을 가리키는 Blob은 그 파일을 지우면 읽을 수 없다).
    made.blob = new Blob([await made.blob.arrayBuffer()]);
    const names = (await zip.readStoreZip(made.blob, 72)).entries.map(entry => entry.name).sort();
    const json = JSON.parse(await (await zip.readStoreZip(made.blob, 72)).entries.find(entry => entry.name === 'project.json').blob.text());
    // 다른 컴퓨터: 밈 파일이 없다.
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('canvacraft-video');
    await (await root.getDirectoryHandle('memes')).removeEntry(meme.id);
    const opened = await file.deserializeVideoProject(made.blob, () => crypto.randomUUID(), EMPTY_CATALOG);
    const rebuild = async change => { const read = await zip.readStoreZip(made.blob, 72); return zip.writeStoreZip(change(read.entries.map(entry => ({ name: entry.name, blob: entry.blob })))); };
    const isMeme = entry => entry.name.startsWith('memes/');
    const flipped = async entries => Promise.all(entries.map(async entry => { if (!isMeme(entry)) return entry; const bytes = new Uint8Array(await entry.blob.arrayBuffer()); bytes[bytes.length - 1] ^= 0xff; return { ...entry, blob: new Blob([bytes]) }; }));
    const changed = await file.deserializeVideoProject(await zip.writeStoreZip(await flipped((await zip.readStoreZip(made.blob, 72)).entries.map(entry => ({ name: entry.name, blob: entry.blob })))), () => crypto.randomUUID(), EMPTY_CATALOG);
    const missing = await file.deserializeVideoProject(await rebuild(entries => entries.filter(entry => !isMeme(entry))), () => crypto.randomUUID(), EMPTY_CATALOG);
    const extra = await file.deserializeVideoProject(await rebuild(entries => [...entries, { name: 'memes/' + 'e'.repeat(64) + '.webp', blob: new Blob(['x']) }]), () => crypto.randomUUID(), EMPTY_CATALOG);
    const png = await file.deserializeVideoProject(await rebuild(entries => entries.map(entry => isMeme(entry) ? { ...entry, name: entry.name.replace('.webp', '.png') } : entry)), () => crypto.randomUUID(), EMPTY_CATALOG);
    return { noResolver, names, json: json.memeManifest, meme, opened: opened.ok ? { memes: [...opened.memes.keys()], size: opened.memes.get(meme.id).size, manifest: opened.project.memeManifest } : opened, changed, missing, extra, png };
  `);
  expect(result.noResolver).toMatchObject({ ok: false, code: 'ASSET_MISSING' });
  expect(result.names).toContain(`memes/${result.meme.id}.webp`);
  expect(result.json).toEqual([result.meme]);
  expect(result.opened).toMatchObject({ memes: [result.meme.id], size: result.meme.byteLength, manifest: [result.meme] });
  expect(result.changed).toMatchObject({ ok: false, code: 'ASSET_INVALID' });
  expect(result.missing).toMatchObject({ ok: false, code: 'ASSET_MISSING' });
  expect(result.extra).toMatchObject({ ok: false, code: 'ASSET_MISSING' });
  expect(result.png).toMatchObject({ ok: false, code: 'INVALID_VALUE' });
});

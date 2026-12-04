import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';
import { makeWav, tone } from '../contracts/wavHelpers';

// 효과음 2단계(docs/VIDEO_SOUND_EFFECTS_REVIEW.md 조건 05~10·15): 소리 파일 가져오기 → 48kHz WAV로 다시 만들어 OPFS sounds/에 저장 →
// 작품 문서의 soundManifest와 기기의 "내 효과음" 보관함. 끌어놓기가 영상·소리를 구분하고, 정리·원본 파일·내보내기가 사용자 소리를 다룬다.
const FIXTURE = 'tests/fixtures/video';
const OUT = 'artifacts/video-user-sound';
const status = (page: Page) => page.getByRole('status');
const doc = (page: Page) => page.evaluate(() => JSON.parse(JSON.stringify((window as any).__canvacraftVideo.store.getProject())));
const run = (page: Page, command: any) => page.evaluate(command => { const { store } = (window as any).__canvacraftVideo; const p = store.getProject(); return store.dispatch(p.id, p.revision, command); }, command);
const rail = (page: Page, name: string) => page.getByRole('navigation', { name: '도구' }).getByRole('button', { name });
const seek = (page: Page, ms: number) => page.evaluate(ms => (window as any).__canvacraftVideo.player.seek(ms), ms);
const library = (page: Page) => page.getByRole('list', { name: '내 효과음' });
// OPFS canvacraft-video/sounds/ 안의 파일 이름과 크기.
const storedSounds = (page: Page) => page.evaluate(async () => {
  const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('canvacraft-video', { create: true });
  const dir = await root.getDirectoryHandle('sounds', { create: true });
  const found: Record<string, number> = {};
  for await (const [name, handle] of (dir as any).entries()) found[name] = (await (handle as FileSystemFileHandle).getFile()).size;
  return found;
});
const soundFile = (name: string, buffer: Buffer, mimeType = 'audio/wav') => ({ name, mimeType, buffer });

async function videoWithClips(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: '영상 만들기' }).click();
  await page.getByRole('button', { name: '새 작품' }).click();
  await page.getByRole('dialog', { name: '새 영상 고르기' }).getByRole('button', { name: '가로 영상' }).click();
  const file = async (name: string) => ({ name, mimeType: 'video/webm', buffer: await fs.readFile(path.join(FIXTURE, name)) });
  await page.getByTestId('import-video').setInputFiles([await file('a.webm'), await file('b.webm')]);
  await expect(status(page)).toContainText('영상 2개를 넣었어요', { timeout: 20000 });
}

// 편집기 화면에 파일을 끌어다 놓는다(영상·소리 구분을 시험한다).
async function drop(page: Page, files: { name: string; mimeType: string; buffer: Buffer }[]) {
  await page.evaluate(files => {
    const dt = new DataTransfer();
    for (const file of files) dt.items.add(new File([Uint8Array.from(atob(file.base64), char => char.charCodeAt(0))], file.name, { type: file.mimeType }));
    document.querySelector('.video-app')!.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
  }, files.map(file => ({ name: file.name, mimeType: file.mimeType, base64: file.buffer.toString('base64') })));
}

test('파일에서 가져오기: 재생 막대 위치에 들어가고, 작품 문서·내 효과음·저장소에 남으며, 새로고침해도 열린다', async ({ page }) => {
  await videoWithClips(page);
  await seek(page, 1000);
  await rail(page, '소리').click();
  await page.getByTestId('import-sound').setInputFiles(soundFile('내 밈소리.wav', tone(2, 1000)));
  await expect(library(page).getByRole('button', { name: '내 소리 1 넣기' })).toBeVisible({ timeout: 10000 });
  const project = await doc(page);
  const [sound] = project.overlays;
  expect(sound).toMatchObject({ type: 'sound', startMs: 1000, durationMs: 2000, volume: 1 });
  expect(sound.soundId).toMatch(/^[0-9a-f]{64}$/);
  expect(project.soundManifest).toEqual([{ id: sound.soundId, byteLength: 44 + 96000 * 2 * 2, durationMs: 2000, channels: 2 }]);
  expect(await storedSounds(page)).toEqual({ [sound.soundId]: 44 + 96000 * 2 * 2 });
  // 원본 파일명은 어디에도 남기지 않는다.
  expect(JSON.stringify(project)).not.toContain('밈소리');
  await expect(page.getByRole('button', { name: /^효과음 내 소리 1/ })).toBeVisible();
  // 같은 파일을 다시 넣으면 보관함·저장소는 하나 그대로이고 효과음만 하나 더 생긴다.
  await page.getByTestId('import-sound').setInputFiles(soundFile('again.wav', tone(2, 1000)));
  await expect.poll(async () => (await doc(page)).overlays.length).toBe(2);
  await expect(library(page).getByRole('listitem')).toHaveCount(1);
  expect((await doc(page)).soundManifest).toHaveLength(1);
  // 자동 저장(변경 1초 뒤)을 기다린 뒤 새로고침한다.
  await expect(page.getByTestId('save-state')).toHaveText('저장됨', { timeout: 10000 });
  await page.reload();
  await expect(status(page)).toContainText('저장된 작품을 열었어요', { timeout: 10000 });
  expect((await doc(page)).soundManifest).toEqual(project.soundManifest);
  await fs.mkdir(OUT, { recursive: true });
  await rail(page, '소리').click();
  await page.screenshot({ path: path.join(OUT, 'library.png') });
});

test('가져온 소리: 48kHz로 다시 만들고, 앞뒤 무음을 잘라 바로 나게 하며, 모노는 모노로, 작은 소리는 크게 맞춘다', async ({ page }) => {
  await videoWithClips(page);
  await rail(page, '소리').click();
  // 22,050Hz 모노: 0.3초 무음 + 0.5초 440Hz(크기 0.05) + 0.2초 무음.
  const rate = 22050;
  const wav = makeWav(rate, 1, i => (i >= 0.3 * rate && i < 0.8 * rate ? 0.05 * Math.sin((2 * Math.PI * 440 * i) / rate) : 0), rate);
  await page.getByTestId('import-sound').setInputFiles(soundFile('quiet.wav', wav));
  await expect.poll(async () => (await doc(page)).soundManifest?.length ?? 0, { timeout: 10000 }).toBe(1);
  const [info] = (await doc(page)).soundManifest;
  expect(info.channels).toBe(1);
  expect(Math.abs(info.durationMs - 500)).toBeLessThanOrEqual(20);
  const facts = await page.evaluate(async id => {
    const { readSound } = await import('/src/video/soundStore.ts' as string);
    const bytes = new DataView(await (await readSound(id)).arrayBuffer());
    let peak = 0; for (let at = 44; at < bytes.byteLength; at += 2) peak = Math.max(peak, Math.abs(bytes.getInt16(at, true)) / 32767);
    return { rate: bytes.getUint32(24, true), channels: bytes.getUint16(22, true), bits: bytes.getUint16(34, true), peak };
  }, info.id);
  expect(facts).toMatchObject({ rate: 48000, channels: 1, bits: 16 });
  expect(facts.peak).toBeGreaterThan(0.85);
  expect(facts.peak).toBeLessThan(0.95);
});

test('넣지 않는 파일: 15초 넘는 소리, 소리도 영상도 아닌 파일은 안내만 하고 아무것도 남기지 않는다', async ({ page }) => {
  await videoWithClips(page);
  await rail(page, '소리').click();
  await page.getByTestId('import-sound').setInputFiles(soundFile('long.wav', tone(16, 300, 0.3, 48000, 1)));
  await expect(status(page)).toContainText('15초까지', { timeout: 10000 });
  await drop(page, [soundFile('fake.mp3', Buffer.from('this is not a sound file at all'), 'audio/mpeg')]);
  await expect(status(page)).toContainText('영상이나 소리 파일이 아니에요');
  expect((await doc(page)).overlays).toHaveLength(0);
  expect(await storedSounds(page)).toEqual({});
  await expect(library(page).getByRole('listitem')).toHaveCount(0);
});

test('끌어놓기: 소리 파일과 소리만 든 WebM은 효과음으로, 영상은 조각으로 들어간다', async ({ page }) => {
  await videoWithClips(page);
  await seek(page, 500);
  // 소리만 든 WebM(Opus)을 페이지에서 만든다.
  const audioOnly = Buffer.from(await page.evaluate(async () => {
    const mb = await import('/node_modules/mediabunny/dist/modules/src/index.js' as string);
    const target = new mb.BufferTarget();
    const output = new mb.Output({ format: new mb.WebMOutputFormat(), target });
    const source = new mb.AudioSampleSource({ codec: 'opus', bitrate: 64_000 });
    output.addAudioTrack(source); await output.start();
    const data = new Float32Array(48000); for (let i = 0; i < data.length; i++) data[i] = 0.4 * Math.sin((2 * Math.PI * 600 * i) / 48000);
    const sample = new mb.AudioSample({ data, format: 'f32', numberOfChannels: 1, sampleRate: 48000, timestamp: 0 });
    await source.add(sample); sample.close(); await output.finalize();
    return Array.from(new Uint8Array(target.buffer));
  }));
  await drop(page, [soundFile('beep.wav', tone(0.5, 800)), soundFile('voice.webm', audioOnly, 'audio/webm'), { name: 'a.webm', mimeType: 'video/webm', buffer: await fs.readFile(path.join(FIXTURE, 'a.webm')) }]);
  await expect.poll(async () => (await doc(page)).clips.length, { timeout: 20000 }).toBe(3);
  const project = await doc(page);
  expect(project.overlays.map((item: any) => item.type)).toEqual(['sound', 'sound']);
  expect(project.soundManifest).toHaveLength(2);
  expect(Math.abs(project.soundManifest[1].durationMs - 1000)).toBeLessThanOrEqual(60);
});

test('정리: 보관함에만 있는 소리와 작품이 쓰는 소리는 남고, 앞 버전의 정리도 지우지 않으며, 보관함에서 지운 소리는 쓰는 작품이 없을 때만 지운다', async ({ page }) => {
  await videoWithClips(page);
  await rail(page, '소리').click();
  await page.getByTestId('import-sound').setInputFiles(soundFile('used.wav', tone(0.5, 500)));
  await expect.poll(async () => (await doc(page)).soundManifest?.length ?? 0, { timeout: 10000 }).toBe(1);
  const used = (await doc(page)).soundManifest[0].id;
  // 둘째 소리는 넣은 뒤 되돌려 보관함에만 둔다.
  await page.getByTestId('import-sound').setInputFiles(soundFile('kept.wav', tone(0.5, 900)));
  await expect(library(page).getByRole('listitem')).toHaveCount(2, { timeout: 10000 });
  await page.keyboard.press('Control+z');
  expect((await doc(page)).soundManifest).toHaveLength(1);
  const both = Object.keys(await storedSounds(page));
  expect(both).toHaveLength(2);
  const kept = both.find(id => id !== used)!;
  const mediaIds = (await doc(page)).mediaManifest.map((item: any) => item.id);
  // 작품 목록으로 가면 정리가 돈다. 둘 다 남는다.
  await page.getByRole('button', { name: '작품 목록' }).click();
  await expect(page.getByRole('heading', { name: '내 영상' })).toBeVisible();
  await page.waitForTimeout(500);
  expect(Object.keys(await storedSounds(page)).sort()).toEqual([used, kept].sort());
  // 앞 버전(v0.0.8)의 정리는 작품이 쓰는 영상만 남기고 media/·tmp/를 지운다. sounds/는 보지 않으므로 소리는 그대로다.
  await page.evaluate(async ids => { const { removeMediaExcept } = await import('/src/video/mediaStore.ts' as string); await removeMediaExcept(new Set(ids)); }, mediaIds);
  expect(Object.keys(await storedSounds(page)).sort()).toEqual([used, kept].sort());
  // 작품을 다시 열어 보관함에서 둘 다 지우고 목록으로 가면, 작품이 쓰는 소리만 남는다.
  await page.getByRole('button', { name: '내 영상 열기' }).click();
  await rail(page, '소리').click();
  await library(page).getByRole('button', { name: '내 소리 2 지우기' }).click();
  await library(page).getByRole('button', { name: '내 소리 1 지우기' }).click();
  await expect(library(page).getByRole('listitem')).toHaveCount(0);
  await page.getByRole('button', { name: '작품 목록' }).click();
  await expect.poll(async () => Object.keys(await storedSounds(page)), { timeout: 5000 }).toEqual([used]);
});

// 내보낸 파일에서 [fromMs, toMs) 구간의 소리 크기(RMS, 왼쪽 채널).
async function rms(page: Page, file: string, from: number, to: number) {
  const base64 = (await fs.readFile(file)).toString('base64');
  return page.evaluate(async ({ base64, from, to }) => {
    const mb = await import('/node_modules/mediabunny/dist/modules/src/index.js' as string);
    const input = new mb.Input({ formats: mb.ALL_FORMATS, source: new mb.BufferSource(Uint8Array.from(atob(base64), char => char.charCodeAt(0))) });
    let sum = 0, count = 0;
    for await (const sample of new mb.AudioSampleSink(await input.getPrimaryAudioTrack()).samples(from / 1000, to / 1000)) {
      const data = new Float32Array(sample.numberOfFrames); sample.copyTo(data, { planeIndex: 0, format: 'f32-planar' });
      for (let i = 0; i < data.length; i++) { const t = (sample.timestamp + i / sample.sampleRate) * 1000; if (t >= from && t < to) { sum += data[i] * data[i]; count++; } }
      sample.close();
    }
    input.dispose();
    return Math.sqrt(sum / Math.max(1, count));
  }, { base64, from, to });
}

test('내보내기: 3초보다 긴 사용자 소리도 끝까지 들어가고(3초 고정 버퍼가 아니다), 원본 파일로 다른 브라우저에서 다시 열린다', async ({ page, browser }) => {
  await videoWithClips(page);
  for (const clip of (await doc(page)).clips) await run(page, { type: 'setClipMuted', clipId: clip.id, muted: true });
  await seek(page, 0);
  await rail(page, '소리').click();
  await page.getByTestId('import-sound').setInputFiles(soundFile('long-tone.wav', tone(3.4, 1000)));
  await expect.poll(async () => (await doc(page)).overlays.length, { timeout: 10000 }).toBe(1);
  const waiting = page.waitForEvent('download', { timeout: 60000 });
  await page.getByRole('button', { name: '내보내기' }).click();
  await fs.mkdir(OUT, { recursive: true });
  const file = path.join(OUT, 'user-sound.mp4'); await (await waiting).saveAs(file);
  await page.getByRole('dialog', { name: '내보내기 결과' }).getByRole('button', { name: '닫기' }).click();
  const early = await rms(page, file, 1000, 1100), late = await rms(page, file, 3100, 3300);
  console.log(JSON.stringify({ early, late }));
  expect(early).toBeGreaterThan(0.1);
  expect(late).toBeGreaterThan(0.1);

  // 원본 파일: 소리 바이트가 함께 들어가 다른 브라우저에서 열린다.
  const project = await doc(page);
  await page.getByRole('button', { name: '파일', exact: true }).click();
  await page.getByRole('menuitem', { name: '원본 저장' }).click();
  const saving = page.waitForEvent('download');
  await page.getByRole('alertdialog', { name: '원본 저장' }).getByRole('button', { name: '내려받기' }).click();
  const original = path.join(OUT, 'user-sound.canvavideo'); await (await saving).saveAs(original);
  const other = await browser.newContext({ viewport: { width: 1440, height: 1000 } }); const otherPage = await other.newPage();
  await otherPage.goto('/');
  await otherPage.getByRole('button', { name: '영상 만들기' }).click();
  await otherPage.getByTestId('open-video-file').setInputFiles(original);
  await expect(otherPage.getByTestId('save-state')).toHaveText('저장됨', { timeout: 10000 });
  expect((await doc(otherPage)).soundManifest).toEqual(project.soundManifest);
  expect(await storedSounds(otherPage)).toEqual({ [project.soundManifest[0].id]: project.soundManifest[0].byteLength });
  // 다른 컴퓨터의 내 효과음에는 저절로 넣지 않는다.
  await rail(otherPage, '소리').click();
  await expect(library(otherPage).getByRole('listitem')).toHaveCount(0);
  await other.close();
});

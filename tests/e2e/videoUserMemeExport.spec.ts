import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';

// 사용자 밈 미리보기·내보내기(2026-12-04, docs/VIDEO_USER_MEME_REVIEW.md 조건 07). 시험 그림은 페이지의 캔버스로 만든 초록 단색이다.
const FIXTURE = 'tests/fixtures/video';
const OUT = 'artifacts/video-user-meme';
const doc = (page: Page) => page.evaluate(() => JSON.parse(JSON.stringify((window as any).__canvacraftVideo.store.getProject())));

test('사용자 밈이 미리보기에 그려지고, 내보낸 MP4에서 보이는 시간에만 그 자리에 나온다. 원본 파일로 다시 열어도 그대로다', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '영상 만들기' }).click();
  await page.getByRole('button', { name: '새 작품' }).click();
  await page.getByRole('dialog', { name: '새 영상 고르기' }).getByRole('button', { name: '가로 영상' }).click();
  await page.getByTestId('import-video').setInputFiles({ name: 'a.webm', mimeType: 'video/webm', buffer: await fs.readFile(path.join(FIXTURE, 'a.webm')) });
  await expect(page.getByRole('status')).toContainText('영상을 넣었어요', { timeout: 20000 });

  // 초록 단색 400×300 그림을 사용자 밈으로 받아 (200,150)에 400×300으로 0.5~1.5초 동안 놓는다(a.webm은 2초).
  const added = await page.evaluate(async () => {
    const memes = await import('/src/video/userMemes.ts' as string);
    const canvas = new OffscreenCanvas(400, 300); const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#00ff00'; ctx.fillRect(0, 0, 400, 300);
    const imported = await memes.importUserMeme(await canvas.convertToBlob({ type: 'image/png' }));
    const { store } = (window as any).__canvacraftVideo; const p = store.getProject();
    return store.dispatch(p.id, p.revision, { type: 'addMeme', memeId: imported.meme.id, memeKind: 'sticker', x: 200, y: 150, width: 400, height: 300, startMs: 500, durationMs: 1000, soundOn: false, userMeme: imported.meme });
  });
  expect(added).toMatchObject({ ok: true });
  const project = await doc(page);
  expect(project.memeManifest).toHaveLength(1);

  // 미리보기: 1초로 옮기면 밈이 그려진다(그린 요소 id 목록에 들어간다).
  await page.evaluate(() => (window as any).__canvacraftVideo.player.seek(1000));
  await expect.poll(() => page.evaluate(() => (window as any).__canvacraftVideo.drawn()?.ids ?? [])).toContain(project.overlays[0].id);
  await expect.poll(() => page.evaluate(() => { const canvas = document.querySelector('[data-testid="preview"]') as HTMLCanvasElement; const x = Math.round(canvas.width * 400 / 1280), y = Math.round(canvas.height * 300 / 720); const [r, g, b] = canvas.getContext('2d')!.getImageData(x, y, 1, 1).data; return g > 200 && r < 80 && b < 80; })).toBe(true);
  await fs.mkdir(OUT, { recursive: true });
  await page.screenshot({ path: path.join(OUT, 'preview.png') });

  const waiting = page.waitForEvent('download', { timeout: 60000 });
  await page.getByRole('button', { name: '내보내기' }).click();
  const download = await waiting;
  const saved = path.join(OUT, 'user-meme.mp4'); await download.saveAs(saved);
  await page.getByRole('dialog', { name: '내보내기 결과' }).getByRole('button', { name: '닫기' }).click();

  // 출력은 1.5배(1920×1080). 밈 가운데 (400,300) → (600,450). 0.25초·1초·1.75초 프레임을 본다.
  const base64 = (await fs.readFile(saved)).toString('base64');
  const frames = await page.evaluate(async base64 => {
    const mb = await import('/node_modules/mediabunny/dist/modules/src/index.js' as string);
    const bytes = Uint8Array.from(atob(base64), char => char.charCodeAt(0));
    const input = new mb.Input({ formats: mb.ALL_FORMATS, source: new mb.BufferSource(bytes) });
    const video = await input.getPrimaryVideoTrack();
    const canvas = new OffscreenCanvas(video.displayWidth, video.displayHeight); const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const sink = new mb.VideoSampleSink(video); const out: number[][] = [];
    for (const at of [0.25, 1.0, 1.75]) { const sample = await sink.getSample(at); sample.draw(ctx, 0, 0); sample.close(); out.push([...ctx.getImageData(600, 450, 1, 1).data.slice(0, 3)]); }
    input.dispose();
    return out;
  }, base64);
  console.log(JSON.stringify(frames));
  const green = ([r, g, b]: number[]) => g > 200 && r < 80 && b < 80;
  expect(green(frames[0])).toBe(false);
  expect(green(frames[1])).toBe(true);
  expect(green(frames[2])).toBe(false);

  // 원본 파일로 내려받아 다시 열면 밈 목록과 그림이 그대로다.
  await page.getByRole('button', { name: '파일' }).click();
  await page.getByRole('menuitem', { name: '원본 저장' }).click();
  const original = page.waitForEvent('download');
  await page.getByRole('alertdialog', { name: '원본 저장' }).getByRole('button', { name: '내려받기' }).click();
  const file = path.join(OUT, 'user-meme.canvavideo'); await (await original).saveAs(file);
  await page.getByRole('button', { name: '파일' }).click();
  await page.getByRole('menuitem', { name: '원본 열기' }).click();
  await page.getByTestId('open-video-file').setInputFiles(file);
  await expect(page.getByRole('status')).toContainText('작품 파일을 새 작품으로 열었어요', { timeout: 20000 });
  const reopened = await doc(page);
  expect(reopened.id).not.toBe(project.id);
  expect(reopened.memeManifest).toEqual(project.memeManifest);
  await page.evaluate(() => (window as any).__canvacraftVideo.player.seek(1000));
  await expect.poll(() => page.evaluate(() => (window as any).__canvacraftVideo.drawn()?.ids ?? [])).toContain(reopened.overlays[0].id);
});

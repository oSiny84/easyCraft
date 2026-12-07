import { test, expect, type Page } from '@playwright/test';
import JSZip from 'jszip';
import fs from 'node:fs/promises';
import path from 'node:path';
import { loadAnimationSample } from '../contracts/animationHelpers';
import { loadComicSample } from '../contracts/comicHelpers';
import { ids, loadSample, sampleAssets } from '../contracts/helpers';
import { newSlideProject } from './start';

// 편집기 다음 기능(2026-12-05): 방향키 옮기기·요소 복사/잘라내기/붙여넣기·그림 좌우 뒤집기(슬라이드·애니메이션·만화가 함께 쓰는 Editor),
// 작품 복제(작품 목록 네 곳), 영상 목소리 녹음. 녹음은 가짜 마이크(0.6초 조용한 뒤 삐 소리)로 시험한다.
const OUT = 'artifacts/editor-next';
const FIXTURE = 'tests/fixtures/video';
const status = (page: Page) => page.getByRole('status');
const doc = (page: Page) => page.evaluate(() => JSON.parse(JSON.stringify((window as any).__canvacraft.store.getProject())));
const history = (page: Page) => page.evaluate(() => (window as any).__canvacraft.store.historySize().undo);
const selectedId = (page: Page) => page.evaluate(() => (window as any).__canvacraft.selectedId());
const slideOf = (project: any, id: string) => project.slides.find((slide: any) => slide.id === id);
const elementOf = (project: any, slideId: string, id: string) => slideOf(project, slideId).elements.find((item: any) => item.id === id);
const slideButton = (page: Page, number: number) => page.getByRole('button', { name: `${number}번째 장`, exact: true });

async function zipFile(project: any, format: string, name: string) {
  const zip = new JSZip();
  zip.file('manifest.json', JSON.stringify({ format, schemaVersion: 1 }));
  zip.file('project.json', JSON.stringify(project));
  for (const asset of project.assetManifest) zip.file(`assets/${asset.id}.${asset.mime === 'image/png' ? 'png' : 'jpg'}`, sampleAssets().get(asset.id)!);
  return { name, mimeType: 'application/zip', buffer: Buffer.from(await zip.generateAsync({ type: 'uint8array' })) };
}
async function openSlideSample(page: Page) {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await newSlideProject(page);
  await page.getByTestId('open-file').setInputFiles(await zipFile(loadSample(), 'canvacraft', '샘플.canvacraft'));
  await expect(status(page)).toContainText('새 작품으로 열었어요');
  await expect(page.locator('.paper canvas').first()).toBeVisible();
  await page.waitForTimeout(200);
}
// 논리 좌표의 한 점을 누른다(사진 photo1은 760~1160 × 200~500에 있다).
async function clickAt(page: Page, x: number, y: number, options: { button?: 'right' } = {}) {
  const box = (await page.getByTestId('paper').boundingBox())!; const scale = box.width / 1280;
  await page.mouse.click(box.x + x * scale, box.y + y * scale, options);
}
async function selectPhoto(page: Page) {
  await clickAt(page, 1150, 490);
  await expect.poll(() => selectedId(page)).toBe(ids.photo1);
}

test('방향키: 고른 요소가 1칸(Shift 10칸)씩 움직이고, 누르고 있는 동안은 손을 뗄 때 한 번만 기록한다', async ({ page }) => {
  await openSlideSample(page);
  await selectPhoto(page);
  const start = await history(page);
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowDown');
  expect(elementOf(await doc(page), ids.slide1, ids.photo1)).toMatchObject({ x: 763, y: 210 });
  expect(await history(page)).toBe(start + 4);
  // 누르고 있기(키 반복): 미리보기로만 움직이고 손을 떼면 한 번 기록된다.
  await page.keyboard.down('ArrowLeft');
  for (let i = 0; i < 4; i++) await page.keyboard.down('ArrowLeft');
  expect(elementOf(await doc(page), ids.slide1, ids.photo1).x).toBe(763);
  await page.keyboard.up('ArrowLeft');
  expect(elementOf(await doc(page), ids.slide1, ids.photo1).x).toBe(758);
  expect(await history(page)).toBe(start + 5);
  await page.keyboard.press('Control+z');
  expect(elementOf(await doc(page), ids.slide1, ids.photo1).x).toBe(763);
  // 슬라이드 밖으로 다 나가는 자리로는 가지 않는다.
  await page.keyboard.down('Shift');
  for (let i = 0; i < 160; i++) await page.keyboard.down('ArrowRight');
  await page.keyboard.up('ArrowRight'); await page.keyboard.up('Shift');
  const far = elementOf(await doc(page), ids.slide1, ids.photo1);
  expect(far.x).toBeLessThan(1280);
  expect(far.x).toBeGreaterThan(1270);
  await expect(status(page)).toContainText('밖');
});

test('복사·붙여넣기: Ctrl+C/V로 다른 장에 같은 자리로 넣고, 같은 장에 다시 넣으면 비켜 넣으며, Ctrl+X는 옮긴다', async ({ page }) => {
  await openSlideSample(page);
  await selectPhoto(page);
  await page.keyboard.press('Control+c');
  await expect(status(page)).toContainText('복사했어요');
  await slideButton(page, 4).click();
  await page.keyboard.press('Control+v');
  await expect(status(page)).toContainText('붙여 넣었어요');
  let project = await doc(page);
  const original = elementOf(project, ids.slide1, ids.photo1);
  const [pasted] = slideOf(project, ids.slide4).elements;
  expect(pasted).toMatchObject({ type: 'image', x: original.x, y: original.y, width: original.width, height: original.height, assetId: original.assetId });
  expect(pasted.id).not.toBe(ids.photo1);
  expect(await selectedId(page)).toBe(pasted.id);
  // 같은 장에 또 붙이면 20칸씩 비켜 넣는다. 되돌리기 한 번에 하나씩 빠진다.
  await page.keyboard.press('Control+v');
  project = await doc(page);
  expect(slideOf(project, ids.slide4).elements.map((item: any) => [item.x, item.y])).toEqual([[original.x, original.y], [original.x + 20, original.y + 20]]);
  await page.keyboard.press('Control+z');
  expect(slideOf(await doc(page), ids.slide4).elements).toHaveLength(1);
  // 잘라내기: 지금 장에서 빠지고 다른 장에 들어간다.
  await clickAt(page, 1150, 490);
  await expect.poll(() => selectedId(page)).toBe(pasted.id);
  await page.keyboard.press('Control+x');
  await expect(status(page)).toContainText('잘라냈어요');
  expect(slideOf(await doc(page), ids.slide4).elements).toHaveLength(0);
  await slideButton(page, 3).click();
  await page.keyboard.press('Control+v');
  expect(slideOf(await doc(page), ids.slide3).elements.at(-1)).toMatchObject({ type: 'image', x: original.x, y: original.y });
  // 그 뒤 다른 곳에서 글씨를 복사했으면(표시 글자가 다르면) 요소를 넣지 않는다.
  const count = slideOf(await doc(page), ids.slide3).elements.length;
  await page.evaluate(() => { const data = new DataTransfer(); data.setData('text/plain', '다른 글씨'); window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })); });
  expect(slideOf(await doc(page), ids.slide3).elements).toHaveLength(count);
});

test('요소 메뉴: 복사·잘라내기·붙여넣기·좌우 뒤집기가 있고 메뉴로도 붙여 넣는다', async ({ page }) => {
  await openSlideSample(page);
  await clickAt(page, 1150, 490, { button: 'right' });
  const menu = page.getByRole('menu', { name: '요소 메뉴' });
  await expect(menu.getByRole('menuitem')).toHaveText(['복사 (Ctrl+C)', '잘라내기 (Ctrl+X)', '붙여넣기 (Ctrl+V)', '복제', '좌우 뒤집기', '앞으로', '뒤로', '삭제']);
  await expect(menu.getByRole('menuitem', { name: '붙여넣기 (Ctrl+V)' })).toBeDisabled();
  await menu.getByRole('menuitem', { name: '복사 (Ctrl+C)' }).click();
  await clickAt(page, 1150, 490, { button: 'right' });
  await page.getByRole('menu', { name: '요소 메뉴' }).getByRole('menuitem', { name: '붙여넣기 (Ctrl+V)' }).click();
  expect(slideOf(await doc(page), ids.slide1).elements.filter((item: any) => item.type === 'image')).toHaveLength(2);
  // 글씨 요소의 메뉴에는 뒤집기가 없다.
  await page.keyboard.press('Escape');
  await clickAt(page, 300, 90, { button: 'right' });
  await expect(page.getByRole('menu', { name: '요소 메뉴' }).getByRole('menuitem', { name: '좌우 뒤집기' })).toHaveCount(0);
});

test('좌우 뒤집기: 설정 줄 단추로 켜고 끄며, 편집 화면·출력 그림·PowerPoint가 모두 뒤집힌다', async ({ page }) => {
  await openSlideSample(page);
  await selectPhoto(page);
  const flip = page.getByRole('toolbar', { name: '선택한 요소 설정' }).getByRole('button', { name: '좌우 뒤집기' });
  await expect(flip).toHaveAttribute('aria-pressed', 'false');
  // 편집 화면(Konva) 그림의 한 줄을 읽는다. 선택 손잡이를 피해 선택을 풀고 읽는다.
  const row = () => page.evaluate(() => {
    const canvas = document.querySelector('.paper canvas') as HTMLCanvasElement; const scale = canvas.width / 1280;
    const data = canvas.getContext('2d')!.getImageData(Math.round(780 * scale), Math.round(450 * scale), Math.round(360 * scale), 1).data;
    return Array.from({ length: 12 }, (_, i) => { const at = Math.floor((i / 11) * (data.length / 4 - 1)) * 4; return [data[at], data[at + 1], data[at + 2]]; });
  });
  await page.keyboard.press('Escape');
  const before = await row();
  await selectPhoto(page);
  await flip.click();
  await expect(flip).toHaveAttribute('aria-pressed', 'true');
  expect(elementOf(await doc(page), ids.slide1, ids.photo1).flipX).toBe(true);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  const after = await row();
  // 사진 안쪽(가로 780~1140)의 왼쪽 끝과 오른쪽 끝이 서로 바뀐다.
  const close = (a: number[], b: number[]) => a.every((value, i) => Math.abs(value - b[i]) <= 24);
  expect(close(after[0], before[11]) && close(after[11], before[0])).toBe(true);
  expect(before[0]).not.toEqual(before[11]);
  // 출력 그림(renderSlide)과 PowerPoint.
  const rendered = await page.evaluate(async () => {
    const { store, assets } = (window as any).__canvacraft;
    const { renderSlide } = await import('/src/rendering/renderSlide.ts' as string);
    const { exportPptx } = await import('/src/export/exportPptx.ts' as string);
    const project = store.getProject(); const slide = project.slides[0];
    const plain = { ...slide, elements: slide.elements.map((item: any) => { const { flipX: _f, ...rest } = item; return rest; }) };
    const pick = async (target: any) => { const result = await renderSlide(target, assets.resolve, 1); const ctx = result.canvas.getContext('2d'); return [ctx.getImageData(790, 450, 1, 1).data, ctx.getImageData(1130, 450, 1, 1).data].map((d: Uint8ClampedArray) => [d[0], d[1], d[2]]); };
    const pptx = await exportPptx(project, assets.resolve, 'editable');
    return { flipped: await pick(slide), plain: await pick(plain), pptx: Array.from(new Uint8Array(await pptx.blob.arrayBuffer())) };
  });
  expect(close(rendered.flipped[0], rendered.plain[1]) && close(rendered.flipped[1], rendered.plain[0])).toBe(true);
  const xml = await (await JSZip.loadAsync(Uint8Array.from(rendered.pptx))).file('ppt/slides/slide1.xml')!.async('string');
  expect(xml).toContain('flipH="1"');
  await fs.mkdir(OUT, { recursive: true });
  await page.getByTestId('paper').screenshot({ path: path.join(OUT, 'flip.png') });
  // 다시 누르면 키가 사라진다.
  await selectPhoto(page);
  await flip.click();
  expect('flipX' in elementOf(await doc(page), ids.slide1, ids.photo1)).toBe(false);
});

test('만화: 말풍선을 복사해 다른 칸에 붙이면 글씨와 짝으로 들어가고, 방향키로 옮기면 글씨도 따라온다', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  await page.getByRole('button', { name: '만화 만들기' }).click();
  await page.getByTestId('open-comic-file').setInputFiles(await zipFile(loadComicSample(), 'canvacomic', '탐정.canvacomic'));
  await expect(status(page)).toContainText('새 작품으로 열었어요');
  await page.waitForTimeout(200);
  await selectPhoto(page);
  await page.keyboard.press('Control+c');
  await slideButton(page, 4).click();
  await page.keyboard.press('Control+v');
  let project = await doc(page);
  const [image, text] = slideOf(project, ids.slide4).elements;
  expect([image.type, text.type]).toEqual(['image', 'text']);
  expect(project.bubbles[image.id]).toBe(text.id);
  expect(await selectedId(page)).toBe(image.id);
  await page.keyboard.press('Shift+ArrowLeft');
  project = await doc(page);
  expect(elementOf(project, ids.slide4, image.id).x).toBe(image.x - 10);
  expect(elementOf(project, ids.slide4, text.id).x).toBe(text.x - 10);
  // 글씨를 골라 잘라내도 말풍선과 함께 빠진다.
  await slideButton(page, 1).click();
  await clickAt(page, 300, 230);
  await expect.poll(() => selectedId(page)).toBe(ids.body);
  await page.keyboard.press('Control+x');
  project = await doc(page);
  expect(elementOf(project, ids.slide1, ids.photo1)).toBeUndefined();
  expect(elementOf(project, ids.slide1, ids.body)).toBeUndefined();
});

test('애니메이션: 같은 편집 화면이라 방향키와 붙여넣기가 된다', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  await page.getByRole('button', { name: '애니메이션 만들기' }).click();
  await page.getByTestId('open-animation-file').setInputFiles(await zipFile(loadAnimationSample(), 'canvaanimation', '걷기.canvaanim'));
  await expect(status(page)).toContainText('새 작품으로 열었어요');
  await page.waitForTimeout(200);
  await selectPhoto(page);
  await page.keyboard.press('ArrowUp');
  expect(elementOf(await doc(page), ids.slide1, ids.photo1).y).toBe(199);
  await page.keyboard.press('Control+c');
  await slideButton(page, 2).click();
  await page.keyboard.press('Control+v');
  expect(slideOf(await doc(page), ids.slide2).elements.at(-1)).toMatchObject({ type: 'image', x: 760, y: 199 });
});

// ---- 작품 복제 ----
const works = (page: Page, name: string) => page.getByRole('list', { name }).getByRole('listitem');

test('작품 복제(슬라이드): "사본"이 생기고 같은 내용으로 열리며, 원본을 지워도 사본의 사진이 남는다', async ({ page }) => {
  await openSlideSample(page);
  await page.evaluate(() => { const { store } = (window as any).__canvacraft; const p = store.getProject(); store.dispatch(p.id, p.revision, { type: 'renameProject', title: '공룡 발표' }); });
  await expect(page.getByTestId('save-state')).toHaveText('저장됨', { timeout: 10000 });
  const original = await doc(page);
  await page.getByRole('button', { name: '작품 목록' }).click();
  await expect(works(page, '내 작품')).toHaveCount(1);
  await page.getByRole('button', { name: '공룡 발표 복제' }).click();
  await expect(page.getByRole('status')).toContainText('"공룡 발표 사본"을(를) 만들었어요');
  await expect(works(page, '내 작품')).toHaveCount(2);
  await expect(works(page, '내 작품').first()).toContainText('공룡 발표 사본');
  await expect(works(page, '내 작품').first().locator('img')).toBeVisible();
  // 원본을 지운다.
  await page.getByRole('button', { name: '공룡 발표 지우기' }).click();
  await page.getByRole('alertdialog', { name: '작품 지우기' }).getByRole('button', { name: '지우기' }).click();
  await expect(works(page, '내 작품')).toHaveCount(1);
  await page.getByRole('button', { name: '공룡 발표 사본 열기' }).click();
  await expect(page.getByTestId('paper')).toBeVisible();
  const copy = await doc(page);
  expect(copy.id).not.toBe(original.id);
  expect(copy.title).toBe('공룡 발표 사본');
  expect(copy.slides).toEqual(original.slides);
  await expect(status(page)).not.toContainText('찾을 수 없어요');
  const missing = await page.evaluate(async () => { const { store, assets } = (window as any).__canvacraft; const results = await Promise.all(store.getProject().assetManifest.map((asset: any) => assets.resolve(asset.id))); return results.filter(blob => !blob).length; });
  expect(missing).toBe(0);
});

for (const kind of [{ tile: '애니메이션 만들기', list: '내 애니메이션' }, { tile: '만화 만들기', list: '내 만화' }]) test(`작품 복제(${kind.list}): 목록의 복제 단추로 사본이 생기고 같은 장으로 열린다`, async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: kind.tile }).click();
  await page.getByRole('button', { name: '새 작품' }).click();
  await expect(page.getByTestId('paper')).toBeVisible();
  await page.evaluate(() => { const { store } = (window as any).__canvacraft; const p = store.getProject(); store.dispatch(p.id, p.revision, { type: 'addSlide', afterSlideId: p.slides[0].id }); });
  await expect(page.getByTestId('save-state')).toHaveText('저장됨', { timeout: 10000 });
  const original = await doc(page);
  await page.getByRole('button', { name: '작품 목록' }).click();
  await page.getByRole('button', { name: `${original.title} 복제` }).click();
  await expect(works(page, kind.list)).toHaveCount(2);
  await page.getByRole('button', { name: `${original.title} 사본 열기` }).click();
  await expect(page.getByTestId('paper')).toBeVisible();
  const copy = await doc(page);
  expect(copy.slides.length).toBe(2);
  expect(copy.kind).toBe(original.kind);
  expect(copy.id).not.toBe(original.id);
});

async function videoWithClips(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: '영상 만들기' }).click();
  await page.getByRole('button', { name: '새 작품' }).click();
  await page.getByRole('dialog', { name: '새 영상 고르기' }).getByRole('button', { name: '가로 영상' }).click();
  const file = async (name: string) => ({ name, mimeType: 'video/webm', buffer: await fs.readFile(path.join(FIXTURE, name)) });
  await page.getByTestId('import-video').setInputFiles([await file('a.webm'), await file('b.webm')]);
  await expect(status(page)).toContainText('영상 2개를 넣었어요', { timeout: 20000 });
}
const videoDoc = (page: Page) => page.evaluate(() => JSON.parse(JSON.stringify((window as any).__canvacraftVideo.store.getProject())));

test('작품 복제(영상): 사본이 같은 조각으로 열리고, 원본을 지워도 사본의 영상이 남는다', async ({ page }) => {
  await videoWithClips(page);
  await expect(page.getByTestId('save-state')).toHaveText('저장됨', { timeout: 10000 });
  const original = await videoDoc(page);
  await page.getByRole('button', { name: '작품 목록' }).click();
  await page.getByRole('button', { name: `${original.title} 복제` }).click();
  await expect(works(page, '내 영상')).toHaveCount(2);
  await page.getByRole('button', { name: `${original.title} 지우기` }).click();
  await page.getByRole('alertdialog', { name: '작품 지우기' }).getByRole('button', { name: '지우기' }).click();
  await expect(works(page, '내 영상')).toHaveCount(1);
  await page.getByRole('button', { name: `${original.title} 사본 열기` }).click();
  await expect(page.getByTestId('save-state')).toBeVisible();
  const copy = await videoDoc(page);
  expect(copy.clips).toEqual(original.clips);
  expect(copy.mediaManifest).toEqual(original.mediaManifest);
  // 영상 바이트가 남아 있다(정리가 원본 삭제 때 사본이 쓰는 영상을 지우지 않았다).
  const sizes = await page.evaluate(async ids => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('canvacraft-video');
    const media = await root.getDirectoryHandle('media');
    return Promise.all(ids.map(async (id: string) => (await (await media.getFileHandle(id)).getFile()).size));
  }, copy.mediaManifest.map((media: any) => media.id));
  expect(sizes).toEqual(copy.mediaManifest.map((media: any) => media.byteLength));
});

// ---- 목소리 녹음 ----
// 가짜 마이크: 처음 0.6초는 조용하고 그 뒤 440Hz 소리. 녹음이 앞의 조용한 부분을 잘라도 말을 시작한 자리에 들어가는지 본다.
async function fakeMicrophone(page: Page, allow = true) {
  await page.addInitScript(allow => {
    navigator.mediaDevices.getUserMedia = async () => {
      if (!allow) throw new DOMException('denied', 'NotAllowedError');
      const ctx = new AudioContext(); await ctx.resume();
      const osc = ctx.createOscillator(); osc.frequency.value = 440;
      const gain = ctx.createGain(); gain.gain.value = 0; gain.gain.setValueAtTime(0.8, ctx.currentTime + 0.6);
      const dest = ctx.createMediaStreamDestination();
      osc.connect(gain).connect(dest); osc.start();
      (window as any).__micStarted = performance.now();
      return dest.stream;
    };
  }, allow);
}

test('목소리 녹음: 영상을 소리 없이 재생하며 녹음하고, 멈추면 내 효과음이 되어 말을 시작한 자리에 들어간다', async ({ page }) => {
  await fakeMicrophone(page);
  await videoWithClips(page);
  await page.evaluate(() => (window as any).__canvacraftVideo.player.seek(1000));
  await page.getByRole('navigation', { name: '도구' }).getByRole('button', { name: '소리' }).click();
  await page.getByRole('button', { name: '목소리 녹음' }).click();
  const stop = page.getByRole('button', { name: /녹음 멈추기/ });
  await expect(stop).toBeVisible();
  await expect(status(page)).toContainText('녹음하고 있어요');
  // 녹음하는 동안 영상은 재생되고 소리는 꺼져 있다.
  await expect.poll(() => page.evaluate(() => (window as any).__canvacraftVideo.player.state.playing)).toBe(true);
  expect(await page.evaluate(() => [...document.querySelectorAll('video')].every(video => video.muted))).toBe(true);
  await page.waitForTimeout(2200);
  await stop.click();
  await expect(status(page)).toContainText('녹음한 소리를 넣었어요', { timeout: 15000 });
  const project = await videoDoc(page);
  const sound = project.overlays.find((item: any) => item.type === 'sound');
  // 0.6초의 조용한 부분은 잘리고, 소리는 그만큼 뒤(1000 + 약 600ms)에 들어간다.
  expect(sound.startMs).toBeGreaterThanOrEqual(1000 + 450);
  expect(sound.startMs).toBeLessThanOrEqual(1000 + 750);
  expect(sound.durationMs).toBeGreaterThan(1000);
  expect(sound.durationMs).toBeLessThan(2500);
  expect(project.soundManifest).toEqual([expect.objectContaining({ id: sound.soundId, durationMs: sound.durationMs })]);
  await expect(page.getByRole('list', { name: '내 효과음' }).getByRole('button', { name: '내 소리 1 넣기' })).toBeVisible();
  // 녹음을 시작한 자리로 돌아와 있고 재생은 멈췄다. 영상 소리 설정은 녹음 전과 같다.
  const state = await page.evaluate(() => (window as any).__canvacraftVideo.player.state);
  expect(state).toMatchObject({ playing: false, timeMs: 1000 });
  expect(project.audio).toEqual((await videoDoc(page)).audio);
});

test('목소리 녹음: 재생 막대가 끝에 있으면 처음부터 재생하며 녹음하고 처음 자리에 넣는다', async ({ page }) => {
  await fakeMicrophone(page);
  await videoWithClips(page);
  const total = (await videoDoc(page)).clips.reduce((sum: number, clip: any) => sum + (clip.outMs - clip.inMs), 0);
  await page.evaluate(total => (window as any).__canvacraftVideo.player.seek(total), total);
  await page.getByRole('navigation', { name: '도구' }).getByRole('button', { name: '소리' }).click();
  await page.getByRole('button', { name: '목소리 녹음' }).click();
  await expect.poll(() => page.evaluate(() => (window as any).__canvacraftVideo.player.state.playing)).toBe(true);
  expect(await page.evaluate(() => (window as any).__canvacraftVideo.player.state.timeMs)).toBeLessThan(1500);
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: /녹음 멈추기/ }).click();
  await expect(status(page)).toContainText('녹음한 소리를 넣었어요', { timeout: 15000 });
  // 가짜 마이크의 0.6초는 마이크를 연 때부터 세고, 녹음은 처음 자리로 옮긴 뒤 시작하므로 앞 무음이 조금 짧다. 끝 자리(약 4초)가 아니면 된다.
  const sound = (await videoDoc(page)).overlays.find((item: any) => item.type === 'sound');
  expect(sound.startMs).toBeGreaterThanOrEqual(200);
  expect(sound.startMs).toBeLessThanOrEqual(750);
});

test('목소리 녹음: 마이크를 쓸 수 없으면 알리고 아무것도 바꾸지 않는다', async ({ page }) => {
  await fakeMicrophone(page, false);
  await videoWithClips(page);
  const before = await videoDoc(page);
  await page.getByRole('navigation', { name: '도구' }).getByRole('button', { name: '소리' }).click();
  await page.getByRole('button', { name: '목소리 녹음' }).click();
  await expect(status(page)).toContainText('마이크를 쓸 수 없어요');
  await expect(page.getByRole('button', { name: '목소리 녹음' })).toBeVisible();
  expect((await videoDoc(page)).overlays).toEqual(before.overlays);
});

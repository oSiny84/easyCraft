import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';

// 사용자 밈 화면(2026-12-04, docs/VIDEO_USER_MEME_REVIEW.md 조건 09·10·12): 붙여넣기·그림 가져오기·내 밈 카드·인터넷에서 찾기.
// 시험 그림은 페이지의 캔버스로 만든다(조건 11). 검색 사이트에는 실제로 접속하지 않는다(요청을 막는다).
const FIXTURE = 'tests/fixtures/video';
const SEARCH_HOST = 'https://www.google.com/**';
const doc = (page: Page) => page.evaluate(() => JSON.parse(JSON.stringify((window as any).__canvacraftVideo.store.getProject())));
const status = (page: Page) => page.getByRole('status');
const mine = (page: Page) => page.getByRole('list', { name: '내 밈 목록' }).getByRole('listitem');

async function editor(page: Page, withVideo = true) {
  await page.goto('/');
  await page.getByRole('button', { name: '영상 만들기' }).click();
  await page.getByRole('button', { name: '새 작품' }).click();
  await page.getByRole('dialog', { name: '새 영상 고르기' }).getByRole('button', { name: '가로 영상' }).click();
  if (withVideo) {
    await page.getByTestId('import-video').setInputFiles({ name: 'a.webm', mimeType: 'video/webm', buffer: await fs.readFile(path.join(FIXTURE, 'a.webm')) });
    await expect(status(page)).toContainText('영상을 넣었어요', { timeout: 20000 });
  }
  await page.getByRole('button', { name: '밈', exact: true }).click();
}

// 캔버스로 만든 PNG를 Ctrl+V로 붙여넣은 것처럼 paste 이벤트를 보낸다. target: 이벤트를 받을 요소(기본은 문서 본문).
async function paste(page: Page, width = 500, height = 300, target = 'body') {
  await page.evaluate(async ({ width, height, target }) => {
    const canvas = new OffscreenCanvas(width, height); const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffd43b'; ctx.fillRect(0, 0, width, height);
    const data = new DataTransfer(); data.items.add(new File([await canvas.convertToBlob({ type: 'image/png' })], 'image.png', { type: 'image/png' }));
    document.querySelector(target)!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, { width, height, target });
}
async function pngBytes(page: Page, width: number, height: number) {
  const base64 = await page.evaluate(async ({ width, height }) => {
    const canvas = new OffscreenCanvas(width, height); const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#4dabf7'; ctx.fillRect(0, 0, width, height);
    const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
    let text = ''; for (const value of bytes) text += String.fromCharCode(value); return btoa(text);
  }, { width, height });
  return Buffer.from(base64, 'base64');
}

test('Ctrl+V로 붙여넣으면 내 밈에 들어가고 화면 가운데에 놓이며, 되돌리기 한 번에 작품에서만 빠진다', async ({ page }) => {
  await editor(page);
  await paste(page);
  await expect(status(page)).toHaveText('내 밈을 화면에 놓았어요.');
  const project = await doc(page);
  expect(project.memeManifest).toHaveLength(1);
  expect(project.memeManifest[0]).toMatchObject({ kind: 'sticker', mime: 'image/webp', width: 500, height: 300 });
  // 긴 변 320, 화면 가운데, 소리 없음.
  expect(project.overlays).toMatchObject([{ type: 'meme', memeId: project.memeManifest[0].id, width: 320, height: 192, x: 480, y: 264, soundOn: false }]);
  await expect(mine(page)).toHaveCount(1);
  await expect(page.getByText('내 밈', { exact: true }).last()).toBeVisible();
  // 소리 없는 밈이라 소리 단추가 없다.
  await expect(page.getByRole('button', { name: /밈 소리/ })).toHaveCount(0);
  await page.keyboard.press('Control+z');
  const undone = await doc(page);
  expect(undone.overlays).toEqual([]);
  expect(undone.memeManifest).toBeUndefined();
  await expect(mine(page)).toHaveCount(1);
  // 카드를 누르면 다시 넣는다.
  await page.getByRole('button', { name: '내 밈 1 넣기' }).click();
  expect((await doc(page)).memeManifest).toHaveLength(1);
});

test('글씨 칸에 초점이 있거나 창이 떠 있으면 붙여넣기를 밈으로 받지 않는다', async ({ page }) => {
  await editor(page);
  await page.getByRole('textbox', { name: '작품 이름' }).focus();
  await paste(page, 300, 300, 'input[aria-label="작품 이름"]');
  await page.getByRole('searchbox', { name: '인터넷 검색어' }).focus();
  await paste(page, 300, 300, 'input[aria-label="인터넷 검색어"]');
  await page.getByRole('button', { name: '파일' }).click();
  await page.getByRole('menuitem', { name: '새 작품' }).click();
  await expect(page.getByRole('dialog', { name: '새 영상 고르기' })).toBeVisible();
  await paste(page);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: '새 영상 고르기' })).toBeHidden();
  const project = await doc(page);
  expect(project.overlays).toEqual([]);
  expect(project.memeManifest).toBeUndefined();
  await expect(page.getByRole('list', { name: '내 밈 목록' })).toHaveCount(0);
});

test('그림 가져오기: 영상이 없으면 내 밈에만 넣고, 영상을 넣은 뒤 카드로 넣는다. 내 밈에서 지워도 작품의 밈은 남는다', async ({ page }) => {
  await editor(page, false);
  await page.getByTestId('import-meme').setInputFiles({ name: 'tall.png', mimeType: 'image/png', buffer: await pngBytes(page, 300, 600) });
  await expect(status(page)).toContainText('내 밈에 넣었어요. 영상을 넣으면 화면에 놓을 수 있어요.');
  await expect(mine(page)).toHaveCount(1);
  expect((await doc(page)).overlays).toEqual([]);
  await page.getByTestId('import-video').setInputFiles({ name: 'a.webm', mimeType: 'video/webm', buffer: await fs.readFile(path.join(FIXTURE, 'a.webm')) });
  await expect(status(page)).toContainText('영상을 넣었어요', { timeout: 20000 });
  // 밈 칸은 열려 있다(다시 누르면 닫힌다).
  await page.getByRole('button', { name: '내 밈 1 넣기' }).click();
  // 세로 그림은 높이가 320이다.
  expect((await doc(page)).overlays).toMatchObject([{ width: 160, height: 320 }]);
  await page.getByRole('button', { name: '내 밈 1 지우기' }).click();
  await expect(status(page)).toHaveText('내 밈에서 지웠어요. 이 작품에 넣은 그림은 그대로 남아요.');
  await expect(page.getByRole('list', { name: '내 밈 목록' })).toHaveCount(0);
  expect((await doc(page)).memeManifest).toHaveLength(1);
  // 그림이 아닌 파일은 안내만 한다.
  await page.getByTestId('import-meme').setInputFiles({ name: 'note.png', mimeType: 'image/png', buffer: Buffer.from('not a picture') });
  await expect(status(page)).toHaveText('PNG·JPEG·WebP·GIF 그림만 밈으로 넣을 수 있어요.');
});

test('인터넷에서 찾기: 처음에는 안내 창을 보이고, 정해진 주소에 검색어만 붙여 새 탭으로 연다. 앱 페이지는 밖으로 요청하지 않는다', async ({ page, context }) => {
  const outside: string[] = [], searched: string[] = [];
  await context.route(SEARCH_HOST, route => { searched.push(route.request().url()); return route.abort(); });
  page.on('request', request => { if (!/^(http:\/\/127\.0\.0\.1:\d+\/|blob:|data:)/.test(request.url())) outside.push(request.url()); });
  await editor(page, false);
  const words = page.getByRole('searchbox', { name: '인터넷 검색어' });
  // 찾을 말 없이 누르면 새 탭을 열지 않고 검색 칸으로 데려간다(빨간 테두리, 칸 아래 안내). 글씨를 쓰면 안내가 사라진다.
  await page.getByRole('button', { name: '인터넷에서 찾기' }).click();
  await expect(words).toBeFocused();
  await expect(words).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByText('찾을 말을 먼저 써 주세요.')).toBeVisible();
  expect(context.pages()).toHaveLength(1);
  await words.fill('웃긴');
  await expect(page.getByText('찾을 말을 먼저 써 주세요.')).toHaveCount(0);
  await expect(words).toHaveAttribute('aria-invalid', 'false');

  await words.fill('웃긴 고양이 & 강아지 #밈');
  await page.getByRole('button', { name: '인터넷에서 찾기' }).click();
  const notice = page.getByRole('dialog', { name: '인터넷 검색 안내' });
  await expect(notice).toContainText("찾을 말 '웃긴 고양이 & 강아지 #밈'");
  await notice.getByRole('button', { name: '취소' }).click();
  await expect(notice).toBeHidden();

  await page.getByRole('button', { name: '인터넷에서 찾기' }).click();
  const opening = context.waitForEvent('page');
  await page.getByRole('dialog', { name: '인터넷 검색 안내' }).getByRole('button', { name: '검색 사이트 열기' }).click();
  const tab = await opening;
  // 새 탭이 검색 사이트로 보낸 요청(시험에서는 막는다)의 주소를 본다.
  await expect.poll(() => searched.length).toBe(1);
  const opened = new URL(searched[0]);
  expect(opened.origin + opened.pathname).toBe('https://www.google.com/search');
  expect(Object.fromEntries(opened.searchParams)).toEqual({ tbm: 'isch', safe: 'active', q: '웃긴 고양이 & 강아지 #밈' });
  // 새 탭은 앱 창을 건드리지 못한다(noopener).
  expect(await tab.evaluate(() => window.opener === null).catch(() => true)).toBe(true);
  await tab.close();

  // 두 번째부터는 안내 없이 바로 연다. 검색어는 50자까지만 쓴다.
  await words.fill('가'.repeat(80));
  const second = context.waitForEvent('page');
  await page.getByRole('button', { name: '인터넷에서 찾기' }).click();
  const tab2 = await second;
  await expect.poll(() => searched.length).toBe(2);
  expect(new URL(searched[1]).searchParams.get('q')).toBe('가'.repeat(50));
  await tab2.close();
  await expect(page.getByRole('dialog', { name: '인터넷 검색 안내' })).toHaveCount(0);

  // 인터넷이 끊기면 열지 않고 알린다.
  await context.setOffline(true);
  await page.getByRole('button', { name: '인터넷에서 찾기' }).click();
  await expect(status(page)).toHaveText('인터넷이 연결되어 있어야 찾을 수 있어요.');
  await context.setOffline(false);
  expect(outside).toEqual([]);
});

test('내보내기 결과 창: 내 밈이 든 작품에는 저작권 안내를 한 줄 더 보인다', async ({ page }) => {
  await editor(page);
  await paste(page);
  await expect(status(page)).toHaveText('내 밈을 화면에 놓았어요.');
  const waiting = page.waitForEvent('download', { timeout: 60000 });
  await page.getByRole('button', { name: '내보내기' }).click();
  await waiting;
  const result = page.getByRole('dialog', { name: '내보내기 결과' });
  await expect(result.getByTestId('user-meme-notice')).toContainText('저작권 경고');
});

test('화면에 놓을 수 없으면(같은 때 스티커 4개) 그 까닭을 알리고, 그림은 내 밈에 남는다', async ({ page }) => {
  await editor(page);
  for (let i = 0; i < 4; i++) {
    await paste(page);
    await expect.poll(async () => (await doc(page)).overlays.length).toBe(i + 1);
  }
  await paste(page);
  await expect(status(page)).toHaveText('내 밈에 넣었지만 화면에 놓지 못했어요. 같은 시간에 보이는 움직이는 스티커는 4개까지예요.');
  expect((await doc(page)).overlays).toHaveLength(4);
  await expect(mine(page)).toHaveCount(1);
});

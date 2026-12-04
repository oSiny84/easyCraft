import { test, expect, type Page } from '@playwright/test';

// 효과음 3단계(docs/VIDEO_SOUND_EFFECTS_REVIEW.md 조건 11·14): 소리 도구의 '인터넷에서 찾기'가 처음에 한 번 안내한 뒤
// 고정된 Pixabay 효과음 검색 주소를 새 탭으로 연다. 앱 페이지는 그 사이트로 요청을 보내지 않는다. 인터넷이 없으면 안내만 한다.
// 시험은 실제 사이트에 접속하지 않는다(컨텍스트에서 pixabay.com 요청을 가로채 빈 페이지를 준다).
const status = (page: Page) => page.getByRole('status');
const rail = (page: Page, name: string) => page.getByRole('navigation', { name: '도구' }).getByRole('button', { name });
const search = (page: Page) => page.getByRole('search', { name: '인터넷에서 효과음 찾기' });

async function soundTool(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: '영상 만들기' }).click();
  await page.getByRole('button', { name: '새 작품' }).click();
  await page.getByRole('dialog', { name: '새 영상 고르기' }).getByRole('button', { name: '쇼츠' }).click();
  await rail(page, '소리').click();
}

test('처음 찾을 때 한 번 안내하고, 열기를 누르면 고정 주소를 새 탭으로 연다. 앱 페이지는 그 사이트에 요청하지 않는다', async ({ page, context }) => {
  await context.route('https://pixabay.com/**', route => route.fulfill({ status: 200, contentType: 'text/html', body: '<title>blocked in test</title>' }));
  const appRequests: string[] = [];
  page.on('request', request => { if (!request.url().startsWith('http://127.0.0.1')) appRequests.push(request.url()); });
  await soundTool(page);
  await search(page).getByRole('searchbox', { name: '찾을 효과음' }).fill('  폭발 & 점프 #1 ');
  await search(page).getByRole('button', { name: '인터넷에서 찾기' }).click();
  // 안내 창이 먼저 뜨고, 이때는 새 탭을 열지 않는다.
  const notice = page.getByRole('dialog', { name: '인터넷에서 효과음 찾기' });
  await expect(notice).toContainText('어른과 함께');
  await expect(notice).toContainText('끌어다 놓');
  expect(context.pages()).toHaveLength(1);
  const opening = context.waitForEvent('page');
  await notice.getByRole('button', { name: '열기' }).click();
  const popup = await opening;
  expect(popup.url()).toBe(`https://pixabay.com/ko/sound-effects/search/${encodeURIComponent('폭발 & 점프 #1')}/`);
  // noopener: 새 탭은 앱 창을 건드릴 수 없다.
  expect(await popup.evaluate(() => window.opener)).toBeNull();
  await expect(status(page)).toContainText('끌어다 놓');
  await popup.close();
  // 둘째부터는 안내 없이 바로 연다.
  await search(page).getByRole('searchbox', { name: '찾을 효과음' }).fill('');
  const again = context.waitForEvent('page');
  await search(page).getByRole('button', { name: '인터넷에서 찾기' }).click();
  expect((await again).url()).toBe('https://pixabay.com/ko/sound-effects/');
  await expect(page.getByRole('dialog', { name: '인터넷에서 효과음 찾기' })).toHaveCount(0);
  expect(appRequests).toEqual([]);
});

test('안내 창에서 취소하면 열지 않고, Enter로도 찾는다', async ({ page, context }) => {
  await context.route('https://pixabay.com/**', route => route.fulfill({ status: 200, contentType: 'text/html', body: 'blocked' }));
  await soundTool(page);
  const box = search(page).getByRole('searchbox', { name: '찾을 효과음' });
  await box.fill('동전');
  await box.press('Enter');
  await page.getByRole('dialog', { name: '인터넷에서 효과음 찾기' }).getByRole('button', { name: '취소' }).click();
  expect(context.pages()).toHaveLength(1);
  // 취소했으니 다음에도 다시 안내한다.
  await box.press('Enter');
  await expect(page.getByRole('dialog', { name: '인터넷에서 효과음 찾기' })).toBeVisible();
});

test('인터넷이 없으면 새 탭을 열지 않고 알린다', async ({ page, context }) => {
  await soundTool(page);
  await context.setOffline(true);
  await search(page).getByRole('button', { name: '인터넷에서 찾기' }).click();
  await expect(status(page)).toContainText('인터넷이 연결되어 있어야');
  await expect(page.getByRole('dialog', { name: '인터넷에서 효과음 찾기' })).toHaveCount(0);
  expect(context.pages()).toHaveLength(1);
  await context.setOffline(false);
});

test('내보내기 결과 창에 소리 저작권 안내가 있다', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '영상 만들기' }).click();
  await page.getByRole('button', { name: '새 작품' }).click();
  await page.getByRole('dialog', { name: '새 영상 고르기' }).getByRole('button', { name: '가로 영상' }).click();
  const fs = await import('node:fs/promises');
  await page.getByTestId('import-video').setInputFiles({ name: 'a.webm', mimeType: 'video/webm', buffer: await fs.readFile('tests/fixtures/video/a.webm') });
  await expect(status(page)).toContainText('영상을 넣었어요', { timeout: 20000 });
  const waiting = page.waitForEvent('download', { timeout: 60000 });
  await page.getByRole('button', { name: '내보내기' }).click();
  await waiting;
  await expect(page.getByRole('dialog', { name: '내보내기 결과' })).toContainText('YouTube가 찾아내');
});

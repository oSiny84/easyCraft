import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';

// 2026-12-05에 더한 기능 5가지의 화면·미리보기·내보내기 확인:
// 화면 꽉 채우기(Clip.fit), 조각 복제, 한 장면씩 옮기기, 쇼츠 길이 안내, 자막 테두리 글씨. 시험 영상은 페이지에서 코드로 만든다.
const FIXTURE = 'tests/fixtures/video';
const OUT = 'artifacts/video-next';
const status = (page: Page) => page.getByRole('status');
const doc = (page: Page) => page.evaluate(() => JSON.parse(JSON.stringify((window as any).__canvacraftVideo.store.getProject())));
const timeMs = (page: Page) => page.evaluate(() => (window as any).__canvacraftVideo.player.state.timeMs as number);
const clipBar = (page: Page) => page.getByRole('toolbar', { name: '선택한 조각 설정' });
const captionBar = (page: Page) => page.getByRole('toolbar', { name: '선택한 자막·밈 설정' });
const fixture = async (name: string) => ({ name, mimeType: 'video/webm', buffer: await fs.readFile(path.join(FIXTURE, name)) });

async function newVideo(page: Page, kind: '가로 영상' | '쇼츠') {
  await page.goto('/');
  await page.getByRole('button', { name: '영상 만들기' }).click();
  await page.getByRole('button', { name: '새 작품' }).click();
  await page.getByRole('dialog', { name: '새 영상 고르기' }).getByRole('button', { name: kind }).click();
}

// 페이지에서 VP9 WebM을 만든다. bands: 왼쪽 25% 빨강·가운데 50% 초록·오른쪽 25% 파랑(꽉 채우면 가운데만 보인다). 아니면 회색 단색.
async function makeVideo(page: Page, options: { width: number; height: number; fps: number; seconds: number; bands: boolean }) {
  const base64 = await page.evaluate(async ({ width, height, fps, seconds, bands }) => {
    const mb = await import('/node_modules/mediabunny/dist/modules/src/index.js' as string);
    const canvas = new OffscreenCanvas(width, height); const ctx = canvas.getContext('2d')!;
    const target = new mb.BufferTarget();
    const output = new mb.Output({ format: new mb.WebMOutputFormat(), target });
    const video = new mb.CanvasSource(canvas, { codec: 'vp9', bitrate: 300_000, keyFrameInterval: 1 });
    output.addVideoTrack(video, { frameRate: fps });
    await output.start();
    const frames = Math.round(seconds * fps);
    for (let k = 0; k < frames; k++) {
      if (bands) {
        ctx.fillStyle = '#ff0000'; ctx.fillRect(0, 0, width / 4, height);
        ctx.fillStyle = '#00ff00'; ctx.fillRect(width / 4, 0, width / 2, height);
        ctx.fillStyle = '#0000ff'; ctx.fillRect((width * 3) / 4, 0, width / 4, height);
      } else { ctx.fillStyle = k % 2 ? '#777777' : '#888888'; ctx.fillRect(0, 0, width, height); }
      await video.add(k / fps, 1 / fps);
    }
    await output.finalize();
    const bytes = new Uint8Array(target.buffer);
    let text = ''; for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(text);
  }, options);
  return { name: 'made.webm', mimeType: 'video/webm', buffer: Buffer.from(base64, 'base64') };
}

// 미리보기 캔버스의 화소 색 이름(검정·빨강·초록·파랑·그 밖).
const colorAt = (page: Page, x: number, y: number) => page.evaluate(([x, y]) => {
  const canvas = document.querySelector('[data-testid=preview]') as HTMLCanvasElement;
  const [r, g, b] = canvas.getContext('2d')!.getImageData(x, y, 1, 1).data;
  return r + g + b < 60 ? 'black' : g > 150 && r < 110 && b < 110 ? 'green' : r > 150 && g < 110 && b < 110 ? 'red' : b > 150 && r < 110 && g < 110 ? 'blue' : `other(${r},${g},${b})`;
}, [x, y]);

test('꽉 채우기: 쇼츠에 넣은 가로 영상이 화면을 가득 채우고, 미리보기와 내보낸 MP4가 같으며, 되돌리면 다 보이게로 돌아간다', async ({ page }) => {
  await newVideo(page, '쇼츠');
  await page.getByTestId('import-video').setInputFiles(await makeVideo(page, { width: 640, height: 360, fps: 30, seconds: 1, bands: true }));
  // 작품과 모양이 다른 영상을 넣으면 꽉 채우기를 알려 준다. 자동으로 켜지는 않는다.
  await expect(status(page)).toContainText("'꽉 채우기'를 눌러 보세요", { timeout: 20000 });
  expect('fit' in (await doc(page)).clips[0]).toBe(false);
  await page.evaluate(() => (window as any).__canvacraftVideo.player.seek(500));

  // 다 보이게(기본): 720×1280 화면 가운데 높이 405에만 영상이 있고 위아래는 검다. 영상 왼쪽 끝은 빨강이다.
  await expect.poll(() => colorAt(page, 360, 640)).toBe('green');
  expect(await colorAt(page, 360, 100)).toBe('black');
  expect(await colorAt(page, 360, 1180)).toBe('black');
  expect(await colorAt(page, 60, 640)).toBe('red');

  await page.getByRole('button', { name: /^영상 1 조각/ }).click();
  const fill = clipBar(page).getByRole('button', { name: '꽉 채우기' });
  await expect(fill).toHaveAttribute('aria-pressed', 'false');
  const before = await doc(page);
  await fill.click();
  const after = await doc(page);
  expect(after.clips[0].fit).toBe('cover');
  expect(after.revision).toBe(before.revision + 1);
  await expect(fill).toHaveAttribute('aria-pressed', 'true');

  // 꽉 채우기: 가운데 32% 폭(모두 초록)만 보인다. 위아래 끝과 양옆 끝이 모두 초록이다.
  await expect.poll(() => colorAt(page, 360, 100)).toBe('green');
  for (const [x, y] of [[360, 1180], [20, 640], [700, 640], [360, 640]]) expect(await colorAt(page, x, y)).toBe('green');
  await fs.mkdir(OUT, { recursive: true });
  await page.screenshot({ path: path.join(OUT, 'fill-preview.png') });

  // 내보낸 MP4(1080×1920)도 같다. 내보내기가 fit을 무시하면 위쪽이 검게 나와 실패한다.
  const waiting = page.waitForEvent('download', { timeout: 60000 });
  await page.getByRole('button', { name: '내보내기' }).click();
  const saved = path.join(OUT, 'fill.mp4'); await (await waiting).saveAs(saved);
  await page.getByRole('dialog', { name: '내보내기 결과' }).getByRole('button', { name: '닫기' }).click();
  const base64 = (await fs.readFile(saved)).toString('base64');
  const pixels = await page.evaluate(async base64 => {
    const mb = await import('/node_modules/mediabunny/dist/modules/src/index.js' as string);
    const bytes = Uint8Array.from(atob(base64), char => char.charCodeAt(0));
    const input = new mb.Input({ formats: mb.ALL_FORMATS, source: new mb.BufferSource(bytes) });
    const video = await input.getPrimaryVideoTrack();
    const canvas = new OffscreenCanvas(video.displayWidth, video.displayHeight); const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const sample = await new mb.VideoSampleSink(video).getSample(0.5);
    sample.draw(ctx, 0, 0); sample.close();
    const out = [[540, 150], [540, 1770], [30, 960], [1050, 960], [540, 960]].map(([x, y]) => [...ctx.getImageData(x, y, 1, 1).data.slice(0, 3)]);
    const size = [video.displayWidth, video.displayHeight];
    input.dispose();
    return { size, out };
  }, base64);
  console.log(JSON.stringify(pixels));
  expect(pixels.size).toEqual([1080, 1920]);
  for (const [r, g, b] of pixels.out) { expect(g).toBeGreaterThan(150); expect(r).toBeLessThan(110); expect(b).toBeLessThan(110); }

  // 조각 복제: 바로 뒤에 같은 조각(꽉 채우기 포함)이 생기고 그 조각이 선택된다.
  await clipBar(page).getByRole('button', { name: '조각 복제' }).click();
  const doubled = await doc(page);
  expect(doubled.clips).toHaveLength(2);
  expect(doubled.clips.map((clip: any) => clip.fit)).toEqual(['cover', 'cover']);
  expect(doubled.clips[1].id).not.toBe(doubled.clips[0].id);
  await expect(page.getByTestId('timeline-total')).toHaveText('0:02');
  await expect(page.getByRole('button', { name: /^영상 1 조각/ }).nth(1)).toHaveAttribute('aria-pressed', 'true');

  // 되돌리기 두 번: 복제가 없어지고, 꽉 채우기가 꺼져 fit 필드가 없어지며 위쪽이 다시 검다.
  await page.keyboard.press('Control+z');
  expect((await doc(page)).clips).toHaveLength(1);
  await page.keyboard.press('Control+z');
  expect('fit' in (await doc(page)).clips[0]).toBe(false);
  await page.evaluate(() => (window as any).__canvacraftVideo.player.seek(500));
  await expect.poll(() => colorAt(page, 360, 100)).toBe('black');

  // 화면과 모양이 같은 영상(세로 360×640)은 꽉 채워도 달라지지 않아 단추가 꺼져 있다.
  await page.getByTestId('import-video').setInputFiles(await fixture('b.webm'));
  await expect(status(page)).toContainText('영상을 넣었어요', { timeout: 20000 });
  await expect(status(page)).not.toContainText('꽉 채우기');
  await page.getByRole('button', { name: /^영상 2 조각/ }).click();
  await expect(clipBar(page).getByRole('button', { name: '꽉 채우기' })).toBeDisabled();
});

test('한 장면씩 옮기기: 방향키와 단추가 한 프레임씩, Shift는 1초씩 옮기고, 글씨 칸에서는 재생 막대가 움직이지 않는다', async ({ page }) => {
  await newVideo(page, '가로 영상');
  await page.getByTestId('import-video').setInputFiles(await fixture('a.webm'));
  await expect(status(page)).toContainText('영상을 넣었어요', { timeout: 20000 });
  await page.evaluate(() => (window as any).__canvacraftVideo.player.seek(0));
  expect((await doc(page)).fps).toBe(30);

  // 미리보기를 눌러 초점을 편집 화면에 둔 뒤 방향키를 누른다.
  await page.getByTestId('video-stage').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => timeMs(page)).toBeCloseTo(33.333, 2);
  await page.getByRole('button', { name: '한 장면 뒤로' }).click();
  await expect.poll(() => timeMs(page)).toBeCloseTo(66.666, 2);
  await page.getByRole('button', { name: '한 장면 앞으로' }).click();
  await expect.poll(() => timeMs(page)).toBeCloseTo(33.333, 2);
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(() => timeMs(page)).toBeCloseTo(1033.333, 2);
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect.poll(() => timeMs(page)).toBe(0);
  // 처음에서 앞으로는 가지 않고, 끝에서는 마지막 프레임(2초·30fps의 59번)에서 멈춘다.
  await page.keyboard.press('ArrowLeft');
  expect(await timeMs(page)).toBe(0);
  await page.evaluate(() => (window as any).__canvacraftVideo.player.seek(1990));
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => timeMs(page)).toBeCloseTo(1966.666, 2);

  // 작품 이름 칸에서 방향키는 글자 사이를 옮길 뿐 재생 막대를 옮기지 않는다.
  await page.getByRole('textbox', { name: '작품 이름' }).click();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Shift+ArrowLeft');
  expect(await timeMs(page)).toBeCloseTo(1966.666, 2);

  // 재생 중에 누르면 멈추고 옮긴다.
  await page.getByTestId('video-stage').click({ position: { x: 5, y: 5 } });
  await page.evaluate(() => (window as any).__canvacraftVideo.player.seek(0));
  await page.getByRole('button', { name: '재생' }).click();
  await expect.poll(() => page.evaluate(() => (window as any).__canvacraftVideo.player.state.playing)).toBe(true);
  await page.keyboard.press('ArrowRight');
  expect(await page.evaluate(() => (window as any).__canvacraftVideo.player.state.playing)).toBe(false);
});

test('쇼츠 길이 안내: 세로 작품이 3분을 넘으면 재생 시간 옆과 내보내기 결과 창에서 알리고, 가로 작품은 알리지 않는다', async ({ page }) => {
  test.setTimeout(300000);
  // 181초짜리 작은 영상(1초에 2장)을 만든다.
  await newVideo(page, '쇼츠');
  const long = await makeVideo(page, { width: 90, height: 160, fps: 2, seconds: 181, bands: false });
  await page.getByTestId('import-video').setInputFiles(long);
  await expect(status(page)).toContainText('영상을 넣었어요', { timeout: 60000 });
  await expect(page.getByTestId('timeline-total')).toHaveText('3:01');
  await expect(page.getByTestId('shorts-notice')).toHaveText('쇼츠는 3분까지예요');

  // 3분 0초로 다듬으면 안내가 없어진다(3분까지는 쇼츠다).
  const clip = (await doc(page)).clips[0];
  const trimmed = await page.evaluate(clipId => { const { store } = (window as any).__canvacraftVideo; const p = store.getProject(); return store.dispatch(p.id, p.revision, { type: 'trimClip', clipId, inMs: 0, outMs: 180_000 }); }, clip.id);
  expect(trimmed).toMatchObject({ ok: true });
  await expect(page.getByTestId('shorts-notice')).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(page.getByTestId('shorts-notice')).toBeVisible();

  const waiting = page.waitForEvent('download', { timeout: 240000 });
  await page.getByRole('button', { name: '내보내기' }).click();
  await waiting;
  const result = page.getByRole('dialog', { name: '내보내기 결과' });
  await expect(result.getByTestId('shorts-export-notice')).toContainText('쇼츠가 아니라 보통 영상으로');
  await result.getByRole('button', { name: '닫기' }).click();

  // 가로 작품은 같은 영상을 넣어도 안내가 없다. 주소를 다시 열면 저장된 작품이 이어서 열리므로 작품 목록으로 나가 새 작품을 만든다.
  await page.getByRole('button', { name: '작품 목록' }).click();
  await page.getByRole('button', { name: '새 작품' }).click();
  await page.getByRole('dialog', { name: '새 영상 고르기' }).getByRole('button', { name: '가로 영상' }).click();
  await page.getByTestId('import-video').setInputFiles(long);
  await expect(status(page)).toContainText('영상을 넣었어요', { timeout: 60000 });
  await expect(page.getByTestId('timeline-total')).toHaveText('3:01');
  await expect(page.getByTestId('shorts-notice')).toHaveCount(0);
});

test('자막 테두리: 테두리 자막을 넣고 설정 줄에서 띠·테두리를 바꾸며, 그림에는 글씨 둘레의 테두리가 여백에 잘리지 않고 그려진다', async ({ page }) => {
  await newVideo(page, '가로 영상');
  await page.getByTestId('import-video').setInputFiles(await fixture('a.webm'));
  await expect(status(page)).toContainText('영상을 넣었어요', { timeout: 20000 });
  await page.evaluate(() => (window as any).__canvacraftVideo.player.seek(0));
  await page.getByRole('navigation', { name: '도구' }).getByRole('button', { name: '자막' }).click();
  await page.getByRole('button', { name: '테두리 자막 추가' }).click();
  await page.keyboard.type('우와');
  await page.keyboard.press('Escape');
  const project = await doc(page);
  expect(project.overlays).toHaveLength(1);
  expect(project.overlays[0]).toMatchObject({ type: 'caption', text: '우와', backdrop: 'outline', color: '#FFFFFF' });

  // 설정 줄: 테두리와 띠는 하나만 켜진다. 명령 하나씩이다.
  const outline = captionBar(page).getByRole('button', { name: '테두리' }), band = captionBar(page).getByRole('button', { name: '띠' });
  await expect(outline).toHaveAttribute('aria-pressed', 'true');
  await expect(band).toHaveAttribute('aria-pressed', 'false');
  await band.click();
  expect((await doc(page)).overlays[0].backdrop).toBe('band');
  await expect(outline).toHaveAttribute('aria-pressed', 'false');
  await outline.click();
  expect((await doc(page)).overlays[0].backdrop).toBe('outline');
  await outline.click();
  expect((await doc(page)).overlays[0].backdrop).toBe('none');
  await outline.click();
  expect((await doc(page)).revision).toBe(project.revision + 4);
  await fs.mkdir(OUT, { recursive: true });
  await page.screenshot({ path: path.join(OUT, 'outline-caption.png') });
  // 테두리 단추가 더해져도 1440 폭 창(도구 패널을 연 상태)에서 설정 줄 맨 끝의 지우기 단추가 밀려 나가지 않는다.
  const trash = (await captionBar(page).getByRole('button', { name: '자막·밈 지우기' }).boundingBox())!;
  const row = (await page.locator('.selection-row').boundingBox())!;
  expect(trash.x + trash.width).toBeLessThanOrEqual(row.x + row.width - 24);

  // 자막 그림: 흰 글씨는 검은 테두리, 검은 글씨는 흰 테두리다. 테두리가 없으면 그 색 화소가 없다.
  // 큰 글씨(200)는 테두리 굵기 32의 절반이 글자 밖으로 나가므로 여백이 8에서 17로 늘고, 그림 가장자리 줄에는 테두리가 닿지 않는다.
  const drawn = await page.evaluate(async caption => {
    const { renderCaption, captionPad, outlineWidth, outlineColor } = await import('/src/video/captionImage.ts' as string);
    await document.fonts.ready;
    const count = (item: any) => {
      const picture = renderCaption(item, 1); const canvas = picture.image as HTMLCanvasElement;
      const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
      let dark = 0, light = 0, edge = 0;
      for (let y = 0; y < canvas.height; y++) for (let x = 0; x < canvas.width; x++) {
        const i = (y * canvas.width + x) * 4; if (data[i + 3] < 200) continue;
        const sum = data[i] + data[i + 1] + data[i + 2];
        if (sum < 60) dark++; if (sum > 705) light++;
        if (x === 0 || y === 0 || x === canvas.width - 1 || y === canvas.height - 1) edge++;
      }
      return { dark, light, edge, width: picture.width, left: picture.left };
    };
    const big = { ...caption, text: '가', fontSize: 200, width: 400, x: 100, y: 100 };
    return {
      whiteOutline: count({ ...caption, backdrop: 'outline' }), whitePlain: count({ ...caption, backdrop: 'none' }),
      blackOutline: count({ ...caption, color: '#000000', backdrop: 'outline' }), blackPlain: count({ ...caption, color: '#000000', backdrop: 'none' }),
      big: count({ ...big, backdrop: 'outline' }), bigBand: count({ ...big, backdrop: 'band' }),
      pads: [captionPad({ fontSize: 48, backdrop: 'outline' }), captionPad({ fontSize: 200, backdrop: 'outline' }), captionPad({ fontSize: 200, backdrop: 'band' })],
      widths: [outlineWidth({ fontSize: 12 }), outlineWidth({ fontSize: 200 })],
      colors: [outlineColor('#FFFFFF'), outlineColor('#000000'), outlineColor('#FFE600'), outlineColor('#1F3A93')],
    };
  }, { ...project.overlays[0] });
  console.log(JSON.stringify(drawn));
  expect(drawn.whiteOutline.dark).toBeGreaterThan(300);
  expect(drawn.whitePlain.dark).toBe(0);
  expect(drawn.whiteOutline.light).toBeGreaterThan(100);
  expect(drawn.blackOutline.light).toBeGreaterThan(300);
  expect(drawn.blackPlain.light).toBe(0);
  expect(drawn.pads).toEqual([8, 17, 8]);
  expect(drawn.widths).toEqual([4, 32]);
  expect(drawn.colors).toEqual(['#000000', '#FFFFFF', '#000000', '#FFFFFF']);
  expect(drawn.big.width).toBe(400 + 17 * 2);
  expect(drawn.big.left).toBe(100 - 17);
  expect(drawn.bigBand.width).toBe(400 + 8 * 2);
  expect(drawn.big.dark).toBeGreaterThan(1000);
  expect(drawn.big.edge).toBe(0);

  // 미리보기에도 테두리 자막이 그려진다(그린 요소 목록에 들어간다).
  await expect.poll(async () => (await doc(page)).overlays[0].backdrop).toBe('outline');
  await expect.poll(() => page.evaluate(() => (window as any).__canvacraftVideo.drawn()?.ids ?? [])).toContain(project.overlays[0].id);
});

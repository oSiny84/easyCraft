import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';

// 효과음 따로 넣기 1단계(docs/VIDEO_SOUND_EFFECTS_REVIEW.md 조건 01~05): 소리 패널의 효과음 칸, 재생 막대 위치에 넣기,
// 타임라인 막대(시작만 끌기), 선택 설정 줄, 미리보기 화면에 그리지 않음, 재생 때 Web Audio 예약, 내보낸 파일의 소리 시각.
const FIXTURE = 'tests/fixtures/video';
const OUT = 'artifacts/video-sound';
const status = (page: Page) => page.getByRole('status');
const doc = (page: Page) => page.evaluate(() => JSON.parse(JSON.stringify((window as any).__canvacraftVideo.store.getProject())));
const run = (page: Page, command: any) => page.evaluate(command => { const { store } = (window as any).__canvacraftVideo; const p = store.getProject(); return store.dispatch(p.id, p.revision, command); }, command);
const rail = (page: Page, name: string) => page.getByRole('navigation', { name: '도구' }).getByRole('button', { name });
const bar = (page: Page) => page.getByRole('toolbar', { name: '선택한 자막·밈 설정' });
const seek = (page: Page, ms: number) => page.evaluate(ms => (window as any).__canvacraftVideo.player.seek(ms), ms);
const drawnAt = async (page: Page, ms: number) => { await seek(page, ms); await expect.poll(() => page.evaluate(() => (window as any).__canvacraftVideo.drawn()?.t)).toBe(ms); return page.evaluate(() => (window as any).__canvacraftVideo.drawn().ids as string[]); };
const sources = (page: Page) => page.evaluate(() => (window as any).__canvacraftVideo.player.sources.length as number);

async function videoWithClips(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: '영상 만들기' }).click();
  await page.getByRole('button', { name: '새 작품' }).click();
  await page.getByRole('dialog', { name: '새 영상 고르기' }).getByRole('button', { name: '가로 영상' }).click();
  const file = async (name: string) => ({ name, mimeType: 'video/webm', buffer: await fs.readFile(path.join(FIXTURE, name)) });
  await page.getByTestId('import-video').setInputFiles([await file('a.webm'), await file('b.webm')]);
  await expect(status(page)).toContainText('영상 2개를 넣었어요', { timeout: 20000 });
}

test('효과음 칸: 누르면 재생 막대 위치에 소리 길이로 들어가고, 막대·설정 줄이 효과음에 맞으며, 화면에는 그리지 않는다', async ({ page }) => {
  await videoWithClips(page);
  await seek(page, 1000);
  await rail(page, '소리').click();
  const list = page.getByRole('list', { name: '효과음' });
  await expect(list.getByRole('button', { name: '띠용 넣기' })).toBeVisible();
  await list.getByRole('button', { name: '띠용 넣기' }).click();
  const [added] = (await doc(page)).overlays;
  expect(added).toEqual({ id: added.id, type: 'sound', startMs: 1000, durationMs: 600, soundId: 'sfx-boing', volume: 1 });
  // 타임라인 막대와 설정 줄. 보이는 시간 −/+, 앞뒤, 복제, 손잡이는 없다.
  await expect(page.getByRole('button', { name: /^효과음 띠용/ })).toBeVisible();
  await expect(bar(page).getByRole('button', { name: '띠용 들어 보기' })).toBeVisible();
  await expect(bar(page).getByRole('button', { name: '지금부터' })).toBeVisible();
  await expect(bar(page).getByRole('button', { name: '보이는 시간 늘리기' })).toHaveCount(0);
  await expect(bar(page).getByRole('button', { name: '복제' })).toHaveCount(0);
  await expect(bar(page).getByRole('button', { name: '앞으로 가져오기' })).toHaveCount(0);
  await expect(page.getByTestId('bar-start')).toHaveCount(0);
  await expect(page.getByTestId('overlay-selection')).toHaveCount(0);
  // 크기 작게 → 명령 하나, 되돌리기 한 번.
  await bar(page).getByRole('group', { name: '효과음 크기' }).getByRole('button', { name: '작게' }).click();
  expect((await doc(page)).overlays[0].volume).toBe(0.5);
  await page.keyboard.press('Control+z');
  expect((await doc(page)).overlays[0].volume).toBe(1);
  // 미리보기 화면에는 그리지 않는다.
  expect(await drawnAt(page, 1200)).not.toContain(added.id);
  // 재생 막대를 옮기고 '지금부터'를 누르면 시작만 바뀐다.
  await page.getByTestId('overlay-bar').click();
  await seek(page, 2500);
  await bar(page).getByRole('button', { name: '지금부터' }).click();
  expect((await doc(page)).overlays[0]).toMatchObject({ startMs: 2500, durationMs: 600 });
  // 화면을 눌러도 효과음은 골라지지 않는다(타임라인 막대로만 고른다).
  const stage = (await page.getByTestId('video-stage').boundingBox())!;
  await page.mouse.click(stage.x + stage.width / 2, stage.y + stage.height / 2);
  await expect(bar(page)).toHaveCount(0);
  await fs.mkdir(OUT, { recursive: true });
  await page.getByTestId('overlay-bar').click();
  await page.screenshot({ path: path.join(OUT, 'sound-panel.png') });
  // Delete로 지운다.
  await page.keyboard.press('Delete');
  expect((await doc(page)).overlays).toHaveLength(0);
});

test('효과음 막대 끌기: 시작만 옮기고 길이는 소리 길이 그대로다(1초보다 짧아도)', async ({ page }) => {
  await videoWithClips(page);
  await seek(page, 500);
  await rail(page, '소리').click();
  await page.getByRole('list', { name: '효과음' }).getByRole('button', { name: '뽁 넣기' }).click();
  expect((await doc(page)).overlays[0]).toMatchObject({ startMs: 500, durationMs: 250 });
  const pxPerSecond = Number(await page.getByTestId('timeline').getAttribute('data-px-per-second'));
  const box = (await page.getByTestId('overlay-bar').boundingBox())!;
  await page.mouse.move(box.x + 4, box.y + box.height / 2); await page.mouse.down();
  await page.mouse.move(box.x + 4 + pxPerSecond, box.y + box.height / 2, { steps: 6 }); await page.mouse.up();
  const moved = (await doc(page)).overlays[0];
  expect(moved.durationMs).toBe(250);
  expect(moved.startMs).toBeGreaterThanOrEqual(1400);
  expect(moved.startMs).toBeLessThanOrEqual(1600);
  // 영상 끝 근처에 넣어도 길이는 그대로다(작품 끝에서 잘려 난다).
  const total = (await doc(page)).clips.reduce((sum: number, clip: any) => sum + clip.outMs - clip.inMs, 0);
  await seek(page, total - 100);
  await page.getByRole('list', { name: '효과음' }).getByRole('button', { name: '딩동 넣기' }).click();
  expect((await doc(page)).overlays[1]).toMatchObject({ startMs: total - 100, durationMs: 1200 });
});

test('재생: 효과음을 밈 효과음·배경음악과 같은 시계로 예약하고, 밈 소리 규칙은 그대로다', async ({ page }) => {
  await videoWithClips(page);
  await seek(page, 0);
  await rail(page, '소리').click();
  await page.getByRole('list', { name: '효과음' }).getByRole('button', { name: '짝짝 넣기' }).click();
  await page.waitForTimeout(500);
  await seek(page, 0);
  await page.getByRole('button', { name: '재생' }).click();
  await expect(page.getByRole('button', { name: '일시정지' })).toBeVisible();
  expect(await sources(page)).toBe(1);
  await page.getByRole('button', { name: '일시정지' }).click();
  // 효과음이 붙은 밈(깡충 고양이 → 뽁)과 배경음악을 더하면 3개다.
  await rail(page, '밈').click();
  await page.getByRole('button', { name: '스티커 깡충 고양이 넣기' }).click();
  await rail(page, '소리').click();
  await page.getByRole('list', { name: '배경음악' }).getByRole('button', { name: '신나는 노래', exact: true }).click();
  await page.waitForTimeout(800);
  await seek(page, 0);
  await page.getByRole('button', { name: '재생' }).click();
  await expect(page.getByRole('button', { name: '일시정지' })).toBeVisible();
  expect(await sources(page)).toBe(3);
  await page.getByRole('button', { name: '일시정지' }).click();
});

// 내보낸 파일에서 [fromMs, toMs) 구간의 소리 크기(RMS, 왼쪽 채널)를 잰다.
async function rmsWindows(page: Page, file: string, windows: [number, number][]) {
  const base64 = (await fs.readFile(file)).toString('base64');
  return page.evaluate(async ({ base64, windows }) => {
    const mb = await import('/node_modules/mediabunny/dist/modules/src/index.js' as string);
    const bytes = Uint8Array.from(atob(base64), char => char.charCodeAt(0));
    const input = new mb.Input({ formats: mb.ALL_FORMATS, source: new mb.BufferSource(bytes) });
    const audio = await input.getPrimaryAudioTrack();
    const result: number[] = [];
    for (const [from, to] of windows) {
      let sum = 0, count = 0;
      for await (const sample of new mb.AudioSampleSink(audio).samples(from / 1000, to / 1000)) {
        const data = new Float32Array(sample.numberOfFrames); sample.copyTo(data, { planeIndex: 0, format: 'f32-planar' });
        const start = sample.timestamp;
        for (let i = 0; i < data.length; i++) { const t = (start + i / sample.sampleRate) * 1000; if (t >= from && t < to) { sum += data[i] * data[i]; count++; } }
        sample.close();
      }
      result.push(Math.sqrt(sum / Math.max(1, count)));
    }
    input.dispose();
    return result;
  }, { base64, windows });
}

test('내보내기: 조각 소리를 끄고 효과음 2개를 넣으면 그 시각에만 소리가 나고, 작게는 더 작다', async ({ page }) => {
  await videoWithClips(page);
  const p = await doc(page);
  for (const clip of p.clips) expect(await run(page, { type: 'setClipMuted', clipId: clip.id, muted: true })).toMatchObject({ ok: true });
  expect(await run(page, { type: 'addSound', soundId: 'sfx-clap', startMs: 500, volume: 1 })).toMatchObject({ ok: true });
  expect(await run(page, { type: 'addSound', soundId: 'sfx-ding', startMs: 2000, volume: 1 })).toMatchObject({ ok: true });
  const waiting = page.waitForEvent('download', { timeout: 60000 });
  await page.getByRole('button', { name: '내보내기' }).click();
  const download = await waiting;
  await fs.mkdir(OUT, { recursive: true });
  const file = path.join(OUT, 'sound.mp4'); await download.saveAs(file);
  await page.getByRole('dialog', { name: '내보내기 결과' }).getByRole('button', { name: '닫기' }).click();
  const [silentBefore, clap, between, ding, after] = await rmsWindows(page, file, [[100, 400], [500, 600], [1500, 1900], [2000, 2100], [3300, 3450]]);
  console.log(JSON.stringify({ silentBefore, clap, between, ding, after }));
  expect(clap).toBeGreaterThan(0.02);
  expect(ding).toBeGreaterThan(0.02);
  expect(silentBefore).toBeLessThan(0.002);
  expect(between).toBeLessThan(0.002);
  expect(after).toBeLessThan(0.002);

  // 같은 작품에서 딩동을 작게(0.5)로 바꾸면 그 구간이 약 절반이다.
  const ding2 = (await doc(page)).overlays[1];
  expect(await run(page, { type: 'setSoundVolume', overlayId: ding2.id, volume: 0.5 })).toMatchObject({ ok: true });
  const again = page.waitForEvent('download', { timeout: 60000 });
  await page.getByRole('button', { name: '내보내기' }).click();
  const second = path.join(OUT, 'sound-half.mp4'); await (await again).saveAs(second);
  const [half] = await rmsWindows(page, second, [[2000, 2100]]);
  expect(half / ding).toBeGreaterThan(0.4);
  expect(half / ding).toBeLessThan(0.6);
});

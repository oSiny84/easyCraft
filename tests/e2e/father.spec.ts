import { test, expect } from '@playwright/test';

// FatherCraft(src/father): 시작 화면 상단 바 오른쪽 링크 → 아빠용 도구 카드 → 네비 엔지니어 비번.
test('상단 바의 FatherCraft 링크로 들어가 네비 엔지니어 비번을 만들고 easyCraft로 돌아온다', async ({ page }) => {
  await page.goto('/');
  // 아이가 보는 타일 네 개는 그대로이고, 아빠용 도구는 시작 화면에 섞이지 않는다.
  await expect(page.getByRole('button', { name: '슬라이드 만들기' })).toBeVisible();
  await expect(page.getByRole('button', { name: '네비 엔지니어 비번' })).toHaveCount(0);

  await page.getByRole('button', { name: 'FatherCraft' }).click();
  await expect(page.getByRole('heading', { name: '무엇이 필요해요?' })).toBeVisible();
  await page.getByRole('button', { name: '네비 엔지니어 비번' }).click();

  const date = page.getByLabel('차량에 표시된 날짜'), output = page.getByRole('status', { name: '비밀번호' });
  await expect(output).toHaveText(/^\d{4}$/);
  await date.fill('2026-12-03');
  await expect(output).toHaveText('2306');
  await date.fill('2027-01-01');
  await expect(output).toHaveText('2207');
  await page.getByLabel('차량 시간 미설정').check();
  await expect(output).toHaveText('2014');
  await expect(date).toBeDisabled();
  await page.getByLabel('차량 시간 미설정').uncheck();
  await expect(output).toHaveText('2207');

  await page.getByRole('button', { name: '도구 목록' }).click();
  await expect(page.getByRole('button', { name: '네비 엔지니어 비번' })).toBeVisible();
  await page.getByRole('button', { name: 'easyCraft' }).click();
  await expect(page.getByRole('heading', { name: '무엇을 만들까요?' })).toBeVisible();
});

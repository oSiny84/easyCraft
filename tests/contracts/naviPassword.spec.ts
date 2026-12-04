import { test, expect } from '@playwright/test';
import { engineeringPassword, todayDateInput, yearOfDateInput } from '../../src/father/naviPassword';

// FatherCraft 네비 엔지니어 비번: 사용자가 준 Python 예시 세 개와 끝자리 경계.
test('사용자가 준 예시와 같은 값을 낸다', () => {
  expect(engineeringPassword(2026)).toBe('2306');
  expect(engineeringPassword(2027)).toBe('2207');
  expect(engineeringPassword(null)).toBe('2014');
});

test('연도 끝자리 0과 9의 경계도 네 자리로 낸다', () => {
  expect(engineeringPassword(2030)).toBe('2900');
  expect(engineeringPassword(2029)).toBe('2009');
  expect(engineeringPassword(2020)).toBe('2900');
});

test('날짜 입력칸 값에서 연도만 읽고, 비었거나 모양이 다르면 null이다', () => {
  expect(yearOfDateInput('2026-12-03')).toBe(2026);
  expect(yearOfDateInput('2027-01-01')).toBe(2027);
  expect(yearOfDateInput('')).toBeNull();
  expect(yearOfDateInput('2026-1-1')).toBeNull();
});

test('오늘 날짜는 현지 시간 기준 YYYY-MM-DD로 채운다', () => {
  expect(todayDateInput(new Date(2027, 0, 1, 0, 5))).toBe('2027-01-01');
  expect(todayDateInput(new Date(2026, 11, 31, 23, 59))).toBe('2026-12-31');
});

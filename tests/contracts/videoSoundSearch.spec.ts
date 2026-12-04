import { test, expect } from '@playwright/test';
import { soundSearchQuery, soundSearchUrl } from '../../src/video/soundSearch';

// 효과음 3단계(docs/VIDEO_SOUND_EFFECTS_REVIEW.md 조건 11): 새 탭으로 여는 검색 주소는 코드에 고정한 Pixabay 한국어 효과음 검색이고,
// 검색어만 인코딩해 경로 한 조각으로 붙인다. 앞뒤 빈칸·겹친 빈칸을 정리하고 50자(code point)까지만 쓴다.
const BASE = 'https://pixabay.com/ko/sound-effects/';

test('검색어를 경로 한 조각으로 인코딩해 고정 주소에 붙인다(한글·&·#·/·?)', () => {
  expect(soundSearchUrl('폭발')).toBe(`${BASE}search/%ED%8F%AD%EB%B0%9C/`);
  expect(soundSearchUrl('  점프   & 착지 #1 ')).toBe(`${BASE}search/${encodeURIComponent('점프 & 착지 #1')}/`);
  expect(soundSearchUrl('a/../b?x=1')).toBe(`${BASE}search/a%2F..%2Fb%3Fx%3D1/`);
  for (const query of ['폭발', 'a/../b', '//evil.example', 'https://evil.example/x', '\\\\evil']) {
    const url = new URL(soundSearchUrl(query));
    expect(url.origin, query).toBe('https://pixabay.com');
    expect(url.pathname.startsWith('/ko/sound-effects/'), query).toBe(true);
    expect(url.search + url.hash, query).toBe('');
  }
});

test('빈 검색어는 효과음 첫 화면을 연다', () => {
  expect(soundSearchUrl('')).toBe(BASE);
  expect(soundSearchUrl('   \n\t ')).toBe(BASE);
});

test('검색어는 50자까지이고 이모지를 반으로 자르지 않는다', () => {
  expect(soundSearchQuery('가'.repeat(60))).toBe('가'.repeat(50));
  const emoji = '💥'.repeat(55);
  expect([...soundSearchQuery(emoji)]).toHaveLength(50);
  expect(soundSearchQuery(emoji)).toBe('💥'.repeat(50));
  expect(soundSearchQuery('  a \n b  ')).toBe('a b');
});

import { LIMITS, SCHEMA_VERSION } from './limits';
import type { Project, Slide } from './types';

export const blankSlide = (id: string): Slide => ({ id, background: { kind: 'solid', color: '#FFFFFF' }, elements: [] });

// 작품 복제(2026-12-05)의 새 이름: "원래 이름 사본". 이름 한도(limit 글자)를 넘으면 원래 이름의 뒤를 줄인다.
export function copyTitle(title: string, limit: number): string {
  const suffix = ' 사본';
  const base = [...(title.trim() || '이름 없는 작품')];
  const room = limit - [...suffix].length;
  return (base.length > room ? base.slice(0, room).join('').trimEnd() : base.join('')) + suffix;
}

export function createProject(newId: () => string, now: () => string, title = '내 작품'): Project {
  const at = now();
  return { schemaVersion: SCHEMA_VERSION, id: newId(), title, revision: 0, createdAt: at, updatedAt: at, width: LIMITS.slideWidth, height: LIMITS.slideHeight, assetManifest: [], slides: [blankSlide(newId())] };
}

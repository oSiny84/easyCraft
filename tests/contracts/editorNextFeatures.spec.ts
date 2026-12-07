import { test, expect } from '@playwright/test';
import type { Command } from '../../src/commands/apply';
import type { ComicCommand } from '../../src/commands/comicApply';
import { validateComicProject } from '../../src/domain/comicValidate';
import { LIMITS } from '../../src/domain/limits';
import { copyTitle } from '../../src/domain/project';
import type { ImageElement, Project, SlideElement, StrokeElement, TextElement } from '../../src/domain/types';
import { validateProject } from '../../src/domain/validate';
import { createComicStore } from '../../src/state/comicStore';
import { createStore } from '../../src/state/store';
import { comicContent, idSequence, loadComicSample } from './comicHelpers';
import { clock, contentOf, ids, loadSample } from './helpers';

// 편집기 다음 기능(2026-12-05): 요소 붙여넣기(pasteElements)·그림 좌우 뒤집기(setImageFlip, flipX)·작품 복제 이름(copyTitle).
// 방향키 옮기기는 기존 moveElement를 쓰므로 화면 시험(tests/e2e/editorNextFeatures.spec.ts)에서 본다.
const start = (project: Project = loadSample()) => createStore(project, { newId: idSequence(7000), now: clock() });
const run = (store: ReturnType<typeof createStore>, command: Command) => { const p = store.getProject(); return store.dispatch(p.id, p.revision, command); };
const slideOf = (project: Project, slideId: string) => project.slides.find(slide => slide.id === slideId)!;
const photo = (project: Project) => slideOf(project, ids.slide1).elements.find(item => item.id === ids.photo1) as ImageElement;
const stroke = (project: Project) => slideOf(project, ids.slide1).elements.find(item => item.id === ids.stroke1) as StrokeElement;

test('pasteElements: 새 id로 장의 맨 앞(배열 끝)에 차례대로 넣고, 되돌리기 한 번에 빠진다', () => {
  const store = start(); const before = contentOf(store.getProject());
  const source = store.getProject();
  const result = run(store, { type: 'pasteElements', slideId: ids.slide4, elements: [photo(source), stroke(source)] });
  expect(result).toMatchObject({ ok: true, changed: true, slideId: ids.slide4 });
  const pasted = slideOf(store.getProject(), ids.slide4).elements;
  expect(pasted.map(item => item.type)).toEqual(['image', 'stroke']);
  expect(pasted.map(item => item.id)).not.toContain(ids.photo1);
  expect(new Set(pasted.map(item => item.id)).size).toBe(2);
  // 자리와 모양은 그대로 옮긴다(자리 조정은 화면이 명령 전에 한다).
  const { id: _a, ...photoRest } = photo(source); const { id: _b, ...pastedRest } = pasted[0] as ImageElement;
  expect(pastedRest).toEqual(photoRest);
  expect(validateProject(JSON.parse(JSON.stringify(store.getProject()))).ok).toBe(true);
  store.undo();
  expect(contentOf(store.getProject())).toEqual(before);
});

test('pasteElements: 작품에 없는 사진이나 틀린 요소가 하나라도 있으면 아무것도 넣지 않는다', () => {
  const store = start(); const before = contentOf(store.getProject());
  const foreign: ImageElement = { ...photo(store.getProject()), assetId: 'f'.repeat(64) };
  expect(run(store, { type: 'pasteElements', slideId: ids.slide4, elements: [stroke(store.getProject()), foreign] })).toMatchObject({ ok: false, code: 'ASSET_MISSING' });
  const outside: StrokeElement = { ...stroke(store.getProject()), x: 5000 };
  expect(run(store, { type: 'pasteElements', slideId: ids.slide4, elements: [outside] })).toMatchObject({ ok: false, code: 'INVALID_VALUE' });
  expect(run(store, { type: 'pasteElements', slideId: ids.slide4, elements: [] })).toMatchObject({ ok: false, code: 'INVALID_VALUE' });
  expect(run(store, { type: 'pasteElements', slideId: 'none', elements: [stroke(store.getProject())] })).toMatchObject({ ok: false, code: 'INVALID_VALUE' });
  expect(contentOf(store.getProject())).toEqual(before);
});

test('pasteElements: 장의 요소 수 한도를 넘으면 거부한다', () => {
  const project = loadSample();
  const filler = stroke(project);
  const slide4 = slideOf(project, ids.slide4);
  slide4.elements = Array.from({ length: LIMITS.elementsPerSlide }, (_, i) => ({ ...filler, id: `00000000-0000-4000-9000-${String(i).padStart(12, '0')}` }));
  const store = start(project);
  expect(run(store, { type: 'pasteElements', slideId: ids.slide4, elements: [filler] })).toMatchObject({ ok: false, code: 'LIMIT_EXCEEDED' });
});

test('setImageFlip: 뒤집으면 flipX: true, 되돌리면 키가 없어지고, 같은 값은 기록을 남기지 않는다', () => {
  const store = start();
  expect(run(store, { type: 'setImageFlip', slideId: ids.slide1, elementId: ids.photo1, flipX: true })).toMatchObject({ ok: true, changed: true });
  expect(photo(store.getProject()).flipX).toBe(true);
  expect(validateProject(JSON.parse(JSON.stringify(store.getProject()))).ok).toBe(true);
  const history = store.historySize();
  expect(run(store, { type: 'setImageFlip', slideId: ids.slide1, elementId: ids.photo1, flipX: true })).toMatchObject({ ok: true, changed: false });
  expect(store.historySize()).toEqual(history);
  expect(run(store, { type: 'setImageFlip', slideId: ids.slide1, elementId: ids.photo1, flipX: false })).toMatchObject({ ok: true, changed: true });
  expect('flipX' in photo(store.getProject())).toBe(false);
  store.undo();
  expect(photo(store.getProject()).flipX).toBe(true);
  // 복제와 붙여넣기는 뒤집힌 채로 옮긴다.
  run(store, { type: 'duplicateElement', slideId: ids.slide1, elementId: ids.photo1 });
  expect((slideOf(store.getProject(), ids.slide1).elements.filter(item => item.type === 'image') as ImageElement[]).every(item => item.flipX === true)).toBe(true);
});

test('setImageFlip: 그림이 아닌 요소, 없는 요소, 틀린 값은 거부한다', () => {
  const store = start(); const before = contentOf(store.getProject());
  expect(run(store, { type: 'setImageFlip', slideId: ids.slide1, elementId: ids.title, flipX: true })).toMatchObject({ ok: false, code: 'INVALID_VALUE' });
  expect(run(store, { type: 'setImageFlip', slideId: ids.slide1, elementId: 'none', flipX: true })).toMatchObject({ ok: false, code: 'INVALID_VALUE' });
  expect(run(store, { type: 'setImageFlip', slideId: ids.slide1, elementId: ids.photo1, flipX: 'yes' as unknown as boolean })).toMatchObject({ ok: false, code: 'INVALID_VALUE' });
  expect(contentOf(store.getProject())).toEqual(before);
});

test('flipX 검사: true만 저장할 수 있고 false나 다른 값은 거부한다(뒤집지 않은 그림은 키가 없다)', () => {
  const withFlip = (value: unknown) => { const project = loadSample(); (photo(project) as unknown as Record<string, unknown>).flipX = value; return validateProject(project); };
  expect(withFlip(true).ok).toBe(true);
  expect(withFlip(false)).toMatchObject({ ok: false, code: 'INVALID_VALUE' });
  expect(withFlip(1)).toMatchObject({ ok: false, code: 'INVALID_VALUE' });
  // 글씨·획에는 flipX가 없다.
  const project = loadSample(); (slideOf(project, ids.slide1).elements.find(item => item.id === ids.title) as unknown as Record<string, unknown>).flipX = true;
  expect(validateProject(project)).toMatchObject({ ok: false, code: 'INVALID_VALUE' });
});

test('만화 pasteElements: pairs가 가리키는 [그림, 글씨]를 새 짝으로 맺고, 짝이 없던 만화에서도 맺는다', () => {
  const store = createComicStore(loadComicSample(false), { newId: idSequence(8000), now: clock() });
  const dispatch = (command: ComicCommand) => { const p = store.getProject(); return store.dispatch(p.id, p.revision, command); };
  const source = store.getProject();
  const image = photo(source), text = slideOf(source, ids.slide1).elements.find(item => item.id === ids.body) as TextElement;
  const before = comicContent(source);
  expect(dispatch({ type: 'pasteElements', slideId: ids.slide4, elements: [image, text], pairs: [[0, 1]] })).toMatchObject({ ok: true, changed: true });
  const project = store.getProject();
  const [newImage, newText] = slideOf(project, ids.slide4).elements;
  expect(project.bubbles).toEqual({ [newImage.id]: newText.id });
  expect(validateComicProject(JSON.parse(JSON.stringify(project))).ok).toBe(true);
  // 붙여 넣은 말풍선을 옮기면 글씨가 따라온다(짝이 맺어졌다).
  dispatch({ type: 'moveElement', slideId: ids.slide4, elementId: newImage.id, x: newImage.x + 30, y: newImage.y });
  expect((slideOf(store.getProject(), ids.slide4).elements[1] as SlideElement).x).toBe(newText.x + 30);
  store.undo(); store.undo();
  expect(comicContent(store.getProject())).toEqual(before);
});

test('만화 pasteElements: 짝 순번이 [그림, 바로 다음 글씨]가 아니면 아무것도 넣지 않는다', () => {
  const store = createComicStore(loadComicSample(), { newId: idSequence(8100), now: clock() });
  const dispatch = (command: ComicCommand) => { const p = store.getProject(); return store.dispatch(p.id, p.revision, command); };
  const source = store.getProject(); const before = comicContent(source);
  const image = photo(source), text = slideOf(source, ids.slide1).elements.find(item => item.id === ids.body) as TextElement;
  expect(dispatch({ type: 'pasteElements', slideId: ids.slide4, elements: [text, image], pairs: [[0, 1]] })).toMatchObject({ ok: false, code: 'INVALID_VALUE' });
  expect(dispatch({ type: 'pasteElements', slideId: ids.slide4, elements: [image, text], pairs: [[0, 5]] })).toMatchObject({ ok: false, code: 'INVALID_VALUE' });
  expect(comicContent(store.getProject())).toEqual(before);
  // pairs가 없으면 짝 없이 붙여 넣고 원래 짝은 그대로다.
  expect(dispatch({ type: 'pasteElements', slideId: ids.slide4, elements: [image] })).toMatchObject({ ok: true, changed: true });
  expect(store.getProject().bubbles).toEqual({ [ids.photo1]: ids.body });
});

test('copyTitle: "이름 사본", 빈 이름은 "이름 없는 작품 사본", 한도를 넘으면 원래 이름의 뒤를 줄인다', () => {
  expect(copyTitle('공룡 발표', 100)).toBe('공룡 발표 사본');
  expect(copyTitle('   ', 100)).toBe('이름 없는 작품 사본');
  const long = '가'.repeat(100);
  const made = copyTitle(long, 100);
  expect([...made].length).toBe(100);
  expect(made.endsWith(' 사본')).toBe(true);
  // 글자 수는 코드 포인트로 센다(그림 글자도 한 글자).
  expect([...copyTitle('🦖'.repeat(99), 100)].length).toBeLessThanOrEqual(100);
});

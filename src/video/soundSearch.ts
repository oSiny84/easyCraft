// 인터넷에서 효과음 찾기(효과음 3단계, 영상 계약 §8 네트워크). 앱 페이지는 검색 사이트에 요청하지 않는다.
// 아이가 누른 그 순간 코드에 고정한 검색 주소를 새 탭(noopener)으로 열 뿐이고, 검색어는 그 탭이 사이트로 보낸다.
// 양식(form)은 쓰지 않는다(배포본 CSP form-action 'none'). 사이트 주소는 설정으로 바꿀 수 없다.
// 사이트: Pixabay 한국어 효과음 검색(2026-12-04 사용자 기본값). 주소 형식과 한국어 검색 결과는 같은 날 브라우저로 확인했다.
// 로그인 없이 내려받을 수 있는지는 확인하지 못했다(docs/video-contracts.md §9 효과음 3단계 행).
export const SOUND_SEARCH_BASE = 'https://pixabay.com/ko/sound-effects/';
export const SOUND_SEARCH_MAX = 50;

// 앞뒤 빈칸과 겹친 빈칸(줄바꿈 포함)을 정리하고 50자(code point)까지만 남긴다.
export function soundSearchQuery(raw: string): string {
  const cleaned = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
  return [...cleaned].slice(0, SOUND_SEARCH_MAX).join('').trim();
}

// 검색어는 경로 한 조각으로만 붙는다(encodeURIComponent가 / ? # & 를 모두 인코딩한다). 빈 검색어는 효과음 첫 화면이다.
export function soundSearchUrl(raw: string): string {
  const query = soundSearchQuery(raw);
  return query ? `${SOUND_SEARCH_BASE}search/${encodeURIComponent(query)}/` : SOUND_SEARCH_BASE;
}

// 처음 한 번 보이는 안내를 봤는지(이 브라우저). 읽지 못하면 다시 보인다.
const NOTICE_KEY = 'canvacraft.video.soundSearchNotice';
export function soundSearchNoticeSeen() { try { return localStorage.getItem(NOTICE_KEY) === '1'; } catch { return false; } }
export function markSoundSearchNotice() { try { localStorage.setItem(NOTICE_KEY, '1'); } catch { /* 다음에도 안내한다. */ } }

// 누르기 처리 안에서 바로 부른다(await 뒤에 열면 브라우저가 팝업으로 막는다). noopener라 열린 탭은 앱 창을 건드리지 못한다.
export function openSoundSearch(raw: string) {
  window.open(soundSearchUrl(raw), '_blank', 'noopener,noreferrer');
}

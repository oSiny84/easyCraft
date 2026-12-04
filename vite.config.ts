import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

// 시작 화면에 보이는 앱 버전(package.json). 실행 파일·배포본이 어느 판인지 사용자가 알 수 있게 한다(2026-12-04 사용자 요청).
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

// 제품 빌드 설정. base·assetsInlineLimit은 package.json의 build 명령 인자로 준다.
// 영상 가져오기 Worker(src/video/importWorker.ts)는 ES 모듈 Worker로 묶는다(Mediabunny는 이 Worker에만 들어간다).
export default defineConfig({
  worker: { format: 'es' },
  define: { __APP_VERSION__: JSON.stringify(version) },
});

// FatherCraft 도구 목록. 아빠용 도구를 더할 때는 이 목록에 한 줄을 넣고 도구 화면 파일 하나만 만든다.
// 도구 화면은 처음 열 때 불러온다. 도구가 늘어도 easyCraft 첫 화면의 크기는 늘지 않는다.
import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

export type FatherTool = {
  id: string;
  label: string;
  // components/Icon.tsx의 아이콘 이름.
  icon: string;
  // 카드 배경 그라디언트의 두 색.
  colors: [string, string];
  Screen: LazyExoticComponent<ComponentType>;
};

export const FATHER_TOOLS: FatherTool[] = [
  {
    id: 'navi-password', label: '네비 엔지니어 비번', icon: 'key', colors: ['#475569', '#1e293b'],
    Screen: lazy(() => import('./NaviPasswordTool').then(module => ({ default: module.NaviPasswordTool }))),
  },
];

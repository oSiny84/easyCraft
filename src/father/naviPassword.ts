// 차량 네비 엔지니어 모드 비밀번호. 사용자가 준 계산식을 그대로 옮겼다.
// 차량 시계가 맞춰지지 않은 상태(시간 미설정)면 고정값 2014, 그 밖에는 2900 - 99 × (연도 끝자리)를 네 자리로 쓴다.
export const UNSET_CLOCK_PASSWORD = '2014';

export function engineeringPassword(year: number | null): string {
  if (year === null) return UNSET_CLOCK_PASSWORD;
  const digit = year % 10;
  return String(2900 - 99 * digit).padStart(4, '0');
}

// 날짜 입력칸의 값('YYYY-MM-DD')에서 연도를 읽는다. 비어 있거나 모양이 다르면 null이다.
// Date로 바꾸지 않는다. 시간대에 따라 하루가 밀려 연도가 바뀌는 일을 막는다.
export function yearOfDateInput(value: string): number | null {
  const match = /^(\d{4})-\d{2}-\d{2}$/.exec(value);
  return match ? Number(match[1]) : null;
}

// 날짜 입력칸의 처음 값: 이 컴퓨터 시계의 오늘(현지 시간).
export function todayDateInput(today = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
}

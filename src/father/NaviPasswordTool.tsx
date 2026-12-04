// 차량 네비 엔지니어 모드 비번 생성기. 계산은 naviPassword.ts가 하고, 이 화면은 날짜·시간 미설정만 받는다.
import { useState } from 'react';
import { engineeringPassword, todayDateInput, yearOfDateInput } from './naviPassword';

export function NaviPasswordTool() {
  const [date, setDate] = useState(todayDateInput);
  const [unsetClock, setUnsetClock] = useState(false);
  const year = yearOfDateInput(date);
  const password = unsetClock ? engineeringPassword(null) : year === null ? null : engineeringPassword(year);

  return <div className="father-form">
    <label className="father-field">
      <span>차량에 표시된 날짜</span>
      <input type="date" value={date} disabled={unsetClock} onChange={event => setDate(event.target.value)} />
    </label>
    <label className="father-check">
      <input type="checkbox" checked={unsetClock} onChange={event => setUnsetClock(event.target.checked)} />
      <span>차량 시간 미설정</span>
    </label>
    <div className="father-result">
      <span>비밀번호</span>
      <output aria-label="비밀번호" className={password === null ? 'empty' : undefined}>{password ?? '날짜를 골라 주세요'}</output>
      {!unsetClock && year !== null && <small>{year}년 끝자리 {year % 10} → 2900 − 99 × {year % 10}</small>}
      {unsetClock && <small>시간 미설정이면 항상 2014</small>}
    </div>
  </div>;
}

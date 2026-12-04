// 시험용 WAV(16비트 PCM)를 코드로 만든다. 외부 소리를 쓰지 않는다(효과음 검토서 조건 12).
// 바이트 수는 44 + 표본 수 × 채널 × 2다.
export function makeWav(frames: number, channels: 1 | 2, value: (i: number) => number = i => Math.sin(i / 7) * 0.5, rate = 48000) {
  const data = Buffer.alloc(frames * channels * 2);
  for (let i = 0; i < frames; i++) for (let c = 0; c < channels; c++) data.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(value(i) * 32767))), (i * channels + c) * 2);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVE', 8); head.write('fmt ', 12);
  head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(channels, 22); head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * channels * 2, 28); head.writeUInt16LE(channels * 2, 32); head.writeUInt16LE(16, 34);
  head.write('data', 36); head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

// rate Hz로 seconds초 동안 hz Hz 사인파(크기 amp).
export const tone = (seconds: number, hz: number, amp = 0.5, rate = 48000, channels: 1 | 2 = 2) => makeWav(Math.round(seconds * rate), channels, i => amp * Math.sin((2 * Math.PI * hz * i) / rate), rate);

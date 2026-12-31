import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { startWork } from './patience';

beforeEach(() => {
  vi.useFakeTimers();
  vi.advanceTimersByTime(60_000);
});
afterEach(() => {
  vi.useRealTimers();
});

it('shares the time of the page, and gives it back', () => {
  const isTooLong = startWork();
  vi.advanceTimersByTime(900);
  expect(isTooLong()).toBe(false);
  vi.advanceTimersByTime(200);
  expect(isTooLong()).toBe(true);
  // The next one has little time, but enough for real markup
  const isNextTooLong = startWork();
  vi.advanceTimersByTime(10);
  expect(isNextTooLong()).toBe(false);
  vi.advanceTimersByTime(20);
  expect(isNextTooLong()).toBe(true);
  vi.advanceTimersByTime(2000);
  const isLaterTooLong = startWork();
  vi.advanceTimersByTime(900);
  expect(isLaterTooLong()).toBe(false);
});

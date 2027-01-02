import { expect, it, vi } from 'vite-plus/test';
import { runSafely } from './log-error';

it('logs what a function throws, now or later, and goes on', async () => {
  const logged = vi.spyOn(console, 'error').mockReturnValue();
  const error = new Error('no such node');
  runSafely('Fine.', () => 1);
  runSafely('Now.', () => {
    throw error;
  });
  runSafely('Later.', () => Promise.reject(error));
  await Promise.resolve();
  expect(logged.mock.calls).toEqual([
    ['Now.', error],
    ['Later.', error],
  ]);
  logged.mockRestore();
});

/**
 * One value that the browser tells about, such as the size of an element, as an XState machine with
 * a single state. It watches while the element is in the page.
 */
import { createCallbackLogic, setup, types } from 'xstate';
import { eventsOf } from './schemas';
import { guardEffects } from './guard-effects';

/** Starts to watch, and gives the function that stops it. */
export type Watch<T> = (tell: (value: T) => void) => () => void;

export type WatchEvent<T> = { type: 'change'; value: T };

/** A list with the same entries is the same value. */
function isSame(one: unknown, other: unknown): boolean {
  return Object.is(one, other) || JSON.stringify(one) === JSON.stringify(other);
}

export function createWatchMachine<T>(initial: T, given: Watch<T>) {
  const { watch } = guardEffects({ watch: given });
  return setup({
    schemas: { context: types<{ value: T }>(), events: eventsOf<WatchEvent<T>>() },
    actors: {
      watch: createCallbackLogic<WatchEvent<T>>(({ sendBack }) =>
        watch((value) => {
          sendBack({ type: 'change', value });
        }),
      ),
    },
  }).createMachine({
    id: 'watch',
    context: { value: initial },
    invoke: { src: 'watch' },
    on: {
      change: ({ context, event: { value } }) =>
        isSame(context.value, value) ? undefined : { context: { value } },
    },
  });
}

/**
 * One value that the browser tells about, such as the size of an element, as an XState machine with
 * a single state. It watches while the element is in the page.
 */
import { assign, fromCallback, setup } from 'xstate';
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
    // oxlint-disable-next-line typescript/no-unnecessary-type-assertion, typescript/no-unsafe-type-assertion -- XState reads the machine's types from it
    types: {} as { context: { value: T }; events: WatchEvent<T> },
    actors: {
      watch: fromCallback<WatchEvent<T>>(({ sendBack }) =>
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
      change: {
        guard: ({ context, event }) => !isSame(context.value, event.value),
        actions: assign({ value: ({ event }) => event.value }),
      },
    },
  });
}

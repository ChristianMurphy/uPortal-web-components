/**
 * The states of markup that is made from values, as an XState machine.
 *
 * ```
 * empty       before the first values
 * filling     makes it, which is over before "fill" returns
 * finishing   `result` is what was made, and `finish` goes on with it, as to load its style sheets
 * done        nothing is left to do
 * failed      it could not be made. When only others used up the time, it is made again later, once
 * ```
 *
 * "fill" with the same values does nothing. With others it starts over, and leaving a state stops
 * what still works on the earlier ones.
 */
import { assign, fromCallback, fromPromise, setup } from 'xstate';
import { runAgain } from '../lib/patience';
import { Held } from './held';
import { logError } from './log-error';

/** Makes the result, or throws. `isAgain` tells whether it is the second try. */
export type Make<T> = (isAgain: boolean) => T;

export type FillEvent<T> =
  | { type: 'fill'; values: readonly unknown[]; make: Make<T> }
  | { type: 'made'; result: T }
  | { type: 'failed'; error: unknown }
  | { type: 'again' };

export interface FillContext<T> {
  values: Held<readonly unknown[]>;
  make: Make<T> | undefined;
  isAgain: boolean;
  result: T | undefined;
  error: Held<unknown>;
}

/** It is called again with the same result when the element moves before it is over. */
export type Finish<T> = (result: T | undefined) => Promise<void>;

/** Whether the result is made from these values. Out of the page it can be from earlier ones. */
export function isMadeFrom<T>({ values }: FillContext<T>, wanted: readonly unknown[]): boolean {
  return wanted.every((value, index) => value === values.value[index]);
}

export function createFillMachine<T>(finish?: Finish<T>) {
  return setup({
    // oxlint-disable-next-line typescript/no-unnecessary-type-assertion, typescript/no-unsafe-type-assertion -- XState reads the machine's types from it
    types: {} as { context: FillContext<T>; events: FillEvent<T> },
    actors: {
      finish: fromPromise<void, { result: T | undefined }>(async ({ input }) =>
        finish?.(input.result),
      ),
      retry: fromCallback<FillEvent<T>, Held<unknown>>(({ input, sendBack }) => {
        let isLeft = false;
        runAgain(input.value, () => {
          if (!isLeft) {
            sendBack({ type: 'again' });
          }
        });
        return () => {
          isLeft = true;
        };
      }),
    },
  }).createMachine({
    id: 'fill',
    context: {
      values: new Held([]),
      make: undefined,
      isAgain: false,
      result: undefined,
      error: new Held(undefined),
    },
    initial: 'empty',
    on: {
      fill: {
        guard: ({ context, event }) => !isMadeFrom(context, event.values),
        target: '.filling',
        actions: assign(({ event }) => ({
          values: new Held(event.values),
          make: event.make,
          isAgain: false,
        })),
      },
    },
    states: {
      empty: {},
      filling: {
        entry: ({ context: { make, isAgain }, self }) => {
          try {
            // Only entered with something to make
            self.send({ type: 'made', result: make!(isAgain) });
          } catch (error) {
            console.error(error);
            self.send({ type: 'failed', error });
          }
        },
        on: {
          made: {
            target: finish ? 'finishing' : 'done',
            actions: assign({ result: ({ event }) => event.result }),
          },
          failed: {
            target: 'failed',
            actions: assign({ result: undefined, error: ({ event }) => new Held(event.error) }),
          },
        },
      },
      finishing: {
        invoke: {
          src: 'finish',
          input: ({ context }) => ({ result: context.result }),
          onDone: 'done',
          onError: {
            target: 'done',
            actions: ({ event }) => {
              logError('What follows the markup failed.', event.error);
            },
          },
        },
      },
      done: {},
      failed: {
        invoke: { src: 'retry', input: ({ context }) => context.error },
        on: { again: { target: 'filling', actions: assign({ isAgain: true }) } },
      },
    },
  });
}

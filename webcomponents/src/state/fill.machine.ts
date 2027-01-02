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
import { createAsyncLogic, createCallbackLogic, setup, types } from 'xstate';
import { eventsOf } from './schemas';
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
  result: Held<T> | undefined;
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
    schemas: { context: types<FillContext<T>>(), events: eventsOf<FillEvent<T>>() },
    actors: {
      finish: createAsyncLogic<void, { result: Held<T> | undefined }>({
        run: async ({ input }) => finish?.(input.result?.value),
      }),
      retry: createCallbackLogic<FillEvent<T>, Held<unknown>>(({ input, sendBack }) => {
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
      values: new Held<readonly unknown[]>([]),
      make: undefined,
      isAgain: false,
      result: undefined,
      error: new Held<unknown>(undefined),
    },
    initial: 'empty',
    on: {
      fill: ({ context, event }) =>
        isMadeFrom(context, event.values)
          ? undefined
          : {
              target: '.filling',
              context: { values: new Held(event.values), make: event.make, isAgain: false },
            },
    },
    states: {
      empty: {},
      filling: {
        entry: ({ context: { make, isAgain }, self }, enq) => {
          enq(() => {
            try {
              // Only entered with something to make
              self.send({ type: 'made', result: make!(isAgain) });
            } catch (error) {
              console.error(error);
              self.send({ type: 'failed', error });
            }
          });
        },
        on: {
          made: ({ event: { result } }) => ({
            target: finish ? 'finishing' : 'done',
            context: { result: new Held(result) },
          }),
          failed: ({ event: { error } }) => ({
            target: 'failed',
            context: { result: undefined, error: new Held(error) },
          }),
        },
      },
      finishing: {
        invoke: {
          src: 'finish',
          input: ({ context }) => ({ result: context.result }),
          onDone: { target: 'done' },
          onError: ({ event: { error } }, enq) => {
            enq(logError, 'What follows the markup failed.', error);
            return { target: 'done' };
          },
        },
      },
      done: {},
      failed: {
        invoke: { src: 'retry', input: ({ context }) => context.error },
        on: { again: { target: 'filling', context: { isAgain: true } } },
      },
    },
  });
}

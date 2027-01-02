/**
 * The states of data that a component reads from the portal, as an XState machine.
 *
 * ```
 * idle         before the element asks
 * loading      nothing to show yet
 * ready        `data` is what the portal answered
 * refreshing   `data` is still shown while it is read again
 * failed       `problem` says why; "reload" tries again
 * ```
 *
 * `load` starts over for another request, such as another address, and does nothing for the same. An
 * answer to an earlier request is ignored, because leaving the state stops the actor that waits for
 * it. When a refresh fails, the data stays as it was.
 */
import { createAsyncLogic, setup, types } from 'xstate';
import { Held } from './held';
import { eventsOf } from './schemas';
import { problemKind, type ProblemKind } from '../lib/portal-api';

export type Load<TRequest, TData> = (request: TRequest, signal: AbortSignal) => Promise<TData>;

export interface ResourceContext<TRequest, TData> {
  request: TRequest | undefined;
  /** Held, because a moved element would get a copy of it. */
  data: Held<TData> | undefined;
  problem: ProblemKind | undefined;
}

export type ResourceEvent<TRequest, TData> =
  | { type: 'load'; request: TRequest }
  | { type: 'reload' }
  /** The portal saved a change to the data. `apply` makes it here too, and may be repeated. */
  | { type: 'change'; apply: (data: TData | undefined) => TData };

export function createResourceMachine<TRequest, TData>(load: Load<TRequest, TData>) {
  type Context = ResourceContext<TRequest, TData>;
  const change = ({
    context,
    event,
  }: {
    context: Context;
    event: { apply: (data: TData | undefined) => TData };
  }): Partial<Context> => ({
    data: new Held(event.apply(context.data?.value)),
    problem: undefined,
  });
  return setup({
    schemas: { context: types<Context>(), events: eventsOf<ResourceEvent<TRequest, TData>>() },
    actors: {
      load: createAsyncLogic<TData, { request: TRequest | undefined }>({
        // The states that load are only entered after a request
        run: ({ input, signal }) => load(input.request!, signal),
      }),
    },
  }).createMachine({
    id: 'resource',
    context: { request: undefined, data: undefined, problem: undefined },
    initial: 'idle',
    on: {
      load: ({ context, event }) =>
        JSON.stringify(event.request) === JSON.stringify(context.request)
          ? undefined
          : {
              target: '.loading',
              context: { request: event.request, data: undefined, problem: undefined },
            },
    },
    states: {
      idle: {},
      loading: {
        on: { change: (given) => ({ target: 'refreshing', context: change(given) }) },
        invoke: {
          id: 'load',
          src: 'load',
          input: ({ context }) => ({ request: context.request }),
          onDone: ({ event }) => ({ target: 'ready', context: { data: new Held(event.output) } }),
          onError: ({ event }) => ({
            target: 'failed',
            context: { problem: problemKind(event.error) },
          }),
        },
      },
      ready: {
        on: {
          reload: { target: 'refreshing' },
          change: (given) => ({ context: change(given) }),
        },
      },
      refreshing: {
        on: {
          // The answer under way can be older than what happened now: ask again
          reload: { target: 'refreshing', reenter: true },
          change: (given) => ({ target: 'refreshing', reenter: true, context: change(given) }),
        },
        invoke: {
          id: 'refresh',
          src: 'load',
          input: ({ context }) => ({ request: context.request }),
          onDone: ({ event }) => ({ target: 'ready', context: { data: new Held(event.output) } }),
          onError: { target: 'ready' },
        },
      },
      failed: {
        on: {
          reload: { target: 'loading', context: { problem: undefined } },
          change: (given) => ({ target: 'ready', context: change(given) }),
        },
      },
    },
  });
}

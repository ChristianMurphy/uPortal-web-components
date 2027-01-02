/**
 * What a carousel does by itself and for the user, as an XState machine with three parts.
 *
 * ```
 * place    waiting   the slides still have to go to `initialSlide`; hidden ones cannot
 *          placed    they have been there, or the user went elsewhere first
 * moves              goes to a slide, and keeps what a screen reader says about it
 * motion   still     the slides stay
 *          moving    the next slide comes after `speed` milliseconds, again and again
 *          paused    the user stopped them
 * ```
 *
 * The element tells what it rendered with "items", "place", "at" and "play", after each update.
 */
import { assign, fromCallback, setup } from 'xstate';
import type { Direction } from '../../lib/slider';
import { Held } from '../../state/held';
import type { SlickOptions } from './slick-options';

export interface Move {
  readonly index: number;
  readonly direction?: Direction | undefined;
  /** What a screen reader says about it; nothing when nobody asked for the move. */
  readonly text?: string;
  /** Whether the focus goes along. */
  readonly takesFocus?: boolean;
}

export type CarouselEvent =
  | { type: 'options'; options: SlickOptions }
  /** Other items start at `initialSlide` again. */
  | { type: 'items'; items: unknown }
  /** How many slides there are, and whether the user has moved them. */
  | { type: 'place'; count: number; wasMoved: boolean }
  /** The slides went to `initialSlide`, or could not. More may come when it is not `isAll`. */
  | { type: 'tried'; isThere: boolean; isAll: boolean; count: number }
  /** The slide at the start. */
  | { type: 'at'; index: number }
  /** How fast the slides may move by themselves, if they may. */
  | { type: 'play'; speed: number | undefined }
  | ({ type: 'go' } & Move)
  | { type: 'togglePause' };

export interface CarouselContext {
  options: SlickOptions;
  items: Held<unknown>;
  /** How many slides there were at the last try to place them. */
  tried: number;
  reported: number;
  announcement: string;
  speed: number | undefined;
}

export interface CarouselEffects {
  /** Goes to `initialSlide`, and sends "tried". */
  readonly place: () => void;
  readonly go: (move: Move) => void;
  readonly report: (index: number) => void;
  /** Sends "go" for the next slide every `speed` milliseconds, until the function it returns is called. */
  readonly autoplay: (speed: number, send: (event: CarouselEvent) => void) => () => void;
  /** Calls back when the window or the carousel gets another size, until the function it returns is called. */
  readonly watchSizes: () => () => void;
}

export function createCarouselMachine(options: SlickOptions, effects: CarouselEffects) {
  return setup({
    // oxlint-disable-next-line typescript/no-unnecessary-type-assertion, typescript/no-unsafe-type-assertion -- XState reads the machine's types from it
    types: {} as { context: CarouselContext; events: CarouselEvent },
    actors: {
      autoplay: fromCallback<CarouselEvent, number>(({ input, sendBack }) =>
        effects.autoplay(input, sendBack),
      ),
      watchSizes: fromCallback<CarouselEvent>(() => effects.watchSizes()),
    },
    actions: {
      place: () => {
        effects.place();
      },
      go: (_, move: Move) => {
        effects.go(move);
      },
      report: (_, index: number) => {
        effects.report(index);
      },
    },
  }).createMachine({
    id: 'carousel',
    context: {
      options,
      items: new Held(undefined),
      tried: 0,
      reported: 0,
      announcement: '',
      speed: undefined,
    },
    type: 'parallel',
    invoke: { src: 'watchSizes' },
    on: {
      options: {
        guard: ({ context, event }) =>
          JSON.stringify(event.options) !== JSON.stringify(context.options),
        actions: assign({ options: ({ event }) => event.options }),
      },
      at: {
        guard: ({ context, event }) => event.index !== context.reported,
        actions: [
          assign({ reported: ({ event }) => event.index }),
          { type: 'report', params: ({ event }) => event.index },
        ],
      },
    },
    states: {
      place: {
        initial: 'waiting',
        on: {
          items: {
            guard: ({ context, event }) => event.items !== context.items.value,
            target: '.waiting',
            actions: assign({ items: ({ event }) => new Held(event.items), tried: 0 }),
          },
        },
        states: {
          waiting: {
            on: {
              place: [
                {
                  guard: ({ context, event }) => context.tried > 0 && event.wasMoved,
                  target: 'placed',
                },
                { guard: ({ context, event }) => event.count !== context.tried, actions: 'place' },
              ],
              tried: [
                {
                  guard: ({ event }) => event.isThere && event.isAll,
                  target: 'placed',
                },
                { actions: assign({ tried: ({ event }) => (event.isThere ? event.count : 0) }) },
              ],
              go: 'placed',
            },
          },
          placed: {},
        },
      },
      // XState skips the handlers of the whole machine when one of its parts has one for the event
      moves: {
        on: {
          go: {
            actions: [
              { type: 'go', params: ({ event }) => event },
              assign({
                announcement: ({ context, event }) => event.text ?? context.announcement,
              }),
            ],
          },
          // What it says is about slides that are gone
          place: {
            guard: ({ context, event }) => event.count === 0 && context.announcement !== '',
            actions: assign({ announcement: '' }),
          },
        },
      },
      motion: {
        initial: 'still',
        states: {
          still: {
            on: {
              play: {
                guard: ({ event }) => event.speed !== undefined,
                target: 'moving',
                actions: assign({ speed: ({ event }) => event.speed }),
              },
              togglePause: 'paused',
            },
          },
          moving: {
            invoke: { src: 'autoplay', input: ({ context }) => context.speed ?? 0 },
            on: {
              play: [
                { guard: ({ event }) => event.speed === undefined, target: 'still' },
                {
                  guard: ({ context, event }) => event.speed !== context.speed,
                  target: 'moving',
                  reenter: true,
                  actions: assign({ speed: ({ event }) => event.speed }),
                },
              ],
              togglePause: 'paused',
            },
          },
          paused: { on: { togglePause: 'still' } },
        },
      },
    },
  });
}

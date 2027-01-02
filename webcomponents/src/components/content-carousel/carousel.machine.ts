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
import { createCallbackLogic, setup, types } from 'xstate';
import type { Direction } from '../../lib/slider';
import { guardEffects } from '../../state/guard-effects';
import { Held } from '../../state/held';
import { eventsOf } from '../../state/schemas';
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
  /** How many slides there were when they went to `initialSlide`; 0 when they could not. */
  | { type: 'tried'; count: number; isDone: boolean }
  /** The slide at the start. */
  | { type: 'at'; index: number }
  /** How fast the slides may move by themselves; 0 when they may not. */
  | { type: 'play'; speed: number }
  | ({ type: 'go' } & Move)
  | { type: 'togglePause' };

export interface CarouselContext {
  options: SlickOptions;
  items: Held<unknown>;
  /** How many slides there were at the last try to place them. */
  tried: number;
  reported: number;
  announcement: string;
  /** Of the timer that runs, or ran last. */
  speed: number;
}

export interface CarouselEffects {
  /** Goes to `initialSlide`, and sends "tried". */
  readonly place: () => void;
  readonly go: (move: Move) => void;
  /** Sends "go" for the next slide every `speed` milliseconds, until the function it returns is called. */
  readonly autoplay: (speed: number, send: (event: CarouselEvent) => void) => () => void;
  /** Calls back when the window or the carousel gets another size, until the function it returns is called. */
  readonly watchSizes: () => () => void;
}

export function createCarouselMachine(options: SlickOptions, given: CarouselEffects) {
  const effects = guardEffects(given);
  return setup({
    schemas: { context: types<CarouselContext>(), events: eventsOf<CarouselEvent>() },
    actors: {
      autoplay: createCallbackLogic<CarouselEvent, number>(({ input, sendBack }) =>
        effects.autoplay(input, sendBack),
      ),
      watchSizes: createCallbackLogic<CarouselEvent>(() => effects.watchSizes()),
    },
  }).createMachine({
    id: 'carousel',
    context: {
      options,
      items: new Held<unknown>(undefined),
      tried: 0,
      reported: 0,
      announcement: '',
      speed: 0,
    },
    type: 'parallel',
    invoke: { src: 'watchSizes' },
    on: {
      options: ({ context, event }) =>
        JSON.stringify(event.options) === JSON.stringify(context.options)
          ? undefined
          : { context: { options: event.options } },
      at: ({ context, event: { index } }) =>
        index === context.reported ? undefined : { context: { reported: index } },
    },
    states: {
      place: {
        initial: 'waiting',
        on: {
          items: ({ context, event: { items } }) =>
            items === context.items.value
              ? undefined
              : { target: '.waiting', context: { items: new Held(items), tried: 0 } },
        },
        states: {
          waiting: {
            on: {
              place: ({ context, event }, enq) => {
                if (context.tried > 0 && event.wasMoved) {
                  return { target: 'placed' };
                }
                if (event.count !== context.tried) {
                  enq(effects.place);
                }
                return undefined;
              },
              tried: ({ context, event: { count, isDone } }) =>
                isDone
                  ? { target: 'placed' }
                  : count === context.tried
                    ? undefined
                    : { context: { tried: count } },
              go: { target: 'placed' },
            },
          },
          placed: {},
        },
      },
      // XState skips the handlers of the whole machine when one of its parts has one for the event
      moves: {
        on: {
          go: ({ context, event: { type: _type, ...move } }, enq) => {
            enq(effects.go, move);
            return { context: { announcement: move.text ?? context.announcement } };
          },
          // What it says is about slides that are gone
          place: ({ context, event }) =>
            event.count === 0 && context.announcement !== ''
              ? { context: { announcement: '' } }
              : undefined,
        },
      },
      motion: {
        initial: 'still',
        states: {
          still: {
            on: {
              play: ({ event: { speed } }) =>
                speed > 0 ? { target: 'moving', context: { speed } } : undefined,
              togglePause: { target: 'paused' },
            },
          },
          moving: {
            invoke: { src: 'autoplay', input: ({ context }) => context.speed },
            on: {
              play: ({ context, event: { speed } }) =>
                speed === 0
                  ? { target: 'still' }
                  : speed === context.speed
                    ? undefined
                    : { target: 'moving', reenter: true, context: { speed } },
              togglePause: { target: 'paused' },
            },
          },
          paused: { on: { togglePause: { target: 'still' } } },
        },
      },
    },
  });
}

/**
 * The states of a mouse that drags a list, as an XState machine.
 *
 * ```
 * idle       nothing is pressed
 * pressed    a click, until the mouse has moved far enough
 * dragging   the list follows the mouse
 * released   a drag has ended, and the click that the browser makes of it does not count
 * ```
 *
 * It follows the mouse everywhere in the window while a button is pressed.
 */
import { createCallbackLogic, setup, types } from 'xstate';
import { eventsOf } from '../state/schemas';
import { guardEffects } from '../state/guard-effects';

/** A press that moves less than this is a click. */
const CLICK = 5;

export type DragEvent =
  | { type: 'press'; id: number; x: number }
  | { type: 'move'; id: number; x: number }
  | { type: 'end'; id: number; x: number }
  /** The click after a drag can no longer come. */
  | { type: 'over' };

export interface DragContext {
  /** The pointer, where it was pressed and where it is. */
  id: number;
  from: number;
  x: number;
}

/** An effect that lasts until the function it returns is called. */
type Lasting = (send: (event: DragEvent) => void) => () => void;

export interface DragEffects {
  readonly followMouse: Lasting;
  /** Shows that the list is held. */
  readonly grab: (id: number) => () => void;
  /** Keeps the click from what is under the mouse, and sends "over". */
  readonly swallowClick: Lasting;
  readonly start: () => void;
  readonly move: (by: number) => void;
  readonly end: (moved: number) => void;
}

export function createDragMachine(given: DragEffects) {
  const effects = guardEffects(given);
  return setup({
    schemas: { context: types<DragContext>(), events: eventsOf<DragEvent>() },
    actors: {
      followMouse: createCallbackLogic<DragEvent>(({ sendBack }) => effects.followMouse(sendBack)),
      swallowClick: createCallbackLogic<DragEvent>(({ sendBack }) =>
        effects.swallowClick(sendBack),
      ),
      grab: createCallbackLogic<DragEvent, number>(({ input }) => effects.grab(input)),
    },
  }).createMachine({
    id: 'drag',
    context: { id: 0, from: 0, x: 0 },
    initial: 'idle',
    states: {
      idle: {},
      held: {
        invoke: { src: 'followMouse' },
        initial: 'pressed',
        states: {
          pressed: {
            on: {
              move: ({ context, event: { id, x } }, enq) => {
                if (id !== context.id || Math.abs(x - context.from) <= CLICK) {
                  return undefined;
                }
                enq(effects.start);
                enq(effects.move, x - context.x);
                return { target: 'dragging', context: { x } };
              },
              end: ({ context, event }) =>
                event.id === context.id ? { target: '#drag.idle' } : undefined,
            },
          },
          dragging: {
            invoke: { src: 'grab', input: ({ context }) => context.id },
            on: {
              move: ({ context, event: { id, x } }, enq) => {
                if (id !== context.id) {
                  return undefined;
                }
                enq(effects.move, x - context.x);
                return { context: { x } };
              },
              end: ({ context, event: { id, x } }, enq) => {
                if (id !== context.id) {
                  return undefined;
                }
                enq(effects.end, x - context.from);
                return { target: '#drag.released' };
              },
            },
          },
        },
      },
      released: { invoke: { src: 'swallowClick' }, on: { over: { target: 'idle' } } },
    },
    on: {
      press: ({ event: { id, x } }) => ({ target: '.held', context: { id, x, from: x } }),
    },
  });
}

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
import { assign, fromCallback, setup } from 'xstate';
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
    // oxlint-disable-next-line typescript/no-unnecessary-type-assertion, typescript/no-unsafe-type-assertion -- XState reads the machine's types from it
    types: {} as { context: DragContext; events: DragEvent },
    actors: {
      followMouse: fromCallback<DragEvent>(({ sendBack }) => effects.followMouse(sendBack)),
      swallowClick: fromCallback<DragEvent>(({ sendBack }) => effects.swallowClick(sendBack)),
      grab: fromCallback<DragEvent, number>(({ input }) => effects.grab(input)),
    },
    actions: {
      start: effects.start,
      move: (_, by: number) => {
        effects.move(by);
      },
      end: (_, moved: number) => {
        effects.end(moved);
      },
    },
    guards: {
      isOther: ({ context }, id: number) => id !== context.id,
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
              move: [
                { guard: { type: 'isOther', params: ({ event }) => event.id } },
                {
                  guard: ({ context, event }) => Math.abs(event.x - context.from) > CLICK,
                  target: 'dragging',
                  actions: [
                    'start',
                    { type: 'move', params: ({ context, event }) => event.x - context.x },
                    assign({ x: ({ event }) => event.x }),
                  ],
                },
              ],
              end: [
                { guard: { type: 'isOther', params: ({ event }) => event.id } },
                { target: '#drag.idle' },
              ],
            },
          },
          dragging: {
            invoke: { src: 'grab', input: ({ context }) => context.id },
            on: {
              move: [
                { guard: { type: 'isOther', params: ({ event }) => event.id } },
                {
                  actions: [
                    { type: 'move', params: ({ context, event }) => event.x - context.x },
                    assign({ x: ({ event }) => event.x }),
                  ],
                },
              ],
              end: [
                { guard: { type: 'isOther', params: ({ event }) => event.id } },
                {
                  target: '#drag.released',
                  actions: { type: 'end', params: ({ context, event }) => event.x - context.from },
                },
              ],
            },
          },
        },
      },
      released: { invoke: { src: 'swallowClick' }, on: { over: 'idle' } },
    },
    on: {
      press: {
        target: '.held',
        actions: assign(({ event: { id, x } }) => ({ id, x, from: x })),
      },
    },
  });
}

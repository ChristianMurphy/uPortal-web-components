/**
 * What moves a row of slides, as an XState machine with four parts.
 *
 * ```
 * page   away       no list to slide
 *        there      listens to the list, and watches its size and those of its slides
 * hold   free       the row may come to rest
 *        dragging   the mouse has it
 *        touched    a finger has it
 * wait   idle
 *        waiting    the row counts as still when nothing happens for a moment
 * look   seen
 *        unseen     the list is scaled to nothing; looks again and again whether it has appeared
 * ```
 *
 * `target` is where a scroll under way will end. The row (see slider-row.ts) measures and scrolls;
 * this decides when.
 */
import { assign, enqueueActions, fromCallback, raise, setup } from 'xstate';
import { guardEffects } from '../state/guard-effects';
import type { Measured, SliderState } from './slider-row';

/** How long after the last scroll event a row stands still, in browsers without `scrollend`. */
const STILL = 150;
/** How often to look whether a row that is scaled to nothing has appeared. */
const APPEARANCE = 200;

export type SliderEvent =
  /** The host has rendered another list, or the same one again, or none. */
  | { type: 'attached' }
  | { type: 'rendered' }
  | { type: 'gone' }
  | ({ type: 'measured' } & Measured)
  | { type: 'unseen' }
  /** Where the row is; no place when it has no slides. */
  | { type: 'at'; place: SliderState | undefined }
  | { type: 'scroll'; target: number; distance: number; isInstant: boolean }
  | { type: 'scrolled' }
  /** The browser says that a scroll has ended, or nothing has happened for a moment. */
  | { type: 'still'; isFromBrowser: boolean }
  | { type: 'wait' }
  /** The timers of the parts "wait" and "look" are over. */
  | { type: 'waited' }
  | { type: 'look' }
  /** The user or the focus moves the row. */
  | { type: 'interrupted'; isTouch: boolean; isFocus: boolean }
  | { type: 'released' }
  | { type: 'dragged' }
  | { type: 'dropped' };

export interface SliderContext extends SliderState {
  loops: boolean;
  target: number | undefined;
  /** Something cut a scroll short, and the browser may not tell when the row stands still. */
  isCutShort: boolean;
  /** Whether the user has moved the row, with a finger, the wheel, a mouse or the focus. */
  wasMoved: boolean;
}

export interface Scroll {
  readonly distance: number;
  readonly isInstant: boolean;
  readonly isUnderWay: boolean;
}

export interface Settling {
  readonly target: number | undefined;
  readonly wasCutShort: boolean;
}

export interface SliderEffects {
  readonly listen: (send: (event: SliderEvent) => void) => () => void;
  readonly watchSizes: () => () => void;
  /** Measures the row, and sends "measured" or "unseen". */
  readonly measure: () => void;
  /** After a measurement: goes to a slide, if given, and sends "at". */
  readonly arrange: (snaps: boolean, jumpTo: number | undefined) => void;
  readonly scroll: (scroll: Scroll) => void;
  /** Puts a row that stands still exactly at a slide, and sends "at". */
  readonly settle: (settling: Settling) => void;
  /** Leaves the row to the user, and sends "at". */
  readonly letGo: () => void;
  readonly take: () => void;
  /** Whether the measured places are those of the list as it is now. */
  readonly isMeasured: () => boolean;
  readonly isAt: (index: number) => boolean;
  /** Whether the browser tells when a scroll has ended. */
  readonly tellsEnd: () => boolean;
}

/** Whether a scroll goes on, also one that the focus or the user cut short. */
export function isUnderWay({ target, isCutShort }: SliderContext): boolean {
  return target !== undefined || isCutShort;
}

/** The slide that is at the start, or will be after the scroll under way. */
export function currentIndex({ index, last, target }: SliderContext): number {
  return target === undefined ? index : Math.min(target, last);
}

export function createSliderMachine(given: SliderEffects) {
  const effects = guardEffects(given);
  const machine = setup({
    // oxlint-disable-next-line typescript/no-unnecessary-type-assertion, typescript/no-unsafe-type-assertion -- XState reads the machine's types from it
    types: {} as { context: SliderContext; events: SliderEvent },
    actors: {
      listen: fromCallback<SliderEvent>(({ sendBack }) => effects.listen(sendBack)),
      watchSizes: fromCallback<SliderEvent>(() => effects.watchSizes()),
      // Not an `after`, which does not go on when the element moves in the page
      timer: fromCallback<SliderEvent, { time: number; event: SliderEvent }>(
        ({ input, sendBack }) => {
          const timer = setTimeout(() => {
            sendBack(input.event);
          }, input.time);
          return () => {
            clearTimeout(timer);
          };
        },
      ),
    },
    actions: {
      measure: effects.measure,
      letGo: effects.letGo,
      take: effects.take,
      arrange: (_, { snaps, jumpTo }: { snaps: boolean; jumpTo: number | undefined }) => {
        effects.arrange(snaps, jumpTo);
      },
      scroll: (_, scroll: Scroll) => {
        effects.scroll(scroll);
      },
      settle: (_, settling: Settling) => {
        effects.settle(settling);
      },
    },
  });

  const endsSilently = ({ isCutShort }: SliderContext) => isCutShort || !effects.tellsEnd();

  const arrange = (isDragging: boolean) =>
    machine.enqueueActions(({ context, event, enqueue }) => {
      if (event.type !== 'measured') {
        return;
      }
      // A scroll under way ends at once when the size changes, where it was going
      const target = event.isResized && !isDragging ? undefined : context.target;
      const isMoving = target !== undefined || isDragging;
      const jumps = (event.isResized || event.isOther) && !isMoving;
      enqueue.assign({ loops: event.loops, target });
      enqueue({
        type: 'arrange',
        params: { snaps: !isMoving, jumpTo: jumps ? currentIndex(context) : undefined },
      });
      if (target !== undefined) {
        // A scroll ends without an event when the list is hidden meanwhile
        enqueue.raise({ type: 'wait' });
      }
    });

  const interrupt = machine.enqueueActions(({ context, event, enqueue }) => {
    const isCut = context.target !== undefined || (event.type === 'interrupted' && event.isFocus);
    enqueue.assign({
      wasMoved: true,
      target: undefined,
      isCutShort: context.isCutShort || isCut,
    });
    if (isCut) {
      enqueue.raise({ type: 'wait' });
    }
    enqueue('letGo');
  });

  return machine.createMachine({
    id: 'slider',
    context: {
      index: 0,
      last: 0,
      loops: false,
      target: undefined,
      isCutShort: false,
      wasMoved: false,
    },
    type: 'parallel',
    states: {
      page: {
        initial: 'away',
        on: { gone: '.away' },
        states: {
          away: { on: { attached: 'there' } },
          there: {
            invoke: { src: 'listen' },
            initial: 'sized',
            states: {
              sized: {
                // Watching an element again reports its size once more, which measures the row again
                invoke: { src: 'watchSizes' },
                on: { rendered: { target: 'sized', reenter: true } },
              },
            },
          },
        },
      },
      hold: {
        initial: 'free',
        on: {
          gone: { target: '.free', actions: assign({ target: undefined, isCutShort: false }) },
          measured: { actions: arrange(false) },
          at: [
            {
              guard: ({ event }) => event.place === undefined,
              actions: assign({ index: 0, last: 0, target: undefined }),
            },
            { actions: assign(({ event }) => ({ ...event.place })) },
          ],
          scroll: {
            actions: enqueueActions(({ context, event, enqueue }) => {
              const { target, distance, isInstant } = event;
              const isThere = Math.abs(distance) < 1;
              const wasUnderWay = isUnderWay(context);
              enqueue.assign({ target });
              enqueue({
                type: 'scroll',
                params: { distance, isInstant, isUnderWay: wasUnderWay },
              });
              if (isThere && wasUnderWay && !isInstant) {
                // The row can have moved a little that the script does not see yet
                enqueue.raise({ type: 'wait' });
              } else if (isThere || isInstant) {
                enqueue.raise({ type: 'still', isFromBrowser: false });
              }
            }),
          },
          still: [
            { guard: () => !effects.isMeasured() },
            {
              // The end of an earlier scroll, which this one replaced: wait whether it goes on
              guard: ({ context: { target }, event }) =>
                event.isFromBrowser && target !== undefined && !effects.isAt(target),
              actions: raise({ type: 'wait' }),
            },
            {
              actions: [
                {
                  type: 'settle',
                  params: ({ context }) => ({
                    target: context.target,
                    wasCutShort: context.isCutShort,
                  }),
                },
                assign({ target: undefined, isCutShort: false }),
              ],
            },
          ],
          interrupted: [
            { guard: ({ event }) => event.isTouch, target: '.touched', actions: interrupt },
            { actions: interrupt },
          ],
          released: { target: '.free', actions: raise({ type: 'wait' }) },
          dragged: {
            target: '.dragging',
            actions: [assign({ wasMoved: true, target: undefined }), 'take'],
          },
        },
        states: {
          free: {},
          dragging: {
            on: {
              measured: { actions: arrange(true) },
              interrupted: { actions: interrupt },
              released: { actions: raise({ type: 'wait' }) },
              // The mouse decides where it stands still
              still: {},
              dropped: 'free',
            },
          },
          touched: { on: { still: {} } },
        },
      },
      wait: {
        initial: 'idle',
        on: { gone: '.idle' },
        states: {
          idle: {
            on: {
              wait: 'waiting',
              scrolled: { guard: ({ context }) => endsSilently(context), target: 'waiting' },
            },
          },
          waiting: {
            invoke: { src: 'timer', input: { time: STILL, event: { type: 'waited' } } },
            // Starts the moment over. Written here and not for the whole part, because that would
            // start the other parts over as well
            on: {
              waited: {
                target: 'idle',
                actions: raise({ type: 'still', isFromBrowser: false }),
              },
              wait: { target: 'waiting', reenter: true },
              scrolled: [
                {
                  guard: ({ context }) => endsSilently(context),
                  target: 'waiting',
                  reenter: true,
                },
                { target: 'idle' },
              ],
            },
          },
        },
      },
      look: {
        initial: 'seen',
        on: { gone: '.seen', measured: '.seen' },
        states: {
          seen: { on: { unseen: 'unseen' } },
          unseen: {
            invoke: { src: 'timer', input: { time: APPEARANCE, event: { type: 'look' } } },
            on: { unseen: { target: 'unseen', reenter: true }, look: { actions: 'measure' } },
          },
        },
      },
    },
  });
}

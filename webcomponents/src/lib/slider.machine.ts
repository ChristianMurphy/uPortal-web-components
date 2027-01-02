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
import { createCallbackLogic, setup, types } from 'xstate';
import { eventsOf } from '../state/schemas';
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
  const endsSilently = ({ isCutShort }: SliderContext) => isCutShort || !effects.tellsEnd();
  type Enqueue = ((effect: () => void) => void) & { raise: (event: SliderEvent) => void };

  const arrange = (context: SliderContext, event: Measured, enq: Enqueue, isDragging: boolean) => {
    // A scroll under way ends at once when the size changes, where it was going
    const target = event.isResized && !isDragging ? undefined : context.target;
    const isMoving = target !== undefined || isDragging;
    const jumps = (event.isResized || event.isOther) && !isMoving;
    enq(() => {
      effects.arrange(!isMoving, jumps ? currentIndex(context) : undefined);
    });
    if (target !== undefined) {
      // A scroll ends without an event when the list is hidden meanwhile
      enq.raise({ type: 'wait' });
    }
    return { loops: event.loops, target };
  };

  const interrupt = (context: SliderContext, isFocus: boolean, enq: Enqueue) => {
    const isCut = context.target !== undefined || isFocus;
    if (isCut) {
      enq.raise({ type: 'wait' });
    }
    enq(() => {
      effects.letGo();
    });
    return { wasMoved: true, target: undefined, isCutShort: context.isCutShort || isCut };
  };

  return setup({
    schemas: { context: types<SliderContext>(), events: eventsOf<SliderEvent>() },
    actors: {
      listen: createCallbackLogic<SliderEvent>(({ sendBack }) => effects.listen(sendBack)),
      watchSizes: createCallbackLogic<SliderEvent>(() => effects.watchSizes()),
      // Not an `after`, which does not go on when the element moves in the page
      timer: createCallbackLogic<SliderEvent, { time: number; event: SliderEvent }>(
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
  }).createMachine({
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
        on: { gone: { target: '.away' } },
        states: {
          away: { on: { attached: { target: 'there' } } },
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
          gone: { target: '.free', context: { target: undefined, isCutShort: false } },
          measured: ({ context, event }, enq) => ({
            context: arrange(context, event, enq, false),
          }),
          at: ({ event: { place } }) => ({
            context: place ? { ...place } : { index: 0, last: 0, target: undefined },
          }),
          scroll: ({ context, event }, enq) => {
            const { target, distance, isInstant } = event;
            const isThere = Math.abs(distance) < 1;
            const wasUnderWay = isUnderWay(context);
            enq(effects.scroll, { distance, isInstant, isUnderWay: wasUnderWay });
            if (isThere && wasUnderWay && !isInstant) {
              // The row can have moved a little that the script does not see yet
              enq.raise({ type: 'wait' });
            } else if (isThere || isInstant) {
              enq.raise({ type: 'still', isFromBrowser: false });
            }
            return { context: { target } };
          },
          still: ({ context: { target, isCutShort }, event }, enq) => {
            if (!effects.isMeasured()) {
              return undefined;
            }
            if (event.isFromBrowser && target !== undefined && !effects.isAt(target)) {
              // The end of an earlier scroll, which this one replaced: wait whether it goes on
              enq.raise({ type: 'wait' });
              return undefined;
            }
            enq(effects.settle, { target, wasCutShort: isCutShort });
            return { context: { target: undefined, isCutShort: false } };
          },
          interrupted: ({ context, event }, enq) => ({
            ...(event.isTouch ? { target: '.touched' as const } : {}),
            context: interrupt(context, event.isFocus, enq),
          }),
          released: (_, enq) => {
            enq.raise({ type: 'wait' });
            return { target: '.free' };
          },
          dragged: (_, enq) => {
            enq(effects.take);
            return { target: '.dragging', context: { wasMoved: true, target: undefined } };
          },
        },
        states: {
          free: {},
          dragging: {
            on: {
              measured: ({ context, event }, enq) => ({
                context: arrange(context, event, enq, true),
              }),
              interrupted: ({ context, event }, enq) => ({
                context: interrupt(context, event.isFocus, enq),
              }),
              released: (_, enq) => {
                enq.raise({ type: 'wait' });
              },
              // The mouse decides where it stands still
              still: {},
              dropped: { target: 'free' },
            },
          },
          touched: { on: { still: {} } },
        },
      },
      wait: {
        initial: 'idle',
        on: { gone: { target: '.idle' } },
        states: {
          idle: {
            on: {
              wait: { target: 'waiting' },
              scrolled: ({ context }) =>
                endsSilently(context) ? { target: 'waiting' } : undefined,
            },
          },
          waiting: {
            invoke: { src: 'timer', input: { time: STILL, event: { type: 'waited' } } },
            on: {
              waited: (_, enq) => {
                enq.raise({ type: 'still', isFromBrowser: false });
                return { target: 'idle' };
              },
              wait: { target: 'waiting', reenter: true },
              scrolled: ({ context }) =>
                endsSilently(context) ? { target: 'waiting', reenter: true } : { target: 'idle' },
            },
          },
        },
      },
      look: {
        initial: 'seen',
        on: { gone: { target: '.seen' }, measured: { target: '.seen' } },
        states: {
          seen: { on: { unseen: { target: 'unseen' } } },
          unseen: {
            invoke: { src: 'timer', input: { time: APPEARANCE, event: { type: 'look' } } },
            on: {
              unseen: { target: 'unseen', reenter: true },
              look: (_, enq) => {
                enq(effects.measure);
              },
            },
          },
        },
      },
    },
  });
}

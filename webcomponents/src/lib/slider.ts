import type { ReactiveController, ReactiveControllerHost } from 'lit';
import { ActorController } from '../state/actor-controller';
import { sendCurrent } from '../state/send-current';
import { dragToScroll } from './drag-to-scroll';
import { SliderRow, type Direction, type SliderState } from './slider-row';
import {
  createSliderMachine,
  currentIndex,
  isUnderWay,
  type SliderContext,
  type SliderEvent,
} from './slider.machine';

export type { Direction, SliderState } from './slider-row';

export interface SliderOptions {
  /** Whether the first slide follows the last one. */
  readonly loops?: () => boolean;
  /** Whether a mouse can drag the row. */
  readonly draggable?: () => boolean;
}

interface Selected extends SliderState {
  readonly loops: boolean;
}

const INTERRUPTIONS = ['wheel', 'touchstart', 'pointerdown', 'focusin'] as const;

const wantsStillness = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Moves a row of slides that scrolls sideways. The browser scrolls it, so touch, wheel, focus and
 * right-to-left pages work without code; this controller measures where the row is, scrolls it to a
 * slide and lets a mouse drag it. The host renders again when {@link state} changes.
 *
 * The slider's machine has its state, and a {@link SliderRow} its layout.
 */
export class Slider implements ReactiveController {
  readonly #host: ReactiveControllerHost;
  readonly #list: () => HTMLElement | null;
  readonly #slides: () => readonly HTMLElement[];
  readonly #options: SliderOptions;
  readonly #actor: ActorController<ReturnType<typeof createSliderMachine>, Selected>;
  /** The layout of the list that the host shows now. */
  #row: SliderRow | undefined;
  /** The frame that measures, to cancel it. */
  #frame = 0;

  constructor(
    host: ReactiveControllerHost & EventTarget,
    list: () => HTMLElement | null,
    slides: () => readonly HTMLElement[],
    options: SliderOptions = {},
  ) {
    this.#host = host;
    this.#list = list;
    this.#slides = slides;
    this.#options = options;
    // Before the machine's controller, to tell it that the element goes before it stops
    host.addController(this);
    this.#actor = new ActorController(host, this.#createMachine(), {
      selector: ({ context }) => ({
        index: currentIndex(context),
        last: context.last,
        loops: context.loops,
      }),
      compare: (one, other) =>
        one.index === other.index && one.last === other.last && one.loops === other.loops,
    });
  }

  get #context(): SliderContext {
    return this.#actor.snapshot.context;
  }

  get state(): SliderState {
    return { index: currentIndex(this.#context), last: this.#context.last };
  }

  /** Whether the user has moved the row, with a finger, the wheel, a mouse or the focus. */
  get wasMoved(): boolean {
    return this.#context.wasMoved;
  }

  /** Whether the first slide follows the last one: the option, when there are slides enough. */
  get loops(): boolean {
    return this.#context.loops;
  }

  /** How many slides are displayed. */
  get count(): number {
    return this.#slides().filter((slide) => slide.getClientRects().length > 0).length;
  }

  hostConnected(): void {
    // Listens again after the element moved in the page
    this.#host.requestUpdate();
  }

  hostUpdated(): void {
    if (!this.#follow()) {
      sendCurrent(this.#actor, { type: 'rendered' });
    }
  }

  /** Turns to the list that the host shows now. False when it is the same one. */
  #follow(): boolean {
    // The host can render once more after it has left the page
    const list = this.#actor.actorRef && this.#list();
    if ((list ?? undefined) === this.#row?.list) {
      return false;
    }
    this.hostDisconnected();
    if (list) {
      this.#row = new SliderRow(list, this.#slides);
      this.#actor.send({ type: 'attached' });
    }
    return true;
  }

  hostDisconnected(): void {
    if (this.#row) {
      this.#actor.send({ type: 'gone' });
      cancelAnimationFrame(this.#frame);
      this.#row.release();
      this.#row = undefined;
    }
  }

  /**
   * Scrolls a slide to the start of the list, at once when the user wants less motion. A row that
   * loops goes there in the `direction`, if given. False when there is no such slide or the list is
   * not displayed.
   */
  goTo(
    index: number,
    { instant = false, direction }: { instant?: boolean; direction?: Direction | undefined } = {},
  ): boolean {
    // Right after a move the host has not rendered yet
    this.#follow();
    this.#measure();
    const row = this.#row;
    if (!row?.isShown) {
      return false;
    }
    row.recenter();
    const context = this.#context;
    const target = Math.max(0, Math.min(index, context.last));
    const distance = row.distanceFor(target, direction, isUnderWay(context));
    if (distance === undefined) {
      return false;
    }
    this.#actor.send({
      type: 'scroll',
      target,
      distance,
      isInstant: instant || wantsStillness(),
    });
    return true;
  }

  #measure(): void {
    const row = this.#row;
    // One that is not displayed keeps the place it had
    if (row?.isShown) {
      this.#actor.send(
        row.isTiny
          ? { type: 'unseen' }
          : { type: 'measured', ...row.measure(() => this.#options.loops?.() ?? false) },
      );
    }
  }

  #createMachine() {
    const tellPlace = () => {
      // A new row that was not measured yet has no places, and the slider keeps the one it had
      if (this.#row?.isMeasured) {
        this.#actor.send({ type: 'at', place: this.#row.find() });
      }
    };
    return createSliderMachine({
      listen: (send) => (this.#row ? this.#listen(this.#row, send) : () => undefined),
      watchSizes: () => {
        const observer = new ResizeObserver(() => {
          // In the next frame, so that a change does not happen while the browser reports sizes
          cancelAnimationFrame(this.#frame);
          this.#frame = requestAnimationFrame(() => {
            this.#measure();
          });
        });
        for (const element of [this.#row?.list, ...this.#slides()]) {
          if (element) {
            observer.observe(element);
          }
        }
        return () => {
          observer.disconnect();
        };
      },
      measure: () => {
        this.#measure();
      },
      arrange: (snaps, jumpTo) => {
        this.#row?.snap(snaps);
        if (jumpTo !== undefined) {
          this.#row?.jumpTo(jumpTo);
        }
        this.#row?.moveSlides();
        tellPlace();
      },
      scroll: ({ distance, isInstant, isUnderWay: wasUnderWay }) => {
        this.#row?.snap(false);
        if (Math.abs(distance) >= 1) {
          this.#row?.scrollBy(distance, isInstant);
        } else if (wasUnderWay) {
          this.#row?.halt();
        }
      },
      settle: ({ target, wasCutShort }) => {
        const row = this.#row;
        if (!row) {
          return;
        }
        const left = target === undefined ? 0 : row.distanceTo(target);
        if (left !== 0) {
          row.scrollBy(left, true);
        }
        row.recenter();
        tellPlace();
        // Before the browser may snap the row to another slide
        const index = row.find()?.index ?? 0;
        row.snap(true);
        const distance = row.distanceTo(index);
        if ((this.loops || wasCutShort) && target === undefined && distance !== 0) {
          // The user or the focus moved it, and nothing snaps it to a slide
          this.#actor.send({
            type: 'scroll',
            target: index,
            distance,
            isInstant: wantsStillness(),
          });
        }
      },
      letGo: () => {
        this.#row?.snap(true);
        tellPlace();
      },
      take: () => {
        this.#row?.snap(false);
      },
      isMeasured: () => this.#row?.isMeasured ?? false,
      isAt: (index) => this.#row?.distanceTo(index) === 0,
      tellsEnd: () => this.#row !== undefined && 'onscrollend' in this.#row.list,
    });
  }

  #listen(row: SliderRow, send: (event: SliderEvent) => void): () => void {
    const { list } = row;
    const listening = new AbortController();
    const { signal } = listening;
    list.addEventListener(
      'scroll',
      () => {
        if (row.isMeasured) {
          row.moveSlides();
          send({ type: 'at', place: row.find() });
          send({ type: 'scrolled' });
        }
      },
      { passive: true, signal },
    );
    list.addEventListener(
      'scrollend',
      () => {
        send({ type: 'still', isFromBrowser: true });
      },
      { signal },
    );
    for (const type of INTERRUPTIONS) {
      list.addEventListener(
        type,
        (event) => {
          // A mouse that presses may start to drag; it does not move the row by itself
          if (!(event instanceof PointerEvent && event.pointerType === 'mouse')) {
            send({
              type: 'interrupted',
              isTouch: type === 'touchstart',
              isFocus: type === 'focusin',
            });
          }
        },
        { passive: true, signal },
      );
    }
    for (const type of ['touchend', 'touchcancel'] as const) {
      list.addEventListener(
        type,
        () => {
          send({ type: 'released' });
        },
        { passive: true, signal },
      );
    }
    const stopDragging = dragToScroll(list, {
      isEnabled: () => this.#context.last > 0 && (this.#options.draggable?.() ?? true),
      onStart: () => {
        send({ type: 'dragged' });
      },
      onMove: () => {
        row.recenter();
      },
      onEnd: (forward) => {
        send({ type: 'dropped' });
        const { target, distance } = row.nearest(forward, this.#context.last);
        send({ type: 'scroll', target, distance, isInstant: wantsStillness() });
      },
    });
    return () => {
      listening.abort();
      stopDragging();
    };
  }
}

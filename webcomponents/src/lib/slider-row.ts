/** Where a slider can go, measured from its layout. */
export interface SliderState {
  /** The slide at the start of the list. */
  readonly index: number;
  /** The last slide that can be at the start; 0 when every slide fits. */
  readonly last: number;
}

export type Direction = 'next' | 'previous';

/** A slide's place in the row, in pixels along the reading direction, with its margins. */
interface Place {
  readonly slide: HTMLElement;
  readonly start: number;
  readonly size: number;
}

/** What a measurement found. */
export interface Measured {
  /** Also true when the element comes back to the page, where the browser starts it at 0. */
  readonly isResized: boolean;
  /** Whether the length of the loop is another one. */
  readonly isOther: boolean;
  readonly loops: boolean;
}

/** Layout is measured in fractions of a pixel; less than this is not a distance. */
const TOLERANCE = 2;

/**
 * The layout of a row of slides in its list: measures it, scrolls it and moves the slides of a loop.
 * It keeps what it measured and the styles that it replaced, and decides nothing; the slider's machine
 * does.
 *
 * A row that loops has no copies of its slides, which would be there twice for a screen reader. The
 * list can scroll four rows far, which `.loops::after` in its style sheet makes room for (`--loop` is
 * the length of one), and each slide is moved by whole rows to where it is closest to the view. When
 * the row stands still it goes back to the second of the four, which looks the same. Such a row does
 * not use CSS scroll snapping, which would follow the slides that move; it aligns itself when it stands
 * still.
 */
export class SliderRow {
  readonly list: HTMLElement;
  readonly #slides: () => readonly HTMLElement[];
  /** How far each slide of a loop is moved, and the styles of the page that this replaced. */
  readonly #shifts = new Map<
    HTMLElement,
    { shift: number; translate: string; transition: string }
  >();
  #places: readonly Place[] = [];
  /** The length of a row that loops, else 0. */
  #loop = 0;
  /** The list's width when its places were measured; with another one they are out of date. */
  #width = 0;

  constructor(list: HTMLElement, slides: () => readonly HTMLElement[]) {
    this.list = list;
    this.#slides = slides;
  }

  /** Whether the places are those of the list as it is now. */
  get isMeasured(): boolean {
    return this.list.clientWidth === this.#width;
  }

  get isShown(): boolean {
    return this.list.clientWidth > 0;
  }

  /** Whether the list is scaled to nothing, as in a dialog that grows. */
  get isTiny(): boolean {
    return this.list.getBoundingClientRect().width === 0;
  }

  get isRightToLeft(): boolean {
    return getComputedStyle(this.list).direction === 'rtl';
  }

  get #scrolled(): number {
    // Right to left it counts down from 0
    return Math.abs(this.list.scrollLeft);
  }

  /** Reads the layout again, as after a slide was added or the list got another size. */
  measure(wantsLoop: () => boolean): Measured {
    const { list } = this;
    this.#putSlidesBack(this.#slides());
    this.#places = this.#layOut();
    const end = this.#places.reduce(
      (longest, { start, size }) => Math.max(longest, start + size),
      0,
    );
    const largest = Math.max(0, ...this.#places.map(({ size }) => size));
    // A shorter row would leave a gap where the slides go from one end to the other
    const isLong = end >= list.clientWidth + largest - TOLERANCE;
    const loop = isLong && end > list.clientWidth + TOLERANCE && wantsLoop() ? end : 0;
    const isOther = Math.abs(loop - this.#loop) > TOLERANCE || (loop === 0) !== (this.#loop === 0);
    const isResized = this.#width !== list.clientWidth;
    this.#width = list.clientWidth;
    this.#loop = loop;
    if (loop === 0) {
      this.#putSlidesBack();
    }
    list.classList.toggle('loops', loop > 0);
    list.style.setProperty('--loop', `${loop}px`);
    return { isResized, isOther, loops: loop > 0 };
  }

  /** Puts a slide at the start at once. */
  jumpTo(index: number): void {
    const start = (this.#places[index]?.start ?? 0) + this.#loop;
    this.list.scrollLeft = this.isRightToLeft ? -start : start;
  }

  /** Lets the browser stop the row at a slide, but not while a script moves it, nor in a loop. */
  snap(snaps: boolean): void {
    this.list.style.scrollSnapType = snaps && this.#loop === 0 ? '' : 'none';
  }

  scrollBy(distance: number, isInstant: boolean): void {
    this.list.scrollBy({
      left: this.isRightToLeft ? -distance : distance,
      behavior: isInstant ? 'instant' : 'smooth',
    });
  }

  /** Ends a smooth scroll where the row is. Firefox goes on unless the place changes. */
  halt(): void {
    const { list } = this;
    const { scrollLeft } = list;
    list.scrollLeft = scrollLeft + 1;
    if (list.scrollLeft === scrollLeft) {
      list.scrollLeft = scrollLeft - 1;
    }
    list.scrollLeft = scrollLeft;
  }

  /**
   * How far to scroll to a slide, from a row that is recentered. A loop goes there in the
   * `direction`, if given, and not all the way around when the row `isUnderWay` and still there.
   * Undefined when there is no such slide.
   */
  distanceFor(
    index: number,
    direction: Direction | undefined,
    isUnderWay: boolean,
  ): number | undefined {
    const place = this.#places[index];
    if (place === undefined) {
      return undefined;
    }
    const distance = place.start - this.#scrolled + this.#loop;
    if (this.#loop === 0) {
      return distance;
    }
    // From the slide in the same row as the view, one row on or back for the direction
    if (isUnderWay && Math.abs(distance) < TOLERANCE) {
      return 0;
    }
    if (direction === 'next' && distance < TOLERANCE) {
      return distance + this.#loop;
    }
    return direction === 'previous' && distance > -TOLERANCE ? distance - this.#loop : distance;
  }

  /** How far the row still is from a slide, or from its end when the slide is past that; 0 when close. */
  distanceTo(index: number): number {
    const place = this.#places[index];
    if (!place) {
      return 0;
    }
    const furthest = this.list.scrollWidth - this.list.clientWidth;
    const distance = Math.min(this.#shifted(place).start, furthest) - this.#scrolled;
    return Math.abs(distance) > TOLERANCE ? distance : 0;
  }

  /** The next slide in the direction of a drag, or the nearest when it was hardly one. */
  nearest(forward: boolean | undefined, last: number): { target: number; distance: number } {
    const distances = this.#places
      .slice(0, last + 1)
      .map((place) => this.#shifted(place).start - this.#scrolled);
    const wanted = distances.map((distance) => {
      const isBehind = forward === true ? distance < 0 : forward === false && distance > 0;
      return isBehind ? Infinity : Math.abs(distance);
    });
    const nearest = wanted.indexOf(Math.min(...wanted));
    // Past the last stop of a row with an end there is nothing in the direction
    const target = wanted[nearest] === Infinity ? (forward ? last : 0) : nearest;
    return { target, distance: distances[target] ?? 0 };
  }

  /** Which slide is at the start, and which is the last that can be; undefined without slides. */
  find(): SliderState | undefined {
    if (this.#places.length === 0) {
      return undefined;
    }
    const scrolled = this.#scrolled;
    const distances = this.#places.map((place) => Math.abs(this.#shifted(place).start - scrolled));
    const nearest = distances.indexOf(Math.min(...distances));
    if (this.#loop > 0) {
      return { index: nearest, last: this.#places.length - 1 };
    }
    const furthest = this.list.scrollWidth - this.list.clientWidth;
    const reachable = this.#places.findIndex(({ start }) => start >= furthest - TOLERANCE);
    const last = reachable === -1 ? this.#places.length - 1 : reachable;
    // At the end the row can stop between two slides
    return { index: furthest - scrolled <= TOLERANCE ? last : Math.min(nearest, last), last };
  }

  /** Goes back to the second row of a loop, which looks the same. */
  recenter(): void {
    if (this.#loop === 0) {
      return;
    }
    const centered = (this.#scrolled % this.#loop) + this.#loop;
    if (Math.abs(centered - this.#scrolled) > TOLERANCE) {
      this.list.scrollLeft = this.isRightToLeft ? -centered : centered;
    }
    this.moveSlides();
  }

  /** Moves each slide of a loop to where it is closest to the view. */
  moveSlides(): void {
    if (this.#loop === 0) {
      return;
    }
    const sign = this.isRightToLeft ? -1 : 1;
    for (const place of this.#places) {
      const { slide, shift } = this.#shifted(place);
      const { translate, transition } = this.#shifts.get(slide) ?? slide.style;
      if (
        !this.#shifts.has(slide) &&
        /\b(all|translate)\b/.test(getComputedStyle(slide).transitionProperty)
      ) {
        // The slide would travel across the whole row
        slide.style.transition = 'none';
      }
      slide.style.translate = `${sign * shift}px`;
      this.#shifts.set(slide, { shift, translate, transition });
    }
  }

  /** Gives the slides back as the page had them. */
  release(): void {
    this.#putSlidesBack();
  }

  /** The slides' places without the rows that a loop moves them by. */
  #layOut(): Place[] {
    const box = this.list.getBoundingClientRect();
    // Boxes are as large as they are shown, scrolling is not: they differ when the page is scaled
    const scale = box.width / (Number.parseFloat(getComputedStyle(this.list).width) || box.width);
    const { isRightToLeft } = this;
    const scrolled = this.#scrolled;
    return this.#slides()
      .filter((slide) => slide.getClientRects().length > 0)
      .map((slide) => {
        const { left, right, width } = slide.getBoundingClientRect();
        const { marginInlineStart, marginInlineEnd } = getComputedStyle(slide);
        const before = Number.parseFloat(marginInlineStart) || 0;
        const after = Number.parseFloat(marginInlineEnd) || 0;
        return {
          slide,
          start:
            (isRightToLeft ? box.right - right : left - box.left) / scale +
            scrolled -
            before -
            (this.#shifts.get(slide)?.shift ?? 0),
          size: width / scale + before + after,
        };
      });
  }

  /** A place moved by whole rows to where it is closest to the middle of the view. */
  #shifted({ slide, start, size }: Place): Place & { shift: number } {
    if (this.#loop === 0) {
      return { slide, start, size, shift: 0 };
    }
    const middle = this.#scrolled + this.list.clientWidth / 2;
    const shift = Math.round((middle - start - size / 2) / this.#loop) * this.#loop;
    return { slide, start: start + shift, size, shift };
  }

  /** Undoes what a loop did to the slides, except to those that stay in it. */
  #putSlidesBack(staying: readonly HTMLElement[] = []): void {
    for (const [slide, { translate, transition }] of this.#shifts) {
      if (!staying.includes(slide)) {
        slide.style.translate = translate;
        slide.style.transition = transition;
        this.#shifts.delete(slide);
      }
    }
  }
}

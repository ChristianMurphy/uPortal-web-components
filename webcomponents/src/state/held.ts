/**
 * A value in a machine's context that XState must not look into. It walks through the whole context
 * when an element moves in the page, and would not come back from an object with a circle in it, such
 * as an element or one that a page made.
 */
export class Held<T> {
  readonly #value: T;

  constructor(value: T) {
    this.#value = value;
  }

  get value(): T {
    return this.#value;
  }
}

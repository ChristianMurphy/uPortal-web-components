import type { ReactiveControllerHost } from 'lit';
import { ActorController } from './actor-controller';
import { createWatchMachine, type Watch } from './watch.machine';

/** Runs the watch machine for an element, which renders again when the value changes. */
export class WatchController<T> {
  readonly #actor: ActorController<ReturnType<typeof createWatchMachine<T>>>;

  constructor(host: ReactiveControllerHost & EventTarget, initial: T, watch: Watch<T>) {
    this.#actor = new ActorController(host, createWatchMachine(initial, watch));
  }

  get value(): T {
    return this.#actor.snapshot.context.value;
  }
}

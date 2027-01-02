import type { ReactiveController, ReactiveControllerHost } from 'lit';

interface Logic<TSnapshot, TEvent> {
  readonly initialState: TSnapshot;
  transition(snapshot: TSnapshot, event: TEvent): [TSnapshot, unknown[]];
}

/** Runs a compact state machine for an element. It has no effects, so the element has them. */
export class FsmController<TSnapshot, TEvent> implements ReactiveController {
  readonly #host: ReactiveControllerHost;
  readonly #logic: Logic<TSnapshot, TEvent>;
  snapshot: TSnapshot;

  constructor(host: ReactiveControllerHost, logic: Logic<TSnapshot, TEvent>) {
    this.#host = host;
    this.#logic = logic;
    this.snapshot = logic.initialState;
    host.addController(this);
  }

  hostConnected(): void {}

  send(event: TEvent): void {
    const [next] = this.#logic.transition(this.snapshot, event);
    if (next !== this.snapshot) {
      this.snapshot = next;
      this.#host.requestUpdate();
    }
  }
}

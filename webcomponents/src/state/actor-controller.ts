/**
 * A Lit reactive controller that runs an XState v5 actor for its host element.
 *
 * Generic on purpose: it depends on `lit` and `xstate` only, so any LitElement can use it by
 * composition, `new ActorController(this, machine, options)`, without a base class or mixin.
 *
 * Lifecycle:
 * - The first `hostConnected` creates the actor, with `options.input()` as its input, and
 *   starts it.
 * - `hostDisconnected` unsubscribes, keeps the actor's persisted snapshot and stops it. An
 *   invoked promise stops with it: its abort signal fires and its result is ignored.
 * - The next `hostConnected` (the element moved in the DOM) restores the actor from that
 *   snapshot, so the state survives the move, and the host renders again. A promise that was in
 *   flight is started again with the same input, so invoked requests should be safe to repeat. A
 *   delayed transition (`after`) is lost.
 * - Events sent while the host is disconnected (or before it first connects) are queued and
 *   delivered, in order, once the actor runs.
 *
 * Rendering: the host re-renders only when the selected value changes (`Object.is` unless a
 * `compare` function is given). Without a selector the whole snapshot is selected.
 *
 * Events out: machine `emit` actions whose type is mapped in `options.events` are dispatched on
 * the host as `CustomEvent`s (see {@link toCustomEvent}).
 *
 * Effects: what the element does with its rendered nodes for an emitted event, such as moving the
 * focus, is a function in `options.effects`. It runs once, after the first render that began after
 * the event. An emitted event always leads to a render, also when the selected value stays the
 * same. Effects of one actor run in the order of their events, and those of several actors in the
 * order in which the host made their controllers. They run before the host's own `firstUpdated()`
 * and `updated()`. When the host leaves the page, the effects that still wait are dropped.
 *
 * Errors: an error in an effect is logged, and the next one runs. An error in the machine stops
 * the actor. It is logged too, and the host shows the last state.
 */
import type { ReactiveController, ReactiveControllerHost } from 'lit';
import {
  createActor,
  type Actor,
  type AnyStateMachine,
  type EmittedFrom,
  type EventFromLogic,
  type InputFrom,
  type Snapshot,
  type SnapshotFrom,
  type Subscription,
} from 'xstate';
import { restoreActor } from 'xstate/persist';
import { logError, runSafely } from './log-error';

/**
 * The emitted event types of a machine, mapped to the DOM event names to dispatch. (It is `{}`
 * for a machine that emits nothing.)
 */
export type EmittedEventNames<TMachine extends AnyStateMachine> = Partial<
  Record<EmittedFrom<TMachine>['type'], string>
>;

/** What the host does in the page for emitted events, by their type. */
export type EmittedEffects<TMachine extends AnyStateMachine> = {
  readonly [TType in EmittedFrom<TMachine>['type']]?: (
    emitted: Extract<EmittedFrom<TMachine>, { type: TType }>,
  ) => void;
};

export interface ActorControllerOptions<TMachine extends AnyStateMachine, TSelected> {
  /** The actor's input, read from the host when the actor is first created. */
  input?: () => InputFrom<TMachine>;
  /** Picks what the host renders from the snapshot; the host updates when it changes. */
  selector?: (snapshot: SnapshotFrom<TMachine>) => TSelected;
  /** Whether two selected values are the same; defaults to `Object.is`. */
  compare?: (previous: TSelected, next: TSelected) => boolean;
  /** Emitted events to dispatch on the host, by emitted type. */
  events?: EmittedEventNames<TMachine>;
  /** Options of the dispatched events; defaults to bubbling and composed. */
  eventInit?: Omit<CustomEventInit, 'detail'>;
  /** What to do with the rendered nodes for emitted events: each once, after the next render. */
  effects?: EmittedEffects<TMachine>;
}

const DEFAULT_EVENT_INIT: Omit<CustomEventInit, 'detail'> = { bubbles: true, composed: true };

/**
 * A DOM event for an emitted machine event: the emitted event without its `type` becomes the
 * `detail`.
 */
export function toCustomEvent<TEmitted extends { type: string }>(
  name: string,
  emitted: TEmitted,
  init: Omit<CustomEventInit, 'detail'> = DEFAULT_EVENT_INIT,
): CustomEvent<Omit<TEmitted, 'type'>> {
  const { type: _type, ...detail } = emitted;
  return new CustomEvent(name, { ...init, detail });
}

export class ActorController<
  TMachine extends AnyStateMachine,
  TSelected = SnapshotFrom<TMachine>,
> implements ReactiveController {
  readonly #host: ReactiveControllerHost & EventTarget;
  readonly #machine: TMachine;
  readonly #options: ActorControllerOptions<TMachine, TSelected>;
  readonly #select: (snapshot: SnapshotFrom<TMachine>) => TSelected;
  readonly #compare: (previous: TSelected, next: TSelected) => boolean;
  readonly #queue: EventFromLogic<TMachine>[] = [];
  /** Effects that wait for a render, and those whose render is going on. */
  readonly #waiting: (() => void)[] = [];
  readonly #due: (() => void)[] = [];
  #actor: Actor<TMachine> | undefined;
  #connected = false;
  /** The actor that stops as soon as it is through with an event. */
  #stopping: Actor<TMachine> | undefined;
  #subscriptions: Subscription[] = [];
  /** For the DOM events, which are dispatched until the actor has stopped. */
  #events: Subscription | undefined;
  /** The selected value has changed since the host began to render. */
  #changed = false;
  #persisted: Snapshot<unknown> | undefined;
  #snapshot: SnapshotFrom<TMachine> | undefined;
  #selected: { value: TSelected } | undefined;

  constructor(
    host: ReactiveControllerHost & EventTarget,
    machine: TMachine,
    options: ActorControllerOptions<TMachine, TSelected> = {},
  ) {
    this.#host = host;
    this.#machine = machine;
    this.#options = options;
    this.#select =
      options.selector ??
      // Without a selector, TSelected is the snapshot type (the class default)
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion, typescript/no-unnecessary-type-assertion
      ((snapshot) => snapshot as unknown as TSelected);
    this.#compare = options.compare ?? Object.is;
    host.addController(this);
  }

  /** The running actor; undefined before the first connect and while disconnected. */
  get actorRef(): Actor<TMachine> | undefined {
    return this.#actor;
  }

  /** The latest snapshot; while disconnected, the one the actor had when it stopped. */
  get snapshot(): SnapshotFrom<TMachine> {
    const { latest } = this;
    if (latest === undefined) {
      throw new Error('ActorController: the host has not been connected yet');
    }
    return latest;
  }

  /** The latest snapshot; undefined before the first connect. */
  get latest(): SnapshotFrom<TMachine> | undefined {
    // A listener for a DOM event is called before the subscription of this controller
    return this.#actor?.getSnapshot() ?? this.#snapshot;
  }

  /** The selected value the host last rendered for (see `selector` and `compare`). */
  get selected(): TSelected {
    if (this.#selected === undefined) {
      throw new Error('ActorController: the host has not been connected yet');
    }
    return this.#selected.value;
  }

  /** Sends an event to the actor, or queues it until the host is connected. */
  send(event: EventFromLogic<TMachine>): void {
    if (this.#actor === undefined) {
      this.#queue.push(event);
      return;
    }
    this.#actor.send(event as never);
  }

  hostConnected(): void {
    // Another controller may have taken the host out of the page again
    this.#connected = !('isConnected' in this.#host) || this.#host.isConnected === true;
    if (!this.#connected) {
      return;
    }
    if (this.#actor !== undefined || this.#stopping !== undefined) {
      return;
    }
    const persisted = this.#persisted;
    const failedBefore = persisted?.status === 'error';
    // Input only matters for a new actor; a restored one keeps its context
    const actor =
      persisted === undefined
        ? createActor(this.#machine, { input: this.#options.input?.() } as never)
        : restoreActor(this.#machine, persisted as never);
    this.#persisted = undefined;
    this.#actor = actor;
    this.#subscriptions = [
      actor.subscribe({
        next: (snapshot) => {
          this.#update(snapshot);
        },
        // A machine that fails stops in an error snapshot; render that one
        error: (error) => {
          if (!failedBefore) {
            logError(`The machine of ${this.#name} stopped.`, error);
          }
          this.#update(actor.getSnapshot());
        },
      }),
    ];
    // Before the DOM events, because a listener may take the host out of the page, and then the
    // effect is dropped
    const effects = this.#options.effects;
    if (effects !== undefined) {
      // Each function takes the event of its own type, which is the key it is found by
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      const lookup = effects as Readonly<
        Record<string, ((emitted: { type: string }) => void) | undefined>
      >;
      this.#subscriptions.push(
        actor.on('*', (emitted: { type: string }) => {
          const effect = lookup[emitted.type];
          if (effect !== undefined) {
            this.#waiting.push(() => {
              effect(emitted);
            });
            this.#host.requestUpdate();
          }
        }),
      );
    }
    const names = this.#options.events;
    if (names !== undefined) {
      const lookup: Readonly<Record<string, string | undefined>> = names;
      const init = this.#options.eventInit ?? DEFAULT_EVENT_INIT;
      this.#events = actor.on('*', (emitted: { type: string }) => {
        const name = lookup[emitted.type];
        if (name !== undefined) {
          this.#host.dispatchEvent(toCustomEvent(name, emitted, init));
        }
      });
    }
    actor.start();
    if (this.#actor !== actor) {
      // An action at the start of the machine took the host out of the page
      return;
    }
    this.#update(actor.getSnapshot());
    if (persisted !== undefined) {
      // A move changes what only the browser knows, such as an open modal dialog
      this.#host.requestUpdate();
    }
    // One by one: the first event may take the host out of the page, and the rest waits then
    while (this.#actor === actor && this.#queue.length > 0) {
      actor.send(this.#queue.shift()!);
    }
  }

  hostDisconnected(): void {
    this.#connected = false;
    const actor = this.#actor;
    if (actor === undefined) {
      return;
    }
    for (const subscription of this.#subscriptions.splice(0)) {
      subscription.unsubscribe();
    }
    this.#waiting.length = 0;
    this.#due.length = 0;
    this.#actor = undefined;
    this.#persist(actor);
    this.#stop(actor);
  }

  /**
   * Stops the actor. When an action of the machine took the host out of the page, the machine has
   * its new state only after that action. The actor stops then, and only then can it be restored.
   */
  #stop(actor: Actor<TMachine>): void {
    let subscription: Subscription | undefined;
    const events = this.#events;
    const { status }: Snapshot<unknown> = actor.getSnapshot();
    const stopped = (): void => {
      subscription?.unsubscribe();
      events?.unsubscribe();
      if (this.#stopping === actor) {
        this.#stopping = undefined;
        if (this.#connected) {
          this.hostConnected();
        }
      }
    };
    this.#stopping = actor;
    subscription = actor.subscribe({
      next: (snapshot) => {
        this.#snapshot = snapshot;
        this.#persist(actor);
      },
      error: (error) => {
        if (status !== 'error') {
          logError(`The machine of ${this.#name} stopped.`, error);
          this.#snapshot = actor.getSnapshot();
          this.#persist(actor);
        }
        stopped();
      },
      complete: stopped,
    });
    actor.stop();
  }

  #persist(actor: Actor<TMachine>): void {
    try {
      this.#persisted = actor.getPersistedSnapshot();
    } catch (error) {
      this.#persisted = undefined;
      logError(`The state of ${this.#name} can't be kept, and it starts again.`, error);
    }
  }

  hostUpdate(): void {
    this.#due.push(...this.#waiting.splice(0));
    this.#changed = false;
  }

  hostUpdated(): void {
    // One by one: an effect may take the host out of the page, which drops the rest
    for (let effect = this.#due.shift(); effect !== undefined; effect = this.#due.shift()) {
      runSafely(`An effect of ${this.#name} failed.`, effect);
    }
    if (this.#changed || this.#waiting.length > 0) {
      // An event came during the render, when Lit ignores a request for an update
      this.#host.requestUpdate();
    }
  }

  get #name(): string {
    return this.#host instanceof Element ? `<${this.#host.localName}>` : 'a component';
  }

  #update(snapshot: SnapshotFrom<TMachine>): void {
    this.#snapshot = snapshot;
    const next = this.#select(snapshot);
    if (this.#selected !== undefined && this.#compare(this.#selected.value, next)) {
      return;
    }
    this.#selected = { value: next };
    this.#changed = true;
    this.#host.requestUpdate();
  }
}

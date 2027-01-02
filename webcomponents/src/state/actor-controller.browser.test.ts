import { html, LitElement, type PropertyValues, type TemplateResult } from 'lit';
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vite-plus/test';
import {
  Actor,
  createAsyncLogic,
  setup,
  types,
  type EventFromLogic,
  type SnapshotFrom,
  type Subscription,
} from 'xstate';
import { eventsOf } from './schemas';
import { ActorController, toCustomEvent, type ActorControllerOptions } from './actor-controller';

/** A counter that can also load a label through an invoked promise. */
type CounterEvent =
  | { type: 'increment' }
  | { type: 'rename'; label: string }
  | { type: 'reset'; start: number }
  | { type: 'load' }
  | { type: 'whisper' };

const counterMachine = setup({
  schemas: {
    context: types<{ count: number; label: string }>(),
    events: eventsOf<CounterEvent>(),
    input: types<{ start: number }>(),
    emitted: { counted: types<{ count: number }>(), whispered: types<{}>() },
  },
  actors: {
    fetchLabel: createAsyncLogic<string, { id: string }>({ run: () => Promise.resolve('default') }),
  },
}).createMachine({
  context: ({ input }) => ({ count: input.start, label: '' }),
  initial: 'idle',
  states: {
    idle: {
      on: {
        increment: ({ context }, enq) => {
          const count = context.count + 1;
          enq.emit({ type: 'counted', count });
          return { context: { count } };
        },
        rename: ({ event }) => ({ context: { label: event.label } }),
        reset: ({ event }) => ({ context: { count: event.start } }),
        whisper: (_, enq) => {
          enq.emit({ type: 'whispered' });
        },
        load: { target: 'loading' },
      },
    },
    loading: {
      invoke: {
        src: 'fetchLabel',
        input: ({ context }) => ({ id: `label-${context.count}` }),
        onDone: ({ output }) => ({ target: 'idle', context: { label: output } }),
      },
    },
  },
});

type CounterMachine = typeof counterMachine;

let tags = 0;
const elements: HTMLElement[] = [];

/** A plain LitElement (no uPortal base class) that composes the controller. */
abstract class CounterHost<TSelected> extends LitElement {
  static override properties = { start: { type: Number } };
  declare start: number;
  renders = 0;
  abstract readonly counter: ActorController<CounterMachine, TSelected>;

  constructor() {
    super();
    this.start = 0;
  }

  override render(): TemplateResult {
    this.renders += 1;
    const { context, value } = this.counter.snapshot;
    return html`<output>${value} ${context.count} ${context.label}</output>`;
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    // Properties in: a later change reaches the machine as an event
    if (this.hasUpdated && changed.has('start')) {
      this.counter.send({ type: 'reset', start: this.start });
    }
  }
}

function define<TSelected>(
  machine: CounterMachine,
  options: Omit<ActorControllerOptions<CounterMachine, TSelected>, 'input'> = {},
): () => CounterHost<TSelected> {
  tags += 1;
  const tag = `test-counter-host-${tags}`;
  class Host extends CounterHost<TSelected> {
    readonly counter = new ActorController(this, machine, {
      ...options,
      input: () => ({ start: this.start }),
    });
  }
  customElements.define(tag, Host);
  return () => {
    const element = document.createElement(tag);
    if (!(element instanceof Host)) {
      throw new TypeError(`${tag} is not a counter host`);
    }
    elements.push(element);
    return element;
  };
}

async function attach<T extends LitElement>(element: T, parent: HTMLElement = document.body) {
  parent.append(element);
  await element.updateComplete;
  return element;
}

function text(element: HTMLElement): string {
  return element.shadowRoot?.querySelector('output')?.textContent?.trim() ?? '';
}

/** A promise the test settles, for invoked actors. */
function deferred<T>() {
  let settle: ((value: T) => void) | undefined;
  const promise = new Promise<T>((resolve) => {
    settle = resolve;
  });
  return { promise, resolve: (value: T) => settle?.(value) };
}

afterEach(() => {
  for (const element of elements.splice(0)) {
    element.remove();
  }
  vi.restoreAllMocks();
});

describe('ActorController lifecycle', () => {
  it('creates and starts the actor on the first connect, with input from host properties', async () => {
    const create = define(counterMachine);
    const element = create();
    element.start = 5;

    expect(element.counter.actorRef).toBeUndefined();
    expect(element.counter.latest).toBeUndefined();
    expect(() => element.counter.snapshot).toThrow('has not been connected yet');
    expect(() => element.counter.selected).toThrow('has not been connected yet');

    await attach(element);

    expect(element.counter.actorRef?.getSnapshot().status).toBe('active');
    expect(element.counter.snapshot.context.count).toBe(5);
    expect(text(element)).toBe('idle 5');
    // The actor's first snapshot joins the element's first update: one render
    expect(element.renders).toBe(1);
  });

  it('keeps its state when the element moves, and restores it on reconnect', async () => {
    const element = await attach(define(counterMachine)());
    element.counter.send({ type: 'increment' });
    element.counter.send({ type: 'increment' });
    const first = element.counter.actorRef;

    const other = document.createElement('section');
    document.body.append(other);
    elements.push(other);
    element.remove();

    expect(element.counter.actorRef).toBeUndefined();
    expect(first?.getSnapshot().status).toBe('stopped');
    // The last snapshot stays readable while disconnected
    expect(element.counter.snapshot.context.count).toBe(2);

    await attach(element, other);

    expect(element.counter.actorRef).not.toBe(first);
    expect(element.counter.snapshot.context.count).toBe(2);
    element.counter.send({ type: 'increment' });
    await element.updateComplete;
    expect(text(element)).toBe('idle 3');
  });

  it('takes input only at the first connect; later property changes arrive as events', async () => {
    const element = define(counterMachine)();
    element.start = 10;
    await attach(element);
    element.remove();
    element.start = 20;
    await attach(element);

    // The restored actor kept its context; the willUpdate pattern sent the change as an event
    expect(element.counter.snapshot.context.count).toBe(20);
    element.start = 30;
    await element.updateComplete;
    expect(text(element)).toBe('idle 30');
  });

  it('queues events sent before the first connect or while disconnected', async () => {
    const element = define(counterMachine)();
    element.counter.send({ type: 'increment' });
    await attach(element);
    expect(element.counter.snapshot.context.count).toBe(1);

    element.remove();
    element.counter.send({ type: 'increment' });
    element.counter.send({ type: 'rename', label: 'queued' });
    await attach(element);

    expect(text(element)).toBe('idle 2 queued');
  });

  it('stops updating the host after disconnect and leaks no subscriptions', async () => {
    const subscriptions: ReturnType<typeof vi.fn>[] = [];
    for (const method of ['subscribe', 'on'] as const) {
      const original = Actor.prototype[method];
      vi.spyOn(Actor.prototype, method).mockImplementation(function (
        this: Actor<CounterMachine>,
        ...args: unknown[]
      ): Subscription {
        const subscription = (original as (...a: unknown[]) => Subscription).apply(this, args);
        const unsubscribe = vi.fn(() => {
          subscription.unsubscribe();
        });
        subscriptions.push(unsubscribe);
        return { unsubscribe };
      });
    }
    const element = await attach(define(counterMachine, { events: { counted: 'counted' } })());
    const actor = element.counter.actorRef;
    const listener = vi.fn();
    document.addEventListener('counted', listener);
    const update = vi.spyOn(element, 'requestUpdate');

    element.remove();

    expect(subscriptions.length).toBeGreaterThanOrEqual(2);
    for (const unsubscribe of subscriptions) {
      expect(unsubscribe).toHaveBeenCalledOnce();
    }
    actor?.send({ type: 'increment' });
    expect(update).not.toHaveBeenCalled();
    expect(listener).not.toHaveBeenCalled();
    document.removeEventListener('counted', listener);
  });

  it('ignores a second connect or disconnect', async () => {
    const element = await attach(define(counterMachine)());
    const actor = element.counter.actorRef;

    element.counter.hostConnected();
    expect(element.counter.actorRef).toBe(actor);

    element.remove();
    element.counter.hostDisconnected();
    expect(element.counter.actorRef).toBeUndefined();
  });
});

describe('ActorController and invoked promises', () => {
  it('aborts an in-flight promise when the element moves, and starts it again after', async () => {
    const calls: { input: { id: string }; signal: AbortSignal; answer: (v: string) => void }[] = [];
    const machine = counterMachine.provide({
      actors: {
        fetchLabel: createAsyncLogic<string, { id: string }>({
          run: ({ input, signal }) => {
            const { promise, resolve } = deferred<string>();
            calls.push({ input, signal, answer: resolve });
            return promise;
          },
        }),
      },
    });
    const element = await attach(define(machine)());
    element.counter.send({ type: 'load' });
    expect(calls).toHaveLength(1);

    element.remove();
    expect(calls[0]?.signal.aborted).toBe(true);
    const update = vi.spyOn(element, 'requestUpdate');
    calls[0]?.answer('stale');
    await Promise.resolve();
    expect(update).not.toHaveBeenCalled();

    await attach(element);
    // Restored in "loading", the invoked promise runs again with the same input
    expect(element.counter.snapshot.value).toBe('loading');
    expect(calls).toHaveLength(2);
    expect(calls[1]?.input).toEqual({ id: 'label-0' });

    calls[1]?.answer('fresh');
    await vi.waitFor(() => {
      expect(text(element)).toBe('idle 0 fresh');
    });
  });
});

describe('ActorController rendering', () => {
  it('re-renders only when the selected value changes', async () => {
    const element = await attach(
      define(counterMachine, { selector: (snapshot) => snapshot.context.count })(),
    );
    const renders = element.renders;

    element.counter.send({ type: 'rename', label: 'quiet' });
    await element.updateComplete;
    expect(element.renders).toBe(renders);
    expect(element.counter.selected).toBe(0);

    element.counter.send({ type: 'increment' });
    await element.updateComplete;
    expect(element.renders).toBe(renders + 1);
    expect(element.counter.selected).toBe(1);
  });

  it('compares selected values with the given comparator', async () => {
    const element = await attach(
      define(counterMachine, {
        selector: (snapshot) => ({ count: snapshot.context.count }),
        compare: (previous, next) => previous.count === next.count,
      })(),
    );
    const renders = element.renders;
    const selected = element.counter.selected;

    element.counter.send({ type: 'rename', label: 'quiet' });
    await element.updateComplete;
    expect(element.renders).toBe(renders);
    expect(element.counter.selected).toBe(selected);
  });

  it('renders the error snapshot when the machine fails', async () => {
    const failing = counterMachine.provide({
      actors: {
        fetchLabel: createAsyncLogic<string, { id: string }>({
          run: () => Promise.reject(new Error('down')),
        }),
      },
    });
    const element = await attach(define(failing)());

    element.counter.send({ type: 'load' });

    await vi.waitFor(() => {
      expect(element.counter.snapshot.status).toBe('error');
    });
  });
});

describe('ActorController events out', () => {
  it('dispatches mapped emitted events as bubbling, composed CustomEvents', async () => {
    const element = await attach(define(counterMachine, { events: { counted: 'counted' } })());
    const received: CustomEvent[] = [];
    const listener = (event: Event) => {
      if (event instanceof CustomEvent) {
        received.push(event);
      }
    };
    document.addEventListener('counted', listener);
    document.addEventListener('whispered', listener);

    element.counter.send({ type: 'increment' });
    element.counter.send({ type: 'whisper' });

    expect(received).toHaveLength(1);
    expect(received[0]?.detail).toEqual({ count: 1 });
    expect(received[0]?.bubbles).toBe(true);
    expect(received[0]?.composed).toBe(true);
    expect(received[0]?.target).toBe(element);
    document.removeEventListener('counted', listener);
    document.removeEventListener('whispered', listener);
  });

  it('uses the given event options', async () => {
    const element = await attach(
      define(counterMachine, {
        events: { counted: 'counted' },
        eventInit: { bubbles: false },
      })(),
    );
    const onDocument = vi.fn();
    const onElement = vi.fn();
    document.addEventListener('counted', onDocument);
    element.addEventListener('counted', onElement);

    element.counter.send({ type: 'increment' });

    expect(onElement).toHaveBeenCalledOnce();
    expect(onDocument).not.toHaveBeenCalled();
    document.removeEventListener('counted', onDocument);
  });

  it('turns an emitted event into a CustomEvent without its type', () => {
    const event = toCustomEvent('up-thing-done', { type: 'thing.done', id: 'a' });

    expect(event.type).toBe('up-thing-done');
    expect(event.detail).toEqual({ id: 'a' });
    expect(event.bubbles && event.composed).toBe(true);
  });
});

describe('ActorController effects', () => {
  it('runs an effect once, after the render of the state it belongs to', async () => {
    const seen: string[] = [];
    const create = define(counterMachine, {
      effects: {
        counted: ({ count }) => {
          seen.push(`${count}: ${text(element)}`);
        },
      },
    });
    const element = create();
    await attach(element);

    element.counter.send({ type: 'increment' });
    element.counter.send({ type: 'whisper' });
    expect(seen).toEqual([]);
    await element.updateComplete;
    expect(seen).toEqual(['1: idle 1']);

    element.requestUpdate();
    await element.updateComplete;
    expect(seen).toHaveLength(1);
  });

  it('runs every effect in order, also when the rendered value stays the same', async () => {
    const effect = vi.fn();
    const element = await attach(
      define(counterMachine, {
        selector: (snapshot) => snapshot.context.label,
        effects: {
          counted: ({ count }) => {
            effect(count);
          },
          whispered: () => {
            effect('whisper');
          },
        },
      })(),
    );

    element.counter.send({ type: 'increment' });
    element.counter.send({ type: 'whisper' });
    element.counter.send({ type: 'increment' });
    await element.updateComplete;

    expect(effect.mock.calls).toEqual([[1], ['whisper'], [2]]);
  });

  it('dispatches the DOM event of an emitted event before its effect', async () => {
    const order: string[] = [];
    const element = await attach(
      define(counterMachine, {
        events: { counted: 'counted' },
        effects: {
          counted: () => {
            order.push('effect');
          },
        },
      })(),
    );
    element.addEventListener('counted', () => {
      order.push('event');
    });

    element.counter.send({ type: 'increment' });
    await element.updateComplete;

    expect(order).toEqual(['event', 'effect']);
  });

  it('does not run an effect again after a move', async () => {
    const effect = vi.fn();
    const element = await attach(
      define(counterMachine, {
        effects: {
          counted: ({ count }) => {
            effect(count);
          },
        },
      })(),
    );
    element.counter.send({ type: 'increment' });
    await element.updateComplete;

    element.remove();
    await attach(element);

    expect(effect).toHaveBeenCalledOnce();
  });

  it('runs the effect of an event that comes during a render, after another render', async () => {
    const effect = vi.fn();
    const create = define(counterMachine, { effects: { counted: effect } });
    const element = await attach(create());
    let fire = true;
    element.addController({
      hostUpdate: () => {
        if (fire) {
          fire = false;
          element.counter.send({ type: 'increment' });
        }
      },
    });
    element.requestUpdate();
    await element.updateComplete;
    await element.updateComplete;
    expect(effect).toHaveBeenCalledOnce();
    expect(text(element)).toBe('idle 1');
  });

  it('runs the effect of an event from the start of the machine', async () => {
    const effect = vi.fn();
    const machine = setup({ schemas: { emitted: { hello: types<{}>() } } }).createMachine({
      entry: (_, enq) => {
        enq.emit({ type: 'hello' });
      },
    });
    class Greeting extends LitElement {
      readonly machine = new ActorController(this, machine, { effects: { hello: effect } });
    }
    tags += 1;
    customElements.define(`test-greeting-${tags}`, Greeting);
    elements.push(await attach(new Greeting()));
    expect(effect).toHaveBeenCalledOnce();
  });

  it('runs the effects of a render that failed after the next one', async () => {
    const effect = vi.fn();
    const element = await attach(
      define(counterMachine, {
        effects: {
          counted: ({ count }) => {
            effect(count);
          },
        },
      })(),
    );
    element.counter.send({ type: 'increment' });
    // Lit calls this before a render, and nothing after a render that failed
    element.counter.hostUpdate();
    element.counter.send({ type: 'increment' });
    await element.updateComplete;
    expect(effect.mock.calls).toEqual([[1], [2]]);
  });

  it('drops an effect that still waits when the element leaves the page', async () => {
    const effect = vi.fn();
    const element = await attach(define(counterMachine, { effects: { counted: effect } })());

    element.counter.send({ type: 'increment' });
    element.remove();
    await element.updateComplete;
    await attach(element);

    expect(effect).not.toHaveBeenCalled();
    expect(text(element)).toBe('idle 1');
  });

  it('drops the effects after one that takes the element out of the page', async () => {
    const second = vi.fn();
    const element = await attach(
      define(counterMachine, {
        effects: {
          counted: () => {
            element.remove();
          },
          whispered: second,
        },
      })(),
    );

    element.counter.send({ type: 'increment' });
    element.counter.send({ type: 'whisper' });
    await element.updateComplete;
    await attach(element);

    expect(second).not.toHaveBeenCalled();
  });

  it('waits for a render that began after the event, and keeps the order of the actors', async () => {
    const seen: string[] = [];
    class Two extends LitElement {
      readonly first: ActorController<CounterMachine> = new ActorController(this, counterMachine, {
        input: () => ({ start: 0 }),
        effects: {
          counted: ({ count }) => {
            seen.push(`first ${count}: ${text(this)}`);
            if (count === 1) {
              // After the render, and before the second actor's turn
              this.second.send({ type: 'increment' });
            }
          },
        },
      });
      readonly second: ActorController<CounterMachine> = new ActorController(this, counterMachine, {
        input: () => ({ start: 0 }),
        effects: {
          counted: ({ count }) => {
            seen.push(`second ${count}: ${text(this)}`);
          },
        },
      });
      override render(): TemplateResult {
        const counts = [this.first, this.second].map((c) => c.snapshot.context.count);
        return html`<output>${counts.join(' ')}</output>`;
      }
    }
    tags += 1;
    customElements.define(`test-two-actors-${tags}`, Two);
    const element = await attach(new Two());
    elements.push(element);

    element.first.send({ type: 'increment' });
    await element.updateComplete;
    await element.updateComplete;
    expect(seen).toEqual(['first 1: 1 0', 'second 1: 1 1']);

    seen.length = 0;
    element.second.send({ type: 'increment' });
    element.first.send({ type: 'increment' });
    await element.updateComplete;
    expect(seen).toEqual(['first 2: 2 2', 'second 2: 2 2']);
  });
});

describe('ActorController when something takes the element out of the page', () => {
  it('drops the effect of an event whose DOM event does it', async () => {
    const effect = vi.fn();
    const element = await attach(
      define(counterMachine, {
        events: { counted: 'counted' },
        effects: { counted: effect },
      })(),
    );
    element.addEventListener('counted', () => {
      element.remove();
    });
    element.counter.send({ type: 'increment' });
    await element.updateComplete;
    await attach(element);
    expect(effect).not.toHaveBeenCalled();
    expect(element.counter.snapshot.context.count).toBe(1);
  });

  it('delivers the rest of the queue after it is back', async () => {
    const element = define(counterMachine, { events: { counted: 'counted' } })();
    element.addEventListener(
      'counted',
      () => {
        element.remove();
      },
      { once: true },
    );
    element.counter.send({ type: 'rename', label: 'first' });
    element.counter.send({ type: 'increment' });
    element.counter.send({ type: 'rename', label: 'last' });
    element.counter.send({ type: 'increment' });
    await attach(element);
    expect(element.counter.snapshot.context).toEqual({ count: 1, label: 'first' });
    await attach(element);
    expect(element.counter.snapshot.context).toEqual({ count: 2, label: 'last' });
  });

  it.each(['removes', 'moves'] as const)(
    'keeps the new state when an action %s it',
    async (what) => {
      const other = document.createElement('section');
      document.body.append(other);
      elements.push(other);
      const machine = setup({
        schemas: { events: { go: types<{}>() } },
        actions: { leave: () => {} },
      }).createMachine({
        initial: 'before',
        states: {
          before: {
            on: {
              go: ({ actions }, enq) => {
                enq(actions.leave);
                return { target: 'after' };
              },
            },
          },
          after: {},
        },
      });
      class Leaving extends LitElement {
        readonly machine: ActorController<typeof machine> = new ActorController(
          this,
          machine.provide({
            actions: {
              leave: () => {
                if (what === 'moves') {
                  other.append(this);
                } else {
                  this.remove();
                }
              },
            },
          }),
        );
        override render(): TemplateResult {
          return html`<output>${this.machine.snapshot.value}</output>`;
        }
      }
      tags += 1;
      customElements.define(`test-leaving-${tags}`, Leaving);
      const element = await attach(new Leaving());
      elements.push(element);
      element.machine.send({ type: 'go' });
      expect(element.machine.snapshot.value).toBe('after');
      if (what === 'removes') {
        expect(element.machine.actorRef).toBeUndefined();
        await attach(element);
      }
      await element.updateComplete;
      expect(element.machine.actorRef?.getSnapshot().value).toBe('after');
      expect(element.machine.actorRef?.getSnapshot().status).toBe('active');
      expect(text(element)).toBe('after');
    },
  );

  it('renders again after a move, also when the selected value is the same', async () => {
    const element = await attach(
      define(counterMachine, { selector: (snapshot) => snapshot.context.count })(),
    );
    const renders = element.renders;
    element.remove();
    await attach(element);
    expect(element.renders).toBe(renders + 1);
  });

  it('starts again when the state cannot be kept, and says so', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const circle: { self?: unknown } = {};
    circle.self = circle;
    const machine = setup({
      schemas: { context: types<{ circle: object; count: number }>(), events: { go: types<{}>() } },
    }).createMachine({
      context: { circle, count: 0 },
      on: { go: ({ context }) => ({ context: { count: context.count + 1 } }) },
    });
    class Circular extends LitElement {
      readonly machine = new ActorController(this, machine);
      override render(): TemplateResult {
        return html`<output>${this.machine.snapshot.context.count}</output>`;
      }
    }
    tags += 1;
    customElements.define(`test-circular-${tags}`, Circular);
    const element = await attach(new Circular());
    elements.push(element);
    element.remove();
    await attach(element);
    element.machine.send({ type: 'go' });
    await element.updateComplete;
    expect(text(element)).toBe('1');
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining("can't be kept"),
      // Firefox has an error of its own for it
      expect.any(Error),
    );
  });
});

describe('ActorController when an action moves the element in the middle of a transition', () => {
  const go = setup({
    schemas: { events: { go: types<{}>() }, emitted: { saved: types<{}>() } },
    actions: { move: () => {}, fail: () => {} },
  });

  /** An element whose `move` action takes it to another place. */
  async function movable(
    machine: ReturnType<typeof go.createMachine>,
    before?: (element: Movable) => void,
  ) {
    tags += 1;
    class Element extends Movable {
      readonly machine: ActorController<typeof machine> = new ActorController(
        this,
        machine.provide({
          actions: {
            move: () => {
              const place = document.createElement('section');
              document.body.append(place);
              elements.push(place);
              place.append(this);
            },
          },
        }),
        { events: { saved: 'saved' } },
      );
    }
    customElements.define(`test-movable-${tags}`, Element);
    const element = new Element();
    before?.(element);
    await attach(element);
    return element;
  }

  abstract class Movable extends LitElement {
    abstract readonly machine: ActorController<ReturnType<typeof go.createMachine>>;
    override render(): TemplateResult {
      return html`<output>${this.machine.snapshot.value}</output>`;
    }
  }

  it('logs an error that comes after it, and does not go back to the old state', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const element = await movable(
      go
        .extend({
          actions: {
            fail: () => {
              throw new Error('on purpose');
            },
          },
        })
        .createMachine({
          initial: 'before',
          states: {
            before: {
              on: {
                go: ({ actions }, enq) => {
                  enq(actions.move);
                  enq(actions.fail);
                  return { target: 'after' };
                },
              },
            },
            after: {},
          },
        }),
    );
    element.machine.send({ type: 'go' });
    await element.updateComplete;
    expect(element.machine.snapshot.status).toBe('error');
    expect(log).toHaveBeenCalledOnce();
  });

  it('dispatches the DOM events that come after it', async () => {
    const element = await movable(
      go.createMachine({
        on: {
          go: ({ actions }, enq) => {
            enq(actions.move);
            enq.emit({ type: 'saved' });
          },
        },
      }),
    );
    const saved = vi.fn();
    element.addEventListener('saved', saved);
    element.machine.send({ type: 'go' });
    expect(saved).toHaveBeenCalledOnce();
  });

  it('shows the state of the new actor when it happens at the start', async () => {
    const element = await movable(
      go.createMachine({
        initial: 'before',
        states: {
          before: {
            entry: ({ actions }, enq) => {
              enq(actions.move);
            },
            on: { go: { target: 'after' } },
          },
          after: {},
        },
      }),
      ({ machine }) => {
        machine.send({ type: 'go' });
      },
    );
    await element.updateComplete;
    expect(element.machine.snapshot.value).toBe('after');
    expect(element.machine.snapshot.status).toBe('active');
    expect(text(element)).toBe('after');
  });
});

describe('ActorController and other controllers', () => {
  it('runs for a host that is not an element', () => {
    const host = Object.assign(new EventTarget(), {
      addController: () => undefined,
      removeController: () => undefined,
      requestUpdate: vi.fn(),
      updateComplete: Promise.resolve(true),
    });
    const controller = new ActorController(host, counterMachine, {
      input: () => ({ start: 2 }),
    });
    controller.hostConnected();
    expect(controller.snapshot.context.count).toBe(2);
    controller.hostDisconnected();
  });

  it('does not start when another one took the element out of the page', async () => {
    const started = vi.fn();
    class Two extends LitElement {
      readonly first = {
        hostConnected: () => {
          this.remove();
        },
      };
      readonly second: ActorController<CounterMachine>;
      constructor() {
        super();
        this.addController(this.first);
        this.second = new ActorController(this, counterMachine, {
          input: () => {
            started();
            return { start: 0 };
          },
        });
      }
      override render(): TemplateResult {
        return html``;
      }
    }
    tags += 1;
    customElements.define(`test-removed-${tags}`, Two);
    const element = new Two();
    document.body.append(element);
    expect(started).not.toHaveBeenCalled();
    expect(element.second.actorRef).toBeUndefined();
  });

  it('renders a state that changes during a render', async () => {
    const element = await attach(define(counterMachine)());
    const render = element.render.bind(element);
    let once = true;
    vi.spyOn(element, 'render').mockImplementation(() => {
      const shown = render();
      if (once) {
        once = false;
        element.counter.send({ type: 'rename', label: 'late' });
      }
      return shown;
    });
    element.requestUpdate();
    await element.updateComplete;
    await element.updateComplete;
    expect(text(element)).toBe('idle 0 late');
  });
});

describe('ActorController types', () => {
  it('infers the snapshot, the selected value and the events from the machine', () => {
    const element = define(counterMachine, {
      selector: (snapshot) => snapshot.context.label,
    })();

    // Type-level only: the element is not connected, so the getters would throw
    expectTypeOf<typeof element.counter.snapshot>().toEqualTypeOf<SnapshotFrom<CounterMachine>>();
    expectTypeOf<typeof element.counter.selected>().toEqualTypeOf<string>();
    expectTypeOf<Parameters<typeof element.counter.send>[0]>().toEqualTypeOf<
      EventFromLogic<CounterMachine>
    >();

    // @ts-expect-error -- the machine defines no such event
    element.counter.send({ type: 'decrement' });
    // @ts-expect-error -- "rename" needs its label
    element.counter.send({ type: 'rename' });
    expect(element.counter.actorRef).toBeUndefined();
  });
});

import type { ReactiveControllerHost } from 'lit';
import { ActorController } from './actor-controller';
import { createResourceMachine, type Load } from './resource.machine';
import { sendCurrent } from './send-current';

/**
 * Data an element reads from the portal: the resource machine, run for the element. The element
 * calls {@link request} on every update with what it wants, and only a change sends a request.
 */
export class ResourceController<TRequest extends object, TData> {
  readonly #actor: ActorController<ReturnType<typeof createResourceMachine<TRequest, TData>>>;

  /** The last request, which the actor does not get while the element is out of the page. */
  #wanted: string | undefined;

  constructor(host: ReactiveControllerHost & EventTarget, load: Load<TRequest, TData>) {
    const logged: Load<TRequest, TData> = async (request, signal) => {
      try {
        return await load(request, signal);
      } catch (error) {
        if (!signal.aborted) {
          // The message on the page does not say why
          console.error(error);
        }
        throw error;
      }
    };
    this.#actor = new ActorController(host, createResourceMachine(logged));
  }

  request(request: TRequest): void {
    this.#wanted = JSON.stringify(request);
    sendCurrent(this.#actor, { type: 'load', request });
  }

  reload(): void {
    this.#actor.send({ type: 'reload' });
  }

  /** Makes a change here that the portal has saved. */
  change(apply: (data: TData | undefined) => TData): void {
    this.#actor.send({ type: 'change', apply });
  }

  /**
   * Whether the actor has the last request. Out of the page it does not get that one, and what it has
   * then is the answer to another one.
   */
  get #isCurrent(): boolean {
    return JSON.stringify(this.#actor.snapshot.context.request) === this.#wanted;
  }

  get data(): TData | undefined {
    return this.#isCurrent ? this.#actor.snapshot.context.data : undefined;
  }

  get isLoading(): boolean {
    return !this.#isCurrent || this.#actor.snapshot.matches('loading');
  }

  get problem() {
    return this.#isCurrent ? this.#actor.snapshot.context.problem : undefined;
  }
}

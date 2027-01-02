import type { LitElement, ReactiveController } from 'lit';
import { FsmController } from '../state/fsm-controller';
import { dropdownMachine, type DropdownEvent } from './dropdown.machine';

/**
 * A button that opens something below it: it closes on Escape, on a click elsewhere, and when the
 * focus moves on. The opened part has the id `menu` in the element's shadow root, and stays inside a
 * narrow window.
 */
export class Dropdown implements ReactiveController {
  readonly #host: LitElement;
  readonly #menu: FsmController<(typeof dropdownMachine)['initialState'], DropdownEvent>;
  #stop: (() => void) | undefined;

  constructor(host: LitElement) {
    this.#host = host;
    this.#menu = new FsmController(host, dropdownMachine);
    host.addController(this);
  }

  hostConnected(): void {
    this.#stop = this.#listen((event) => {
      const wasOpen = this.isOpen;
      this.#menu.send(event);
      if (event.type === 'escape' && wasOpen) {
        this.#host.renderRoot.querySelector<HTMLElement>('[aria-expanded]')?.focus();
      }
    });
  }

  hostDisconnected(): void {
    this.#stop?.();
  }

  get isOpen(): boolean {
    return this.#menu.snapshot.value === 'open';
  }

  readonly toggle = (): void => {
    this.#menu.send({ type: 'toggle' });
  };

  hostUpdated(): void {
    this.#keepInView();
  }

  readonly #listen = (send: (event: DropdownEvent) => void): (() => void) => {
    const listening = new AbortController();
    const { signal } = listening;
    document.addEventListener(
      'click',
      (event) => {
        if (!event.composedPath().includes(this.#host)) {
          send({ type: 'leave' });
        }
      },
      { signal },
    );
    document.addEventListener(
      'keydown',
      (event) => {
        // Also when the page has prevented the key's default, as the portal's header does
        if (event.key === 'Escape') {
          send({ type: 'escape' });
        }
      },
      { signal },
    );
    this.#host.addEventListener(
      'focusout',
      ({ relatedTarget }) => {
        // A click on plain text gives the focus to what is around the menu, such as <main tabindex="-1">
        if (
          relatedTarget instanceof Node &&
          !this.#host.contains(relatedTarget) &&
          !this.#isIn(relatedTarget)
        ) {
          send({ type: 'leave' });
        }
      },
      { signal },
    );
    window.addEventListener('resize', this.#keepInView, { signal });
    return () => {
      listening.abort();
    };
  };

  /** Moves the menu sideways when a part of it would be outside a narrow window. */
  readonly #keepInView = (): void => {
    // `renderRoot` is there after the first update
    const menu = this.#host.shadowRoot?.querySelector<HTMLElement>('#menu');
    if (menu) {
      menu.style.translate = 'none';
      const { left, right } = menu.getBoundingClientRect();
      const { clientWidth } = document.documentElement;
      const shift = left < 8 ? 8 - left : Math.min(0, clientWidth - 8 - right);
      menu.style.translate = `${shift}px`;
    }
  };

  /** Whether the host is somewhere in a node, shadow roots included. */
  #isIn(ancestor: Node): boolean {
    let root = this.#host.getRootNode();
    let inside = ancestor.contains(this.#host);
    while (!inside && root instanceof ShadowRoot) {
      inside = ancestor.contains(root.host);
      root = root.host.getRootNode();
    }
    return inside;
  }
}

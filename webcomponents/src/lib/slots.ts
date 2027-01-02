import type { LitElement } from 'lit';
import { WatchController } from '../state/watch-controller';

/** Tells which slots the page fills. It can do so later, also while a menu is open. */
export class Slots {
  readonly #names: WatchController<readonly string[]>;

  constructor(host: LitElement) {
    this.#names = new WatchController<readonly string[]>(host, [], (tell) => {
      const look = () => {
        tell([...host.children].map((child) => child.slot));
      };
      const observer = new MutationObserver(look);
      observer.observe(host, { childList: true, subtree: true, attributeFilter: ['slot'] });
      // They may have changed while the element was not on the page
      look();
      return () => {
        observer.disconnect();
      };
    });
  }

  has(name: string): boolean {
    return this.#names.value.includes(name);
  }
}

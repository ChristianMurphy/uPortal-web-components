import type { ReactiveControllerHost } from 'lit';

/**
 * Calls back when the host has rendered what a machine changes now, as to give the focus to
 * something that it only then shows. For the actions of a machine, which run before the host knows.
 */
export function afterUpdate(host: ReactiveControllerHost, callback: () => void): void {
  host.requestUpdate();
  void host.updateComplete.then(callback);
}

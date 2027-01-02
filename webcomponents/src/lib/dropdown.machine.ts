/**
 * The states of a button that opens something below it, as an XState machine.
 *
 * ```
 * closed   "toggle" opens it
 * open     "toggle", "leave" and "escape" close it
 * ```
 *
 * After Escape the focus goes back to the button. It listens to the page in both states, so that its
 * listeners come before those that a page adds later and that could stop the event.
 */
import { fromCallback, setup } from 'xstate';
import { guardEffects } from '../state/guard-effects';

export type DropdownEvent = { type: 'toggle' } | { type: 'leave' } | { type: 'escape' };

export interface DropdownEffects {
  /** Tells when the user goes elsewhere, until the function it returns is called. */
  readonly listen: (send: (event: DropdownEvent) => void) => () => void;
  readonly focusButton: () => void;
}

export function createDropdownMachine(effects: DropdownEffects) {
  const { listen, focusButton } = guardEffects(effects);
  return setup({
    // oxlint-disable-next-line typescript/no-unnecessary-type-assertion, typescript/no-unsafe-type-assertion -- XState reads the machine's types from it
    types: {} as { events: DropdownEvent },
    actors: { listen: fromCallback<DropdownEvent>(({ sendBack }) => listen(sendBack)) },
    actions: { focusButton },
  }).createMachine({
    id: 'dropdown',
    invoke: { src: 'listen' },
    initial: 'closed',
    states: {
      closed: { on: { toggle: 'open' } },
      open: {
        on: {
          toggle: 'closed',
          leave: 'closed',
          escape: { target: 'closed', actions: 'focusButton' },
        },
      },
    },
  });
}

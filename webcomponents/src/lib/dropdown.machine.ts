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
import { createCallbackLogic, setup } from 'xstate';
import { eventsOf } from '../state/schemas';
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
    schemas: { events: eventsOf<DropdownEvent>() },
    actors: {
      listen: createCallbackLogic<DropdownEvent>(({ sendBack }) => listen(sendBack)),
    },
  }).createMachine({
    id: 'dropdown',
    invoke: { src: 'listen' },
    initial: 'closed',
    states: {
      closed: { on: { toggle: { target: 'open' } } },
      open: {
        on: {
          toggle: { target: 'closed' },
          leave: { target: 'closed' },
          escape: (_, enq) => {
            enq(focusButton);
            return { target: 'closed' };
          },
        },
      },
    },
  });
}

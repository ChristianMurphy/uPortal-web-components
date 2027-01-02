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
import { setup } from 'xstate/fsm';
import { eventsOf } from '../state/schemas';

export type DropdownEvent = { type: 'toggle' } | { type: 'leave' } | { type: 'escape' };

export const dropdownMachine = setup({ schemas: { events: eventsOf<DropdownEvent>() } }).createFSM({
  id: 'dropdown',
  initial: 'closed',
  states: {
    closed: { on: { toggle: { target: 'open' } } },
    open: {
      on: {
        toggle: { target: 'closed' },
        leave: { target: 'closed' },
        escape: { target: 'closed' },
      },
    },
  },
});

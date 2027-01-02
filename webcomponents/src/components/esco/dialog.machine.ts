/**
 * The states of a button that opens a dialog over the page, as an XState machine.
 *
 * ```
 * closed   "show" opens the dialog, and then the focus goes into it
 * open     the page behind does not scroll; "hide" asks the browser to close the dialog
 * ```
 *
 * The browser also closes it on Escape, and tells it with "closed" either way.
 */
import { createCallbackLogic, setup } from 'xstate';
import { eventsOf } from '../../state/schemas';
import { guardEffects } from '../../state/guard-effects';

export type DialogEvent = { type: 'show' } | { type: 'hide' } | { type: 'closed' };

export interface DialogEffects {
  /** At once, as a script of the page expects after a click. */
  readonly open: () => void;
  readonly close: () => void;
  /** Keeps the page from scrolling, until the function it returns is called. */
  readonly holdPage: () => () => void;
}

export function createDialogMachine(effects: DialogEffects) {
  const { open, close, holdPage } = guardEffects(effects);
  return setup({
    schemas: { events: eventsOf<DialogEvent>(), emitted: eventsOf<{ type: 'opened' }>() },
    actors: { holdPage: createCallbackLogic<DialogEvent>(() => holdPage()) },
  }).createMachine({
    id: 'dialog',
    initial: 'closed',
    states: {
      closed: {
        on: {
          show: (_, enq) => {
            enq(open);
            enq.emit({ type: 'opened' });
            return { target: 'open' };
          },
        },
      },
      open: {
        invoke: { src: 'holdPage' },
        on: {
          hide: (_, enq) => {
            enq(close);
          },
          closed: { target: 'closed' },
        },
      },
    },
  });
}

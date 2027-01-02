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
import { emit, fromCallback, setup } from 'xstate';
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
    // oxlint-disable-next-line typescript/no-unnecessary-type-assertion, typescript/no-unsafe-type-assertion -- XState reads the machine's types from it
    types: {} as { events: DialogEvent; emitted: { type: 'opened' } },
    actors: { holdPage: fromCallback<DialogEvent>(() => holdPage()) },
    actions: { open, close },
  }).createMachine({
    id: 'dialog',
    initial: 'closed',
    states: {
      closed: { on: { show: { target: 'open', actions: ['open', emit({ type: 'opened' })] } } },
      open: {
        invoke: { src: 'holdPage' },
        on: { hide: { actions: 'close' }, closed: 'closed' },
      },
    },
  });
}

import { createActor } from 'xstate';
import { createDragMachine } from './drag.machine';

export interface DragOptions {
  readonly isEnabled: () => boolean;
  readonly onStart: () => void;
  readonly onMove: () => void;
  /** With whether the drag went along the reading direction; undefined when it was too short. */
  readonly onEnd: (forward: boolean | undefined) => void;
}

/** A drag shorter than this goes back. */
const SHORT = 30;
/** What needs the mouse for itself. */
const OWN_USE =
  'input, textarea, select, button, audio, video, iframe, [contenteditable], [draggable="true"]';

function swallow(event: Event): void {
  event.preventDefault();
  event.stopPropagation();
}

/**
 * Lets a mouse drag a list that scrolls sideways, until the function it returns is called. Fingers and
 * pens scroll it without this.
 */
export function dragToScroll(list: HTMLElement, options: DragOptions): () => void {
  const usesMouse = (event: Event) =>
    event
      .composedPath()
      .some((target) => target instanceof Element && target !== list && target.matches(OWN_USE));

  const actor = createActor(
    createDragMachine({
      followMouse: (send) => {
        const following = new AbortController();
        const { signal } = following;
        const end = ({ pointerId: id, clientX: x }: PointerEvent) => {
          send({ type: 'end', id, x });
        };
        // On the window: the mouse can leave the list before it has moved far enough for a drag
        window.addEventListener(
          'pointermove',
          (event) => {
            if ((event.buttons & 1) === 0) {
              // The release happened where the page could not see it, as in a menu of the browser
              end(event);
            } else {
              send({ type: 'move', id: event.pointerId, x: event.clientX });
            }
          },
          { signal },
        );
        window.addEventListener('pointerup', end, { signal });
        window.addEventListener('pointercancel', end, { signal });
        // The browser would drag a link or picture away itself
        for (const type of ['selectstart', 'dragstart']) {
          list.addEventListener(
            type,
            (event) => {
              event.preventDefault();
            },
            { signal },
          );
        }
        return () => {
          following.abort();
        };
      },
      grab: (id) => {
        try {
          list.setPointerCapture(id);
        } catch {
          // The pointer can be gone already. The window tells where it is anyway
        }
        list.style.cursor = 'grabbing';
        document.getSelection()?.removeAllRanges();
        return () => {
          list.style.cursor = '';
        };
      },
      swallowClick: (send) => {
        // The release is no click on the link under it. The click, if any, comes before the timer
        list.addEventListener('click', swallow, { capture: true });
        const timer = setTimeout(() => {
          send({ type: 'over' });
        });
        return () => {
          clearTimeout(timer);
          list.removeEventListener('click', swallow, { capture: true });
        };
      },
      start: options.onStart,
      move: (by) => {
        const scale = list.getBoundingClientRect().width / list.offsetWidth || 1;
        list.scrollLeft -= by / scale;
        options.onMove();
      },
      end: (moved) => {
        const isRightToLeft = getComputedStyle(list).direction === 'rtl';
        options.onEnd(Math.abs(moved) < SHORT ? undefined : moved < 0 !== isRightToLeft);
      },
    }),
  ).start();

  const onPress = (event: PointerEvent) => {
    if (
      event.pointerType === 'mouse' &&
      event.button === 0 &&
      // Opens a menu on macOS
      !event.ctrlKey &&
      options.isEnabled() &&
      !usesMouse(event)
    ) {
      actor.send({ type: 'press', id: event.pointerId, x: event.clientX });
    }
  };
  list.addEventListener('pointerdown', onPress);
  return () => {
    list.removeEventListener('pointerdown', onPress);
    actor.stop();
  };
}

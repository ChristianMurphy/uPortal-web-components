import type { ReactiveControllerHost } from 'lit';

/**
 * Calls back when an element's size changes, until the function it returns is called. The callback
 * runs in the next frame, because a change made while the browser reports sizes would make it report
 * an error.
 */
export function watchSize(element: Element, callback: () => void): () => void {
  let frame = 0;
  const observer = new ResizeObserver(() => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(callback);
  });
  observer.observe(element);
  return () => {
    observer.disconnect();
    cancelAnimationFrame(frame);
  };
}

/** The same while an element is connected, for one that has no state to keep of it. */
export function onResize(host: ReactiveControllerHost & Element, callback: () => void): void {
  let stop: (() => void) | undefined;
  host.addController({
    hostConnected: () => {
      stop = watchSize(host, callback);
    },
    hostDisconnected: () => {
      stop?.();
    },
  });
}

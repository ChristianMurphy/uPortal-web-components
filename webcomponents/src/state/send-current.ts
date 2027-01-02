import type { AnyStateMachine, EventFromLogic } from 'xstate';
import type { ActorController } from './actor-controller';

/**
 * Sends what an element sees in `willUpdate` or `updated`. An element can still render after it has
 * left the page, when its machine does not run. The event is dropped then, because the element renders
 * again when it comes back and sends what holds by that time.
 */
export function sendCurrent<TMachine extends AnyStateMachine, TSelected>(
  actor: ActorController<TMachine, TSelected>,
  event: EventFromLogic<TMachine>,
): void {
  if (actor.actorRef !== undefined) {
    actor.send(event);
  }
}

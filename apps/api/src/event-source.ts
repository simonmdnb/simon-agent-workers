import type { NewEvent } from '@mc/contract';

/**
 * A producer of domain events that does not come from diffing state files, for example an append-only
 * events log written by the Lead. The ingestor subscribes to every source it is given and stores each
 * event as it arrives. No implementation ships yet: emission is designed with the state layout change
 * (META-5) and added as one new class here, with no change to the ingestor or the routes.
 */
export interface EventSource {
  start(emit: (event: NewEvent) => void): Promise<void> | void;
  stop(): Promise<void> | void;
}

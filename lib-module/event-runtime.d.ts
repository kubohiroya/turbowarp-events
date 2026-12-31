import type { DeliveryResult, EmitResult, EventHost, EventInput, EventPort, Options, Receiver, ReceiverInfo, Result, Target } from './api.js';
export declare const EVENTS_PORT: unique symbol;
export interface TargetEvents extends EventPort<string> {
    receive(event: EventInput, blockId: string, receiver: Receiver, options?: Options & {
        targeted?: boolean;
    }): Result<() => void>;
    deliverTo(target: Target, event: EventInput, data: unknown): Promise<Result<DeliveryResult>>;
    receivers(event: EventInput): Result<readonly ReceiverInfo[]>;
    subscriptions(event: EventInput): Result<readonly ReceiverInfo[]>;
    bind(source: object, event: EventInput): Result<() => void>;
    tryEmit(source: object, data: unknown): EmitResult;
}
export interface Events {
    readonly version: 1;
    capabilities(): {
        events: boolean;
        dynamicSubscription: boolean;
        targeted: boolean;
    };
    forTarget(target: Target): TargetEvents;
    reset(): void;
    dispose(): void;
}
/** Install once per VM. Independent bundles discover the same service via EVENTS_PORT. */
export declare function installEvents(host: EventHost): Events;

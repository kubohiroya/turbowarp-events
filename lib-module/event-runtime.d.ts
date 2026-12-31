import type { Context, DeliveryResult, EmitResult, EventHost, EventInput, EventPort, Options, Receiver, ReceiverInfo, Result, Target } from './api.js';
export declare const EVENTS_PORT: unique symbol;
export interface TargetEvents extends EventPort<string> {
    receive(event: EventInput, blockId: string, receiver: Receiver, options?: Options & {
        targeted?: boolean;
    }): Result<() => void>;
    deliverTo(target: Target, event: EventInput, data: unknown): Promise<Result<DeliveryResult>>;
    receivers(event: EventInput): Result<readonly ReceiverInfo[]>;
    subscriptions(event: EventInput): Result<readonly ReceiverInfo[]>;
    sources(event: EventInput): Result<readonly {
        sourceId: string;
        ownerId: string;
        symbolId: string;
    }[]>;
    bind(source: object, event: EventInput): Result<() => void>;
    tryEmit(source: object, data: unknown): EmitResult;
}
export interface Events {
    readonly version: 1;
    /** Changes when a live port is discarded or the entire registry is reset. */
    readonly registrationEpoch?: number;
    capabilities(): {
        events: boolean;
        dynamicSubscription: boolean;
        targeted: boolean;
    };
    forTarget(target: Target): TargetEvents;
    attachContext(thread: object, context: Context): () => void;
    contextFor(thread: object): Context | undefined;
    onChange(listener: () => void): () => void;
    reset(): void;
    dispose(): void;
}
/** Install once per VM. Independent bundles discover the same service via EVENTS_PORT. */
export declare function installEvents(host: EventHost): Events;

export type Result<T> = {
    ok: true;
    value: T;
} | {
    ok: false;
    code: string;
};
export type EventRef = Readonly<{
    symbolId: string;
}>;
export type Delivery = Readonly<{
    id: string;
    accepted: number;
}>;
export type DeliveryResult = Delivery & Readonly<{
    completed: number;
    failed: number;
    cancelled: number;
}>;
export type Options = Readonly<{
    concurrency?: number;
    capacity?: number;
    waiters?: number;
}>;
export type Subscription = Readonly<{
    id: string;
}>;
export interface EventPort<FunctionRef = unknown> {
    send(event: EventInput, data: unknown): Promise<Result<Delivery>>;
    sendAndWait(event: EventInput, data: unknown): Promise<Result<DeliveryResult>>;
    subscribe(event: EventInput, handler: FunctionRef, options?: Options): Result<Subscription>;
    unsubscribe(id: string): boolean;
    dispose(): void;
}
export type EventInput = EventRef | string | Readonly<{
    $symbol: string;
}>;
export type ReceiverKind = 'hat' | 'targeted' | 'subscription';
export type ReceiverInfo = Readonly<{
    symbolId: string;
    ownerId: string;
    kind: ReceiverKind;
    receiverId: string;
}>;
export type Context = Readonly<ReceiverInfo & {
    deliveryId: string;
    data: unknown;
    signal: AbortSignal;
    sender: Pick<EventPort, 'send' | 'sendAndWait'>;
}>;
export type Receiver = (context: Context) => void | Promise<void>;
export type EmitResult = Readonly<{
    accepted: number;
    full: number;
    unavailable: number;
}>;
export type Target = {
    readonly id: string;
    readonly isOriginal?: boolean;
    readonly sprite?: object;
};
export type EventHost = {
    _stopThread?(thread: object): void;
    readonly targets: readonly Target[];
    on?(event: string, listener: (target?: Target) => void): unknown;
    off?(event: string, listener: (target?: Target) => void): unknown;
    removeListener?(event: string, listener: (target?: Target) => void): unknown;
};

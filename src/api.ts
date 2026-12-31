// Draft contract for https://github.com/kubohiroya/turbowarp-plus-packages/issues/446. External references are supplied by the host.
export type Result<T> = {ok: true, value: T} | {ok: false, code: string};
export type EventRef = Readonly<{symbolId: string}>;
export type Delivery = Readonly<{id: string, accepted: number}>;
export type DeliveryResult = Delivery & Readonly<{completed: number, failed: number, cancelled: number}>;
export type Options = Readonly<{concurrency?: number}>;
export type Subscription = Readonly<{id: string}>;

export interface EventPort<FunctionRef = unknown> {
  send(event: EventRef, data: unknown): Promise<Result<Delivery>>;
  sendAndWait(event: EventRef, data: unknown): Promise<Result<DeliveryResult>>;
  subscribe(event: EventRef, handler: FunctionRef, options?: Options): Result<Subscription>;
  unsubscribe(id: string): boolean;
  dispose(): void;
}

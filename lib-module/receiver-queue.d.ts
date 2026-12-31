export declare class ReceiverCancelled extends Error {
}
export type Outcome = 'completed' | 'failed' | 'cancelled';
export type Ticket = {
    accepted: Promise<boolean>;
    finished: Promise<Outcome>;
};
export type Work = (execution: Execution) => Outcome | Promise<Outcome>;
export type Limits = {
    concurrency: number;
    capacity: number;
    waiters: number;
};
export declare function limits(options: Partial<Limits>): Limits | undefined;
export declare class Execution {
    readonly run: Work;
    readonly queue: ReceiverQueue;
    readonly origin: object;
    readonly controller: AbortController;
    readonly waiting: Set<Execution>;
    readonly accepted: {
        promise: Promise<boolean>;
        resolve: (value: boolean) => void;
    };
    readonly finished: {
        promise: Promise<Outcome>;
        resolve: (value: Outcome) => void;
    };
    constructor(run: Work, queue: ReceiverQueue, origin: object);
}
type Job = Execution;
export declare class ReceiverQueue {
    private readonly limits;
    readonly active: Set<Execution>;
    private readonly pending;
    private readonly waiting;
    private closed;
    constructor(limits: Limits);
    private get full();
    blockedBy(caller: Job, path?: Set<Execution>): boolean;
    refusal(caller: Execution | undefined, waitForFinish: boolean, canWait: boolean): "CANCELLED" | "CIRCULAR_WAIT" | "FULL" | undefined;
    submit(origin: object, run: Work, caller?: Execution, waitForFinish?: boolean): Ticket;
    private admit;
    private start;
    private finish;
    private drain;
    cancelFrom(origin: object): void;
    cancelAll(): void;
    close(): void;
    private cancel;
}
export {};

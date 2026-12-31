import type { EventHost, Target } from './api.js';
/** The VM appends new targets after targetWasCreated and replaces the array on removal. */
export declare class TargetIndex {
    private readonly host;
    private list;
    private length;
    private positions;
    private originals;
    private removed;
    constructor(host: EventHost);
    reset(): void;
    private sync;
    has(target: Target): boolean;
    original(target: Target): Target | undefined;
    isRemoved(target: Target): boolean;
    remove(target: Target): void;
}

/** The VM appends new targets after targetWasCreated and replaces the array on removal. */
export class TargetIndex {
    constructor(host) {
        this.host = host;
        this.length = 0;
        this.positions = new WeakMap();
        this.originals = new WeakMap();
        this.removed = new WeakSet();
    }
    reset() {
        this.list = undefined;
        this.removed = new WeakSet();
    }
    sync() {
        const targets = this.host.targets;
        if (targets !== this.list || targets.length < this.length) {
            this.list = targets;
            this.length = 0;
            this.positions = new WeakMap();
            this.originals = new WeakMap();
        }
        for (; this.length < targets.length; this.length++) {
            const target = targets[this.length];
            if (this.removed.has(target))
                continue;
            this.positions.set(target, this.length);
            if (target.isOriginal !== false && target.sprite)
                this.originals.set(target.sprite, target);
        }
        return targets;
    }
    has(target) {
        const targets = this.sync();
        const slot = this.positions.get(target);
        if (slot === undefined)
            return false;
        if (targets[slot] === target)
            return true;
        // An in-place reorder must not give the previous occupant access to the new one.
        this.list = undefined;
        this.sync();
        return this.positions.has(target);
    }
    original(target) {
        if (target.isOriginal !== false)
            return target;
        const owner = target.sprite && this.originals.get(target.sprite);
        return owner && this.has(owner) ? owner : undefined;
    }
    isRemoved(target) {
        return this.removed.has(target);
    }
    remove(target) {
        // The removal event can occur inside Array.filter, before the VM swaps arrays.
        this.removed.add(target);
        this.positions.delete(target);
        if (target.sprite && this.originals.get(target.sprite) === target)
            this.originals.delete(target.sprite);
        this.list = undefined;
    }
}

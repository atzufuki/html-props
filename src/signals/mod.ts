/**
 * Symbol used to identify signals across different implementations.
 * Using Symbol.for ensures the same symbol is shared across all modules.
 */
const SIGNAL_BRAND = Symbol.for('html-props:signal');

/**
 * Maximum number of cascading flush waves before assuming an infinite reactive cycle.
 */
const MAX_FLUSH_ITERATIONS = 100;

const CLEAN = 0;
const CHECK = 1;
const DIRTY = 2;
type NodeState = typeof CLEAN | typeof CHECK | typeof DIRTY;

/**
 * A reactive value container. Call as a function to get the value, or use .set() to update it.
 * @template T
 */
export type Signal<T> = (() => T) & {
  /**
   * Sets the signal to a new value.
   * @param {T} v - The new value.
   * @returns {void}
   */
  set: (v: T) => void;
  /**
   * @return The current value of the signal.
   */
  get: () => T;
  /**
   * Updates the signal based on its previous value.
   * @param {(prev: T) => T} fn - A function that takes the previous value and returns the new value.
   * @returns {void}
   */
  update: (fn: (prev: T) => T) => void;
};

/**
 * A read-only signal. Call as a function to get the value, but cannot set.
 * @template T
 */
export type ReadonlySignal<T> = (() => T) & {
  /**
   * @return The current value of the signal.
   */
  get: () => T;
};

interface Producer {
  version: number;
  addSub(sub: Consumer): void;
  removeSub(sub: Consumer): void;
  refresh?(): void;
}

interface Consumer {
  deps: Map<Producer, number>;
  notify(state: NodeState, token: number): void;
  isObserved(): boolean;
  onTrack?(producer: Producer): void;
}

const context: (Consumer | null)[] = [];
const pendingEffects = new Set<EffectNode>();
let batchDepth = 0;
let isFlushing = false;
let notifyToken = 0;

function brandSignal(fn: unknown): void {
  try {
    (fn as Record<symbol, unknown>)[SIGNAL_BRAND] = true;
  } catch {
    // Ignore if Symbol cannot be added
  }
}

function trackDependency(consumer: Consumer, producer: Producer): void {
  if (!consumer.deps.has(producer)) {
    consumer.deps.set(producer, producer.version);
  }
  consumer.onTrack?.(producer);
}

function flushLoop(): void {
  let iterations = 0;
  let firstError: unknown = undefined;
  let hasError = false;

  while (pendingEffects.size > 0) {
    iterations++;
    if (iterations > MAX_FLUSH_ITERATIONS) {
      pendingEffects.clear();
      throw new Error(
        `Maximum reactive update depth exceeded (${MAX_FLUSH_ITERATIONS} iterations). Possible infinite effect cycle.`,
      );
    }

    const toRun = Array.from(pendingEffects);
    pendingEffects.clear();

    for (const eff of toRun) {
      if (!eff.shouldRun()) continue;
      try {
        eff.run();
      } catch (err) {
        if (!hasError) {
          firstError = err;
          hasError = true;
        }
      }
    }
  }

  if (hasError) {
    throw firstError;
  }
}

function flush(): void {
  if (isFlushing) return;
  isFlushing = true;
  try {
    flushLoop();
  } finally {
    isFlushing = false;
  }
}

class SignalNode<T> implements Producer {
  value: T;
  version = 0;
  readonly subs = new Set<Consumer>();

  constructor(initialValue: T) {
    this.value = initialValue;
  }

  addSub(sub: Consumer): void {
    this.subs.add(sub);
  }

  removeSub(sub: Consumer): void {
    this.subs.delete(sub);
  }

  get(): T {
    const active = context[context.length - 1];
    if (active) {
      trackDependency(active, this);
    }
    return this.value;
  }

  set(nextValue: T): void {
    // Skip update if value hasn't changed (prevents redundant work and self-loops)
    if (Object.is(this.value, nextValue)) return;
    this.value = nextValue;
    this.version++;
    if (this.subs.size > 0) {
      const token = ++notifyToken;
      for (const sub of [...this.subs]) {
        sub.notify(DIRTY, token);
      }
      if (batchDepth === 0 && !isFlushing) {
        flush();
      }
    }
  }

  update(fn: (prev: T) => T): void {
    this.set(fn(this.value));
  }
}

class ComputedNode<T> implements Producer, Consumer {
  readonly fn: () => T;
  value: T = undefined as unknown as T;
  hasValue = false;
  hasError = false;
  error: unknown = undefined;
  version = 0;
  state: NodeState = DIRTY;
  deps: Map<Producer, number> = new Map();
  readonly subs = new Set<Consumer>();
  computing = false;
  lastNotifyToken = 0;

  constructor(fn: () => T) {
    this.fn = fn;
  }

  isObserved(): boolean {
    return this.subs.size > 0;
  }

  addSub(sub: Consumer): void {
    const wasObserved = this.subs.size > 0;
    this.subs.add(sub);
    if (!wasObserved && this.subs.size > 0) {
      this.state = CLEAN;
      for (const dep of this.deps.keys()) {
        dep.addSub(this);
      }
    }
  }

  removeSub(sub: Consumer): void {
    this.subs.delete(sub);
    if (this.subs.size === 0) {
      if (this.state === CLEAN) {
        this.state = CHECK;
      }
      for (const dep of this.deps.keys()) {
        dep.removeSub(this);
      }
    }
  }

  notify(nextState: NodeState, token: number): void {
    if (this.state < nextState) {
      this.state = nextState;
    }
    if (this.lastNotifyToken !== token) {
      this.lastNotifyToken = token;
      for (const sub of [...this.subs]) {
        sub.notify(CHECK, token);
      }
    }
  }

  refresh(): void {
    if (this.computing) {
      throw new Error('Cycle detected in computed signal.');
    }

    const observed = this.isObserved();
    if (observed && this.state === CLEAN) {
      return;
    }

    if (this.state === DIRTY || (!this.hasValue && !this.hasError)) {
      this.recompute();
      return;
    }

    let changed = false;
    for (const [dep, recordedVersion] of this.deps) {
      dep.refresh?.();
      if (dep.version !== recordedVersion) {
        changed = true;
        break;
      }
    }

    if (changed) {
      this.recompute();
    } else if (observed) {
      this.state = CLEAN;
    }
  }

  private recompute(): void {
    this.computing = true;
    const wasObserved = this.isObserved();
    const prevDeps = this.deps;
    const nextDeps = new Map<Producer, number>();
    this.deps = nextDeps;
    context.push(this);

    let nextValue: T = undefined as unknown as T;
    let threw = false;
    let err: unknown = undefined;

    try {
      nextValue = this.fn();
    } catch (e) {
      threw = true;
      err = e;
    } finally {
      context.pop();
      this.computing = false;

      if (this.isObserved()) {
        for (const dep of nextDeps.keys()) {
          if (!prevDeps.has(dep)) {
            dep.addSub(this);
          }
        }
        for (const dep of prevDeps.keys()) {
          if (!nextDeps.has(dep)) {
            dep.removeSub(this);
          }
        }
      } else if (wasObserved) {
        for (const dep of prevDeps.keys()) {
          dep.removeSub(this);
        }
      }
    }

    if (threw) {
      const errorChanged = !this.hasError || !Object.is(this.error, err);
      this.hasError = true;
      this.error = err;
      if (errorChanged) {
        this.version++;
      }
      this.state = this.isObserved() ? CLEAN : CHECK;
      return;
    }

    const valueChanged = this.hasError || !this.hasValue || !Object.is(this.value, nextValue);
    this.hasError = false;
    this.error = undefined;
    if (valueChanged) {
      this.value = nextValue;
      this.hasValue = true;
      this.version++;
    }
    this.state = this.isObserved() ? CLEAN : CHECK;
  }

  get(): T {
    this.refresh();
    const active = context[context.length - 1];
    if (active) {
      trackDependency(active, this);
    }
    if (this.hasError) {
      throw this.error;
    }
    return this.value;
  }
}

class EffectNode implements Consumer {
  readonly fn: () => void;
  deps: Map<Producer, number> = new Map();
  cleanup: (() => void) | undefined = undefined;
  state: NodeState = DIRTY;
  disposed = false;
  executing = false;
  private onDispose?: () => void;

  constructor(fn: () => void, onDispose?: () => void) {
    this.fn = fn;
    this.onDispose = onDispose;
  }

  isObserved(): boolean {
    return !this.disposed;
  }

  onTrack(producer: Producer): void {
    if (!this.disposed) {
      producer.addSub(this);
    }
  }

  notify(nextState: NodeState, _token: number): void {
    if (this.disposed) return;
    if (this.state < nextState) {
      this.state = nextState;
    }
    pendingEffects.add(this);
  }

  shouldRun(): boolean {
    if (this.disposed) return false;
    if (this.state === CLEAN) return false;

    for (const [dep, recordedVersion] of this.deps) {
      dep.refresh?.();
      if (dep.version !== recordedVersion) {
        return true;
      }
    }

    this.state = CLEAN;
    return false;
  }

  private runCleanup(): void {
    if (typeof this.cleanup !== 'function') return;
    const cleanupFn = this.cleanup;
    this.cleanup = undefined;
    context.push(null);
    try {
      cleanupFn();
    } finally {
      context.pop();
    }
  }

  run(): void {
    if (this.disposed || this.executing) return;
    this.executing = true;
    this.state = CLEAN;

    try {
      this.runCleanup();
    } catch (err) {
      this.executing = false;
      throw err;
    }

    if (this.disposed) {
      this.executing = false;
      return;
    }

    const prevDeps = this.deps;
    const nextDeps = new Map<Producer, number>();
    this.deps = nextDeps;
    context.push(this);

    try {
      const result = this.fn();
      if (!this.disposed && typeof result === 'function') {
        this.cleanup = result as () => void;
      }
    } finally {
      context.pop();
      this.executing = false;

      if (this.disposed) {
        for (const dep of prevDeps.keys()) {
          dep.removeSub(this);
        }
        for (const dep of nextDeps.keys()) {
          dep.removeSub(this);
        }
        nextDeps.clear();
      } else {
        for (const dep of prevDeps.keys()) {
          if (!nextDeps.has(dep)) {
            dep.removeSub(this);
          }
        }
      }
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    pendingEffects.delete(this);

    const onDispose = this.onDispose;
    this.onDispose = undefined;
    onDispose?.();

    for (const dep of this.deps.keys()) {
      dep.removeSub(this);
    }
    this.deps.clear();

    this.runCleanup();
  }
}

/**
 * Creates a reactive signal.
 * @template T
 * @param {T} initialValue - The initial value of the signal.
 * @returns {Signal<T>} The created signal.
 */
export function signal<T>(initialValue: T): Signal<T> {
  const node = new SignalNode(initialValue);
  const get = (): T => node.get();
  const fn = get as Signal<T>;
  fn.set = (nextValue: T): void => node.set(nextValue);
  fn.get = get;
  fn.update = (updater: (prev: T) => T): void => node.update(updater);
  brandSignal(fn);
  return fn;
}

/**
 * Creates a reactive effect that runs when its dependencies change.
 * @param {() => void} fn - The effect function.
 * @param {object} [options] - Options for the effect.
 * @param {AbortSignal} [options.signal] - An AbortSignal to cancel the effect.
 * @returns {() => void} A cleanup function to stop the effect.
 */
export function effect(fn: () => void, options?: { signal?: AbortSignal }): () => void {
  const abortSignal = options?.signal;
  let node: EffectNode;
  const dispose = (): void => {
    node.dispose();
  };

  node = new EffectNode(
    fn,
    abortSignal ? () => abortSignal.removeEventListener('abort', dispose) : undefined,
  );

  if (abortSignal?.aborted) {
    node.disposed = true;
  } else {
    if (abortSignal) {
      abortSignal.addEventListener('abort', dispose, { once: true });
    }

    if (!isFlushing && batchDepth === 0) {
      isFlushing = true;
      let initThrew = false;
      try {
        node.run();
      } catch (err) {
        initThrew = true;
        throw err;
      } finally {
        try {
          if (pendingEffects.size > 0) {
            if (initThrew) {
              try {
                flushLoop();
              } catch {
                pendingEffects.clear();
              }
            } else {
              flushLoop();
            }
          }
        } finally {
          isFlushing = false;
        }
      }
    } else {
      node.run();
    }
  }

  // Optionally add Symbol.dispose for integration
  try {
    (dispose as (() => void) & { [Symbol.dispose]?: () => void })[Symbol.dispose] = dispose;
  } catch {
    // Ignore if Symbol.dispose cannot be added
  }
  return dispose;
}

/**
 * Creates a lazily-evaluated, read-only derived signal that updates when its dependencies change.
 * @template T
 * @param {() => T} fn - The computation function.
 * @returns {ReadonlySignal<T>} The computed read-only signal.
 */
export function computed<T>(fn: () => T): ReadonlySignal<T> {
  const node = new ComputedNode(fn);
  const get = (): T => node.get();
  const sig = get as ReadonlySignal<T>;
  sig.get = get;
  brandSignal(sig);
  return sig;
}

/**
 * Batches multiple signal updates, so effects run once after all updates settle.
 * @template T
 * @param {() => T} fn - The function containing batched updates.
 * @returns {T} The return value of the batched function.
 */
export function batch<T>(fn: () => T): T {
  batchDepth++;
  let fnThrew = false;
  try {
    return fn();
  } catch (err) {
    fnThrew = true;
    throw err;
  } finally {
    batchDepth--;
    if (batchDepth === 0 && !isFlushing && pendingEffects.size > 0) {
      if (fnThrew) {
        try {
          flush();
        } catch {
          pendingEffects.clear();
        }
      } else {
        flush();
      }
    }
  }
}

/**
 * Runs a function or accesses a signal without tracking dependencies.
 * @template T
 * @param {(() => T) | ReadonlySignal<T>} fnOrSignal - A callback or a signal.
 * @returns {T} The result of the callback or the signal value.
 */
export function untracked<T>(fnOrSignal: (() => T) | ReadonlySignal<T>): T {
  if (typeof fnOrSignal !== 'function') {
    throw new TypeError('untracked expects a function or signal');
  }
  context.push(null);
  try {
    return fnOrSignal();
  } finally {
    context.pop();
  }
}

/**
 * Returns a read-only version of a signal.
 * @template T
 * @param {Signal<T> | ReadonlySignal<T>} sig - The signal to make read-only.
 * @returns {ReadonlySignal<T>} The read-only signal.
 */
export function readonly<T>(sig: Signal<T> | ReadonlySignal<T>): ReadonlySignal<T> {
  const get = (): T => sig();
  const fn = get as ReadonlySignal<T>;
  fn.get = get;
  brandSignal(fn);
  return fn;
}

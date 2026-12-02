/**
 * Internal microtask update scheduler for `PropsController` instances.
 *
 * Coalesces multiple reactive or manual `requestUpdate()` triggers within the
 * same synchronous turn into a single microtask flush pass, draining cascading
 * parent-to-child updates within the same microtask checkpoint.
 */

const MAX_FLUSH_ITERATIONS = 100;

export interface FlushableController {
  flushScheduledUpdate(): void;
  clearScheduledFlag(): void;
}

const pendingControllers = new Set<FlushableController>();
let microtaskQueued = false;
let isFlushing = false;

/**
 * Enqueue a controller to flush on the next microtask checkpoint (or the next
 * wave of the currently running flush pass).
 */
export function scheduleControllerFlush(controller: FlushableController): void {
  pendingControllers.add(controller);
  if (!microtaskQueued && !isFlushing) {
    microtaskQueued = true;
    queueMicrotask(flushPendingControllers);
  }
}

/**
 * Remove a controller from the pending microtask flush queue (e.g. on
 * disconnect or synchronous `forceUpdate()`).
 */
export function cancelControllerFlush(controller: FlushableController): void {
  pendingControllers.delete(controller);
}

/**
 * Drain all pending controller updates, including cascading updates scheduled
 * while flushing.
 */
export function flushPendingControllers(): void {
  microtaskQueued = false;
  if (isFlushing) return;
  isFlushing = true;

  let iterations = 0;
  let firstError: unknown = undefined;
  let hasError = false;

  try {
    while (pendingControllers.size > 0) {
      iterations++;
      if (iterations > MAX_FLUSH_ITERATIONS) {
        for (const controller of pendingControllers) {
          controller.clearScheduledFlag();
        }
        pendingControllers.clear();
        throw new Error(
          `Maximum component update depth exceeded (${MAX_FLUSH_ITERATIONS} iterations). Possible infinite render cycle.`,
        );
      }

      const batch = Array.from(pendingControllers);
      pendingControllers.clear();

      for (const controller of batch) {
        try {
          controller.flushScheduledUpdate();
        } catch (err) {
          if (!hasError) {
            firstError = err;
            hasError = true;
          }
        }
      }
    }
  } finally {
    isFlushing = false;
    if (pendingControllers.size > 0 && !microtaskQueued) {
      microtaskQueued = true;
      queueMicrotask(flushPendingControllers);
    }
  }

  if (hasError) {
    throw firstError;
  }
}

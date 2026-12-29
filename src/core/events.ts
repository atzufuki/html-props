import { isEventHandlerKey } from './internal.ts';
import { isPropConfig } from './prop.ts';
import type { HTMLElementLike, PropConfig, PropsConfig } from './types.ts';

interface RegisteredListener {
  eventName: string;
  handler: EventListener;
}

/**
 * Decide whether updating a prop configured with `{ event }` should dispatch a `CustomEvent`.
 *
 * - Data props dispatch `CustomEvent(config.event, { detail: newValue })` on value changes.
 * - Event-listener props (typed as `Function`, holding or transitioning from a function,
 *   or `on*` props cleared to `null`/`undefined`) do not dispatch a synthetic event.
 */
export function shouldDispatchPropEvent(
  key: string,
  config: PropConfig,
  oldValue: unknown,
  newValue: unknown,
): boolean {
  if (!config.event) return false;
  if (config.type === Function) return false;
  if (typeof newValue === 'function' || typeof oldValue === 'function') return false;
  if (isEventHandlerKey(key) && newValue == null) return false;
  return true;
}

/**
 * Manages DOM event listeners registered for custom props configured with `{ event }`.
 *
 * Keyed by prop name (not event name) so multiple props targeting the same event name
 * never overwrite each other or leak listeners on disconnect.
 */
export class PropEventManager {
  private host: HTMLElementLike;
  private connected = false;
  private listeners: Map<string, RegisteredListener> = new Map();

  constructor(host: HTMLElementLike) {
    this.host = host;
  }

  /**
   * Attach listeners for all `{ event }` props whose current value is a function.
   */
  connect(
    propsConfig: PropsConfig | null,
    getPropValue: (key: string) => unknown,
  ): void {
    this.disconnect();
    this.connected = true;

    if (!propsConfig) return;

    for (const [key, config] of Object.entries(propsConfig)) {
      if (isPropConfig(config) && config.event) {
        this.sync(key, config.event, getPropValue(key));
      }
    }
  }

  /**
   * Synchronize the registered listener for a single prop key.
   * Removes any previous listener for `propKey` and attaches a new one when connected
   * and `value` is a function.
   */
  sync(propKey: string, eventName: string, value: unknown): void {
    const existing = this.listeners.get(propKey);
    if (existing) {
      this.host.removeEventListener(existing.eventName, existing.handler);
      this.listeners.delete(propKey);
    }

    if (!this.connected || typeof value !== 'function') {
      return;
    }

    const fn = value as (event: Event) => unknown;
    const handler: EventListener = (event: Event) => {
      fn.call(this.host, event);
    };

    this.listeners.set(propKey, { eventName, handler });
    this.host.addEventListener(eventName, handler);
  }

  /**
   * Remove all listeners registered by this manager and mark as disconnected.
   */
  disconnect(): void {
    this.connected = false;
    for (const { eventName, handler } of this.listeners.values()) {
      this.host.removeEventListener(eventName, handler);
    }
    this.listeners.clear();
  }
}

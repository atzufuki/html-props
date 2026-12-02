import type { Signal } from '@html-props/signals';
import { isPropConfig } from './prop.ts';
import type { HTMLElementLike, PropConfig, PropsConfig } from './types.ts';

/**
 * Resolve the DOM attribute name for a reflected prop.
 *
 * Uses the standard HTML/Lit lowercase default (`key.toLowerCase()`) when
 * `attribute: true`, or the explicit attribute name when `attribute` is a string.
 */
export function resolveAttributeName(key: string, config: PropConfig): string {
  return typeof config.attribute === 'string' ? config.attribute : key.toLowerCase();
}

/**
 * Compute the list of observed attribute names for a component's props config.
 */
export function getObservedAttributes(propsConfig: PropsConfig | undefined): string[] {
  if (!propsConfig) return [];
  return Object.entries(propsConfig)
    .filter((entry): entry is [string, PropConfig] => isPropConfig(entry[1]) && Boolean(entry[1].attribute))
    .map(([key, cfg]) => resolveAttributeName(key, cfg));
}

/**
 * Reflect current signal-backed custom prop values onto DOM attributes.
 */
export function reflectAttributes(
  host: HTMLElementLike,
  propsConfig: PropsConfig | null,
  customProps: Record<string, Signal<unknown>>,
): void {
  if (!propsConfig) return;

  for (const [key, config] of Object.entries(propsConfig)) {
    if (!isPropConfig(config) || !config.attribute) continue;

    const sig = customProps[key];
    if (!sig) continue;

    const val = sig();
    const attrName = resolveAttributeName(key, config);
    const isBoolean = config.type === Boolean || typeof config.default === 'boolean';

    if (isBoolean) {
      if (val) {
        if (!host.hasAttribute(attrName)) {
          host.setAttribute(attrName, '');
        }
      } else if (host.hasAttribute(attrName)) {
        host.removeAttribute(attrName);
      }
    } else if (val != null) {
      const strVal = String(val);
      if (host.getAttribute(attrName) !== strVal) {
        host.setAttribute(attrName, strVal);
      }
    } else {
      host.removeAttribute(attrName);
    }
  }
}

/**
 * Handle a Custom Element `attributeChangedCallback` by coercing and assigning
 * the corresponding custom property on the host element.
 */
export function handleAttributeChanged(
  host: HTMLElementLike,
  propsConfig: PropsConfig | null,
  name: string,
  oldVal: string | null,
  newVal: string | null,
): void {
  if (oldVal === newVal || !propsConfig) return;

  const entry = Object.entries(propsConfig).find(
    (item): item is [string, PropConfig] =>
      isPropConfig(item[1]) &&
      Boolean(item[1].attribute) &&
      resolveAttributeName(item[0], item[1]) === name,
  );

  if (!entry) return;

  const [key, config] = entry;
  let val: string | number | boolean | null = newVal;

  if (config.type === Boolean || typeof config.default === 'boolean') {
    val = newVal !== null;
  } else if (config.type === Number || typeof config.default === 'number') {
    val = newVal === null ? null : Number(newVal);
  }

  (host as unknown as Record<string, unknown>)[key] = val;
}

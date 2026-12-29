import type { Prop, PropConfig } from './types.ts';

/**
 * Shared symbol brand attached to prop descriptors created by `prop()`.
 */
export const PROP_BRAND: symbol = Symbol.for('html-props:prop');

const PROP_CONFIG_KEYS = new Set(['type', 'default', 'attribute', 'event']);
const VALID_PROP_TYPES = new Set<unknown>([
  String,
  Number,
  Boolean,
  Array,
  Object,
  Function,
]);

/**
 * Helper to define a property with an explicit type and default value.
 *
 * @example
 * ```ts
 * mode: prop<'light' | 'dark'>('light')
 * user: prop<User | null>(null, { type: Object })
 * ```
 */
export function prop<T>(
  defaultValue: T,
  config: Omit<PropConfig, 'default'> = {},
): Prop<T> {
  return {
    [PROP_BRAND]: true,
    default: defaultValue,
    ...config,
  } as Prop<T>;
}

/**
 * Determine whether a value in a mixin config object is a custom prop descriptor.
 *
 * Prefers the explicit `PROP_BRAND` symbol attached by `prop()`, and only falls
 * back to unbranded plain objects whose keys are strictly a subset of `PropConfig`
 * keys and that declare either a recognized `PropType` constructor (`type`) or a
 * boolean `attribute` flag. This prevents plain default objects containing keys
 * such as `type: 'card'` or `default: 'foo'` from being misidentified as prop configs.
 */
export function isPropConfig(value: unknown): value is PropConfig {
  if (!value || typeof value !== 'object') return false;

  if (PROP_BRAND in value) {
    return (value as Record<PropertyKey, unknown>)[PROP_BRAND] === true;
  }

  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return false;

  const keys = Object.keys(value);
  if (keys.length === 0) return false;
  for (const key of keys) {
    if (!PROP_CONFIG_KEYS.has(key)) return false;
  }

  const record = value as Record<string, unknown>;
  const hasValidType = 'type' in record && VALID_PROP_TYPES.has(record.type);
  const hasBoolAttribute = 'attribute' in record && typeof record.attribute === 'boolean';
  return hasValidType || hasBoolAttribute;
}

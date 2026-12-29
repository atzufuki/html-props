import { batch, signal, untracked } from '@html-props/signals';
import { type PropEventManager, shouldDispatchPropEvent } from './events.ts';
import { hasExactTextContent, isEventHandlerKey, normalizeChildren, type Props, type PropsState } from './internal.ts';
import { isPropConfig } from './prop.ts';
import { applyStyle, createStyleState } from './styles.ts';
import type { HTMLElementLike, PropsConfig } from './types.ts';

const RESERVED_PROPS = new Set([
  'ref',
  'style',
  'dataset',
  'innerHTML',
  'textContent',
  'children',
  'content',
]);

const URL_REFLECTED_PROPS = new Set([
  'href',
  'src',
  'action',
  'cite',
  'data',
  'formAction',
  'poster',
]);

/**
 * Create initial prop tracking state for a controller instance.
 */
export function createPropsState(propsConfig: PropsConfig): PropsState {
  return {
    propsConfig,
    customProps: {},
    defaultProps: {},
    styleState: createStyleState(),
    appliedDatasetKeys: new Set<string>(),
    appliedEventKeys: new Set<string>(),
    appliedRestProps: new Map(),
    appliedCustomPropKeys: new Set<string>(),
  };
}

/**
 * Check whether `key` is a custom prop defined in `propsConfig`.
 */
export function isCustomProp(propsConfig: PropsConfig | null, key: string): boolean {
  return isPropConfig(propsConfig ? propsConfig[key] : null);
}

/**
 * Initialize signal-backed custom props, property accessors, default props, and
 * initial constructor prop values on `host`.
 */
export function setupProps(
  host: HTMLElementLike,
  state: PropsState,
  props: Props,
  eventManager: PropEventManager,
): void {
  const propsConfig = state.propsConfig ?? {};

  for (const [key, config] of Object.entries(propsConfig)) {
    if (isPropConfig(config)) {
      // Use 'in' check to preserve null as a valid default
      const defaultValue = 'default' in config ? config.default : undefined;

      // Standard lazy property upgrade: capture any pre-existing own property value
      // set on the element before customElements.define() upgraded it, then delete the
      // own property before defining the reactive accessor.
      const hostRecord = host as unknown as Record<string, unknown>;
      let initialValue = defaultValue;
      if (Object.prototype.hasOwnProperty.call(host, key)) {
        initialValue = hostRecord[key];
        delete hostRecord[key];
      }

      state.customProps[key] = signal(initialValue);

      Object.defineProperty(host, key, {
        get: () => state.customProps[key](),
        set: (v: unknown) => {
          const oldValue = untracked(state.customProps[key]);
          if (!Object.is(oldValue, v)) {
            state.customProps[key].set(v);
            if (config.event) {
              eventManager.sync(key, config.event, v);
              if (shouldDispatchPropEvent(key, config, oldValue, v)) {
                host.dispatchEvent(new CustomEvent(config.event, { detail: v }));
              }
            }
          }
        },
        enumerable: true,
        configurable: true,
      });
    } else {
      state.defaultProps[key] = config;
    }
  }

  // Apply constructor props to custom props (safe without DOM manipulation)
  for (const [key, value] of Object.entries(props)) {
    if (isCustomProp(state.propsConfig, key) && state.customProps[key]) {
      state.customProps[key].set(value);
      state.appliedCustomPropKeys.add(key);
    }
  }
}

/**
 * Apply dataset entries while clearing previously applied keys that are omitted.
 */
export function applyDataset(
  target: HTMLElementLike,
  dataset: Props['dataset'],
  state: PropsState,
): void {
  if (!target.dataset) return;

  const trackedKeys = state.appliedDatasetKeys;
  const defaultDataset = state.defaultProps.dataset as
    | Record<string, string | undefined>
    | undefined;

  if (!dataset && !defaultDataset && trackedKeys.size === 0) return;

  const mergedDataset: Record<string, string | undefined> = {
    ...(defaultDataset && typeof defaultDataset === 'object' ? defaultDataset : {}),
    ...(dataset && typeof dataset === 'object' ? dataset : {}),
  };

  const newKeys = new Set<string>();
  for (const [key, value] of Object.entries(mergedDataset)) {
    if (value !== undefined) {
      newKeys.add(key);
    }
  }

  // Remove dataset keys that were previously applied but omitted (or set to undefined)
  for (const key of trackedKeys) {
    if (!newKeys.has(key)) {
      delete target.dataset[key];
    }
  }

  // Apply present dataset entries
  for (const key of newKeys) {
    const value = String(mergedDataset[key]);
    if (target.dataset[key] !== value) {
      target.dataset[key] = value;
    }
  }

  // Update tracked keys
  trackedKeys.clear();
  for (const key of newKeys) {
    trackedKeys.add(key);
  }
}

/**
 * Apply native inline DOM event handlers (`on*`) while clearing omitted handlers.
 */
export function applyEventHandlers(
  target: HTMLElementLike,
  props: Props,
  state: PropsState,
): void {
  const trackedKeys = state.appliedEventKeys;
  const nextEvents = new Map<string, unknown>();

  // Start with default event handlers from config
  for (const [key, value] of Object.entries(state.defaultProps)) {
    if (isEventHandlerKey(key) && !isCustomProp(state.propsConfig, key) && value != null) {
      nextEvents.set(key, value);
    }
  }

  // Overlay incoming event handlers
  for (const [key, value] of Object.entries(props)) {
    if (!isEventHandlerKey(key) || isCustomProp(state.propsConfig, key)) continue;
    if (value === null) {
      nextEvents.delete(key);
    } else if (value !== undefined) {
      nextEvents.set(key, value);
    }
  }

  const targetRecord = target as unknown as Record<string, unknown>;

  // Clear previously applied event handlers that are no longer present
  for (const key of trackedKeys) {
    if (!nextEvents.has(key) && targetRecord[key] !== null) {
      targetRecord[key] = null;
    }
  }

  // Apply present event handlers only when changed
  for (const [key, value] of nextEvents) {
    if (targetRecord[key] !== value) {
      targetRecord[key] = value;
    }
  }

  // Update tracked keys
  trackedKeys.clear();
  for (const key of nextEvents.keys()) {
    trackedKeys.add(key);
  }
}

function getCandidateAttrName(key: string): string {
  if (key === 'className') return 'class';
  if (key === 'htmlFor') return 'for';
  if (key.startsWith('aria') && key.length > 4) {
    return 'aria-' + key.slice(4).toLowerCase();
  }
  return key.toLowerCase();
}

/**
 * Apply non-reserved, non-custom rest properties and restore omitted properties
 * back to their initial values/attributes.
 */
export function applyRestProps(
  target: HTMLElementLike,
  props: Props,
  state: PropsState,
): void {
  const trackedProps = state.appliedRestProps;
  const nextRest = new Map<string, unknown>();

  // Start with default rest props from config
  for (const [key, value] of Object.entries(state.defaultProps)) {
    if (RESERVED_PROPS.has(key)) continue;
    if (isEventHandlerKey(key)) continue;
    if (isCustomProp(state.propsConfig, key)) continue;
    if (value !== undefined) {
      nextRest.set(key, value);
    }
  }

  // Overlay incoming rest props
  for (const [key, value] of Object.entries(props)) {
    if (RESERVED_PROPS.has(key)) continue;
    if (isEventHandlerKey(key)) continue;
    if (isCustomProp(state.propsConfig, key)) continue;
    if (value !== undefined) {
      nextRest.set(key, value);
    }
  }

  const targetRecord = target as unknown as Record<string, unknown>;

  // Clear/reset previously applied props that are omitted in nextRest
  for (const [key, entry] of trackedProps) {
    if (!nextRest.has(key)) {
      if (entry.addedAttr && typeof target.removeAttribute === 'function') {
        target.removeAttribute(entry.addedAttr);
      }
      if (entry.existed) {
        if (!Object.is(targetRecord[key], entry.value)) {
          targetRecord[key] = entry.value;
        }
      } else {
        delete targetRecord[key];
      }
      trackedProps.delete(key);
    }
  }

  // Apply present rest props, recording initial state on first application
  for (const [key, value] of nextRest) {
    let entry = trackedProps.get(key);
    if (!entry) {
      const existed = key in target;
      const initialValue = existed ? targetRecord[key] : undefined;
      const attrName = getCandidateAttrName(key);
      const hadAttr = typeof target.hasAttribute === 'function' ? target.hasAttribute(attrName) : false;
      entry = { existed, value: initialValue, attrName, hadAttr, addedAttr: null };
      trackedProps.set(key, entry);
      targetRecord[key] = value;
    } else if (!Object.is(targetRecord[key], value)) {
      // URL-reflected properties (e.g. link.href, img.src) resolve relative URLs on read;
      // skip re-assigning when the raw HTML attribute already matches to avoid reloads/mutations.
      const isUnchangedUrlAttr = URL_REFLECTED_PROPS.has(key) &&
        typeof value === 'string' &&
        typeof target.getAttribute === 'function' &&
        target.getAttribute(entry.attrName) === value;
      if (!isUnchangedUrlAttr) {
        targetRecord[key] = value;
      }
    }

    if (
      !entry.hadAttr &&
      !entry.addedAttr &&
      typeof target.hasAttribute === 'function' &&
      target.hasAttribute(entry.attrName)
    ) {
      entry.addedAttr = entry.attrName;
    }
  }
}

/**
 * Apply all non-children props (style, dataset, native event handlers, rest props).
 */
export function applyAllProps(
  target: HTMLElementLike,
  props: Props,
  state: PropsState,
): void {
  const defaultStyle = state.defaultProps.style as
    | Record<string, string | undefined>
    | string
    | undefined;
  applyStyle(target, props.style, state.styleState, defaultStyle);
  applyDataset(target, props.dataset, state);
  applyEventHandlers(target, props, state);
  applyRestProps(target, props, state);
}

/**
 * Batch-update signal-backed custom props during morphing, resetting omitted
 * custom props back to their defaults and syncing any `{ event }` listeners.
 */
export function applyCustomProps(
  props: Props,
  state: PropsState,
  eventManager: PropEventManager,
): boolean {
  // Fast path for elements with no custom signal-backed props (e.g., all built-ins)
  let hasCustomProps = false;
  for (const _ in state.customProps) {
    hasCustomProps = true;
    break;
  }
  if (!hasCustomProps) return false;

  let changed = false;

  batch(() => {
    const nextKeys = new Set<string>();
    for (const [key, value] of Object.entries(props)) {
      if (isCustomProp(state.propsConfig, key) && state.customProps[key]) {
        nextKeys.add(key);
        if (!Object.is(untracked(state.customProps[key]), value)) {
          changed = true;
          state.customProps[key].set(value);
          const cfg = state.propsConfig?.[key];
          if (isPropConfig(cfg) && cfg.event) {
            eventManager.sync(key, cfg.event, value);
          }
        }
      }
    }

    // Reset previously applied custom props that are now omitted back to their defaults
    for (const key of state.appliedCustomPropKeys) {
      if (!nextKeys.has(key) && state.customProps[key]) {
        const cfg = state.propsConfig?.[key];
        const defaultValue = isPropConfig(cfg) && 'default' in cfg ? cfg.default : undefined;
        if (!Object.is(untracked(state.customProps[key]), defaultValue)) {
          changed = true;
          state.customProps[key].set(defaultValue);
          if (isPropConfig(cfg) && cfg.event) {
            eventManager.sync(key, cfg.event, defaultValue);
          }
        }
      }
    }

    state.appliedCustomPropKeys.clear();
    for (const key of nextKeys) {
      state.appliedCustomPropKeys.add(key);
    }
  });

  return changed;
}

/**
 * Detach a ref object or invoke a callback ref with `null`.
 */
export function clearRef(ref: Props['ref'] | null, target: HTMLElementLike): void {
  if (!ref) return;
  if (typeof ref === 'function') {
    ref(null);
  } else if (typeof ref === 'object' && 'current' in ref) {
    if (ref.current === target) {
      ref.current = null;
    }
  }
}

/**
 * Update a tracked ref reference, clearing the previous ref if changed.
 * Returns the newly active ref.
 */
export function applyRef(
  target: HTMLElementLike,
  currentRef: Props['ref'] | null,
  ref: Props['ref'],
): Props['ref'] | null {
  const nextRef = ref ?? null;
  if (currentRef !== nextRef) {
    clearRef(currentRef, target);
    if (nextRef) {
      if (typeof nextRef === 'function') {
        nextRef(target);
      } else if (typeof nextRef === 'object' && 'current' in nextRef) {
        nextRef.current = target;
      }
    }
  } else if (nextRef && typeof nextRef === 'object' && 'current' in nextRef) {
    nextRef.current = target;
  }
  return nextRef;
}

/**
 * Apply direct content props (`innerHTML`, `textContent`) to a target element.
 * Returns `true` if direct content was applied.
 */
export function applyDirectContent(target: HTMLElementLike, props: Props): boolean {
  if ('innerHTML' in props && props.innerHTML !== undefined) {
    const nextHtml = String(props.innerHTML);
    if (target.innerHTML !== nextHtml) {
      target.innerHTML = nextHtml;
    }
    return true;
  }

  if ('textContent' in props && props.textContent !== undefined) {
    const nextText = String(props.textContent);
    if (!hasExactTextContent(target, nextText)) {
      target.textContent = nextText;
    }
    return true;
  }

  return false;
}

/**
 * Apply Light DOM content directly from props (`innerHTML`, `textContent`, `content`, `children`).
 */
export function applyLightDomContentDirect(target: HTMLElementLike, props: Props): void {
  const { content, children, innerHTML, textContent } = props;

  // innerHTML takes priority
  if (innerHTML !== undefined) {
    target.innerHTML = innerHTML;
    return;
  }

  // textContent next
  if (textContent !== undefined) {
    target.textContent = textContent;
    return;
  }

  // content/children for Node-based content
  if (!('content' in props) && !('children' in props)) {
    return; // Preserve existing (HTML upgrade)
  }

  const nodeContent = content ?? children;
  const nodes = nodeContent == null ? [] : normalizeChildren(
    Array.isArray(nodeContent) ? nodeContent : [nodeContent],
  );
  target.replaceChildren(...nodes);
}

/**
 * Replace children of `target` with normalized nodes from `nodeContent`.
 */
export function updateContent(target: HTMLElementLike, nodeContent: Props['content']): void {
  const nodes = nodeContent == null ? [] : normalizeChildren(
    Array.isArray(nodeContent) ? nodeContent : [nodeContent],
  );
  target.replaceChildren(...nodes);
}

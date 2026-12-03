import {
  ELEMENT_NODE,
  INTRINSIC_PROPS,
  type IntrinsicElementMeta,
  type ManagedNode,
  normalizeChildren,
  PROPS_CONTROLLER,
  TEXT_NODE,
} from './internal.ts';
import { applyDirectContent, clearRef } from './props.ts';
import type { HTMLElementLike } from './types.ts';

export type ReconcileFn = (
  fromNodes: Node[],
  toNodes: Node[],
  parent: HTMLElementLike,
) => void;

const URL_REFLECTED_PROPS = new Set([
  'href',
  'src',
  'action',
  'cite',
  'data',
  'formAction',
  'poster',
]);

function createEmptyIntrinsicMeta(): IntrinsicElementMeta {
  return {
    props: new Map(),
    inlineEvents: new Map(),
    customListeners: new Map(),
    ref: null,
  };
}

function isStringValueFormElement(localName: string | undefined): boolean {
  return localName === 'input' || localName === 'textarea' || localName === 'select' || localName === 'option';
}

/**
 * Sync DOM attributes from `to` onto `from` (including namespaced attributes like `xlink:href`).
 */
export function morphAttributes(from: Element, to: Element): void {
  // Add/update attributes from 'to'
  for (let i = 0; i < to.attributes.length; i++) {
    const attr = to.attributes[i]!;
    if (attr.namespaceURI) {
      if (from.getAttributeNS(attr.namespaceURI, attr.localName) !== attr.value) {
        from.setAttributeNS(attr.namespaceURI, attr.name, attr.value);
      }
    } else if (from.getAttribute(attr.name) !== attr.value) {
      from.setAttribute(attr.name, attr.value);
    }
  }

  // Remove attributes not in 'to'
  const toRemove: { ns: string | null; name: string; localName: string }[] = [];
  for (let i = 0; i < from.attributes.length; i++) {
    const attr = from.attributes[i]!;
    if (attr.namespaceURI) {
      if (!to.hasAttributeNS(attr.namespaceURI, attr.localName)) {
        toRemove.push({ ns: attr.namespaceURI, name: attr.name, localName: attr.localName });
      }
    } else if (!to.hasAttribute(attr.name)) {
      toRemove.push({ ns: null, name: attr.name, localName: attr.localName });
    }
  }
  for (const attr of toRemove) {
    if (attr.ns) {
      from.removeAttributeNS(attr.ns, attr.localName);
    } else {
      from.removeAttribute(attr.name);
    }
  }
}

function morphIntrinsicNode(
  from: ManagedNode,
  to: ManagedNode,
  reconcileFn: ReconcileFn,
): void {
  const fromMeta = from[INTRINSIC_PROPS];
  const toMeta = to[INTRINSIC_PROPS];
  const fromRecord = from as unknown as Record<string, unknown>;
  const fromEl = from as unknown as Element;

  // 1. Reset previously applied JS properties that are omitted on `to` (before morphAttributes,
  // so switching e.g. `className` -> `class` does not clobber the incoming attribute).
  if (fromMeta) {
    for (const [key, entry] of fromMeta.props) {
      if (!toMeta?.props.has(key)) {
        if (entry.existed) {
          if (!Object.is(fromRecord[key], entry.initialValue)) {
            try {
              fromRecord[key] = entry.initialValue;
            } catch {
              // Ignore read-only properties
            }
          }
        } else {
          delete fromRecord[key];
        }
        fromMeta.props.delete(key);
      }
    }
  }

  // 2. Sync DOM attributes (including style, dataset, SVG attrs, data-*, aria-*)
  morphAttributes(fromEl, to as unknown as Element);

  // 3. Apply present JS properties from `to` (deferring postChildrenProps until after child reconciliation)
  let targetMeta = fromMeta;
  if (toMeta) {
    if (!targetMeta) {
      targetMeta = createEmptyIntrinsicMeta();
      from[INTRINSIC_PROPS] = targetMeta;
    }

    const coerceValueToString = isStringValueFormElement(from.localName);

    for (const [key, entry] of toMeta.props) {
      const existing = targetMeta.props.get(key);
      if (!existing) {
        targetMeta.props.set(key, {
          existed: entry.existed,
          initialValue: entry.initialValue,
          value: entry.value,
        });
      } else {
        existing.value = entry.value;
      }

      if (toMeta.postChildrenProps?.has(key)) {
        continue;
      }

      if (key === 'value' && coerceValueToString) {
        const strValue = String(entry.value);
        if (fromRecord[key] !== strValue) {
          fromRecord[key] = strValue;
        }
        continue;
      }

      if (!Object.is(fromRecord[key], entry.value)) {
        const isUnchangedUrlAttr = URL_REFLECTED_PROPS.has(key) &&
          typeof entry.value === 'string' &&
          fromEl.getAttribute(key.toLowerCase()) === entry.value;
        if (!isUnchangedUrlAttr) {
          try {
            fromRecord[key] = entry.value;
          } catch {
            // Ignore read-only properties
          }
        }
      }
    }
  }

  // 4. Sync inline DOM event handlers (`on*`) and custom `addEventListener` listeners
  const fromEventTarget = from as unknown as EventTarget;
  if (fromMeta) {
    for (const key of fromMeta.inlineEvents.keys()) {
      if (!toMeta?.inlineEvents.has(key)) {
        if (fromRecord[key] !== null) {
          fromRecord[key] = null;
        }
        fromMeta.inlineEvents.delete(key);
      }
    }

    for (const [eventType, oldListener] of fromMeta.customListeners) {
      const nextListener = toMeta?.customListeners.get(eventType);
      if (nextListener !== oldListener) {
        fromEventTarget.removeEventListener(eventType, oldListener);
        fromMeta.customListeners.delete(eventType);
      }
    }
  }

  if (toMeta && targetMeta) {
    for (const [key, handler] of toMeta.inlineEvents) {
      if (fromRecord[key] !== handler) {
        fromRecord[key] = handler;
      }
      targetMeta.inlineEvents.set(key, handler);
    }

    for (const [eventType, listener] of toMeta.customListeners) {
      if (targetMeta.customListeners.get(eventType) !== listener) {
        fromEventTarget.addEventListener(eventType, listener);
        targetMeta.customListeners.set(eventType, listener);
      }
    }
  }

  // 5. Sync ref so it points to the surviving live `from` node (not the discarded `to` node)
  const fromRef = fromMeta?.ref ?? null;
  const toRef = toMeta?.ref ?? null;
  if (fromRef !== toRef) {
    if (fromRef) {
      clearRef(fromRef, from as unknown as HTMLElementLike);
    }
    if (toRef) {
      if (typeof toRef === 'function') {
        toRef(from as unknown as HTMLElementLike);
      } else if (typeof toRef === 'object' && 'current' in toRef) {
        toRef.current = from as unknown as HTMLElementLike;
      }
    }
  } else if (toRef) {
    if (typeof toRef === 'function') {
      toRef(from as unknown as HTMLElementLike);
    } else if (typeof toRef === 'object' && 'current' in toRef) {
      toRef.current = from as unknown as HTMLElementLike;
    }
  }

  if (toMeta && targetMeta) {
    targetMeta.ref = toRef;
    targetMeta.postChildrenProps = toMeta.postChildrenProps ? new Map(toMeta.postChildrenProps) : undefined;
  } else if (fromMeta) {
    delete from[INTRINSIC_PROPS];
  }

  // 6. Recurse children (skip when `from` is a custom element owning its own Light DOM render())
  const fromController = from[PROPS_CONTROLLER];
  const ownsLightDomRender = Boolean(
    fromController &&
      fromController.currentRender !== null &&
      fromController.getRenderTarget() === (from as unknown as HTMLElementLike),
  );
  if (!ownsLightDomRender && (from.hasChildNodes() || to.hasChildNodes())) {
    const prevChildren = Array.from(from.childNodes);
    const nextChildren = Array.from(to.childNodes);
    reconcileFn(prevChildren, nextChildren, from as unknown as HTMLElementLike);
  }

  // 7. Apply post-children properties (e.g. <select value>, <select selectedIndex>, <textarea value>)
  if (toMeta?.postChildrenProps && toMeta.postChildrenProps.size > 0) {
    for (const [key, value] of toMeta.postChildrenProps) {
      if (key === 'value') {
        const strValue = String(value);
        if (fromRecord[key] !== strValue) {
          fromRecord[key] = strValue;
        }
      } else if (!Object.is(fromRecord[key], value)) {
        fromRecord[key] = value;
      }
    }
  }
}

/**
 * Morph a single node in place (updating text, attributes, managed props, and recursing children).
 */
export function morphNode(
  from: ManagedNode,
  to: ManagedNode,
  reconcileFn: ReconcileFn,
): void {
  // Text nodes - just update value
  if (from.nodeType === TEXT_NODE) {
    if (from.nodeValue !== to.nodeValue) {
      from.nodeValue = to.nodeValue;
    }
    return;
  }

  // Element nodes
  if (from.nodeType !== ELEMENT_NODE) return;

  const fromController = from[PROPS_CONTROLLER];
  const toController = to[PROPS_CONTROLLER];

  if (fromController && toController && !from[INTRINSIC_PROPS] && !to[INTRINSIC_PROPS]) {
    const prevProps = fromController.props;
    const props = toController.props;
    const target = from as unknown as HTMLElementLike;

    // Keep controller.props up to date with latest morphed props
    fromController.props = props;

    // Use the target's controller to apply props (correct propsConfig context)
    fromController.applyProps(target, props);

    // Apply ref using target controller's context
    fromController.applyRef(target, props.ref);

    // Apply custom props (signal-backed) to trigger reactive updates.
    // Reactive effects handle re-rendering only when tracked custom props change.
    fromController.applyCustomProps(props);

    // Handle direct content props (innerHTML, textContent) - these replace all children
    if (applyDirectContent(target, props)) {
      return;
    }

    // Recurse children - normalize to ensure all are Node objects.
    // Reconcile when content/children is explicitly provided (including null/undefined/[]),
    // or when previously provided content/textContent/innerHTML was omitted.
    const hasNextContent = 'content' in props || 'children' in props;
    const hadPrevContent = 'content' in prevProps ||
      'children' in prevProps ||
      ('innerHTML' in prevProps && prevProps.innerHTML !== undefined) ||
      ('textContent' in prevProps && prevProps.textContent !== undefined);

    if (hasNextContent) {
      const nextContent = props.content ?? props.children;
      const prevChildren = Array.from(from.childNodes);
      const nextChildren = nextContent == null ? [] : normalizeChildren(
        Array.isArray(nextContent) ? nextContent : [nextContent],
      );

      reconcileFn(prevChildren, nextChildren, target);
    } else if (
      hadPrevContent &&
      (fromController.currentRender === null || fromController.getRenderTarget() !== target)
    ) {
      const prevChildren = Array.from(from.childNodes);
      reconcileFn(prevChildren, [], target);
    }

    // Re-sync deferred <select> value/selectedIndex after option children have been reconciled
    if (from.localName === 'select') {
      if ('value' in props && props.value !== undefined) {
        const nextValue = String(props.value);
        if ((from as unknown as HTMLSelectElement).value !== nextValue) {
          (from as unknown as HTMLSelectElement).value = nextValue;
        }
      }
      if ('selectedIndex' in props && props.selectedIndex !== undefined) {
        const nextIndex = props.selectedIndex as number;
        if ((from as unknown as HTMLSelectElement).selectedIndex !== nextIndex) {
          (from as unknown as HTMLSelectElement).selectedIndex = nextIndex;
        }
      }
    }
  } else if (from[INTRINSIC_PROPS] || to[INTRINSIC_PROPS]) {
    morphIntrinsicNode(from, to, reconcileFn);
  } else {
    // Standard DOM morphing - sync attributes
    morphAttributes(from as unknown as Element, to as unknown as Element);

    // Recurse children
    if (from.hasChildNodes() || to.hasChildNodes()) {
      const prevChildren = Array.from(from.childNodes);
      const nextChildren = Array.from(to.childNodes);
      reconcileFn(prevChildren, nextChildren, from as unknown as HTMLElementLike);
    }
  }
}

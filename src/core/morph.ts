import { ELEMENT_NODE, type ManagedNode, normalizeChildren, PROPS_CONTROLLER, TEXT_NODE } from './internal.ts';
import { applyDirectContent } from './props.ts';
import type { HTMLElementLike } from './types.ts';

export type ReconcileFn = (
  fromNodes: Node[],
  toNodes: Node[],
  parent: HTMLElementLike,
) => void;

/**
 * Sync DOM attributes from `to` onto `from`.
 */
export function morphAttributes(from: Element, to: Element): void {
  // Add/update attributes from 'to'
  for (let i = 0; i < to.attributes.length; i++) {
    const { name, value } = to.attributes[i]!;
    if (from.getAttribute(name) !== value) {
      from.setAttribute(name, value);
    }
  }

  // Remove attributes not in 'to'
  const toRemove: string[] = [];
  for (let i = 0; i < from.attributes.length; i++) {
    const { name } = from.attributes[i]!;
    if (!to.hasAttribute(name)) {
      toRemove.push(name);
    }
  }
  for (const name of toRemove) {
    from.removeAttribute(name);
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

  if (fromController && toController) {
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

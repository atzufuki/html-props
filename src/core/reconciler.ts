import {
  ELEMENT_NODE,
  hasExactTextContent,
  INTRINSIC_PROPS,
  type ManagedNode,
  type Props,
  PROPS_CONTROLLER,
  TEXT_NODE,
} from './internal.ts';
import { morphNode } from './morph.ts';
import { clearRef } from './props.ts';
import type { HTMLElementLike } from './types.ts';

interface IndexBucket {
  indices: number[];
  cursor: number;
}

const constructorIds = new WeakMap<Function, number>();
let nextConstructorId = 1;

function getConstructorId(ctor: unknown): number {
  if (typeof ctor !== 'function') return 0;
  let id = constructorIds.get(ctor);
  if (id === undefined) {
    id = nextConstructorId++;
    constructorIds.set(ctor, id);
  }
  return id;
}

function clearIntrinsicRefsInSubtree(node: ManagedNode | undefined): void {
  if (!node || node.nodeType !== ELEMENT_NODE) return;

  const meta = node[INTRINSIC_PROPS];
  if (meta?.ref) {
    clearRef(meta.ref, node as unknown as HTMLElementLike);
    meta.ref = null;
  }

  const children = node.childNodes;
  if (children && children.length > 0) {
    for (let i = 0; i < children.length; i++) {
      const child = children[i] as unknown as ManagedNode;
      if (child && child.nodeType === ELEMENT_NODE) {
        clearIntrinsicRefsInSubtree(child);
      }
    }
  }
}

const VALID_INPUT_TYPES = new Set([
  'hidden',
  'text',
  'search',
  'tel',
  'url',
  'email',
  'password',
  'date',
  'month',
  'week',
  'time',
  'datetime-local',
  'number',
  'range',
  'color',
  'checkbox',
  'radio',
  'file',
  'submit',
  'image',
  'reset',
  'button',
]);

function getNodeId(node: ManagedNode): string {
  const id = node.id;
  if (id) return id;
  const controller = node[PROPS_CONTROLLER];
  if (controller && !controller.propsApplied) {
    const propId = ('id' in controller.props && controller.props.id !== undefined)
      ? controller.props.id
      : controller.propsState.defaultProps.id;
    if (propId != null && propId !== '') return String(propId);
  }
  return '';
}

function getNodeDatasetKey(node: ManagedNode): string | undefined {
  const datasetKey = node.dataset?.key;
  if (datasetKey) return datasetKey;
  const controller = node[PROPS_CONTROLLER];
  if (controller && (!controller.propsApplied || !node.dataset)) {
    const propsDataset = controller.props.dataset;
    const defaultDataset = controller.propsState.defaultProps.dataset as
      | Record<string, string | undefined>
      | undefined;
    const propsKey = (propsDataset && 'key' in propsDataset) ? propsDataset.key : defaultDataset?.key;
    if (propsKey) return String(propsKey);
  }
  return undefined;
}

function getInputType(node: ManagedNode): string {
  const controller = node[PROPS_CONTROLLER];
  if (controller && !controller.propsApplied) {
    const propType = ('type' in controller.props && controller.props.type !== undefined)
      ? controller.props.type
      : controller.propsState.defaultProps.type;
    if (propType !== undefined) {
      const normalized = String(propType).toLowerCase();
      return VALID_INPUT_TYPES.has(normalized) ? normalized : 'text';
    }
  }
  return node.type ?? '';
}

/**
 * Get the matching key for a node.
 * Priority: id attribute / pending props.id > dataset.key / pending props.dataset.key
 */
export function getNodeKey(node: ManagedNode | null): string | null {
  if (!node) return null;
  const id = getNodeId(node);
  if (id) return `id:${id}`;
  const datasetKey = getNodeDatasetKey(node);
  if (datasetKey) return `key:${datasetKey}`;
  return null;
}

function hasAnyKey(record: Record<string, unknown>): boolean {
  for (const _ in record) {
    return true;
  }
  return false;
}

function shallowRecordEqual(
  a: Record<string, unknown>,
  b: Record<string, unknown>,
): boolean {
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  for (let i = 0; i < aKeys.length; i++) {
    const key = aKeys[i]!;
    if (!Object.prototype.hasOwnProperty.call(b, key) || !Object.is(a[key], b[key])) {
      return false;
    }
  }
  return true;
}

function isPrimitiveOrNil(value: unknown): boolean {
  return value === null || value === undefined || typeof value === 'string' || typeof value === 'number' ||
    typeof value === 'boolean';
}

function isStaticContentValueEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) {
    return isPrimitiveOrNil(a);
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!isPrimitiveOrNil(a[i]) || !Object.is(a[i], b[i])) {
        return false;
      }
    }
    return true;
  }
  return false;
}

function areStaticPropsEqual(prev: Props, next: Props): boolean {
  if (prev === next) return true;
  const prevKeys = Object.keys(prev);
  const nextKeys = Object.keys(next);
  if (prevKeys.length !== nextKeys.length) return false;

  for (let i = 0; i < prevKeys.length; i++) {
    const key = prevKeys[i]!;
    if (!Object.prototype.hasOwnProperty.call(next, key)) return false;

    const prevVal = prev[key];
    const nextVal = next[key];

    if (key === 'dataset' || key === 'style') {
      if (
        prevVal &&
        nextVal &&
        typeof prevVal === 'object' &&
        typeof nextVal === 'object'
      ) {
        if (
          !shallowRecordEqual(
            prevVal as Record<string, unknown>,
            nextVal as Record<string, unknown>,
          )
        ) {
          return false;
        }
        continue;
      }
      if (!Object.is(prevVal, nextVal)) return false;
      continue;
    }

    if (key === 'content' || key === 'children') {
      if (!isStaticContentValueEqual(prevVal, nextVal)) return false;
      continue;
    }

    if (!Object.is(prevVal, nextVal)) return false;
  }

  return true;
}

function isStaticElement(node: ManagedNode | null): boolean {
  return Boolean(
    node &&
      node.nodeType === ELEMENT_NODE &&
      (node.localName === 'link' || node.localName === 'style'),
  );
}

/**
 * Check whether two managed `<link>` or `<style>` nodes are unchanged static nodes
 * and can skip morphing entirely to avoid redundant stylesheet reloads or style recalculation.
 */
function isStaticManagedNodeEqual(
  from: ManagedNode,
  to: ManagedNode,
  fromKey?: string | null,
  toKey?: string | null,
): boolean {
  if (!isStaticElement(from) || from.localName !== to.localName) return false;
  if (from.constructor !== to.constructor) return false;
  if (from.namespaceURI !== to.namespaceURI) return false;
  if (from[INTRINSIC_PROPS] || to[INTRINSIC_PROPS]) return false;

  const fromController = from[PROPS_CONTROLLER];
  const toController = to[PROPS_CONTROLLER];
  if (!fromController || !toController) return false;
  if (!fromController.propsApplied) return false;

  // Custom components with render() or reactive custom props always go through normal morphing
  if (
    typeof (from as { render?: unknown }).render === 'function' ||
    typeof (to as { render?: unknown }).render === 'function'
  ) {
    return false;
  }
  if (hasAnyKey(fromController.propsState.customProps)) return false;

  const resolvedFromKey = fromKey !== undefined ? fromKey : getNodeKey(from);
  const resolvedToKey = toKey !== undefined ? toKey : getNodeKey(to);
  if (resolvedFromKey !== resolvedToKey) return false;

  const toProps = toController.props;
  if (!areStaticPropsEqual(fromController.props, toProps)) return false;

  // Verify live DOM matches the critical static property (guards against imperative DOM mutations)
  if (from.localName === 'link') {
    const expectedHref = toProps.href !== undefined ? toProps.href : toController.propsState.defaultProps.href;
    if (typeof expectedHref === 'string') {
      return from.getAttribute?.('href') === expectedHref;
    }
    if (expectedHref === undefined) {
      return !from.hasAttribute?.('href');
    }
    return false;
  }

  // from.localName === 'style'
  if ('innerHTML' in toProps && toProps.innerHTML !== undefined) {
    return from.innerHTML === String(toProps.innerHTML);
  }
  if ('textContent' in toProps && toProps.textContent !== undefined) {
    return hasExactTextContent(from, String(toProps.textContent));
  }
  if ('content' in toProps || 'children' in toProps) {
    const nextContent = toProps.content ?? toProps.children;
    if (nextContent == null) {
      return from.childNodes.length === 0;
    }
    if (typeof nextContent === 'string' || typeof nextContent === 'number') {
      return hasExactTextContent(from, String(nextContent));
    }
    if (Array.isArray(nextContent)) {
      let expected = '';
      for (let i = 0; i < nextContent.length; i++) {
        const item = nextContent[i];
        if (typeof item === 'string' || typeof item === 'number') {
          expected += String(item);
        }
      }
      return from.textContent === expected;
    }
    return false;
  }

  return from.childNodes.length === 0;
}

function collectDescendantIdsFromManagedContent(
  content: unknown,
  ids: string[],
): void {
  if (content == null || typeof content !== 'object') return;
  if (Array.isArray(content)) {
    for (let i = 0; i < content.length; i++) {
      collectDescendantIdsFromManagedContent(content[i], ids);
    }
    return;
  }
  if ('nodeType' in content) {
    const child = content as ManagedNode;
    if (child.nodeType === ELEMENT_NODE) {
      const childId = getNodeId(child);
      if (childId) {
        ids.push(childId);
      }
      collectDescendantIds(child, ids);
    }
  }
}

function collectDescendantIds(node: ManagedNode, ids: string[]): void {
  if (node.isConnected) {
    if (
      node.querySelectorAll &&
      (node.childElementCount === undefined || node.childElementCount > 0)
    ) {
      const elements = node.querySelectorAll('[id]');
      for (let i = 0; i < elements.length; i++) {
        const id = elements[i]!.id;
        if (id) ids.push(id);
      }
    }
    return;
  }

  // Unconnected node: inspect live element children (which may include unconnected managed nodes
  // whose deferred `id` lives in controller.props until connectedCallback() runs).
  const childNodes = node.childNodes;
  if (childNodes && childNodes.length > 0) {
    for (let i = 0; i < childNodes.length; i++) {
      const child = childNodes[i] as unknown as ManagedNode;
      if (child && child.nodeType === ELEMENT_NODE) {
        const childId = getNodeId(child);
        if (childId) ids.push(childId);
        collectDescendantIds(child, ids);
      }
    }
  }

  // Unconnected HTMLPropsMixin nodes hold declarative children in props.content / props.children
  // until connectedCallback() runs; inspect them when no live element children exist yet.
  const controller = node[PROPS_CONTROLLER];
  if (
    controller &&
    (node.childElementCount === undefined || node.childElementCount === 0)
  ) {
    const nextContent = controller.props.content ?? controller.props.children;
    if (nextContent != null) {
      collectDescendantIdsFromManagedContent(nextContent, ids);
    }
  }
}

/**
 * Get all descendant IDs as an Array.
 */
function getIdArray(node: ManagedNode): string[] {
  const ids: string[] = [];
  collectDescendantIds(node, ids);
  return ids;
}

/**
 * Lazily build an inverted index from descendant ID -> ascending unmatched `fromIdx` list.
 */
function buildDescendantIdMap(
  fromChildren: ManagedNode[],
  unmatchedFrom: Set<number>,
): Map<string, number[]> {
  const idMap = new Map<string, number[]>();
  for (const fromIdx of unmatchedFrom) {
    const node = fromChildren[fromIdx];
    if (
      !node ||
      node.nodeType !== ELEMENT_NODE ||
      !node.querySelectorAll ||
      node.childElementCount === 0
    ) {
      continue;
    }

    const elements = node.querySelectorAll('[id]');
    for (let i = 0; i < elements.length; i++) {
      const id = elements[i]!.id;
      if (!id) continue;
      let list = idMap.get(id);
      if (!list) {
        list = [fromIdx];
        idMap.set(id, list);
      } else if (list[list.length - 1] !== fromIdx) {
        list.push(fromIdx);
      }
    }
  }
  return idMap;
}

function getPhase4BucketKey(node: ManagedNode | null): string | null {
  if (!node) return null;
  if (node.nodeType === TEXT_NODE) return '#text';
  if (node.nodeType === ELEMENT_NODE && node.localName) {
    const ctorId = getConstructorId(node.constructor);
    const managed = node[PROPS_CONTROLLER] ? (node[INTRINSIC_PROPS] ? 2 : 1) : 0;
    const ns = node.namespaceURI ?? '';
    if (node.localName === 'input') {
      return `input:${ctorId}:${managed}:${ns}:${getInputType(node)}`;
    }
    return `el:${ctorId}:${managed}:${ns}:${node.localName}`;
  }
  return null;
}

/**
 * Check if two nodes match for morphing purposes.
 * Returns: 'equal' | 'same' | 'none'
 */
export function matchNodes(
  from: ManagedNode | null,
  to: ManagedNode | null,
  fromKey?: string | null,
  toKey?: string | null,
): 'equal' | 'same' | 'none' {
  if (!from || !to) return 'none';

  // Same object reference
  if (from === to) return 'equal';

  // Must be same node type
  if (from.nodeType !== to.nodeType) return 'none';

  // If both have keys but they differ, don't match
  // This prevents morphing between different keyed elements (e.g., empty state -> task card)
  const resolvedFromKey = fromKey !== undefined ? fromKey : getNodeKey(from);
  const resolvedToKey = toKey !== undefined ? toKey : getNodeKey(to);
  if (resolvedFromKey && resolvedToKey && resolvedFromKey !== resolvedToKey) return 'none';

  // Text nodes - can morph by updating nodeValue
  if (from.nodeType === TEXT_NODE) {
    if (from.nodeValue === to.nodeValue) return 'equal';
    return 'same';
  }

  // Element nodes - check tag name, constructor, namespace, and management compatibility
  if (from.nodeType === ELEMENT_NODE) {
    if (from.localName !== to.localName) return 'none';
    if (from.constructor !== to.constructor) return 'none';
    if (from.namespaceURI !== to.namespaceURI) return 'none';

    const fromController = from[PROPS_CONTROLLER];
    const toController = to[PROPS_CONTROLLER];
    if (Boolean(fromController) !== Boolean(toController)) return 'none';
    if (fromController && Boolean(from[INTRINSIC_PROPS]) !== Boolean(to[INTRINSIC_PROPS])) {
      return 'none';
    }

    // For inputs, also check type attribute
    if (from.localName === 'input' && getInputType(from) !== getInputType(to)) {
      return 'none';
    }

    // If managed by PROPS_CONTROLLER (and not string-tag intrinsic JSX), check static
    // <link>/<style> equality first; otherwise return 'same' so props-based updates run.
    if (fromController && !from[INTRINSIC_PROPS]) {
      if (isStaticManagedNodeEqual(from, to, resolvedFromKey, resolvedToKey)) {
        return 'equal';
      }
      return 'same';
    }

    // Intrinsic JSX elements carry live JS properties, event handlers, and refs that
    // isEqualNode() does not inspect; always morph them so closures/refs/form state stay fresh.
    if (from[INTRINSIC_PROPS] || to[INTRINSIC_PROPS]) {
      return 'same';
    }

    // For standard DOM elements, use isEqualNode
    if (from.isEqualNode(to as unknown as Node)) return 'equal';

    return 'same';
  }

  return 'none';
}

/**
 * Find the longest increasing subsequence indices.
 * Used to minimize DOM move operations.
 */
export function longestIncreasingSubsequence(
  sequence: (number | undefined)[],
): number[] {
  const n = sequence.length;
  if (n === 0) return [];

  const smallestEnding: number[] = [];
  const indices: number[] = [];
  const prev: number[] = new Array(n);

  for (let i = 0; i < n; i++) {
    const val = sequence[i];
    if (val === undefined) continue;

    // Binary search
    let left = 0;
    let right = smallestEnding.length;
    while (left < right) {
      const mid = Math.floor((left + right) / 2);
      if (smallestEnding[mid]! < val) left = mid + 1;
      else right = mid;
    }

    prev[i] = left > 0 ? indices[left - 1]! : -1;
    smallestEnding[left] = val;
    indices[left] = i;
  }

  // Reconstruct LIS
  const result: number[] = [];
  let idx = indices[smallestEnding.length - 1];
  while (idx !== undefined && idx >= 0) {
    result.push(idx);
    idx = prev[idx];
  }
  return result.reverse();
}

/**
 * Reconcile `fromNodes` into `toNodes` under `parent` with minimal DOM mutations.
 */
export function reconcile(
  fromNodes: Node[],
  toNodes: Node[],
  parent: HTMLElementLike,
): void {
  const fromChildren = fromNodes as unknown as ManagedNode[];
  const toChildren = toNodes as unknown as ManagedNode[];

  const fromLen = fromChildren.length;
  const toLen = toChildren.length;

  // Fast path: clearing all children
  if (toLen === 0) {
    for (let i = 0; i < fromLen; i++) {
      const node = fromChildren[i];
      if (node?.parentNode) {
        node.remove?.();
        clearIntrinsicRefsInSubtree(node);
      }
    }
    return;
  }

  // Fast path: mounting into an empty list
  if (fromLen === 0) {
    const insertionPoint: Node | null = parent.firstChild;
    for (let i = 0; i < toLen; i++) {
      parent.insertBefore(toChildren[i] as unknown as Node, insertionPoint);
    }
    return;
  }

  // Track matches: toIndex -> fromIndex
  const matches: (number | undefined)[] = new Array(toLen);
  const operations: ('equal' | 'same' | 'new')[] = new Array(toLen);

  // Track unmatched from indices in ascending order and build O(1) key index
  const unmatchedFrom = new Set<number>();
  const fromKeys: (string | null)[] = new Array(fromLen);
  const fromKeyMap = new Map<string, number | IndexBucket>();

  for (let fromIdx = 0; fromIdx < fromLen; fromIdx++) {
    unmatchedFrom.add(fromIdx);
    const key = getNodeKey(fromChildren[fromIdx]);
    fromKeys[fromIdx] = key;
    if (key) {
      const existing = fromKeyMap.get(key);
      if (existing === undefined) {
        fromKeyMap.set(key, fromIdx);
      } else if (typeof existing === 'number') {
        fromKeyMap.set(key, { indices: [existing, fromIdx], cursor: 0 });
      } else {
        existing.indices.push(fromIdx);
      }
    }
  }

  let unmatchedToCount = toLen;
  const toKeys: (string | null)[] = new Array(toLen);

  // ===== PHASE 1: Indexed O(N) match by exact key/id =====
  if (fromKeyMap.size > 0) {
    for (let toIdx = 0; toIdx < toLen; toIdx++) {
      const toNode = toChildren[toIdx];
      const toKey = getNodeKey(toNode);
      toKeys[toIdx] = toKey;
      if (!toKey) continue;

      const entry = fromKeyMap.get(toKey);
      if (entry === undefined) continue;

      if (typeof entry === 'number') {
        const match = matchNodes(fromChildren[entry], toNode, toKey, toKey);
        if (match !== 'none') {
          matches[toIdx] = entry;
          operations[toIdx] = match;
          unmatchedFrom.delete(entry);
          fromKeyMap.delete(toKey);
          unmatchedToCount--;
        }
      } else {
        const { indices } = entry;
        while (entry.cursor < indices.length && !unmatchedFrom.has(indices[entry.cursor]!)) {
          entry.cursor++;
        }

        for (let i = entry.cursor; i < indices.length; i++) {
          const fromIdx = indices[i]!;
          if (!unmatchedFrom.has(fromIdx)) continue;

          const match = matchNodes(fromChildren[fromIdx], toNode, toKey, toKey);
          if (match !== 'none') {
            matches[toIdx] = fromIdx;
            operations[toIdx] = match;
            unmatchedFrom.delete(fromIdx);
            unmatchedToCount--;
            if (i === entry.cursor) {
              entry.cursor++;
            }
            break;
          }
        }

        if (entry.cursor >= indices.length) {
          fromKeyMap.delete(toKey);
        }
      }
    }
  } else {
    for (let toIdx = 0; toIdx < toLen; toIdx++) {
      toKeys[toIdx] = getNodeKey(toChildren[toIdx]);
    }
  }

  // Only run fallback phases when unmatched nodes remain on both sides
  if (unmatchedFrom.size > 0 && unmatchedToCount > 0) {
    let hasUnkeyedUnmatchedFrom = false;
    let hasUnmatchedFromElement = false;
    for (const fromIdx of unmatchedFrom) {
      if (!fromKeys[fromIdx]) {
        hasUnkeyedUnmatchedFrom = true;
      }
      if (fromChildren[fromIdx]?.nodeType === ELEMENT_NODE) {
        hasUnmatchedFromElement = true;
      }
      if (hasUnkeyedUnmatchedFrom && hasUnmatchedFromElement) break;
    }

    let hasUnkeyedUnmatchedTo = false;
    for (let toIdx = 0; toIdx < toLen; toIdx++) {
      if (matches[toIdx] === undefined && !toKeys[toIdx]) {
        hasUnkeyedUnmatchedTo = true;
        break;
      }
    }

    // If every remaining unmatched node on both sides is keyed, no further match is possible
    // because differing keys never match and identical keys already failed matchNodes in Phase 1.
    if (hasUnkeyedUnmatchedFrom || hasUnkeyedUnmatchedTo) {
      // ===== PHASE 2: Lazy match by descendant IDs (Idiomorph-inspired) =====
      if (hasUnmatchedFromElement) {
        let fromDescendantIdMap: Map<string, number[]> | null = null;

        for (let toIdx = 0; toIdx < toLen; toIdx++) {
          if (unmatchedFrom.size === 0) break;
          if (matches[toIdx] !== undefined) continue;
          if (toKeys[toIdx] && !hasUnkeyedUnmatchedFrom) continue;

          const toNode = toChildren[toIdx];
          if (!toNode || toNode.nodeType !== ELEMENT_NODE) continue;

          const toIdArray = getIdArray(toNode);
          if (toIdArray.length === 0) continue;

          // Lazily scan descendant IDs only on remaining unmatched `from` elements
          if (fromDescendantIdMap === null) {
            fromDescendantIdMap = buildDescendantIdMap(fromChildren, unmatchedFrom);
          }
          if (fromDescendantIdMap.size === 0) break;

          let bestFromIdx = Infinity;
          let bestMatch: 'equal' | 'same' | null = null;

          for (let i = 0; i < toIdArray.length; i++) {
            const candidates = fromDescendantIdMap.get(toIdArray[i]!);
            if (!candidates) continue;

            for (let j = 0; j < candidates.length; j++) {
              const fromIdx = candidates[j]!;
              if (fromIdx >= bestFromIdx) break;
              if (!unmatchedFrom.has(fromIdx)) continue;

              const match = matchNodes(fromChildren[fromIdx], toNode, fromKeys[fromIdx], toKeys[toIdx]);
              if (match !== 'none') {
                bestFromIdx = fromIdx;
                bestMatch = match;
                break;
              }
            }
          }

          if (bestMatch !== null) {
            matches[toIdx] = bestFromIdx;
            operations[toIdx] = bestMatch;
            unmatchedFrom.delete(bestFromIdx);
            unmatchedToCount--;
          }
        }
      }

      // ===== PHASE 3: Match by structural equality (isEqualNode / static managed nodes) =====
      if (unmatchedFrom.size > 0 && unmatchedToCount > 0) {
        for (let toIdx = 0; toIdx < toLen; toIdx++) {
          if (unmatchedFrom.size === 0) break;
          if (matches[toIdx] !== undefined) continue;
          if (toKeys[toIdx] && !hasUnkeyedUnmatchedFrom) continue;

          const toNode = toChildren[toIdx];
          if (!toNode) continue;

          const toIsManaged = Boolean(toNode[PROPS_CONTROLLER]);
          const toIsIntrinsic = Boolean(toNode[INTRINSIC_PROPS]);
          const toIsStaticManaged = toIsManaged && !toIsIntrinsic && isStaticElement(toNode);
          if ((toIsManaged && !toIsStaticManaged) || toIsIntrinsic) continue;

          for (const fromIdx of unmatchedFrom) {
            const fromNode = fromChildren[fromIdx];
            if (!fromNode) continue;

            if (toIsStaticManaged) {
              if (isStaticManagedNodeEqual(fromNode, toNode, fromKeys[fromIdx], toKeys[toIdx])) {
                matches[toIdx] = fromIdx;
                operations[toIdx] = 'equal';
                unmatchedFrom.delete(fromIdx);
                unmatchedToCount--;
                break;
              }
            } else {
              if (fromNode[PROPS_CONTROLLER] || fromNode[INTRINSIC_PROPS]) continue;
              if (fromNode.constructor !== toNode.constructor) continue;
              if (fromNode.namespaceURI !== toNode.namespaceURI) continue;
              if (fromKeys[fromIdx] && toKeys[toIdx] && fromKeys[fromIdx] !== toKeys[toIdx]) continue;
              if (fromNode.isEqualNode?.(toNode as unknown as Node)) {
                matches[toIdx] = fromIdx;
                operations[toIdx] = 'equal';
                unmatchedFrom.delete(fromIdx);
                unmatchedToCount--;
                break;
              }
            }
          }
        }
      }

      // ===== PHASE 4: Indexed match by tag name / node type =====
      if (unmatchedFrom.size > 0 && unmatchedToCount > 0) {
        const fromTypeMap = new Map<string, IndexBucket>();
        for (const fromIdx of unmatchedFrom) {
          const bucketKey = getPhase4BucketKey(fromChildren[fromIdx]);
          if (!bucketKey) continue;
          let bucket = fromTypeMap.get(bucketKey);
          if (!bucket) {
            bucket = { indices: [fromIdx], cursor: 0 };
            fromTypeMap.set(bucketKey, bucket);
          } else {
            bucket.indices.push(fromIdx);
          }
        }

        for (let toIdx = 0; toIdx < toLen; toIdx++) {
          if (unmatchedFrom.size === 0) break;
          if (matches[toIdx] !== undefined) continue;
          if (toKeys[toIdx] && !hasUnkeyedUnmatchedFrom) continue;

          const toNode = toChildren[toIdx];
          const bucketKey = getPhase4BucketKey(toNode);

          if (!bucketKey) {
            // Non-element/non-text nodes only match by exact reference
            for (const fromIdx of unmatchedFrom) {
              if (fromChildren[fromIdx] === toNode) {
                matches[toIdx] = fromIdx;
                operations[toIdx] = 'equal';
                unmatchedFrom.delete(fromIdx);
                unmatchedToCount--;
                break;
              }
            }
            continue;
          }

          const bucket = fromTypeMap.get(bucketKey);
          if (!bucket) continue;

          const { indices } = bucket;
          while (bucket.cursor < indices.length && !unmatchedFrom.has(indices[bucket.cursor]!)) {
            bucket.cursor++;
          }

          for (let i = bucket.cursor; i < indices.length; i++) {
            const fromIdx = indices[i]!;
            if (!unmatchedFrom.has(fromIdx)) continue;

            const match = matchNodes(fromChildren[fromIdx], toNode, fromKeys[fromIdx], toKeys[toIdx]);
            if (match !== 'none') {
              matches[toIdx] = fromIdx;
              operations[toIdx] = match;
              unmatchedFrom.delete(fromIdx);
              unmatchedToCount--;
              if (i === bucket.cursor) {
                bucket.cursor++;
              }
              break;
            }
          }
        }
      }
    }
  }

  // Mark unmatched to nodes as 'new'
  for (let toIdx = 0; toIdx < toLen; toIdx++) {
    if (matches[toIdx] === undefined) {
      operations[toIdx] = 'new';
    }
  }

  // ===== Remove unmatched from nodes =====
  for (const fromIdx of unmatchedFrom) {
    const node = fromChildren[fromIdx];
    if (node?.parentNode) {
      node.remove?.();
      clearIntrinsicRefsInSubtree(node);
    }
  }

  // ===== Find LIS to minimize moves =====
  const lisIndices = longestIncreasingSubsequence(matches);
  const shouldNotMove = new Set<number>();
  for (const lisIdx of lisIndices) {
    const fromIdx = matches[lisIdx];
    if (fromIdx !== undefined) {
      shouldNotMove.add(fromIdx);
    }
  }

  // ===== Apply changes in order =====
  let insertionPoint: Node | null = parent.firstChild;

  for (let toIdx = 0; toIdx < toLen; toIdx++) {
    const toNode = toChildren[toIdx];
    const fromIdx = matches[toIdx];
    const operation = operations[toIdx];

    if (operation === 'new') {
      parent.insertBefore(toNode as unknown as Node, insertionPoint);
      insertionPoint = toNode.nextSibling;
    } else if (fromIdx !== undefined) {
      const fromNode = fromChildren[fromIdx];

      // Move if not in LIS
      if (!shouldNotMove.has(fromIdx)) {
        if ((fromNode as unknown as Node) !== insertionPoint) {
          parent.insertBefore(fromNode as unknown as Node, insertionPoint);
        }
      }

      // Morph the node if not equal
      if (operation === 'same') {
        morphNode(fromNode, toNode, reconcile);
      }

      insertionPoint = fromNode.nextSibling;
    }
  }
}

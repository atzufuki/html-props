import { ELEMENT_NODE, type ManagedNode, PROPS_CONTROLLER, TEXT_NODE } from './internal.ts';
import { morphNode } from './morph.ts';
import type { HTMLElementLike } from './types.ts';

/**
 * Get the matching key for a node.
 * Priority: id attribute > dataset.key > props.dataset.key
 */
export function getNodeKey(node: ManagedNode | null): string | null {
  if (!node) return null;
  if (node.id) return `id:${node.id}`;
  if (node.dataset?.key) return `key:${node.dataset.key}`;
  const propsKey = node[PROPS_CONTROLLER]?.props?.dataset?.key;
  if (propsKey) {
    return `key:${propsKey}`;
  }
  return null;
}

/**
 * Get all descendant IDs as a Set (for matching by child IDs).
 */
function getIdSet(node: ManagedNode): Set<string> {
  const ids = new Set<string>();
  if (node.querySelectorAll) {
    const elements = Array.from(node.querySelectorAll('[id]'));
    for (const el of elements) {
      if (el.id) ids.add(el.id);
    }
  }
  return ids;
}

/**
 * Get all descendant IDs as an Array.
 */
function getIdArray(node: ManagedNode): string[] {
  const ids: string[] = [];
  if (node.querySelectorAll) {
    const elements = Array.from(node.querySelectorAll('[id]'));
    for (const el of elements) {
      if (el.id) ids.push(el.id);
    }
  }
  return ids;
}

/**
 * Check if two nodes match for morphing purposes.
 * Returns: 'equal' | 'same' | 'none'
 */
export function matchNodes(
  from: ManagedNode | null,
  to: ManagedNode | null,
): 'equal' | 'same' | 'none' {
  if (!from || !to) return 'none';

  // Same object reference
  if (from === to) return 'equal';

  // Must be same node type
  if (from.nodeType !== to.nodeType) return 'none';

  // If both have keys but they differ, don't match
  // This prevents morphing between different keyed elements (e.g., empty state -> task card)
  const fromKey = getNodeKey(from);
  const toKey = getNodeKey(to);
  if (fromKey && toKey && fromKey !== toKey) return 'none';

  // Text nodes - can morph by updating nodeValue
  if (from.nodeType === TEXT_NODE) {
    if (from.nodeValue === to.nodeValue) return 'equal';
    return 'same';
  }

  // Element nodes - check tag name
  if (from.nodeType === ELEMENT_NODE) {
    if (from.localName !== to.localName) return 'none';

    // For inputs, also check type attribute
    if (from.localName === 'input' && from.type !== to.type) {
      return 'none';
    }

    // If either has PROPS_CONTROLLER, always return 'same' to trigger morphNode
    // This ensures props-based content updates work correctly
    if (from[PROPS_CONTROLLER] || to[PROPS_CONTROLLER]) {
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

  // Build ID sets for from nodes (for matching by descendant IDs)
  const fromIdSets = new Map<ManagedNode, Set<string>>();
  for (const node of fromChildren) {
    if (node?.nodeType === ELEMENT_NODE) {
      fromIdSets.set(node, getIdSet(node));
    }
  }

  // Track matches: toIndex -> fromIndex
  const matches: (number | undefined)[] = new Array(toChildren.length);
  const operations: ('equal' | 'same' | 'new')[] = new Array(toChildren.length);

  // Track which from nodes have been matched
  const unmatchedFrom = new Set<number>(fromChildren.map((_, i) => i));

  // ===== PHASE 1: Match by exact key/id =====
  for (let toIdx = 0; toIdx < toChildren.length; toIdx++) {
    const toNode = toChildren[toIdx];
    const toKey = getNodeKey(toNode);
    if (!toKey) continue;

    for (const fromIdx of unmatchedFrom) {
      const fromNode = fromChildren[fromIdx];
      const fromKey = getNodeKey(fromNode);

      if (toKey === fromKey) {
        const match = matchNodes(fromNode, toNode);
        if (match !== 'none') {
          matches[toIdx] = fromIdx;
          operations[toIdx] = match;
          unmatchedFrom.delete(fromIdx);
          break;
        }
      }
    }
  }

  // ===== PHASE 2: Match by descendant IDs (Idiomorph-inspired) =====
  for (let toIdx = 0; toIdx < toChildren.length; toIdx++) {
    if (matches[toIdx] !== undefined) continue;

    const toNode = toChildren[toIdx];
    if (!toNode || toNode.nodeType !== ELEMENT_NODE) continue;

    const toIdArray = getIdArray(toNode);
    if (toIdArray.length === 0) continue;

    for (const fromIdx of unmatchedFrom) {
      const fromNode = fromChildren[fromIdx];
      const fromIdSet = fromIdSets.get(fromNode);

      if (fromIdSet && fromIdSet.size > 0) {
        const hasMatchingId = toIdArray.some((id) => fromIdSet.has(id));
        if (hasMatchingId) {
          const match = matchNodes(fromNode, toNode);
          if (match !== 'none') {
            matches[toIdx] = fromIdx;
            operations[toIdx] = match;
            unmatchedFrom.delete(fromIdx);
            break;
          }
        }
      }
    }
  }

  // ===== PHASE 3: Match by isEqualNode =====
  // Skip this phase for nodes with PROPS_CONTROLLER - they need morphing even if DOM looks equal
  for (let toIdx = 0; toIdx < toChildren.length; toIdx++) {
    if (matches[toIdx] !== undefined) continue;

    const toNode = toChildren[toIdx];
    if (!toNode || toNode[PROPS_CONTROLLER]) continue;

    for (const fromIdx of unmatchedFrom) {
      const fromNode = fromChildren[fromIdx];
      if (!fromNode || fromNode[PROPS_CONTROLLER]) continue;

      if (fromNode.isEqualNode?.(toNode as unknown as Node)) {
        matches[toIdx] = fromIdx;
        operations[toIdx] = 'equal';
        unmatchedFrom.delete(fromIdx);
        break;
      }
    }
  }

  // ===== PHASE 4: Match by tag name / node type =====
  for (let toIdx = 0; toIdx < toChildren.length; toIdx++) {
    if (matches[toIdx] !== undefined) continue;

    const toNode = toChildren[toIdx];

    for (const fromIdx of unmatchedFrom) {
      const fromNode = fromChildren[fromIdx];
      const match = matchNodes(fromNode, toNode);

      if (match !== 'none') {
        matches[toIdx] = fromIdx;
        operations[toIdx] = match;
        unmatchedFrom.delete(fromIdx);
        break;
      }
    }
  }

  // Mark unmatched to nodes as 'new'
  for (let toIdx = 0; toIdx < toChildren.length; toIdx++) {
    if (matches[toIdx] === undefined) {
      operations[toIdx] = 'new';
    }
  }

  // ===== Remove unmatched from nodes =====
  for (const fromIdx of unmatchedFrom) {
    const node = fromChildren[fromIdx];
    if (node?.parentNode) {
      node.remove?.();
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

  for (let toIdx = 0; toIdx < toChildren.length; toIdx++) {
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

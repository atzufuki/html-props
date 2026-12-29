import type { Signal } from '@html-props/signals';
import type { HTMLElementLike, PropsConfig, StyleProp } from './types.ts';

// Unique symbols to avoid any property name conflicts
export const PROPS_CONTROLLER = Symbol.for('html-props:controller');
export const HTML_PROPS_MIXIN = Symbol.for('html-props:mixin');
export const INTRINSIC_PROPS = Symbol.for('html-props:intrinsic');

export const ELEMENT_NODE = 1;
export const TEXT_NODE = 3;

/** Tracked metadata for a JS property applied to an intrinsic JSX element */
export interface IntrinsicTrackedProp {
  existed: boolean;
  initialValue: unknown;
  value: unknown;
}

/** Metadata attached to intrinsic JSX elements so reconciliation can morph live state */
export interface IntrinsicElementMeta {
  props: Map<string, IntrinsicTrackedProp>;
  inlineEvents: Map<string, unknown>;
  customListeners: Map<string, EventListener>;
  ref: Props['ref'] | null;
  postChildrenProps?: Map<string, unknown>;
}

/** Props passed to constructor or applyProps */
export interface Props {
  ref?:
    | ((el: HTMLElementLike | null) => void)
    | {
      current: HTMLElementLike | null;
    }
    | null;
  style?: StyleProp;
  dataset?: Record<string, string | undefined>;
  innerHTML?: string;
  textContent?: string;
  children?: Node | Node[] | null;
  content?: Node | Node[] | null;
  [key: string]: unknown;
}

/** Tracked metadata for a previously applied rest property */
export interface TrackedRestProp {
  existed: boolean;
  value: unknown;
  attrName: string;
  hadAttr: boolean;
  addedAttr: string | null;
}

/** Tracked style state for an element */
export interface StyleState {
  appliedKeys: Set<string>;
  appliedString: boolean;
}

/** Internal prop tracking state owned by a controller */
export interface PropsState {
  propsConfig: PropsConfig | null;
  customProps: Record<string, Signal<unknown>>;
  defaultProps: Record<string, unknown>;
  styleState: StyleState;
  appliedDatasetKeys: Set<string>;
  appliedEventKeys: Set<string>;
  appliedRestProps: Map<string, TrackedRestProp>;
  appliedCustomPropKeys: Set<string>;
}

/** Minimal internal controller contract used by reconciler and morpher */
export interface ManagedController {
  props: Props;
  currentRender: Node | Node[] | null;
  propsState: PropsState;
  propsApplied: boolean;
  getRenderTarget(): HTMLElementLike;
  applyProps(target: HTMLElementLike, props?: Props): void;
  applyRef(target: HTMLElementLike, ref: Props['ref']): void;
  applyCustomProps(props: Props): boolean;
}

/** Node that may have a PropsController or intrinsic JSX metadata attached */
export interface ManagedNode {
  [PROPS_CONTROLLER]?: ManagedController;
  [INTRINSIC_PROPS]?: IntrinsicElementMeta;
  nodeType: number;
  nodeValue: string | null;
  isConnected?: boolean;
  dataset?: DOMStringMap;
  id?: string;
  localName?: string;
  namespaceURI?: string | null;
  type?: string;
  attributes?: NamedNodeMap;
  childElementCount?: number;
  innerHTML?: string;
  textContent?: string | null;
  getAttribute?(name: string): string | null;
  hasAttribute?(name: string): boolean;
  querySelectorAll?(selectors: string): NodeListOf<Element>;
  hasChildNodes(): boolean;
  childNodes: NodeListOf<ChildNode>;
  firstChild: ChildNode | null;
  parentNode: ParentNode | null;
  nextSibling: ChildNode | null;
  isEqualNode(otherNode: Node | null): boolean;
  remove?(): void;
}

/**
 * Check whether `target` already contains a single Text node with exact value `text`
 * (or has no children when `text === ''`).
 */
export function hasExactTextContent(
  target: Pick<ManagedNode, 'childNodes' | 'firstChild'>,
  text: string,
): boolean {
  if (text === '') {
    return target.childNodes.length === 0;
  }
  return (
    target.childNodes.length === 1 &&
    target.firstChild?.nodeType === TEXT_NODE &&
    target.firstChild.nodeValue === text
  );
}

/**
 * Normalize children array: filter out null/undefined/boolean and convert strings/numbers to text nodes.
 */
export function normalizeChildren(items: unknown[]): Node[] {
  const result: Node[] = [];
  for (const item of items) {
    if (
      item === null || item === undefined || item === true || item === false
    ) {
      continue;
    }
    if (typeof item === 'string' || typeof item === 'number') {
      result.push(document.createTextNode(String(item)));
    } else if (item instanceof Node) {
      result.push(item);
    }
  }
  return result;
}

/**
 * Detect third-party template results (Lit, FAST, tagged templates) that should not be
 * treated as raw DOM nodes by html-props rendering.
 */
export function isTemplateResult(value: unknown): boolean {
  return Boolean(
    value &&
      typeof value === 'object' && (
        '_$litType$' in value || // Lit template result
        'create' in value || // FAST template result
        'strings' in value // Tagged template result
      ),
  );
}

/**
 * Check whether a property name follows the native DOM inline event handler convention (`on*`).
 */
export function isEventHandlerKey(key: string): boolean {
  return key.startsWith('on') && key.length > 2;
}

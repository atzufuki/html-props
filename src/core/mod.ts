/**
 * `@html-props/core` public v1 API surface.
 *
 * Internal controller, reconciliation, morphing, style, attribute, and event
 * helpers are intentionally kept private to this package.
 *
 * @module
 */

export { HTMLPropsMixin } from './mixin.ts';
export type { HTMLPropsElementConstructor } from './mixin.ts';

export { prop } from './prop.ts';

export { createRef, ref } from './ref.ts';
export type { RefObject } from './ref.ts';

export type {
  Constructor,
  ConstructorType,
  CSSStyleObject,
  HTMLElementLike,
  HTMLProps,
  HTMLPropsInterface,
  InferConstructorProps,
  InferProps,
  InferPropType,
  NativePropertyType,
  Prop,
  PropConfig,
  PropsConfig,
  PropsConfigValidator,
  PropType,
  StyleProp,
  TypedPropConfig,
} from './types.ts';

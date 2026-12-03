import {
  type HTMLPropsElementConstructor,
  HTMLPropsMixin,
  type InferConstructorProps,
  type InferProps,
  type Prop,
  prop,
} from '@html-props/core';
import { Alignment } from './stack.ts';

type ContainerStyleProp =
  | 'width'
  | 'height'
  | 'padding'
  | 'margin'
  | 'backgroundColor'
  | 'border'
  | 'borderRadius'
  | 'boxShadow';

const config: {
  width: Prop<string>;
  height: Prop<string>;
  padding: Prop<string>;
  margin: Prop<string>;
  color: Prop<string>;
  border: Prop<string>;
  radius: Prop<string>;
  alignment: Prop<string>;
  shadow: Prop<string>;
  style: { boxSizing: string };
} = {
  width: prop(''),
  height: prop(''),
  padding: prop(''),
  margin: prop(''),
  color: prop(''),
  border: prop(''),
  radius: prop(''),
  alignment: prop(''),
  shadow: prop(''),
  style: { boxSizing: 'border-box' },
};

const ContainerBase:
  & HTMLPropsElementConstructor<
    typeof HTMLElement,
    InferConstructorProps<typeof config>,
    InferProps<typeof config>
  >
  & Pick<typeof HTMLElement, keyof typeof HTMLElement> = HTMLPropsMixin(HTMLElement, config);

export class Container extends ContainerBase {
  private _appliedStyles = new Map<ContainerStyleProp, string>();
  private _appliedPlaceItems: string | null = null;

  private syncStyle(prop: ContainerStyleProp, value: string): void {
    if (value) {
      this.style[prop] = value;
      this._appliedStyles.set(prop, this.style[prop]);
    } else {
      const prev = this._appliedStyles.get(prop);
      this._appliedStyles.delete(prop);
      if (prev !== undefined && this.style[prop] === prev) {
        this.style[prop] = '';
      }
    }
  }

  render() {
    this.syncStyle('width', this.width);
    this.syncStyle('height', this.height);
    this.syncStyle('padding', this.padding);
    this.syncStyle('margin', this.margin);
    this.syncStyle('backgroundColor', this.color);
    this.syncStyle('border', this.border);
    this.syncStyle('borderRadius', this.radius);
    this.syncStyle('boxShadow', this.shadow);

    const align = this.alignment;
    if (align) {
      const cssAlign = (Alignment as Record<string, string>)[align] || align;
      this.style.display = 'grid';
      this.style.placeItems = cssAlign;
      this._appliedPlaceItems = this.style.placeItems;
    } else if (this._appliedPlaceItems !== null) {
      const prevPlaceItems = this._appliedPlaceItems;
      this._appliedPlaceItems = null;
      if (this.style.display === 'grid') {
        this.style.display = 'block';
      }
      if (this.style.placeItems === prevPlaceItems) {
        this.style.placeItems = '';
      }
    } else if (!this.style.display) {
      this.style.display = 'block';
    }
  }
}

Container.define('layout-container');

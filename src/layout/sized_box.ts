import {
  type HTMLPropsElementConstructor,
  HTMLPropsMixin,
  type InferConstructorProps,
  type InferProps,
  type Prop,
  prop,
} from '@html-props/core';

const config: {
  width: Prop<string>;
  height: Prop<string>;
  style: { display: string };
} = {
  width: prop(''),
  height: prop(''),
  style: { display: 'block' },
};

const SizedBoxBase:
  & HTMLPropsElementConstructor<
    typeof HTMLElement,
    InferConstructorProps<typeof config>,
    InferProps<typeof config>
  >
  & Pick<typeof HTMLElement, keyof typeof HTMLElement> = HTMLPropsMixin(HTMLElement, config);

export class SizedBox extends SizedBoxBase {
  private _appliedStyles = new Map<'width' | 'height', string>();

  private syncStyle(prop: 'width' | 'height', value: string): void {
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
  }
}
SizedBox.define('layout-sized-box');

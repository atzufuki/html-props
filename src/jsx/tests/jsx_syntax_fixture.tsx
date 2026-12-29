/** @jsxImportSource @html-props/jsx */

import { HTMLPropsMixin, prop, ref } from '../../core/mod.ts';
import { Button, Li, Ul } from '../../built-ins/mod.ts';

interface TaskItem {
  id: number;
  title: string;
  role: string;
}

class JSXTaskApp extends HTMLPropsMixin(HTMLElement, {
  tasks: prop<TaskItem[]>([]),
  showBanner: prop(true),
}) {
  headingRef = ref<HTMLHeadingElement>();
  clicks = 0;

  render() {
    return (
      <div
        class='task-app'
        style={{ padding: '8px', '--accent': 'rebeccapurple' }}
        data-testid='task-app'
        aria-label='Task Application'
      >
        {this.showBanner && <h1 ref={this.headingRef}>Tasks ({this.tasks.length})</h1>}
        {!this.showBanner && null}
        <>
          <ul class='intrinsic-list'>
            {this.tasks.map((task) => (
              <li
                key={`intrinsic-${task.id}`}
                dataset={{ role: task.role }}
              >
                <span style={{ color: 'blue' }}>{task.title}</span>
                <input type='text' value={task.title} />
              </li>
            ))}
          </ul>
          <Ul className='builtin-list'>
            {this.tasks.map((task) => (
              <Li
                key={`builtin-${task.id}`}
                dataset={{ role: task.role }}
              >
                {task.title}
              </Li>
            ))}
          </Ul>
        </>
        <Button
          className='action-btn'
          style={{ '--btn-accent': 'rebeccapurple' }}
          onclick={() => {
            this.clicks += 1;
          }}
        >
          <svg className='btn-icon' viewBox='0 0 16 16' width={16} height={16}>
            <circle cx={8} cy={8} r={6} fill='currentColor' />
          </svg>
          Click
        </Button>
      </div>
    );
  }
}

JSXTaskApp.define('jsx-task-app');

const app = new JSXTaskApp({
  tasks: [
    { id: 1, title: 'Alpha', role: 'first' },
    { id: 2, title: 'Beta', role: 'second' },
    { id: 3, title: 'Gamma', role: 'third' },
  ],
});

document.body.appendChild(app);
(window as any).jsxTaskApp = app;
(window as any).__TEST_READY__ = true;
window.dispatchEvent(new CustomEvent('test-ready'));

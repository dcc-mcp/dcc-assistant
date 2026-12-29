import type { AssistantClient } from './client.js';
import { createHostClient, type HostMountOptions, type HostTransport } from './native-client.js';
import { bindQtDisplay } from './qt-display.js';

type Render = (container: Element, client?: AssistantClient, native?: boolean, linked?: boolean) => () => void;

// Rollup can invoke the factory once per entry. Keep ownership in their shared module.
const owners = new WeakMap<Element, () => void>();

/** The static shell and native bootstrap can arrive in either order on the same document. */
export function assistantMounts(render: Render) {
  function mount(container: Element, client?: AssistantClient, dispose?: () => void, linked = false) {
    const previous = owners.get(container);
    if (previous && !client) return () => {};
    previous?.();
    let unmount: () => void;
    try { unmount = render(container, client, !!dispose, linked); }
    catch (error) { dispose?.(); throw error; }
    const close = () => {
      if (owners.get(container) !== close) return;
      owners.delete(container);
      dispose?.();
      unmount();
    };
    owners.set(container, close);
    return close;
  }
  return {
    mountAssistant(container: Element, client?: AssistantClient) {
      return mount(container, client);
    },
    mountHostAssistant(container: Element, instanceId: string, transport: HostTransport, options: HostMountOptions) {
      const binding = createHostClient(instanceId, transport, options);
      let release: (() => void) | undefined;
      const close = mount(container, binding.client, () => { release?.(); binding.dispose(); }, options.linked === true);
      release = bindQtDisplay(container, options);
      return close;
    },
  };
}

(() => {
  const pending = new Map();
  let nextRequest = 0;
  let events;

  window.EventSource = class {
    constructor() {
      events = this;
      setTimeout(() => window.webkit.messageHandlers.feud.postMessage({ type: 'ready' }), 0);
    }
    close() { events = null; }
  };

  window.__feudDeliver = state => {
    if (events && events.onmessage) events.onmessage({ data: JSON.stringify(state) });
  };

  window.__feudReply = (id, error) => {
    const resolve = pending.get(id);
    if (!resolve) return;
    pending.delete(id);
    resolve({ ok: !error, text: async () => error || '', json: async () => [] });
  };

  window.fetch = (url, options = {}) => {
    if (String(url).startsWith('/api/host-info')) {
      return Promise.resolve({ ok: true, json: async () => [] });
    }
    if (url !== '/api/action') return Promise.reject(new Error('Unsupported request.'));
    return new Promise(resolve => {
      const id = ++nextRequest;
      pending.set(id, resolve);
      window.webkit.messageHandlers.feud.postMessage({ type: 'action', id, action: JSON.parse(options.body) });
    });
  };

  document.addEventListener('DOMContentLoaded', () => {
    const style = document.createElement('style');
    style.textContent = '.phone-link, #fullscreen, #tv-fullscreen, #tv-link, #show-qr { display: none !important; }';
    document.head.append(style);
  });
})();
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
    style.textContent = `
      .phone-link, #fullscreen, #tv-fullscreen, #tv-link, #show-qr { display: none !important; }
      @media (orientation: landscape) {
        [data-view="board"] body, [data-view="board"] .app { height: 100%; }
        [data-view="board"] main { height: 100vh; max-width: none; padding: 32px 4%; }
        [data-view="board"] .game-layout {
          height: 100%; grid-template-columns: minmax(0, 1fr) minmax(0, 3.8fr) minmax(0, 1fr);
          gap: 20px; align-items: stretch;
        }
        [data-view="board"] .team { min-height: 0; }
        [data-view="board"] .board-wrap {
          grid-column: auto; grid-row: auto; margin: 0; min-height: 0;
          display: flex; flex-direction: column;
        }
        [data-view="board"] .board {
          flex: 1; min-height: 0; grid-auto-flow: column;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          grid-template-rows: repeat(var(--board-rows), minmax(0, 1fr));
        }
        [data-view="board"] .answer { height: auto; min-height: 0; }
        [data-view="board"] .answer-text { font-size: 24px; }
        [data-view="board"] .answer-points { font-size: 28px; }
        [data-view="board"] .board-bottom { flex: 0 0 auto; }
        [data-view="board"] .fast-app { height: 100vh; display: flex; flex-direction: column; padding: 20px 4%; }
        [data-view="board"] .topbar { width: 100%; max-width: none; flex: 0 0 auto; margin-bottom: 12px; }
        [data-view="board"] .tv-view { width: 100%; max-width: none; flex: 1; min-height: 0; }
        [data-view="board"] .board-frame { height: 100%; display: flex; flex-direction: column; padding: 16px 3%; }
        [data-view="board"] .board-heading, [data-view="board"] .board-columns, [data-view="board"] .total-row { flex: 0 0 auto; }
        [data-view="board"] .board-columns { margin: 8px 0; }
        [data-view="board"] .tv-rows { flex: 1; min-height: 0; grid-template-rows: repeat(5, minmax(0, 1fr)); }
        [data-view="board"] .tv-row { min-height: 0; }
        [data-view="board"] .tv-cell { height: 100%; min-height: 0; }
        [data-view="board"] .total-row { margin-top: 8px; }
      }
      @media (orientation: landscape) and (max-height: 500px) {
        [data-view="board"] main { padding: 24px 3%; }
        [data-view="board"] .game-layout { gap: 12px; }
        [data-view="board"] .board-wrap { padding: 14px; }
        [data-view="board"] .board-bottom { padding-top: 8px; }
        [data-view="board"] .answer-text { font-size: 16px; }
        [data-view="board"] .answer-points { font-size: 20px; }
        [data-view="board"] .fast-app { padding: 8px 3%; }
        [data-view="board"] .board-frame { padding: 6px 3%; }
        [data-view="board"] .board-columns { margin: 2px 0 3px; }
      }
    `;
    document.head.append(style);
  });
})();
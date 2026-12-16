(() => {
  const pending = new Map();
  let nextRequest = 0;
  let events;
  let visualDelay = 200;
  let lastVisualAt = 0;

  window.__feudSetVisualDelay = value => {
    visualDelay = value;
    window.__feudVisualDelay = value;
    const input = document.getElementById('tv-sync-delay');
    const output = document.getElementById('tv-sync-value');
    if (input) input.value = value;
    if (output) output.value = `${value} ms`;
  };
  window.__feudScheduleVisual = callback => {
    const now = performance.now();
    lastVisualAt = Math.max(lastVisualAt, now + visualDelay);
    setTimeout(callback, Math.max(0, lastVisualAt - now));
  };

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
      .phone-link, .load-group, #fullscreen, #tv-fullscreen, #tv-link, #show-qr, #toggle-sound, #sound-toggle { display: none !important; }
      @media (orientation: landscape) {
        [data-view="board"] { overflow: clip; }
        [data-view="board"] body { overflow: hidden; }
        [data-view="board"] .app, [data-view="board"] .fast-app {
          position: absolute; top: 50%; left: 50%; width: 1280px; height: 720px;
          min-height: 0; transform: translate(-50%, -50%) scale(var(--tv-scale, 1));
          transform-origin: center;
        }
        [data-view="board"] main { height: 100%; max-width: none; padding: 32px 36px; }
        [data-view="board"] .game-layout {
          height: 100%; grid-template-columns: 196px minmax(0, 1fr) 196px;
          gap: 24px; align-items: stretch;
        }
        [data-view="board"] .team { min-height: 0; padding: 22px 16px; }
        [data-view="board"] .team-top { position: static; padding: 0; }
        [data-view="board"] .team-kicker { margin: 40px 0 8px; }
        [data-view="board"] .team-name { font-size: 24px; }
        [data-view="board"] .team-score { font-size: 80px; line-height: 1; margin-top: 30px; }
        [data-view="board"] .team-decoration { display: block; }
        [data-view="board"] .board-wrap {
          grid-column: auto; grid-row: auto; margin: 0; min-height: 0;
          display: flex; flex-direction: column; padding: 28px;
        }
        [data-view="board"] .board {
          flex: 1; min-height: 0; grid-auto-flow: column;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          grid-template-rows: repeat(var(--board-rows), minmax(0, 100px));
          align-content: center; gap: 14px;
        }
        [data-view="board"] .answer { height: auto; min-height: 0; grid-template-columns: 44px minmax(0, 1fr) 60px; }
        [data-view="board"] .answer-text { font-size: 26px; overflow-wrap: anywhere; }
        [data-view="board"] .answer-points { font-size: 30px; }
        [data-view="board"] .board-bottom { flex: 0 0 auto; }
        [data-view="board"] .fast-app { display: flex; flex-direction: column; padding: 24px 40px; }
        [data-view="board"] .fast-app > .topbar { display: none; }
        [data-view="board"] .topbar { width: 100%; max-width: none; flex: 0 0 auto; margin-bottom: 12px; }
        [data-view="board"] .tv-view { width: 100%; max-width: none; flex: 1; min-height: 0; }
        [data-view="board"] .board-frame { height: 100%; display: flex; flex-direction: column; padding: 16px 32px; }
        [data-view="board"] .board-heading, [data-view="board"] .board-columns, [data-view="board"] .total-row { flex: 0 0 auto; }
        [data-view="board"] .board-columns { margin: 8px 0; }
        [data-view="board"] .tv-rows { flex: 1; min-height: 0; grid-template-rows: repeat(5, minmax(0, 1fr)); }
        [data-view="board"] .tv-row { min-height: 0; }
        [data-view="board"] .tv-cell { height: 100%; min-height: 0; }
        [data-view="board"] .total-row { margin-top: 8px; }
      }
    `;
    document.head.append(style);
    if (document.documentElement.dataset.view !== 'board') {
      const settings = document.createElement('details');
      settings.className = 'tv-sync';
      settings.innerHTML = '<summary>TV audio sync</summary><label for="tv-sync-delay">Picture delay <output id="tv-sync-value"></output></label><input id="tv-sync-delay" type="range" min="0" max="1500" step="50">';
      const settingsStyle = document.createElement('style');
      settingsStyle.textContent = '.tv-sync{padding:10px 5%;background:#edf3e9;color:#103b32;font:600 13px sans-serif}.tv-sync summary{cursor:pointer}.tv-sync label{display:flex;justify-content:space-between;margin-top:12px}.tv-sync input{width:100%;margin:8px 0 2px;accent-color:#103b32}';
      document.head.append(settingsStyle);
      document.querySelector('.app, .fast-app').prepend(settings);
      const input = document.getElementById('tv-sync-delay');
      input.addEventListener('input', () => {
        const value = Number(input.value);
        window.__feudSetVisualDelay(value);
        window.webkit.messageHandlers.feud.postMessage({ type: 'visualDelay', value });
      });
      window.__feudSetVisualDelay(visualDelay);
      return;
    }
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    window.__feudFitBoard = () => {
      document.querySelectorAll('.team-name').forEach(input => {
        input.style.fontSize = '';
        const font = getComputedStyle(input);
        let size = parseFloat(font.fontSize);
        const available = input.clientWidth - parseFloat(font.paddingLeft) - parseFloat(font.paddingRight) - 4;
        while (size > 8) {
          context.font = `${font.fontWeight} ${size}px ${font.fontFamily}`;
          if (context.measureText(input.value).width <= available) break;
          size--;
        }
        input.style.fontSize = `${size}px`;
      });
      document.querySelectorAll('.answer-text').forEach(text => {
        text.style.fontSize = '';
        let size = parseFloat(getComputedStyle(text).fontSize);
        while ((text.scrollWidth > text.clientWidth || text.scrollHeight > text.parentElement.clientHeight - 8) && size > 8) {
          text.style.fontSize = `${--size}px`;
        }
      });
    };
    const resize = () => {
      document.documentElement.style.setProperty('--tv-scale', Math.min(innerWidth / 1280, innerHeight / 720));
      window.__feudFitBoard();
    };
    let resizeTimer;
    const scheduleResize = () => {
      resize();
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(resize, 50);
    };
    window.addEventListener('resize', scheduleResize);
    if (window.visualViewport) window.visualViewport.addEventListener('resize', scheduleResize);
    new ResizeObserver(scheduleResize).observe(document.documentElement);
    document.fonts.ready.then(window.__feudFitBoard);
    resize();
  });
})();
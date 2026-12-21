// Fit the 4:3 game into what's actually visible. CSS viewport units are
// unreliable in iPad Safari (they can include space under the toolbars),
// so measure the visual viewport instead. On touch screens leave a strip
// under the game for dragging the paddle.
(function () {
  const touch = () => (navigator.maxTouchPoints || 0) > 0 || matchMedia('(any-pointer: coarse)').matches;
  function fit() {
    const canvas = document.getElementById('screen'), pad = document.getElementById('pad');
    if (!canvas) return;
    const vv = window.visualViewport;
    const vw = Math.floor(vv ? vv.width : window.innerWidth);
    const vh = Math.floor(vv ? vv.height : window.innerHeight);
    const usePad = touch();
    const padMin = usePad ? Math.max(80, Math.round(vh * 0.12)) : 0;
    let w = Math.min(vw, Math.floor((vh - padMin) * 4 / 3));
    w = Math.max(160, w);
    const h = Math.floor(w * 3 / 4);
    document.body.style.height = vh + 'px';
    document.body.style.justifyContent = usePad ? 'flex-start' : 'center';
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    if (pad) {
      pad.style.display = usePad ? 'flex' : 'none';
      pad.style.height = Math.max(0, vh - h) + 'px';
    }
  }
  window.addEventListener('resize', fit);
  window.addEventListener('orientationchange', () => setTimeout(fit, 250));
  if (window.visualViewport) window.visualViewport.addEventListener('resize', fit);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fit); else fit();
})();

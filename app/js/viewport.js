(function() {
  function updateAppHeight() {
    const h = (window.visualViewport ? window.visualViewport.height : window.innerHeight) + 'px';
    document.documentElement.style.setProperty('--app-h', h);
  }
  updateAppHeight();
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', updateAppHeight);
    window.visualViewport.addEventListener('scroll', updateAppHeight);
  }
  window.addEventListener('resize', updateAppHeight);
  window.addEventListener('orientationchange', updateAppHeight);
})();

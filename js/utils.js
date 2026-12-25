export const Utils = (() => {
  let debugMode = false;

  const setDebugMode = (mode) => {
    debugMode = mode;
  };

  const log = (...args) => {
    if (debugMode) {
      console.log(...args);
    }
  };

  // Briefly highlight a status value that changed, showing the delta
  const flashChange = (element, delta) => {
    if (!element || delta === 0) return;
    element.classList.remove('gain', 'loss');
    void element.offsetWidth; // restart the animation
    element.dataset.delta = `${delta > 0 ? '+' : '\u2212'}${Math.abs(delta)}`;
    element.classList.add(delta > 0 ? 'gain' : 'loss');
  };

  return {
    setDebugMode,
    log,
    flashChange,
  };
})();

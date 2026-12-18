(function (global) {
  'use strict';

  const HALF_DURATION_MS = 25 * 60 * 1000; // 25:00 por parte

  function getRemainingMs(clock) {
    if (!clock) return HALF_DURATION_MS;
    if (!clock.running || !clock.lastStartedAt) {
      return Math.max(0, clock.remainingMs);
    }
    const elapsed = Date.now() - clock.lastStartedAt;
    return Math.max(0, clock.remainingMs - elapsed);
  }

  function formatClock(ms) {
    const totalSec = Math.ceil(Math.max(0, ms) / 1000);
    const min = Math.floor(totalSec / 60);
    const sec = totalSec % 60;
    return String(min).padStart(2, '0') + ':' + String(sec).padStart(2, '0');
  }

  function formatElapsedClock(ms) {
    const totalSec = Math.floor(Math.max(0, ms) / 1000);
    const min = Math.floor(totalSec / 60);
    const sec = totalSec % 60;
    return String(min).padStart(2, '0') + ':' + String(sec).padStart(2, '0');
  }

  function getElapsedSeconds(clock) {
    const duration = (clock && clock.durationMs) || HALF_DURATION_MS;
    const rem = getRemainingMs(clock);
    return Math.max(0, Math.round((duration - rem) / 1000));
  }

  function formatMatchMinute(half, elapsedSec) {
    const safeSec = Math.max(0, Math.floor(Number(elapsedSec) || 0));
    const min = Math.floor(safeSec / 60);
    const sec = safeSec % 60;
    const prefix = half === 2 ? '2.ª P' : '1.ª P';
    return `${prefix} · ${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  }

  global.FutsalTimer = {
    HALF_DURATION_MS,
    getRemainingMs,
    formatClock,
    formatElapsedClock,
    getElapsedSeconds,
    formatMatchMinute
  };
})(window);

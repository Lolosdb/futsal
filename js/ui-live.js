(function (global) {
  'use strict';

  let clockInterval = null;
  let autoPausingClock = false;
  let renderedLiveMatchId = null;
  let wakeLockSentinel = null;
  let notifiedHalftimeEnd = false;
  const notifiedPenalties = new Set();

  let wakeLockWarned = false;
  async function syncWakeLock() {
    const st = global.FutsalState && global.FutsalState.state;
    const activeMatch = global.FutsalState && typeof global.FutsalState.getActiveMatch === 'function'
      ? global.FutsalState.getActiveMatch()
      : null;
    const isLivePlayable =
      Boolean(st && st.activeView === 'live') &&
      Boolean(activeMatch && activeMatch.status !== 'finished' && activeMatch.status !== 'halftime');
    if (!('wakeLock' in navigator)) return;

    if (isLivePlayable && document.visibilityState === 'visible') {
      if (!wakeLockSentinel) {
        try {
          wakeLockSentinel = await navigator.wakeLock.request('screen');
          wakeLockSentinel.addEventListener('release', () => {
            wakeLockSentinel = null;
          });
        } catch (_err) {
          if (!wakeLockWarned && activeMatch && (activeMatch.status === 'half1' || activeMatch.status === 'half2')) {
            wakeLockWarned = true;
            if (global.FutsalUIKit && typeof global.FutsalUIKit.showToast === 'function') {
              global.FutsalUIKit.showToast('Aviso: la tablet puede apagar la pantalla si no la tocas');
            }
          }
        }
      }
    } else if (wakeLockSentinel) {
      try {
        await wakeLockSentinel.release();
      } catch (_err) {
        // Ignorar
      }
      wakeLockSentinel = null;
    }
  }

  document.addEventListener('visibilitychange', () => {
    syncWakeLock();
  });

  function startClockTicker() {
    if (clockInterval) clearInterval(clockInterval);
    clockInterval = setInterval(updateClockDomOnly, 250);
  }

  function updateClockDomOnly() {
    const el = document.getElementById('live-clock-display');
    if (!el) return;
    const match = global.FutsalState.getActiveMatch();
    if (!match) return;
    const now = Date.now();
    const rem = global.FutsalTimer.getRemainingMs(match.liveState.clock);

    if (match.liveState.clock.running && rem <= 0 && !autoPausingClock) {
      autoPausingClock = true;
      const isFirstHalf =
        (match.status === 'pre' || match.status === 'half1') &&
        match.liveState.clock.half !== 2;
      global.FutsalState.pauseClock()
        .then(() => {
          autoPausingClock = false;
          global.FutsalUIKit.showToast(
            isFirstHalf
              ? '⏱️ 00:00 de 1.ª Parte · Sigue registrando o pulsa Descanso cuando pite'
              : '⏱️ 00:00 de 2.ª Parte · Sigue registrando o pulsa Final cuando pite'
          );
          global.FutsalUIKit.vibrateTap([140, 70, 140]);
        })
        .catch(() => {
          autoPausingClock = false;
        });
    }

    el.textContent = global.FutsalTimer.formatClock(rem);
    el.classList.toggle('running', Boolean(match.liveState.clock.running));
    el.classList.toggle('low-time', rem > 0 && rem <= 120000);

    const showPausedWarn =
      !match.liveState.clock.running &&
      match.status !== 'finished' &&
      match.status !== 'halftime' &&
      rem > 0;
    const startBtn = document.getElementById('btn-clock-start');
    if (startBtn) startBtn.classList.toggle('needs-start', showPausedWarn);
    const pausedPill = document.getElementById('meta-paused-pill');
    if (pausedPill) pausedPill.style.display = showPausedWarn ? '' : 'none';
    const clockPausedTag = document.getElementById('clock-paused-tag');
    if (clockPausedTag) clockPausedTag.style.display = showPausedWarn ? '' : 'none';

    const htPhaseBtn = document.querySelector('.phase-btn[data-phase="halftime"]');
    if (htPhaseBtn) {
      const promptHalftime =
        (match.status === 'pre' || match.status === 'half1') &&
        match.liveState.clock.half !== 2 &&
        rem <= 0;
      htPhaseBtn.classList.toggle('needs-action', promptHalftime);
    }
    const finPhaseBtn = document.querySelector('.phase-btn[data-phase="finished"]');
    if (finPhaseBtn) {
      const promptFinish = match.status === 'half2' && rem <= 0;
      finPhaseBtn.classList.toggle('needs-action', promptFinish);
    }

    // Cuenta atrás grande de Descanso (calculada por timestamp real: funciona con pantalla apagada)
    const ht = match.liveState.halftimeTimer;
    if (ht && ht.open) {
      const htRem = global.FutsalState.getHalftimeRemainingMs(ht, now);
      const htClockEl = document.getElementById('halftime-clock-display');
      const htCardEl = document.getElementById('halftime-card');
      const htStatusEl = document.getElementById('halftime-status-text');
      const htToggleEl = document.getElementById('ht-toggle-btn');

      if (htClockEl) {
        htClockEl.textContent = global.FutsalTimer.formatClock(htRem);
      }
      if (htCardEl) {
        htCardEl.classList.toggle('finished', htRem <= 0);
      }
      if (htStatusEl) {
        htStatusEl.textContent =
          htRem <= 0
            ? '🔔 ¡FIN DEL DESCANSO! Pulsa abajo para empezar la 2.ª Parte'
            : ht.running
            ? 'Cuenta atrás activa (sigue corriendo aunque apagues la pantalla)'
            : 'Cuenta atrás en pausa';
      }
      if (htToggleEl) {
        htToggleEl.disabled = htRem <= 0;
      }
      if (htRem <= 0 && !notifiedHalftimeEnd) {
        notifiedHalftimeEnd = true;
        global.FutsalUIKit.vibrateTap([160, 80, 160]);
      } else if (htRem > 0) {
        notifiedHalftimeEnd = false;
      }
    }

    const viewLive = document.getElementById('view-live');
    if (!viewLive || !viewLive.classList.contains('active')) return;

    // Sanciones de expulsión de 2 minutos en pista
    const livePenalties = global.FutsalState.getLivePenalties(match, now);
    const activePenIds = new Set(livePenalties.map((p) => p.id));
    Array.from(notifiedPenalties).forEach((id) => {
      if (!activePenIds.has(id)) notifiedPenalties.delete(id);
    });
    const recentGoalRelease =
      Boolean(global.FutsalState.state.lastPenaltyReleasedAt) &&
      now - global.FutsalState.state.lastPenaltyReleasedAt < 2500;
    livePenalties.forEach((pen) => {
      if (pen.liveRemainingMs === 0 && !notifiedPenalties.has(pen.id)) {
        notifiedPenalties.add(pen.id);
        if (!recentGoalRelease) {
          global.FutsalUIKit.showToast('✅ 2:00 cumplidos: ya puede entrar el 5.º jugador');
          global.FutsalUIKit.vibrateTap([120, 60, 120]);
        }
      }
      const penEl = document.querySelector(`[data-penalty-timer="${pen.id}"]`);
      if (penEl) {
        penEl.textContent =
          pen.liveRemainingMs === 0
            ? '✅ 00:00 · 5.º listo'
            : `⏳ ${global.FutsalTimer.formatClock(pen.liveRemainingMs)}`;
        penEl.classList.toggle('ready', pen.liveRemainingMs === 0);
      }
    });

    document.querySelectorAll('[data-player-stint]').forEach((node) => {
      const pId = node.dataset.playerStint;
      const t = global.FutsalState.getPlayerLiveTime(match, pId, now);
      node.textContent = global.FutsalTimer.formatElapsedClock(t.stintMs);
    });

    document.querySelectorAll('[data-player-total]').forEach((node) => {
      const pId = node.dataset.playerTotal;
      const t = global.FutsalState.getPlayerLiveTime(match, pId, now);
      node.textContent = global.FutsalTimer.formatElapsedClock(t.totalMs);
    });

    const possPill = document.getElementById('btn-possession-pill');
    if (possPill) {
      const poss = global.FutsalState.getLivePossession(match, now);
      const isAway = global.FutsalState.isMatchAway(match);
      const hasData = poss.totalMs > 0;
      const leftPct = hasData ? (isAway ? poss.oppPct : poss.usPct) : null;
      const rightPct = hasData ? (isAway ? poss.usPct : poss.oppPct) : null;
      const barLeft = hasData ? leftPct : 50;
      const barRight = hasData ? rightPct : 50;
      const leftIsOwner = isAway ? poss.activeOwner === 'opp' : poss.activeOwner === 'us';
      const rightIsOwner = isAway ? poss.activeOwner === 'us' : poss.activeOwner === 'opp';

      possPill.dataset.owner = poss.activeOwner || 'none';
      possPill.classList.toggle('is-running', Boolean(match.liveState.clock.running));
      possPill.classList.toggle('is-paused', !match.liveState.clock.running);

      const leftSideEl = possPill.querySelector('.poss-side.is-left');
      const rightSideEl = possPill.querySelector('.poss-side.is-right');
      if (leftSideEl) leftSideEl.classList.toggle('is-active', leftIsOwner);
      if (rightSideEl) rightSideEl.classList.toggle('is-active', rightIsOwner);

      const leftPctEl = document.getElementById('poss-pct-left');
      const rightPctEl = document.getElementById('poss-pct-right');
      if (leftPctEl) leftPctEl.textContent = hasData ? `${leftPct}%` : '—';
      if (rightPctEl) rightPctEl.textContent = hasData ? `${rightPct}%` : '—';

      const leftBarEl = document.getElementById('poss-bar-left');
      const rightBarEl = document.getElementById('poss-bar-right');
      if (leftBarEl) leftBarEl.style.width = `${barLeft}%`;
      if (rightBarEl) rightBarEl.style.width = `${barRight}%`;
    }
  }

  function computeQuickPlayerStats(match) {
    const events = global.FutsalState.getMatchEvents(match.id);
    const counters = match.liveState.counters || {};
    const stats = {};

    const ensure = (id) => {
      if (!stats[id]) {
        stats[id] = { goals: 0, assists: 0, passesOk: 0, saves: 0, yellow: 0, red: 0 };
      }
      return stats[id];
    };

    Object.entries(counters.passesOk || {}).forEach(([id, val]) => {
      ensure(id).passesOk += val;
    });

    events.forEach((ev) => {
      if (ev.playerId) {
        const s = ensure(ev.playerId);
        if (ev.type === 'goal') s.goals += 1;
        if (ev.type === 'save') s.saves += 1;
        if (ev.type === 'card_yellow') s.yellow += 1;
        if (ev.type === 'card_red') s.red += 1;
      }
      if (ev.type === 'goal' && ev.assistPlayerId) {
        ensure(ev.assistPlayerId).assists += 1;
      }
    });

    return stats;
  }

  function foulClass(count) {
    if (count > 5) return 'foul-danger';
    if (count === 5) return 'foul-limit';
    if (count === 4) return 'foul-warn';
    return '';
  }

  function buildFoulPillContent(count) {
    const n = Math.max(0, Number(count) || 0);
    if (n > 5) {
      return `<span>${n}</span><span class="foul-bonus-tag">10m</span>`;
    }
    return `<span>${n}</span>`;
  }

  function getActionIconSvg(kind) {
    const base =
      'viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"';
    switch (kind) {
      case 'shot_on':
        return `<svg ${base}><circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22"/></svg>`;
      case 'dribble_ok':
        return `<svg ${base}><path d="M13.5 2.5L5.5 13h6l-1 8.5 8-10.5h-6l1-8.5z"/></svg>`;
      case 'pass_ok':
        return `<svg ${base}><path d="M4 14.5h13.5"/><path d="M13.5 10.5l4 4-4 4"/><path d="M5 7.5l2.5 2.5 5-5"/></svg>`;
      case 'shot_off':
        return `<svg ${base}><path d="M4 19V8h11v11"/><path d="M9 17L19.5 5"/><path d="M14.5 5h5v5"/></svg>`;
      case 'pass_fail':
        return `<svg ${base}><path d="M4 14.5h13.5"/><path d="M13.5 10.5l4 4-4 4"/><path d="M6 5l4 4M10 5L6 9"/></svg>`;
      case 'goal':
        return `<svg ${base}><circle cx="12" cy="12" r="9.5"/><polygon points="12,7.7 16.1,10.7 14.5,15.5 9.5,15.5 7.9,10.7" fill="currentColor" stroke="none"/><path d="M12 7.7V2.5M16.1 10.7l4.8-1.6M14.5 15.5l3.1 4.2M9.5 15.5l-3.1 4.2M7.9 10.7L3.1 9.1"/></svg>`;
      case 'turnover':
        return `<svg ${base}><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><path d="M12 9.5v4.5"/><circle cx="12" cy="17" r="1.1" fill="currentColor" stroke="none"/></svg>`;
      case 'recovery':
        return `<svg ${base}><path d="M12 2.5l7.5 3.2v5.8c0 4.8-3.2 8.7-7.5 10-4.3-1.3-7.5-5.2-7.5-10V5.7L12 2.5z"/><path d="M8.8 12.2l2.2 2.2 4.5-4.6"/></svg>`;
      case 'save':
        return `<svg ${base}><path d="M8 15.5l-2.8-2.6a1.4 1.4 0 0 1 2-2L8.5 12V6a1.4 1.4 0 0 1 2.8 0v4.5"/><path d="M11.3 5a1.4 1.4 0 0 1 2.8 0v5.5"/><path d="M14.1 6a1.4 1.4 0 0 1 2.8 0v5"/><path d="M16.9 8a1.3 1.3 0 0 1 2.6 0v5.5c0 2.8-1.6 4.5-4 4.5H8"/><rect x="7.5" y="18" width="10" height="3.5" rx="1"/></svg>`;
      case 'goal_conceded':
        return `<svg ${base}><path d="M3 19V6a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v13"/><path d="M6.8 5v14M10.3 5v14M13.7 5v14M17.2 5v14M3.5 9h17M3.5 13.5h17" stroke-width="1.15" opacity="0.6"/><circle cx="12.5" cy="13.5" r="3.2" fill="currentColor" stroke="none"/><path d="M6 17.5l3-1.8"/></svg>`;
      case 'corner_for':
        return `<svg ${base}><path d="M6 21V4"/><path d="M6 4.5l10 3.2L6 11z" fill="currentColor" fill-opacity="0.22"/><path d="M4 21h5.5"/><path d="M15 18l3.5-3.5M15 14.5h3.5V18"/></svg>`;
      case 'corner_against':
        return `<svg ${base}><path d="M6 21V4"/><path d="M6 4.5l10 3.2L6 11z" fill="currentColor" fill-opacity="0.22"/><path d="M4 21h5.5"/><path d="M18.5 14.5L15 18M15 14.5V18h3.5"/></svg>`;
      case 'foul_for':
        return `<svg ${base}><path d="M3.5 10.5H15a4.8 4.8 0 1 1-4.6 6.2L9 14H3.5v-3.5z"/><path d="M8 10.5v2"/><circle cx="15" cy="15.3" r="1.4" fill="currentColor" stroke="none"/><path d="M13.5 6.5V4M17.5 7.5L19 5.5M9.5 7.5L8 5.5"/></svg>`;
      case 'foul_against':
        return `<svg ${base}><path d="M3.5 10.5H15a4.8 4.8 0 1 1-4.6 6.2L9 14H3.5v-3.5z"/><path d="M8 10.5v2"/><circle cx="15" cy="15.3" r="1.4" fill="currentColor" stroke="none"/><path d="M15 3.5v3"/><circle cx="15" cy="8.3" r="1" fill="currentColor" stroke="none"/></svg>`;
      case 'card':
        return `<svg viewBox="0 0 24 24" width="22" height="22" fill="none"><rect x="10.5" y="3" width="9.5" height="14" rx="1.8" transform="rotate(10 15.25 10)" fill="#EF4444" stroke="#991B1B" stroke-width="1.6"/><rect x="4" y="6" width="9.5" height="14" rx="1.8" transform="rotate(-6 8.75 13)" fill="#FACC15" stroke="#92400E" stroke-width="1.6"/></svg>`;
      case 'undo':
        return `<svg ${base}><path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>`;
      default:
        return '';
    }
  }

  function getPhaseLabel(status) {
    if (status === 'pre' || status === 'half1') return '1.ª PARTE';
    if (status === 'halftime') return 'DESCANSO';
    if (status === 'half2') return '2.ª PARTE';
    return 'FINAL';
  }

  function getLastActionDisplay(match) {
    const stateApi = global.FutsalState;
    if (!match || !stateApi) {
      return { hasAction: false, actionTitle: 'Sin acciones', playerText: '—' };
    }
    if (typeof stateApi.getLastActionInfo === 'function') {
      const info = stateApi.getLastActionInfo(match.id);
      if (info && (info.actionTitle || info.label)) {
        const stripHash = (s) => String(s || '').replace(/#(?=\d)/g, '');
        return {
          hasAction: true,
          actionTitle: stripHash(info.actionTitle || info.label),
          playerText: stripHash(info.playerText) || '—'
        };
      }
      return { hasAction: false, actionTitle: 'Sin acciones', playerText: '—' };
    }
    const undoCount = typeof stateApi.getUndoCount === 'function' ? stateApi.getUndoCount(match.id) : 0;
    if (undoCount > 0) {
      return {
        hasAction: true,
        actionTitle: `${undoCount} acción${undoCount === 1 ? '' : 'es'}`,
        playerText: `Registrada${undoCount === 1 ? '' : 's'}`
      };
    }
    return { hasAction: false, actionTitle: 'Sin acciones', playerText: '—' };
  }

  function updateLiveLightControls(container, match) {
    const live = match.liveState;
    const startBtn = container.querySelector('#btn-clock-start');
    const pauseBtn = container.querySelector('#btn-clock-pause');
    const undoBtn = container.querySelector('#btn-undo');
    const lastActionCard = container.querySelector('#last-action-card');
    const lastActionName = container.querySelector('#last-action-name');
    const lastActionPlayer = container.querySelector('#last-action-player');
    const phaseMeta = container.querySelector('.meta-phase');

    if (startBtn) startBtn.disabled = Boolean(live.clock.running);
    if (pauseBtn) pauseBtn.disabled = !live.clock.running;
    if (undoBtn) undoBtn.disabled = global.FutsalState.getUndoCount(match.id) === 0;
    if (lastActionCard) {
      const lastAction = getLastActionDisplay(match);
      lastActionCard.classList.toggle('has-action', lastAction.hasAction);
      lastActionCard.classList.toggle('is-empty', !lastAction.hasAction);
      if (lastActionName) lastActionName.textContent = lastAction.actionTitle;
      if (lastActionPlayer) lastActionPlayer.textContent = lastAction.playerText;
    }
    if (phaseMeta) phaseMeta.textContent = getPhaseLabel(match.status);

    container.querySelectorAll('[data-phase]').forEach((btn) => {
      const isActive =
        btn.dataset.phase === match.status ||
        (btn.dataset.phase === 'half1' && match.status === 'pre');
      btn.classList.toggle('active', isActive);
    });

    updateClockDomOnly();
  }

  function buildFoulDotsHtml(count, side) {
    const n = Math.max(0, Number(count) || 0);
    const totalDots = Math.max(5, n);
    const slots = [];
    for (let i = 1; i <= totalDots; i += 1) {
      slots.push(i);
    }
    const order = side === 'home' ? slots.reverse() : slots;
    const extraCls = totalDots > 7 ? ' is-many' : '';

    return `<div class="foul-dots is-${side}${extraCls}" aria-hidden="true">${order
      .map((slot) => {
        let cls = 'foul-dot';
        if (slot <= 5) {
          if (n >= slot) cls += ' is-warn';
        } else {
          cls += ' is-danger';
        }
        return `<span class="${cls}"></span>`;
      })
      .join('')}</div>`;
  }

  function renderHalftimeOverlay(container, match) {
    const overlay = container.querySelector('#halftime-overlay');
    if (!overlay) return;
    const ht = match && match.liveState ? match.liveState.halftimeTimer : null;
    if (!ht || !ht.open) {
      overlay.classList.remove('open');
      overlay.innerHTML = '';
      return;
    }

    const now = Date.now();
    const htRem = global.FutsalState.getHalftimeRemainingMs(ht, now);
    const isFinished = htRem <= 0;
    const statusText = isFinished
      ? '🔔 ¡FIN DEL DESCANSO! Pulsa abajo para empezar la 2.ª Parte'
      : ht.running
      ? 'Cuenta atrás activa (sigue corriendo aunque apagues la pantalla)'
      : 'Cuenta atrás en pausa';

    overlay.innerHTML = `
      <div id="halftime-card" class="halftime-card ${isFinished ? 'finished' : ''}">
        <div class="halftime-badge">☕ DESCANSO</div>
        <div id="halftime-clock-display" class="halftime-clock-display">${global.FutsalTimer.formatClock(htRem)}</div>
        <div id="halftime-status-text" class="halftime-status-text">${statusText}</div>

        <div class="halftime-quick-row">
          <button type="button" class="btn btn-sm" data-ht-set="5">5:00</button>
          <button type="button" class="btn btn-sm" data-ht-set="10">10:00</button>
          <button type="button" class="btn btn-sm" data-ht-adj="-60">-1 min</button>
          <button type="button" class="btn btn-sm" data-ht-adj="60">+1 min</button>
          <button type="button" class="btn btn-sm btn-warning" id="ht-toggle-btn" ${isFinished ? 'disabled' : ''}>
            ${ht.running ? '⏸ Pausar' : '▶ Reanudar'}
          </button>
        </div>

        <div class="halftime-actions-col">
          <button type="button" class="btn btn-success quick-pick-btn" id="ht-start-second-half">
            ▶ Empezar 2.ª Parte (arrancar reloj)
          </button>
          <button type="button" class="btn" id="ht-dismiss-only">
            Quitar de pantalla (mantener reloj parado)
          </button>
        </div>
      </div>
    `;
    overlay.classList.add('open');

    const toggleBtn = overlay.querySelector('#ht-toggle-btn');
    if (toggleBtn) {
      toggleBtn.addEventListener('click', () => {
        global.FutsalUIKit.vibrateTap(15);
        global.FutsalState.toggleHalftimeTimer();
      });
    }

    overlay.querySelectorAll('[data-ht-set]').forEach((btn) => {
      btn.addEventListener('click', () => {
        global.FutsalUIKit.vibrateTap(15);
        notifiedHalftimeEnd = false;
        global.FutsalState.setHalftimeTimerMinutes(Number(btn.dataset.htSet));
      });
    });

    overlay.querySelectorAll('[data-ht-adj]').forEach((btn) => {
      btn.addEventListener('click', () => {
        global.FutsalUIKit.vibrateTap(15);
        notifiedHalftimeEnd = false;
        global.FutsalState.adjustHalftimeTimer(Number(btn.dataset.htAdj));
      });
    });

    const htStartBtn = overlay.querySelector('#ht-start-second-half');
    const htDismissBtn = overlay.querySelector('#ht-dismiss-only');
    if (htStartBtn) {
      htStartBtn.addEventListener('click', async () => {
        if (htStartBtn.disabled) return;
        htStartBtn.disabled = true;
        if (htDismissBtn) htDismissBtn.disabled = true;
        global.FutsalUIKit.vibrateTap(25);
        await global.FutsalState.closeHalftimeOverlay(true);
        global.FutsalUIKit.showToast('▶ 2.ª Parte en marcha');
      });
    }

    if (htDismissBtn) {
      htDismissBtn.addEventListener('click', async () => {
        if (htDismissBtn.disabled) return;
        htDismissBtn.disabled = true;
        if (htStartBtn) htStartBtn.disabled = true;
        global.FutsalUIKit.vibrateTap(15);
        await global.FutsalState.closeHalftimeOverlay(false);
        global.FutsalUIKit.showToast('2.ª Parte preparada (pulsa ▶ cuando pite)');
      });
    }
  }

  function getValidPinnedPlayer(match) {
    const pId = global.FutsalState.state.pinnedPlayerId;
    if (!pId || !match) return null;
    if (!(match.liveState.onCourtIds || []).includes(pId)) return null;
    if (global.FutsalState.getPlayerCardCount(match.id, pId).expelled) return null;
    return global.FutsalState.getPlayerById(pId);
  }

  function renderZoneHintHtml(pinnedPlayer) {
    const { escapeHtml } = global.FutsalUIKit;
    if (!pinnedPlayer) {
      return '<span class="zone-hint">Toca acción - Elige jugador</span>';
    }
    return `<span class="pinned-banner">1 TOQUE → ${pinnedPlayer.number} ${escapeHtml(pinnedPlayer.name)} <button type="button" class="btn-unpin" data-unpin-player="true" title="Soltar jugador (volver a 2 toques)">✕</button></span>`;
  }

  function bindUnpinButtons(container) {
    container.querySelectorAll('[data-unpin-player]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        global.FutsalState.setPinnedPlayer(null);
      });
    });
  }

  function updatePinnedPlayerDom(container, match) {
    const pinnedPlayer = getValidPinnedPlayer(match);
    const pinnedId = pinnedPlayer ? pinnedPlayer.id : null;

    container.querySelectorAll('[data-court-player]').forEach((row) => {
      const pId = row.dataset.courtPlayer;
      const isPinned = pinnedId === pId;
      row.classList.toggle('pinned', isPinned);
      const pinTarget = row.querySelector('.gk-pin-line') || row.querySelector('.player-subline');
      if (pinTarget) {
        const existingPin = pinTarget.querySelector('.pin-pill');
        if (isPinned && !existingPin) {
          const span = document.createElement('span');
          span.className = 'pin-pill';
          span.textContent = '1 TOQUE';
          pinTarget.appendChild(span);
        } else if (!isPinned && existingPin) {
          existingPin.remove();
        }
      }
    });

    const actionsCol = container.querySelector('.live-col-actions');
    if (actionsCol) {
      actionsCol.classList.toggle('has-pinned', Boolean(pinnedPlayer));
    }

    const hintHtml = renderZoneHintHtml(pinnedPlayer);
    container.querySelectorAll('.zone-hint-slot').forEach((slot) => {
      slot.innerHTML = hintHtml;
    });
    bindUnpinButtons(container);
  }

  function updateSubSelectionDom(container, match) {
    const { state } = global.FutsalState;
    const enteringId = state.subEnteringId || null;
    const multiOn = Boolean(state.multiSubMode);
    const courtCount = (match.liveState && match.liveState.onCourtIds ? match.liveState.onCourtIds.length : 0);

    container.querySelectorAll('[data-bench-player]').forEach((btn) => {
      const bId = btn.dataset.benchPlayer;
      const isEntering = enteringId === bId;
      btn.classList.toggle('entering', isEntering);
      const subLine = btn.querySelector('.player-subline');
      if (subLine) {
        const existingTag = subLine.querySelector('.tag-entra');
        if (isEntering && !existingTag) {
          const span = document.createElement('span');
          span.className = 'tag-entra';
          span.textContent = 'ENTRA';
          subLine.appendChild(span);
        } else if (!isEntering && existingTag) {
          existingTag.remove();
        }
      }
    });

    container.querySelectorAll('[data-court-player]').forEach((row) => {
      row.classList.toggle('sub-target', Boolean(enteringId));
    });

    const emptySlot = container.querySelector('[data-court-enter-slot]');
    if (emptySlot) {
      emptySlot.classList.toggle('sub-target', Boolean(enteringId));
      const nameEl = emptySlot.querySelector('.player-name');
      if (nameEl) nameEl.textContent = enteringId ? 'Entrar aquí (5.º)' : 'Hueco libre';
      const subText = emptySlot.querySelector('.player-subline > span:not(.penalty-chip)');
      if (subText) subText.textContent = enteringId ? 'Toca para entrar' : 'Elige suplente';
    }

    const multiBtn = container.querySelector('#btn-multi-sub');
    if (multiBtn) {
      multiBtn.classList.toggle('active', multiOn);
      multiBtn.textContent = multiOn ? 'Listo' : 'Multi';
    }

    const multiBanner = container.querySelector('#multi-sub-banner');
    if (multiBanner) {
      multiBanner.classList.toggle('hidden', !multiOn);
    }

    const courtHint = container.querySelector('#court-header-hint');
    if (courtHint) {
      if (enteringId) {
        courtHint.classList.add('is-sub-hint');
        courtHint.textContent = courtCount < 5 ? 'Toca hueco o pista' : 'Elige sale';
      } else if (multiOn) {
        courtHint.classList.add('is-sub-hint');
        courtHint.textContent = '';
      } else {
        courtHint.classList.remove('is-sub-hint');
        courtHint.textContent = '1 toque';
      }
    }
  }

  function renderLiveView(reason) {
    const container = document.getElementById('view-live');
    if (!container || !container.classList.contains('active')) return;

    const { state, getActiveMatch, getPlayerById, getActiveHalfForDisplay } = global.FutsalState;
    const { escapeHtml, renderKitSVG } = global.FutsalUIKit;
    const match = getActiveMatch();

    if (!match) {
      renderedLiveMatchId = null;
      syncWakeLock();
      container.innerHTML = `
        <div class="card empty-live-card">
          <h2>No hay ningún partido activo</h2>
          <p class="modal-desc">Crea un partido nuevo o abre uno existente desde la pestaña <strong>Partidos</strong>.</p>
          <button type="button" class="btn btn-primary" id="btn-go-matches">Ir a Partidos</button>
        </div>
      `;
      const goBtn = container.querySelector('#btn-go-matches');
      if (goBtn) goBtn.addEventListener('click', () => global.FutsalState.setView('matches'));
      return;
    }

    if (
      (reason === 'clock' || reason === 'live' || reason === 'possession' || reason === 'event_light') &&
      renderedLiveMatchId === match.id &&
      container.querySelector('#live-clock-display')
    ) {
      syncWakeLock(match);
      updateLiveLightControls(container, match);
      return;
    }

    if (
      reason === 'pin_select' &&
      renderedLiveMatchId === match.id &&
      container.querySelector('.court-list')
    ) {
      updatePinnedPlayerDom(container, match);
      return;
    }

    if (
      reason === 'sub_select' &&
      renderedLiveMatchId === match.id &&
      container.querySelector('.court-list')
    ) {
      updateSubSelectionDom(container, match);
      return;
    }

    if (
      reason === 'halftime_timer' &&
      renderedLiveMatchId === match.id &&
      container.querySelector('#halftime-overlay')
    ) {
      renderHalftimeOverlay(container, match);
      return;
    }

    renderedLiveMatchId = match.id;
    syncWakeLock();
    if (match.status === 'finished' && state.multiSubMode) {
      state.multiSubMode = false;
    }
    const live = match.liveState;
    const settings = state.settings;
    const isFinished = match.status === 'finished';
    const activeHalf = getActiveHalfForDisplay(match);
    const ourFouls = activeHalf === 2 ? live.teamFouls.half2 : live.teamFouls.half1;
    const oppFouls = activeHalf === 2 ? live.opponentFouls.half2 : live.opponentFouls.half1;
    const livePenalties = global.FutsalState.getLivePenalties(match, Date.now());
    const firstPenalty = livePenalties.length > 0 ? livePenalties[0] : null;
    const remMs = global.FutsalTimer.getRemainingMs(live.clock);
    const playerStats = computeQuickPlayerStats(match);
    const undoCount = global.FutsalState.getUndoCount(match.id);
    const lastAction = getLastActionDisplay(match);
    const pinnedPlayer = isFinished ? null : getValidPinnedPlayer(match);

    const phaseLabel = getPhaseLabel(match.status);
    const isAway = global.FutsalState.isMatchAway(match);
    const trackPasses = global.FutsalState.isTrackPassesEnabled(match);
    const poss = global.FutsalState.getLivePossession(match, Date.now());

    const ourDisplay = global.FutsalUIKit.getTeamAcronym(settings.teamName, settings.teamShortName);
    const oppDisplay = global.FutsalUIKit.getTeamAcronym(match.opponentName, match.opponentShortName);

    const leftSide = isAway
      ? {
          fullName: match.opponentName,
          display: oppDisplay,
          shirt: match.opponentColor,
          shorts: match.opponentShortsColor || '#111827',
          score: live.opponentScore,
          fouls: oppFouls
        }
      : {
          fullName: settings.teamName,
          display: ourDisplay,
          shirt: settings.shirtColor,
          shorts: settings.shortsColor,
          score: live.teamScore,
          fouls: ourFouls
        };

    const rightSide = isAway
      ? {
          fullName: settings.teamName,
          display: ourDisplay,
          shirt: settings.shirtColor,
          shorts: settings.shortsColor,
          score: live.teamScore,
          fouls: ourFouls
        }
      : {
          fullName: match.opponentName,
          display: oppDisplay,
          shirt: match.opponentColor,
          shorts: match.opponentShortsColor || '#111827',
          score: live.opponentScore,
          fouls: oppFouls
        };

    // Resumen estadístico rápido para la pantalla de Partido Finalizado
    let finishedSummaryHtml = '';
    if (isFinished) {
      const events = global.FutsalState.getMatchEvents(match.id);
      const counters = live.counters || {};
      const passesOk = Object.values(counters.passesOk || {}).reduce((a, b) => a + b, 0);
      const passesFail = Object.values(counters.passesFail || {}).reduce((a, b) => a + b, 0);
      const turnovers = Object.values(counters.turnovers || {}).reduce((a, b) => a + b, 0);
      const passTotal = passesOk + passesFail;
      const passPct = passTotal > 0 ? Math.round((passesOk / passTotal) * 100) + '%' : '0%';

      let shotsOn = 0;
      let shotsOff = 0;
      let saves = 0;
      let h1For = 0;
      let h1Ag = 0;
      let h2For = 0;
      let h2Ag = 0;
      const goalItems = [];

      events.forEach((ev) => {
        if (ev.type === 'shot_on') shotsOn += 1;
        else if (ev.type === 'shot_off') shotsOff += 1;
        else if (ev.type === 'save') saves += 1;
        else if (ev.type === 'goal') {
          shotsOn += 1;
          if (ev.half === 2) h2For += 1;
          else h1For += 1;
          const scorer = ev.playerId ? getPlayerById(ev.playerId) : null;
          const min = Math.floor((ev.elapsedSec || 0) / 60);
          const scorerTxt = scorer ? `${scorer.number} ${escapeHtml(scorer.name)}` : 'Gol';
          goalItems.push(`${scorerTxt} (${ev.half}.ª ${min}')`);
        } else if (ev.type === 'goal_conceded') {
          if (ev.half === 2) h2Ag += 1;
          else h1Ag += 1;
        }
      });

      const ourFoulsTotal = (live.teamFouls.half1 || 0) + (live.teamFouls.half2 || 0);
      const oppFoulsTotal = (live.opponentFouls.half1 || 0) + (live.opponentFouls.half2 || 0);
      const resultBadge =
        live.teamScore > live.opponentScore
          ? '<span class="fin-result-pill win">🏆 VICTORIA</span>'
          : live.teamScore < live.opponentScore
          ? '<span class="fin-result-pill loss">DERROTA</span>'
          : '<span class="fin-result-pill draw">🤝 EMPATE</span>';

      const h1Left = isAway ? h1Ag : h1For;
      const h1Right = isAway ? h1For : h1Ag;
      const h2Left = isAway ? h2Ag : h2For;
      const h2Right = isAway ? h2For : h2Ag;
      const foulsLeftTotal = isAway ? oppFoulsTotal : ourFoulsTotal;
      const foulsRightTotal = isAway ? ourFoulsTotal : oppFoulsTotal;
      const foulsH1Left = isAway ? live.opponentFouls.half1 : live.teamFouls.half1;
      const foulsH1Right = isAway ? live.teamFouls.half1 : live.opponentFouls.half1;
      const foulsH2Left = isAway ? live.opponentFouls.half2 : live.teamFouls.half2;
      const foulsH2Right = isAway ? live.teamFouls.half2 : live.opponentFouls.half2;

      finishedSummaryHtml = `
        <div class="live-col-finished">
          <div class="panel-box finished-summary-card">
            <div class="fin-top-banner">
              <span class="fin-saved-badge">✅ PARTIDO FINALIZADO Y GUARDADO</span>
              ${resultBadge}
            </div>

            <div class="fin-scoreboard-hero">
              <div class="fin-team">
                ${renderKitSVG(leftSide.shirt, leftSide.shorts)}
                <span>${escapeHtml(leftSide.fullName)}</span>
              </div>
              <div class="fin-score-big">${leftSide.score} : ${rightSide.score}</div>
              <div class="fin-team">
                ${renderKitSVG(rightSide.shirt, rightSide.shorts)}
                <span>${escapeHtml(rightSide.fullName)}</span>
              </div>
            </div>
            <div class="fin-meta-sub">
              ${escapeHtml(match.title)} (${isAway ? 'Visitante' : 'Local'}) · ${escapeHtml(match.date)} · 1.ª P (${h1Left}-${h1Right}) · 2.ª P (${h2Left}-${h2Right})
            </div>

            <div class="fin-kpi-grid">
              ${
                !trackPasses && passTotal === 0
                  ? `<div class="fin-kpi">
                      <span>Pérdidas de balón</span>
                      <strong>${turnovers}</strong>
                      <small>Registro de pases desactivado</small>
                    </div>`
                  : `<div class="fin-kpi">
                      <span>Pases (% Acierto)</span>
                      <strong>${passPct}</strong>
                      <small>${passesOk} OK / ${passesFail} fall. · ${turnovers} pérd.</small>
                    </div>`
              }
              <div class="fin-kpi">
                <span>Tiros / Paradas</span>
                <strong>${shotsOn} / ${shotsOn + shotsOff}</strong>
                <small>${shotsOn} a puerta · ${shotsOff} fuera · ${saves} par.</small>
              </div>
              <div class="fin-kpi">
                <span>Faltas totales</span>
                <strong>${foulsLeftTotal} - ${foulsRightTotal}</strong>
                <small>1.ª: ${foulsH1Left}-${foulsH1Right} · 2.ª: ${foulsH2Left}-${foulsH2Right}</small>
              </div>
              <div class="fin-kpi">
                <span>Goleadores</span>
                <strong>${goalItems.length}</strong>
                <small class="fin-scorers-line">${goalItems.length ? goalItems.join(' · ') : 'Sin goles anotados'}</small>
              </div>
              ${
                poss.totalMs > 0
                  ? `<div class="fin-kpi fin-kpi-full">
                      <div class="fin-poss-head">
                        <span>Posesión estimada</span>
                        <strong>${isAway ? `${poss.oppPct}% — ${poss.usPct}%` : `${poss.usPct}% — ${poss.oppPct}%`}</strong>
                      </div>
                      <div class="fin-poss-bar" aria-hidden="true">
                        <span class="fin-poss-fill ${isAway ? 'is-opp' : 'is-us'}" style="width:${isAway ? poss.oppPct : poss.usPct}%"></span>
                        <span class="fin-poss-fill ${isAway ? 'is-us' : 'is-opp'}" style="width:${isAway ? poss.usPct : poss.oppPct}%"></span>
                      </div>
                      <small>${escapeHtml(leftSide.display)} ${global.FutsalTimer.formatElapsedClock(isAway ? poss.oppMs : poss.usMs)} · ${escapeHtml(rightSide.display)} ${global.FutsalTimer.formatElapsedClock(isAway ? poss.usMs : poss.oppMs)}</small>
                    </div>`
                  : ''
              }
            </div>

            <div class="fin-actions-grid">
              <button type="button" class="btn btn-primary quick-pick-btn" id="btn-fin-stats">📊 Ver Estadísticas</button>
              <button type="button" class="btn btn-dark quick-pick-btn" id="btn-fin-timeline">📋 Ver Cronología / Acta</button>
              <button type="button" class="btn btn-success quick-pick-btn" id="btn-fin-download">📥 Descargar partido</button>
            </div>

            <div class="fin-secondary-row">
              <button type="button" class="btn" id="btn-fin-matches">➕ Ir a Partidos</button>
              <button type="button" class="btn btn-ghost-dark" id="btn-fin-reopen">🔓 Reabrir partido</button>
            </div>
          </div>
        </div>
      `;
    }

    container.innerHTML = `
      <!-- CABECERA SUPERIOR (3 COLUMNAS COMPACTAS) -->
      <header class="live-header">
        <div class="live-header-grid">
          <!-- IZQUIERDA: Menú + Jornada arriba, Reloj con controles abajo -->
          <div class="header-col-left">
            <div class="live-top-bar">
              <button type="button" id="btn-live-menu" class="btn-live-menu" title="Abrir menú de navegación" aria-label="Abrir menú de navegación" aria-expanded="false" aria-controls="top-nav">
                <svg viewBox="0 0 18 18" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true">
                  <path d="M2.5 4.5h13M2.5 9h13M2.5 13.5h13"/>
                </svg>
              </button>
              ${
                trackPasses && !isFinished
                  ? (() => {
                      const hasPoss = poss.totalMs > 0;
                      const leftIsUs = !isAway;
                      const rightIsUs = isAway;
                      const leftIsOwner = leftIsUs ? poss.activeOwner === 'us' : poss.activeOwner === 'opp';
                      const rightIsOwner = rightIsUs ? poss.activeOwner === 'us' : poss.activeOwner === 'opp';
                      const leftPctText = hasPoss ? `${leftIsUs ? poss.usPct : poss.oppPct}%` : '—';
                      const rightPctText = hasPoss ? `${rightIsUs ? poss.usPct : poss.oppPct}%` : '—';
                      const barLeft = hasPoss ? (leftIsUs ? poss.usPct : poss.oppPct) : 50;
                      const barRight = hasPoss ? (rightIsUs ? poss.usPct : poss.oppPct) : 50;
                      return `
                        <button
                          type="button"
                          id="btn-possession-pill"
                          class="possession-pill ${live.clock.running ? 'is-running' : 'is-paused'}"
                          data-owner="${poss.activeOwner || 'none'}"
                          title="Posesión estimada (${escapeHtml(leftSide.display)} vs ${escapeHtml(rightSide.display)}) · Toca para cambiar de equipo"
                          aria-label="Posesión estimada. Toca para cambiar al otro equipo"
                        >
                          <span class="poss-side is-left ${leftIsOwner ? 'is-active' : ''} ${leftIsUs ? 'is-us' : 'is-opp'}">
                            <span class="poss-dot" aria-hidden="true"></span>
                            <span class="poss-abbr">${escapeHtml(leftSide.display)}</span>
                            <span class="poss-pct tabular-num" id="poss-pct-left">${leftPctText}</span>
                          </span>
                          <span class="poss-center" aria-hidden="true">
                            <span class="poss-swap-icon">⇄</span>
                          </span>
                          <span class="poss-side is-right ${rightIsOwner ? 'is-active' : ''} ${rightIsUs ? 'is-us' : 'is-opp'}">
                            <span class="poss-pct tabular-num" id="poss-pct-right">${rightPctText}</span>
                            <span class="poss-abbr">${escapeHtml(rightSide.display)}</span>
                            <span class="poss-dot" aria-hidden="true"></span>
                          </span>
                          <span class="poss-progress-bar" aria-hidden="true">
                            <span class="poss-progress-left ${leftIsUs ? 'is-us' : 'is-opp'}" id="poss-bar-left" style="width:${barLeft}%"></span>
                            <span class="poss-progress-right ${rightIsUs ? 'is-us' : 'is-opp'}" id="poss-bar-right" style="width:${barRight}%"></span>
                          </span>
                        </button>
                      `;
                    })()
                  : `<div class="match-meta-badge">
                      <div class="match-meta-info">
                        <span class="meta-dot-indicator" aria-hidden="true"></span>
                        <span class="meta-jornada">${escapeHtml(match.title)}</span>
                        <span class="meta-dot">·</span>
                        <span class="meta-phase">${phaseLabel}</span>
                        <span class="meta-paused-pill" id="meta-paused-pill" style="${!live.clock.running && match.status !== 'finished' && match.status !== 'halftime' && remMs > 0 ? '' : 'display:none;'}">PAUSADO</span>
                      </div>
                    </div>`
              }
            </div>

            <div class="clock-panel">
              <div class="clock-display-wrap">
                <div id="live-clock-display" class="clock-display ${live.clock.running ? 'running' : ''} ${isFinished ? 'readonly' : ''}" title="${isFinished ? 'Partido finalizado' : 'Tocar para ajustar tiempo manualmente'}">
                  ${global.FutsalTimer.formatClock(remMs)}
                </div>
                <span class="clock-paused-tag" id="clock-paused-tag" style="${!live.clock.running && match.status !== 'finished' && match.status !== 'halftime' && remMs > 0 ? '' : 'display:none;'}">PAUSADO</span>
              </div>
              <div class="clock-divider" aria-hidden="true"></div>
              <div class="clock-buttons">
                <button type="button" id="btn-clock-start" class="btn-clock-icon btn-clock-play btn-clock-lg" title="${isFinished ? 'Partido finalizado' : 'Iniciar reloj'}" aria-label="Iniciar reloj" ${isFinished || live.clock.running ? 'disabled' : ''}>
                  <svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M4 3l9 5-9 5V3z"/></svg>
                </button>
                <button type="button" id="btn-clock-pause" class="btn-clock-icon btn-clock-pause btn-clock-lg" title="${isFinished ? 'Partido finalizado' : 'Pausar reloj'}" aria-label="Pausar reloj" ${isFinished || !live.clock.running ? 'disabled' : ''}>
                  <svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M4 3h3v10H4V3zm5 0h3v10H9V3z"/></svg>
                </button>
              </div>
            </div>
          </div>

          <!-- CENTRO: Equipos (Local : Visitante) + Marcador + Faltas integrados -->
          <div class="match-scoreboard" title="Marcador (${isAway ? 'Visitante' : 'Local'}) y faltas de la ${activeHalf}.ª parte">
            <div class="scoreboard-grid">
              <div class="team-side team-home">
                <div class="kit-badge ${!isAway ? 'is-club-kit' : ''}">${renderKitSVG(leftSide.shirt, leftSide.shorts)}</div>
                <div class="team-name-label" title="${escapeHtml(leftSide.fullName)}">${escapeHtml(leftSide.display)}</div>
              </div>

              <div class="score-box" aria-label="Marcador">
                <span>${leftSide.score}</span>
                <span class="score-sep">:</span>
                <span>${rightSide.score}</span>
              </div>

              <div class="team-side team-away">
                <div class="team-name-label" title="${escapeHtml(rightSide.fullName)}">${escapeHtml(rightSide.display)}</div>
                <div class="kit-badge ${isAway ? 'is-club-kit' : ''}">${renderKitSVG(rightSide.shirt, rightSide.shorts)}</div>
              </div>

              <div class="scoreboard-divider" aria-hidden="true"></div>

              <div class="foul-bar-row">
                <div class="foul-slot is-home">
                  ${buildFoulDotsHtml(leftSide.fouls, 'home')}
                  <span class="foul-pill ${foulClass(leftSide.fouls)}" title="Faltas ${escapeHtml(leftSide.fullName)} (${activeHalf}.ª parte)${leftSide.fouls > 5 ? ' · Más de 5 faltas (doble penalti)' : ''}">${buildFoulPillContent(leftSide.fouls)}</span>
                </div>

                <div class="foul-label-center" id="foul-center-slot">FALTAS</div>

                <div class="foul-slot is-away">
                  <span class="foul-pill ${foulClass(rightSide.fouls)}" title="Faltas ${escapeHtml(rightSide.fullName)} (${activeHalf}.ª parte)${rightSide.fouls > 5 ? ' · Más de 5 faltas (doble penalti)' : ''}">${buildFoulPillContent(rightSide.fouls)}</span>
                  ${buildFoulDotsHtml(rightSide.fouls, 'away')}
                </div>
              </div>
            </div>
          </div>

          <!-- DERECHA: Fases en cuadrado 2x2 -->
          <div class="header-col-right">
            <div class="phase-pills" role="group" aria-label="Fase del partido">
              <button type="button" class="phase-btn ${match.status === 'pre' || match.status === 'half1' ? 'active' : ''}" data-phase="half1">1.ª Parte</button>
              <button type="button" class="phase-btn phase-halftime ${match.status === 'halftime' ? 'active' : ''}" data-phase="halftime">Descanso</button>
              <button type="button" class="phase-btn ${match.status === 'half2' ? 'active' : ''}" data-phase="half2">2.ª Parte</button>
              <button type="button" class="phase-btn phase-finished ${match.status === 'finished' ? 'active' : ''}" data-phase="finished">Final</button>
            </div>
          </div>
        </div>
      </header>

      <!-- CUERPO EN VIVO: 3 COLUMNAS (o 1+2 si partido finalizado) -->
      <div class="live-grid ${isFinished ? 'is-finished' : ''}">
        <!-- COLUMNA IZQUIERDA: 5 EN PISTA + BANQUILLO -->
        <div class="live-col-players ${isFinished ? 'readonly-players' : ''}">
          <div class="panel-box court-box">
            <div class="panel-header">
              <span>En Pista (${live.onCourtIds.length})</span>
              <div class="court-header-actions">
                ${
                  !isFinished && live.benchIds.length > 0 && live.onCourtIds.length >= 1
                    ? `<button type="button" class="btn-multi-sub ${state.multiSubMode ? 'active' : ''}" id="btn-multi-sub" title="Modo cambios múltiples seguidos">${state.multiSubMode ? 'Listo' : 'Multi'}</button>`
                    : ''
                }
                ${
                  !isFinished && live.onCourtIds.length >= 2
                    ? '<button type="button" class="btn-gk-switch" id="btn-switch-gk" title="Cambiar quién actúa como portero en pista">Portero</button>'
                    : ''
                }
                ${
                  isFinished
                    ? '<span class="zone-hint">Solo lectura</span>'
                    : state.subEnteringId
                    ? `<span id="court-header-hint" class="zone-hint is-sub-hint">${
                        live.onCourtIds.length < 5 ? 'Toca hueco o pista' : 'Elige sale'
                      }</span>`
                    : state.multiSubMode
                    ? '<span id="court-header-hint" class="zone-hint is-sub-hint"></span>'
                    : '<span id="court-header-hint" class="zone-hint">1 toque</span>'
                }
              </div>
            </div>
            ${
              !isFinished
                ? `<div class="multi-sub-banner ${state.multiSubMode ? '' : 'hidden'}" id="multi-sub-banner">
                    <span>🔄 Cambios múltiples: toca suplente y jugador de pista para rotar seguidos</span>
                    <button type="button" class="btn btn-sm btn-primary" id="btn-multi-sub-done">Listo</button>
                  </div>`
                : ''
            }
            <div class="court-list court-2x2">
              ${live.onCourtIds
                .map((pId, idx) => {
                  const p = getPlayerById(pId);
                  if (!p) return '';
                  const isGk = idx === 0;
                  const s = playerStats[p.id] || { goals: 0, assists: 0, passesOk: 0, saves: 0, yellow: 0, red: 0 };
                  const expelled = s.red > 0 || s.yellow >= 2;
                  const isPinned = Boolean(pinnedPlayer && pinnedPlayer.id === p.id);
                  const times = global.FutsalState.getPlayerLiveTime(match, p.id);
                  if (isGk) {
                    return `
                      <div class="player-row is-gk ${state.subEnteringId ? 'sub-target' : ''} ${isPinned ? 'pinned' : ''} ${expelled ? 'expelled' : ''}" data-court-player="${p.id}" role="button" tabindex="0">
                        <div class="dorsal-badge">${p.number}</div>
                        <div class="player-info gk-player-info">
                          <div class="gk-name-line">
                            <span class="player-name">${escapeHtml(p.name)}</span>
                            <span class="gk-pill">POR</span>
                            ${s.yellow >= 1 ? '<span class="card-dot yellow" title="Amarilla"></span>' : ''}
                            ${s.yellow >= 2 ? '<span class="card-dot yellow" title="2.ª Amarilla"></span>' : ''}
                            ${s.red >= 1 ? '<span class="card-dot red" title="Roja"></span>' : ''}
                          </div>
                          <div class="player-subline gk-pin-line">${isPinned ? '<span class="pin-pill">1 TOQUE</span>' : ''}</div>
                        </div>
                        <div class="player-times">
                          <span class="time-chip time-stint" data-player-stint="${p.id}" title="Tiempo seguido en pista">${global.FutsalTimer.formatElapsedClock(times.stintMs)}</span>
                          <span class="time-chip time-total" data-player-total="${p.id}" title="Tiempo total jugado">${global.FutsalTimer.formatElapsedClock(times.totalMs)}</span>
                        </div>
                      </div>
                    `;
                  }
                  return `
                    <div class="player-row court-card ${state.subEnteringId ? 'sub-target' : ''} ${isPinned ? 'pinned' : ''} ${expelled ? 'expelled' : ''}" data-court-player="${p.id}" role="button" tabindex="0">
                      <div class="court-card-top">
                        <div class="dorsal-badge">${p.number}</div>
                        <div class="player-info">
                          <div class="player-name">${escapeHtml(p.name)}</div>
                          <div class="player-subline">
                            <span>${escapeHtml(p.position)}</span>
                            ${s.yellow >= 1 ? '<span class="card-dot yellow" title="Amarilla"></span>' : ''}
                            ${s.yellow >= 2 ? '<span class="card-dot yellow" title="2.ª Amarilla"></span>' : ''}
                            ${s.red >= 1 ? '<span class="card-dot red" title="Roja"></span>' : ''}
                            ${isPinned ? '<span class="pin-pill">1 TOQUE</span>' : ''}
                          </div>
                        </div>
                      </div>
                      <div class="player-times court-card-times">
                        <span class="time-chip time-stint" data-player-stint="${p.id}" title="Tiempo seguido en pista">${global.FutsalTimer.formatElapsedClock(times.stintMs)}</span>
                        <span class="time-chip time-total" data-player-total="${p.id}" title="Tiempo total jugado">${global.FutsalTimer.formatElapsedClock(times.totalMs)}</span>
                      </div>
                    </div>
                  `;
                })
                .join('')}
              ${
                live.onCourtIds.length < 5
                  ? `
                    <button type="button" class="player-row court-card court-empty-slot ${state.subEnteringId ? 'sub-target' : ''}" data-court-enter-slot="true">
                      <div class="court-card-top">
                        <div class="dorsal-badge" style="background:#64748B;">+</div>
                        <div class="player-info">
                          <div class="player-name" style="color:var(--text-muted);">${state.subEnteringId ? 'Entrar aquí (5.º)' : 'Hueco libre'}</div>
                          <div class="player-subline">
                            ${
                              firstPenalty
                                ? `<span class="penalty-chip ${firstPenalty.liveRemainingMs === 0 ? 'ready' : ''}" data-penalty-timer="${firstPenalty.id}">${
                                    firstPenalty.liveRemainingMs === 0
                                      ? '✅ 00:00 · 5.º listo'
                                      : `⏳ ${global.FutsalTimer.formatClock(firstPenalty.liveRemainingMs)}`
                                  }</span>`
                                : `<span>${state.subEnteringId ? 'Toca para entrar' : 'Elige suplente'}</span>`
                            }
                          </div>
                        </div>
                      </div>
                    </button>
                  `
                  : ''
              }
            </div>
          </div>

          <div class="panel-box bench-box">
            <div class="panel-header">
              <span>Banquillo (${live.benchIds.length})</span>
              ${isFinished ? '<span class="zone-hint">Solo lectura</span>' : ''}
            </div>
            <div class="bench-list">
              ${
                live.benchIds.length === 0
                  ? '<div style="font-size:0.8rem; color:var(--text-muted);">Sin suplentes en banquillo</div>'
                  : live.benchIds
                      .map((pId) => {
                        const p = getPlayerById(pId);
                        if (!p) return '';
                        const isEntering = state.subEnteringId === p.id;
                        const s = playerStats[p.id] || { yellow: 0, red: 0 };
                        const cInfo = global.FutsalState.getPlayerCardCount(match.id, p.id);
                        const times = global.FutsalState.getPlayerLiveTime(match, p.id);
                        return `
                          <button type="button" class="player-row bench-row ${isEntering ? 'entering' : ''} ${cInfo.expelled ? 'expelled' : ''}" data-bench-player="${p.id}">
                            <div class="bench-card-top">
                              <div class="dorsal-badge">${p.number}</div>
                              <div class="player-name">${escapeHtml(p.name)}</div>
                            </div>
                            <div class="bench-card-bottom">
                              <div class="player-subline">
                                <span>${escapeHtml(p.position)}</span>
                                ${s.yellow >= 1 ? '<span class="card-dot yellow" title="Amarilla"></span>' : ''}
                                ${s.yellow >= 2 ? '<span class="card-dot yellow" title="2.ª Amarilla"></span>' : ''}
                                ${s.red >= 1 ? '<span class="card-dot red" title="Roja"></span>' : ''}
                                ${isEntering ? '<span class="tag-entra">ENTRA</span>' : ''}
                              </div>
                              <span class="time-chip time-total" data-player-total="${p.id}" title="Tiempo total jugado">${global.FutsalTimer.formatElapsedClock(times.totalMs)}</span>
                            </div>
                          </button>
                        `;
                      })
                      .join('')
              }
            </div>
          </div>

          ${
            !isFinished
              ? `<div class="players-card-bar">
            <button type="button" class="action-btn-compact act-def-card btn-card-dock" data-action="card">
              <span class="action-icon" aria-hidden="true">${getActionIconSvg('card')}</span>
              <span class="action-label">Tarjeta (Amarilla / Roja)</span>
            </button>
          </div>`
              : ''
          }
        </div>

        ${
          isFinished
            ? finishedSummaryHtml
            : `
        <!-- COLUMNA DERECHA (EN TABLET): ATAQUE Y DEFENSA/PORTERÍA -->
        <div class="live-col-actions ${pinnedPlayer ? 'has-pinned' : ''}">
          <!-- ZONA ATAQUE -->
          <div class="panel-box zone-attack">
            <div class="panel-header">
              <span>Ataque</span>
              <span class="zone-hint-slot">${renderZoneHintHtml(pinnedPlayer)}</span>
            </div>
            <div class="attack-grid ${trackPasses ? '' : 'is-no-passes'}">
              <!-- Fila 1 -->
              <button type="button" class="action-btn act-zone-pos" data-action="dribble_ok">
                <span class="action-icon" aria-hidden="true">${getActionIconSvg('dribble_ok')}</span>
                <span class="action-label">REGATE OK</span>
              </button>
              <button type="button" class="action-btn act-zone-pos" data-action="shot_on">
                <span class="action-icon" aria-hidden="true">${getActionIconSvg('shot_on')}</span>
                <span class="action-label">TIRO A PUERTA</span>
              </button>
              ${
                trackPasses
                  ? `<button type="button" class="action-btn act-zone-pos" data-action="pass_ok">
                      <span class="action-icon" aria-hidden="true">${getActionIconSvg('pass_ok')}</span>
                      <span class="action-label">PASE OK</span>
                    </button>`
                  : ''
              }

              <!-- Fila 2 -->
              <button type="button" class="action-btn act-zone-neg" data-action="turnover">
                <span class="action-icon" aria-hidden="true">${getActionIconSvg('turnover')}</span>
                <span class="action-label">PÉRDIDA</span>
              </button>
              <button type="button" class="action-btn act-zone-neg" data-action="shot_off">
                <span class="action-icon" aria-hidden="true">${getActionIconSvg('shot_off')}</span>
                <span class="action-label">TIRO FUERA</span>
              </button>
              ${
                trackPasses
                  ? `<button type="button" class="action-btn act-zone-neg" data-action="pass_fail">
                      <span class="action-icon" aria-hidden="true">${getActionIconSvg('pass_fail')}</span>
                      <span class="action-label">PASE FALLADO</span>
                    </button>`
                  : ''
              }

              <!-- Fila 3 -->
              <button type="button" class="action-btn act-goal" data-action="goal">
                <span class="action-icon" aria-hidden="true">${getActionIconSvg('goal')}</span>
                <span class="action-label">GOL</span>
                <small>+ Asistencia</small>
              </button>
            </div>
          </div>

          <!-- ZONA DEFENSA Y PORTERÍA -->
          <div class="panel-box zone-defense">
            <div class="panel-header">
              <span>Defensa y Portería</span>
            </div>
            <div class="defense-grid">
              <button type="button" class="action-btn act-conceded" data-action="goal_conceded">
                <span class="action-icon" aria-hidden="true">${getActionIconSvg('goal_conceded')}</span>
                <span class="action-label">GOL ENCAJADO</span>
                <small>Portero</small>
              </button>
              <button type="button" class="action-btn act-def-neutral" data-action="save">
                <span class="action-icon" aria-hidden="true">${getActionIconSvg('save')}</span>
                <span class="action-label">PARADA</span>
                <small>Portero</small>
              </button>
              <button type="button" class="action-btn act-def-neutral" data-action="recovery">
                <span class="action-icon" aria-hidden="true">${getActionIconSvg('recovery')}</span>
                <span class="action-label">RECUPERACIÓN</span>
              </button>
            </div>
          </div>
        </div>

        <!-- COLUMNA CENTRAL (EN TABLET): ÚLTIMA ACCIÓN + DESHACER + GLOBALES DE EQUIPO -->
        <div class="live-col-global">
          <div class="panel-box zone-common">
            <div class="global-stack">
              <div id="last-action-card" class="last-action-card ${lastAction.hasAction ? 'has-action' : 'is-empty'}" aria-live="polite">
                <div class="last-action-title-row">
                  <span class="last-action-dot" aria-hidden="true"></span>
                  <span class="last-action-label">ÚLTIMA ACCIÓN</span>
                </div>
                <div id="last-action-name" class="last-action-name">${escapeHtml(lastAction.actionTitle)}</div>
                <div id="last-action-player" class="last-action-player">${escapeHtml(lastAction.playerText)}</div>
              </div>
              <button type="button" id="btn-undo" class="btn btn-undo btn-undo-global" ${undoCount === 0 ? 'disabled' : ''}>
                <span class="btn-undo-icon" aria-hidden="true">${getActionIconSvg('undo')}</span><span>DESHACER</span>
              </button>
              <button type="button" class="action-btn act-common-btn" data-global="corner_for">
                <span class="action-icon" aria-hidden="true">${getActionIconSvg('corner_for')}</span>
                <span class="action-label">CÓRNER A FAVOR</span>
              </button>
              <button type="button" class="action-btn act-common-btn" data-global="foul_for">
                <span class="action-icon" aria-hidden="true">${getActionIconSvg('foul_for')}</span>
                <span class="action-label">FALTA A FAVOR</span>
              </button>
              <button type="button" class="action-btn act-common-btn" data-global="corner_against">
                <span class="action-icon" aria-hidden="true">${getActionIconSvg('corner_against')}</span>
                <span class="action-label">CÓRNER EN CONTRA</span>
              </button>
              <button type="button" class="action-btn act-common-warn" data-global="foul_against">
                <span class="action-icon" aria-hidden="true">${getActionIconSvg('foul_against')}</span>
                <span class="action-label">FALTA EN CONTRA</span>
              </button>
            </div>
          </div>
        </div>
        `
        }
      </div>

      <!-- Ventana rápida centrada en pantalla para elegir jugador en pista -->
      <div id="actions-picker-overlay" class="actions-picker-overlay" role="dialog" aria-modal="true"></div>

      <!-- Cuenta atrás grande de Descanso (solo se cierra por acción del usuario) -->
      <div id="halftime-overlay" class="halftime-overlay" role="dialog" aria-modal="true"></div>
    `;

    renderHalftimeOverlay(container, match);
    bindLiveEvents(container, match);
    updateClockDomOnly();
  }

  function bindLiveEvents(container, match) {
    const { showToast, openModal, closeModal, escapeHtml } = global.FutsalUIKit;

    // Botón menú hamburguesa (despliega la barra global en Partido en Vivo)
    const menuBtn = container.querySelector('#btn-live-menu');
    if (menuBtn) {
      menuBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (global.FutsalApp && typeof global.FutsalApp.toggleLiveNav === 'function') {
          global.FutsalApp.toggleLiveNav();
        }
      });
    }

    // Fases del partido
    container.querySelectorAll('[data-phase]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const phase = btn.dataset.phase;
        if (phase === 'finished') {
          if (match.status === 'finished') return;
          const settings = global.FutsalState.state.settings;
          const isAwayMatch = global.FutsalState.isMatchAway(match);
          const finLeftName = isAwayMatch ? match.opponentName : settings.teamName;
          const finRightName = isAwayMatch ? settings.teamName : match.opponentName;
          const finLeftScore = isAwayMatch ? match.liveState.opponentScore : match.liveState.teamScore;
          const finRightScore = isAwayMatch ? match.liveState.teamScore : match.liveState.opponentScore;
          openModal(`
            <h3 class="modal-title">¿Finalizar el partido?</h3>
            <div class="modal-match-summary">
              <div>
                <div class="card-subtitle" style="margin-top:0;">${escapeHtml(match.title)} · ${isAwayMatch ? 'Visitante' : 'Local'}</div>
                <div style="font-weight:900; font-size:1rem;">${escapeHtml(finLeftName)} vs ${escapeHtml(finRightName)}</div>
              </div>
              <div class="modal-score-pill">
                ${finLeftScore} : ${finRightScore}
              </div>
            </div>
            <p class="modal-desc">
              Se detendrá el reloj y todos los registros quedarán guardados en el historial y estadísticas de temporada.
            </p>
            <div class="modal-stack-actions">
              <button type="button" class="btn btn-danger quick-pick-btn" id="btn-confirm-finish">
                Sí, finalizar y guardar partido
              </button>
              <button type="button" class="btn btn-primary quick-pick-btn" id="btn-confirm-finish-stats">
                Finalizar y ver Estadísticas
              </button>
              <button type="button" class="btn" id="btn-cancel-finish">
                Cancelar (seguir en el partido)
              </button>
            </div>
          `, { lockBackdrop: true });

          const cancelFinBtn = document.getElementById('btn-cancel-finish');
          const finBtn = document.getElementById('btn-confirm-finish');
          const finStatsBtn = document.getElementById('btn-confirm-finish-stats');
          const runFinish = async (openStats) => {
            if (finBtn.disabled) return;
            finBtn.disabled = true;
            finStatsBtn.disabled = true;
            if (cancelFinBtn) cancelFinBtn.disabled = true;
            await global.FutsalState.setMatchPhase('finished');
            closeModal();
            showToast('Partido finalizado y guardado');
            if (openStats) global.FutsalState.setView('stats');
          };
          cancelFinBtn.addEventListener('click', closeModal);
          finBtn.addEventListener('click', () => runFinish(false));
          finStatsBtn.addEventListener('click', () => runFinish(true));
          return;
        }

        if (phase === match.status) return;
        if (phase === 'half1' && match.status === 'pre') {
          showToast('Pulsa ▶ o una acción para iniciar la 1.ª Parte');
          return;
        }
        const remNow = global.FutsalTimer.getRemainingMs(match.liveState.clock);
        const isGoingBackFromSecondHalf =
          (match.status === 'half2' && (phase === 'half1' || phase === 'halftime')) ||
          match.status === 'finished';
        const isAccidentalForwardJump =
          (match.status === 'pre' || match.status === 'half1') &&
          (phase === 'halftime' || phase === 'half2') &&
          remNow > 0;
        if (isGoingBackFromSecondHalf || isAccidentalForwardJump) {
          const phaseNames = { half1: '1.ª Parte', halftime: 'Descanso', half2: '2.ª Parte' };
          const msg = isAccidentalForwardJump
            ? `Todavía quedan ${global.FutsalTimer.formatClock(remNow)} en el reloj. ¿Seguro que quieres pasar a "${phaseNames[phase] || phase}"?`
            : `Vas a cambiar el estado actual a "${phaseNames[phase] || phase}". No se perderán los eventos ni las faltas ya registradas.`;
          global.FutsalUIKit.openConfirmModal({
            title: '¿Cambiar fase del partido?',
            message: msg,
            confirmText: `Sí, pasar a ${phaseNames[phase] || phase}`,
            confirmClass: 'btn-primary',
            lockBackdrop: true,
            onConfirm: async () => {
              const prevStatus = match.status;
              await global.FutsalState.setMatchPhase(phase);
              if (phase === 'halftime' && (prevStatus === 'pre' || prevStatus === 'half1')) {
                showToast('Descanso: 2.ª parte preparada');
              }
            }
          });
          return;
        }

        const prevStatus = match.status;
        await global.FutsalState.setMatchPhase(phase);
        if (phase === 'halftime' && (prevStatus === 'pre' || prevStatus === 'half1')) {
          showToast('Descanso: 2.ª parte preparada');
        }
      });
    });

    // Conmutador manual de Posesión (1 toque)
    const possPillBtn = container.querySelector('#btn-possession-pill');
    if (possPillBtn) {
      possPillBtn.addEventListener('click', () => {
        global.FutsalUIKit.vibrateTap(14);
        global.FutsalState.togglePossessionOwner();
      });
    }

    // Cronómetro
    const startBtn = container.querySelector('#btn-clock-start');
    const pauseBtn = container.querySelector('#btn-clock-pause');
    if (startBtn) {
      startBtn.addEventListener('click', () => {
        if (match.status === 'finished') return;
        global.FutsalUIKit.vibrateTap(20);
        global.FutsalState.startClock();
      });
    }
    if (pauseBtn) {
      pauseBtn.addEventListener('click', () => {
        if (match.status === 'finished') return;
        global.FutsalUIKit.vibrateTap(20);
        global.FutsalState.pauseClock();
      });
    }

    const openClockAdjustModal = () => {
      const clock = match.liveState.clock;
      const durationMs = clock.durationMs || global.FutsalTimer.HALF_DURATION_MS;
      const durText = global.FutsalTimer.formatClock(durationMs);
      const maxMin = Math.max(1, Math.ceil(durationMs / 60000));
      const rem = global.FutsalTimer.getRemainingMs(clock);
      const totalSec = Math.ceil(rem / 1000);
      const m = Math.floor(totalSec / 60);
      const s = totalSec % 60;
      openModal(`
        <h3 class="modal-title">Ajustar Cronómetro</h3>
        <div class="clock-modal-live-readout" id="clock-modal-live-readout">${global.FutsalTimer.formatClock(rem)}</div>
        <div style="display:flex; gap:8px; flex-wrap:wrap; justify-content:center;">
          <button type="button" class="btn" data-adj="-60">-1 min</button>
          <button type="button" class="btn" data-adj="-10">-10 seg</button>
          <button type="button" class="btn" data-adj="10">+10 seg</button>
          <button type="button" class="btn" data-adj="60">+1 min</button>
        </div>
        <form id="clock-exact-form" class="form-grid" style="margin-top:8px;">
          <div class="field">
            <label for="adj-min">Minutos (0-${maxMin})</label>
            <input id="adj-min" type="number" min="0" max="${maxMin}" value="${m}" required />
          </div>
          <div class="field">
            <label for="adj-sec">Segundos (0-59)</label>
            <input id="adj-sec" type="number" min="0" max="59" value="${s}" required />
          </div>
          <div class="modal-actions" style="grid-column:1/-1;">
            <button type="button" class="btn" id="btn-close-modal">Cerrar</button>
            <button type="submit" class="btn btn-primary">Aplicar tiempo</button>
          </div>
        </form>
        <div style="border-top:1px solid var(--border-subtle); padding-top:10px; display:flex; justify-content:center;">
          <button type="button" class="btn btn-danger btn-sm" id="btn-modal-reset-clock">↺ Reiniciar esta parte a ${durText}</button>
        </div>
      `);
      const syncClockModalReadout = () => {
        const curRem = global.FutsalTimer.getRemainingMs(match.liveState.clock);
        const curTot = Math.ceil(curRem / 1000);
        const readout = document.getElementById('clock-modal-live-readout');
        const minIn = document.getElementById('adj-min');
        const secIn = document.getElementById('adj-sec');
        if (readout) readout.textContent = global.FutsalTimer.formatClock(curRem);
        if (minIn) minIn.value = String(Math.floor(curTot / 60));
        if (secIn) secIn.value = String(curTot % 60);
      };
      document.querySelectorAll('[data-adj]').forEach((b) => {
        b.addEventListener('click', async () => {
          if (b.disabled) return;
          b.disabled = true;
          try {
            global.FutsalUIKit.vibrateTap(12);
            await global.FutsalState.adjustClockSeconds(Number(b.dataset.adj));
            syncClockModalReadout();
          } finally {
            b.disabled = false;
          }
        });
      });
      document.getElementById('btn-close-modal').addEventListener('click', closeModal);
      document.getElementById('btn-modal-reset-clock').addEventListener('click', () => {
        global.FutsalUIKit.openConfirmModal({
          title: '¿Reiniciar cronómetro?',
          message: `El reloj de esta parte volverá a ${durText} y quedará pausado.`,
          confirmText: `Reiniciar a ${durText}`,
          confirmClass: 'btn-danger',
          lockBackdrop: true,
          onConfirm: async () => {
            await global.FutsalState.resetCurrentHalfClock();
            showToast(`Reloj reiniciado a ${durText}`);
          }
        });
      });
      const exactForm = document.getElementById('clock-exact-form');
      exactForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const subBtn = exactForm.querySelector('button[type="submit"]');
        if (subBtn && subBtn.disabled) return;
        if (subBtn) subBtn.disabled = true;
        const nm = Math.max(0, Math.min(maxMin, Number(document.getElementById('adj-min').value)));
        const ns = Math.max(0, Math.min(59, Number(document.getElementById('adj-sec').value)));
        await global.FutsalState.setExactClock(nm, ns);
        closeModal();
      });
    };

    const clockDisplay = container.querySelector('#live-clock-display');
    if (clockDisplay && match.status !== 'finished') {
      clockDisplay.addEventListener('click', openClockAdjustModal);
    }

    if (match.status === 'finished') {
      const finStats = container.querySelector('#btn-fin-stats');
      const finTimeline = container.querySelector('#btn-fin-timeline');
      const finDownload = container.querySelector('#btn-fin-download');
      const finMatches = container.querySelector('#btn-fin-matches');
      const finReopen = container.querySelector('#btn-fin-reopen');

      if (finStats) {
        finStats.addEventListener('click', () => {
          global.FutsalUIStats.openMatchStats(match.id, 'all', 'live');
        });
      }
      if (finTimeline) {
        finTimeline.addEventListener('click', () => {
          global.FutsalUITimeline.openMatchTimeline(match.id, 'live');
        });
      }
      if (finMatches) finMatches.addEventListener('click', () => global.FutsalState.setView('matches'));
      if (finDownload) {
        finDownload.addEventListener('click', () => {
          global.FutsalReport.openDownloadModal(match);
        });
      }
      if (finReopen) {
        finReopen.addEventListener('click', () => {
          global.FutsalUIKit.openConfirmModal({
            title: '¿Reabrir el partido?',
            message: 'Volverá a la 2.ª Parte con el reloj pausado para poder anotar o corregir acciones en vivo.',
            confirmText: 'Sí, reabrir partido',
            confirmClass: 'btn-primary',
            onConfirm: async () => {
              await global.FutsalState.setMatchPhase('half2');
              showToast('Partido reabierto en 2.ª Parte');
            }
          });
        });
      }
      return;
    }

    // Deshacer
    const undoBtn = container.querySelector('#btn-undo');
    if (undoBtn) {
      undoBtn.addEventListener('click', async () => {
        if (undoBtn.disabled) return;
        undoBtn.disabled = true;
        global.FutsalUIKit.vibrateTap(16);
        try {
          const label = await global.FutsalState.undoLastAction();
          if (label) showToast(`Deshecho: ${label}`);
        } finally {
          undoBtn.disabled = global.FutsalState.getUndoCount(match.id) === 0;
        }
      });
    }

    // Modo cambios múltiples (rotación rápida)
    const multiSubBtn = container.querySelector('#btn-multi-sub');
    const multiDoneBtn = container.querySelector('#btn-multi-sub-done');
    if (multiSubBtn) {
      multiSubBtn.addEventListener('click', () => {
        global.FutsalUIKit.vibrateTap(14);
        global.FutsalState.toggleMultiSubMode();
      });
    }
    if (multiDoneBtn) {
      multiDoneBtn.addEventListener('click', () => {
        global.FutsalUIKit.vibrateTap(14);
        global.FutsalState.toggleMultiSubMode(false);
      });
    }

    // Cambiar portero entre jugadores en pista (excluye al portero actual)
    const switchGkBtn = container.querySelector('#btn-switch-gk');
    if (switchGkBtn) {
      switchGkBtn.addEventListener('click', () => {
        global.FutsalUIKit.vibrateTap(14);
        const currentGkId = match.liveState.onCourtIds[0] || null;
        openInZonePlayerPicker(container, match, {
          title: 'POR — ¿Quién actúa como portero en pista?',
          cancelLabel: 'Cancelar',
          excludeIds: currentGkId ? [currentGkId] : [],
          onPick: async (player) => {
            if (match.liveState.onCourtIds[0] === player.id) {
              showToast(`${player.number} ${player.name} ya es el portero`);
              return true;
            }
            await global.FutsalState.setCourtGoalkeeper(player.id);
            showToast(`🧤 Portero en pista: ${player.number} ${player.name}`);
            return true;
          }
        });
      });
    }

    // Completar quinteto cuando hay hueco libre por expulsión
    const enterSlot = container.querySelector('[data-court-enter-slot]');
    if (enterSlot) {
      enterSlot.addEventListener('click', async () => {
        const { state } = global.FutsalState;
        if (!state.subEnteringId) {
          showToast('Selecciona primero un jugador del banquillo');
          return;
        }
        const enteringId = state.subEnteringId;
        const activePens = global.FutsalState.getLivePenalties(match, Date.now());
        const stillBlockingCount = activePens.filter((p) => p.liveRemainingMs > 0).length;
        const blockingPen = activePens.find((p) => p.liveRemainingMs > 0);
        const finishEnter = async () => {
          global.FutsalUIKit.vibrateTap(20);
          const ok = await global.FutsalState.enterCourtFromBench(enteringId);
          if (ok) showToast('Jugador incorporado a pista');
        };
        if (blockingPen && match.liveState.onCourtIds.length + stillBlockingCount >= 5) {
          global.FutsalUIKit.openConfirmModal({
            title: 'Sanción de 2:00 en curso',
            message: `Todavía quedan ${global.FutsalTimer.formatClock(blockingPen.liveRemainingMs)} de inferioridad. ¿Quieres incorporar igualmente al jugador?`,
            confirmText: 'Sí, incorporar',
            confirmClass: 'btn-primary',
            lockBackdrop: true,
            onConfirm: finishEnter
          });
          return;
        }
        await finishEnter();
      });
    }

    bindUnpinButtons(container);

    // Clic en pista: si hay suplente entrando -> sustitución; si no -> fijar jugador (1 toque o cambio Pista → Banquillo)
    container.querySelectorAll('[data-court-player]').forEach((row) => {
      row.addEventListener('click', async () => {
        const courtPlayerId = row.dataset.courtPlayer;
        const { state } = global.FutsalState;

        if (state.subEnteringId) {
          global.FutsalUIKit.vibrateTap(22);
          const enteringId = state.subEnteringId;
          const prevFirst = match.liveState.onCourtIds[0];
          const ok = await global.FutsalState.performSubstitution(enteringId, courtPlayerId);
          if (ok) {
            const wasAutoPromoted = prevFirst !== courtPlayerId && match.liveState.onCourtIds[0] === enteringId;
            if (!wasAutoPromoted) showToast('Cambio registrado');
          }
        } else {
          global.FutsalUIKit.vibrateTap(12);
          global.FutsalState.togglePinnedPlayer(courtPlayerId);
        }
      });
    });

    // Tocar suplente en banquillo: bidireccional (si hay jugador fijado en pista -> cambio directo; si no -> marcar ENTRA)
    container.querySelectorAll('[data-bench-player]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const benchId = btn.dataset.benchPlayer;
        const cInfo = global.FutsalState.getPlayerCardCount(match.id, benchId);
        if (cInfo.expelled) {
          showToast('Jugador expulsado: no puede entrar');
          return;
        }
        const { state } = global.FutsalState;
        const pinnedInCourt = getValidPinnedPlayer(match);
        if (pinnedInCourt && !state.multiSubMode) {
          global.FutsalUIKit.vibrateTap(22);
          const prevFirst = match.liveState.onCourtIds[0];
          const ok = await global.FutsalState.performSubstitution(benchId, pinnedInCourt.id);
          if (ok) {
            const wasAutoPromoted = prevFirst !== pinnedInCourt.id && match.liveState.onCourtIds[0] === benchId;
            if (!wasAutoPromoted) showToast('Cambio registrado');
          }
          return;
        }
        global.FutsalUIKit.vibrateTap(12);
        state.subEnteringId = state.subEnteringId === benchId ? null : benchId;
        global.FutsalState.notify('sub_select');
      });
    });

    const ACTION_TITLES = {
      pass_ok: 'PASE OK',
      pass_fail: 'PASE FALLADO',
      turnover: 'PÉRDIDA',
      shot_on: 'TIRO A PUERTA',
      shot_off: 'TIRO FUERA',
      dribble_ok: 'REGATE OK',
      recovery: 'RECUPERACIÓN',
      goal: 'GOL — ¿Quién marcó?',
      card: 'TARJETA — ¿A quién?'
    };

    async function executePlayerAction(action, player) {
      const { recordQuickCounter, recordEvent } = global.FutsalState;
      const clearPinnedIfMatch = () => {
        if (global.FutsalState.state.pinnedPlayerId) {
          global.FutsalState.setPinnedPlayer(null);
        }
      };
      global.FutsalUIKit.vibrateTap(18);

      if (action === 'pass_ok') {
        await recordQuickCounter('passesOk', player.id, `Pase acertado (${player.number})`);
        clearPinnedIfMatch();
        showToast(`Pase +1 (${player.number} ${player.name})`);
        return true;
      }
      if (action === 'pass_fail') {
        await recordQuickCounter('passesFail', player.id, `Pase fallado (${player.number})`);
        clearPinnedIfMatch();
        showToast(`Pase fallado (${player.number})`);
        return true;
      }
      if (action === 'turnover') {
        await recordQuickCounter('turnovers', player.id, `Pérdida (${player.number})`);
        clearPinnedIfMatch();
        showToast(`Pérdida (${player.number})`);
        return true;
      }
      if (action === 'goal') {
        openInZoneAssistPicker(container, match, player);
        return false; // Mantiene abierto el overlay en el paso 2 (Asistencia)
      }
      if (action === 'card') {
        openInZoneCardPicker(container, match, player);
        return false; // Mantiene abierto el overlay en el paso 2 (Amarilla/Roja)
      }

      await recordEvent({
        type: action,
        playerId: player.id,
        label: `${ACTION_TITLES[action]} (${player.number})`
      });
      clearPinnedIfMatch();
      showToast(`${ACTION_TITLES[action]} · ${player.number} ${player.name}`);
      return true;
    }

    // Acciones de jugador (Ataque y Defensa) — Doble flujo: Jugador fijado (1 toque) o Acción -> Picker 5 en pista
    container.querySelectorAll('[data-action]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const action = btn.dataset.action;
        const { getPlayerById, recordEvent } = global.FutsalState;

        // Acciones automáticas de portero (1 toque directo)
        if (action === 'save' || action === 'goal_conceded') {
          const gkId = match.liveState.onCourtIds[0] || null;
          if (!gkId) {
            showToast('No hay ningún jugador en pista');
            return;
          }
          const gk = getPlayerById(gkId);
          global.FutsalUIKit.vibrateTap(action === 'goal_conceded' ? [35, 30, 35] : 18);
          await recordEvent({
            type: action,
            playerId: gkId,
            label: action === 'save' ? 'Parada' : 'Gol encajado'
          });
          if (action === 'goal_conceded' && global.FutsalState.state.lastPenaltyReleasedAt && Date.now() - global.FutsalState.state.lastPenaltyReleasedAt < 1000) {
            showToast('Gol encajado · Fin de inferioridad (ya puede entrar el 5.º)');
          } else {
            showToast(
              action === 'save'
                ? `Parada asignada a ${gk ? `${gk.number} ${gk.name}` : 'Portero'}`
                : 'Gol encajado registrado'
            );
          }
          return;
        }

        if (global.FutsalState.state.multiSubMode) {
          global.FutsalState.toggleMultiSubMode(false);
        }

        const pinned = getValidPinnedPlayer(match);
        if (action === 'pass_ok') {
          if (pinned) {
            global.FutsalUIKit.vibrateTap(15);
            await global.FutsalState.recordQuickCounter('passesOk', pinned.id, `Pase acertado (${pinned.number})`);
            global.FutsalState.setPinnedPlayer(null);
            openBurstPassPicker(container, match, pinned.id);
          } else {
            openBurstPassPicker(container, match);
          }
          return;
        }

        if (pinned && action !== 'card') {
          await executePlayerAction(action, pinned);
          return;
        }

        openInZonePlayerPicker(container, match, {
          title: ACTION_TITLES[action] || 'Elige jugador',
          cancelLabel: 'Cancelar',
          includeBench: action === 'card',
          onPick: async (player) => executePlayerAction(action, player)
        });
      });
    });

    // Acciones globales de equipo
    container.querySelectorAll('[data-global]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const type = btn.dataset.global;
        global.FutsalUIKit.vibrateTap(18);
        const labels = {
          corner_for: 'Córner a favor',
          corner_against: 'Córner en contra',
          foul_for: 'Falta a favor',
          foul_against: 'Falta en contra'
        };
        const ev = await global.FutsalState.recordEvent({
          type,
          playerId: null,
          label: labels[type]
        });

        if (type === 'foul_for' || type === 'foul_against') {
          openInZonePlayerPicker(container, match, {
            title:
              type === 'foul_for'
                ? 'Falta A FAVOR (+1 rival) · ¿Quién la recibió?'
                : 'Falta EN CONTRA (+1 nos.) · ¿Quién la cometió?',
            cancelLabel: 'Omitir',
            extraToggle:
              type === 'foul_against'
                ? { id: 'foul-add-yellow', label: '🟨 + Amarilla' }
                : null,
            onPick: async (player, extraState) => {
              await global.FutsalState.assignPlayerToEvent(ev.id, player.id);
              if (type === 'foul_against' && extraState && extraState.toggled) {
                const cInfo = global.FutsalState.getPlayerCardCount(match.id, player.id);
                const isSecondYellow = cInfo.yellow >= 1;
                await global.FutsalState.recordEvent({
                  type: 'card_yellow',
                  playerId: player.id,
                  note: isSecondYellow ? '2.ª amarilla (Expulsión)' : '',
                  label: 'Tarjeta amarilla'
                });
                showToast(
                  isSecondYellow
                    ? `Falta + 🟥 2.ª Amarilla (Expulsión): ${player.number} ${player.name}`
                    : `Falta + 🟨 Amarilla: ${player.number} ${player.name}`
                );
              } else {
                showToast(`Falta asignada a ${player.number} ${player.name}`);
              }
              return true;
            }
          });
        } else {
          showToast(labels[type]);
        }
      });
    });
  }

  function closeInZonePicker(container) {
    const overlay = (container || document).querySelector('#actions-picker-overlay');
    if (overlay) {
      overlay.classList.remove('open');
      overlay.innerHTML = '';
    }
  }

  function renderPickerPlayerCardHtml(match, player, opts) {
    const { getPlayerCardCount } = global.FutsalState;
    const { escapeHtml } = global.FutsalUIKit;
    const o = opts || {};
    const isGk = Boolean(o.isGk);
    const cInfo = getPlayerCardCount(match.id, player.id);
    const hasCards = cInfo.yellow >= 1 || cInfo.red >= 1;
    const showLastPassTag = Boolean(o.showLastPassTag);
    const badgeCount = Number(o.badgeCount) || 0;
    const classes = ['picker-player-btn'];
    if (isGk) classes.push('is-gk');
    if (o.extraClass) classes.push(o.extraClass);

    return `
      <button type="button" class="${classes.join(' ')}" ${o.attrName}="${escapeHtml(player.id)}">
        <span class="picker-dorsal">${player.number}</span>
        <div class="picker-info">
          <span class="picker-name">${escapeHtml(player.name)}</span>
          ${
            isGk || showLastPassTag || hasCards
              ? `<div class="picker-subline">
                  ${isGk ? '<span class="gk-pill">POR</span>' : ''}
                  ${showLastPassTag ? '<span class="tag-entra">ÚLTIMO PASE</span>' : ''}
                  ${cInfo.yellow >= 1 ? '<span class="card-dot yellow"></span>' : ''}
                  ${cInfo.red >= 1 ? '<span class="card-dot red"></span>' : ''}
                </div>`
              : ''
          }
        </div>
        ${badgeCount > 0 ? `<span class="burst-player-badge">+${badgeCount}</span>` : ''}
      </button>
    `;
  }

  // Selector continuo en Modo Cadena para encadenar pases y cerrar la jugada en 1 toque
  function openBurstPassPicker(container, match, initialOrResume) {
    const overlay = container.querySelector('#actions-picker-overlay');
    if (!overlay) return;
    const { getPlayerById, getPlayerCardCount, recordQuickCounter, recordEvent, undoLastAction } =
      global.FutsalState;
    const { escapeHtml, showToast } = global.FutsalUIKit;

    const courtPlayers = match.liveState.onCourtIds
      .map((id, idx) => ({ player: getPlayerById(id), isGk: idx === 0 }))
      .filter((item) => Boolean(item.player) && !getPlayerCardCount(match.id, item.player.id).expelled);

    const isResume = initialOrResume && typeof initialOrResume === 'object';
    const sessionHistory = isResume && Array.isArray(initialOrResume.history) ? initialOrResume.history.slice() : [];
    const countsByPlayer = isResume && initialOrResume.counts ? Object.assign({}, initialOrResume.counts) : {};
    if (!isResume && initialOrResume && courtPlayers.some((item) => item.player.id === initialOrResume)) {
      sessionHistory.push(initialOrResume);
      countsByPlayer[initialOrResume] = 1;
    }

    const totalInit = sessionHistory.length;
    const lastInitId = totalInit > 0 ? sessionHistory[totalInit - 1] : null;
    const lastInitPlayer = lastInitId ? getPlayerById(lastInitId) : null;
    const lastInitText = lastInitPlayer ? `#${lastInitPlayer.number} ${lastInitPlayer.name}` : 'Sin pases';

    overlay.innerHTML = `
      <div class="picker-sheet burst-sheet">
        <div class="picker-header">
          <div style="display:flex; align-items:center; gap:8px; min-width:0;">
            <h4 class="picker-title"><span class="burst-title-icon">${getActionIconSvg('dribble_ok')}</span><span>Cadena de Pases</span></h4>
            <span class="burst-count-pill" id="burst-total-pill">${totalInit}</span>
          </div>
          <div style="display:flex; align-items:center; gap:6px;">
            <button type="button" class="btn btn-picker-action btn-success" id="picker-cancel-btn">Listo</button>
          </div>
        </div>

        <div class="picker-players-grid court-2x2">
          ${courtPlayers
            .map(({ player, isGk }) =>
              renderPickerPlayerCardHtml(match, player, {
                isGk,
                attrName: 'data-burst-pick',
                extraClass: lastInitId === player.id ? 'burst-last' : '',
                badgeCount: countsByPlayer[player.id] || 0
              })
            )
            .join('')}
        </div>

        <div class="burst-quick-last-bar ${lastInitId ? '' : 'hidden'}" id="burst-quick-last-bar"></div>

        <div class="burst-finish-wrap">
          <div class="burst-finish-label">Fin de jugada (cierra cadena):</div>
          <div class="burst-finish-bar">
            <!-- Fila 1: Último pase | Falta a favor | Pase fallado -->
            <div class="burst-last-pass-card ${lastInitPlayer ? '' : 'is-empty'}" id="burst-last-pass-card" aria-live="polite">
              <span class="burst-last-pass-label">Último pase</span>
              <span class="burst-last-pass-value" id="burst-last-pass-value">${escapeHtml(lastInitText)}</span>
            </div>
            <button type="button" class="burst-end-btn end-pos" data-burst-end="foul_for">${getActionIconSvg('foul_for')}<span>Falta a favor</span></button>
            <button type="button" class="burst-end-btn end-neg" data-burst-end="pass_fail">${getActionIconSvg('pass_fail')}<span>Pase fallado</span></button>

            <!-- Fila 2: Deshacer | Córner a favor | Pérdida -->
            <button type="button" class="burst-end-btn end-undo" id="burst-undo-btn" title="Deshacer último pase de la cadena" ${totalInit === 0 ? 'disabled' : ''}>${getActionIconSvg('undo')}<span>Deshacer</span></button>
            <button type="button" class="burst-end-btn end-pos" data-burst-end="corner_for">${getActionIconSvg('corner_for')}<span>Córner a favor</span></button>
            <button type="button" class="burst-end-btn end-neg" data-burst-end="turnover">${getActionIconSvg('turnover')}<span>Pérdida</span></button>

            <!-- Fila 3: GOL | Tiro a puerta | Tiro fuera -->
            <button type="button" class="burst-end-btn end-goal" data-burst-end="goal">${getActionIconSvg('goal')}<span>GOL</span></button>
            <button type="button" class="burst-end-btn end-pos" data-burst-end="shot_on">${getActionIconSvg('shot_on')}<span>Tiro a puerta</span></button>
            <button type="button" class="burst-end-btn end-neg" data-burst-end="shot_off">${getActionIconSvg('shot_off')}<span>Tiro fuera</span></button>
          </div>
        </div>
      </div>
    `;

    function renderQuickLastBar() {
      const quickBar = overlay.querySelector('#burst-quick-last-bar');
      if (!quickBar) return;
      const lastId = sessionHistory.length > 0 ? sessionHistory[sessionHistory.length - 1] : null;
      const lastPlayer = lastId ? getPlayerById(lastId) : null;
      if (!lastPlayer) {
        quickBar.classList.add('hidden');
        quickBar.innerHTML = '';
        return;
      }
      quickBar.classList.remove('hidden');
      quickBar.innerHTML = `
        <div class="burst-quick-player">
          <span class="burst-quick-dorsal">${escapeHtml(String(lastPlayer.number))}</span>
          <span class="burst-quick-name">${escapeHtml(lastPlayer.name)}</span>
        </div>
        <div class="burst-quick-actions">
          <button type="button" class="burst-end-btn end-goal burst-quick-btn" data-burst-quick="goal">${getActionIconSvg('goal')}<span>GOL</span></button>
          <button type="button" class="burst-end-btn end-pos burst-quick-btn" data-burst-quick="shot_on">${getActionIconSvg('shot_on')}<span>Tiro a puerta</span></button>
          <button type="button" class="burst-end-btn end-neg burst-quick-btn" data-burst-quick="shot_off">${getActionIconSvg('shot_off')}<span>Tiro fuera</span></button>
          <button type="button" class="burst-end-btn end-warn burst-quick-btn" data-burst-quick="turnover">${getActionIconSvg('turnover')}<span>Pérdida</span></button>
          <button type="button" class="burst-end-btn end-neg burst-quick-btn" data-burst-quick="pass_fail">${getActionIconSvg('pass_fail')}<span>Pase fallado</span></button>
        </div>
      `;
      quickBar.querySelectorAll('[data-burst-quick]').forEach((qBtn) => {
        qBtn.addEventListener('click', async () => {
          if (qBtn.disabled) return;
          qBtn.disabled = true;
          const act = qBtn.dataset.burstQuick;
          const prevPasserId = sessionHistory.length > 1 ? sessionHistory[sessionHistory.length - 2] : null;
          global.FutsalUIKit.vibrateTap(18);
          if (act === 'goal') {
            openInZoneAssistPicker(container, match, lastPlayer, prevPasserId, () =>
              openBurstPassPicker(container, match, { history: sessionHistory.slice(), counts: Object.assign({}, countsByPlayer) })
            );
            return;
          }
          if (act === 'pass_fail') {
            await recordQuickCounter('passesFail', lastPlayer.id, `Pase fallado (${lastPlayer.number})`);
            closeInZonePicker(container);
            showToast(`Pase fallado (${lastPlayer.number})`);
            return;
          }
          if (act === 'turnover') {
            await recordQuickCounter('turnovers', lastPlayer.id, `Pérdida (${lastPlayer.number})`);
            closeInZonePicker(container);
            showToast(`Pérdida (${lastPlayer.number})`);
            return;
          }
          const shotLabels = {
            shot_on: 'TIRO A PUERTA',
            shot_off: 'TIRO FUERA'
          };
          const shotLabel = shotLabels[act] || act;
          await recordEvent({
            type: act,
            playerId: lastPlayer.id,
            label: `${shotLabel} (${lastPlayer.number})`
          });
          closeInZonePicker(container);
          showToast(`${shotLabel} · ${lastPlayer.number} ${lastPlayer.name}`);
        });
      });
    }

    function updateBurstSheetDom() {
      const total = sessionHistory.length;
      const lastPasserId = total > 0 ? sessionHistory[total - 1] : null;
      const lastPasser = lastPasserId ? getPlayerById(lastPasserId) : null;
      const totalPill = overlay.querySelector('#burst-total-pill');
      if (totalPill) totalPill.textContent = String(total);
      const undoEl = overlay.querySelector('#burst-undo-btn');
      if (undoEl) undoEl.disabled = total === 0;
      const lastCard = overlay.querySelector('#burst-last-pass-card');
      const lastValue = overlay.querySelector('#burst-last-pass-value');
      if (lastCard && lastValue) {
        lastCard.classList.toggle('is-empty', !lastPasser);
        lastValue.textContent = lastPasser ? `#${lastPasser.number} ${lastPasser.name}` : 'Sin pases';
      }

      overlay.querySelectorAll('[data-burst-pick]').forEach((btn) => {
        const pId = btn.dataset.burstPick;
        const pCount = countsByPlayer[pId] || 0;
        btn.classList.toggle('burst-last', lastPasserId === pId);
        let badge = btn.querySelector('.burst-player-badge');
        if (pCount > 0) {
          if (!badge) {
            badge = document.createElement('span');
            badge.className = 'burst-player-badge';
            btn.appendChild(badge);
          }
          badge.textContent = `+${pCount}`;
        } else if (badge) {
          badge.remove();
        }
      });
      renderQuickLastBar();
    }

    renderQuickLastBar();

    overlay.querySelector('#picker-cancel-btn').addEventListener('click', () => {
      closeInZonePicker(container);
    });

    overlay.onclick = (e) => {
      if (e.target === overlay) closeInZonePicker(container);
    };

    const undoBtn = overlay.querySelector('#burst-undo-btn');
    if (undoBtn) {
      undoBtn.addEventListener('click', () => {
        if (sessionHistory.length === 0) return;
        const poppedId = sessionHistory.pop();
        countsByPlayer[poppedId] = Math.max(0, (countsByPlayer[poppedId] || 0) - 1);
        updateBurstSheetDom();
        undoLastAction({ light: true });
      });
    }

    overlay.querySelectorAll('[data-burst-pick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pl = getPlayerById(btn.dataset.burstPick);
        if (!pl) return;
        global.FutsalUIKit.vibrateTap(15);
        sessionHistory.push(pl.id);
        countsByPlayer[pl.id] = (countsByPlayer[pl.id] || 0) + 1;
        updateBurstSheetDom();
        recordQuickCounter('passesOk', pl.id, `Pase acertado (${pl.number})`);
      });
    });

    overlay.querySelectorAll('[data-burst-end]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const endAction = btn.dataset.burstEnd;
        const resumeState = { history: sessionHistory.slice(), counts: Object.assign({}, countsByPlayer) };
        if (endAction === 'corner_for') {
          global.FutsalUIKit.vibrateTap(18);
          await recordEvent({
            type: 'corner_for',
            playerId: null,
            label: 'Córner a favor'
          });
          closeInZonePicker(container);
          showToast('Córner a favor');
          return;
        }
        if (endAction === 'foul_for') {
          global.FutsalUIKit.vibrateTap(18);
          const ev = await recordEvent({
            type: 'foul_for',
            playerId: null,
            label: 'Falta a favor'
          });
          openInZonePlayerPicker(container, match, {
            title: 'Falta A FAVOR (+1 rival) · ¿Quién la recibió?',
            cancelLabel: 'Omitir',
            onPick: async (player) => {
              await global.FutsalState.assignPlayerToEvent(ev.id, player.id);
              showToast(`Falta asignada a ${player.number} ${player.name}`);
              return true;
            }
          });
          return;
        }
        const endTitles = {
          pass_fail: 'PASE FALLADO — ¿Quién falló?',
          turnover: 'PÉRDIDA — ¿Quién la perdió?',
          shot_on: 'TIRO A PUERTA — ¿Quién tiró?',
          shot_off: 'TIRO FUERA — ¿Quién tiró?',
          goal: 'GOL — ¿Quién marcó?'
        };
        const lastPasserId = sessionHistory.length > 0 ? sessionHistory[sessionHistory.length - 1] : null;

        openInZonePlayerPicker(container, match, {
          title: endTitles[endAction] || 'Elige jugador',
          cancelLabel: 'Volver a cadena',
          onCancel: () => openBurstPassPicker(container, match, resumeState),
          onPick: async (player) => {
            global.FutsalUIKit.vibrateTap(18);
            if (endAction === 'pass_fail') {
              await recordQuickCounter('passesFail', player.id, `Pase fallado (${player.number})`);
              showToast(`Pase fallado (${player.number})`);
              return true;
            }
            if (endAction === 'turnover') {
              await recordQuickCounter('turnovers', player.id, `Pérdida (${player.number})`);
              showToast(`Pérdida (${player.number})`);
              return true;
            }
            if (endAction === 'goal') {
              openInZoneAssistPicker(container, match, player, lastPasserId, () =>
                openBurstPassPicker(container, match, resumeState)
              );
              return false;
            }
            const labels = {
              shot_on: 'TIRO A PUERTA',
              shot_off: 'TIRO FUERA'
            };
            await recordEvent({
              type: endAction,
              playerId: player.id,
              label: `${labels[endAction] || endAction} (${player.number})`
            });
            showToast(`${labels[endAction] || endAction} · ${player.number} ${player.name}`);
            return true;
          }
        });
      });
    });

    overlay.classList.add('open');
  }

  // Ventana rápida centrada con los 5 jugadores en pista (y banquillo si includeBench)
  function openInZonePlayerPicker(container, match, options) {
    const overlay = container.querySelector('#actions-picker-overlay');
    if (!overlay) return;
    const { getPlayerById, getPlayerCardCount } = global.FutsalState;
    const { escapeHtml } = global.FutsalUIKit;

    const excludeSet = new Set(Array.isArray(options.excludeIds) ? options.excludeIds : []);
    const courtPlayers = match.liveState.onCourtIds
      .map((id, idx) => ({ player: getPlayerById(id), isGk: idx === 0, isBench: false }))
      .filter(
        (item) =>
          Boolean(item.player) &&
          !excludeSet.has(item.player.id) &&
          !getPlayerCardCount(match.id, item.player.id).expelled
      );

    const benchPlayers = options.includeBench
      ? (match.liveState.benchIds || [])
          .map((id) => ({ player: getPlayerById(id), isGk: false, isBench: true }))
          .filter(
            (item) =>
              Boolean(item.player) &&
              !excludeSet.has(item.player.id) &&
              !getPlayerCardCount(match.id, item.player.id).expelled
          )
      : [];

    const extraToggleCfg = options.extraToggle || null;
    let extraToggled = false;

    overlay.innerHTML = `
      <div class="picker-sheet">
        <div class="picker-header">
          <h4 class="picker-title">${escapeHtml(options.title)}</h4>
          <div style="display:flex; align-items:center; gap:6px;">
            ${
              extraToggleCfg
                ? `<button type="button" class="btn btn-picker-action picker-extra-toggle" id="picker-extra-toggle-btn">${escapeHtml(extraToggleCfg.label)}</button>`
                : ''
            }
            <button type="button" class="btn btn-picker-action" id="picker-cancel-btn">${escapeHtml(options.cancelLabel || 'Cancelar')}</button>
          </div>
        </div>
        <div class="picker-players-grid court-2x2">
          ${courtPlayers
            .map(({ player, isGk }) =>
              renderPickerPlayerCardHtml(match, player, {
                isGk,
                attrName: 'data-pick-id'
              })
            )
            .join('')}
        </div>
        ${
          benchPlayers.length > 0
            ? `<div class="picker-bench-sep">Banquillo</div>
               <div class="picker-players-grid court-2x2">
                 ${benchPlayers
                   .map(({ player }) =>
                     renderPickerPlayerCardHtml(match, player, {
                       isGk: false,
                       attrName: 'data-pick-id'
                     })
                   )
                   .join('')}
               </div>`
            : ''
        }
      </div>
    `;
    overlay.classList.add('open');

    const extraBtn = overlay.querySelector('#picker-extra-toggle-btn');
    if (extraBtn) {
      extraBtn.addEventListener('click', () => {
        global.FutsalUIKit.vibrateTap(12);
        extraToggled = !extraToggled;
        extraBtn.classList.toggle('active', extraToggled);
      });
    }

    const cancelHandler = () => {
      if (typeof options.onCancel === 'function') {
        options.onCancel();
      } else {
        closeInZonePicker(container);
      }
    };

    overlay.querySelector('#picker-cancel-btn').addEventListener('click', cancelHandler);

    overlay.onclick = (e) => {
      if (e.target === overlay) closeInZonePicker(container);
    };

    let picked = false;
    const allPickBtns = overlay.querySelectorAll('[data-pick-id]');
    allPickBtns.forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (picked || btn.disabled) return;
        const pl = getPlayerById(btn.dataset.pickId);
        if (!pl) return;
        picked = true;
        allPickBtns.forEach((b) => {
          b.disabled = true;
        });
        global.FutsalUIKit.vibrateTap(14);
        const shouldClose = await options.onPick(pl, { toggled: extraToggled });
        if (shouldClose !== false) {
          closeInZonePicker(container);
        }
      });
    });
  }

  // Paso 2 en la misma ventana para Asistencia tras elegir goleador
  function openInZoneAssistPicker(container, match, scorer, suggestedAssistId, onCancelCallback) {
    const overlay = container.querySelector('#actions-picker-overlay');
    if (!overlay) return;
    const { getPlayerById, getPlayerCardCount, recordEvent } = global.FutsalState;
    const { escapeHtml, showToast } = global.FutsalUIKit;

    const gkId = match.liveState.onCourtIds[0] || null;
    const teammates = match.liveState.onCourtIds
      .filter((id) => id !== scorer.id && !getPlayerCardCount(match.id, id).expelled)
      .map((id) => getPlayerById(id))
      .filter(Boolean);

    overlay.innerHTML = `
      <div class="picker-sheet">
        <div class="picker-header">
          <h4 class="picker-title">⚽ GOL de ${scorer.number} ${escapeHtml(scorer.name)} — ¿Asistencia?</h4>
          <button type="button" class="btn btn-picker-action" id="picker-cancel-btn">${onCancelCallback ? 'Volver' : 'Cancelar'}</button>
        </div>
        <div class="picker-players-grid court-2x2">
          ${teammates
            .map((t) =>
              renderPickerPlayerCardHtml(match, t, {
                isGk: t.id === gkId,
                attrName: 'data-assist-id',
                extraClass: suggestedAssistId === t.id ? 'burst-last' : '',
                showLastPassTag: suggestedAssistId === t.id
              })
            )
            .join('')}
          <button type="button" class="picker-player-btn full-span" data-assist-id="">
            Sin asistencia
          </button>
        </div>
      </div>
    `;
    overlay.classList.add('open');

    overlay.querySelector('#picker-cancel-btn').addEventListener('click', () => {
      if (typeof onCancelCallback === 'function') onCancelCallback();
      else closeInZonePicker(container);
    });

    overlay.onclick = (e) => {
      if (e.target === overlay) closeInZonePicker(container);
    };

    let picked = false;
    const allBtns = overlay.querySelectorAll('[data-assist-id]');
    allBtns.forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (picked || btn.disabled) return;
        picked = true;
        allBtns.forEach((b) => {
          b.disabled = true;
        });
        global.FutsalUIKit.vibrateTap(18);
        const assistId = btn.dataset.assistId || null;
        await recordEvent({
          type: 'goal',
          playerId: scorer.id,
          assistPlayerId: assistId,
          label: `Gol (${scorer.number})`
        });
        if (global.FutsalState.state.pinnedPlayerId) {
          global.FutsalState.setPinnedPlayer(null);
        }
        closeInZonePicker(container);
        const assister = assistId ? getPlayerById(assistId) : null;
        showToast(
          assister
            ? `⚽ Gol ${scorer.number} (Asist: ${assister.number})`
            : `⚽ Gol de ${scorer.number} ${scorer.name}`
        );
      });
    });
  }

  // Paso 2 en la misma ventana para Tarjeta Amarilla / Roja
  function openInZoneCardPicker(container, match, player) {
    const overlay = container.querySelector('#actions-picker-overlay');
    if (!overlay) return;
    const { escapeHtml, showToast } = global.FutsalUIKit;
    const cInfo = global.FutsalState.getPlayerCardCount(match.id, player.id);

    overlay.innerHTML = `
      <div class="picker-sheet">
        <div class="picker-header">
          <h4 class="picker-title">Tarjeta a ${player.number} ${escapeHtml(player.name)}</h4>
          <button type="button" class="btn btn-picker-action" id="picker-cancel-btn">Cancelar</button>
        </div>
        ${
          cInfo.yellow === 1
            ? '<div class="alert-banner is-warning">⚠️ Ya tiene 1 amarilla: otra amarilla supone EXPULSIÓN.</div>'
            : ''
        }
        <div class="picker-cards-grid">
          <button type="button" class="picker-player-btn" data-card="card_yellow" style="background:#FEF08A; border-color:#EAB308; color:#422006; justify-content:center; font-weight:900;">
            🟨 ${cInfo.yellow === 1 ? '2.ª Amarilla (Expulsión)' : 'Tarjeta Amarilla'}
          </button>
          <button type="button" class="picker-player-btn" data-card="card_red" style="background:#FEE2E2; border-color:#EF4444; color:#7F1D1D; justify-content:center; font-weight:900;">
            🟥 Tarjeta Roja
          </button>
        </div>
      </div>
    `;
    overlay.classList.add('open');

    overlay.querySelector('#picker-cancel-btn').addEventListener('click', () => {
      closeInZonePicker(container);
    });

    overlay.onclick = (e) => {
      if (e.target === overlay) closeInZonePicker(container);
    };

    let picked = false;
    const allCardBtns = overlay.querySelectorAll('[data-card]');
    allCardBtns.forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (picked || btn.disabled) return;
        picked = true;
        allCardBtns.forEach((b) => {
          b.disabled = true;
        });
        global.FutsalUIKit.vibrateTap(20);
        const cardType = btn.dataset.card;
        const isSecondYellow = cardType === 'card_yellow' && cInfo.yellow >= 1;
        await global.FutsalState.recordEvent({
          type: cardType,
          playerId: player.id,
          note: isSecondYellow ? '2.ª amarilla (Expulsión)' : '',
          label: cardType === 'card_yellow' ? 'Tarjeta amarilla' : 'Tarjeta roja'
        });
        if (global.FutsalState.state.pinnedPlayerId === player.id) {
          global.FutsalState.setPinnedPlayer(null);
        }
        closeInZonePicker(container);
        if (isSecondYellow || cardType === 'card_red') {
          showToast(`🟥 EXPULSIÓN: ${player.number} ${player.name}`);
        } else {
          showToast(`🟨 Amarilla: ${player.number} ${player.name}`);
        }
      });
    });
  }

  startClockTicker();

  global.FutsalUILive = {
    renderLiveView,
    syncWakeLock
  };
})(window);

(function (global) {
  'use strict';

  let clockInterval = null;
  let autoPausingClock = false;
  let renderedLiveMatchId = null;
  let wakeLockSentinel = null;
  let notifiedHalftimeEnd = false;
  const notifiedPenalties = new Set();

  async function syncWakeLock() {
    const isLiveActive =
      global.FutsalState &&
      global.FutsalState.state &&
      global.FutsalState.state.activeView === 'live';
    if (!('wakeLock' in navigator)) return;

    if (isLiveActive && document.visibilityState === 'visible') {
      if (!wakeLockSentinel) {
        try {
          wakeLockSentinel = await navigator.wakeLock.request('screen');
          wakeLockSentinel.addEventListener('release', () => {
            wakeLockSentinel = null;
          });
        } catch (_err) {
          // Ignorar si el navegador/sistema deniega WakeLock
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
    livePenalties.forEach((pen) => {
      if (pen.liveRemainingMs === 0 && !notifiedPenalties.has(pen.id)) {
        notifiedPenalties.add(pen.id);
        global.FutsalUIKit.showToast('✅ 2:00 cumplidos: ya puede entrar el 5.º jugador');
        global.FutsalUIKit.vibrateTap([120, 60, 120]);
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

  function getPhaseLabel(status) {
    if (status === 'pre' || status === 'half1') return '1.ª PARTE';
    if (status === 'halftime') return 'DESCANSO';
    if (status === 'half2') return '2.ª PARTE';
    return 'FINAL';
  }

  function updateLiveLightControls(container, match) {
    const live = match.liveState;
    const startBtn = container.querySelector('#btn-clock-start');
    const pauseBtn = container.querySelector('#btn-clock-pause');
    const undoBtn = container.querySelector('#btn-undo');
    const phaseMeta = container.querySelector('.meta-phase');

    if (startBtn) startBtn.disabled = Boolean(live.clock.running);
    if (pauseBtn) pauseBtn.disabled = !live.clock.running;
    if (undoBtn) undoBtn.disabled = global.FutsalState.getUndoCount(match.id) === 0;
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

    overlay.querySelector('#ht-start-second-half').addEventListener('click', async () => {
      global.FutsalUIKit.vibrateTap(25);
      await global.FutsalState.closeHalftimeOverlay(true);
      global.FutsalUIKit.showToast('▶ 2.ª Parte en marcha');
    });

    overlay.querySelector('#ht-dismiss-only').addEventListener('click', async () => {
      global.FutsalUIKit.vibrateTap(15);
      await global.FutsalState.closeHalftimeOverlay(false);
      global.FutsalUIKit.showToast('2.ª Parte preparada (pulsa ▶ cuando pite)');
    });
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
    return `<span class="pinned-banner">1 TOQUE → #${pinnedPlayer.number} ${escapeHtml(pinnedPlayer.name)} <button type="button" class="btn-unpin" data-unpin-player="true" title="Soltar jugador (volver a 2 toques)">✕</button></span>`;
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
      const subline = row.querySelector('.player-subline');
      if (subline) {
        const existingPin = subline.querySelector('.pin-pill');
        if (isPinned && !existingPin) {
          const span = document.createElement('span');
          span.className = 'pin-pill';
          span.textContent = '1 TOQUE';
          subline.appendChild(span);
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

  function renderLiveView(reason) {
    const container = document.getElementById('view-live');
    if (!container || !container.classList.contains('active')) return;

    const { state, getActiveMatch, getPlayerById, getActiveHalfForDisplay } = global.FutsalState;
    const { escapeHtml, renderKitSVG } = global.FutsalUIKit;
    const match = getActiveMatch();

    if (!match) {
      renderedLiveMatchId = null;
      container.innerHTML = `
        <div class="card empty-live-card">
          <h2>No hay ningún partido activo</h2>
          <p class="modal-desc">Crea un partido nuevo o abre uno existente desde la pestaña <strong>Partidos</strong>.</p>
          <button class="btn btn-primary" id="btn-go-matches">Ir a Partidos</button>
        </div>
      `;
      const goBtn = container.querySelector('#btn-go-matches');
      if (goBtn) goBtn.addEventListener('click', () => global.FutsalState.setView('matches'));
      return;
    }

    if (
      (reason === 'clock' || reason === 'live') &&
      renderedLiveMatchId === match.id &&
      container.querySelector('#live-clock-display')
    ) {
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
      reason === 'halftime_timer' &&
      renderedLiveMatchId === match.id &&
      container.querySelector('#halftime-overlay')
    ) {
      renderHalftimeOverlay(container, match);
      return;
    }

    renderedLiveMatchId = match.id;
    syncWakeLock();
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
    const pinnedPlayer = isFinished ? null : getValidPinnedPlayer(match);

    const phaseLabel = getPhaseLabel(match.status);
    const isAway = global.FutsalState.isMatchAway(match);
    const trackPasses = global.FutsalState.isTrackPassesEnabled(match);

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
          const scorerTxt = scorer ? `#${scorer.number} ${escapeHtml(scorer.name)}` : 'Gol';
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
          <!-- IZQUIERDA: Jornada + Menú arriba, Reloj con iconos abajo -->
          <div class="header-col-left">
            <div class="match-meta-badge">
              <button type="button" id="btn-live-menu" class="btn-live-menu" title="Abrir menú de navegación" aria-label="Abrir menú de navegación" aria-expanded="false" aria-controls="top-nav">
                <svg viewBox="0 0 18 18" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true">
                  <path d="M2.5 4.5h13M2.5 9h13M2.5 13.5h13"/>
                </svg>
              </button>
              <div class="match-meta-info">
                <span class="meta-dot-indicator" aria-hidden="true"></span>
                <span class="meta-jornada">${escapeHtml(match.title)}</span>
                <span class="meta-dot">·</span>
                <span class="meta-phase">${phaseLabel}</span>
                <span class="meta-paused-pill" id="meta-paused-pill" style="${!live.clock.running && match.status !== 'finished' && match.status !== 'halftime' && remMs > 0 ? '' : 'display:none;'}">PAUSADO</span>
              </div>
            </div>

            <div class="clock-panel">
              <div id="live-clock-display" class="clock-display ${live.clock.running ? 'running' : ''} ${isFinished ? 'readonly' : ''}" title="${isFinished ? 'Partido finalizado' : 'Tocar para ajustar tiempo manualmente'}">
                ${global.FutsalTimer.formatClock(remMs)}
              </div>
              <div class="clock-divider" aria-hidden="true"></div>
              <div class="clock-buttons">
                <button id="btn-clock-start" class="btn-clock-icon btn-clock-play btn-clock-lg" title="Iniciar reloj" aria-label="Iniciar reloj" ${live.clock.running ? 'disabled' : ''}>
                  <svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M4 3l9 5-9 5V3z"/></svg>
                </button>
                <button id="btn-clock-pause" class="btn-clock-icon btn-clock-pause btn-clock-lg" title="Pausar reloj" aria-label="Pausar reloj" ${!live.clock.running ? 'disabled' : ''}>
                  <svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M4 3h3v10H4V3zm5 0h3v10H9V3z"/></svg>
                </button>
              </div>
            </div>
          </div>

          <!-- CENTRO: Equipos (Local : Visitante) + Marcador + Faltas integrados -->
          <div class="match-scoreboard" title="Marcador (${isAway ? 'Visitante' : 'Local'}) y faltas de la ${activeHalf}.ª parte">
            <div class="scoreboard-grid">
              <div class="team-side team-home">
                <div class="kit-badge">${renderKitSVG(leftSide.shirt, leftSide.shorts)}</div>
                <div class="team-name-label" title="${escapeHtml(leftSide.fullName)}">${escapeHtml(leftSide.display)}</div>
              </div>

              <div class="score-box" aria-label="Marcador">
                <span>${leftSide.score}</span>
                <span class="score-sep">:</span>
                <span>${rightSide.score}</span>
              </div>

              <div class="team-side team-away">
                <div class="team-name-label" title="${escapeHtml(rightSide.fullName)}">${escapeHtml(rightSide.display)}</div>
                <div class="kit-badge">${renderKitSVG(rightSide.shirt, rightSide.shorts)}</div>
              </div>

              <div class="scoreboard-divider" aria-hidden="true"></div>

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

          <!-- DERECHA: Fases en cuadrado 2x2 -->
          <div class="header-col-right">
            <div class="phase-pills" role="group" aria-label="Fase del partido">
              <button class="phase-btn ${match.status === 'pre' || match.status === 'half1' ? 'active' : ''}" data-phase="half1">1.ª Parte</button>
              <button class="phase-btn phase-halftime ${match.status === 'halftime' ? 'active' : ''}" data-phase="halftime">Descanso</button>
              <button class="phase-btn ${match.status === 'half2' ? 'active' : ''}" data-phase="half2">2.ª Parte</button>
              <button class="phase-btn phase-finished ${match.status === 'finished' ? 'active' : ''}" data-phase="finished">Final</button>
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
              ${
                isFinished
                  ? '<span class="zone-hint">Tiempos finales · Solo lectura</span>'
                  : state.multiSubMode
                  ? '<span style="font-size:0.7rem; color:#15803D;">Modo Bloque: toca parejas</span>'
                  : state.subEnteringId
                  ? `<span style="font-size:0.7rem; color:#15803D;">${
                      live.onCourtIds.length < 5
                        ? 'Toca hueco libre o jugador para CAMBIO'
                        : 'Toca jugador de pista para CAMBIO'
                    }</span>`
                  : '<span class="zone-hint">Toca: fijar o cambiar</span>'
              }
            </div>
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
                        <div class="player-info">
                          <div class="player-name">${escapeHtml(p.name)}</div>
                          <div class="player-subline">
                            <button type="button" class="gk-pill gk-switch-btn" data-open-gk-picker="true" title="Toca para poner de portero a cualquier jugador en pista">🧤 POR ▾</button>
                            ${s.yellow >= 1 ? '<span class="card-dot yellow" title="Amarilla"></span>' : ''}
                            ${s.yellow >= 2 ? '<span class="card-dot yellow" title="2.ª Amarilla"></span>' : ''}
                            ${s.red >= 1 ? '<span class="card-dot red" title="Roja"></span>' : ''}
                            ${isPinned ? '<span class="pin-pill">1 TOQUE</span>' : ''}
                          </div>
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
                    <button type="button" class="player-row court-empty-slot ${state.subEnteringId ? 'sub-target' : ''}" data-court-enter-slot="true">
                      <div class="dorsal-badge" style="background:#64748B;">+</div>
                      <div class="player-info">
                        <div class="player-name" style="color:var(--text-muted);">${state.subEnteringId ? 'Entrar aquí (completar 5)' : 'Hueco libre (inferioridad)'}</div>
                        <div class="player-subline">
                          ${
                            firstPenalty
                              ? `<span class="penalty-chip ${firstPenalty.liveRemainingMs === 0 ? 'ready' : ''}" data-penalty-timer="${firstPenalty.id}">${
                                  firstPenalty.liveRemainingMs === 0
                                    ? '✅ 00:00 · 5.º listo'
                                    : `⏳ ${global.FutsalTimer.formatClock(firstPenalty.liveRemainingMs)}`
                                }</span>`
                              : `<span>${state.subEnteringId ? 'Toca para incorporar al suplente' : 'Elige suplente en banquillo para entrar'}</span>`
                          }
                        </div>
                      </div>
                    </button>
                  `
                  : ''
              }
            </div>
          </div>

          <div class="panel-box bench-box ${state.multiSubMode && !isFinished ? 'multi-active' : ''}">
            <div class="panel-header">
              <span style="white-space:nowrap;">Banquillo (${live.benchIds.length})</span>
              ${
                isFinished
                  ? '<span class="zone-hint">Solo lectura</span>'
                  : `<div style="display:flex; align-items:center; gap:6px;">
                      <span class="zone-hint">${state.multiSubMode ? 'Toca pares ↔' : 'Bidireccional'}</span>
                      <button type="button" class="btn-multi-sub ${state.multiSubMode ? 'active' : ''}" id="btn-multi-sub" title="Activar cambio múltiple de bloque/cuarteto">
                        ${state.multiSubMode ? '✓ Listo' : '⇄ Bloque'}
                      </button>
                    </div>`
              }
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
                            <div class="dorsal-badge">${p.number}</div>
                            <div class="player-info">
                              <div class="player-name">${escapeHtml(p.name)}</div>
                              <div class="player-subline">
                                <span>${escapeHtml(p.position)}</span>
                                ${s.yellow >= 1 ? '<span class="card-dot yellow" title="Amarilla"></span>' : ''}
                                ${s.yellow >= 2 ? '<span class="card-dot yellow" title="2.ª Amarilla"></span>' : ''}
                                ${s.red >= 1 ? '<span class="card-dot red" title="Roja"></span>' : ''}
                                ${isEntering ? '<span class="tag-entra">ENTRA</span>' : ''}
                              </div>
                            </div>
                            <div class="player-times">
                              <span class="time-chip time-total" data-player-total="${p.id}" title="Tiempo total jugado">${global.FutsalTimer.formatElapsedClock(times.totalMs)}</span>
                            </div>
                          </button>
                        `;
                      })
                      .join('')
              }
            </div>
          </div>
        </div>

        ${
          isFinished
            ? finishedSummaryHtml
            : `
        <!-- COLUMNA DERECHA (EN TABLET): ATAQUE (VERDE) Y DEFENSA/PORTERÍA (ROJO) -->
        <div class="live-col-actions ${pinnedPlayer ? 'has-pinned' : ''}">
          <!-- ZONA ATAQUE (VERDE CLARO) -->
          <div class="panel-box zone-attack">
            <div class="panel-header">
              <span>Ataque</span>
              <span class="zone-hint-slot">${renderZoneHintHtml(pinnedPlayer)}</span>
            </div>
            <div class="attack-grid ${trackPasses ? '' : 'is-no-passes'}">
              <!-- Fila 1 -->
              <button type="button" class="action-btn act-zone-pos" data-action="shot_on">
                TIRO A PUERTA
              </button>
              <button type="button" class="action-btn act-zone-pos" data-action="dribble_ok">
                REGATE CON ÉXITO
              </button>
              ${
                trackPasses
                  ? `<button type="button" class="action-btn act-zone-pos" data-action="pass_ok">
                      PASE ACERTADO
                    </button>`
                  : ''
              }

              <!-- Fila 2 -->
              <button type="button" class="action-btn act-zone-neg" data-action="shot_off">
                TIRO FUERA
              </button>
              <button type="button" class="action-btn act-zone-neg" data-action="dribble_fail">
                REGATE FALLADO
              </button>
              ${
                trackPasses
                  ? `<button type="button" class="action-btn act-zone-neg" data-action="pass_fail">
                      PASE FALLADO
                    </button>`
                  : ''
              }

              <!-- Fila 3 -->
              <button type="button" class="action-btn act-goal" data-action="goal">
                ⚽ GOL
                <small>+ Asistencia 1 toque</small>
              </button>
              <button type="button" class="action-btn act-zone-neg" data-action="turnover">
                PÉRDIDA
              </button>
            </div>
          </div>

          <!-- ZONA DEFENSA Y PORTERÍA (ROJO CLARO) -->
          <div class="panel-box zone-defense">
            <div class="panel-header">
              <span>Defensa y Portería</span>
              <span class="zone-hint-slot">${renderZoneHintHtml(pinnedPlayer)}</span>
            </div>
            <div class="defense-grid">
              <button type="button" class="action-btn act-def-card" data-action="card">
                🟨🟥 TARJETA
                <small>Elige jugador en pista</small>
              </button>
              <button type="button" class="action-btn act-def-neutral" data-action="recovery">
                RECUPERACIÓN
                <small>Elige jugador en pista</small>
              </button>
              <button type="button" class="action-btn act-conceded" data-action="goal_conceded">
                GOL ENCAJADO
                <small>Auto al portero en pista</small>
              </button>
              <button type="button" class="action-btn act-def-neutral" data-action="save">
                🧤 PARADA
                <small>Auto al portero en pista</small>
              </button>
            </div>
          </div>

          <!-- Ventana rápida en zona de botones para elegir jugador en pista -->
          <div id="actions-picker-overlay" class="actions-picker-overlay" role="dialog" aria-modal="false"></div>
        </div>

        <!-- COLUMNA CENTRAL (EN TABLET): DESHACER ARRIBA + GLOBALES DE EQUIPO (AZUL CLARO) -->
        <div class="live-col-global">
          <div class="panel-box zone-common">
            <div class="panel-header">
              <span>Equipo (Global)</span>
            </div>
            <div class="global-stack">
              <button id="btn-undo" class="btn btn-undo btn-undo-global" ${undoCount === 0 ? 'disabled' : ''}>
                ↶ DESHACER
              </button>
              <button type="button" class="action-btn act-common-btn" data-global="corner_for">
                CÓRNER FAVOR
              </button>
              <button type="button" class="action-btn act-common-btn" data-global="corner_against">
                CÓRNER CONTRA
              </button>
              <button type="button" class="action-btn act-common-btn" data-global="foul_for">
                FALTA FAVOR
                <small>+1 al rival</small>
              </button>
              <button type="button" class="action-btn act-common-warn" data-global="foul_against">
                FALTA CONTRA
                <small>+1 nuestro equipo</small>
              </button>
            </div>
          </div>
        </div>
        `
        }
      </div>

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
          `);

          document.getElementById('btn-cancel-finish').addEventListener('click', closeModal);
          document.getElementById('btn-confirm-finish').addEventListener('click', async () => {
            await global.FutsalState.setMatchPhase('finished');
            closeModal();
            showToast('Partido finalizado y guardado');
          });
          document.getElementById('btn-confirm-finish-stats').addEventListener('click', async () => {
            await global.FutsalState.setMatchPhase('finished');
            closeModal();
            showToast('Partido finalizado y guardado');
            global.FutsalState.setView('stats');
          });
          return;
        }

        if (phase === match.status) return;
        const isGoingBackFromSecondHalf =
          (match.status === 'half2' && (phase === 'half1' || phase === 'halftime')) ||
          match.status === 'finished';
        if (isGoingBackFromSecondHalf) {
          const phaseNames = { half1: '1.ª Parte', halftime: 'Descanso', half2: '2.ª Parte' };
          global.FutsalUIKit.openConfirmModal({
            title: '¿Cambiar fase del partido?',
            message: `Vas a cambiar el estado actual a "${phaseNames[phase] || phase}". No se perderán los eventos ni las faltas ya registradas.`,
            confirmText: `Sí, pasar a ${phaseNames[phase] || phase}`,
            confirmClass: 'btn-primary',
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

    // Cronómetro
    const startBtn = container.querySelector('#btn-clock-start');
    const pauseBtn = container.querySelector('#btn-clock-pause');
    if (startBtn) {
      startBtn.addEventListener('click', () => {
        global.FutsalUIKit.vibrateTap(20);
        global.FutsalState.startClock();
      });
    }
    if (pauseBtn) {
      pauseBtn.addEventListener('click', () => {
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
      document.querySelectorAll('[data-adj]').forEach((b) => {
        b.addEventListener('click', async () => {
          await global.FutsalState.adjustClockSeconds(Number(b.dataset.adj));
          closeModal();
        });
      });
      document.getElementById('btn-close-modal').addEventListener('click', closeModal);
      document.getElementById('btn-modal-reset-clock').addEventListener('click', () => {
        global.FutsalUIKit.openConfirmModal({
          title: '¿Reiniciar cronómetro?',
          message: `El reloj de esta parte volverá a ${durText} y quedará pausado.`,
          confirmText: `Reiniciar a ${durText}`,
          confirmClass: 'btn-danger',
          onConfirm: async () => {
            await global.FutsalState.resetCurrentHalfClock();
            showToast(`Reloj reiniciado a ${durText}`);
          }
        });
      });
      document.getElementById('clock-exact-form').addEventListener('submit', async (e) => {
        e.preventDefault();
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
        const label = await global.FutsalState.undoLastAction();
        if (label) showToast(`Deshecho: ${label}`);
      });
    }

    // Tocar la insignia POR del portero actual permite poner como portero a cualquier jugador en pista
    const gkBadge = container.querySelector('[data-open-gk-picker]');
    if (gkBadge) {
      gkBadge.addEventListener('click', (e) => {
        e.stopPropagation();
        openInZonePlayerPicker(container, match, {
          title: '🧤 ¿Quién juega de Portero? (cualquier jugador en pista)',
          cancelLabel: 'Cancelar',
          position: 'top',
          onPick: async (player) => {
            if (player.id === match.liveState.onCourtIds[0]) return true;
            global.FutsalUIKit.vibrateTap(18);
            await global.FutsalState.setCourtGoalkeeper(player.id);
            showToast(`🧤 #${player.number} ${player.name} pasa a Portero`);
            return true;
          }
        });
      });
    }

    // Activar/desactivar Modo Bloque (cambio múltiple)
    const multiSubBtn = container.querySelector('#btn-multi-sub');
    if (multiSubBtn) {
      multiSubBtn.addEventListener('click', () => {
        const { state } = global.FutsalState;
        state.multiSubMode = !state.multiSubMode;
        if (!state.multiSubMode) {
          state.subEnteringId = null;
        }
        global.FutsalUIKit.vibrateTap(15);
        global.FutsalState.notify('sub_select');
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
        global.FutsalUIKit.vibrateTap(20);
        const ok = await global.FutsalState.enterCourtFromBench(state.subEnteringId);
        if (ok) showToast('Jugador incorporado a pista');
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
          const ok = await global.FutsalState.performSubstitution(state.subEnteringId, courtPlayerId);
          if (ok) showToast('Cambio registrado');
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
        if (pinnedInCourt) {
          global.FutsalUIKit.vibrateTap(22);
          const ok = await global.FutsalState.performSubstitution(benchId, pinnedInCourt.id);
          if (ok) showToast('Cambio registrado');
          return;
        }
        global.FutsalUIKit.vibrateTap(12);
        state.subEnteringId = state.subEnteringId === benchId ? null : benchId;
        global.FutsalState.notify('sub_select');
      });
    });

    const ACTION_TITLES = {
      pass_ok: 'PASE ACERTADO',
      pass_fail: 'PASE FALLADO',
      turnover: 'PÉRDIDA',
      shot_on: 'TIRO A PUERTA',
      shot_off: 'TIRO FUERA',
      dribble_ok: 'REGATE CON ÉXITO',
      dribble_fail: 'REGATE FALLADO',
      recovery: 'RECUPERACIÓN',
      goal: '⚽ GOL — ¿Quién marcó?',
      card: '🟨🟥 TARJETA — ¿A quién?'
    };

    async function executePlayerAction(action, player) {
      const { recordQuickCounter, recordEvent } = global.FutsalState;
      global.FutsalUIKit.vibrateTap(18);

      if (action === 'pass_ok') {
        await recordQuickCounter('passesOk', player.id, `Pase acertado (#${player.number})`);
        showToast(`Pase +1 (#${player.number} ${player.name})`);
        return true;
      }
      if (action === 'pass_fail') {
        await recordQuickCounter('passesFail', player.id, `Pase fallado (#${player.number})`);
        showToast(`Pase fallado (#${player.number})`);
        return true;
      }
      if (action === 'turnover') {
        await recordQuickCounter('turnovers', player.id, `Pérdida (#${player.number})`);
        showToast(`Pérdida (#${player.number})`);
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
        label: `${ACTION_TITLES[action]} (#${player.number})`
      });
      showToast(`${ACTION_TITLES[action]} · #${player.number} ${player.name}`);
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
                ? `Parada asignada a #${gk ? gk.number : ''} ${gk ? gk.name : 'Portero'}`
                : 'Gol encajado registrado'
            );
          }
          return;
        }

        if (global.FutsalState.state.multiSubMode) {
          global.FutsalState.state.multiSubMode = false;
        }

        const pinned = getValidPinnedPlayer(match);
        if (action === 'pass_ok') {
          if (pinned) {
            global.FutsalUIKit.vibrateTap(15);
            await global.FutsalState.recordQuickCounter('passesOk', pinned.id, `Pase acertado (#${pinned.number})`);
            global.FutsalState.setPinnedPlayer(null);
            openBurstPassPicker(container, match, pinned.id);
          } else {
            openBurstPassPicker(container, match);
          }
          return;
        }

        if (pinned) {
          await executePlayerAction(action, pinned);
          return;
        }

        openInZonePlayerPicker(container, match, {
          title: ACTION_TITLES[action] || 'Elige jugador',
          cancelLabel: 'Cancelar',
          position: action === 'recovery' || action === 'card' ? 'bottom' : 'top',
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
            onPick: async (player) => {
              await global.FutsalState.assignPlayerToEvent(ev.id, player.id);
              showToast(`Falta asignada a #${player.number} ${player.name}`);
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
      overlay.classList.remove('open', 'align-bottom');
      overlay.innerHTML = '';
    }
  }

  // Selector continuo en Modo Cadena para encadenar pases y cerrar la jugada en 1 toque
  function openBurstPassPicker(container, match, initialPlayerId) {
    const overlay = container.querySelector('#actions-picker-overlay');
    if (!overlay) return;
    const { getPlayerById, getPlayerCardCount, recordQuickCounter, recordEvent, undoLastAction } =
      global.FutsalState;
    const { escapeHtml, showToast } = global.FutsalUIKit;

    overlay.classList.remove('align-bottom');

    const courtPlayers = match.liveState.onCourtIds
      .map((id, idx) => ({ player: getPlayerById(id), isGk: idx === 0 }))
      .filter((item) => Boolean(item.player) && !getPlayerCardCount(match.id, item.player.id).expelled);

    const sessionHistory = [];
    const countsByPlayer = {};
    if (initialPlayerId && courtPlayers.some((item) => item.player.id === initialPlayerId)) {
      sessionHistory.push(initialPlayerId);
      countsByPlayer[initialPlayerId] = 1;
    }

    function renderBurstSheet() {
      const total = sessionHistory.length;
      const lastPasserId = total > 0 ? sessionHistory[total - 1] : null;

      overlay.innerHTML = `
        <div class="picker-sheet burst-sheet">
          <div class="picker-header">
            <div style="display:flex; align-items:center; gap:8px; min-width:0;">
              <h4 class="picker-title">⚡ Cadena de Pases</h4>
              <span class="burst-count-pill" id="burst-total-pill">${total}</span>
            </div>
            <div style="display:flex; align-items:center; gap:6px;">
              <button type="button" class="btn btn-sm" id="burst-undo-btn" title="Deshacer último pase de la cadena" ${total === 0 ? 'disabled' : ''}>↶</button>
              <button type="button" class="btn btn-sm btn-success" id="picker-cancel-btn">Listo</button>
            </div>
          </div>

          <div class="picker-players-grid court-2x2">
            ${courtPlayers
              .map(({ player, isGk }) => {
                const cInfo = getPlayerCardCount(match.id, player.id);
                const pCount = countsByPlayer[player.id] || 0;
                const isLast = lastPasserId === player.id;
                return `
                  <button type="button" class="picker-player-btn ${isGk ? 'is-gk' : ''} ${isLast ? 'burst-last' : ''}" data-burst-pick="${player.id}">
                    <span class="picker-dorsal">${player.number}</span>
                    <div class="picker-info">
                      <span class="picker-name">${escapeHtml(player.name)}</span>
                      <div class="picker-subline">
                        ${isGk ? '<span class="gk-pill">POR</span>' : `<span class="picker-pos">${escapeHtml(player.position)}</span>`}
                        ${cInfo.yellow >= 1 ? '<span class="card-dot yellow"></span>' : ''}
                      </div>
                    </div>
                    ${pCount > 0 ? `<span class="burst-player-badge">+${pCount}</span>` : ''}
                  </button>
                `;
              })
              .join('')}
          </div>

          <div class="burst-finish-wrap">
            <div class="burst-finish-label">Fin de jugada (cierra cadena):</div>
            <div class="burst-finish-bar">
              <button type="button" class="burst-end-btn end-neg" data-burst-end="pass_fail">✖️ Pase fallado</button>
              <button type="button" class="burst-end-btn end-neg" data-burst-end="turnover">Pérdida</button>
              <button type="button" class="burst-end-btn end-neg" data-burst-end="shot_off">↗️ Tiro fuera</button>
              <button type="button" class="burst-end-btn end-pos" data-burst-end="shot_on">🎯 Tiro a puerta</button>
              <button type="button" class="burst-end-btn end-goal" data-burst-end="goal">⚽ GOL</button>
            </div>
          </div>
        </div>
      `;

      overlay.querySelector('#picker-cancel-btn').addEventListener('click', () => {
        closeInZonePicker(container);
      });

      overlay.onclick = (e) => {
        if (e.target === overlay) closeInZonePicker(container);
      };

      const undoBtn = overlay.querySelector('#burst-undo-btn');
      if (undoBtn) {
        undoBtn.addEventListener('click', async () => {
          if (sessionHistory.length === 0) return;
          const poppedId = sessionHistory.pop();
          countsByPlayer[poppedId] = Math.max(0, (countsByPlayer[poppedId] || 0) - 1);
          await undoLastAction();
          renderBurstSheet();
        });
      }

      overlay.querySelectorAll('[data-burst-pick]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const pl = getPlayerById(btn.dataset.burstPick);
          if (!pl) return;
          if (navigator.vibrate) navigator.vibrate(15);
          await recordQuickCounter('passesOk', pl.id, `Pase acertado (#${pl.number})`);
          sessionHistory.push(pl.id);
          countsByPlayer[pl.id] = (countsByPlayer[pl.id] || 0) + 1;
          renderBurstSheet();
        });
      });

      overlay.querySelectorAll('[data-burst-end]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const endAction = btn.dataset.burstEnd;
          const endTitles = {
            pass_fail: '✖️ PASE FALLADO — ¿Quién falló?',
            turnover: 'PÉRDIDA — ¿Quién la perdió?',
            shot_on: '🎯 TIRO A PUERTA — ¿Quién tiró?',
            shot_off: '↗️ TIRO FUERA — ¿Quién tiró?',
            goal: '⚽ GOL — ¿Quién marcó?'
          };

          openInZonePlayerPicker(container, match, {
            title: endTitles[endAction] || 'Elige jugador',
            cancelLabel: 'Cancelar',
            position: 'top',
            onPick: async (player) => {
              if (navigator.vibrate) navigator.vibrate(18);
              if (endAction === 'pass_fail') {
                await recordQuickCounter('passesFail', player.id, `Pase fallado (#${player.number})`);
                showToast(`Pase fallado (#${player.number})`);
                return true;
              }
              if (endAction === 'turnover') {
                await recordQuickCounter('turnovers', player.id, `Pérdida (#${player.number})`);
                showToast(`Pérdida (#${player.number})`);
                return true;
              }
              if (endAction === 'goal') {
                openInZoneAssistPicker(container, match, player, lastPasserId);
                return false;
              }
              const labels = {
                shot_on: 'TIRO A PUERTA',
                shot_off: 'TIRO FUERA'
              };
              await recordEvent({
                type: endAction,
                playerId: player.id,
                label: `${labels[endAction] || endAction} (#${player.number})`
              });
              showToast(`${labels[endAction] || endAction} · #${player.number} ${player.name}`);
              return true;
            }
          });
        });
      });
    }

    renderBurstSheet();
    overlay.classList.add('open');
  }

  // Ventana rápida dentro de la zona de botones con los 5 jugadores en pista
  function openInZonePlayerPicker(container, match, options) {
    const overlay = container.querySelector('#actions-picker-overlay');
    if (!overlay) return;
    const { getPlayerById, getPlayerCardCount } = global.FutsalState;
    const { escapeHtml } = global.FutsalUIKit;

    overlay.classList.toggle('align-bottom', options.position === 'bottom');

    const courtPlayers = match.liveState.onCourtIds
      .map((id, idx) => ({ player: getPlayerById(id), isGk: idx === 0 }))
      .filter((item) => Boolean(item.player) && !getPlayerCardCount(match.id, item.player.id).expelled);

    overlay.innerHTML = `
      <div class="picker-sheet">
        <div class="picker-header">
          <h4 class="picker-title">${escapeHtml(options.title)}</h4>
          <button type="button" class="btn btn-sm" id="picker-cancel-btn">${escapeHtml(options.cancelLabel || 'Cancelar')}</button>
        </div>
        <div class="picker-players-grid court-2x2">
          ${courtPlayers
            .map(({ player, isGk }) => {
              const cInfo = getPlayerCardCount(match.id, player.id);
              return `
                <button type="button" class="picker-player-btn ${isGk ? 'is-gk' : ''}" data-pick-id="${player.id}">
                  <span class="picker-dorsal">${player.number}</span>
                  <div class="picker-info">
                    <span class="picker-name">${escapeHtml(player.name)}</span>
                    <div class="picker-subline">
                      ${isGk ? '<span class="gk-pill">POR</span>' : `<span class="picker-pos">${escapeHtml(player.position)}</span>`}
                      ${cInfo.yellow >= 1 ? '<span class="card-dot yellow"></span>' : ''}
                      ${cInfo.red >= 1 ? '<span class="card-dot red"></span>' : ''}
                    </div>
                  </div>
                </button>
              `;
            })
            .join('')}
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

    overlay.querySelectorAll('[data-pick-id]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const pl = getPlayerById(btn.dataset.pickId);
        if (!pl) return;
        const shouldClose = await options.onPick(pl);
        if (shouldClose !== false) {
          closeInZonePicker(container);
        }
      });
    });
  }

  // Paso 2 en la misma ventana para Asistencia tras elegir goleador
  function openInZoneAssistPicker(container, match, scorer, suggestedAssistId) {
    const overlay = container.querySelector('#actions-picker-overlay');
    if (!overlay) return;
    const { getPlayerById, getPlayerCardCount, recordEvent } = global.FutsalState;
    const { escapeHtml, showToast } = global.FutsalUIKit;

    const teammates = match.liveState.onCourtIds
      .filter((id) => id !== scorer.id && !getPlayerCardCount(match.id, id).expelled)
      .map((id) => getPlayerById(id))
      .filter(Boolean);

    overlay.innerHTML = `
      <div class="picker-sheet">
        <div class="picker-header">
          <h4 class="picker-title">⚽ GOL de #${scorer.number} ${escapeHtml(scorer.name)} — ¿Asistencia?</h4>
          <button type="button" class="btn btn-sm" id="picker-cancel-btn">Cancelar</button>
        </div>
        <div class="picker-players-grid court-2x2">
          ${teammates
            .map(
              (t) => `
              <button type="button" class="picker-player-btn ${suggestedAssistId === t.id ? 'burst-last' : ''}" data-assist-id="${t.id}">
                <span class="picker-dorsal">${t.number}</span>
                <div class="picker-info">
                  <span class="picker-name">${escapeHtml(t.name)}</span>
                  <div class="picker-subline">
                    ${
                      suggestedAssistId === t.id
                        ? '<span class="tag-entra">ÚLTIMO PASE</span>'
                        : `<span class="picker-pos">${escapeHtml(t.position)}</span>`
                    }
                  </div>
                </div>
              </button>
            `
            )
            .join('')}
          <button type="button" class="picker-player-btn full-span" data-assist-id="">
            Sin asistencia
          </button>
        </div>
      </div>
    `;

    overlay.querySelector('#picker-cancel-btn').addEventListener('click', () => {
      closeInZonePicker(container);
    });

    overlay.onclick = (e) => {
      if (e.target === overlay) closeInZonePicker(container);
    };

    overlay.querySelectorAll('[data-assist-id]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const assistId = btn.dataset.assistId || null;
        await recordEvent({
          type: 'goal',
          playerId: scorer.id,
          assistPlayerId: assistId,
          label: `Gol (#${scorer.number})`
        });
        closeInZonePicker(container);
        const assister = assistId ? getPlayerById(assistId) : null;
        showToast(
          assister
            ? `⚽ Gol #${scorer.number} (Asist: #${assister.number})`
            : `⚽ Gol de #${scorer.number} ${scorer.name}`
        );
      });
    });
  }

  // Paso 2 en la misma ventana para Tarjeta Amarilla / Roja
  function openInZoneCardPicker(container, match, player) {
    const overlay = container.querySelector('#actions-picker-overlay');
    if (!overlay) return;
    overlay.classList.add('align-bottom');
    const { escapeHtml, showToast } = global.FutsalUIKit;
    const cInfo = global.FutsalState.getPlayerCardCount(match.id, player.id);

    overlay.innerHTML = `
      <div class="picker-sheet">
        <div class="picker-header">
          <h4 class="picker-title">Tarjeta a #${player.number} ${escapeHtml(player.name)}</h4>
          <button type="button" class="btn btn-sm" id="picker-cancel-btn">Cancelar</button>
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

    overlay.querySelector('#picker-cancel-btn').addEventListener('click', () => {
      closeInZonePicker(container);
    });

    overlay.onclick = (e) => {
      if (e.target === overlay) closeInZonePicker(container);
    };

    overlay.querySelectorAll('[data-card]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const cardType = btn.dataset.card;
        const isSecondYellow = cardType === 'card_yellow' && cInfo.yellow >= 1;
        await global.FutsalState.recordEvent({
          type: cardType,
          playerId: player.id,
          note: isSecondYellow ? '2.ª amarilla (Expulsión)' : '',
          label: cardType === 'card_yellow' ? 'Tarjeta amarilla' : 'Tarjeta roja'
        });
        closeInZonePicker(container);
        if (isSecondYellow || cardType === 'card_red') {
          showToast(`🟥 EXPULSIÓN: #${player.number} ${player.name}`);
        } else {
          showToast(`🟨 Amarilla: #${player.number} ${player.name}`);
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

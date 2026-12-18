(function (global) {
  'use strict';

  let timelineMatchId = null;
  let returnView = 'matches'; // 'matches' | 'live'
  let timelineFilter = 'all'; // 'all' | 'goals' | 'fouls' | 'cards' | 'subs'

  function openMatchTimeline(matchId, fromView) {
    timelineMatchId = matchId || null;
    returnView = fromView || 'matches';
    timelineFilter = 'all';
    global.FutsalState.setView('timeline');
  }

  function getReturnView() {
    return returnView || 'matches';
  }

  const EVENT_LABELS = {
    goal: '⚽ Gol',
    goal_conceded: '🥅 Gol encajado',
    shot_on: '🎯 Tiro a puerta',
    shot_off: '↗️ Tiro fuera',
    dribble_ok: '⚡ Regate con éxito',
    recovery: '🛡️ Recuperación',
    save: '🧤 Parada',
    card_yellow: '🟨 Tarjeta amarilla',
    card_red: '🟥 Tarjeta roja',
    sub: '🔄 Sustitución',
    corner_for: '🚩 Córner a favor',
    corner_against: '🚩 Córner en contra',
    foul_for: '⚠️ Falta a favor (+1 rival)',
    foul_against: '⚠️ Falta en contra (+1 nuestro)',
    timeout: '⏱️ Tiempo muerto'
  };

  // Fallback de solo lectura para eventos legados guardados en IndexedDB
  const LEGACY_EVENT_LABELS = {
    dribble_fail: 'Regate fallado (hist.)'
  };

  function getEventDisplayLabel(ev) {
    return stripHashFromNumber(
      EVENT_LABELS[ev.type] || LEGACY_EVENT_LABELS[ev.type] || ev.label || ev.type
    );
  }

  function stripHashFromNumber(str) {
    return String(str || '').replace(/#(?=\d)/g, '');
  }

  function formatPlayerTag(id) {
    if (!id) return '—';
    const pl = global.FutsalState.getPlayerById(id);
    if (!pl) return 'Jugador eliminado';
    return `${pl.number} ${pl.name}`;
  }

  function describeEvent(ev) {
    const { escapeHtml } = global.FutsalUIKit;
    if (ev.type === 'sub') {
      if (!ev.playerOutId) {
        return `Entra <strong>${escapeHtml(formatPlayerTag(ev.playerInId))}</strong> <span style="color:var(--text-muted);">(Completa quinteto)</span>`;
      }
      return `Entra <strong>${escapeHtml(formatPlayerTag(ev.playerInId))}</strong> · Sale <strong>${escapeHtml(formatPlayerTag(ev.playerOutId))}</strong>`;
    }
    if (ev.type === 'goal') {
      const assist = ev.assistPlayerId ? ` (Asist: ${escapeHtml(formatPlayerTag(ev.assistPlayerId))})` : ' (Sin asistencia)';
      return `<strong>${escapeHtml(formatPlayerTag(ev.playerId))}</strong>${assist}`;
    }
    if (ev.type === 'foul_for' || ev.type === 'foul_against') {
      return ev.playerId
        ? `Jugador: <strong>${escapeHtml(formatPlayerTag(ev.playerId))}</strong>`
        : '<span style="color:var(--text-muted);">Sin jugador asignado (Global equipo)</span>';
    }
    if (ev.type === 'corner_for' || ev.type === 'corner_against') {
      return 'Acción global de equipo';
    }
    if (ev.type === 'timeout') {
      return ev.note ? escapeHtml(stripHashFromNumber(ev.note)) : 'Tiempo muerto';
    }
    const note = ev.note ? ` · <em>${escapeHtml(stripHashFromNumber(ev.note))}</em>` : '';
    return `<strong>${escapeHtml(formatPlayerTag(ev.playerId))}</strong>${note}`;
  }

  function renderTimelineView() {
    const container = document.getElementById('view-timeline');
    if (!container || !container.classList.contains('active')) return;

    const { state, getActiveMatch, getMatchEvents } = global.FutsalState;
    const { escapeHtml } = global.FutsalUIKit;
    const match =
      (timelineMatchId && state.matches.find((m) => m.id === timelineMatchId)) ||
      getActiveMatch();
    const backTarget = returnView === 'live' ? 'live' : 'matches';
    const backLabel = backTarget === 'live' ? 'Partido en Vivo' : 'Partidos';

    if (!match) {
      container.innerHTML = `
        <div class="page-shell">
          <div class="card">
            <div style="margin-bottom:12px;">
              <button type="button" id="btn-timeline-back" class="btn-back-pill">← Volver a ${backLabel}</button>
            </div>
            <p>No hay partido seleccionado.</p>
          </div>
        </div>
      `;
      const emptyBack = container.querySelector('#btn-timeline-back');
      if (emptyBack) {
        emptyBack.addEventListener('click', () => {
          global.FutsalState.setView(backTarget);
        });
      }
      return;
    }

    const events = getMatchEvents(match.id).slice().sort((a, b) => {
      const ha = Number(a.half) || 1;
      const hb = Number(b.half) || 1;
      if (ha !== hb) return ha - hb;
      const sa = Number(a.elapsedSec) || 0;
      const sb = Number(b.elapsedSec) || 0;
      if (sa !== sb) return sa - sb;
      return (a.createdAt || 0) - (b.createdAt || 0);
    });

    const live = match.liveState || {};
    const counters = live.counters || {};
    const totalPassesOk = Object.values(counters.passesOk || {}).reduce((acc, v) => acc + v, 0);
    const totalPassesFail = Object.values(counters.passesFail || {}).reduce((acc, v) => acc + v, 0);
    const totalTurnovers = Object.values(counters.turnovers || {}).reduce((acc, v) => acc + v, 0);
    const scoreLabel = match.status === 'finished' ? 'Marcador final' : 'Marcador actual';
    const isAway = global.FutsalState.isMatchAway(match);
    const leftScore = isAway ? (live.opponentScore || 0) : (live.teamScore || 0);
    const rightScore = isAway ? (live.teamScore || 0) : (live.opponentScore || 0);

    const settings = global.FutsalState.state.settings || {};
    const ourTeamName = settings.teamName || 'Nuestro Equipo';
    const oppTeamName = match.opponentName || 'Rival';
    const leftName = isAway ? oppTeamName : ourTeamName;
    const rightName = isAway ? ourTeamName : oppTeamName;

    const matchesFilter = (ev) => {
      if (timelineFilter === 'goals') return ev.type === 'goal' || ev.type === 'goal_conceded';
      if (timelineFilter === 'fouls') return ev.type === 'foul_for' || ev.type === 'foul_against';
      if (timelineFilter === 'cards') return ev.type === 'card_yellow' || ev.type === 'card_red';
      if (timelineFilter === 'subs') return ev.type === 'sub';
      return true;
    };
    const visibleEvents = events.filter(matchesFilter);

    container.innerHTML = `
      <div class="page-shell">
        <div class="card page-header-card timeline-header-card">
          <div class="timeline-header-row">
            <div class="timeline-header-left">
              <button type="button" id="btn-timeline-back" class="btn-back-pill">← Volver a ${backLabel}</button>
              <div class="timeline-header-info">
                <h2 style="margin:0;">Cronología / Acta: ${escapeHtml(match.title)} · ${escapeHtml(leftName)} vs ${escapeHtml(rightName)}</h2>
                <div class="card-subtitle">
                  ${escapeHtml(match.date)} · ${isAway ? 'Visitante' : 'Local'} · ${scoreLabel}: <strong class="tabular-num">${escapeHtml(leftName)} ${leftScore} - ${rightScore} ${escapeHtml(rightName)}</strong> · Eventos: <strong class="tabular-num">${events.length}</strong>
                </div>
              </div>
            </div>
            <div class="page-header-controls">
              <button id="btn-export-timeline-csv" class="btn btn-sm btn-primary">Exportar Acta CSV</button>
            </div>
          </div>
        </div>

        <!-- Acumulados de pases aparte para no saturar la línea de tiempo -->
        <div class="card timeline-summary-strip">
          <span class="timeline-summary-label">Acumulado de pases y pérdidas (fuera de línea de tiempo)</span>
          <div class="timeline-summary-metrics">
            <span class="metric-pill is-success">Pases acertados <strong>${totalPassesOk}</strong></span>
            <span class="metric-pill">Pases fallados <strong>${totalPassesFail}</strong></span>
            <span class="metric-pill">Pérdidas <strong>${totalTurnovers}</strong></span>
          </div>
        </div>

        <div class="card">
          <div class="timeline-filter-bar" role="group" aria-label="Filtrar eventos">
            ${[
              ['all', `Todos (${events.length})`],
              ['goals', '⚽ Goles'],
              ['fouls', '⚠️ Faltas'],
              ['cards', '🟨 Tarjetas'],
              ['subs', '🔄 Cambios']
            ]
              .map(
                ([key, label]) =>
                  `<button type="button" class="stats-cat-btn ${timelineFilter === key ? 'active' : ''}" data-tl-filter="${key}">${label}</button>`
              )
              .join('')}
          </div>
          <div class="table-wrap">
            <table class="data-table timeline-table">
              <thead>
                <tr>
                  <th>Parte / Minuto</th>
                  <th>Evento</th>
                  <th>Detalle</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                ${
                  visibleEvents.length === 0
                    ? `<tr><td colspan="4" class="empty-state-msg">${
                        events.length === 0 ? 'No hay eventos en el acta todavía.' : 'Ningún evento coincide con este filtro.'
                      }</td></tr>`
                    : visibleEvents
                        .map(
                          (ev) => `
                      <tr>
                        <td class="tabular-num col-minute"><strong>${global.FutsalTimer.formatMatchMinute(ev.half, ev.elapsedSec)}</strong></td>
                        <td class="col-event"><strong>${escapeHtml(getEventDisplayLabel(ev))}</strong></td>
                        <td class="col-detail">${describeEvent(ev)}</td>
                        <td class="col-actions">
                          <div class="table-actions">
                            <button class="btn btn-sm" data-edit-ev="${ev.id}">Corregir</button>
                            <button class="btn btn-sm btn-danger-soft" data-del-ev="${ev.id}">Borrar</button>
                          </div>
                        </td>
                      </tr>
                    `
                        )
                        .join('')
                }
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    container.querySelectorAll('[data-tl-filter]').forEach((fBtn) => {
      fBtn.addEventListener('click', () => {
        timelineFilter = fBtn.dataset.tlFilter || 'all';
        renderTimelineView();
      });
    });

    const backBtn = container.querySelector('#btn-timeline-back');
    if (backBtn) {
      backBtn.addEventListener('click', () => {
        global.FutsalState.setView(backTarget);
      });
    }

    const csvBtn = container.querySelector('#btn-export-timeline-csv');
    if (csvBtn) {
      csvBtn.addEventListener('click', () => {
        const headers = ['Parte', 'Minuto', 'Evento', 'Jugador', 'Asistente / Entra', 'Sale', 'Nota'];
        const rows = events.map((ev) => [
          ev.half === 2 ? '2.ª Parte' : '1.ª Parte',
          global.FutsalTimer.formatMatchMinute(ev.half, ev.elapsedSec),
          getEventDisplayLabel(ev),
          formatPlayerTag(ev.playerId),
          ev.type === 'sub' ? formatPlayerTag(ev.playerInId) : formatPlayerTag(ev.assistPlayerId),
          ev.type === 'sub' ? formatPlayerTag(ev.playerOutId) : '',
          stripHashFromNumber(ev.note || '')
        ]);
        const safeTitle = String(match.title || 'partido').replace(/\s+/g, '_');
        global.FutsalExport.exportCSV(headers, rows, `acta_${safeTitle}.csv`);
        global.FutsalUIKit.showToast('Acta exportada a CSV');
      });
    }

    container.querySelectorAll('[data-del-ev]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const evId = btn.dataset.delEv;
        global.FutsalUIKit.openConfirmModal({
          title: '¿Eliminar evento del acta?',
          message: 'Se recalculará el marcador y las faltas automáticamente.',
          confirmText: 'Sí, eliminar',
          confirmClass: 'btn-danger',
          lockBackdrop: true,
          onConfirm: async () => {
            await global.FutsalState.deleteEvent(match.id, evId);
            global.FutsalUIKit.showToast('Evento eliminado y acta recalculada');
          }
        });
      });
    });

    container.querySelectorAll('[data-edit-ev]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ev = events.find((e) => e.id === btn.dataset.editEv);
        if (!ev) return;
        openEditEventModal(match, ev);
      });
    });
  }

  function openEditEventModal(match, ev) {
    const { players } = global.FutsalState.state;
    const { openModal, closeModal, escapeHtml, showToast } = global.FutsalUIKit;

    const convokedSet = new Set(
      ((match.squad && match.squad.starters) || []).concat((match.squad && match.squad.bench) || [])
    );
    const convokedPlayers = players.filter((p) => convokedSet.has(p.id));
    const otherPlayers = players.filter((p) => !convokedSet.has(p.id));

    const playerOptions = (selectedId, allowEmpty, emptyLabel) => {
      const emptyOpt = allowEmpty ? `<option value="">${emptyLabel || '— Sin asignar —'}</option>` : '';
      const exists = selectedId && players.some((p) => p.id === selectedId);
      const missingOpt =
        selectedId && !exists ? `<option value="${escapeHtml(selectedId)}" selected>Jugador eliminado</option>` : '';
      const renderOpt = (p) =>
        `<option value="${escapeHtml(p.id)}" ${p.id === selectedId ? 'selected' : ''}>${escapeHtml(String(p.number))} ${escapeHtml(p.name)}</option>`;
      if (convokedPlayers.length > 0 && otherPlayers.length > 0) {
        return (
          emptyOpt +
          missingOpt +
          `<optgroup label="Convocados">${convokedPlayers.map(renderOpt).join('')}</optgroup>` +
          `<optgroup label="Resto de plantilla">${otherPlayers.map(renderOpt).join('')}</optgroup>`
        );
      }
      return emptyOpt + missingOpt + players.map(renderOpt).join('');
    };

    const durationMs =
      (match.liveState && match.liveState.clock && match.liveState.clock.durationMs) ||
      global.FutsalTimer.HALF_DURATION_MS;
    const maxMin = Math.max(1, Math.ceil(durationMs / 60000));
    const maxSecTotal = Math.round(durationMs / 1000);
    const curElapsed = Math.max(0, Number(ev.elapsedSec) || 0);
    const curMin = Math.floor(curElapsed / 60);
    const curSec = curElapsed % 60;

    const isSub = ev.type === 'sub';
    const editableTypes = Object.keys(EVENT_LABELS).filter((t) => t !== 'sub');
    if (ev.type === 'dribble_fail' && !editableTypes.includes('dribble_fail')) {
      editableTypes.push('dribble_fail');
    }

    openModal(`
      <h3 class="modal-title">Corregir evento: ${escapeHtml(getEventDisplayLabel(ev))}</h3>
      <form id="edit-event-form" class="form-stack">
        <div class="timeline-time-quick-row">
          <button type="button" class="btn btn-sm" data-ev-adj="-60">-1 min</button>
          <button type="button" class="btn btn-sm" data-ev-adj="-10">-10 seg</button>
          <button type="button" class="btn btn-sm" data-ev-adj="10">+10 seg</button>
          <button type="button" class="btn btn-sm" data-ev-adj="60">+1 min</button>
        </div>
        <div class="timeline-edit-time-grid">
          <div class="field">
            <label for="ev-half">Parte</label>
            <select id="ev-half">
              <option value="1" ${ev.half === 1 ? 'selected' : ''}>1.ª Parte</option>
              <option value="2" ${ev.half === 2 ? 'selected' : ''}>2.ª Parte</option>
            </select>
          </div>
          <div class="field field-compact-num">
            <label for="ev-min">Minuto (0-${maxMin})</label>
            <input id="ev-min" type="number" min="0" max="${maxMin}" value="${curMin}" required />
          </div>
          <div class="field field-compact-num">
            <label for="ev-sec">Seg. (0-59)</label>
            <input id="ev-sec" type="number" min="0" max="59" value="${curSec}" required />
          </div>
        </div>

        ${
          !isSub
            ? `
          <div class="timeline-edit-two-grid">
            <div class="field">
              <label for="ev-type">Tipo de evento</label>
              <select id="ev-type">
                ${editableTypes
                  .map((t) => `<option value="${t}" ${t === ev.type ? 'selected' : ''}>${t === 'dribble_fail' ? 'Regate fallado (hist.)' : EVENT_LABELS[t]}</option>`)
                  .join('')}
              </select>
            </div>
            <div class="field" id="ev-team-side-field">
              <label for="ev-team-side">Equipo</label>
              <select id="ev-team-side">
                <option value="team" ${ev.teamSide !== 'opp' ? 'selected' : ''}>Nuestro equipo</option>
                <option value="opp" ${ev.teamSide === 'opp' ? 'selected' : ''}>Rival</option>
              </select>
            </div>
            <div class="field" id="ev-player-field">
              <label for="ev-player">Jugador</label>
              <select id="ev-player">${playerOptions(ev.playerId, true)}</select>
            </div>
            <div class="field" id="ev-assist-field">
              <label for="ev-assist">Asistencia</label>
              <select id="ev-assist">${playerOptions(ev.assistPlayerId, true)}</select>
            </div>
          </div>
        `
            : `
          <div class="timeline-edit-two-grid">
            <div class="field">
              <label for="ev-player-in">Jugador que entra</label>
              <select id="ev-player-in">${playerOptions(ev.playerInId, false)}</select>
            </div>
            <div class="field">
              <label for="ev-player-out">Jugador que sale</label>
              <select id="ev-player-out">${playerOptions(ev.playerOutId, true, '— Sin salida (Completa quinteto) —')}</select>
            </div>
          </div>
        `
        }

        <div class="field">
          <label for="ev-note">Nota / Observación</label>
          <input id="ev-note" type="text" value="${escapeHtml(ev.note || '')}" />
        </div>

        <div class="modal-actions">
          <button type="button" class="btn" id="btn-cancel-ev">Cancelar</button>
          <button type="submit" class="btn btn-primary">Guardar cambios</button>
        </div>
      </form>
    `, { wide: true });

    const minInp = document.getElementById('ev-min');
    const secInp = document.getElementById('ev-sec');
    document.querySelectorAll('[data-ev-adj]').forEach((b) => {
      b.addEventListener('click', () => {
        const curM = Math.max(0, Math.min(maxMin, Number(minInp.value) || 0));
        const curS = Math.max(0, Math.min(59, Number(secInp.value) || 0));
        const nextTotal = Math.max(0, Math.min(maxSecTotal, curM * 60 + curS + Number(b.dataset.evAdj)));
        minInp.value = String(Math.floor(nextTotal / 60));
        secInp.value = String(nextTotal % 60);
      });
    });

    const typeSel = document.getElementById('ev-type');
    const playerField = document.getElementById('ev-player-field');
    const assistField = document.getElementById('ev-assist-field');
    const teamSideField = document.getElementById('ev-team-side-field');
    function syncDynamicFields() {
      if (!typeSel) return;
      const t = typeSel.value;
      const hidePlayer = t === 'corner_for' || t === 'corner_against' || t === 'timeout';
      if (playerField) playerField.style.display = hidePlayer ? 'none' : '';
      if (assistField) assistField.style.display = t === 'goal' ? '' : 'none';
      if (teamSideField) teamSideField.style.display = t === 'timeout' ? '' : 'none';
    }
    syncDynamicFields();
    if (typeSel) typeSel.addEventListener('change', syncDynamicFields);

    document.getElementById('btn-cancel-ev').addEventListener('click', closeModal);
    document.getElementById('edit-event-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const mm = Math.max(0, Math.min(maxMin, Number(document.getElementById('ev-min').value) || 0));
      const ss = Math.max(0, Math.min(59, Number(document.getElementById('ev-sec').value) || 0));
      const newElapsedSec = Math.min(maxSecTotal, mm * 60 + ss);
      const newRemainingMs = Math.max(0, durationMs - newElapsedSec * 1000);

      const patch = {
        half: Number(document.getElementById('ev-half').value),
        elapsedSec: newElapsedSec,
        remainingMs: newRemainingMs,
        note: document.getElementById('ev-note').value
      };

      if (isSub) {
        const pIn = document.getElementById('ev-player-in').value;
        const pOut = document.getElementById('ev-player-out').value || null;
        if (pOut && pIn === pOut) {
          showToast('El jugador que entra y el que sale no pueden ser el mismo');
          return;
        }
        patch.playerId = pIn;
        patch.playerInId = pIn;
        patch.playerOutId = pOut;
      } else {
        const newType = typeSel ? typeSel.value : ev.type;
        patch.type = newType;
        if (newType === 'timeout') {
          const tsEl = document.getElementById('ev-team-side');
          const nextSide = tsEl && tsEl.value === 'opp' ? 'opp' : 'team';
          patch.teamSide = nextSide;
          patch.playerId = null;
          patch.assistPlayerId = null;
          const settings = global.FutsalState.state.settings || {};
          const tmLabel = nextSide === 'opp' ? (match.opponentName || 'Rival') : (settings.teamName || 'Nuestro Equipo');
          if (!String(patch.note || '').trim() || String(patch.note || '').trim().startsWith('TM:')) {
            patch.note = `TM: ${tmLabel}`;
          }
        } else if (newType === 'corner_for' || newType === 'corner_against') {
          patch.teamSide = null;
          patch.playerId = null;
          patch.assistPlayerId = null;
        } else {
          patch.teamSide = null;
          const plEl = document.getElementById('ev-player');
          const selectedPlayerId = plEl ? plEl.value || null : null;
          const allowsUnassignedPlayer = newType === 'foul_for' || newType === 'foul_against';
          if (!allowsUnassignedPlayer && !selectedPlayerId) {
            showToast('Selecciona un jugador para este tipo de evento');
            return;
          }
          patch.playerId = selectedPlayerId;
          const asEl = document.getElementById('ev-assist');
          patch.assistPlayerId = newType === 'goal' && asEl ? asEl.value || null : null;
        }
      }

      await global.FutsalState.updateEvent(match.id, ev.id, patch);
      closeModal();
      showToast('Evento corregido');
    });
  }

  global.FutsalUITimeline = {
    renderTimelineView,
    openMatchTimeline,
    getReturnView
  };
})(window);

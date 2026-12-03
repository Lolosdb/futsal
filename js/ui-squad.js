(function (global) {
  'use strict';

  const POSITIONS = ['Portero', 'Cierre', 'Ala', 'Pívot'];
  const FOOTS = ['', 'Diestro', 'Zurdo', 'Ambidiestro'];

  const STATUS_META = {
    active: { key: 'active', label: 'Activo', shortIcon: '🟢', badgeClass: 'is-success' },
    injured: { key: 'injured', label: 'Lesión', shortIcon: '🟠', badgeClass: 'is-warning' },
    suspended: { key: 'suspended', label: 'Sanción', shortIcon: '🟡', badgeClass: 'is-caution' },
    inactive: { key: 'inactive', label: 'Baja', shortIcon: '⚪', badgeClass: 'is-muted' }
  };

  let selectedPlayerId = null;

  function openListView() {
    selectedPlayerId = null;
  }

  function openPlayerProfile(playerId) {
    selectedPlayerId = playerId || null;
    global.FutsalState.setView('squad');
  }

  function pct(part, total) {
    if (!total) return '0%';
    return Math.round((part / total) * 100) + '%';
  }

  function getPosKey(position) {
    const pos = String(position || '').toLowerCase();
    if (pos.includes('portero')) return 'gk';
    if (pos.includes('cierre')) return 'fixo';
    if (pos.includes('ala')) return 'ala';
    if (pos.includes('pívot') || pos.includes('pivot')) return 'pivot';
    return 'default';
  }

  function getStatusMeta(player) {
    const key = global.FutsalState.getPlayerStatus(player);
    return STATUS_META[key] || STATUS_META.active;
  }

  function getSquadIconSvg(kind) {
    const base =
      'viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
    if (kind === 'shirt') {
      return `<svg ${base}><path d="M20.38 3.46 16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23Z" /></svg>`;
    }
    if (kind === 'plus') {
      return `<svg ${base}><path d="M5 12h14" /><path d="M12 5v14" /></svg>`;
    }
    if (kind === 'note') {
      return `<svg ${base}><path d="M16 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8Z" /><path d="M15 3v4a2 2 0 0 0 2 2h4" /><path d="M8 13h8" /><path d="M8 17h5" /></svg>`;
    }
    if (kind === 'edit') {
      return `<svg ${base}><path d="M12 20h9" /><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>`;
    }
    if (kind === 'trash') {
      return `<svg ${base}><path d="M3 6h18" /><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" /><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" /></svg>`;
    }
    return '';
  }

  function getKitJerseyOptions(settings) {
    if (global.FutsalUIKit && typeof global.FutsalUIKit.getKitJerseyOptions === 'function') {
      return global.FutsalUIKit.getKitJerseyOptions(settings);
    }
    return {
      shirtColor: (settings && settings.shirtColor) || '#111827',
      numberColor: '#C9A449',
      gkShirtColor: '#FACC15',
      gkNumberColor: '#111827'
    };
  }

  function buildSeasonStatsMap() {
    const matches = global.FutsalState.state.matches || [];
    const dataset = global.FutsalUIStats.buildStatsDataset(matches, { includeBaseline: true });
    const map = {};
    dataset.rows.forEach((row) => {
      if (row && row.player && row.player.id) {
        map[row.player.id] = row;
      }
    });
    return map;
  }

  function buildPlayerMatchHistory(playerId) {
    const matches = (global.FutsalState.state.matches || []).slice();
    const history = [];

    matches.forEach((match) => {
      const dataset = global.FutsalUIStats.buildStatsDataset([match]);
      const row = dataset.rows.find((r) => r.player && r.player.id === playerId);
      if (!row) return;

      const hasAction =
        row.matchesPlayed > 0 ||
        row.totalMs > 0 ||
        row.goals > 0 ||
        row.assists > 0 ||
        row.passesOk > 0 ||
        row.passesFail > 0 ||
        row.shotsOn > 0 ||
        row.shotsOff > 0 ||
        row.saves > 0 ||
        row.yellow > 0 ||
        row.red > 0;

      if (!hasAction) return;

      history.push({
        match,
        stats: row
      });
    });

    // Más recientes / mayor jornada primero
    history.sort((a, b) => {
      const da = String(a.match.date || '');
      const db = String(b.match.date || '');
      if (da !== db) return db.localeCompare(da);
      return (b.match.createdAt || 0) - (a.match.createdAt || 0);
    });

    return history;
  }

  function buildStatusSummaryText(players) {
    let active = 0;
    let injured = 0;
    let suspended = 0;
    let inactive = 0;
    players.forEach((p) => {
      const st = global.FutsalState.getPlayerStatus(p);
      if (st === 'active') active += 1;
      else if (st === 'injured') injured += 1;
      else if (st === 'suspended') suspended += 1;
      else inactive += 1;
    });

    const parts = [`${active} activos`];
    if (injured > 0) parts.push(`${injured} ${injured === 1 ? 'lesión' : 'lesionados'}`);
    if (suspended > 0) parts.push(`${suspended} ${suspended === 1 ? 'sanción' : 'sancionados'}`);
    if (inactive > 0) parts.push(`${inactive} baja`);
    parts.push(`${players.length} total`);
    return parts.join(' · ');
  }

  function renderSquadView() {
    const container = document.getElementById('view-squad');
    if (!container || !container.classList.contains('active')) return;

    const { players } = global.FutsalState.state;
    if (selectedPlayerId) {
      const targetPlayer = players.find((p) => p.id === selectedPlayerId);
      if (targetPlayer) {
        renderPlayerDetailView(container, targetPlayer);
        return;
      }
      selectedPlayerId = null;
    }

    renderSquadGridView(container);
  }

  function renderSquadGridView(container) {
    const { settings, players } = global.FutsalState.state;
    const { escapeHtml, renderKitSVG, renderJerseySVG } = global.FutsalUIKit;
    const statsMap = buildSeasonStatsMap();
    const kitOpts = getKitJerseyOptions(settings);
    const shortTag = (settings.teamShortName || '').trim();
    const summaryText = buildStatusSummaryText(players);

    container.innerHTML = `
      <div class="page-shell">
        <!-- Cabecera unificada de Equipo -->
        <div class="card squad-hero-bar">
          <div class="squad-hero-identity">
            <div class="squad-hero-kit is-club-kit">
              ${renderKitSVG(settings.shirtColor, settings.shortsColor, 'kit-svg-lg')}
            </div>
            <div class="squad-hero-meta">
              <div class="squad-hero-title-row">
                <h2 class="is-club-name" style="margin:0;">${escapeHtml(settings.teamName)}</h2>
                ${shortTag ? `<span class="squad-short-pill">${escapeHtml(shortTag)}</span>` : ''}
              </div>
              <div class="match-card-sub">${summaryText} · Toca cualquier jugador para ver su ficha</div>
            </div>
          </div>

          <div class="squad-hero-actions">
            <button type="button" id="btn-open-locker" class="btn btn-dark squad-locker-btn">${getSquadIconSvg('shirt')}<span>Vestuario</span></button>
            <button type="button" id="btn-open-add-player" class="btn btn-primary squad-add-cta">${getSquadIconSvg('plus')}<span>Añadir Jugador</span></button>
          </div>
        </div>

        <!-- Cuadrícula limpia de fichas de jugadores -->
        ${
          players.length === 0
            ? `<div class="card empty-matches-card">
                <p class="empty-state-msg">No hay jugadores en la plantilla todavía. Pulsa <strong>Añadir Jugador</strong> para crear tu primer jugador.</p>
              </div>`
            : `<div class="roster-cards-grid">
                ${players
                  .map((p) => {
                    const st = getStatusMeta(p);
                    const posKey = getPosKey(p.position);
                    const isGk = posKey === 'gk';
                    const hasNotes = Boolean((p.notes || '').trim());
                    const row = statsMap[p.id] || {
                      matchesPlayed: 0,
                      goals: 0,
                      assists: 0,
                      saves: 0,
                      totalMs: 0
                    };

                    const metric2Label = isGk ? 'Par.' : 'Goles';
                    const metric2Val = isGk ? row.saves : row.goals;
                    const metric3Label = isGk ? 'Min.' : 'Asist.';
                    const metric3Val = isGk
                      ? global.FutsalTimer.formatElapsedClock(row.totalMs)
                      : row.assists;

                    return `
                      <button type="button" class="roster-card is-status-${st.key}" data-open-player="${p.id}">
                        <div class="roster-card-head">
                          <span class="roster-jersey-wrap" aria-label="Dorsal ${p.number}">
                            ${renderJerseySVG(p.number, {
                              isGoalkeeper: isGk,
                              shirtColor: kitOpts.shirtColor,
                              numberColor: kitOpts.numberColor,
                              gkShirtColor: kitOpts.gkShirtColor,
                              gkNumberColor: kitOpts.gkNumberColor,
                              extraClass: 'jersey-svg-card'
                            })}
                          </span>
                          <div class="roster-card-identity">
                            <div class="roster-name-row">
                              <span class="roster-player-name">${escapeHtml(p.name)}</span>
                              ${p.isCaptain ? '<span class="captain-badge" title="Capitán">C</span>' : ''}
                            </div>
                            <div class="roster-meta-row">
                              <span class="pos-badge is-pos-${posKey}">${escapeHtml(p.position)}</span>
                              ${p.foot ? `<span class="roster-foot-tag">${escapeHtml(p.foot)}</span>` : ''}
                            </div>
                          </div>
                          <div class="roster-card-badges">
                            ${hasNotes ? `<span class="roster-note-dot" title="Tiene notas del entrenador" aria-label="Tiene notas del entrenador">${getSquadIconSvg('note')}</span>` : ''}
                            <span class="status-badge ${st.badgeClass}">${st.label}</span>
                          </div>
                        </div>

                        <div class="roster-card-footer">
                          <div class="roster-mini-stat">
                            <span>PJ</span>
                            <strong>${row.matchesPlayed}</strong>
                          </div>
                          <div class="roster-mini-stat">
                            <span>${metric2Label}</span>
                            <strong>${metric2Val}</strong>
                          </div>
                          <div class="roster-mini-stat">
                            <span>${metric3Label}</span>
                            <strong>${metric3Val}</strong>
                          </div>
                        </div>
                      </button>
                    `;
                  })
                  .join('')}
              </div>`
        }
      </div>
    `;

    const lockerBtn = container.querySelector('#btn-open-locker');
    if (lockerBtn) lockerBtn.addEventListener('click', openLockerModal);

    const addBtn = container.querySelector('#btn-open-add-player');
    if (addBtn) addBtn.addEventListener('click', () => openPlayerFormModal(null));

    container.querySelectorAll('[data-open-player]').forEach((card) => {
      card.addEventListener('click', () => {
        selectedPlayerId = card.dataset.openPlayer;
        renderSquadView();
        container.scrollTop = 0;
      });
    });
  }

  function renderPlayerDetailView(container, player) {
    const { settings } = global.FutsalState.state;
    const { escapeHtml, renderJerseySVG } = global.FutsalUIKit;
    const kitOpts = getKitJerseyOptions(settings);
    const st = getStatusMeta(player);
    const posKey = getPosKey(player.position);
    const isGk = posKey === 'gk';

    const statsMap = buildSeasonStatsMap();
    const s = statsMap[player.id] || {
      matchesPlayed: 0,
      liveMatchesPlayed: 0,
      subsIn: 0,
      totalMs: 0,
      plusMinus: 0,
      passesOk: 0,
      passesFail: 0,
      passesMatches: 0,
      turnovers: 0,
      shotsOn: 0,
      shotsOff: 0,
      goals: 0,
      assists: 0,
      dribbleOk: 0,
      dribbleFail: 0,
      recoveries: 0,
      foulsCommitted: 0,
      foulsReceived: 0,
      yellow: 0,
      red: 0,
      saves: 0,
      goalsConceded: 0
    };

    const history = buildPlayerMatchHistory(player.id);
    const pmClass = s.plusMinus > 0 ? 'val-pos' : s.plusMinus < 0 ? 'val-neg' : '';
    const pmText = s.plusMinus > 0 ? `+${s.plusMinus}` : String(s.plusMinus);
    const showGkStats = isGk || s.saves > 0 || s.goalsConceded > 0;
    const liveCount = Number(s.liveMatchesPlayed) || 0;
    const avgMs = liveCount > 0 ? Math.round(s.totalMs / liveCount) : 0;
    const minSubText =
      liveCount > 0
        ? `Media: ${global.FutsalTimer.formatElapsedClock(avgMs)} / part.`
        : 'Sin cronometrar';
    const passesMatchBadge =
      s.passesMatches > 0
        ? `${s.passesMatches} ${s.passesMatches === 1 ? 'Partido' : 'Partidos'}`
        : '';

    container.innerHTML = `
      <div class="page-shell">
        <!-- Cabecera de la ficha del jugador -->
        <div class="card player-profile-hero">
          <div class="player-profile-topbar">
            <button type="button" id="btn-back-to-squad" class="btn-back-pill">← Volver a Equipo</button>
            <div class="player-profile-actions">
              <button type="button" id="btn-edit-profile" class="btn btn-sm">${getSquadIconSvg('edit')}<span>Editar datos</span></button>
              <button type="button" id="btn-delete-profile" class="btn btn-sm btn-danger-soft">${getSquadIconSvg('trash')}<span>Borrar</span></button>
            </div>
          </div>

          <div class="player-profile-main">
            <div class="player-profile-id">
              <span class="player-profile-jersey" aria-label="Dorsal ${player.number}">
                ${renderJerseySVG(player.number, {
                  isGoalkeeper: isGk,
                  shirtColor: kitOpts.shirtColor,
                  numberColor: kitOpts.numberColor,
                  gkShirtColor: kitOpts.gkShirtColor,
                  gkNumberColor: kitOpts.gkNumberColor,
                  extraClass: 'jersey-svg-profile'
                })}
              </span>
              <div class="player-profile-text">
                <div class="player-profile-name-row">
                  <h2 style="margin:0;">${escapeHtml(player.name)}</h2>
                  ${player.isCaptain ? '<span class="captain-badge is-lg" title="Capitán del equipo">© Capitán</span>' : ''}
                </div>
                <div class="player-profile-tags">
                  <span class="pos-badge is-pos-${posKey}">${escapeHtml(player.position)}</span>
                  ${player.foot ? `<span class="player-meta-chip">👟 ${escapeHtml(player.foot)}</span>` : ''}
                  <span class="status-badge ${st.badgeClass}">${st.label}</span>
                </div>
              </div>
            </div>

            <!-- Selector rápido de estado -->
            <div class="player-status-box">
              <div class="player-status-label">Estado actual</div>
              <div class="player-status-switcher" role="group" aria-label="Estado del jugador">
                ${['active', 'injured', 'suspended', 'inactive']
                  .map((key) => {
                    const meta = STATUS_META[key];
                    const activeCls = st.key === key ? `active is-${key}` : '';
                    return `<button type="button" class="status-seg-btn ${activeCls}" data-set-status="${key}">${meta.shortIcon} ${meta.label}</button>`;
                  })
                  .join('')}
              </div>
            </div>
          </div>
        </div>

        <!-- Estadísticas + Notas en 2 columnas equilibradas -->
        <div class="player-profile-grid">
          <div class="card player-stats-card">
            <div class="card-head">
              <div>
                <h3>📊 Estadísticas de temporada</h3>
                <div class="card-subtitle">Acumulado en ${s.matchesPlayed} ${s.matchesPlayed === 1 ? 'partido' : 'partidos'} · ${s.subsIn} ${s.subsIn === 1 ? 'entrada' : 'entradas'} desde banquillo</div>
              </div>
            </div>

            <div class="player-kpi-grid">
              <div class="player-kpi">
                <span class="player-kpi-label">Partidos</span>
                <strong class="player-kpi-val">${s.matchesPlayed}</strong>
                <small class="player-kpi-sub">${s.subsIn} desde banquillo</small>
              </div>
              <div class="player-kpi">
                <span class="player-kpi-label">Minutos</span>
                <strong class="player-kpi-val">${global.FutsalTimer.formatElapsedClock(s.totalMs)}</strong>
                <small class="player-kpi-sub">${minSubText}</small>
              </div>
              <div class="player-kpi is-accent-green">
                <span class="player-kpi-label">Goles</span>
                <strong class="player-kpi-val">${s.goals}</strong>
              </div>
              <div class="player-kpi is-accent-blue">
                <span class="player-kpi-label">Asistencias</span>
                <strong class="player-kpi-val">${s.assists}</strong>
              </div>
              <div class="player-kpi">
                <span class="player-kpi-label">Balance goles</span>
                <strong class="player-kpi-val ${pmClass}">${pmText}</strong>
                <small class="player-kpi-sub">Con él en pista</small>
              </div>
              <div class="player-kpi">
                <span class="player-kpi-label">Pases</span>
                <strong class="player-kpi-val">${s.passesMatches > 0 ? pct(s.passesOk, s.passesOk + s.passesFail) : '—'}</strong>
                <small class="player-kpi-sub">${
                  s.passesMatches > 0
                    ? `${s.passesOk} OK · ${s.passesFail} fall. · ${s.turnovers} pérd.`
                    : `Sin conteo · ${s.turnovers} pérd.`
                }</small>
                ${passesMatchBadge ? `<span class="player-kpi-tag">${passesMatchBadge}</span>` : ''}
              </div>
              <div class="player-kpi">
                <span class="player-kpi-label">Tiros</span>
                <strong class="player-kpi-val">${s.shotsOn} / ${s.shotsOn + s.shotsOff}</strong>
                <small class="player-kpi-sub">${s.shotsOn} puerta · ${s.shotsOff} fuera</small>
              </div>
              <div class="player-kpi">
                <span class="player-kpi-label">Regates</span>
                <strong class="player-kpi-val">${pct(s.dribbleOk, s.dribbleOk + s.dribbleFail)}</strong>
                <small class="player-kpi-sub">${s.dribbleOk} OK · ${s.dribbleFail} fall.</small>
              </div>
              <div class="player-kpi">
                <span class="player-kpi-label">Recuperaciones</span>
                <strong class="player-kpi-val">${s.recoveries}</strong>
              </div>
              <div class="player-kpi">
                <span class="player-kpi-label">Faltas</span>
                <strong class="player-kpi-val">${s.foulsCommitted} / ${s.foulsReceived}</strong>
                <small class="player-kpi-sub">Cometidas · Recibidas</small>
              </div>
              <div class="player-kpi">
                <span class="player-kpi-label">Tarjetas</span>
                <div class="kpi-cards-pair" aria-label="${s.yellow} amarillas, ${s.red} rojas">
                  <span class="kpi-card-item" title="Tarjetas amarillas">
                    <span class="kpi-card-icon is-yellow" aria-hidden="true"></span>
                    <strong class="player-kpi-val">${s.yellow}</strong>
                  </span>
                  <span class="kpi-card-item" title="Tarjetas rojas">
                    <span class="kpi-card-icon is-red" aria-hidden="true"></span>
                    <strong class="player-kpi-val">${s.red}</strong>
                  </span>
                </div>
              </div>
              ${
                showGkStats
                  ? `<div class="player-kpi is-gk-kpi">
                      <span class="player-kpi-label">Portería</span>
                      <strong class="player-kpi-val">${s.saves} / ${s.goalsConceded}</strong>
                      <small class="player-kpi-sub">Paradas · Encajados</small>
                    </div>`
                  : ''
              }
            </div>
          </div>

          <div class="card player-notes-card">
            <div class="card-head">
              <div>
                <h3>📝 Notas del entrenador</h3>
                <div class="card-subtitle">Observaciones, molestias, rol táctico o disponibilidad</div>
              </div>
              <span id="notes-save-badge" class="notes-save-badge">Guardado</span>
            </div>
            <textarea
              id="player-notes-input"
              class="player-notes-textarea"
              rows="7"
              placeholder="Ej. Tira los dobles penaltis, buena salida de presión por izquierda, vigilar sobrecarga en gemelo..."
            >${escapeHtml(player.notes || '')}</textarea>
            <div class="player-notes-footer">
              <span class="card-subtitle">Se guarda en la memoria local del dispositivo</span>
              <button type="button" id="btn-save-player-notes" class="btn btn-sm btn-primary">💾 Guardar nota</button>
            </div>
          </div>
        </div>

        <!-- Historial por partido -->
        <div class="card player-history-card">
          <div class="card-head">
            <div>
              <h3>📅 Historial por partido</h3>
              <div class="card-subtitle">${
                history.length === 0
                  ? 'Sin participaciones registradas todavía'
                  : `${history.length} ${history.length === 1 ? 'encuentro registrado' : 'encuentros registrados'}`
              }</div>
            </div>
          </div>

          ${
            history.length === 0
              ? '<div class="empty-state-msg">Este jugador todavía no ha disputado minutos ni registrado acciones en ningún partido.</div>'
              : `<div class="table-wrap">
                  <table class="data-table player-history-table">
                    <thead>
                      <tr>
                        <th>Partido</th>
                        <th>Marcador</th>
                        <th class="num-cell">Min.</th>
                        <th class="num-cell">Goles</th>
                        <th class="num-cell">Asist.</th>
                        <th class="num-cell">+/-</th>
                        <th class="num-cell">% Pase</th>
                        <th class="num-cell">Recup.</th>
                        <th class="num-cell">TA/TR</th>
                        ${showGkStats ? '<th class="num-cell">Par.</th>' : ''}
                      </tr>
                    </thead>
                    <tbody>
                      ${history
                        .map(({ match, stats: ms }) => {
                          const isAway = global.FutsalState.isMatchAway(match);
                          const leftScore = isAway ? match.liveState.opponentScore : match.liveState.teamScore;
                          const rightScore = isAway ? match.liveState.teamScore : match.liveState.opponentScore;
                          const mPmClass = ms.plusMinus > 0 ? 'val-pos' : ms.plusMinus < 0 ? 'val-neg' : '';
                          const mPmText = ms.plusMinus > 0 ? `+${ms.plusMinus}` : String(ms.plusMinus);
                          return `
                            <tr>
                              <td class="col-h-match">
                                <strong>${escapeHtml(match.title)} vs ${escapeHtml(match.opponentName)}</strong>
                                <div class="history-match-date">${escapeHtml(match.date)} · ${isAway ? 'Visitante' : 'Local'}</div>
                              </td>
                              <td class="col-h-score tabular-num">
                                <span class="history-score-pill">${leftScore} : ${rightScore}</span>
                              </td>
                              <td class="num-cell" data-label="Min.">${global.FutsalTimer.formatElapsedClock(ms.totalMs)}</td>
                              <td class="num-cell" data-label="Goles"><strong>${ms.goals}</strong></td>
                              <td class="num-cell" data-label="Asist.">${ms.assists}</td>
                              <td class="num-cell ${mPmClass}" data-label="+/-">${mPmText}</td>
                              <td class="num-cell" data-label="% Pase">${pct(ms.passesOk, ms.passesOk + ms.passesFail)}</td>
                              <td class="num-cell" data-label="Recup.">${ms.recoveries}</td>
                              <td class="num-cell" data-label="TA/TR">${ms.yellow}/${ms.red}</td>
                              ${showGkStats ? `<td class="num-cell" data-label="Par.">${ms.saves}</td>` : ''}
                            </tr>
                          `;
                        })
                        .join('')}
                    </tbody>
                  </table>
                </div>`
          }
        </div>
      </div>
    `;

    bindPlayerDetailEvents(container, player);
  }

  function bindPlayerDetailEvents(container, player) {
    const { showToast, openConfirmModal } = global.FutsalUIKit;

    const backBtn = container.querySelector('#btn-back-to-squad');
    if (backBtn) {
      backBtn.addEventListener('click', () => {
        selectedPlayerId = null;
        renderSquadView();
        container.scrollTop = 0;
      });
    }

    const editBtn = container.querySelector('#btn-edit-profile');
    if (editBtn) {
      editBtn.addEventListener('click', () => openPlayerFormModal(player));
    }

    const delBtn = container.querySelector('#btn-delete-profile');
    if (delBtn) {
      delBtn.addEventListener('click', () => {
        const hasHistory = global.FutsalState.hasPlayerHistory(player.id);
        const message = hasHistory
          ? `${player.number} ${player.name} ya tiene partidos o estadísticas registradas. Si lo borras aparecerá como "Jugador eliminado" en actas y estadísticas. Te recomendamos cambiar su estado a "Baja".`
          : `Vas a eliminar a ${player.number} ${player.name} de la plantilla de forma definitiva.`;

        openConfirmModal({
          title: '¿Borrar jugador?',
          message,
          confirmText: '🗑️ Sí, borrar',
          confirmClass: 'btn-danger',
          onConfirm: async () => {
            await global.FutsalState.deletePlayer(player.id);
            selectedPlayerId = null;
            showToast('Jugador eliminado');
            renderSquadView();
          }
        });
      });
    }

    container.querySelectorAll('[data-set-status]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const nextStatus = btn.dataset.setStatus;
        if (global.FutsalState.getPlayerStatus(player) === nextStatus) return;
        const updated = await global.FutsalState.setPlayerStatus(player.id, nextStatus);
        if (updated) {
          const meta = STATUS_META[nextStatus] || STATUS_META.active;
          showToast(`${updated.number} ${updated.name} → ${meta.label}`);
        }
      });
    });

    const notesInput = container.querySelector('#player-notes-input');
    const saveNotesBtn = container.querySelector('#btn-save-player-notes');
    const saveBadge = container.querySelector('#notes-save-badge');

    if (notesInput && saveBadge) {
      notesInput.addEventListener('input', () => {
        const dirty = notesInput.value !== (player.notes || '');
        saveBadge.textContent = dirty ? 'Sin guardar' : 'Guardado';
        saveBadge.classList.toggle('is-dirty', dirty);
      });
    }

    if (saveNotesBtn && notesInput) {
      saveNotesBtn.addEventListener('click', async () => {
        await global.FutsalState.updatePlayerNotes(player.id, notesInput.value);
        showToast('Nota guardada');
      });
    }
  }

  function openLockerModal() {
    const { settings } = global.FutsalState.state;
    const { openModal, closeModal, escapeHtml, renderKitSVG, PRESET_COLORS, showToast } = global.FutsalUIKit;
    const shortTag = (settings.teamShortName || '').trim();

    openModal(`
      <h3 class="modal-title">👕 Vestuario del equipo</h3>
      <form id="modal-locker-form" class="form-stack">
        <div class="locker-modal-preview">
          <div id="modal-kit-preview" class="squad-preview-kit">
            ${renderKitSVG(settings.shirtColor, settings.shortsColor, 'kit-svg-lg')}
          </div>
          <div class="locker-modal-preview-text">
            <div class="squad-preview-kicker">Equipación oficial</div>
            <div id="modal-team-name-preview" class="squad-preview-name">${escapeHtml(settings.teamName)}${shortTag ? ` (${escapeHtml(shortTag)})` : ''}</div>
          </div>
        </div>

        <div class="locker-modal-name-grid">
          <div class="field">
            <label for="cfg-team-name">Nombre del equipo</label>
            <input id="cfg-team-name" type="text" required maxlength="36" value="${escapeHtml(settings.teamName)}" placeholder="Ej. Amigos de Soto" />
          </div>
          <div class="field">
            <label for="cfg-team-short">Siglas</label>
            <input id="cfg-team-short" type="text" maxlength="8" value="${escapeHtml(settings.teamShortName || '')}" placeholder="AdS" />
          </div>
        </div>

        <div class="kit-pick-box field">
          <label>Camiseta</label>
          <input type="hidden" id="cfg-shirt-color" value="${escapeHtml(settings.shirtColor)}" />
          <div class="color-palette" data-target="shirt">
            ${PRESET_COLORS.map(
              (c) =>
                `<button type="button" class="color-swatch ${settings.shirtColor.toLowerCase() === c.hex.toLowerCase() ? 'active' : ''}" data-color="${c.hex}" title="${c.name}" style="background:${c.hex};"></button>`
            ).join('')}
          </div>
        </div>

        <div class="kit-pick-box field">
          <label>Pantalón</label>
          <input type="hidden" id="cfg-shorts-color" value="${escapeHtml(settings.shortsColor)}" />
          <div class="color-palette" data-target="shorts">
            ${PRESET_COLORS.map(
              (c) =>
                `<button type="button" class="color-swatch ${settings.shortsColor.toLowerCase() === c.hex.toLowerCase() ? 'active' : ''}" data-color="${c.hex}" title="${c.name}" style="background:${c.hex};"></button>`
            ).join('')}
          </div>
        </div>

        <div class="modal-actions">
          <button type="button" class="btn" id="btn-locker-cancel">Cancelar</button>
          <button type="submit" class="btn btn-primary">💾 Guardar vestuario</button>
        </div>
      </form>
    `);

    const shirtInput = document.getElementById('cfg-shirt-color');
    const shortsInput = document.getElementById('cfg-shorts-color');
    const nameInput = document.getElementById('cfg-team-name');
    const shortInput = document.getElementById('cfg-team-short');
    const previewEl = document.getElementById('modal-kit-preview');
    const namePreview = document.getElementById('modal-team-name-preview');

    function updatePreview() {
      if (previewEl) previewEl.innerHTML = renderKitSVG(shirtInput.value, shortsInput.value, 'kit-svg-lg');
      if (namePreview) {
        const full = nameInput.value.trim() || 'Nuestro Equipo';
        const sh = shortInput.value.trim();
        namePreview.textContent = sh ? `${full} (${sh})` : full;
      }
    }

    if (nameInput) nameInput.addEventListener('input', updatePreview);
    if (shortInput) shortInput.addEventListener('input', updatePreview);

    document.querySelectorAll('#modal-locker-form .color-palette .color-swatch').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.closest('.color-palette').dataset.target;
        const hex = btn.dataset.color;
        if (target === 'shirt') shirtInput.value = hex;
        if (target === 'shorts') shortsInput.value = hex;
        btn
          .closest('.color-palette')
          .querySelectorAll('.color-swatch')
          .forEach((s) => s.classList.remove('active'));
        btn.classList.add('active');
        updatePreview();
      });
    });

    const cancelBtn = document.getElementById('btn-locker-cancel');
    if (cancelBtn) cancelBtn.addEventListener('click', closeModal);

    const form = document.getElementById('modal-locker-form');
    if (form) {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const currentMinutes = Number(global.FutsalState.state.settings.defaultHalfMinutes) || 25;
        await global.FutsalState.saveTeamSettings({
          teamName: nameInput.value.trim() || 'Nuestro Equipo',
          teamShortName: shortInput.value.trim(),
          shirtColor: shirtInput.value,
          shortsColor: shortsInput.value,
          defaultHalfMinutes: currentMinutes
        });
        closeModal();
        showToast('Vestuario guardado');
      });
    }
  }

  function openPlayerFormModal(player) {
    const isEdit = Boolean(player);
    const { openModal, closeModal, escapeHtml, showToast } = global.FutsalUIKit;
    const currentStatus = isEdit ? global.FutsalState.getPlayerStatus(player) : 'active';
    const currentFoot = isEdit ? player.foot || '' : '';
    const isCaptain = isEdit ? Boolean(player.isCaptain) : false;

    openModal(`
      <h3 class="modal-title">${isEdit ? '✏️ Editar jugador' : '➕ Añadir jugador'}</h3>
      <form id="modal-player-form" class="form-stack">
        <div class="player-modal-top-grid">
          <div class="field">
            <label for="pl-number">Dorsal</label>
            <input id="pl-number" type="number" min="0" max="99" required value="${isEdit ? player.number : ''}" placeholder="10" />
          </div>
          <div class="field">
            <label for="pl-name">Nombre / Apodo</label>
            <input id="pl-name" type="text" required maxlength="28" value="${isEdit ? escapeHtml(player.name) : ''}" placeholder="Ej. Carlos" />
          </div>
        </div>

        <div class="player-modal-two-grid">
          <div class="field">
            <label for="pl-position">Demarcación</label>
            <select id="pl-position">
              ${POSITIONS.map(
                (pos) => `<option value="${pos}" ${isEdit && player.position === pos ? 'selected' : ''}>${pos}</option>`
              ).join('')}
            </select>
          </div>
          <div class="field">
            <label for="pl-foot">Pie hábil (opcional)</label>
            <select id="pl-foot">
              ${FOOTS.map(
                (f) => `<option value="${f}" ${currentFoot === f ? 'selected' : ''}>${f || '— Sin indicar —'}</option>`
              ).join('')}
            </select>
          </div>
        </div>

        <div class="player-modal-two-grid">
          <div class="field">
            <label for="pl-status">Estado</label>
            <select id="pl-status">
              ${['active', 'injured', 'suspended', 'inactive']
                .map((k) => `<option value="${k}" ${currentStatus === k ? 'selected' : ''}>${STATUS_META[k].label}</option>`)
                .join('')}
            </select>
          </div>
          <div class="field player-captain-field">
            <label>Rol en equipo</label>
            <label class="captain-toggle-row" for="pl-captain">
              <input id="pl-captain" type="checkbox" ${isCaptain ? 'checked' : ''} />
              <span>© Capitán del equipo</span>
            </label>
          </div>
        </div>

        <div class="modal-actions">
          <button type="button" class="btn" id="btn-pl-cancel">Cancelar</button>
          <button type="submit" class="btn btn-success">${isEdit ? '💾 Guardar cambios' : '➕ Añadir a plantilla'}</button>
        </div>
      </form>
    `);

    const cancelBtn = document.getElementById('btn-pl-cancel');
    if (cancelBtn) cancelBtn.addEventListener('click', closeModal);

    const form = document.getElementById('modal-player-form');
    if (form) {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const number = Number(document.getElementById('pl-number').value);
        const name = document.getElementById('pl-name').value.trim();
        const position = document.getElementById('pl-position').value;
        const foot = document.getElementById('pl-foot').value;
        const status = document.getElementById('pl-status').value;
        const captain = document.getElementById('pl-captain').checked;
        if (!name) return;

        const duplicate = global.FutsalState.state.players.find(
          (p) =>
            Number(p.number) === number &&
            (!isEdit || p.id !== player.id) &&
            global.FutsalState.getPlayerStatus(p) !== 'inactive'
        );
        if (duplicate) {
          if (!confirm(`Ya existe ${duplicate.number} ${duplicate.name} con ese dorsal. ¿Guardar igualmente?`)) {
            return;
          }
        }

        await global.FutsalState.savePlayer({
          id: isEdit ? player.id : undefined,
          number,
          name,
          position,
          foot,
          status,
          isCaptain: captain
        });

        closeModal();
        showToast(isEdit ? 'Jugador actualizado' : 'Jugador añadido a la plantilla');
      });
    }
  }

  global.FutsalUISquad = {
    renderSquadView,
    openListView,
    openPlayerProfile
  };
})(window);

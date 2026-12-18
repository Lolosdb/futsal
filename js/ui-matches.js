(function (global) {
  'use strict';

  // Selección temporal en formulario de nuevo / editar partido
  let isFormOpen = false;
  let editingMatchId = null;
  let draftTitle = '';
  let draftDate = '';
  let draftDateTouched = false;
  let draftLineupTouched = false;
  let draftManualGk = false;
  let draftVenue = 'home';
  let draftTrackPasses = true;
  let draftOpponent = '';
  let draftOpponentShort = '';
  let draftShortTouched = false;
  let draftNotes = '';
  let draftHalfMinutes = null;
  let draftStarters = [];
  let draftBench = [];
  let draftOpponentShirt = '#DC2626';
  let draftOpponentShorts = '#111827';
  let passesMatchId = null;
  let passesUndoStack = [];

  function openListView() {
    resetDraftForm();
    isFormOpen = false;
    passesMatchId = null;
    passesUndoStack = [];
  }

  function resetDraftForm() {
    editingMatchId = null;
    draftTitle = '';
    draftDate = '';
    draftDateTouched = false;
    draftLineupTouched = false;
    draftManualGk = false;
    draftVenue = 'home';
    draftTrackPasses = true;
    draftOpponent = '';
    draftOpponentShort = '';
    draftShortTouched = false;
    draftNotes = '';
    draftHalfMinutes = null;
    draftStarters = [];
    draftBench = [];
    draftOpponentShirt = '#DC2626';
    draftOpponentShorts = '#111827';
  }

  function getSelectablePlayers() {
    const players = global.FutsalState.state.players;
    const selectedSet = new Set(draftStarters.concat(draftBench));
    return players.filter((p) => global.FutsalState.getPlayerStatus(p) !== 'inactive' || selectedSet.has(p.id));
  }

  function applyAutoLineup() {
    const activePlayers = global.FutsalState.state.players.filter(
      (p) => global.FutsalState.getPlayerStatus(p) === 'active'
    );
    if (activePlayers.length === 0) {
      draftStarters = [];
      draftBench = [];
      return;
    }
    const gk = activePlayers.find((p) => p.position === 'Portero') || activePlayers[0];
    const others = activePlayers.filter((p) => p.id !== gk.id);
    draftStarters = [gk.id].concat(others.slice(0, 4).map((p) => p.id));
    draftBench = others.slice(4).map((p) => p.id);
  }

  function normalizeDraftGoalkeeper() {
    if (draftStarters.length === 0 || draftManualGk) return;
    const first = global.FutsalState.getPlayerById(draftStarters[0]);
    if (first && first.position === 'Portero') return;
    const gkIdx = draftStarters.findIndex((id) => {
      const p = global.FutsalState.getPlayerById(id);
      return p && p.position === 'Portero';
    });
    if (gkIdx > 0) {
      const [gkId] = draftStarters.splice(gkIdx, 1);
      draftStarters.unshift(gkId);
    }
  }

  function syncDraftDefaults() {
    const players = global.FutsalState.state.players;
    const activePlayers = players.filter((p) => global.FutsalState.getPlayerStatus(p) === 'active');
    const validIds = new Set(players.map((p) => p.id));
    draftStarters = draftStarters.filter((id) => validIds.has(id));
    draftBench = draftBench.filter((id) => validIds.has(id) && !draftStarters.includes(id));

    if (!editingMatchId && !draftLineupTouched && draftStarters.length === 0 && draftBench.length === 0 && activePlayers.length >= 5) {
      applyAutoLineup();
    }
    normalizeDraftGoalkeeper();
  }

  function buildDraftPickerItemsHtml(selectablePlayers) {
    const { escapeHtml } = global.FutsalUIKit;
    if (selectablePlayers.length === 0) {
      return '<div class="empty-state-msg" style="grid-column:1 / -1;">No hay jugadores activos en la plantilla.</div>';
    }
    const gkStarterCount = draftStarters.filter((id) => {
      const pl = global.FutsalState.getPlayerById(id);
      return pl && pl.position === 'Portero';
    }).length;

    return selectablePlayers
      .map((p) => {
        const starterIdx = draftStarters.indexOf(p.id);
        const isStarter = starterIdx >= 0;
        const isGk = starterIdx === 0;
        const isBench = draftBench.includes(p.id);
        const isOut = !isStarter && !isBench;

        const cardClass = isGk
          ? 'is-gk'
          : isStarter
          ? 'is-starter'
          : isBench
          ? 'is-bench'
          : 'is-out';

        let gkChipHtml = '';
        if (isGk) {
          gkChipHtml = `<span class="gk-toggle-chip active ${draftManualGk ? '' : 'is-auto'}" title="${
            draftManualGk ? 'Portero inicial seleccionado' : 'Portero inicial'
          }">🧤 POR</span>`;
        } else if (isStarter) {
          gkChipHtml = `<button type="button" class="gk-toggle-chip" data-pick-gk="${escapeHtml(p.id)}" title="Tocar para fijar como portero inicial">POR</button>`;
        }

        const plStatus = global.FutsalState.getPlayerStatus(p);
        const statusSuffix =
          plStatus === 'injured'
            ? ' · 🤕 Lesión'
            : plStatus === 'suspended'
            ? ' · 🟨 Sanción'
            : plStatus === 'inactive'
            ? ' · Baja'
            : '';

        return `
          <div class="squad-pick-card ${cardClass}" data-player-card="${escapeHtml(p.id)}">
            <div class="squad-card-top">
              <span class="squad-dorsal">${escapeHtml(String(p.number))}</span>
              <div class="squad-player-info">
                <div class="squad-player-name">${escapeHtml(p.name)}</div>
                <div class="squad-player-pos">${escapeHtml(p.position)}${statusSuffix}</div>
              </div>
              ${gkChipHtml}
            </div>
            <div class="pick-seg-group" role="group" aria-label="Estado de ${escapeHtml(p.name)}">
              <button type="button" class="pick-seg-btn is-starter ${isStarter ? 'active' : ''}" data-pick-player="${escapeHtml(p.id)}" data-pick-role="starter">Titular</button>
              <button type="button" class="pick-seg-btn is-bench ${isBench ? 'active' : ''}" data-pick-player="${escapeHtml(p.id)}" data-pick-role="bench">Banquillo</button>
              <button type="button" class="pick-seg-btn is-out ${isOut ? 'active' : ''}" data-pick-player="${escapeHtml(p.id)}" data-pick-role="out" title="No convocado">No</button>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function buildSquadCountersHtml(selectableCount) {
    const outCount = Math.max(0, selectableCount - draftStarters.length - draftBench.length);
    const starterClass = draftStarters.length === 5 ? 'is-starters' : 'is-starters is-incomplete';
    return `
      <span class="squad-pill ${starterClass}">★ Titulares ${draftStarters.length}/5</span>
      <span class="squad-pill is-bench">🪑 Banquillo ${draftBench.length}</span>
      <span class="squad-pill is-out">No conv. ${outCount}</span>
    `;
  }

  function buildSquadHelperHtml() {
    if (draftStarters.length === 5) {
      const gk = global.FutsalState.getPlayerById(draftStarters[0]);
      const gkText = gk ? `${gk.number} ${global.FutsalUIKit.escapeHtml(gk.name)}` : 'Portero inicial';
      const hasNaturalGk = draftStarters.some((id) => {
        const pl = global.FutsalState.getPlayerById(id);
        return pl && pl.position === 'Portero';
      });
      if (draftManualGk) {
        return `<div class="squad-helper-note">🧤 Portero inicial: <strong>${gkText}</strong> (selección manual POR)</div>`;
      }
      if (hasNaturalGk) {
        return `<div class="squad-helper-note">🧤 Portero inicial: <strong>${gkText}</strong> (automático por demarcación)</div>`;
      }
      return `<div class="squad-helper-note">🧤 Portero inicial: <strong>${gkText}</strong> · Sin portero en el quinteto: toca <strong>POR</strong> en otro titular para cambiarlo.</div>`;
    }
    const diff = 5 - draftStarters.length;
    return `<div class="squad-helper-note is-warn">Selecciona ${diff} titular${diff === 1 ? '' : 'es'} más para completar el quinteto inicial (5/5).</div>`;
  }

  function renderVsBannerInnerHtml(settings, oppDisplayName) {
    const { escapeHtml, renderKitSVG } = global.FutsalUIKit;
    if (draftVenue === 'away') {
      return `
        <div class="vs-side">
          <span class="vs-kit-wrap" id="opp-kit-preview">${renderKitSVG(draftOpponentShirt, draftOpponentShorts)}</span>
          <div class="vs-team-meta">
            <span class="vs-role-tag">LOCAL</span>
            <span class="vs-team-name" id="opp-vs-name">${escapeHtml(oppDisplayName)}</span>
          </div>
        </div>
        <span class="vs-badge">VS</span>
        <div class="vs-side is-away">
          <div class="vs-team-meta is-right">
            <span class="vs-role-tag">VISITANTE</span>
            <span class="vs-team-name">${escapeHtml(settings.teamName)}</span>
          </div>
          <span class="vs-kit-wrap">${renderKitSVG(settings.shirtColor, settings.shortsColor)}</span>
        </div>
      `;
    }
    return `
      <div class="vs-side">
        <span class="vs-kit-wrap">${renderKitSVG(settings.shirtColor, settings.shortsColor)}</span>
        <div class="vs-team-meta">
          <span class="vs-role-tag">LOCAL</span>
          <span class="vs-team-name">${escapeHtml(settings.teamName)}</span>
        </div>
      </div>
      <span class="vs-badge">VS</span>
      <div class="vs-side is-away">
        <div class="vs-team-meta is-right">
          <span class="vs-role-tag">VISITANTE</span>
          <span class="vs-team-name" id="opp-vs-name">${escapeHtml(oppDisplayName)}</span>
        </div>
        <span class="vs-kit-wrap" id="opp-kit-preview">${renderKitSVG(draftOpponentShirt, draftOpponentShorts)}</span>
      </div>
    `;
  }

  function formatShortDate(isoDate) {
    const raw = String(isoDate || '').trim();
    const parts = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (parts) {
      return `${parts[3]}/${parts[2]}/${parts[1].slice(2)}`;
    }
    return raw;
  }

  function formatTeamStripLabel(fullName) {
    return String(fullName || '').trim() || 'Equipo';
  }

  function statusBadge(status) {
    const map = {
      pre: 'Prepartido',
      half1: '1.ª Parte',
      halftime: 'Descanso',
      half2: '2.ª Parte',
      finished: 'Finalizado'
    };
    return map[status] || status;
  }

  function statusPillClass(status) {
    if (status === 'finished') return 'is-finished';
    if (status === 'half1' || status === 'halftime' || status === 'half2') return 'is-live';
    return 'is-pre';
  }

  function buildJornadaOptionsHtml(selectedTitle) {
    const { escapeHtml } = global.FutsalUIKit;
    const options = [];
    for (let i = 1; i <= 40; i += 1) {
      options.push(`Jornada ${i}`);
    }
    const isStandard = options.includes(selectedTitle);
    return (
      options
        .map(
          (label) =>
            `<option value="${escapeHtml(label)}" ${label === selectedTitle ? 'selected' : ''}>${escapeHtml(label)}</option>`
        )
        .join('') +
      `<option value="__custom__" ${!isStandard && selectedTitle ? 'selected' : ''}>Otro (Copa, Amistoso...)</option>`
    );
  }

  function extractJornadaNumber(title) {
    const m = String(title || '').match(/\d+/);
    const n = m ? parseInt(m[0], 10) : Number.MAX_SAFE_INTEGER;
    return n < 1000 ? n : Number.MAX_SAFE_INTEGER;
  }

  function sortMatchesByJornada(list) {
    return list.slice().sort((a, b) => {
      const ja = extractJornadaNumber(a.title);
      const jb = extractJornadaNumber(b.title);
      if (ja !== jb) return ja - jb;
      const da = String(a.date || '');
      const db = String(b.date || '');
      if (da !== db) return da.localeCompare(db);
      return (a.createdAt || 0) - (b.createdAt || 0);
    });
  }

  function getMatchesIconSvg(kind) {
    const size = kind === 'calendar' ? 20 : kind === 'plus' ? 18 : 15;
    const base = `viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"`;
    const icons = {
      calendar: `<svg ${base}><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>`,
      plus: `<svg ${base}><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
      note: `<svg ${base}><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>`,
      chart: `<svg ${base}><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>`,
      users: `<svg ${base}><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
      passes: `<svg ${base}><circle cx="6" cy="18" r="3"/><path d="M8.5 15.5 19 5"/><polyline points="13 5 19 5 19 11"/></svg>`,
      timeline: `<svg ${base}><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>`,
      download: `<svg ${base}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`,
      play: `<svg ${base}><polygon points="6 3 20 12 6 21 6 3"/></svg>`,
      edit: `<svg ${base}><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>`,
      trash: `<svg ${base}><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>`
    };
    return icons[kind] || '';
  }

  function renderMatchesView() {
    const container = document.getElementById('view-matches');
    if (!container || !container.classList.contains('active')) return;

    const { matches, activeMatchId, settings } = global.FutsalState.state;
    const { escapeHtml, renderKitSVG, PRESET_COLORS } = global.FutsalUIKit;

    if (passesMatchId) {
      const targetMatch = matches.find((m) => m.id === passesMatchId);
      if (targetMatch) {
        renderPassesEditorView(container, targetMatch);
        return;
      }
      passesMatchId = null;
      passesUndoStack = [];
    }

    let editingMatch = editingMatchId ? matches.find((m) => m.id === editingMatchId) : null;
    if (editingMatchId && !editingMatch) {
      resetDraftForm();
      editingMatch = null;
    }

    syncDraftDefaults();
    const selectablePlayers = getSelectablePlayers();
    const today = new Date().toISOString().slice(0, 10);

    const maxJornada = matches.reduce((max, m) => {
      const n = extractJornadaNumber(m.title);
      return n < 1000 ? Math.max(max, n) : max;
    }, 0);
    const defaultJornada = `Jornada ${Math.min(40, Math.max(1, maxJornada + 1))}`;
    const titleVal = draftTitle || (editingMatch ? editingMatch.title : defaultJornada);
    const isCustomTitle = !/^Jornada ([1-9]|[1-3]\d|40)$/.test(titleVal);
    const dateVal = draftDateTouched ? draftDate : draftDate || (editingMatch ? editingMatch.date : today);
    const oppVal = draftOpponent;
    const oppShortVal = draftOpponentShort;
    const halfMinVal =
      draftHalfMinutes !== null
        ? draftHalfMinutes
        : editingMatch
        ? editingMatch.halfMinutes || Math.round((((editingMatch.liveState && editingMatch.liveState.clock && editingMatch.liveState.clock.durationMs)) || global.FutsalTimer.HALF_DURATION_MS) / 60000)
        : Number(settings.defaultHalfMinutes) || 25;

    const lockLineup = Boolean(editingMatch && editingMatch.status !== 'pre');
    const oppDisplayName = oppVal.trim() || oppShortVal.trim() || 'Equipo Rival';
    const sortedMatches = sortMatchesByJornada(matches);

    if (!isFormOpen) {
      container.innerHTML = `
        <div class="page-shell">
          <div class="card matches-hero-bar">
            <div class="match-card-title-wrap">
              <span class="match-card-icon">${getMatchesIconSvg('calendar')}</span>
              <div>
                <h2 style="margin:0;">Partidos (${sortedMatches.length})</h2>
                <div class="match-card-sub">Ordenados por jornada · pulsa <strong>En Vivo</strong> para jugar o consulta estadísticas, cronología e informes</div>
              </div>
            </div>
            <button type="button" id="btn-open-new-match" class="btn btn-primary matches-create-cta">${getMatchesIconSvg('plus')}<span>Crear Partido</span></button>
          </div>

          ${
            sortedMatches.length === 0
              ? '<div class="card empty-matches-card"><p class="empty-state-msg">No hay partidos creados todavía. Pulsa <strong>Crear Partido</strong> arriba para preparar tu calendario.</p></div>'
              : `<div class="saved-matches-grid">
                  ${sortedMatches
                    .map((m) => {
                      const liveObj = m.liveState || {};
                      const isFinished = m.status === 'finished';
                      const isActive = m.id === activeMatchId && !isFinished;
                      const isAway = global.FutsalState.isMatchAway(m);
                      const ourLabel = formatTeamStripLabel(settings.teamName);
                      const oppLabel = formatTeamStripLabel(m.opponentName);
                      const leftTeam = isAway
                        ? { name: m.opponentName, label: oppLabel, shirt: m.opponentColor, shorts: m.opponentShortsColor || '#111827', score: liveObj.opponentScore || 0 }
                        : { name: settings.teamName, label: ourLabel, shirt: settings.shirtColor, shorts: settings.shortsColor, score: liveObj.teamScore || 0 };
                      const rightTeam = isAway
                        ? { name: settings.teamName, label: ourLabel, shirt: settings.shirtColor, shorts: settings.shortsColor, score: liveObj.teamScore || 0 }
                        : { name: m.opponentName, label: oppLabel, shirt: m.opponentColor, shorts: m.opponentShortsColor || '#111827', score: liveObj.opponentScore || 0 };
                      const scoreContent =
                        m.status === 'pre'
                          ? '<div class="saved-match-score is-vs">VS</div>'
                          : `<div class="saved-match-score">${leftTeam.score} : ${rightTeam.score}</div>`;
                      const venueTag = `<span class="venue-pill ${isAway ? 'is-away' : 'is-home'}">${isAway ? 'Visitante' : 'Local'}</span>`;
                      let resultTag = '';
                      if (isFinished) {
                        const gf = liveObj.teamScore || 0;
                        const ga = liveObj.opponentScore || 0;
                        const resCls = gf > ga ? 'is-win' : gf < ga ? 'is-loss' : 'is-draw';
                        const resLbl = gf > ga ? 'Victoria' : gf < ga ? 'Derrota' : 'Empate';
                        resultTag = `<span class="match-result-pill ${resCls}">${resLbl}</span>`;
                      }
                      const statusLabel = isFinished
                        ? 'Finalizado'
                        : m.status === 'pre'
                        ? 'Pendiente'
                        : statusBadge(m.status);
                      const statusClass = isFinished ? 'is-finished' : m.status === 'pre' ? 'is-pending' : 'is-live';
                      const noteText = String(m.notes || '').trim();

                      return `
                        <div class="saved-match-card ${isActive ? 'is-active' : ''}">
                          <div class="saved-match-header-compact">
                            <div class="saved-match-title-line">
                              <div class="saved-match-title-left">
                                <span class="saved-match-jornada">${escapeHtml(m.title)}</span>
                                <span class="saved-match-sep" aria-hidden="true">·</span>
                                ${venueTag}
                              </div>
                              ${resultTag}
                            </div>
                            <div class="saved-match-meta">
                              <span>${escapeHtml(formatShortDate(m.date))}</span>
                              <span aria-hidden="true">·</span>
                              <span class="match-status-text ${statusClass}">${statusLabel}</span>
                            </div>
                          </div>

                          <div class="saved-match-score-strip">
                            <span class="strip-team-name is-home" title="${escapeHtml(leftTeam.name)}">${escapeHtml(leftTeam.label)}</span>
                            ${renderKitSVG(leftTeam.shirt, leftTeam.shorts)}
                            ${scoreContent}
                            ${renderKitSVG(rightTeam.shirt, rightTeam.shorts)}
                            <span class="strip-team-name is-away" title="${escapeHtml(rightTeam.name)}">${escapeHtml(rightTeam.label)}</span>
                          </div>

                          <button type="button" class="match-notes-bar ${noteText ? 'has-notes' : ''}" data-match-notes="${m.id}" title="${noteText ? escapeHtml(noteText) : 'Añadir nota del partido'}">
                            <span class="match-notes-icon" aria-hidden="true">${getMatchesIconSvg('note')}</span>
                            <span class="match-notes-text">${noteText ? escapeHtml(noteText) : 'Añadir nota...'}</span>
                          </button>

                          ${
                            isFinished
                              ? `<div class="saved-match-actions-finished">
                                  <div class="saved-match-actions-row is-two">
                                    <button type="button" class="btn btn-sm btn-match-sec" data-stats-general="${m.id}">${getMatchesIconSvg('chart')}<span>Generales</span></button>
                                    <button type="button" class="btn btn-sm btn-match-sec" data-stats-players="${m.id}">${getMatchesIconSvg('users')}<span>Por jugador</span></button>
                                  </div>
                                  <div class="saved-match-actions-row is-two">
                                    <button type="button" class="btn btn-sm btn-match-sec" data-edit-passes="${m.id}">${getMatchesIconSvg('passes')}<span>Añadir pases</span></button>
                                    <button type="button" class="btn btn-sm btn-match-sec" data-match-timeline="${m.id}">${getMatchesIconSvg('timeline')}<span>Cronología</span></button>
                                  </div>
                                  <div class="saved-match-actions-row is-download-del">
                                    <button type="button" class="btn btn-sm btn-dark btn-download-report" data-download-match="${m.id}">${getMatchesIconSvg('download')}<span>Descargar informe</span></button>
                                    <button type="button" class="btn btn-sm btn-icon-del btn-del-subtle" data-del-match="${m.id}" title="Borrar partido" aria-label="Borrar partido">${getMatchesIconSvg('trash')}</button>
                                  </div>
                                </div>`
                              : `<div class="saved-match-actions is-pending">
                                  <button type="button" class="btn btn-sm btn-primary btn-live-go" data-open-match="${m.id}">${getMatchesIconSvg('play')}<span>En Vivo</span></button>
                                  <button type="button" class="btn btn-sm btn-match-sec btn-edit-match" data-edit-match="${m.id}">${getMatchesIconSvg('edit')}<span>Editar</span></button>
                                  <button type="button" class="btn btn-sm btn-icon-del btn-del-subtle" data-del-match="${m.id}" title="Borrar partido" aria-label="Borrar partido">${getMatchesIconSvg('trash')}</button>
                                </div>`
                          }
                        </div>
                      `;
                    })
                    .join('')}
                </div>`
          }
        </div>
      `;
      bindMatchesEvents(container, editingMatch, lockLineup);
      return;
    }

    container.innerHTML = `
      <div class="page-shell">
        <div class="match-builder-wrap">
          <!-- Crear / Editar Partido -->
          <div class="card match-builder-card">
            <div class="match-card-head">
              <div class="match-card-title-wrap">
                <button type="button" id="btn-back-to-matches" class="btn-back-pill">← Volver a Partidos</button>
                <div>
                  <h2>${editingMatch ? 'Editar Partido' : 'Nuevo Partido'}</h2>
                </div>
              </div>
            </div>

            <form id="new-match-form" class="form-stack">
              <!-- Bloque 1: Datos básicos y duración -->
              <div class="match-section-block">
                <div class="match-section-label">1. Datos del encuentro</div>
                <div class="match-meta-row-top">
                  <div class="field">
                    <label for="mt-title">Jornada / Competición</label>
                    <select id="mt-title">
                      ${buildJornadaOptionsHtml(titleVal)}
                    </select>
                    <input id="mt-title-custom" type="text" maxlength="36" placeholder="Ej. Copa · Cuartos o Amistoso" value="${isCustomTitle ? escapeHtml(titleVal) : ''}" style="margin-top:6px; ${isCustomTitle ? '' : 'display:none;'}" />
                  </div>
                  <div class="field">
                    <label for="mt-date">Fecha</label>
                    <input id="mt-date" type="date" value="${escapeHtml(dateVal)}" />
                  </div>
                  <div class="field field-duration">
                    <label for="mt-half-min">Duración (min/parte)</label>
                    <div class="duration-field-row">
                      <input id="mt-half-min" type="number" min="5" max="60" required value="${halfMinVal}" ${lockLineup ? 'disabled' : ''} />
                      <div class="duration-presets">
                        ${[20, 25, 30]
                          .map(
                            (mins) =>
                              `<button type="button" class="dur-chip ${Number(halfMinVal) === mins ? 'active' : ''}" data-half-preset="${mins}" ${
                                lockLineup ? 'disabled' : ''
                              }>${mins}'</button>`
                          )
                          .join('')}
                      </div>
                    </div>
                  </div>
                </div>
                <div class="match-meta-row-rival">
                  <div class="field field-rival-name">
                    <label for="mt-opponent">Equipo rival</label>
                    <input id="mt-opponent" type="text" required maxlength="36" placeholder="Ej. Marino das Figueiras" value="${escapeHtml(oppVal)}" />
                  </div>
                  <div class="field field-rival-short">
                    <label for="mt-opp-short">Siglas</label>
                    <input id="mt-opp-short" type="text" maxlength="8" placeholder="MdF" value="${escapeHtml(oppShortVal)}" />
                  </div>
                  <div class="field field-venue">
                    <label>Condición</label>
                    <div class="venue-toggle-group" role="group" aria-label="Condición del partido">
                      <button type="button" class="venue-chip ${draftVenue !== 'away' ? 'active' : ''}" data-venue-choice="home">🏠 Local</button>
                      <button type="button" class="venue-chip ${draftVenue === 'away' ? 'active' : ''}" data-venue-choice="away">🚌 Visitante</button>
                    </div>
                  </div>
                  <div class="field field-passes">
                    <label>Registro de pases</label>
                    <div class="venue-toggle-group" role="group" aria-label="Registro de pases en vivo">
                      <button type="button" class="venue-chip ${!draftTrackPasses ? 'active' : ''}" data-passes-choice="false">Sin pases</button>
                      <button type="button" class="venue-chip ${draftTrackPasses ? 'active' : ''}" data-passes-choice="true">Con pases</button>
                    </div>
                  </div>
                </div>
                <div class="field field-match-notes">
                  <label for="mt-notes">Notas del partido (opcional)</label>
                  <textarea id="mt-notes" rows="2" maxlength="800" placeholder="Ej. Cuidado con el 10, siempre sale a su derecha · Conclusiones tras el partido...">${escapeHtml(draftNotes)}</textarea>
                </div>
              </div>

              <!-- Bloque 2: Cara a Cara y Equipación Rival -->
              <div class="match-section-block">
                <div class="match-section-label">2. Cara a cara y equipación rival</div>
                <div class="vs-kit-banner" id="vs-kit-banner">
                  ${renderVsBannerInnerHtml(settings, oppDisplayName)}
                </div>

                <div class="kit-pickers-row">
                  <div class="kit-pick-box field">
                    <label>Camiseta rival</label>
                    <div class="color-palette" data-opp-target="shirt">
                      ${PRESET_COLORS.map(
                        (c) => `<button type="button" class="color-swatch ${draftOpponentShirt.toLowerCase() === c.hex.toLowerCase() ? 'active' : ''}" data-color="${c.hex}" title="${c.name}" style="background:${c.hex};"></button>`
                      ).join('')}
                      <input type="color" id="mt-opp-shirt" class="color-custom-input" value="${draftOpponentShirt}" title="Elegir otro color de camiseta" />
                    </div>
                  </div>

                  <div class="kit-pick-box field">
                    <label>Pantalón rival</label>
                    <div class="color-palette" data-opp-target="shorts">
                      ${PRESET_COLORS.map(
                        (c) => `<button type="button" class="color-swatch ${draftOpponentShorts.toLowerCase() === c.hex.toLowerCase() ? 'active' : ''}" data-color="${c.hex}" title="${c.name}" style="background:${c.hex};"></button>`
                      ).join('')}
                      <input type="color" id="mt-opp-shorts" class="color-custom-input" value="${draftOpponentShorts}" title="Elegir otro color de pantalón" />
                    </div>
                  </div>
                </div>
              </div>

              <!-- Bloque 3: Convocatoria inicial en tarjetas -->
              ${
                lockLineup
                  ? '<div class="alert-banner is-warning">Este partido ya ha comenzado: puedes editar título, fecha, rival y equipación sin alterar la alineación ni el reloj en curso.</div>'
                  : `
                <div class="match-section-block">
                  <div class="squad-toolbar">
                    <div class="match-section-label">3. Convocatoria (1 toque por estado)</div>
                    <div class="squad-toolbar-actions">
                      ${
                        matches.some((item) => item.id !== editingMatchId && item.squad && Array.isArray(item.squad.starters) && item.squad.starters.length > 0)
                          ? '<button type="button" class="btn btn-sm" id="btn-draft-copy-last" title="Copiar titulares y banquillo del último partido">Copiar último</button>'
                          : ''
                      }
                      <button type="button" class="btn btn-sm" id="btn-draft-auto">⚡ Auto 5</button>
                      <button type="button" class="btn btn-sm" id="btn-draft-all-bench" title="Pasar todos al banquillo para elegir titulares">Todos banquillo</button>
                      <button type="button" class="btn btn-sm" id="btn-draft-clear">Limpiar</button>
                    </div>
                  </div>

                  <div id="draft-squad-counter" class="squad-counters">
                    ${buildSquadCountersHtml(selectablePlayers.length)}
                  </div>

                  <div id="draft-squad-helper">
                    ${buildSquadHelperHtml()}
                  </div>

                  <div id="draft-squad-picker" class="squad-picker-grid">
                    ${buildDraftPickerItemsHtml(selectablePlayers)}
                  </div>

                  ${
                    selectablePlayers.length < 5
                      ? '<div class="alert-banner is-danger">Necesitas al menos 5 jugadores convocables (no dados de baja) en Equipo.</div>'
                      : ''
                  }
                </div>
              `
              }

              <div class="match-submit-bar">
                <span class="card-subtitle">${editingMatch ? 'Los cambios se guardan al instante en el dispositivo' : 'Se añadirá a la lista de partidos por jornada'}</span>
                <div class="match-submit-actions">
                  <button id="mt-submit-btn" type="submit" class="btn btn-success btn-lg match-submit-cta" ${!lockLineup && draftStarters.length !== 5 ? 'disabled' : ''}>
                    ${editingMatch ? '💾 Guardar cambios' : '💾 Guardar Partido'}
                  </button>
                  <button id="mt-submit-live-btn" type="submit" data-go-live="1" class="btn btn-primary btn-lg match-submit-cta" ${!lockLineup && draftStarters.length !== 5 ? 'disabled' : ''}>
                    ▶ Guardar e ir a Directo
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      </div>
    `;

    bindMatchesEvents(container, editingMatch, lockLineup);
  }

  function refreshDraftPickerDom(container) {
    const picker = container.querySelector('#draft-squad-picker');
    const counter = container.querySelector('#draft-squad-counter');
    const helper = container.querySelector('#draft-squad-helper');
    const submitBtn = container.querySelector('#mt-submit-btn');
    if (!picker) return;

    const selectable = getSelectablePlayers();
    picker.innerHTML = buildDraftPickerItemsHtml(selectable);

    if (counter) {
      counter.innerHTML = buildSquadCountersHtml(selectable.length);
    }
    if (helper) {
      helper.innerHTML = buildSquadHelperHtml();
    }
    const submitLiveBtn = container.querySelector('#mt-submit-live-btn');
    if (submitBtn) {
      submitBtn.disabled = draftStarters.length !== 5;
    }
    if (submitLiveBtn) {
      submitLiveBtn.disabled = draftStarters.length !== 5;
    }
    bindDraftPickerClicks(container);
  }

  function bindDraftPickerClicks(container) {
    const { showToast } = global.FutsalUIKit;

    container.querySelectorAll('[data-pick-player][data-pick-role]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.pickPlayer;
        const targetRole = btn.dataset.pickRole;
        const sIdx = draftStarters.indexOf(id);
        const bIdx = draftBench.indexOf(id);
        draftLineupTouched = true;

        if (targetRole === 'starter') {
          if (sIdx >= 0) return;
          if (draftStarters.length >= 5) {
            showToast('Ya hay 5 titulares. Pasa uno a Banquillo o No convocado primero.');
            return;
          }
          if (bIdx >= 0) draftBench.splice(bIdx, 1);

          const player = global.FutsalState.getPlayerById(id);
          const currentFirst = draftStarters[0] ? global.FutsalState.getPlayerById(draftStarters[0]) : null;
          if (!draftManualGk && player && player.position === 'Portero' && (!currentFirst || currentFirst.position !== 'Portero')) {
            draftStarters.unshift(id);
          } else {
            draftStarters.push(id);
          }
        } else if (targetRole === 'bench') {
          if (bIdx >= 0) return;
          if (sIdx >= 0) draftStarters.splice(sIdx, 1);
          draftBench.push(id);
        } else {
          if (sIdx >= 0) draftStarters.splice(sIdx, 1);
          if (bIdx >= 0) draftBench.splice(bIdx, 1);
        }

        normalizeDraftGoalkeeper();
        refreshDraftPickerDom(container);
      });
    });

    container.querySelectorAll('[data-pick-gk]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = btn.dataset.pickGk;
        const sIdx = draftStarters.indexOf(id);
        if (sIdx > 0) {
          draftLineupTouched = true;
          draftManualGk = true;
          draftStarters.splice(sIdx, 1);
          draftStarters.unshift(id);
          refreshDraftPickerDom(container);
          const p = global.FutsalState.getPlayerById(id);
          if (p) showToast(`🧤 ${p.number} ${p.name} fijado como portero inicial`);
        }
      });
    });
  }

  function bindMatchesEvents(container, editingMatch, lockLineup) {
    const { renderKitSVG, showToast } = global.FutsalUIKit;
    const oppShirtInput = container.querySelector('#mt-opp-shirt');
    const oppShortsInput = container.querySelector('#mt-opp-shorts');
    const oppPreview = container.querySelector('#opp-kit-preview');
    const oppVsName = container.querySelector('#opp-vs-name');

    const titleInput = container.querySelector('#mt-title');
    const titleCustomInput = container.querySelector('#mt-title-custom');
    const dateInput = container.querySelector('#mt-date');
    const oppInput = container.querySelector('#mt-opponent');
    const oppShortInput = container.querySelector('#mt-opp-short');
    const halfMinInput = container.querySelector('#mt-half-min');
    const notesInput = container.querySelector('#mt-notes');

    function syncHalfPresetChips(val) {
      container.querySelectorAll('[data-half-preset]').forEach((chip) => {
        chip.classList.toggle('active', Number(chip.dataset.halfPreset) === Number(val));
      });
    }

    function updateOppVsLabel() {
      const curName = container.querySelector('#opp-vs-name');
      if (!curName) return;
      const full = oppInput ? oppInput.value.trim() : '';
      const short = oppShortInput ? oppShortInput.value.trim() : '';
      curName.textContent = full || short || 'Equipo Rival';
    }

    if (titleInput) {
      titleInput.addEventListener('change', () => {
        if (titleInput.value === '__custom__') {
          if (titleCustomInput) {
            titleCustomInput.style.display = '';
            titleCustomInput.focus();
            draftTitle = titleCustomInput.value.trim();
          }
        } else {
          if (titleCustomInput) titleCustomInput.style.display = 'none';
          draftTitle = titleInput.value;
        }
      });
    }
    if (titleCustomInput) {
      titleCustomInput.addEventListener('input', () => {
        draftTitle = titleCustomInput.value;
      });
    }
    if (dateInput) {
      dateInput.addEventListener('input', () => {
        draftDateTouched = true;
        draftDate = dateInput.value;
      });
      dateInput.addEventListener('click', () => {
        if (typeof dateInput.showPicker === 'function') {
          try {
            dateInput.showPicker();
          } catch (_) {}
        }
      });
    }
    if (oppInput) {
      oppInput.addEventListener('input', () => {
        draftOpponent = oppInput.value;
        if (!draftShortTouched && oppShortInput) {
          const autoShort =
            global.FutsalUIKit && typeof global.FutsalUIKit.getTeamAcronym === 'function'
              ? global.FutsalUIKit.getTeamAcronym(oppInput.value)
              : '';
          draftOpponentShort = autoShort;
          oppShortInput.value = autoShort;
        }
        updateOppVsLabel();
      });
    }
    if (oppShortInput) {
      oppShortInput.addEventListener('input', () => {
        draftOpponentShort = oppShortInput.value;
        draftShortTouched = oppShortInput.value.trim().length > 0;
        updateOppVsLabel();
      });
    }
    if (notesInput) notesInput.addEventListener('input', () => { draftNotes = notesInput.value; });
    if (halfMinInput) {
      halfMinInput.addEventListener('input', () => {
        draftHalfMinutes = Number(halfMinInput.value) || 25;
        syncHalfPresetChips(halfMinInput.value);
      });
    }

    container.querySelectorAll('[data-half-preset]').forEach((chip) => {
      chip.addEventListener('click', () => {
        const mins = Number(chip.dataset.halfPreset) || 25;
        draftHalfMinutes = mins;
        if (halfMinInput) halfMinInput.value = String(mins);
        syncHalfPresetChips(mins);
      });
    });

    function updateOppPreview() {
      draftOpponentShirt = oppShirtInput.value;
      draftOpponentShorts = oppShortsInput.value;
      const curPreview = container.querySelector('#opp-kit-preview');
      if (curPreview) {
        curPreview.innerHTML = renderKitSVG(draftOpponentShirt, draftOpponentShorts);
      }
    }

    if (oppShirtInput) {
      oppShirtInput.addEventListener('input', () => {
        const pal = oppShirtInput.closest('.color-palette');
        if (pal) pal.querySelectorAll('.color-swatch').forEach((s) => s.classList.remove('active'));
        updateOppPreview();
      });
    }
    if (oppShortsInput) {
      oppShortsInput.addEventListener('input', () => {
        const pal = oppShortsInput.closest('.color-palette');
        if (pal) pal.querySelectorAll('.color-swatch').forEach((s) => s.classList.remove('active'));
        updateOppPreview();
      });
    }

    container.querySelectorAll('.color-palette .color-swatch').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.closest('.color-palette').dataset.oppTarget;
        const hex = btn.dataset.color;
        if (target === 'shirt') oppShirtInput.value = hex;
        if (target === 'shorts') oppShortsInput.value = hex;
        btn
          .closest('.color-palette')
          .querySelectorAll('.color-swatch')
          .forEach((s) => s.classList.remove('active'));
        btn.classList.add('active');
        updateOppPreview();
      });
    });

    const openNewBtn = container.querySelector('#btn-open-new-match');
    if (openNewBtn) {
      openNewBtn.addEventListener('click', () => {
        resetDraftForm();
        isFormOpen = true;
        renderMatchesView();
        container.scrollTop = 0;
      });
    }

    const backBtn = container.querySelector('#btn-back-to-matches');
    if (backBtn) {
      backBtn.addEventListener('click', () => {
        resetDraftForm();
        isFormOpen = false;
        renderMatchesView();
        container.scrollTop = 0;
      });
    }

    bindDraftPickerClicks(container);

    const copyLastBtn = container.querySelector('#btn-draft-copy-last');
    if (copyLastBtn) {
      copyLastBtn.addEventListener('click', () => {
        const prevMatch = global.FutsalState.state.matches.find(
          (item) => item.id !== editingMatchId && item.squad && Array.isArray(item.squad.starters) && item.squad.starters.length > 0
        );
        if (!prevMatch) {
          showToast('No hay ningún partido anterior para copiar');
          return;
        }
        const selectableIds = new Set(getSelectablePlayers().map((p) => p.id));
        draftStarters = (prevMatch.squad.starters || []).filter((id) => selectableIds.has(id)).slice(0, 5);
        draftBench = (prevMatch.squad.bench || []).filter((id) => selectableIds.has(id) && !draftStarters.includes(id));
        draftLineupTouched = true;
        draftManualGk = Boolean(
          draftStarters[0] &&
          (() => {
            const first = global.FutsalState.getPlayerById(draftStarters[0]);
            const hasNat = draftStarters.some((id) => {
              const p = global.FutsalState.getPlayerById(id);
              return p && p.position === 'Portero';
            });
            return hasNat && (!first || first.position !== 'Portero');
          })()
        );
        refreshDraftPickerDom(container);
        showToast(`Convocatoria copiada de ${prevMatch.title}`);
      });
    }

    const autoDraftBtn = container.querySelector('#btn-draft-auto');
    if (autoDraftBtn) {
      autoDraftBtn.addEventListener('click', () => {
        draftLineupTouched = true;
        draftManualGk = false;
        applyAutoLineup();
        refreshDraftPickerDom(container);
        showToast('Alineación inicial automática aplicada');
      });
    }

    const allBenchBtn = container.querySelector('#btn-draft-all-bench');
    if (allBenchBtn) {
      allBenchBtn.addEventListener('click', () => {
        draftLineupTouched = true;
        draftManualGk = false;
        draftStarters = [];
        draftBench = getSelectablePlayers().map((p) => p.id);
        refreshDraftPickerDom(container);
      });
    }

    const clearDraftBtn = container.querySelector('#btn-draft-clear');
    if (clearDraftBtn) {
      clearDraftBtn.addEventListener('click', () => {
        draftLineupTouched = true;
        draftManualGk = false;
        draftStarters = [];
        draftBench = [];
        refreshDraftPickerDom(container);
      });
    }

    container.querySelectorAll('[data-venue-choice]').forEach((btn) => {
      btn.addEventListener('click', () => {
        draftVenue = btn.dataset.venueChoice === 'away' ? 'away' : 'home';
        container.querySelectorAll('[data-venue-choice]').forEach((b) => {
          b.classList.toggle('active', b.dataset.venueChoice === draftVenue);
        });
        const banner = container.querySelector('#vs-kit-banner');
        if (banner) {
          const oppDisplayName =
            (oppInput && oppInput.value.trim()) ||
            (oppShortInput && oppShortInput.value.trim()) ||
            'Equipo Rival';
          banner.innerHTML = renderVsBannerInnerHtml(global.FutsalState.state.settings, oppDisplayName);
        }
      });
    });

    container.querySelectorAll('[data-passes-choice]').forEach((btn) => {
      btn.addEventListener('click', () => {
        draftTrackPasses = btn.dataset.passesChoice === 'true';
        container.querySelectorAll('[data-passes-choice]').forEach((b) => {
          b.classList.toggle('active', (b.dataset.passesChoice === 'true') === draftTrackPasses);
        });
      });
    });

    const form = container.querySelector('#new-match-form');
    if (form) {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!lockLineup && draftStarters.length !== 5) {
          showToast('Selecciona exactamente 5 titulares');
          return;
        }
        const rawTitle =
          titleInput.value === '__custom__'
            ? (titleCustomInput ? titleCustomInput.value.trim() : '')
            : titleInput.value.trim();
        const title = rawTitle || 'Partido';
        const date = dateInput.value;
        const venue = draftVenue === 'away' ? 'away' : 'home';
        const trackPasses = Boolean(draftTrackPasses);
        const opponentName = oppInput.value.trim() || 'Rival';
        const opponentShortName = oppShortInput.value.trim();
        const notes = notesInput ? notesInput.value.trim() : draftNotes.trim();
        const halfMinutes = Math.max(5, Math.min(60, Number(halfMinInput.value) || 25));

        const submitter = e.submitter || null;
        const goLive = Boolean(submitter && submitter.dataset && submitter.dataset.goLive === '1');
        if (editingMatch) {
          const updates = {
            title,
            date,
            venue,
            trackPasses,
            opponentName,
            opponentShortName,
            notes,
            opponentColor: oppShirtInput.value,
            opponentShortsColor: oppShortsInput.value
          };
          if (!lockLineup) {
            updates.halfMinutes = halfMinutes;
            updates.starters = draftStarters;
            updates.bench = draftBench;
            updates.manualGoalkeeper = draftManualGk;
          }
          const editedId = editingMatch.id;
          await global.FutsalState.updateMatchInfo(editedId, updates);
          resetDraftForm();
          isFormOpen = false;
          if (goLive) {
            global.FutsalState.setActiveMatch(editedId);
            global.FutsalState.setView('live');
            return;
          }
          showToast('Partido actualizado');
          renderMatchesView();
          container.scrollTop = 0;
        } else {
          const created = await global.FutsalState.createMatch({
            title,
            date,
            venue,
            trackPasses,
            opponentName,
            opponentShortName,
            notes,
            halfMinutes,
            opponentColor: oppShirtInput.value,
            opponentShortsColor: oppShortsInput.value,
            starters: draftStarters,
            bench: draftBench,
            manualGoalkeeper: draftManualGk
          });
          resetDraftForm();
          isFormOpen = false;
          if (goLive && created) {
            global.FutsalState.setActiveMatch(created.id);
            global.FutsalState.setView('live');
            return;
          }
          showToast('Partido guardado en la lista');
          renderMatchesView();
          container.scrollTop = 0;
        }
      });
    }

    container.querySelectorAll('[data-open-match]').forEach((btn) => {
      btn.addEventListener('click', () => {
        global.FutsalState.setActiveMatch(btn.dataset.openMatch);
        global.FutsalState.setView('live');
      });
    });

    container.querySelectorAll('[data-edit-match]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const m = global.FutsalState.state.matches.find((item) => item.id === btn.dataset.editMatch);
        if (!m) return;
        editingMatchId = m.id;
        draftTitle = m.title || '';
        draftDate = m.date || '';
        draftVenue = m.venue === 'away' ? 'away' : 'home';
        draftTrackPasses = global.FutsalState.isTrackPassesEnabled(m);
        draftOpponent = m.opponentName || '';
        draftOpponentShort = m.opponentShortName || '';
        draftNotes = m.notes || '';
        draftHalfMinutes =
          m.halfMinutes ||
          Math.round((((m.liveState && m.liveState.clock && m.liveState.clock.durationMs)) || global.FutsalTimer.HALF_DURATION_MS) / 60000);
        draftDateTouched = true;
        draftLineupTouched = true;
        draftShortTouched = Boolean(m.opponentShortName);
        draftOpponentShirt = m.opponentColor || '#DC2626';
        draftOpponentShorts = m.opponentShortsColor || '#111827';
        draftStarters = m.squad && m.squad.starters ? m.squad.starters.slice() : [];
        draftBench = m.squad && m.squad.bench ? m.squad.bench.slice() : [];
        draftManualGk = (() => {
          if (draftStarters.length < 2) return false;
          const first = global.FutsalState.getPlayerById(draftStarters[0]);
          const hasNat = draftStarters.some((id) => {
            const p = global.FutsalState.getPlayerById(id);
            return p && p.position === 'Portero';
          });
          return hasNat && (!first || first.position !== 'Portero');
        })();
        isFormOpen = true;
        renderMatchesView();
        container.scrollTop = 0;
      });
    });

    container.querySelectorAll('[data-match-notes]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const m = global.FutsalState.state.matches.find((item) => item.id === btn.dataset.matchNotes);
        if (!m) return;
        const { openModal, closeModal, escapeHtml } = global.FutsalUIKit;
        const isAway = global.FutsalState.isMatchAway(m);
        const existingNotes = String(m.notes || '');
        openModal(`
          <h3 class="modal-title">📝 Notas · ${escapeHtml(m.title)}</h3>
          <p class="modal-desc" style="margin-bottom:8px;">
            ${escapeHtml(m.opponentName)} (${isAway ? 'Visitante' : 'Local'}) · ${escapeHtml(formatShortDate(m.date))}
          </p>
          <div class="field" style="margin-bottom:12px;">
            <textarea id="modal-match-notes-input" class="modal-notes-textarea" rows="5" maxlength="800" placeholder="Apunta detalles del rival antes del partido o conclusiones al terminar...">${escapeHtml(existingNotes)}</textarea>
          </div>
          <div class="modal-actions">
            ${existingNotes.trim() ? '<button type="button" class="btn btn-danger-soft" id="btn-notes-clear" style="margin-right:auto;">Borrar nota</button>' : ''}
            <button type="button" class="btn" id="btn-notes-cancel">Cancelar</button>
            <button type="button" class="btn btn-primary" id="btn-notes-save">Guardar</button>
          </div>
        `);

        const ta = document.getElementById('modal-match-notes-input');
        if (ta) {
          ta.focus();
          ta.setSelectionRange(ta.value.length, ta.value.length);
        }
        const cancelBtn = document.getElementById('btn-notes-cancel');
        const saveBtn = document.getElementById('btn-notes-save');
        const clearBtn = document.getElementById('btn-notes-clear');

        if (cancelBtn) cancelBtn.addEventListener('click', closeModal);
        if (saveBtn) {
          saveBtn.addEventListener('click', async () => {
            const val = ta ? ta.value.trim() : '';
            await global.FutsalState.updateMatchInfo(m.id, { notes: val });
            closeModal();
            showToast(val ? 'Nota guardada' : 'Nota eliminada');
          });
        }
        if (clearBtn) {
          clearBtn.addEventListener('click', async () => {
            await global.FutsalState.updateMatchInfo(m.id, { notes: '' });
            closeModal();
            showToast('Nota eliminada');
          });
        }
      });
    });

    container.querySelectorAll('[data-stats-general]').forEach((btn) => {
      btn.addEventListener('click', () => {
        global.FutsalUIStats.openMatchStats(btn.dataset.statsGeneral, 'general', 'matches');
      });
    });

    container.querySelectorAll('[data-stats-players]').forEach((btn) => {
      btn.addEventListener('click', () => {
        global.FutsalUIStats.openMatchStats(btn.dataset.statsPlayers, 'players', 'matches');
      });
    });

    container.querySelectorAll('[data-edit-passes]').forEach((btn) => {
      btn.addEventListener('click', () => {
        passesMatchId = btn.dataset.editPasses;
        passesUndoStack = [];
        renderMatchesView();
        container.scrollTop = 0;
      });
    });

    container.querySelectorAll('[data-match-timeline]').forEach((btn) => {
      btn.addEventListener('click', () => {
        global.FutsalUITimeline.openMatchTimeline(btn.dataset.matchTimeline, 'matches');
      });
    });

    container.querySelectorAll('[data-download-match]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const m = global.FutsalState.state.matches.find((item) => item.id === btn.dataset.downloadMatch);
        if (!m) return;
        global.FutsalReport.openDownloadModal(m);
      });
    });

    container.querySelectorAll('[data-del-match]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.delMatch;
        const m = global.FutsalState.state.matches.find((item) => item.id === id);
        if (!m) return;
        const { escapeHtml, openConfirmModal } = global.FutsalUIKit;
        openConfirmModal({
          title: '¿Borrar partido?',
          message: `Vas a eliminar <strong>${escapeHtml(m.title)} · vs ${escapeHtml(m.opponentName)}</strong> (${escapeHtml(m.date)}).<br>Se perderán todos los eventos y estadísticas de este encuentro.`,
          confirmText: '🗑️ Sí, borrar',
          confirmClass: 'btn-danger',
          lockBackdrop: true,
          onConfirm: async () => {
            if (editingMatchId === id) resetDraftForm();
            await global.FutsalState.deleteMatch(id);
            showToast('Partido eliminado');
            renderMatchesView();
          }
        });
      });
    });
  }

  function getPassEditorPlayers(match) {
    const idSet = new Set();
    if (match.squad) {
      (match.squad.starters || []).forEach((id) => idSet.add(id));
      (match.squad.bench || []).forEach((id) => idSet.add(id));
    }
    const c = (match.liveState && match.liveState.counters) || {};
    Object.entries(c.passesOk || {}).forEach(([id, v]) => {
      if ((Number(v) || 0) > 0) idSet.add(id);
    });
    Object.entries(c.passesFail || {}).forEach(([id, v]) => {
      if ((Number(v) || 0) > 0) idSet.add(id);
    });

    return Array.from(idSet)
      .map((id) => {
        const p = global.FutsalState.getPlayerById(id);
        if (p) return p;
        return { id, number: '—', name: 'Jugador eliminado', position: '' };
      })
      .sort((a, b) => {
        const na = Number(a.number);
        const nb = Number(b.number);
        if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
        if (Number.isFinite(na) && !Number.isFinite(nb)) return -1;
        if (!Number.isFinite(na) && Number.isFinite(nb)) return 1;
        return String(a.name || '').localeCompare(String(b.name || ''), 'es');
      });
  }

  function formatPassPct(ok, fail) {
    const total = ok + fail;
    if (total <= 0) return '—';
    return `${Math.round((ok / total) * 100)}%`;
  }

  function computePassTotals(match) {
    const c = (match.liveState && match.liveState.counters) || {};
    const ok = Object.values(c.passesOk || {}).reduce((acc, v) => acc + (Number(v) || 0), 0);
    const fail = Object.values(c.passesFail || {}).reduce((acc, v) => acc + (Number(v) || 0), 0);
    return { ok, fail, total: ok + fail, pct: formatPassPct(ok, fail) };
  }

  function updatePassCardDom(container, match, playerId) {
    const c = (match.liveState && match.liveState.counters) || {};
    const ok = Number((c.passesOk && c.passesOk[playerId]) || 0);
    const fail = Number((c.passesFail && c.passesFail[playerId]) || 0);
    const card = container.querySelector(`.pass-player-card[data-player-card="${playerId}"]`);
    if (!card) return;

    const okCountEl = card.querySelector('[data-count-for="passesOk"]');
    const failCountEl = card.querySelector('[data-count-for="passesFail"]');
    const pctEl = card.querySelector('[data-player-pass-pct]');
    const okMinusBtn = card.querySelector('[data-pass-key="passesOk"][data-pass-delta="-1"]');
    const failMinusBtn = card.querySelector('[data-pass-key="passesFail"][data-pass-delta="-1"]');

    if (okCountEl) okCountEl.textContent = String(ok);
    if (failCountEl) failCountEl.textContent = String(fail);
    if (pctEl) pctEl.textContent = formatPassPct(ok, fail);
    if (okMinusBtn) okMinusBtn.disabled = ok <= 0;
    if (failMinusBtn) failMinusBtn.disabled = fail <= 0;
  }

  function updatePassesBannerDom(container, match) {
    const totals = computePassTotals(match);
    const okEl = container.querySelector('#passes-sum-ok');
    const failEl = container.querySelector('#passes-sum-fail');
    const pctEl = container.querySelector('#passes-sum-pct');
    const undoBtn = container.querySelector('#btn-passes-undo');
    const undoLabel = container.querySelector('#passes-undo-label');
    if (okEl) okEl.textContent = `${totals.ok} OK`;
    if (failEl) failEl.textContent = `${totals.fail} Fall.`;
    if (pctEl) pctEl.textContent = totals.total > 0 ? `${totals.pct} acierto` : 'Sin pases aún';
    if (undoBtn) {
      const empty = passesUndoStack.length === 0;
      undoBtn.disabled = empty;
      if (empty) {
        undoBtn.setAttribute('disabled', '');
      } else {
        undoBtn.removeAttribute('disabled');
      }
      const text = passesUndoStack.length ? `↶ Deshacer (${passesUndoStack.length})` : '↶ Deshacer';
      if (undoLabel) {
        undoLabel.textContent = text;
      } else {
        undoBtn.textContent = text;
      }
    }
  }

  function renderPassesEditorView(container, match) {
    const { escapeHtml } = global.FutsalUIKit;
    const { settings } = global.FutsalState.state;
    const players = getPassEditorPlayers(match);
    const c = (match.liveState && match.liveState.counters) || {};
    const totals = computePassTotals(match);
    const isAway = global.FutsalState.isMatchAway(match);
    const ourLabel = formatTeamStripLabel(settings.teamName);
    const oppLabel = formatTeamStripLabel(match.opponentName);
    const liveRef = match.liveState || {};
    const oppScoreVal = liveRef.opponentScore || 0;
    const teamScoreVal = liveRef.teamScore || 0;
    const matchupText = isAway
      ? `${oppLabel} ${oppScoreVal}:${teamScoreVal} ${ourLabel}`
      : `${ourLabel} ${teamScoreVal}:${oppScoreVal} ${oppLabel}`;

    container.innerHTML = `
      <div class="page-shell passes-editor-shell">
        <div class="card passes-hero-bar">
          <div class="passes-hero-top">
            <div class="passes-hero-title-wrap">
              <h2 class="passes-hero-title">🎯 Pases · ${escapeHtml(match.title)} <span class="passes-hero-score">(${escapeHtml(matchupText)})</span></h2>
              <div class="passes-hero-sub">Pulsa mientras ves el vídeo · se guarda automáticamente en cada toque</div>
            </div>
            <div class="passes-hero-actions">
              <button type="button" id="btn-passes-undo" class="btn btn-sm passes-undo-btn" ${passesUndoStack.length === 0 ? 'disabled' : ''}>
                <span id="passes-undo-label">${passesUndoStack.length ? `↶ Deshacer (${passesUndoStack.length})` : '↶ Deshacer'}</span>
              </button>
              <button type="button" id="btn-passes-save-top" class="btn btn-sm btn-success passes-save-btn" data-passes-save>💾 Guardar y volver</button>
            </div>
          </div>
          <div class="passes-totals-bar" id="passes-total-banner">
            <span class="passes-total-label">Total del partido:</span>
            <span class="passes-total-pill is-ok" id="passes-sum-ok">${totals.ok} OK</span>
            <span class="passes-total-pill is-fail" id="passes-sum-fail">${totals.fail} Fall.</span>
            <span class="passes-total-pill is-pct" id="passes-sum-pct">${totals.total > 0 ? `${totals.pct} acierto` : 'Sin pases aún'}</span>
          </div>
        </div>

        ${
          players.length === 0
            ? '<div class="card"><p class="empty-state-msg">Este partido no tiene jugadores convocados.</p></div>'
            : `<div class="passes-editor-grid">
                ${players
                  .map((p) => {
                    const ok = Number((c.passesOk && c.passesOk[p.id]) || 0);
                    const fail = Number((c.passesFail && c.passesFail[p.id]) || 0);
                    const pct = formatPassPct(ok, fail);
                    const isGk = String(p.position || '').toLowerCase().includes('portero');
                    return `
                      <div class="pass-player-card" data-player-card="${p.id}">
                        <div class="pass-card-head">
                          <span class="pass-card-num ${isGk ? 'is-gk' : ''}">${escapeHtml(p.number)}</span>
                          <div class="pass-card-info">
                            <span class="pass-card-name" title="${escapeHtml(p.name)}">${escapeHtml(p.name)}</span>
                            ${p.position ? `<span class="pass-card-pos">${escapeHtml(p.position)}</span>` : ''}
                          </div>
                          <span class="pass-card-pct" data-player-pass-pct title="Precisión de pase">${pct}</span>
                        </div>
                        <div class="pass-controls-stack">
                          <div class="pass-control-row is-ok">
                            <span class="pass-count-badge" data-count-for="passesOk" data-player-id="${p.id}" title="Toca para editar valor exacto">${ok}</span>
                            <button type="button" class="btn pass-step-minus" data-player-id="${p.id}" data-pass-key="passesOk" data-pass-delta="-1" title="Restar 1 pase acertado" aria-label="Restar 1 pase acertado a ${escapeHtml(p.name)}" ${ok <= 0 ? 'disabled' : ''}>−1</button>
                            <button type="button" class="btn pass-step-plus is-ok" data-player-id="${p.id}" data-pass-key="passesOk" data-pass-delta="1">+1 OK</button>
                            <button type="button" class="btn pass-step-five is-ok" data-player-id="${p.id}" data-pass-key="passesOk" data-pass-delta="5">+5</button>
                          </div>
                          <div class="pass-control-row is-fail">
                            <span class="pass-count-badge" data-count-for="passesFail" data-player-id="${p.id}" title="Toca para editar valor exacto">${fail}</span>
                            <button type="button" class="btn pass-step-minus" data-player-id="${p.id}" data-pass-key="passesFail" data-pass-delta="-1" title="Restar 1 pase fallado" aria-label="Restar 1 pase fallado a ${escapeHtml(p.name)}" ${fail <= 0 ? 'disabled' : ''}>−1</button>
                            <button type="button" class="btn pass-step-plus is-fail" data-player-id="${p.id}" data-pass-key="passesFail" data-pass-delta="1">+1 Fall.</button>
                            <button type="button" class="btn pass-step-five is-fail" data-player-id="${p.id}" data-pass-key="passesFail" data-pass-delta="5">+5</button>
                          </div>
                        </div>
                      </div>
                    `;
                  })
                  .join('')}
              </div>
              <div class="passes-footer-actions">
                <button type="button" id="btn-passes-save-bottom" class="btn btn-success passes-save-btn-lg" data-passes-save>💾 Guardar y volver</button>
              </div>`
        }
      </div>
    `;

    bindPassesEditorEvents(container, match);
  }

  function bindPassesEditorEvents(container, match) {
    const { vibrateTap, showToast } = global.FutsalUIKit;

    container.querySelectorAll('[data-passes-save]').forEach((saveBtn) => {
      saveBtn.addEventListener('click', () => {
        passesMatchId = null;
        passesUndoStack = [];
        global.FutsalState.notify('matches');
        container.scrollTop = 0;
        showToast('Pases guardados');
      });
    });

    const undoBtn = container.querySelector('#btn-passes-undo');
    if (undoBtn) {
      undoBtn.addEventListener('click', () => {
        const last = passesUndoStack.pop();
        if (!last) return;
        vibrateTap(10);
        global.FutsalState.adjustMatchCounter(match.id, last.key, last.playerId, -last.delta, { silent: true });
        updatePassCardDom(container, match, last.playerId);
        updatePassesBannerDom(container, match);
        showToast('Último pase deshecho');
      });
    }

    container.querySelectorAll('[data-pass-key]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const playerId = btn.dataset.playerId;
        const key = btn.dataset.passKey;
        const delta = Number(btn.dataset.passDelta || 0);
        if (!playerId || !key || !delta) return;

        const c = (match.liveState && match.liveState.counters) || {};
        const prev = Number((c[key] && c[key][playerId]) || 0);
        const next = global.FutsalState.adjustMatchCounter(match.id, key, playerId, delta, { silent: true });
        if (next === null || next === prev) return;

        vibrateTap(delta > 0 ? 15 : 8);
        passesUndoStack.push({ playerId, key, delta: next - prev });
        if (passesUndoStack.length > 60) passesUndoStack.shift();

        updatePassCardDom(container, match, playerId);
        updatePassesBannerDom(container, match);
      });
    });

    container.querySelectorAll('.pass-count-badge[data-count-for]').forEach((badge) => {
      badge.addEventListener('click', () => {
        const playerId = badge.dataset.playerId;
        const key = badge.dataset.countFor;
        if (!playerId || !key) return;
        const pl = global.FutsalState.getPlayerById(playerId);
        const c = (match.liveState && match.liveState.counters) || {};
        const prev = Number((c[key] && c[key][playerId]) || 0);
        const { openModal, closeModal, escapeHtml } = global.FutsalUIKit;
        const label = key === 'passesOk' ? 'Pases OK' : 'Pases fallados';
        openModal(`
          <h3 class="modal-title">${escapeHtml(label)} · ${pl ? `${pl.number} ${escapeHtml(pl.name)}` : 'Jugador'}</h3>
          <form id="pass-exact-form" class="form-grid" style="margin-top:8px;">
            <div class="field">
              <label for="pass-exact-val">Cantidad exacta</label>
              <input id="pass-exact-val" type="number" min="0" max="999" value="${prev}" required />
            </div>
            <div class="modal-actions">
              <button type="button" class="btn" id="btn-pass-exact-cancel">Cancelar</button>
              <button type="submit" class="btn btn-primary">Aplicar</button>
            </div>
          </form>
        `);
        const inp = document.getElementById('pass-exact-val');
        if (inp) {
          inp.focus();
          inp.select();
        }
        const cancelB = document.getElementById('btn-pass-exact-cancel');
        if (cancelB) cancelB.addEventListener('click', closeModal);
        const exactF = document.getElementById('pass-exact-form');
        if (exactF) {
          exactF.addEventListener('submit', (ev) => {
            ev.preventDefault();
            const targetVal = Math.max(0, Math.min(999, parseInt(inp ? inp.value : String(prev), 10) || 0));
            const diff = targetVal - prev;
            if (diff !== 0) {
              const next = global.FutsalState.adjustMatchCounter(match.id, key, playerId, diff, { silent: true });
              if (next !== null && next !== prev) {
                passesUndoStack.push({ playerId, key, delta: next - prev });
                if (passesUndoStack.length > 60) passesUndoStack.shift();
                updatePassCardDom(container, match, playerId);
                updatePassesBannerDom(container, match);
              }
            }
            closeModal();
          });
        }
      });
    });
  }

  global.FutsalUIMatches = {
    renderMatchesView,
    openListView
  };
})(window);

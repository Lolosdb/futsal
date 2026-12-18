(function (global) {
  'use strict';

  let lastNavContextKey = null;

  function syncMenuTriggerAria(isOpen) {
    const btn = document.getElementById('btn-live-menu');
    if (btn) {
      btn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    }
  }

  let navHistoryPushed = false;
  let ignoreNextNavPopstate = false;

  function closeLiveNav(fromPopstate) {
    const shell = document.querySelector('.app-shell');
    const wasOpen = shell ? shell.classList.contains('nav-open') : false;
    if (shell) {
      shell.classList.remove('nav-open');
    }
    syncMenuTriggerAria(false);
    if (!fromPopstate && wasOpen && navHistoryPushed) {
      navHistoryPushed = false;
      try {
        if (history.state && history.state.futsalOverlay === 'nav') {
          ignoreNextNavPopstate = true;
          history.back();
        }
      } catch (_err) {
        ignoreNextNavPopstate = false;
      }
    } else if (fromPopstate) {
      navHistoryPushed = false;
    }
  }

  function openLiveNav() {
    const shell = document.querySelector('.app-shell');
    if (!shell || !shell.classList.contains('live-immersive')) return;
    const wasOpen = shell.classList.contains('nav-open');
    shell.classList.add('nav-open');
    syncMenuTriggerAria(true);
    if (!wasOpen && !navHistoryPushed && typeof pushOverlayHistoryState === 'function') {
      navHistoryPushed = true;
      pushOverlayHistoryState('nav');
    }
  }

  function toggleLiveNav() {
    const shell = document.querySelector('.app-shell');
    if (!shell || !shell.classList.contains('live-immersive')) return;
    const willOpen = !shell.classList.contains('nav-open');
    if (willOpen) {
      openLiveNav();
    } else {
      closeLiveNav(false);
    }
  }

  let pushOverlayHistoryState = null;

  function syncLivePassesToggle() {
    const activeView = global.FutsalState.state.activeView;
    const activeMatch = global.FutsalState.getActiveMatch();
    const showLiveShortcuts = activeView === 'live' && Boolean(activeMatch);
    ['btn-live-summary', 'btn-live-timeline'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.classList.toggle('is-visible', showLiveShortcuts);
    });
    const btn = document.getElementById('btn-live-passes-toggle');
    if (!btn) return;
    const canToggle = showLiveShortcuts && activeMatch.status !== 'finished';
    btn.classList.toggle('is-visible', canToggle);
    if (!canToggle) return;
    const enabled = global.FutsalState.isTrackPassesEnabled(activeMatch);
    btn.classList.toggle('is-on', enabled);
    btn.textContent = enabled ? 'Pases: ON' : 'Pases: OFF';
    btn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
    btn.title = enabled
      ? 'Desactivar registro de pases (vista 2x3 simplificada)'
      : 'Activar registro de pases (añadir Pase Acertado / Fallado)';
  }

  function syncLiveNavMode() {
    const shell = document.querySelector('.app-shell');
    if (!shell) return;
    const activeView = global.FutsalState.state.activeView;
    const activeMatch = global.FutsalState.getActiveMatch();
    const shouldHideTopNav = activeView === 'live' && Boolean(activeMatch);
    const contextKey = `${activeView}|${activeMatch ? activeMatch.id : ''}`;

    shell.classList.toggle('live-immersive', shouldHideTopNav);
    shell.classList.toggle('home-standalone', activeView === 'home');
    document.body.classList.toggle('is-live-view', activeView === 'live');

    if (!shouldHideTopNav || contextKey !== lastNavContextKey) {
      shell.classList.remove('nav-open');
      syncMenuTriggerAria(false);
    } else {
      syncMenuTriggerAria(shell.classList.contains('nav-open'));
    }

    syncLivePassesToggle();
    lastNavContextKey = contextKey;
  }

  function updateHeaderBrand() {
    const { settings } = global.FutsalState.state;
    const kitEl = document.getElementById('nav-team-kit');
    const nameEl = document.getElementById('nav-team-name');
    if (kitEl) {
      kitEl.innerHTML = global.FutsalUIKit.renderKitSVG(settings.shirtColor, settings.shortsColor);
    }
    if (nameEl) {
      nameEl.textContent = settings.teamName || 'Nuestro Equipo';
    }
  }

  function getHomeIconSvg(kind) {
    const attrs = 'viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
    if (kind === 'live') {
      return `<svg ${attrs}><polygon points="6 3 20 12 6 21 6 3"></polygon></svg>`;
    }
    if (kind === 'matches') {
      return `<svg ${attrs}><rect x="3" y="4" width="18" height="18" rx="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>`;
    }
    if (kind === 'squad') {
      return `<svg ${attrs}><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle><path d="M23 21v-2a4 4 0 0 0-3-3.87"></path><path d="M16 3.13a4 4 0 0 1 0 7.75"></path></svg>`;
    }
    if (kind === 'stats') {
      return `<svg ${attrs}><line x1="18" y1="20" x2="18" y2="10"></line><line x1="12" y1="20" x2="12" y2="4"></line><line x1="6" y1="20" x2="6" y2="14"></line></svg>`;
    }
    if (kind === 'play-sm') {
      return '<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"></polygon></svg>';
    }
    if (kind === 'chevron') {
      return '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"></polyline></svg>';
    }
    return '';
  }

  function formatHomeDate(iso) {
    const parts = String(iso || '').split('-');
    if (parts.length === 3 && parts[0].length === 4) {
      return `${parts[2]}/${parts[1]}/${parts[0]}`;
    }
    return iso || '';
  }

  function navigateToView(viewName) {
    closeLiveNav();
    if (
      viewName === 'stats' &&
      global.FutsalUIStats &&
      typeof global.FutsalUIStats.resetNavigationState === 'function'
    ) {
      global.FutsalUIStats.resetNavigationState();
    }
    if (
      viewName === 'matches' &&
      global.FutsalUIMatches &&
      typeof global.FutsalUIMatches.openListView === 'function'
    ) {
      global.FutsalUIMatches.openListView();
    }
    if (
      viewName === 'squad' &&
      global.FutsalUISquad &&
      typeof global.FutsalUISquad.openListView === 'function'
    ) {
      global.FutsalUISquad.openListView();
    }
    global.FutsalState.setView(viewName);
  }

  function renderHomeView() {
    const container = document.getElementById('view-home');
    if (!container || !container.classList.contains('active')) return;

    const { state, getActiveMatch, getPlayerStatus, isMatchAway } = global.FutsalState;
    const { escapeHtml, renderKitSVG } = global.FutsalUIKit;
    const { settings, players, matches } = state;

    const activePlayers = players.filter((p) => getPlayerStatus(p) === 'active').length;
    const shortTag = (settings.teamShortName || '').trim();
    const dataset =
      global.FutsalUIStats && typeof global.FutsalUIStats.buildStatsDataset === 'function'
        ? global.FutsalUIStats.buildStatsDataset(matches, { includeBaseline: true })
        : { team: { matches: 0, wins: 0, draws: 0, losses: 0, goalsFor: 0, goalsAgainst: 0 } };
    const st = dataset.team;

    const currentActive = getActiveMatch();
    const liveInProgress = matches.find((m) => m.status === 'half1' || m.status === 'halftime' || m.status === 'half2');
    const nextPreMatch = matches.find((m) => m.status === 'pre');
    const featuredMatch =
      (currentActive && currentActive.status !== 'finished' ? currentActive : null) ||
      liveInProgress ||
      nextPreMatch ||
      currentActive ||
      matches[0] ||
      null;

    let spotlightHtml = '';
    if (featuredMatch) {
      const m = featuredMatch;
      const isAway = isMatchAway(m);
      const live = m.liveState || {};
      const gf = live.teamScore || 0;
      const ga = live.opponentScore || 0;
      const isLiveNow = m.status === 'half1' || m.status === 'halftime' || m.status === 'half2';
      const isPre = m.status === 'pre';
      const isFin = m.status === 'finished';
      const phaseLabel =
        m.status === 'half1'
          ? 'En curso · 1.ª Parte'
          : m.status === 'halftime'
          ? 'Descanso'
          : m.status === 'half2'
          ? 'En curso · 2.ª Parte'
          : isPre
          ? 'Próximo partido'
          : 'Último partido';
      const badgeCls = isLiveNow ? 'is-live' : isPre ? 'is-pre' : 'is-fin';

      const leftSide = isAway
        ? { name: m.opponentName || 'Rival', shirt: m.opponentColor, shorts: m.opponentShortsColor || '#111827', score: ga, isClub: false }
        : { name: settings.teamName || 'Nuestro Equipo', shirt: settings.shirtColor, shorts: settings.shortsColor, score: gf, isClub: true };
      const rightSide = isAway
        ? { name: settings.teamName || 'Nuestro Equipo', shirt: settings.shirtColor, shorts: settings.shortsColor, score: gf, isClub: true }
        : { name: m.opponentName || 'Rival', shirt: m.opponentColor, shorts: m.opponentShortsColor || '#111827', score: ga, isClub: false };

      const scoreCenterHtml = isPre
        ? '<span class="home-spot-vs">VS</span>'
        : `<span class="home-spot-score">${leftSide.score} : ${rightSide.score}</span>`;

      const actionHtml = isFin
        ? `<div class="home-spot-actions">
             <button type="button" class="btn btn-sm home-spot-sec" data-home-stats="${m.id}">Ver resumen</button>
             <button type="button" class="btn btn-sm btn-primary home-spot-cta" data-home-nav="matches">Ir a Partidos</button>
           </div>`
        : `<div class="home-spot-actions">
             <button type="button" class="btn btn-primary home-spot-cta" data-home-play="${m.id}">${getHomeIconSvg('play-sm')}<span>${isLiveNow ? 'Reanudar Directo' : 'Iniciar Directo'}</span></button>
           </div>`;

      spotlightHtml = `
        <div class="card home-spotlight-card ${badgeCls}">
          <div class="home-spot-left">
            <div class="home-spot-meta">
              <span class="home-spot-badge ${badgeCls}">${isLiveNow ? '<span class="home-live-dot" aria-hidden="true"></span>' : ''}${phaseLabel}</span>
              <span class="home-spot-info">${escapeHtml(m.title)} · ${isAway ? 'Visitante' : 'Local'}${m.date ? ` · ${formatHomeDate(m.date)}` : ''}</span>
            </div>
            <div class="home-spot-matchup">
              <span class="home-spot-team">
                <span class="home-spot-kit ${leftSide.isClub ? 'is-club-kit' : ''}">${renderKitSVG(leftSide.shirt, leftSide.shorts, 'kit-svg-sm')}</span>
                <span class="home-spot-name">${escapeHtml(leftSide.name)}</span>
              </span>
              ${scoreCenterHtml}
              <span class="home-spot-team is-right">
                <span class="home-spot-name">${escapeHtml(rightSide.name)}</span>
                <span class="home-spot-kit ${rightSide.isClub ? 'is-club-kit' : ''}">${renderKitSVG(rightSide.shirt, rightSide.shorts, 'kit-svg-sm')}</span>
              </span>
            </div>
          </div>
          ${actionHtml}
        </div>
      `;
    } else {
      spotlightHtml = `
        <div class="card home-spotlight-card is-empty">
          <div class="home-spot-left">
            <div class="home-spot-meta">
              <span class="home-spot-badge is-pre">Sin partidos</span>
              <span class="home-spot-info">Crea tu primera jornada para empezar a registrar estadísticas en vivo</span>
            </div>
          </div>
          <div class="home-spot-actions">
            <button type="button" class="btn btn-primary home-spot-cta" data-home-nav="matches">Ir a Partidos</button>
          </div>
        </div>
      `;
    }

    const livePillText = !currentActive
      ? 'Sin partido'
      : currentActive.status === 'finished'
      ? 'Finalizado'
      : currentActive.status === 'pre'
      ? 'Preparado'
      : 'En curso';
    const livePillCls =
      currentActive && currentActive.status !== 'finished' && currentActive.status !== 'pre' ? 'is-active' : '';

    container.innerHTML = `
      <header class="home-top-bar">
        <div class="home-top-inner">
          <div class="home-club-id">
            <span class="squad-hero-kit is-club-kit">
              ${renderKitSVG(settings.shirtColor, settings.shortsColor, 'kit-svg-lg')}
            </span>
            <div class="home-club-meta">
              <div class="home-club-kicker">Futsal Live · Menú Principal</div>
              <div class="home-club-title-row">
                <h2 class="home-club-name is-club-name">${escapeHtml(settings.teamName || 'Nuestro Equipo')}</h2>
                ${shortTag ? `<span class="squad-short-pill">${escapeHtml(shortTag)}</span>` : ''}
              </div>
              <div class="home-club-sub">${st.matches} ${st.matches === 1 ? 'partido disputado' : 'partidos disputados'} · ${activePlayers} ${activePlayers === 1 ? 'jugador disponible' : 'jugadores disponibles'}</div>
            </div>
          </div>

          <div class="home-hero-pills">
            <div class="home-hero-pill">
              <span class="home-hero-pill-lbl">Temporada</span>
              <strong class="home-hero-pill-val">
                <span class="is-win">${st.wins}V</span>
                <span class="b-sep">·</span>
                <span class="is-draw">${st.draws}E</span>
                <span class="b-sep">·</span>
                <span class="is-loss">${st.losses}D</span>
              </strong>
            </div>
            <div class="home-hero-pill">
              <span class="home-hero-pill-lbl">Goles F / C</span>
              <strong class="home-hero-pill-val">${st.goalsFor} / ${st.goalsAgainst}</strong>
            </div>
            <button type="button" id="btn-home-backup" class="home-backup-btn" title="Copias de seguridad, importar/exportar JSON y estado offline">
              <span id="home-offline-badge" class="home-offline-badge">${getOfflineIconSvg('pending')}</span>
              <span class="home-backup-txt">
                <span class="home-backup-lbl">Copias de</span>
                <strong class="home-backup-val">seguridad</strong>
              </span>
            </button>
          </div>
        </div>
      </header>

      <div class="home-body">
        <div class="home-hub">
          ${spotlightHtml}

          <div class="home-menu-grid">
            <button type="button" class="home-menu-card is-live" data-home-nav="live">
              <span class="home-menu-icon is-live">${getHomeIconSvg('live')}</span>
              <span class="home-menu-body">
                <span class="home-menu-top">
                  <span class="home-menu-title">Partido en Vivo</span>
                  <span class="home-menu-pill ${livePillCls}">${livePillText}</span>
                </span>
                <span class="home-menu-desc">Control de reloj, jugadores en pista, banquillo y acciones</span>
              </span>
              <span class="home-menu-chevron">${getHomeIconSvg('chevron')}</span>
            </button>

            <button type="button" class="home-menu-card is-matches" data-home-nav="matches">
              <span class="home-menu-icon is-matches">${getHomeIconSvg('matches')}</span>
              <span class="home-menu-body">
                <span class="home-menu-top">
                  <span class="home-menu-title">Partidos</span>
                  <span class="home-menu-pill">${matches.length}</span>
                </span>
                <span class="home-menu-desc">Crear jornadas, convocatoria, añadir pases e informes</span>
              </span>
              <span class="home-menu-chevron">${getHomeIconSvg('chevron')}</span>
            </button>

            <button type="button" class="home-menu-card is-squad" data-home-nav="squad">
              <span class="home-menu-icon is-squad">${getHomeIconSvg('squad')}</span>
              <span class="home-menu-body">
                <span class="home-menu-top">
                  <span class="home-menu-title">Equipo y Vestuario</span>
                  <span class="home-menu-pill">${players.length} jug.</span>
                </span>
                <span class="home-menu-desc">Plantilla, fichas individuales, notas y equipación</span>
              </span>
              <span class="home-menu-chevron">${getHomeIconSvg('chevron')}</span>
            </button>

            <button type="button" class="home-menu-card is-stats" data-home-nav="stats">
              <span class="home-menu-icon is-stats">${getHomeIconSvg('stats')}</span>
              <span class="home-menu-body">
                <span class="home-menu-top">
                  <span class="home-menu-title">Estadísticas</span>
                  <span class="home-menu-pill">${st.matches} PJ</span>
                </span>
                <span class="home-menu-desc">Balance de temporada, líderes y exportación PDF / Excel</span>
              </span>
              <span class="home-menu-chevron">${getHomeIconSvg('chevron')}</span>
            </button>
          </div>
        </div>
      </div>
    `;

    updateOfflineStatus();

    const homeBackupBtn = container.querySelector('#btn-home-backup');
    if (homeBackupBtn) {
      homeBackupBtn.addEventListener('click', openBackupModal);
    }

    container.querySelectorAll('[data-home-nav]').forEach((btn) => {
      btn.addEventListener('click', () => {
        navigateToView(btn.dataset.homeNav);
      });
    });

    container.querySelectorAll('[data-home-play]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mId = btn.dataset.homePlay;
        if (mId && global.FutsalState.setActiveMatch) {
          global.FutsalState.setActiveMatch(mId);
        }
        navigateToView('live');
      });
    });

    container.querySelectorAll('[data-home-stats]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mId = btn.dataset.homeStats;
        if (mId && global.FutsalUIStats && typeof global.FutsalUIStats.openMatchStats === 'function') {
          global.FutsalUIStats.openMatchStats(mId, 'all', 'home');
        }
      });
    });
  }

  function renderCurrentView(reason) {
    const activeView = global.FutsalState.state.activeView;
    const isFastLiveReason =
      reason === 'clock' ||
      reason === 'live' ||
      reason === 'possession' ||
      reason === 'pin_select' ||
      reason === 'sub_select' ||
      reason === 'event_light' ||
      reason === 'halftime_timer';
    if (activeView === 'live' && isFastLiveReason) {
      const livePanel = document.getElementById('view-live');
      if (livePanel && livePanel.classList.contains('active')) {
        global.FutsalUILive.renderLiveView(reason);
        return;
      }
    }

    const navHighlightView =
      activeView === 'timeline' &&
      global.FutsalUITimeline &&
      typeof global.FutsalUITimeline.getReturnView === 'function'
        ? global.FutsalUITimeline.getReturnView() || 'matches'
        : activeView;

    document.querySelectorAll('.nav-tab').forEach((tab) => {
      tab.classList.toggle('active', tab.dataset.view === navHighlightView);
    });

    document.querySelectorAll('.view-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.id === 'view-' + activeView);
    });

    updateHeaderBrand();
    syncLiveNavMode();

    if (activeView === 'home') renderHomeView();
    if (activeView === 'live') {
      global.FutsalUILive.renderLiveView(reason);
      syncMenuTriggerAria(
        Boolean(document.querySelector('.app-shell.live-immersive.nav-open'))
      );
    } else if (global.FutsalUILive && typeof global.FutsalUILive.syncWakeLock === 'function') {
      global.FutsalUILive.syncWakeLock();
    }
    if (activeView === 'matches') global.FutsalUIMatches.renderMatchesView();
    if (activeView === 'squad') global.FutsalUISquad.renderSquadView();
    if (activeView === 'timeline') global.FutsalUITimeline.renderTimelineView();
    if (activeView === 'stats') global.FutsalUIStats.renderStatsView();
  }

  let swRegistration = null;

  async function getOfflineStatusInfo() {
    const canSW = 'serviceWorker' in navigator && window.isSecureContext;
    if (!canSW) {
      return {
        cls: 'unsupported',
        shortLabel: 'Solo online',
        detail:
          'Modo offline no disponible en esta dirección. Para que funcione sin internet en el pabellón, ábrela desde GitHub Pages (HTTPS) e instálala en la tablet.'
      };
    }

    let hasCachedApp = false;
    try {
      if ('caches' in window) {
        const hit = (await caches.match('./index.html')) || (await caches.match('./'));
        hasCachedApp = Boolean(hit);
      }
    } catch (_err) {
      hasCachedApp = false;
    }

    const reg = swRegistration || (await navigator.serviceWorker.getRegistration('./').catch(() => null));
    const hasActiveSW = Boolean((reg && reg.active) || navigator.serviceWorker.controller);

    if (hasCachedApp && hasActiveSW) {
      if (!navigator.onLine) {
        return {
          cls: 'offline',
          shortLabel: 'Offline activo',
          detail: 'Sin conexión a internet: la app está funcionando desde la caché local de este dispositivo.'
        };
      }
      return {
        cls: 'ready',
        shortLabel: 'Offline OK',
        detail: 'App guardada en caché local. Puedes ir al pabellón sin internet y abrirá sin problemas.'
      };
    }

    return {
      cls: 'pending',
      shortLabel: 'Cacheando...',
      detail: 'Preparando la caché sin conexión. Espera unos segundos con internet antes de cerrar.'
    };
  }

  function getOfflineIconSvg(cls) {
    if (cls === 'ready' || cls === 'offline') {
      // Nube con check (disponible sin internet)
      return `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.5 19H7a4 4 0 0 1-.4-7.98A5.5 5.5 0 0 1 17.2 9.5a3.5 3.5 0 0 1 .3 9.5Z"/><path d="m9.5 14 2 2 4-4"/></svg>`;
    }
    if (cls === 'pending') {
      // Reloj / preparando caché
      return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>`;
    }
    // Solo online / sin caché
    return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v5"/><circle cx="12" cy="16.5" r="0.8" fill="currentColor"/></svg>`;
  }

  async function updateOfflineStatus() {
    const info = await getOfflineStatusInfo();
    const label = `${info.shortLabel} · ${info.detail}`;
    const iconSvg = getOfflineIconSvg(info.cls);

    const pill = document.getElementById('offline-status-pill');
    if (pill) {
      pill.className = 'offline-pill ' + info.cls;
      pill.innerHTML = iconSvg;
      pill.title = label;
      pill.setAttribute('aria-label', info.shortLabel);
    }

    const homeBadge = document.getElementById('home-offline-badge');
    if (homeBadge) {
      homeBadge.className = 'home-offline-badge ' + info.cls;
      homeBadge.innerHTML = iconSvg;
      homeBadge.title = label;
    }
  }

  async function openBackupModal() {
    const { openModal, openConfirmModal, closeModal, showToast } = global.FutsalUIKit;
    const offlineInfo = await getOfflineStatusInfo();
    const statusCls =
      offlineInfo.cls === 'ready' || offlineInfo.cls === 'offline'
        ? 'is-success'
        : offlineInfo.cls === 'pending'
        ? 'is-warning'
        : 'is-danger';

    openModal(`
      <h3 class="modal-title">Copia de seguridad y Offline</h3>
      <div class="alert-banner ${statusCls}">
        <div>Estado offline: ${offlineInfo.shortLabel}</div>
        <div style="font-weight:600; margin-top:2px;">${offlineInfo.detail}</div>
      </div>
      <p class="modal-desc">
        Los partidos se guardan en la memoria interna (IndexedDB) de este dispositivo. Para pasar datos entre la tablet y el PC, exporta el archivo <code>.json</code> e impórtalo en el otro equipo.
      </p>
      <div class="modal-stack-actions">
        <button id="bk-export-json" class="btn btn-primary">Descargar copia completa (.json)</button>
        <label class="btn" style="cursor:pointer;">
          Importar copia (.json)
          <input id="bk-import-file" type="file" accept=".json,application/json" style="display:none;" />
        </label>
        ${
          swRegistration && navigator.onLine
            ? '<button id="bk-check-update" class="btn">Buscar actualización en caché</button>'
            : ''
        }
        <button id="bk-close" class="btn">Cerrar</button>
      </div>
    `);

    document.getElementById('bk-close').addEventListener('click', closeModal);
    const updBtn = document.getElementById('bk-check-update');
    if (updBtn) {
      updBtn.addEventListener('click', async () => {
        try {
          await swRegistration.update();
          await updateOfflineStatus();
          showToast('Caché comprobada');
        } catch (_err) {
          showToast('No se pudo comprobar actualización');
        }
      });
    }

    document.getElementById('bk-export-json').addEventListener('click', async () => {
      const payload = await global.FutsalDB.exportAll();
      global.FutsalExport.exportJSON(payload, `futsal_backup_${new Date().toISOString().slice(0, 10)}.json`);
      showToast('Copia JSON descargada');
    });

    document.getElementById('bk-import-file').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const data = JSON.parse(text);
        if (!data || data.app !== 'FutsalLive') {
          throw new Error('El archivo JSON no corresponde a una copia válida de FutsalLive.');
        }
        const playerCount = Array.isArray(data.players) ? data.players.length : 0;
        const matchCount = Array.isArray(data.matches) ? data.matches.length : 0;
        openConfirmModal({
          title: '¿Restaurar copia de seguridad?',
          message: `Se reemplazarán los datos actuales por "${file.name}" (${matchCount} partidos y ${playerCount} jugadores).`,
          confirmText: 'Sí, restaurar',
          confirmClass: 'btn-primary',
          lockBackdrop: true,
          onConfirm: async () => {
            try {
              await global.FutsalDB.importAll(data);
              localStorage.removeItem('futsal_active_match_id');
              localStorage.setItem('futsal_skip_sample_seed', '1');
              if (global.FutsalUIMatches && typeof global.FutsalUIMatches.openListView === 'function') {
                global.FutsalUIMatches.openListView();
              }
              if (global.FutsalUISquad && typeof global.FutsalUISquad.openListView === 'function') {
                global.FutsalUISquad.openListView();
              }
              await global.FutsalState.init({ skipSeed: true });
              showToast('Copia restaurada correctamente');
            } catch (importErr) {
              showToast('Error al importar JSON: ' + importErr.message);
            }
          }
        });
      } catch (err) {
        showToast('Error al importar JSON: ' + err.message);
      } finally {
        e.target.value = '';
      }
    });
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator && (location.protocol === 'http:' || location.protocol === 'https:')) {
      navigator.serviceWorker
        .register('./sw.js')
        .then((reg) => {
          swRegistration = reg;
          updateOfflineStatus();
          reg.addEventListener('updatefound', () => {
            const installing = reg.installing;
            if (!installing) return;
            installing.addEventListener('statechange', () => {
              if (installing.state === 'activated' || installing.state === 'installed') {
                updateOfflineStatus();
              }
            });
          });
        })
        .catch((err) => {
          console.warn('No se pudo registrar el Service Worker:', err);
          updateOfflineStatus();
        });

      navigator.serviceWorker.addEventListener('controllerchange', updateOfflineStatus);
    } else {
      updateOfflineStatus();
    }
  }

  document.addEventListener('DOMContentLoaded', async () => {
    const navBrand = document.getElementById('nav-brand');
    if (navBrand) {
      navBrand.addEventListener('click', () => navigateToView('home'));
      navBrand.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          navigateToView('home');
        }
      });
    }

    document.querySelectorAll('.nav-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        navigateToView(tab.dataset.view);
      });
    });

    const liveSummaryBtn = document.getElementById('btn-live-summary');
    if (liveSummaryBtn) {
      liveSummaryBtn.addEventListener('click', () => {
        const m = global.FutsalState.getActiveMatch();
        if (!m) return;
        closeLiveNav();
        if (global.FutsalUIStats && typeof global.FutsalUIStats.openMatchStats === 'function') {
          global.FutsalUIStats.openMatchStats(m.id, 'live');
        }
      });
    }

    const liveTimelineBtn = document.getElementById('btn-live-timeline');
    if (liveTimelineBtn) {
      liveTimelineBtn.addEventListener('click', () => {
        const m = global.FutsalState.getActiveMatch();
        if (!m) return;
        closeLiveNav();
        if (global.FutsalUITimeline && typeof global.FutsalUITimeline.openMatchTimeline === 'function') {
          global.FutsalUITimeline.openMatchTimeline(m.id, 'live');
        }
      });
    }

    const passesToggleBtn = document.getElementById('btn-live-passes-toggle');
    if (passesToggleBtn) {
      passesToggleBtn.addEventListener('click', async () => {
        const m = global.FutsalState.getActiveMatch();
        if (!m || m.status === 'finished') return;
        const nextEnabled = !global.FutsalState.isTrackPassesEnabled(m);
        await global.FutsalState.updateMatchInfo(m.id, { trackPasses: nextEnabled });
        closeLiveNav();
        global.FutsalUIKit.showToast(
          nextEnabled ? 'Modo Con pases activado' : 'Modo Sin pases activado (vista simplificada)'
        );
      });
    }

    const bkBtn = document.getElementById('btn-quick-backup');
    if (bkBtn) {
      bkBtn.addEventListener('click', () => {
        closeLiveNav();
        openBackupModal();
      });
    }
    const offlinePill = document.getElementById('offline-status-pill');
    if (offlinePill) {
      offlinePill.addEventListener('click', () => {
        closeLiveNav();
        openBackupModal();
      });
    }

    const navCloseBtn = document.getElementById('btn-nav-close');
    if (navCloseBtn) navCloseBtn.addEventListener('click', closeLiveNav);
    const navBackdrop = document.getElementById('live-nav-backdrop');
    if (navBackdrop) navBackdrop.addEventListener('click', closeLiveNav);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeLiveNav();
        const modalBd = document.getElementById('modal-backdrop');
        if (modalBd && modalBd.classList.contains('open') && modalBd.dataset.locked !== '1') {
          global.FutsalUIKit.closeModal();
        }
      }
    });

    window.addEventListener('online', updateOfflineStatus);
    window.addEventListener('offline', updateOfflineStatus);

    const backdrop = document.getElementById('modal-backdrop');
    if (backdrop) {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop && backdrop.dataset.locked !== '1') {
          exitModalOpen = false;
          global.FutsalUIKit.closeModal();
          armBackExitGuard(true);
        }
      });
    }

    global.FutsalState.subscribe((_state, reason) => {
      renderCurrentView(reason);
    });

    await global.FutsalState.init();
    registerServiceWorker();

    // Protección contra pulsaciones accidentales del botón/gesto Atrás en tablet y móvil
    // Nota: en Chrome/Android, history.pushState necesita activación por gesto de usuario para no ser saltado al pulsar Atrás
    let allowAppExit = false;
    let exitModalOpen = false;
    let guardDepth = 0;
    let guardArmedWithGesture = false;

    function armBackExitGuard(fromUserGesture) {
      try {
        if (!history.state || (!history.state.futsalGuard && !history.state.futsalOverlay)) {
          history.pushState({ futsalGuard: true }, '', location.href);
          guardDepth += 1;
          guardArmedWithGesture = Boolean(fromUserGesture);
        } else if (fromUserGesture && !guardArmedWithGesture) {
          history.pushState({ futsalGuard: true }, '', location.href);
          guardDepth += 1;
          guardArmedWithGesture = true;
        }
      } catch (_err) {
        // Ignorar en entornos sin History API
      }
    }

    pushOverlayHistoryState = (kind) => {
      try {
        armBackExitGuard(true);
        history.pushState({ futsalOverlay: kind || 'overlay' }, '', location.href);
        guardDepth += 1;
      } catch (_err) {
        // Ignorar
      }
    };

    function openExitConfirmModal() {
      if (exitModalOpen) return;
      exitModalOpen = true;
      const m = global.FutsalState.getActiveMatch();
      const isClockRunning = Boolean(m && m.liveState && m.liveState.clock && m.liveState.clock.running);
      global.FutsalUIKit.openModal(`
        <h3 class="modal-title">¿Salir de Futsal Live?</h3>
        <p class="modal-desc">
          ${
            isClockRunning
              ? '<strong>El reloj del partido está en marcha.</strong> Si sales ahora podrías interrumpir el seguimiento en directo.'
              : '¿Seguro que quieres salir de la aplicación? Todos tus datos guardados se mantendrán seguros en el dispositivo.'
          }
        </p>
        <div class="modal-actions">
          <button type="button" class="btn btn-danger-soft" id="btn-exit-confirm">Sí, salir</button>
          <button type="button" class="btn btn-primary" id="btn-exit-stay">Seguir en la app</button>
        </div>
      `, { lockBackdrop: true });

      const stayBtn = document.getElementById('btn-exit-stay');
      const confirmBtn = document.getElementById('btn-exit-confirm');

      if (stayBtn) {
        stayBtn.addEventListener('click', () => {
          exitModalOpen = false;
          global.FutsalUIKit.closeModal();
          armBackExitGuard(true);
        });
      }
      if (confirmBtn) {
        confirmBtn.addEventListener('click', () => {
          allowAppExit = true;
          exitModalOpen = false;
          global.FutsalUIKit.closeModal();
          const stepsBack = Math.max(1, guardDepth + 1);
          try {
            history.go(-stepsBack);
          } catch (_err) {
            history.back();
          }
        });
      }
    }

    armBackExitGuard(false);
    document.addEventListener(
      'pointerdown',
      () => {
        if (!allowAppExit) armBackExitGuard(true);
      },
      { passive: true }
    );

    window.addEventListener('popstate', () => {
      if (allowAppExit) return;
      if (guardDepth > 0) guardDepth -= 1;
      if (ignoreNextNavPopstate) {
        ignoreNextNavPopstate = false;
        return;
      }

      // 1. Si el menú desplegable está abierto, Atrás solo lo cierra (manteniendo el centinela previo intacto)
      const shell = document.querySelector('.app-shell');
      if (shell && shell.classList.contains('live-immersive') && shell.classList.contains('nav-open')) {
        closeLiveNav(true);
        return;
      }

      // 2. Si hay un modal abierto, Atrás lo cierra
      if (backdrop && backdrop.classList.contains('open')) {
        exitModalOpen = false;
        global.FutsalUIKit.closeModal();
        armBackExitGuard(false);
        return;
      }

      // 3. Si está abierto el overlay de Descanso, Atrás lo minimiza sin salir de la app
      const halftimeOverlay = document.getElementById('halftime-overlay');
      if (halftimeOverlay && halftimeOverlay.classList.contains('open')) {
        global.FutsalState.closeHalftimeOverlay(false);
        armBackExitGuard(false);
        return;
      }

      // 4. Si está abierto el selector rápido de jugadores en directo, Atrás lo cierra
      const pickerOverlay = document.getElementById('actions-picker-overlay');
      if (pickerOverlay && pickerOverlay.classList.contains('open')) {
        pickerOverlay.classList.remove('open');
        pickerOverlay.innerHTML = '';
        armBackExitGuard(false);
        return;
      }

      // 4. Si no hay nada abierto, frenar la salida y pedir confirmación
      guardArmedWithGesture = false;
      armBackExitGuard(false);
      openExitConfirmModal();
    });

    window.addEventListener('beforeunload', (e) => {
      if (allowAppExit) return;
      const m = global.FutsalState.getActiveMatch();
      const inProgress = Boolean(
        m &&
          ((m.liveState && m.liveState.clock && m.liveState.clock.running) ||
            m.status === 'half1' ||
            m.status === 'halftime' ||
            m.status === 'half2')
      );
      if (inProgress) {
        e.preventDefault();
        e.returnValue = '';
      }
    });
  });

  global.FutsalApp = {
    openLiveNav,
    closeLiveNav,
    toggleLiveNav,
    syncLiveNavMode
  };
})(window);

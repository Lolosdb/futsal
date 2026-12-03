(function (global) {
  'use strict';

  let lastNavContextKey = null;

  function syncMenuTriggerAria(isOpen) {
    const btn = document.getElementById('btn-live-menu');
    if (btn) {
      btn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    }
  }

  function closeLiveNav() {
    const shell = document.querySelector('.app-shell');
    if (shell) {
      shell.classList.remove('nav-open');
    }
    syncMenuTriggerAria(false);
  }

  function openLiveNav() {
    const shell = document.querySelector('.app-shell');
    if (!shell || !shell.classList.contains('live-immersive')) return;
    const wasOpen = shell.classList.contains('nav-open');
    shell.classList.add('nav-open');
    syncMenuTriggerAria(true);
    if (!wasOpen && typeof pushOverlayHistoryState === 'function') {
      pushOverlayHistoryState('nav');
    }
  }

  function toggleLiveNav() {
    const shell = document.querySelector('.app-shell');
    if (!shell || !shell.classList.contains('live-immersive')) return;
    const willOpen = !shell.classList.contains('nav-open');
    shell.classList.toggle('nav-open', willOpen);
    syncMenuTriggerAria(willOpen);
    if (willOpen && typeof pushOverlayHistoryState === 'function') {
      pushOverlayHistoryState('nav');
    }
  }

  let pushOverlayHistoryState = null;

  function syncLivePassesToggle() {
    const btn = document.getElementById('btn-live-passes-toggle');
    if (!btn) return;
    const activeView = global.FutsalState.state.activeView;
    const activeMatch = global.FutsalState.getActiveMatch();
    const canToggle = activeView === 'live' && Boolean(activeMatch) && activeMatch.status !== 'finished';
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

  function renderCurrentView(reason) {
    const activeView = global.FutsalState.state.activeView;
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
    const pill = document.getElementById('offline-status-pill');
    if (!pill) return;
    const info = await getOfflineStatusInfo();
    pill.className = 'offline-pill ' + info.cls;
    pill.innerHTML = getOfflineIconSvg(info.cls);
    const label = `${info.shortLabel} · ${info.detail}`;
    pill.title = label;
    pill.setAttribute('aria-label', info.shortLabel);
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
          onConfirm: async () => {
            try {
              await global.FutsalDB.importAll(data);
              localStorage.removeItem('futsal_active_match_id');
              if (global.FutsalUIMatches && typeof global.FutsalUIMatches.openListView === 'function') {
                global.FutsalUIMatches.openListView();
              }
              if (global.FutsalUISquad && typeof global.FutsalUISquad.openListView === 'function') {
                global.FutsalUISquad.openListView();
              }
              await global.FutsalState.init();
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
    document.querySelectorAll('.nav-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        closeLiveNav();
        if (
          tab.dataset.view === 'stats' &&
          global.FutsalUIStats &&
          typeof global.FutsalUIStats.resetNavigationState === 'function'
        ) {
          global.FutsalUIStats.resetNavigationState();
        }
        if (
          tab.dataset.view === 'matches' &&
          global.FutsalUIMatches &&
          typeof global.FutsalUIMatches.openListView === 'function'
        ) {
          global.FutsalUIMatches.openListView();
        }
        if (
          tab.dataset.view === 'squad' &&
          global.FutsalUISquad &&
          typeof global.FutsalUISquad.openListView === 'function'
        ) {
          global.FutsalUISquad.openListView();
        }
        global.FutsalState.setView(tab.dataset.view);
      });
    });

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
      if (e.key === 'Escape') closeLiveNav();
    });

    window.addEventListener('online', updateOfflineStatus);
    window.addEventListener('offline', updateOfflineStatus);

    // Cerrar modal tocando fuera del cuadro
    const backdrop = document.getElementById('modal-backdrop');
    if (backdrop) {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) global.FutsalUIKit.closeModal();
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
      `);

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

    if (backdrop) {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) {
          exitModalOpen = false;
          armBackExitGuard(true);
        }
      });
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

      // 1. Si el menú desplegable está abierto, Atrás solo lo cierra (manteniendo el centinela previo intacto)
      const shell = document.querySelector('.app-shell');
      if (shell && shell.classList.contains('live-immersive') && shell.classList.contains('nav-open')) {
        closeLiveNav();
        return;
      }

      // 2. Si hay un modal abierto, Atrás lo cierra
      if (backdrop && backdrop.classList.contains('open')) {
        exitModalOpen = false;
        global.FutsalUIKit.closeModal();
        armBackExitGuard(false);
        return;
      }

      // 3. Si está abierto el selector rápido de jugadores en directo, Atrás lo cierra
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

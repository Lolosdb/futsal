(function (global) {
  'use strict';

  const DEFAULT_HALFTIME_MS = 10 * 60 * 1000;

  const DEFAULT_SETTINGS = {
    id: 'main',
    teamName: 'Nuestro Equipo',
    teamShortName: '',
    shirtColor: '#2563EB',
    shortsColor: '#111827',
    defaultHalfMinutes: 25,
    seasonBaseline: {
      team: { wins: 0, draws: 0, losses: 0, goalsFor: 0, goalsAgainst: 0 },
      players: {}
    }
  };

  // Historial Deshacer en memoria para no inflar IndexedDB ni los backups JSON
  const undoStacksByMatch = {};
  const dbQueuesByMatch = {};

  const state = {
    settings: Object.assign({}, DEFAULT_SETTINGS),
    players: [],
    matches: [],
    activeMatchId: null,
    eventsByMatch: {}, // { [matchId]: Event[] }
    pinnedPlayerId: null,
    subEnteringId: null,
    multiSubMode: false,
    activeView: 'home',
    listeners: []
  };

  function uid(prefix) {
    return (
      prefix +
      '_' +
      Date.now().toString(36) +
      '_' +
      Math.random().toString(36).slice(2, 7)
    );
  }

  function clone(obj) {
    if (typeof structuredClone === 'function') {
      return structuredClone(obj);
    }
    return JSON.parse(JSON.stringify(obj));
  }

  function queueMatchDbTask(matchId, taskFn) {
    if (!matchId) return Promise.resolve().then(taskFn);
    const prev = dbQueuesByMatch[matchId] || Promise.resolve();
    const next = prev.catch(() => {}).then(taskFn);
    dbQueuesByMatch[matchId] = next;
    return next;
  }

  function subscribe(fn) {
    state.listeners.push(fn);
  }

  function notify(reason) {
    state.listeners.forEach((fn) => {
      try {
        fn(state, reason);
      } catch (err) {
        console.error('Listener error:', err);
      }
    });
  }

  function getActiveMatch() {
    if (!state.activeMatchId) return null;
    return state.matches.find((m) => m.id === state.activeMatchId) || null;
  }

  function getMatchEvents(matchId) {
    return state.eventsByMatch[matchId] || [];
  }

  function createEmptyCounters() {
    return {
      passesOk: {},
      passesFail: {},
      turnovers: {}
    };
  }

  function createInitialLiveState(starters, bench, durationMinutes) {
    const playerTimes = {};
    starters.concat(bench).forEach((id) => {
      playerTimes[id] = { stintMs: 0, totalMs: 0 };
    });
    const mins = Number(durationMinutes) > 0 ? Number(durationMinutes) : (Number(state.settings.defaultHalfMinutes) || 25);
    const durationMs = mins * 60 * 1000;
    return {
      onCourtIds: starters.slice(0, 5),
      benchIds: bench.slice(),
      currentGoalkeeperId: starters[0] || null,
      clock: {
        half: 1,
        durationMs,
        remainingMs: durationMs,
        running: false,
        lastStartedAt: null
      },
      teamScore: 0,
      opponentScore: 0,
      teamFouls: { half1: 0, half2: 0 },
      opponentFouls: { half1: 0, half2: 0 },
      timeouts: { teamH1: false, teamH2: false, oppH1: false, oppH2: false },
      penalties: [],
      halftimeTimer: {
        open: false,
        durationMs: DEFAULT_HALFTIME_MS,
        remainingMs: DEFAULT_HALFTIME_MS,
        running: false,
        startedAt: null
      },
      counters: createEmptyCounters(),
      playerTimes,
      possession: {
        activeOwner: null,
        usH1Ms: 0,
        oppH1Ms: 0,
        usH2Ms: 0,
        oppH2Ms: 0
      }
    };
  }

  function ensureHalftimeTimer(live) {
    if (!live.halftimeTimer) {
      live.halftimeTimer = {
        open: false,
        durationMs: DEFAULT_HALFTIME_MS,
        remainingMs: DEFAULT_HALFTIME_MS,
        running: false,
        startedAt: null
      };
    }
    return live.halftimeTimer;
  }

  function getHalftimeRemainingMs(ht, now) {
    if (!ht) return 0;
    if (!ht.running || !ht.startedAt) {
      return Math.max(0, ht.remainingMs || 0);
    }
    const elapsed = Math.max(0, (now || Date.now()) - ht.startedAt);
    return Math.max(0, (ht.remainingMs || 0) - elapsed);
  }

  function ensureMatchStartedOnAction(match, startClockNow) {
    if (!match || !match.liveState || !match.liveState.clock) return;
    const live = match.liveState;
    const clock = live.clock;

    if (match.status === 'pre') {
      match.status = 'half1';
      clock.half = 1;
    } else if (match.status === 'halftime' && startClockNow) {
      match.status = 'half2';
      clock.half = 2;
      if (clock.remainingMs <= 0) {
        clock.remainingMs =
          typeof live.half2RemainingMs === 'number' && live.half2RemainingMs > 0
            ? live.half2RemainingMs
            : clock.durationMs || global.FutsalTimer.HALF_DURATION_MS;
      }
      const ht = ensureHalftimeTimer(live);
      ht.open = false;
      ht.running = false;
      ht.startedAt = null;
    }

    if (startClockNow && (match.status === 'half1' || match.status === 'half2') && !clock.running && clock.remainingMs > 0) {
      clock.running = true;
      clock.lastStartedAt = Date.now();
      if (isTrackPassesEnabled(match)) {
        const pos = ensurePossession(live);
        if (!pos.activeOwner) pos.activeOwner = 'opp';
      }
    }
  }

  function ensureTimeouts(live) {
    if (!live.timeouts) {
      live.timeouts = { teamH1: false, teamH2: false, oppH1: false, oppH2: false };
    }
    return live.timeouts;
  }

  function ensurePenalties(live) {
    if (!Array.isArray(live.penalties)) {
      live.penalties = [];
    }
    return live.penalties;
  }

  function ensurePlayerTimes(live) {
    if (!live.playerTimes) live.playerTimes = {};
    (live.onCourtIds || []).concat(live.benchIds || []).forEach((id) => {
      if (!live.playerTimes[id]) {
        live.playerTimes[id] = { stintMs: 0, totalMs: 0 };
      }
    });
    return live.playerTimes;
  }

  function ensurePossession(live) {
    if (!live.possession || typeof live.possession !== 'object') {
      live.possession = {
        activeOwner: null,
        usH1Ms: 0,
        oppH1Ms: 0,
        usH2Ms: 0,
        oppH2Ms: 0
      };
    } else {
      if (live.possession.activeOwner !== 'us' && live.possession.activeOwner !== 'opp') {
        live.possession.activeOwner = null;
      }
      live.possession.usH1Ms = Math.max(0, Number(live.possession.usH1Ms) || 0);
      live.possession.oppH1Ms = Math.max(0, Number(live.possession.oppH1Ms) || 0);
      live.possession.usH2Ms = Math.max(0, Number(live.possession.usH2Ms) || 0);
      live.possession.oppH2Ms = Math.max(0, Number(live.possession.oppH2Ms) || 0);
    }
    return live.possession;
  }

  function getPossessionOwnerForAction(actionType) {
    if (
      actionType === 'passesOk' ||
      actionType === 'pass_ok' ||
      actionType === 'dribble_ok' ||
      actionType === 'recovery' ||
      actionType === 'save' ||
      actionType === 'goal_conceded' ||
      actionType === 'corner_for' ||
      actionType === 'foul_for'
    ) {
      return 'us';
    }
    if (
      actionType === 'passesFail' ||
      actionType === 'pass_fail' ||
      actionType === 'turnovers' ||
      actionType === 'turnover' ||
      actionType === 'shot_off' ||
      actionType === 'shot_on' ||
      actionType === 'goal' ||
      actionType === 'corner_against' ||
      actionType === 'foul_against'
    ) {
      return 'opp';
    }
    return null;
  }

  function applyPossessionForAction(match, actionType) {
    if (!match || !match.liveState || !isTrackPassesEnabled(match)) return;
    const nextOwner = getPossessionOwnerForAction(actionType);
    if (!nextOwner) return;
    const pos = ensurePossession(match.liveState);
    pos.activeOwner = nextOwner;
  }

  function getRunningDeltaMs(clock, now) {
    if (!clock || !clock.running || !clock.lastStartedAt) return 0;
    return Math.min(clock.remainingMs, Math.max(0, (now || Date.now()) - clock.lastStartedAt));
  }

  function consolidateRunningPlayerTimes(match, now) {
    if (!match || !match.liveState) return;
    const live = match.liveState;
    const clock = live.clock;
    const times = ensurePlayerTimes(live);
    if (!clock || !clock.running || !clock.lastStartedAt) return;

    const ts = now || Date.now();
    const deltaMs = getRunningDeltaMs(clock, ts);
    if (deltaMs > 0) {
      (live.onCourtIds || []).forEach((id) => {
        if (!times[id]) times[id] = { stintMs: 0, totalMs: 0 };
        times[id].stintMs += deltaMs;
        times[id].totalMs += deltaMs;
      });
      if (isTrackPassesEnabled(match)) {
        const pos = ensurePossession(live);
        if (pos.activeOwner === 'us') {
          if (clock.half === 2) pos.usH2Ms += deltaMs;
          else pos.usH1Ms += deltaMs;
        } else if (pos.activeOwner === 'opp') {
          if (clock.half === 2) pos.oppH2Ms += deltaMs;
          else pos.oppH1Ms += deltaMs;
        }
      }
      ensurePenalties(live).forEach((pen) => {
        if (!pen.completed && pen.remainingMs > 0) {
          pen.remainingMs = Math.max(0, pen.remainingMs - deltaMs);
          if (pen.remainingMs === 0) {
            pen.completed = true;
          }
        }
      });
      clock.remainingMs = Math.max(0, clock.remainingMs - deltaMs);
    }
    clock.lastStartedAt = ts;
  }

  function getLivePossession(match, now) {
    const empty = {
      activeOwner: null,
      usH1Ms: 0,
      oppH1Ms: 0,
      usH2Ms: 0,
      oppH2Ms: 0,
      usMs: 0,
      oppMs: 0,
      totalMs: 0,
      usPct: 0,
      oppPct: 0
    };
    if (!match || !match.liveState) return empty;
    const live = match.liveState;
    const pos = ensurePossession(live);
    let usH1Ms = pos.usH1Ms;
    let oppH1Ms = pos.oppH1Ms;
    let usH2Ms = pos.usH2Ms;
    let oppH2Ms = pos.oppH2Ms;

    if (isTrackPassesEnabled(match) && live.clock && live.clock.running) {
      const deltaMs = getRunningDeltaMs(live.clock, now);
      if (deltaMs > 0) {
        if (pos.activeOwner === 'us') {
          if (live.clock.half === 2) usH2Ms += deltaMs;
          else usH1Ms += deltaMs;
        } else if (pos.activeOwner === 'opp') {
          if (live.clock.half === 2) oppH2Ms += deltaMs;
          else oppH1Ms += deltaMs;
        }
      }
    }

    const usMs = usH1Ms + usH2Ms;
    const oppMs = oppH1Ms + oppH2Ms;
    const totalMs = usMs + oppMs;
    const usPct = totalMs > 0 ? Math.round((usMs / totalMs) * 100) : 0;
    const oppPct = totalMs > 0 ? 100 - usPct : 0;

    return {
      activeOwner: pos.activeOwner,
      usH1Ms,
      oppH1Ms,
      usH2Ms,
      oppH2Ms,
      usMs,
      oppMs,
      totalMs,
      usPct,
      oppPct
    };
  }

  function getLivePenalties(match, now) {
    if (!match || !match.liveState) return [];
    const live = match.liveState;
    const deltaMs = getRunningDeltaMs(live.clock, now);
    return ensurePenalties(live).map((pen) => {
      const rem = pen.completed ? 0 : Math.max(0, (pen.remainingMs || 0) - deltaMs);
      return {
        id: pen.id,
        playerId: pen.playerId,
        liveRemainingMs: rem,
        completed: Boolean(pen.completed || rem === 0)
      };
    });
  }

  function getPlayerLiveTime(match, playerId, now) {
    if (!match || !match.liveState) return { stintMs: 0, totalMs: 0 };
    const live = match.liveState;
    const times = ensurePlayerTimes(live);
    const base = times[playerId] || { stintMs: 0, totalMs: 0 };
    const isOnCourt = (live.onCourtIds || []).includes(playerId);
    const deltaMs = isOnCourt ? getRunningDeltaMs(live.clock, now) : 0;
    return {
      stintMs: isOnCourt ? base.stintMs + deltaMs : 0,
      totalMs: base.totalMs + deltaMs
    };
  }

  async function init(options) {
    const opts = options || {};
    const skipSeed = Boolean(opts.skipSeed) || localStorage.getItem('futsal_skip_sample_seed') === '1';
    Object.keys(undoStacksByMatch).forEach((k) => delete undoStacksByMatch[k]);
    state.pinnedPlayerId = null;
    state.subEnteringId = null;
    state.multiSubMode = false;
    await global.FutsalDB.openDB();
    const [settingsList, players, matches] = await Promise.all([
      global.FutsalDB.getAll('settings'),
      global.FutsalDB.getAll('players'),
      global.FutsalDB.getAll('matches')
    ]);

    if (settingsList.length > 0) {
      state.settings = Object.assign({}, DEFAULT_SETTINGS, settingsList[0]);
    } else {
      state.settings = Object.assign({}, DEFAULT_SETTINGS);
      await global.FutsalDB.put('settings', state.settings);
    }

    if (players.length === 0 && !skipSeed) {
      const samplePlayers = [
        { id: uid('pl'), number: 1, name: 'Portero 1', position: 'Portero', active: true, createdAt: Date.now() },
        { id: uid('pl'), number: 4, name: 'Cierre 4', position: 'Cierre', active: true, createdAt: Date.now() + 1 },
        { id: uid('pl'), number: 7, name: 'Ala 7', position: 'Ala', active: true, createdAt: Date.now() + 2 },
        { id: uid('pl'), number: 10, name: 'Ala 10', position: 'Ala', active: true, createdAt: Date.now() + 3 },
        { id: uid('pl'), number: 9, name: 'Pívot 9', position: 'Pívot', active: true, createdAt: Date.now() + 4 },
        { id: uid('pl'), number: 13, name: 'Portero 13', position: 'Portero', active: true, createdAt: Date.now() + 5 },
        { id: uid('pl'), number: 6, name: 'Jugador 6', position: 'Ala', active: true, createdAt: Date.now() + 6 },
        { id: uid('pl'), number: 8, name: 'Jugador 8', position: 'Cierre', active: true, createdAt: Date.now() + 7 }
      ];
      for (const p of samplePlayers) {
        await global.FutsalDB.put('players', p);
      }
      state.players = samplePlayers.slice().sort((a, b) => Number(a.number) - Number(b.number));
    } else {
      state.players = players.sort((a, b) => Number(a.number) - Number(b.number));
    }

    state.matches = matches.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    // Migrar/limpiar undoStack heredado de IndexedDB y pausar relojes expirados a 00:00
    for (const m of state.matches) {
      let dirty = false;
      if (m.liveState && 'undoStack' in m.liveState) {
        if (m.status !== 'finished' && Array.isArray(m.liveState.undoStack) && m.liveState.undoStack.length > 0) {
          undoStacksByMatch[m.id] = m.liveState.undoStack;
        }
        delete m.liveState.undoStack;
        dirty = true;
      }
      if (m.liveState && m.liveState.clock && m.liveState.clock.running) {
        if (global.FutsalTimer.getRemainingMs(m.liveState.clock) === 0) {
          consolidateRunningPlayerTimes(m, Date.now());
          m.liveState.clock.running = false;
          m.liveState.clock.lastStartedAt = null;
          dirty = true;
        }
      }
      if (m.title === 'Jornada 1 (Prueba)') {
        m.title = 'Jornada 1';
        dirty = true;
      }
      if (dirty) {
        await persistMatch(m);
      }
    }

    if (state.matches.length === 0 && state.players.length >= 5 && !skipSeed) {
      const starters = state.players.slice(0, 5).map((p) => p.id);
      const bench = state.players.slice(5).map((p) => p.id);
      const sampleMatch = {
        id: uid('mt'),
        title: 'Jornada 1',
        date: new Date().toISOString().slice(0, 10),
        opponentName: 'Rival FS',
        opponentColor: '#DC2626',
        opponentShortsColor: '#111827',
        status: 'pre',
        squad: { starters, bench },
        liveState: createInitialLiveState(starters, bench),
        createdAt: Date.now()
      };
      await global.FutsalDB.put('matches', sampleMatch);
      state.matches = [sampleMatch];
    }

    const savedActiveId = localStorage.getItem('futsal_active_match_id');
    const foundActive = state.matches.find((m) => m.id === savedActiveId);
    state.activeMatchId = foundActive ? foundActive.id : (state.matches[0] ? state.matches[0].id : null);

    const activeOnBoot = state.matches.find((m) => m.id === state.activeMatchId) || null;
    const isClockRunningOnBoot = Boolean(
      activeOnBoot && activeOnBoot.liveState && activeOnBoot.liveState.clock && activeOnBoot.liveState.clock.running
    );
    state.activeView = isClockRunningOnBoot ? 'live' : 'home';

    // Cargar eventos de todos los partidos para estadísticas acumuladas
    const allEvents = await global.FutsalDB.getAll('events');
    const map = {};
    allEvents.forEach((ev) => {
      if (!map[ev.matchId]) map[ev.matchId] = [];
      map[ev.matchId].push(ev);
    });
    Object.keys(map).forEach((mId) => {
      map[mId].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    });
    state.eventsByMatch = map;

    notify('init');
  }

  async function saveTeamSettings(updates) {
    state.settings = Object.assign({}, state.settings, updates);
    await global.FutsalDB.put('settings', state.settings);
    notify('settings');
  }

  const VALID_PLAYER_STATUSES = ['active', 'injured', 'suspended', 'inactive'];

  function getPlayerStatus(player) {
    if (!player) return 'inactive';
    if (VALID_PLAYER_STATUSES.includes(player.status)) {
      return player.status;
    }
    return player.active === false ? 'inactive' : 'active';
  }

  async function savePlayer(playerData) {
    const isEdit = Boolean(playerData.id);
    const existing = isEdit ? state.players.find((p) => p.id === playerData.id) : null;
    const rawStatus = playerData.status || (existing ? getPlayerStatus(existing) : 'active');
    const status = VALID_PLAYER_STATUSES.includes(rawStatus) ? rawStatus : 'active';

    const player = Object.assign(
      {
        status: 'active',
        active: true,
        foot: '',
        isCaptain: false,
        notes: '',
        createdAt: Date.now()
      },
      existing || {},
      playerData,
      {
        id: isEdit ? playerData.id : uid('pl'),
        number: Number(playerData.number),
        status,
        active: status !== 'inactive',
        foot: typeof playerData.foot === 'string' ? playerData.foot : (existing && existing.foot) || '',
        isCaptain:
          typeof playerData.isCaptain === 'boolean'
            ? playerData.isCaptain
            : Boolean(existing && existing.isCaptain),
        notes:
          typeof playerData.notes === 'string'
            ? playerData.notes
            : (existing && existing.notes) || ''
      }
    );

    // Si este jugador se marca como capitán, quitar marca a los demás
    if (player.isCaptain) {
      for (const other of state.players) {
        if (other.id !== player.id && other.isCaptain) {
          other.isCaptain = false;
          await global.FutsalDB.put('players', other);
        }
      }
    }

    await global.FutsalDB.put('players', player);
    const idx = state.players.findIndex((p) => p.id === player.id);
    if (idx >= 0) {
      state.players[idx] = player;
    } else {
      state.players.push(player);
    }
    state.players.sort((a, b) => Number(a.number) - Number(b.number));
    notify('players');
    return player;
  }

  async function deletePlayer(playerId) {
    await global.FutsalDB.remove('players', playerId);
    state.players = state.players.filter((p) => p.id !== playerId);

    // Limpiar referencias huérfanas en partidos aún en 'pre'
    for (const m of state.matches) {
      if (!m || m.status !== 'pre') continue;
      let changed = false;
      if (m.squad) {
        if (Array.isArray(m.squad.starters) && m.squad.starters.includes(playerId)) {
          m.squad.starters = m.squad.starters.filter((id) => id !== playerId);
          changed = true;
        }
        if (Array.isArray(m.squad.bench) && m.squad.bench.includes(playerId)) {
          m.squad.bench = m.squad.bench.filter((id) => id !== playerId);
          changed = true;
        }
      }
      if (m.liveState) {
        if (Array.isArray(m.liveState.onCourtIds) && m.liveState.onCourtIds.includes(playerId)) {
          m.liveState.onCourtIds = m.liveState.onCourtIds.filter((id) => id !== playerId);
          changed = true;
        }
        if (Array.isArray(m.liveState.benchIds) && m.liveState.benchIds.includes(playerId)) {
          m.liveState.benchIds = m.liveState.benchIds.filter((id) => id !== playerId);
          changed = true;
        }
        if (m.liveState.currentGoalkeeperId === playerId) {
          m.liveState.currentGoalkeeperId = (m.liveState.onCourtIds && m.liveState.onCourtIds[0]) || null;
          changed = true;
        }
      }
      if (changed) {
        await persistMatch(m);
      }
    }

    notify('players');
  }

  async function setPlayerStatus(playerId, nextStatus) {
    const player = state.players.find((p) => p.id === playerId);
    if (!player) return null;
    const status = VALID_PLAYER_STATUSES.includes(nextStatus) ? nextStatus : 'active';
    player.status = status;
    player.active = status !== 'inactive';
    await global.FutsalDB.put('players', player);
    notify('players');
    return player;
  }

  async function updatePlayerNotes(playerId, notes, options) {
    const player = state.players.find((p) => p.id === playerId);
    if (!player) return null;
    player.notes = String(notes || '');
    await global.FutsalDB.put('players', player);
    if (!(options && options.silent)) {
      notify('players');
    }
    return player;
  }

  async function togglePlayerActive(playerId) {
    const player = state.players.find((p) => p.id === playerId);
    if (!player) return null;
    const cur = getPlayerStatus(player);
    return setPlayerStatus(playerId, cur === 'inactive' ? 'active' : 'inactive');
  }

  function hasPlayerHistory(playerId) {
    const baseline = getSeasonBaseline();
    const bp = baseline && baseline.players ? baseline.players[playerId] : null;
    if (bp && (bp.starts || bp.subs || bp.goals || bp.assists || bp.yellow || bp.red)) {
      return true;
    }
    for (const m of state.matches) {
      const live = m.liveState || {};
      const c = live.counters || {};
      const hasCounter =
        Boolean(c.passesOk && c.passesOk[playerId]) ||
        Boolean(c.passesFail && c.passesFail[playerId]) ||
        Boolean(c.turnovers && c.turnovers[playerId]);
      if (hasCounter) return true;

      const evs = getMatchEvents(m.id);
      if (
        evs.some(
          (ev) =>
            ev.playerId === playerId ||
            ev.assistPlayerId === playerId ||
            ev.playerInId === playerId ||
            ev.playerOutId === playerId
        )
      ) {
        return true;
      }

      if (m.status === 'pre') continue;
      const sq = m.squad || {};
      if ((sq.starters || []).includes(playerId) || (sq.bench || []).includes(playerId)) return true;
      if ((live.onCourtIds || []).includes(playerId) || (live.benchIds || []).includes(playerId)) return true;
    }
    return false;
  }

  function orderStartersWithGoalkeeperFirst(starterIds) {
    const list = Array.isArray(starterIds) ? starterIds.slice(0, 5) : [];
    if (list.length === 0) return list;
    const first = getPlayerById(list[0]);
    if (first && first.position === 'Portero') return list;
    const gkIdx = list.findIndex((id) => {
      const p = getPlayerById(id);
      return p && p.position === 'Portero';
    });
    if (gkIdx > 0) {
      const [gkId] = list.splice(gkIdx, 1);
      list.unshift(gkId);
    }
    return list;
  }

  function normalizeSeasonBaseline(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const t = src.team && typeof src.team === 'object' ? src.team : {};
    const cleanInt = (v) => Math.max(0, parseInt(v, 10) || 0);
    const team = {
      wins: cleanInt(t.wins),
      draws: cleanInt(t.draws),
      losses: cleanInt(t.losses),
      goalsFor: cleanInt(t.goalsFor),
      goalsAgainst: cleanInt(t.goalsAgainst)
    };
    const players = {};
    if (src.players && typeof src.players === 'object') {
      Object.entries(src.players).forEach(([pId, pData]) => {
        if (!pData || typeof pData !== 'object') return;
        const entry = {
          starts: cleanInt(pData.starts),
          subs: cleanInt(pData.subs),
          goals: cleanInt(pData.goals),
          assists: cleanInt(pData.assists),
          yellow: cleanInt(pData.yellow),
          red: cleanInt(pData.red)
        };
        if (
          entry.starts > 0 ||
          entry.subs > 0 ||
          entry.goals > 0 ||
          entry.assists > 0 ||
          entry.yellow > 0 ||
          entry.red > 0
        ) {
          players[pId] = entry;
        }
      });
    }
    return { team, players };
  }

  function getSeasonBaseline() {
    return normalizeSeasonBaseline(state.settings && state.settings.seasonBaseline);
  }

  function hasSeasonBaseline() {
    const b = getSeasonBaseline();
    const t = b.team;
    if (t.wins > 0 || t.draws > 0 || t.losses > 0 || t.goalsFor > 0 || t.goalsAgainst > 0) {
      return true;
    }
    return Object.keys(b.players).length > 0;
  }

  async function saveSeasonBaseline(rawBaseline) {
    const normalized = normalizeSeasonBaseline(rawBaseline);
    await saveTeamSettings({ seasonBaseline: normalized });
    return normalized;
  }

  function isMatchAway(match) {
    return Boolean(match && match.venue === 'away');
  }

  function isTrackPassesEnabled(match) {
    return Boolean(match && match.trackPasses !== false);
  }

  async function createMatch(data) {
    const halfMinutes = Number(data.halfMinutes) > 0 ? Number(data.halfMinutes) : (Number(state.settings.defaultHalfMinutes) || 25);
    const orderedStarters = data.manualGoalkeeper === true
      ? (Array.isArray(data.starters) ? data.starters.slice(0, 5) : [])
      : orderStartersWithGoalkeeperFirst(data.starters);
    const match = {
      id: uid('mt'),
      title: data.title.trim() || 'Partido',
      date: data.date || new Date().toISOString().slice(0, 10),
      venue: data.venue === 'away' ? 'away' : 'home',
      trackPasses: data.trackPasses !== false,
      opponentName: data.opponentName.trim() || 'Rival',
      opponentShortName: (data.opponentShortName || '').trim(),
      opponentColor: data.opponentColor || '#DC2626',
      opponentShortsColor: data.opponentShortsColor || '#111827',
      notes: String(data.notes || '').trim(),
      halfMinutes,
      status: 'pre',
      squad: {
        starters: orderedStarters,
        bench: data.bench.slice()
      },
      liveState: createInitialLiveState(orderedStarters, data.bench, halfMinutes),
      createdAt: Date.now()
    };
    await persistMatch(match);
    state.matches.unshift(match);
    state.eventsByMatch[match.id] = [];
    undoStacksByMatch[match.id] = [];
    const currentActive = getActiveMatch();
    if (!currentActive || currentActive.status === 'finished') {
      state.activeMatchId = match.id;
      localStorage.setItem('futsal_active_match_id', match.id);
    }
    notify('matches');
    return match;
  }

  async function updateMatchInfo(matchId, updates) {
    const match = state.matches.find((m) => m.id === matchId);
    if (!match) return;
    const { starters, bench, halfMinutes, manualGoalkeeper, ...metaUpdates } = updates;
    if (match.liveState && 'trackPasses' in metaUpdates) {
      consolidateRunningPlayerTimes(match, Date.now());
    }
    Object.assign(match, metaUpdates);

    if (match.status === 'pre' && Array.isArray(starters) && Array.isArray(bench)) {
      const mins = Number(halfMinutes) > 0 ? Number(halfMinutes) : (match.halfMinutes || Number(state.settings.defaultHalfMinutes) || 25);
      const orderedStarters = manualGoalkeeper === true
        ? starters.slice(0, 5)
        : orderStartersWithGoalkeeperFirst(starters);
      match.halfMinutes = mins;
      match.squad = {
        starters: orderedStarters,
        bench: bench.slice()
      };
      match.liveState = createInitialLiveState(orderedStarters, bench, mins);
      undoStacksByMatch[match.id] = [];
    }

    await persistMatch(match);
    notify('matches');
  }

  async function deleteMatch(matchId) {
    await global.FutsalDB.remove('matches', matchId);
    const evs = getMatchEvents(matchId);
    for (const ev of evs) {
      await global.FutsalDB.remove('events', ev.id);
    }
    delete state.eventsByMatch[matchId];
    delete undoStacksByMatch[matchId];
    state.matches = state.matches.filter((m) => m.id !== matchId);
    if (state.activeMatchId === matchId) {
      state.activeMatchId = state.matches[0] ? state.matches[0].id : null;
      if (state.activeMatchId) {
        localStorage.setItem('futsal_active_match_id', state.activeMatchId);
      } else {
        localStorage.removeItem('futsal_active_match_id');
      }
      state.pinnedPlayerId = null;
      state.subEnteringId = null;
      state.multiSubMode = false;
    }
    notify('matches');
  }

  function setActiveMatch(matchId) {
    state.activeMatchId = matchId;
    state.pinnedPlayerId = null;
    state.subEnteringId = null;
    state.multiSubMode = false;
    if (matchId) {
      localStorage.setItem('futsal_active_match_id', matchId);
    }
    notify('activeMatch');
  }

  const EVENT_BASE_LABELS = {
    goal: 'Gol',
    goal_conceded: 'Gol encajado',
    shot_on: 'Tiro a puerta',
    shot_off: 'Tiro fuera',
    dribble_ok: 'Regate con éxito',
    recovery: 'Recuperación',
    save: 'Parada',
    card_yellow: 'Tarjeta amarilla',
    card_red: 'Tarjeta roja',
    sub: 'Sustitución',
    corner_for: 'Córner a favor',
    corner_against: 'Córner en contra',
    foul_for: 'Falta a favor',
    foul_against: 'Falta en contra',
    timeout: 'Tiempo muerto'
  };

  const LEGACY_EVENT_LABELS = {
    dribble_fail: 'Regate fallado (hist.)'
  };

  const QUICK_COUNTER_LABELS = {
    passesOk: 'Pase acertado',
    passesFail: 'Pase fallado',
    turnovers: 'Pérdida',
    recoveries: 'Recuperación',
    saves: 'Parada'
  };

  function buildEventLabel(ev) {
    if (!ev) return '';
    if (ev.type === 'sub') {
      const inP = ev.playerInId ? getPlayerById(ev.playerInId) : null;
      const outP = ev.playerOutId ? getPlayerById(ev.playerOutId) : null;
      if (inP && outP) return `Cambio ${inP.number} ↔ ${outP.number}`;
      if (inP) return `Entra ${inP.number} ${inP.name}`;
      return 'Sustitución';
    }
    if (ev.type === 'timeout') {
      if (ev.note && /^TM:\s*/i.test(ev.note)) {
        return `Tiempo muerto (${ev.note.replace(/^TM:\s*/i, '').trim()})`;
      }
      return 'Tiempo muerto';
    }
    const base = EVENT_BASE_LABELS[ev.type] || LEGACY_EVENT_LABELS[ev.type] || ev.type;
    if (ev.type === 'goal') {
      const scorer = ev.playerId ? getPlayerById(ev.playerId) : null;
      const assist = ev.assistPlayerId ? getPlayerById(ev.assistPlayerId) : null;
      let label = scorer ? `${base} (${scorer.number})` : base;
      if (assist) label += ` (+ ${assist.number})`;
      return label;
    }
    if (ev.playerId) {
      const p = getPlayerById(ev.playerId);
      if (p) {
        if (ev.type === 'foul_for' || ev.type === 'foul_against') {
          return `${base} (${p.number} ${p.name})`;
        }
        return `${base} (${p.number})`;
      }
    }
    return base;
  }

  function stripHashFromNumber(str) {
    return String(str || '').replace(/#(?=\d)/g, '');
  }

  function formatPlayerTag(player) {
    if (!player) return null;
    const num = player.number !== undefined && player.number !== null && player.number !== '' ? String(player.number) : '';
    const name = player.name || '';
    return [num, name].filter(Boolean).join(' ') || null;
  }

  function resolveEventActionParts(ev) {
    if (!ev) return { actionTitle: null, playerText: null };
    if (ev.type === 'sub') {
      const inP = ev.playerInId ? getPlayerById(ev.playerInId) : null;
      const outP = ev.playerOutId ? getPlayerById(ev.playerOutId) : null;
      if (ev.playerInId && ev.playerOutId) {
        const inTag = formatPlayerTag(inP);
        const outTag = formatPlayerTag(outP);
        return {
          actionTitle: 'Cambio',
          playerText: inTag && outTag ? `${inTag} ↔ ${outTag}` : (inTag || outTag || 'Equipo')
        };
      }
      if (ev.playerInId) {
        return {
          actionTitle: 'Entra a pista',
          playerText: formatPlayerTag(inP) || 'Equipo'
        };
      }
      return {
        actionTitle: EVENT_BASE_LABELS.sub || 'Sustitución',
        playerText: 'Equipo'
      };
    }
    if (ev.type === 'timeout') {
      const cleanedNote = ev.note ? ev.note.replace(/^TM:\s*/i, '').trim() : '';
      return {
        actionTitle: EVENT_BASE_LABELS.timeout || 'Tiempo muerto',
        playerText: cleanedNote || 'Equipo'
      };
    }
    const actionTitle = EVENT_BASE_LABELS[ev.type] || LEGACY_EVENT_LABELS[ev.type] || ev.type || null;
    if (ev.playerId) {
      const p = getPlayerById(ev.playerId);
      if (p) {
        let playerText = formatPlayerTag(p);
        if (ev.type === 'goal' && ev.assistPlayerId) {
          const assist = getPlayerById(ev.assistPlayerId);
          if (assist) {
            playerText = `${playerText} (+ ${assist.number})`;
          }
        }
        return { actionTitle, playerText };
      }
    }
    let fallbackPlayerText = 'Equipo';
    if (ev.type === 'corner_for') {
      fallbackPlayerText = 'Nuestro equipo';
    } else if (ev.type === 'corner_against') {
      fallbackPlayerText = 'Rival';
    } else if (ev.type === 'foul_for' || ev.type === 'foul_against') {
      fallbackPlayerText = 'Sin jugador';
    }
    return { actionTitle, playerText: fallbackPlayerText };
  }

  function getUndoCount(matchId) {
    const stack = undoStacksByMatch[matchId];
    return Array.isArray(stack) ? stack.length : 0;
  }

  function getLastActionInfo(matchId) {
    if (!matchId) {
      return { label: null, actionTitle: null, playerText: null, canUndo: false, count: 0 };
    }
    const stack = undoStacksByMatch[matchId];
    if (Array.isArray(stack) && stack.length > 0) {
      const peek = stack[stack.length - 1];
      return {
        label: peek && peek.label ? stripHashFromNumber(peek.label) : null,
        actionTitle: peek && (peek.actionTitle || peek.label) ? stripHashFromNumber(peek.actionTitle || peek.label) : null,
        playerText: peek && peek.playerText ? stripHashFromNumber(peek.playerText) : null,
        canUndo: true,
        count: stack.length
      };
    }
    const events = getMatchEvents(matchId);
    if (Array.isArray(events) && events.length > 0) {
      const lastEv = events[events.length - 1];
      const parts = resolveEventActionParts(lastEv);
      const rawLabel = (lastEv && (lastEv.label || buildEventLabel(lastEv) || lastEv.type)) || null;
      return {
        label: rawLabel ? stripHashFromNumber(rawLabel) : null,
        actionTitle: parts.actionTitle ? stripHashFromNumber(parts.actionTitle) : null,
        playerText: parts.playerText ? stripHashFromNumber(parts.playerText) : null,
        canUndo: false,
        count: 0
      };
    }
    return { label: null, actionTitle: null, playerText: null, canUndo: false, count: 0 };
  }

  function pushUndo(match, label, addedEventId, meta) {
    const liveCopy = clone(match.liveState);
    delete liveCopy.undoStack;
    if (!Array.isArray(undoStacksByMatch[match.id])) {
      undoStacksByMatch[match.id] = [];
    }
    const metaObj = meta && typeof meta === 'object' ? meta : {};
    const stack = undoStacksByMatch[match.id];
    stack.push({
      label,
      actionTitle: metaObj.actionTitle || label || null,
      playerText: metaObj.playerText || null,
      status: match.status,
      liveState: liveCopy,
      addedEventId: addedEventId || null
    });
    if (stack.length > 150) {
      stack.shift();
    }
  }

  function persistMatch(match) {
    if (!match) return Promise.resolve();
    const snapshot = clone(match);
    if (snapshot.liveState && 'undoStack' in snapshot.liveState) {
      delete snapshot.liveState.undoStack;
    }
    return queueMatchDbTask(match.id, () => global.FutsalDB.put('matches', snapshot));
  }

  let lastPersistErrorAt = 0;
  function persistMatchInBackground(match, extraTask) {
    if (!match) return;
    const snapshot = clone(match);
    if (snapshot.liveState && 'undoStack' in snapshot.liveState) {
      delete snapshot.liveState.undoStack;
    }
    queueMatchDbTask(match.id, async () => {
      if (typeof extraTask === 'function') {
        await extraTask();
      }
      await global.FutsalDB.put('matches', snapshot);
    }).catch((err) => {
      console.error('Background persist error:', err);
      const now = Date.now();
      if (now - lastPersistErrorAt > 5000 && global.FutsalUIKit && typeof global.FutsalUIKit.showToast === 'function') {
        lastPersistErrorAt = now;
        const isQuota = err && (err.name === 'QuotaExceededError' || /quota/i.test(String(err.message || '')));
        global.FutsalUIKit.showToast(
          isQuota
            ? 'Almacenamiento lleno: haz una copia JSON y libera espacio'
            : 'Error al guardar en el dispositivo'
        );
      }
    });
  }

  // Reloj
  async function startClock() {
    const match = getActiveMatch();
    if (!match || match.status === 'finished') return;
    const live = match.liveState;
    const clock = live.clock;
    if (clock.running) return;
    let candidateHalf2Rem = clock.remainingMs;
    if (match.status === 'halftime' && candidateHalf2Rem <= 0) {
      candidateHalf2Rem =
        typeof live.half2RemainingMs === 'number' && live.half2RemainingMs > 0
          ? live.half2RemainingMs
          : clock.durationMs || global.FutsalTimer.HALF_DURATION_MS;
    }
    if ((match.status === 'halftime' ? candidateHalf2Rem : clock.remainingMs) <= 0) {
      global.FutsalUIKit.showToast('El cronómetro de esta parte está en 00:00');
      return;
    }
    if (match.status === 'pre') {
      match.status = 'half1';
      clock.half = 1;
    } else if (match.status === 'halftime') {
      match.status = 'half2';
      clock.half = 2;
      clock.remainingMs = candidateHalf2Rem;
      const ht = ensureHalftimeTimer(live);
      ht.open = false;
      ht.running = false;
      ht.startedAt = null;
    }
    clock.running = true;
    clock.lastStartedAt = Date.now();
    if (isTrackPassesEnabled(match)) {
      const pos = ensurePossession(live);
      if (!pos.activeOwner) {
        pos.activeOwner = 'opp';
      }
    }
    notify('clock');
    persistMatchInBackground(match);
  }

  async function togglePossessionOwner() {
    const match = getActiveMatch();
    if (!match || !match.liveState || !isTrackPassesEnabled(match)) return null;
    consolidateRunningPlayerTimes(match, Date.now());
    const pos = ensurePossession(match.liveState);
    pos.activeOwner = pos.activeOwner === 'us' ? 'opp' : 'us';
    notify('possession');
    persistMatchInBackground(match);
    return pos.activeOwner;
  }

  async function pauseClock() {
    const match = getActiveMatch();
    if (!match) return;
    const clock = match.liveState.clock;
    if (!clock.running) return;
    consolidateRunningPlayerTimes(match, Date.now());
    clock.running = false;
    clock.lastStartedAt = null;
    notify('clock');
    persistMatchInBackground(match);
  }

  async function toggleClock() {
    const match = getActiveMatch();
    if (!match) return;
    if (match.liveState.clock.running) {
      await pauseClock();
    } else {
      await startClock();
    }
  }

  async function pauseClockIfRunning(match) {
    const clock = match.liveState.clock;
    if (clock.running) {
      consolidateRunningPlayerTimes(match, Date.now());
      clock.running = false;
      clock.lastStartedAt = null;
    }
  }

  async function resetCurrentHalfClock() {
    const match = getActiveMatch();
    if (!match) return;
    consolidateRunningPlayerTimes(match, Date.now());
    const halfText = match.liveState && match.liveState.clock && match.liveState.clock.half === 2
      ? '2.ª Parte'
      : '1.ª Parte';
    pushUndo(match, 'Reinicio reloj', null, {
      actionTitle: 'Reinicio reloj',
      playerText: halfText
    });
    const live = match.liveState;
    const clock = live.clock;
    clock.running = false;
    clock.lastStartedAt = null;
    clock.remainingMs = clock.durationMs || global.FutsalTimer.HALF_DURATION_MS;
    const pos = ensurePossession(live);
    pos.activeOwner = null;
    if (clock.half === 2) {
      live.half2RemainingMs = clock.remainingMs;
      pos.usH2Ms = 0;
      pos.oppH2Ms = 0;
    } else {
      live.half1RemainingMs = clock.remainingMs;
      pos.usH1Ms = 0;
      pos.oppH1Ms = 0;
    }
    await persistMatch(match);
    notify('clock');
  }

  async function adjustClockSeconds(deltaSec) {
    const match = getActiveMatch();
    if (!match) return;
    const now = Date.now();
    consolidateRunningPlayerTimes(match, now);
    const clock = match.liveState.clock;
    const duration = clock.durationMs || global.FutsalTimer.HALF_DURATION_MS;
    clock.remainingMs = Math.max(0, Math.min(duration, clock.remainingMs + deltaSec * 1000));
    if (clock.running) {
      clock.lastStartedAt = now;
    }
    await persistMatch(match);
    notify('clock');
  }

  async function setExactClock(minutes, seconds) {
    const match = getActiveMatch();
    if (!match) return;
    const now = Date.now();
    consolidateRunningPlayerTimes(match, now);
    const clock = match.liveState.clock;
    const duration = clock.durationMs || global.FutsalTimer.HALF_DURATION_MS;
    const ms = Math.max(0, Math.min(duration, (minutes * 60 + seconds) * 1000));
    clock.remainingMs = ms;
    if (clock.running) {
      clock.lastStartedAt = now;
    }
    await persistMatch(match);
    notify('clock');
  }

  async function setMatchPhase(newStatus) {
    const match = getActiveMatch();
    if (!match) return;
    if (match.status === newStatus) return;

    await pauseClockIfRunning(match);
    const phaseLabels = {
      pre: 'Previa',
      half1: '1.ª Parte',
      halftime: 'Descanso',
      half2: '2.ª Parte',
      finished: 'Final'
    };
    pushUndo(match, 'Cambio fase', null, {
      actionTitle: 'Cambio fase',
      playerText: phaseLabels[newStatus] || newStatus
    });

    const live = match.liveState;
    const clock = live.clock;
    const prevStatus = match.status;
    const prevHalf = clock.half === 2 ? 2 : 1;

    // Preservar el reloj restante de la parte que abandonamos
    if (prevHalf === 1) {
      live.half1RemainingMs = clock.remainingMs;
    } else {
      live.half2RemainingMs = clock.remainingMs;
    }

    match.status = newStatus;

    if (newStatus === 'pre') {
      ensurePossession(live).activeOwner = null;
    } else if (newStatus === 'half1') {
      clock.half = 1;
      if (typeof live.half1RemainingMs === 'number') {
        clock.remainingMs = live.half1RemainingMs;
      }
      const ht = ensureHalftimeTimer(live);
      ht.open = false;
      ht.running = false;
      ht.startedAt = null;
    } else if (newStatus === 'halftime') {
      ensurePossession(live).activeOwner = null;
      // Al entrar al Descanso desde pre/1.ª parte, preparamos la 2.ª parte sin borrar faltas ya registradas en la 2.ª parte
      clock.half = 2;
      if (prevStatus === 'pre' || prevStatus === 'half1') {
        const defaultDur = clock.durationMs || global.FutsalTimer.HALF_DURATION_MS;
        clock.remainingMs =
          typeof live.half2RemainingMs === 'number' ? live.half2RemainingMs : defaultDur;
        const events = getMatchEvents(match.id);
        const hasH2TeamFouls = events.some((e) => e.type === 'foul_against' && e.half === 2);
        const hasH2OppFouls = events.some((e) => e.type === 'foul_for' && e.half === 2);
        if (!hasH2TeamFouls) live.teamFouls.half2 = 0;
        if (!hasH2OppFouls) live.opponentFouls.half2 = 0;
        const times = ensurePlayerTimes(live);
        Object.keys(times).forEach((id) => {
          times[id].stintMs = 0;
        });
        live.halftimeTimer = {
          open: true,
          durationMs: DEFAULT_HALFTIME_MS,
          remainingMs: DEFAULT_HALFTIME_MS,
          running: true,
          startedAt: Date.now()
        };
      }
    } else if (newStatus === 'half2') {
      clock.half = 2;
      const defaultDur = clock.durationMs || global.FutsalTimer.HALF_DURATION_MS;
      if (typeof live.half2RemainingMs === 'number') {
        clock.remainingMs = live.half2RemainingMs;
      } else if (prevHalf === 1 || clock.remainingMs === 0) {
        clock.remainingMs = defaultDur;
      }
      if (prevHalf === 1 && prevStatus !== 'halftime') {
        const times = ensurePlayerTimes(live);
        Object.keys(times).forEach((id) => {
          times[id].stintMs = 0;
        });
      }
      const ht = ensureHalftimeTimer(live);
      ht.open = false;
      ht.running = false;
      ht.startedAt = null;
    } else if (newStatus === 'finished') {
      ensurePossession(live).activeOwner = null;
      const ht = ensureHalftimeTimer(live);
      ht.open = false;
      ht.running = false;
      ht.startedAt = null;
      state.pinnedPlayerId = null;
      state.subEnteringId = null;
      state.multiSubMode = false;
    }
    await persistMatch(match);
    notify('phase');
  }

  async function finishFirstHalfAuto() {
    const match = getActiveMatch();
    if (!match) return;
    const now = Date.now();
    const live = match.liveState;
    const clock = live.clock;

    consolidateRunningPlayerTimes(match, now);
    clock.remainingMs = 0;
    clock.running = false;
    clock.lastStartedAt = null;

    if (match.status === 'pre' || match.status === 'half1') {
      pushUndo(match, 'Fin 1.ª Parte → Descanso', null, {
        actionTitle: 'Fin 1.ª Parte',
        playerText: 'Descanso'
      });
      ensurePossession(live).activeOwner = null;
      live.half1RemainingMs = 0;
      match.status = 'halftime';
      clock.half = 2;
      clock.remainingMs =
        typeof live.half2RemainingMs === 'number' ? live.half2RemainingMs : clock.durationMs;
      const events = getMatchEvents(match.id);
      const hasH2TeamFouls = events.some((e) => e.type === 'foul_against' && e.half === 2);
      const hasH2OppFouls = events.some((e) => e.type === 'foul_for' && e.half === 2);
      if (!hasH2TeamFouls) live.teamFouls.half2 = 0;
      if (!hasH2OppFouls) live.opponentFouls.half2 = 0;
      const times = ensurePlayerTimes(live);
      Object.keys(times).forEach((id) => {
        times[id].stintMs = 0;
      });
      live.halftimeTimer = {
        open: true,
        durationMs: DEFAULT_HALFTIME_MS,
        remainingMs: DEFAULT_HALFTIME_MS,
        running: true,
        startedAt: now
      };
    }

    await persistMatch(match);
    notify('phase');
  }

  async function toggleHalftimeTimer() {
    const match = getActiveMatch();
    if (!match) return;
    const now = Date.now();
    const ht = ensureHalftimeTimer(match.liveState);
    if (ht.running) {
      ht.remainingMs = getHalftimeRemainingMs(ht, now);
      ht.running = false;
      ht.startedAt = null;
    } else if (ht.remainingMs > 0) {
      ht.running = true;
      ht.startedAt = now;
    }
    await persistMatch(match);
    notify('halftime_timer');
  }

  async function adjustHalftimeTimer(deltaSec) {
    const match = getActiveMatch();
    if (!match) return;
    const now = Date.now();
    const ht = ensureHalftimeTimer(match.liveState);
    const cur = getHalftimeRemainingMs(ht, now);
    ht.remainingMs = Math.max(0, Math.min(30 * 60 * 1000, cur + deltaSec * 1000));
    if (ht.running) {
      ht.startedAt = now;
      if (ht.remainingMs === 0) {
        ht.running = false;
        ht.startedAt = null;
      }
    }
    await persistMatch(match);
    notify('halftime_timer');
  }

  async function setHalftimeTimerMinutes(minutes) {
    const match = getActiveMatch();
    if (!match) return;
    const now = Date.now();
    const ms = Math.max(60 * 1000, Math.min(30 * 60 * 1000, Number(minutes) * 60 * 1000));
    const ht = ensureHalftimeTimer(match.liveState);
    ht.durationMs = ms;
    ht.remainingMs = ms;
    ht.running = true;
    ht.startedAt = now;
    await persistMatch(match);
    notify('halftime_timer');
  }

  async function closeHalftimeOverlay(startSecondHalf) {
    const match = getActiveMatch();
    if (!match) return;
    const live = match.liveState;
    const ht = ensureHalftimeTimer(live);
    ht.open = false;
    ht.running = false;
    ht.startedAt = null;

    if (startSecondHalf) {
      const clock = live.clock;
      match.status = 'half2';
      clock.half = 2;
      if (clock.remainingMs <= 0) {
        clock.remainingMs = clock.durationMs || global.FutsalTimer.HALF_DURATION_MS;
      }
      clock.running = true;
      clock.lastStartedAt = Date.now();
      if (isTrackPassesEnabled(match)) {
        const pos = ensurePossession(live);
        if (!pos.activeOwner) pos.activeOwner = 'opp';
      }
    }

    await persistMatch(match);
    notify(startSecondHalf ? 'phase' : 'halftime_timer');
  }

  function getActiveHalfForDisplay(match) {
    if (!match) return 1;
    if (match.status === 'halftime' || match.status === 'half2' || match.liveState.clock.half === 2) {
      return 2;
    }
    return 1;
  }

  function getPlayerCardCount(matchId, playerId) {
    const events = getMatchEvents(matchId);
    let yellow = 0;
    let red = 0;
    events.forEach((ev) => {
      if (ev.playerId === playerId) {
        if (ev.type === 'card_yellow') yellow += 1;
        if (ev.type === 'card_red') red += 1;
      }
    });
    return { yellow, red, expelled: red > 0 || yellow >= 2 };
  }

  // Registro rápido de pases / pérdidas (sin saturar cronología)
  async function recordQuickCounter(counterKey, playerId, label) {
    const match = getActiveMatch();
    if (!match) return null;
    consolidateRunningPlayerTimes(match, Date.now());
    const base = QUICK_COUNTER_LABELS[counterKey] || counterKey;
    const p = playerId ? getPlayerById(playerId) : null;
    let cleanLabel = typeof label === 'string' ? stripHashFromNumber(label.trim()) : '';
    if (!cleanLabel) {
      cleanLabel = p ? `${base} (${p.number})` : base;
    }
    pushUndo(match, cleanLabel, null, {
      actionTitle: base,
      playerText: formatPlayerTag(p) || 'Equipo'
    });
    ensureMatchStartedOnAction(match, true);
    applyPossessionForAction(match, counterKey);
    const counters = match.liveState.counters;
    if (!counters[counterKey]) counters[counterKey] = {};
    counters[counterKey][playerId] = (counters[counterKey][playerId] || 0) + 1;
    notify('live');
    persistMatchInBackground(match);
    return true;
  }

  // Ajuste directo de contadores de partido (p. ej. edición postpartido de pases)
  function adjustMatchCounter(matchId, counterKey, playerId, delta, options) {
    const match = state.matches.find((m) => m.id === matchId);
    if (!match || !playerId || !counterKey) return null;
    if (!match.liveState) match.liveState = {};
    if (!match.liveState.counters) {
      match.liveState.counters = {
        passesOk: {},
        passesFail: {},
        recoveries: {},
        turnovers: {},
        saves: {}
      };
    }
    if (!match.liveState.counters[counterKey]) {
      match.liveState.counters[counterKey] = {};
    }
    const prev = Number(match.liveState.counters[counterKey][playerId]) || 0;
    const next = Math.max(0, prev + Number(delta || 0));
    if (next === prev) return prev;
    match.liveState.counters[counterKey][playerId] = next;
    persistMatchInBackground(match);
    if (!(options && options.silent)) {
      notify('stats');
    }
    return next;
  }

  // Registro de evento con momento del partido
  async function recordEvent(payload) {
    const match = getActiveMatch();
    if (!match) return null;

    const live = match.liveState;
    consolidateRunningPlayerTimes(match, Date.now());
    const isCardExpulsion =
      Boolean(payload.playerId) &&
      (payload.type === 'card_red' ||
        (payload.type === 'card_yellow' && getPlayerCardCount(match.id, payload.playerId).yellow >= 1));
    const expelledOnCourt = isCardExpulsion && live.onCourtIds.includes(payload.playerId);

    const clock = live.clock;
    const ev = {
      id: uid('ev'),
      matchId: match.id,
      half: getActiveHalfForDisplay(match),
      remainingMs: 0,
      elapsedSec: 0,
      type: payload.type,
      playerId: payload.playerId || null,
      assistPlayerId: payload.assistPlayerId || null,
      playerInId: payload.playerInId || null,
      playerOutId: payload.playerOutId || null,
      teamSide: payload.teamSide || null,
      onCourtIds:
        payload.type === 'goal' || payload.type === 'goal_conceded'
          ? (live.onCourtIds || []).slice()
          : null,
      note: payload.note || '',
      createdAt: Date.now()
    };

    let actionLabel = typeof payload.label === 'string' ? stripHashFromNumber(payload.label.trim()) : '';
    if (!actionLabel) {
      actionLabel = buildEventLabel(ev);
    } else {
      if (
        payload.playerId &&
        (payload.type === 'card_yellow' || payload.type === 'card_red' || payload.type === 'save') &&
        !/\(\d+\)$/.test(actionLabel)
      ) {
        const p = getPlayerById(payload.playerId);
        if (p) actionLabel = `${actionLabel} (${p.number})`;
      }
      if (payload.type === 'goal' && payload.assistPlayerId && !actionLabel.includes('(+ ')) {
        const assist = getPlayerById(payload.assistPlayerId);
        if (assist) {
          actionLabel = `${actionLabel} (+ ${assist.number})`;
        }
      }
    }
    ev.label = actionLabel;

    pushUndo(match, actionLabel, ev.id, resolveEventActionParts(ev));
    ensureMatchStartedOnAction(match, payload.type !== 'timeout');
    const half = getActiveHalfForDisplay(match);
    ev.half = half;
    ev.remainingMs = global.FutsalTimer.getRemainingMs(clock);
    ev.elapsedSec = global.FutsalTimer.getElapsedSeconds(clock);
    applyPossessionForAction(match, payload.type);

    let penaltyReleasedByGoal = false;
    if (payload.type === 'goal') {
      live.teamScore += 1;
    } else if (payload.type === 'goal_conceded') {
      live.opponentScore += 1;
      // En fútbol sala, si encajamos gol jugando en inferioridad (<5), se levanta la sanción más antigua
      if ((live.onCourtIds || []).length < 5) {
        const activePen = ensurePenalties(live).find((p) => !p.completed);
        if (activePen) {
          activePen.remainingMs = 0;
          activePen.completed = true;
          penaltyReleasedByGoal = true;
        }
      }
    } else if (payload.type === 'foul_for') {
      // Falta a favor suma 1 falta al rival
      if (half === 1) live.opponentFouls.half1 += 1;
      else live.opponentFouls.half2 += 1;
    } else if (payload.type === 'foul_against') {
      // Falta en contra suma 1 falta a nuestro equipo
      if (half === 1) live.teamFouls.half1 += 1;
      else live.teamFouls.half2 += 1;
    } else if (payload.type === 'timeout') {
      const to = ensureTimeouts(live);
      const key = (payload.teamSide === 'opp' ? 'opp' : 'team') + 'H' + half;
      to[key] = true;
    }

    if (isCardExpulsion && state.subEnteringId === payload.playerId) {
      state.subEnteringId = null;
    }

    if (expelledOnCourt) {
      const idx = live.onCourtIds.indexOf(payload.playerId);
      if (idx !== -1) {
        live.onCourtIds.splice(idx, 1);
      }
      if (!live.benchIds.includes(payload.playerId)) {
        live.benchIds.push(payload.playerId);
      }
      const times = ensurePlayerTimes(live);
      if (times[payload.playerId]) {
        times[payload.playerId].stintMs = 0;
      }
      ensurePenalties(live).push({
        id: uid('pen'),
        playerId: payload.playerId,
        remainingMs: 120000,
        completed: false
      });
      live.currentGoalkeeperId = live.onCourtIds[0] || null;
      if (state.pinnedPlayerId === payload.playerId) {
        state.pinnedPlayerId = null;
      }
    }

    if (!state.eventsByMatch[match.id]) state.eventsByMatch[match.id] = [];
    state.eventsByMatch[match.id].push(ev);

    const isLightEvent =
      payload.type === 'shot_on' ||
      payload.type === 'shot_off' ||
      payload.type === 'dribble_ok' ||
      payload.type === 'recovery' ||
      payload.type === 'corner_for' ||
      payload.type === 'corner_against';

    state.lastPenaltyReleasedAt = penaltyReleasedByGoal ? Date.now() : 0;
    notify(isLightEvent ? 'event_light' : 'event');

    const evSnapshot = clone(ev);
    persistMatchInBackground(match, () => global.FutsalDB.put('events', evSnapshot));
    return ev;
  }

  async function requestTimeout(side) {
    const match = getActiveMatch();
    if (!match) return null;
    const live = match.liveState;
    const half = getActiveHalfForDisplay(match);
    const to = ensureTimeouts(live);
    const key = (side === 'opp' ? 'opp' : 'team') + 'H' + half;
    if (to[key]) {
      return { alreadyUsed: true, half };
    }

    await pauseClockIfRunning(match);
    const teamLabel = side === 'opp' ? (match.opponentName || 'Rival') : (state.settings.teamName || 'Nuestro Equipo');
    const ev = await recordEvent({
      type: 'timeout',
      teamSide: side === 'opp' ? 'opp' : 'team',
      note: `TM: ${teamLabel}`,
      label: `Tiempo muerto (${teamLabel})`
    });
    return { alreadyUsed: false, half, ev };
  }

  // Asignar jugador opcional a una falta recién registrada
  async function assignPlayerToEvent(eventId, playerId) {
    const match = getActiveMatch();
    if (!match) return;
    const events = getMatchEvents(match.id);
    const ev = events.find((e) => e.id === eventId);
    if (!ev) return;
    ev.playerId = playerId;
    const p = playerId ? getPlayerById(playerId) : null;
    if (p) {
      const baseLabel = EVENT_BASE_LABELS[ev.type] || LEGACY_EVENT_LABELS[ev.type] || ev.label || ev.type;
      const enrichedLabel = `${baseLabel} (${p.number} ${p.name})`;
      ev.label = enrichedLabel;
      const parts = resolveEventActionParts(ev);
      const stack = undoStacksByMatch[match.id];
      if (Array.isArray(stack) && stack.length > 0) {
        const top = stack[stack.length - 1];
        if (top && top.addedEventId === eventId) {
          top.label = enrichedLabel;
          top.actionTitle = parts.actionTitle;
          top.playerText = parts.playerText;
        }
      }
    }
    notify('event');
    const evSnapshot = clone(ev);
    queueMatchDbTask(match.id, () => global.FutsalDB.put('events', evSnapshot)).catch((err) => {
      console.error('Background event update error:', err);
    });
  }

  // Sustitución en 2 toques (Banquillo -> Pista) — actualización optimista instantánea
  async function performSubstitution(benchPlayerId, courtPlayerId) {
    const match = getActiveMatch();
    if (!match) return false;
    const live = match.liveState;
    const courtIdx = live.onCourtIds.indexOf(courtPlayerId);
    const benchIdx = live.benchIds.indexOf(benchPlayerId);
    if (courtIdx === -1 || benchIdx === -1) return false;

    const cardInfo = getPlayerCardCount(match.id, benchPlayerId);
    if (cardInfo.expelled) {
      state.subEnteringId = null;
      notify('sub_select');
      global.FutsalUIKit.showToast('Jugador expulsado: no puede volver a pista');
      return false;
    }

    const inP = getPlayerById(benchPlayerId);
    const outP = getPlayerById(courtPlayerId);
    const currentGkP = live.onCourtIds[0] ? getPlayerById(live.onCourtIds[0]) : null;
    const autoPromoteGk =
      courtIdx > 0 &&
      Boolean(inP && inP.position === 'Portero') &&
      Boolean(!currentGkP || currentGkP.position !== 'Portero');
    const subLabel = inP && outP ? `Cambio ${inP.number} ↔ ${outP.number}` : 'Sustitución';

    const clock = live.clock;
    consolidateRunningPlayerTimes(match, Date.now());
    const ev = {
      id: uid('ev'),
      matchId: match.id,
      half: getActiveHalfForDisplay(match),
      remainingMs: global.FutsalTimer.getRemainingMs(clock),
      elapsedSec: global.FutsalTimer.getElapsedSeconds(clock),
      type: 'sub',
      playerId: benchPlayerId,
      playerInId: benchPlayerId,
      playerOutId: courtPlayerId,
      label: subLabel,
      note: courtIdx === 0 ? 'Cambio en portería' : autoPromoteGk ? 'Portero promovido a POR' : '',
      createdAt: Date.now()
    };

    pushUndo(match, subLabel, ev.id, resolveEventActionParts(ev));
    ensureMatchStartedOnAction(match, false);

    const times = ensurePlayerTimes(live);
    times[courtPlayerId].stintMs = 0;
    times[benchPlayerId].stintMs = 0;

    live.benchIds[benchIdx] = courtPlayerId;
    if (autoPromoteGk) {
      const displacedFirst = live.onCourtIds[0];
      live.onCourtIds[courtIdx] = displacedFirst;
      live.onCourtIds[0] = benchPlayerId;
      live.currentGoalkeeperId = benchPlayerId;
    } else {
      live.onCourtIds[courtIdx] = benchPlayerId;
      live.currentGoalkeeperId = live.onCourtIds[0];
    }

    if (state.pinnedPlayerId === courtPlayerId) {
      state.pinnedPlayerId = null;
    }
    state.subEnteringId = null;

    if (!state.eventsByMatch[match.id]) state.eventsByMatch[match.id] = [];
    state.eventsByMatch[match.id].push(ev);

    notify('sub');
    if (autoPromoteGk && inP) {
      global.FutsalUIKit.showToast(`Portero ${inP.number} ${inP.name} promovido a POR`);
    }
    const evSnapshot = clone(ev);
    persistMatchInBackground(match, () => global.FutsalDB.put('events', evSnapshot));
    return true;
  }

  // Entrada desde banquillo cuando hay menos de 5 en pista — actualización optimista instantánea
  async function enterCourtFromBench(benchPlayerId) {
    const match = getActiveMatch();
    if (!match) return false;
    const live = match.liveState;
    if (live.onCourtIds.length >= 5) return false;
    const benchIdx = live.benchIds.indexOf(benchPlayerId);
    if (benchIdx === -1) return false;

    const cardInfo = getPlayerCardCount(match.id, benchPlayerId);
    if (cardInfo.expelled) {
      state.subEnteringId = null;
      notify('sub_select');
      global.FutsalUIKit.showToast('Jugador expulsado: no puede volver a pista');
      return false;
    }

    const inP = getPlayerById(benchPlayerId);
    const enterLabel = inP ? `Entra ${inP.number} ${inP.name}` : 'Entrada a pista';

    const now = Date.now();
    consolidateRunningPlayerTimes(match, now);
    const clock = live.clock;
    const ev = {
      id: uid('ev'),
      matchId: match.id,
      half: getActiveHalfForDisplay(match),
      remainingMs: global.FutsalTimer.getRemainingMs(clock),
      elapsedSec: global.FutsalTimer.getElapsedSeconds(clock),
      type: 'sub',
      playerId: benchPlayerId,
      playerInId: benchPlayerId,
      playerOutId: null,
      label: enterLabel,
      note: 'Completa quinteto',
      createdAt: now
    };

    pushUndo(match, enterLabel, ev.id, resolveEventActionParts(ev));
    ensureMatchStartedOnAction(match, false);

    const times = ensurePlayerTimes(live);
    times[benchPlayerId].stintMs = 0;

    live.benchIds.splice(benchIdx, 1);
    live.onCourtIds.push(benchPlayerId);
    if (live.onCourtIds.length === 1) {
      live.currentGoalkeeperId = benchPlayerId;
    } else if (inP && inP.position === 'Portero') {
      const currentGkP = live.onCourtIds[0] ? getPlayerById(live.onCourtIds[0]) : null;
      if (!currentGkP || currentGkP.position !== 'Portero') {
        const lastIdx = live.onCourtIds.length - 1;
        live.onCourtIds[lastIdx] = live.onCourtIds[0];
        live.onCourtIds[0] = benchPlayerId;
        live.currentGoalkeeperId = benchPlayerId;
      }
    }
    const penalties = ensurePenalties(live);
    if (penalties.length > 0) {
      const completedIdx = penalties.findIndex((p) => p.completed || p.remainingMs === 0);
      if (completedIdx >= 0) penalties.splice(completedIdx, 1);
      else penalties.shift();
    }
    if (live.onCourtIds.length >= 5) {
      live.penalties = [];
    }
    state.subEnteringId = null;

    if (!state.eventsByMatch[match.id]) state.eventsByMatch[match.id] = [];
    state.eventsByMatch[match.id].push(ev);

    notify('sub');
    const evSnapshot = clone(ev);
    persistMatchInBackground(match, () => global.FutsalDB.put('events', evSnapshot));
    return true;
  }

  // Promover a un jugador en pista a Portero (pasa siempre a la 1.ª fila)
  async function setCourtGoalkeeper(playerId) {
    const match = getActiveMatch();
    if (!match) return;
    const live = match.liveState;
    const idx = live.onCourtIds.indexOf(playerId);
    if (idx <= 0) return;

    const cardInfo = getPlayerCardCount(match.id, playerId);
    if (cardInfo.expelled) {
      global.FutsalUIKit.showToast('Jugador expulsado');
      return;
    }

    const gkP = getPlayerById(playerId);
    const gkLabel = gkP ? `Portero ${gkP.number} ${gkP.name}` : 'Cambio de portero en pista';

    consolidateRunningPlayerTimes(match, Date.now());
    pushUndo(match, gkLabel, null, {
      actionTitle: 'Portero en pista',
      playerText: formatPlayerTag(gkP) || 'Equipo'
    });
    const prevGk = live.onCourtIds[0];
    live.onCourtIds[0] = playerId;
    live.onCourtIds[idx] = prevGk;
    live.currentGoalkeeperId = playerId;
    state.subEnteringId = null;

    await persistMatch(match);
    notify('gk');
  }

  async function undoLastAction(options) {
    const match = getActiveMatch();
    const stack = match ? undoStacksByMatch[match.id] : null;
    if (!match || !Array.isArray(stack) || stack.length === 0) {
      return null;
    }
    const now = Date.now();
    const peek = stack[stack.length - 1];
    const isClockChangingUndo = peek.label === 'Cambio fase' || peek.label === 'Reinicio reloj';

    const beforeCourtIds = (match.liveState.onCourtIds || []).slice();
    let preservedClock = null;
    let preservedPlayerTimes = null;
    let preservedPossession = null;
    let preservedPenalties = null;

    if (!isClockChangingUndo) {
      consolidateRunningPlayerTimes(match, now);
      preservedClock = clone(match.liveState.clock);
      preservedPlayerTimes = clone(match.liveState.playerTimes || {});
      preservedPossession = clone(ensurePossession(match.liveState));
      preservedPenalties = clone(ensurePenalties(match.liveState));
    }

    const last = stack.pop();
    const prevClockBeforeAction = last.liveState && last.liveState.clock ? clone(last.liveState.clock) : null;

    match.status = last.status;
    match.liveState = last.liveState;

    // Si no estamos deshaciendo un reinicio/cambio de fase, conservar el tiempo real transcurrido
    // (salvo si la acción deshecha había arrancado el partido desde 'pre' o 'halftime')
    if (!isClockChangingUndo && preservedClock && last.status !== 'pre' && last.status !== 'halftime') {
      match.liveState.clock = preservedClock;
      const restoredPos = ensurePossession(match.liveState);
      if (preservedPossession) {
        restoredPos.usH1Ms = preservedPossession.usH1Ms;
        restoredPos.oppH1Ms = preservedPossession.oppH1Ms;
        restoredPos.usH2Ms = preservedPossession.usH2Ms;
        restoredPos.oppH2Ms = preservedPossession.oppH2Ms;
      }
      if (Array.isArray(preservedPenalties)) {
        const prevPensById = {};
        preservedPenalties.forEach((p) => {
          if (p && p.id) prevPensById[p.id] = p;
        });
        ensurePenalties(match.liveState).forEach((pen) => {
          if (pen && pen.id && prevPensById[pen.id]) {
            pen.remainingMs = prevPensById[pen.id].remainingMs;
            pen.completed = prevPensById[pen.id].completed;
          }
        });
      }
      const afterCourtIds = match.liveState.onCourtIds || [];
      const lineupChanged =
        beforeCourtIds.length !== afterCourtIds.length ||
        beforeCourtIds.some((id, idx) => id !== afterCourtIds[idx]);

      if (lineupChanged) {
        const prevRem = prevClockBeforeAction ? prevClockBeforeAction.remainingMs : preservedClock.remainingMs;
        const sameHalf = prevClockBeforeAction && prevClockBeforeAction.half === preservedClock.half;
        const deltaSinceAction = sameHalf ? Math.max(0, prevRem - preservedClock.remainingMs) : 0;
        if (deltaSinceAction > 0) {
          const times = ensurePlayerTimes(match.liveState);
          afterCourtIds.forEach((id) => {
            if (!times[id]) times[id] = { stintMs: 0, totalMs: 0 };
            times[id].stintMs += deltaSinceAction;
            times[id].totalMs += deltaSinceAction;
          });
        }
      } else if (preservedPlayerTimes) {
        match.liveState.playerTimes = preservedPlayerTimes;
      }
    } else if (match.liveState.clock) {
      match.liveState.clock.running = false;
      match.liveState.clock.lastStartedAt = null;
      if (last.status === 'pre' || last.status === 'halftime') {
        ensurePossession(match.liveState).activeOwner = null;
      }
    }

    let removedEventId = null;
    if (last.addedEventId) {
      removedEventId = last.addedEventId;
      const list = state.eventsByMatch[match.id] || [];
      state.eventsByMatch[match.id] = list.filter((e) => e.id !== removedEventId);
    }

    if (
      state.pinnedPlayerId &&
      (!(match.liveState.onCourtIds || []).includes(state.pinnedPlayerId) ||
        getPlayerCardCount(match.id, state.pinnedPlayerId).expelled)
    ) {
      state.pinnedPlayerId = null;
    }
    notify(options && options.light ? 'live' : 'undo');
    persistMatchInBackground(
      match,
      removedEventId ? () => global.FutsalDB.remove('events', removedEventId) : null
    );
    return last.label;
  }

  // Recalcular marcador, faltas y tiempos muertos tras editar/borrar un evento en Cronología
  async function recalculateMatchFromEvents(matchId) {
    const match = state.matches.find((m) => m.id === matchId);
    if (!match) return;
    const events = getMatchEvents(matchId);
    let teamScore = 0;
    let opponentScore = 0;
    const teamFouls = { half1: 0, half2: 0 };
    const opponentFouls = { half1: 0, half2: 0 };
    const timeouts = { teamH1: false, teamH2: false, oppH1: false, oppH2: false };

    events.forEach((ev) => {
      if (ev.type === 'goal') teamScore += 1;
      if (ev.type === 'goal_conceded') opponentScore += 1;
      if (ev.type === 'foul_against') {
        if (ev.half === 2) teamFouls.half2 += 1;
        else teamFouls.half1 += 1;
      }
      if (ev.type === 'foul_for') {
        if (ev.half === 2) opponentFouls.half2 += 1;
        else opponentFouls.half1 += 1;
      }
      if (ev.type === 'timeout') {
        const key = (ev.teamSide === 'opp' ? 'opp' : 'team') + (ev.half === 2 ? 'H2' : 'H1');
        timeouts[key] = true;
      }
    });

    match.liveState.teamScore = teamScore;
    match.liveState.opponentScore = opponentScore;
    match.liveState.teamFouls = teamFouls;
    match.liveState.opponentFouls = opponentFouls;
    match.liveState.timeouts = timeouts;
    if (Array.isArray(match.liveState.penalties) && match.liveState.penalties.length > 0) {
      match.liveState.penalties = match.liveState.penalties.filter(
        (pen) => pen && pen.playerId && getPlayerCardCount(matchId, pen.playerId).expelled
      );
    }
    undoStacksByMatch[matchId] = [];
    await persistMatch(match);
    notify('recalc');
  }

  async function deleteEvent(matchId, eventId) {
    const list = state.eventsByMatch[matchId] || [];
    state.eventsByMatch[matchId] = list.filter((e) => e.id !== eventId);
    await queueMatchDbTask(matchId, () => global.FutsalDB.remove('events', eventId));
    await recalculateMatchFromEvents(matchId);
    notify('timeline');
  }

  function reconstructOnCourtIdsAtEvent(match, targetEvent) {
    const court = match && match.squad && Array.isArray(match.squad.starters)
      ? match.squad.starters.slice(0, 5)
      : [];
    const events = getMatchEvents(match.id);
    const yellows = {};
    for (let i = 0; i < events.length; i += 1) {
      const item = events[i];
      if (!item || item.id === targetEvent.id) break;
      if (item.type === 'sub') {
        if (item.playerOutId) {
          const outIdx = court.indexOf(item.playerOutId);
          if (outIdx >= 0) {
            if (item.playerInId) court[outIdx] = item.playerInId;
            else court.splice(outIdx, 1);
          } else if (item.playerInId && !court.includes(item.playerInId)) {
            court.push(item.playerInId);
          }
        } else if (item.playerInId && !court.includes(item.playerInId)) {
          court.push(item.playerInId);
        }
      } else if (item.type === 'card_red' && item.playerId) {
        const rIdx = court.indexOf(item.playerId);
        if (rIdx >= 0) court.splice(rIdx, 1);
      } else if (item.type === 'card_yellow' && item.playerId) {
        yellows[item.playerId] = (yellows[item.playerId] || 0) + 1;
        if (yellows[item.playerId] >= 2) {
          const yIdx = court.indexOf(item.playerId);
          if (yIdx >= 0) court.splice(yIdx, 1);
        }
      } else if ((item.type === 'goal' || item.type === 'goal_conceded') && Array.isArray(item.onCourtIds) && item.onCourtIds.length > 0) {
        court.length = 0;
        item.onCourtIds.slice(0, 5).forEach((id) => court.push(id));
      }
    }
    return court.slice(0, 5);
  }

  async function updateEvent(matchId, eventId, patch) {
    const match = state.matches.find((m) => m.id === matchId);
    const list = state.eventsByMatch[matchId] || [];
    const ev = list.find((e) => e.id === eventId);
    if (!ev) return;
    Object.assign(ev, patch);
    if (ev.type === 'goal' || ev.type === 'goal_conceded') {
      if (!Array.isArray(ev.onCourtIds) || ev.onCourtIds.length === 0) {
        ev.onCourtIds = match ? reconstructOnCourtIdsAtEvent(match, ev) : [];
      }
    } else {
      ev.onCourtIds = null;
    }
    ev.label = buildEventLabel(ev);
    const evSnapshot = clone(ev);
    await queueMatchDbTask(matchId, () => global.FutsalDB.put('events', evSnapshot));
    await recalculateMatchFromEvents(matchId);
    notify('timeline');
  }

  function toggleMultiSubMode(val) {
    state.multiSubMode = typeof val === 'boolean' ? val : !state.multiSubMode;
    if (!state.multiSubMode) {
      state.subEnteringId = null;
    }
    notify('sub_select');
  }

  function setPinnedPlayer(playerId) {
    state.pinnedPlayerId = playerId || null;
    notify('pin_select');
  }

  function togglePinnedPlayer(playerId) {
    const match = getActiveMatch();
    if (!match || !playerId) {
      state.pinnedPlayerId = null;
      notify('pin_select');
      return;
    }
    const cInfo = getPlayerCardCount(match.id, playerId);
    if (cInfo.expelled || !(match.liveState.onCourtIds || []).includes(playerId)) {
      return;
    }
    state.pinnedPlayerId = state.pinnedPlayerId === playerId ? null : playerId;
    notify('pin_select');
  }

  function getPlayerById(id) {
    return state.players.find((p) => p.id === id) || null;
  }

  function setView(viewName) {
    state.activeView = viewName;
    notify('view');
  }

  global.FutsalState = {
    state,
    uid,
    init,
    subscribe,
    notify,
    getActiveMatch,
    getMatchEvents,
    getPlayerById,
    stripHashFromNumber,
    getPlayerStatus,
    getActiveHalfForDisplay,
    getPlayerCardCount,
    getPlayerLiveTime,
    getLivePossession,
    getLivePenalties,
    getHalftimeRemainingMs,
    saveTeamSettings,
    savePlayer,
    deletePlayer,
    setPlayerStatus,
    updatePlayerNotes,
    togglePlayerActive,
    hasPlayerHistory,
    createMatch,
    updateMatchInfo,
    getSeasonBaseline,
    hasSeasonBaseline,
    saveSeasonBaseline,
    isMatchAway,
    isTrackPassesEnabled,
    deleteMatch,
    setActiveMatch,
    getUndoCount,
    getLastActionInfo,
    startClock,
    pauseClock,
    toggleClock,
    togglePossessionOwner,
    resetCurrentHalfClock,
    adjustClockSeconds,
    setExactClock,
    setMatchPhase,
    finishFirstHalfAuto,
    toggleHalftimeTimer,
    adjustHalftimeTimer,
    setHalftimeTimerMinutes,
    closeHalftimeOverlay,
    recordQuickCounter,
    adjustMatchCounter,
    recordEvent,
    requestTimeout,
    assignPlayerToEvent,
    performSubstitution,
    enterCourtFromBench,
    setCourtGoalkeeper,
    undoLastAction,
    deleteEvent,
    updateEvent,
    setPinnedPlayer,
    togglePinnedPlayer,
    toggleMultiSubMode,
    setView
  };
})(window);

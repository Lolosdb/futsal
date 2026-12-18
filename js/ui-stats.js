(function (global) {
  'use strict';

  let scopeMode = 'season'; // 'season' | 'match'
  let playerTab = 'summary'; // 'summary' | 'attack' | 'passing' | 'defense' | 'all'
  let sortKey = 'number';
  let sortDir = 'asc'; // 'asc' | 'desc'
  let selectedMatchId = null;
  let returnView = null; // 'matches' | 'live' | null
  let pendingScrollTarget = null; // 'players' | null

  function getStatsIconSvg(kind) {
    const attrs = 'width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
    if (kind === 'chart') {
      return `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="20" x2="18" y2="10"></line><line x1="12" y1="20" x2="12" y2="4"></line><line x1="6" y1="20" x2="6" y2="14"></line></svg>`;
    }
    if (kind === 'history') {
      return `<svg ${attrs}><path d="M12 8v4l3 3"></path><circle cx="12" cy="12" r="9"></circle></svg>`;
    }
    if (kind === 'download') {
      return `<svg ${attrs}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>`;
    }
    if (kind === 'goal') {
      return `<svg ${attrs}><circle cx="12" cy="12" r="9"></circle><circle cx="12" cy="12" r="3"></circle></svg>`;
    }
    if (kind === 'assist') {
      return `<svg ${attrs}><path d="M7 17L17 7"></path><polyline points="8 7 17 7 17 16"></polyline></svg>`;
    }
    if (kind === 'clock') {
      return `<svg ${attrs}><circle cx="12" cy="13" r="8"></circle><path d="M12 9v4l2.5 1.5"></path><path d="M9 2h6"></path></svg>`;
    }
    if (kind === 'shield') {
      return `<svg ${attrs}><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path></svg>`;
    }
    if (kind === 'pass') {
      return `<svg ${attrs}><polyline points="17 1 21 5 17 9"></polyline><path d="M3 11V9a4 4 0 0 1 4-4h14"></path><polyline points="7 23 3 19 7 15"></polyline><path d="M21 13v2a4 4 0 0 1-4 4H3"></path></svg>`;
    }
    if (kind === 'shot') {
      return `<svg ${attrs}><circle cx="12" cy="12" r="9"></circle><line x1="12" y1="3" x2="12" y2="8"></line><line x1="12" y1="16" x2="12" y2="21"></line><line x1="3" y1="12" x2="8" y2="12"></line><line x1="16" y1="12" x2="21" y2="12"></line></svg>`;
    }
    if (kind === 'dribble') {
      return `<svg ${attrs}><polyline points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polyline></svg>`;
    }
    if (kind === 'plusminus') {
      return `<svg ${attrs}><polyline points="23 6 13.5 15.5 8.5 10.5 1 18"></polyline><polyline points="17 6 23 6 23 12"></polyline></svg>`;
    }
    return '';
  }

  function openMatchStats(matchId, section, fromView) {
    scopeMode = 'match';
    selectedMatchId = matchId || null;
    pendingScrollTarget = section === 'players' ? 'players' : null;
    returnView = fromView || null;
    global.FutsalState.setView('stats');
  }

  function resetNavigationState() {
    scopeMode = 'season';
    pendingScrollTarget = null;
    returnView = null;
  }

  function pctNum(part, total) {
    if (!total) return 0;
    return Math.round((part / total) * 100);
  }

  function pct(part, total) {
    if (!total) return '—';
    return pctNum(part, total) + '%';
  }

  function getPosKey(position) {
    const pos = String(position || '').toLowerCase();
    if (pos.includes('portero')) return 'gk';
    if (pos.includes('cierre')) return 'fixo';
    if (pos.includes('ala')) return 'ala';
    if (pos.includes('pívot') || pos.includes('pivot')) return 'pivot';
    return 'default';
  }

  function buildStatsDataset(matchesToProcess, options) {
    const opts = options || {};
    const includeBaseline = Boolean(opts.includeBaseline);
    const { players } = global.FutsalState.state;
    const { getMatchEvents, getPlayerLiveTime } = global.FutsalState;

    const playerRows = {};
    const createEmptyRow = (playerObj) => ({
      player: playerObj,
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
      recoveries: 0,
      foulsCommitted: 0,
      foulsReceived: 0,
      yellow: 0,
      red: 0,
      saves: 0,
      goalsConceded: 0
    });

    players.forEach((p) => {
      playerRows[p.id] = createEmptyRow(p);
    });

    const ensureRow = (id) => {
      if (!id) return null;
      if (!playerRows[id]) {
        playerRows[id] = createEmptyRow({
          id,
          number: '?',
          name: 'Jugador eliminado',
          position: '—',
          deleted: true
        });
      }
      return playerRows[id];
    };

    const team = {
      matches: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      goalsFor: 0,
      goalsAgainst: 0,
      liveGoalsFor: 0,
      liveGoalsAgainst: 0,
      goalsForH1: 0,
      goalsForH2: 0,
      goalsAgainstH1: 0,
      goalsAgainstH2: 0,
      foulsForH1: 0,
      foulsForH2: 0,
      foulsAgainstH1: 0,
      foulsAgainstH2: 0,
      cornersFor: 0,
      cornersAgainst: 0,
      passesOk: 0,
      passesFail: 0,
      passesMatches: 0,
      turnovers: 0,
      shotsOn: 0,
      shotsOff: 0,
      dribbleOk: 0,
      recoveries: 0,
      saves: 0,
      possession: {
        usH1Ms: 0,
        oppH1Ms: 0,
        usH2Ms: 0,
        oppH2Ms: 0,
        usMs: 0,
        oppMs: 0,
        totalMs: 0,
        matches: 0
      }
    };

    matchesToProcess.forEach((match) => {
      const live = match.liveState;
      const events = getMatchEvents(match.id)
        .slice()
        .sort((a, b) => {
          if (a.half !== b.half) return a.half - b.half;
          if (a.elapsedSec !== b.elapsedSec) return a.elapsedSec - b.elapsedSec;
          return (a.createdAt || 0) - (b.createdAt || 0);
        });
      const timeIds = new Set(
        Object.keys(live.playerTimes || {})
          .concat(live.onCourtIds || [])
          .concat(live.benchIds || [])
      );
      let hasRecordedTime = false;
      timeIds.forEach((id) => {
        const t = getPlayerLiveTime(match, id);
        if (t.totalMs > 0) {
          hasRecordedTime = true;
          const row = ensureRow(id);
          if (row) row.totalMs += t.totalMs;
        }
      });

      const gfVal = Number(live.teamScore) || 0;
      const gaVal = Number(live.opponentScore) || 0;
      const isPlayed = match.status !== 'pre' || gfVal > 0 || gaVal > 0 || events.length > 0 || hasRecordedTime;
      if (isPlayed) {
        team.matches += 1;
        const gf = gfVal;
        const ga = gaVal;
        if (gf > ga) team.wins += 1;
        else if (gf < ga) team.losses += 1;
        else team.draws += 1;
      }

      team.goalsFor += gfVal;
      team.goalsAgainst += gaVal;
      team.liveGoalsFor += gfVal;
      team.liveGoalsAgainst += gaVal;

      const participated = new Set(
        isPlayed && match.squad && match.squad.starters ? match.squad.starters : []
      );
      if (hasRecordedTime) {
        timeIds.forEach((id) => {
          if (getPlayerLiveTime(match, id).totalMs > 0) participated.add(id);
        });
      }
      events.forEach((ev) => {
        if (ev.type === 'sub' && ev.playerInId) {
          participated.add(ev.playerInId);
          const row = ensureRow(ev.playerInId);
          if (row) row.subsIn += 1;
        }
        if (
          isPlayed &&
          ev.playerId &&
          (ev.type === 'goal' ||
            ev.type === 'shot_on' ||
            ev.type === 'shot_off' ||
            ev.type === 'dribble_ok' ||
            ev.type === 'recovery' ||
            ev.type === 'save' ||
            ev.type === 'foul_for' ||
            ev.type === 'foul_against')
        ) {
          participated.add(ev.playerId);
        }
        if (isPlayed && ev.type === 'goal' && ev.assistPlayerId) {
          participated.add(ev.assistPlayerId);
        }
      });
      participated.forEach((pId) => {
        const row = ensureRow(pId);
        if (row) {
          row.matchesPlayed += 1;
          row.liveMatchesPlayed += 1;
        }
      });

      const c = live.counters || {};
      let matchPassesTotal = 0;
      const matchPassPlayers = new Set();
      Object.entries(c.passesOk || {}).forEach(([id, v]) => {
        if (!v) return;
        matchPassesTotal += v;
        matchPassPlayers.add(id);
        team.passesOk += v;
        const row = ensureRow(id);
        if (row) row.passesOk += v;
      });
      Object.entries(c.passesFail || {}).forEach(([id, v]) => {
        if (!v) return;
        matchPassesTotal += v;
        matchPassPlayers.add(id);
        team.passesFail += v;
        const row = ensureRow(id);
        if (row) row.passesFail += v;
      });
      if (matchPassesTotal > 0) {
        team.passesMatches += 1;
        const passParticipants = new Set(participated);
        matchPassPlayers.forEach((id) => passParticipants.add(id));
        passParticipants.forEach((pId) => {
          const row = ensureRow(pId);
          if (row) row.passesMatches += 1;
        });
      }
      Object.entries(c.turnovers || {}).forEach(([id, v]) => {
        if (!v) return;
        team.turnovers += v;
        const row = ensureRow(id);
        if (row) row.turnovers += v;
      });

      if (global.FutsalState && typeof global.FutsalState.getLivePossession === 'function') {
        const poss = global.FutsalState.getLivePossession(match);
        if (poss && poss.totalMs > 0) {
          team.possession.usH1Ms += poss.usH1Ms;
          team.possession.oppH1Ms += poss.oppH1Ms;
          team.possession.usH2Ms += poss.usH2Ms;
          team.possession.oppH2Ms += poss.oppH2Ms;
          team.possession.usMs += poss.usMs;
          team.possession.oppMs += poss.oppMs;
          team.possession.totalMs += poss.totalMs;
          team.possession.matches += 1;
        }
      }

      const simCourt = new Set(match.squad && match.squad.starters ? match.squad.starters : []);
      const simYellows = {};
      events.forEach((ev) => {
        if (ev.type === 'sub') {
          if (ev.playerOutId) simCourt.delete(ev.playerOutId);
          if (ev.playerInId) simCourt.add(ev.playerInId);
        } else if (ev.type === 'card_red' && ev.playerId) {
          simCourt.delete(ev.playerId);
        } else if (ev.type === 'card_yellow' && ev.playerId) {
          simYellows[ev.playerId] = (simYellows[ev.playerId] || 0) + 1;
          if (simYellows[ev.playerId] >= 2) simCourt.delete(ev.playerId);
        }

        const pr = ev.playerId ? ensureRow(ev.playerId) : null;
        if (ev.type === 'goal') {
          if (ev.half === 2) team.goalsForH2 += 1;
          else team.goalsForH1 += 1;
          team.shotsOn += 1;
          if (pr) {
            pr.goals += 1;
            pr.shotsOn += 1;
          }
          if (ev.assistPlayerId) {
            const ar = ensureRow(ev.assistPlayerId);
            if (ar) ar.assists += 1;
          }
          const courtList = Array.isArray(ev.onCourtIds) ? ev.onCourtIds : Array.from(simCourt);
          courtList.forEach((id) => {
            const row = ensureRow(id);
            if (row) row.plusMinus += 1;
          });
        } else if (ev.type === 'goal_conceded') {
          if (ev.half === 2) team.goalsAgainstH2 += 1;
          else team.goalsAgainstH1 += 1;
          if (pr) pr.goalsConceded += 1;
          const courtList = Array.isArray(ev.onCourtIds) ? ev.onCourtIds : Array.from(simCourt);
          courtList.forEach((id) => {
            const row = ensureRow(id);
            if (row) row.plusMinus -= 1;
          });
        } else if (ev.type === 'shot_on') {
          team.shotsOn += 1;
          if (pr) pr.shotsOn += 1;
        } else if (ev.type === 'shot_off') {
          team.shotsOff += 1;
          if (pr) pr.shotsOff += 1;
        } else if (ev.type === 'dribble_ok') {
          team.dribbleOk += 1;
          if (pr) pr.dribbleOk += 1;
        } else if (ev.type === 'recovery') {
          team.recoveries += 1;
          if (pr) pr.recoveries += 1;
        } else if (ev.type === 'save') {
          team.saves += 1;
          if (pr) pr.saves += 1;
        } else if (ev.type === 'card_yellow') {
          if (pr) pr.yellow += 1;
        } else if (ev.type === 'card_red') {
          if (pr) pr.red += 1;
        } else if (ev.type === 'corner_for') {
          team.cornersFor += 1;
        } else if (ev.type === 'corner_against') {
          team.cornersAgainst += 1;
        } else if (ev.type === 'foul_for') {
          if (ev.half === 2) team.foulsForH2 += 1;
          else team.foulsForH1 += 1;
          if (pr) pr.foulsReceived += 1;
        } else if (ev.type === 'foul_against') {
          if (ev.half === 2) team.foulsAgainstH2 += 1;
          else team.foulsAgainstH1 += 1;
          if (pr) pr.foulsCommitted += 1;
        }
      });
    });

    // Sumar datos previos de temporada (jornadas anteriores al uso de la app) solo en vista global Temporada
    if (includeBaseline && global.FutsalState && typeof global.FutsalState.getSeasonBaseline === 'function') {
      const baseline = global.FutsalState.getSeasonBaseline();
      const bt = baseline.team || {};
      const baseWins = Number(bt.wins) || 0;
      const baseDraws = Number(bt.draws) || 0;
      const baseLosses = Number(bt.losses) || 0;
      team.wins += baseWins;
      team.draws += baseDraws;
      team.losses += baseLosses;
      team.matches += baseWins + baseDraws + baseLosses;
      team.goalsFor += Number(bt.goalsFor) || 0;
      team.goalsAgainst += Number(bt.goalsAgainst) || 0;

      Object.entries(baseline.players || {}).forEach(([pId, bp]) => {
        if (!bp) return;
        const starts = Number(bp.starts) || 0;
        const subs = Number(bp.subs) || 0;
        const goals = Number(bp.goals) || 0;
        const assists = Number(bp.assists) || 0;
        const yellow = Number(bp.yellow) || 0;
        const red = Number(bp.red) || 0;
        const hasAny = starts + subs + goals + assists + yellow + red > 0;
        const row = playerRows[pId] || (hasAny ? ensureRow(pId) : null);
        if (!row) return;
        row.matchesPlayed += starts + subs;
        row.subsIn += subs;
        row.goals += goals;
        row.assists += assists;
        row.yellow += yellow;
        row.red += red;
      });
    }

    return {
      team,
      rows: Object.values(playerRows).sort((a, b) => {
        if (a.player.deleted && !b.player.deleted) return 1;
        if (!a.player.deleted && b.player.deleted) return -1;
        return Number(a.player.number || 999) - Number(b.player.number || 999);
      })
    };
  }

  function getSortValue(r, key) {
    if (key === 'number') return Number(r.player.number || 999);
    if (key === 'name') return String(r.player.name || '').toLowerCase();
    if (key === 'passPct') return r.passesOk + r.passesFail > 0 ? pctNum(r.passesOk, r.passesOk + r.passesFail) : -1;
    if (key === 'shotPct') return r.shotsOn + r.shotsOff > 0 ? pctNum(r.shotsOn, r.shotsOn + r.shotsOff) : -1;
    if (key === 'cards') return r.yellow + r.red * 3;
    return Number(r[key] || 0);
  }

  function sortRows(rows) {
    return rows.slice().sort((a, b) => {
      if (a.player.deleted && !b.player.deleted) return 1;
      if (!a.player.deleted && b.player.deleted) return -1;
      const va = getSortValue(a, sortKey);
      const vb = getSortValue(b, sortKey);
      let cmp = 0;
      if (typeof va === 'string' && typeof vb === 'string') {
        cmp = va.localeCompare(vb);
      } else {
        cmp = va - vb;
      }
      if (cmp === 0) {
        return Number(a.player.number || 999) - Number(b.player.number || 999);
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }

  function formatDisplayDate(iso) {
    const s = String(iso || '').trim();
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : s || '—';
  }

  function parseHexRgb(hex) {
    const clean = String(hex || '').replace('#', '').trim();
    if (clean.length !== 6) return null;
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if ([r, g, b].some((n) => Number.isNaN(n))) return null;
    return [r, g, b];
  }

  function hexLuminance(hex) {
    const rgb = parseHexRgb(hex);
    if (!rgb) return null;
    return (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255;
  }

  function pickAccentHex(shirt, shorts) {
    const sLum = hexLuminance(shirt);
    if (sLum !== null) {
      if (sLum <= 0.85) return shirt;
      const shLum = hexLuminance(shorts);
      if (shLum !== null && shLum <= 0.85) return shorts;
      return '#64748B';
    }
    const shLum = hexLuminance(shorts);
    if (shLum !== null && shLum <= 0.85) return shorts;
    return '#2563EB';
  }

  function getMatchAccentColors(settings, match) {
    const usHex = pickAccentHex(settings && settings.shirtColor, settings && settings.shortsColor);
    let oppHex = pickAccentHex(match && match.opponentColor, match && match.opponentShortsColor);
    const u = parseHexRgb(usHex) || [37, 99, 235];
    const o = parseHexRgb(oppHex) || [100, 116, 139];
    const dist = Math.hypot((u[0] - o[0]) / 255, (u[1] - o[1]) / 255, (u[2] - o[2]) / 255) / Math.sqrt(3);
    if (dist < 0.18) {
      oppHex = usHex.toUpperCase() === '#64748B' ? '#DC2626' : '#64748B';
    }
    return { usHex, oppHex };
  }

  function computeFallbackEfficiency(team) {
    const passTot = team.passesOk + team.passesFail;
    const shotTot = team.shotsOn + team.shotsOff;
    const efGf = typeof team.liveGoalsFor === 'number' ? team.liveGoalsFor : team.goalsFor;
    const efGa = typeof team.liveGoalsAgainst === 'number' ? team.liveGoalsAgainst : team.goalsAgainst;
    const saveTot = team.saves + efGa;
    return {
      passPct: passTot > 0 ? `${pctNum(team.passesOk, passTot)}%` : '—',
      shotsOnPct: shotTot > 0 ? `${pctNum(team.shotsOn, shotTot)}%` : '—',
      conversion: shotTot > 0 ? `${pctNum(efGf, shotTot)}%` : '—',
      shotsPerGoal: shotTot > 0 && efGf > 0 ? (shotTot / efGf).toFixed(1) : '—',
      savePct: saveTot > 0 ? `${pctNum(team.saves, saveTot)}%` : '—',
      recVsTurn: `${team.recoveries} / ${team.turnovers}`
    };
  }

  function getLeaderMeta(title) {
    const map = {
      'Más goles': { icon: 'goal', accent: 'is-blue' },
      'Más asistencias': { icon: 'assist', accent: 'is-green' },
      'Más pases buenos': { icon: 'pass', accent: 'is-teal' },
      'Más recuperaciones': { icon: 'shield', accent: 'is-violet' },
      'Más tiros': { icon: 'shot', accent: 'is-blue' },
      'Más minutos': { icon: 'clock', accent: 'is-slate' },
      'Más regates': { icon: 'dribble', accent: 'is-amber' },
      'Mejor +/-': { icon: 'plusminus', accent: 'is-green' },
      'Más paradas': { icon: 'shield', accent: 'is-violet' }
    };
    return map[title] || { icon: 'chart', accent: 'is-slate' };
  }

  function enrichLeadersList(leaders, rows, isSeason) {
    const list = Array.isArray(leaders) ? leaders.map((it) => ({ ...it })) : [];
    if (!isSeason && !list.some((it) => it.title === 'Más minutos')) {
      let maxMs = 0;
      let winners = [];
      (rows || []).forEach((r) => {
        if (r.player.deleted || r.player.active === false) return;
        if (r.totalMs > maxMs) {
          maxMs = r.totalMs;
          winners = [r];
        } else if (r.totalMs === maxMs && maxMs > 0) {
          winners.push(r);
        }
      });
      if (winners.length > 0 && maxMs > 0) {
        const names = winners.map((r) => `${r.player.number} ${r.player.name}`);
        const playersText =
          names.length <= 2 ? names.join(' / ') : `${names[0]} / ${names[1]} y ${names.length - 2} más`;
        const minEntry = {
          title: 'Más minutos',
          players: playersText,
          playerIds: winners.map((r) => r.player.id),
          value: global.FutsalTimer.formatElapsedClock(maxMs)
        };
        const shotsIdx = list.findIndex((it) => it.title === 'Más tiros');
        if (shotsIdx >= 0) {
          list.splice(shotsIdx + 1, 0, minEntry);
        } else {
          list.push(minEntry);
        }
      }
    }
    return list;
  }

  function renderLeadersSectionHtml(leaders, rows, isSeason) {
    const { escapeHtml, renderJerseySVG } = global.FutsalUIKit;
    const kitOpts = global.FutsalUIKit.getKitJerseyOptions(global.FutsalState.state.settings);
    const rowsById = {};
    (rows || []).forEach((r) => {
      if (r && r.player && r.player.id) rowsById[r.player.id] = r;
    });

    const items = enrichLeadersList(leaders, rows, isSeason);
    const title = isSeason ? 'Destacados de Temporada' : 'Destacados del Partido';
    const subtitle = isSeason
      ? 'Líderes acumulados en cada categoría · Pulsa una tarjeta con un jugador único para abrir su ficha'
      : 'Líderes individuales del partido · Pulsa una tarjeta con un jugador único para abrir su ficha';

    return `
      <div class="card stats-section-card stats-leaders-section">
        <div class="stats-section-head">
          <div>
            <h3 class="stats-section-title">${title}</h3>
            <div class="card-subtitle">${subtitle}</div>
          </div>
        </div>
        ${
          items.length === 0
            ? `<div class="stats-empty-note">Sin datos destacados registrados todavía.</div>`
            : `<div class="stats-leaders-grid-all">
                ${items
                  .map((item) => {
                    const meta = getLeaderMeta(item.title);
                    const ids = Array.isArray(item.playerIds) ? item.playerIds : [];
                    const singleId = ids.length === 1 ? ids[0] : null;
                    const singleRow = singleId ? rowsById[singleId] : null;
                    const pl = singleRow ? singleRow.player : null;
                    const clickable = Boolean(pl && !pl.deleted);
                    const isGk = pl ? getPosKey(pl.position) === 'gk' : false;
                    const tag = clickable ? 'button' : 'div';
                    const attrs = clickable ? `type="button" data-open-stats-player="${pl.id}"` : '';
                    const isTie = ids.length > 1;
                    return `
                      <${tag} class="stats-leader-card ${clickable ? 'is-clickable' : ''}" ${attrs}>
                        <div class="stats-leader-head">
                          <span class="stats-leader-badge ${meta.accent}">${getStatsIconSvg(meta.icon)}</span>
                          <span class="stats-leader-title">${escapeHtml(item.title)}</span>
                          ${isTie ? '<span class="stats-leader-tie-chip">Empate</span>' : ''}
                        </div>
                        <div class="stats-leader-body">
                          ${
                            pl
                              ? `<span class="stats-leader-jersey">
                                  ${renderJerseySVG(pl.number, {
                                    isGoalkeeper: isGk,
                                    shirtColor: kitOpts.shirtColor,
                                    numberColor: kitOpts.numberColor,
                                    gkShirtColor: kitOpts.gkShirtColor,
                                    gkNumberColor: kitOpts.gkNumberColor,
                                    extraClass: 'jersey-svg-mini'
                                  })}
                                </span>`
                              : ''
                          }
                          <span class="stats-leader-name" title="${escapeHtml(item.players)}">${escapeHtml(item.players)}</span>
                          <span class="stats-leader-pill ${meta.accent}">${escapeHtml(item.value)}</span>
                        </div>
                      </${tag}>
                    `;
                  })
                  .join('')}
              </div>`
        }
        ${
          isSeason
            ? `<div class="stats-section-note">Totales acumulados de temporada; entre paréntesis aparece la media por partido jugado (<strong>/PJ</strong>).</div>`
            : ''
        }
      </div>
    `;
  }

  function renderEfficiencyHtml(efficiency, isSeason) {
    const { escapeHtml } = global.FutsalUIKit;
    const eff = efficiency || {};
    const cards = [
      {
        label: 'Acierto de pase',
        val: eff.passPct || '—',
        desc: 'Porcentaje de pases completados sobre el total intentado'
      },
      {
        label: 'Tiros a puerta (%)',
        val: eff.shotsOnPct || '—',
        desc: 'Porcentaje de nuestros disparos que van entre los tres palos'
      },
      {
        label: 'Conversión (goles/tiros)',
        val: eff.conversion || '—',
        desc: 'Goles marcados respecto al total de tiros realizados'
      },
      {
        label: 'Tiros por gol',
        val: eff.shotsPerGoal || '—',
        desc: 'Media de lanzamientos necesarios para anotar un gol'
      },
      {
        label: '% de paradas',
        val: eff.savePct || '—',
        desc: 'Paradas del portero sobre tiros recibidos a puerta'
      },
      {
        label: 'Recup. / pérdidas',
        val: eff.recVsTurn || '0 / 0',
        desc: 'Balance entre balones recuperados y pérdidas cometidas'
      }
    ];

    return `
      <div class="card stats-section-card" id="stats-sec-efficiency">
        <div class="stats-section-head">
          <div>
            <h3 class="stats-section-title">${isSeason ? 'Eficiencia Global' : 'Eficiencia del Partido'}</h3>
            <div class="card-subtitle">Ratios de precisión, puntería, eficacia ofensiva y solvencia defensiva${
              isSeason && global.FutsalState && typeof global.FutsalState.hasSeasonBaseline === 'function' && global.FutsalState.hasSeasonBaseline()
                ? ' · Calculado sobre partidos registrados en la app'
                : ''
            }</div>
          </div>
        </div>
        <div class="stats-eff-grid">
          ${cards
            .map(
              (c) => `
                <div class="stats-eff-card">
                  <span class="stats-eff-label">${escapeHtml(c.label)}</span>
                  <strong class="stats-eff-val">${escapeHtml(c.val)}</strong>
                  <span class="stats-eff-desc">${escapeHtml(c.desc)}</span>
                </div>
              `
            )
            .join('')}
        </div>
      </div>
    `;
  }

  function renderComparisonAndContextHtml(opts) {
    const { escapeHtml, renderJerseySVG } = global.FutsalUIKit;
    const {
      isSeason,
      team,
      settings,
      matchForScope,
      seasonAnalysis,
      matchReportData
    } = opts;
    const teamName = settings.teamName || 'Nuestro Equipo';
    const accents = getMatchAccentColors(settings, matchForScope);

    let leftName = teamName;
    let rightName = 'Rivales';
    let leftColor = accents.usHex;
    let rightColor = '#64748B';
    let isAway = false;

    if (!isSeason && matchForScope) {
      isAway = global.FutsalState.isMatchAway(matchForScope);
      leftName = isAway ? (matchForScope.opponentName || 'Rival') : teamName;
      rightName = isAway ? teamName : (matchForScope.opponentName || 'Rival');
      leftColor = isAway ? accents.oppHex : accents.usHex;
      rightColor = isAway ? accents.usHex : accents.oppHex;
    }

    const orient = (usVal, oppVal) => (!isSeason && isAway ? { l: oppVal, r: usVal } : { l: usVal, r: oppVal });
    const efGaComp = typeof team.liveGoalsAgainst === 'number' ? team.liveGoalsAgainst : team.goalsAgainst;
    const compRows = [
      { label: 'Goles', ...orient(team.goalsFor, team.goalsAgainst), fmt: (v) => String(v) },
      { label: 'Tiros a puerta*', ...orient(team.shotsOn, team.saves + efGaComp), fmt: (v) => String(v) },
      { label: 'Córners', ...orient(team.cornersFor, team.cornersAgainst), fmt: (v) => String(v) },
      {
        label: 'Faltas cometidas',
        ...orient(team.foulsAgainstH1 + team.foulsAgainstH2, team.foulsForH1 + team.foulsForH2),
        fmt: (v) => String(v)
      }
    ];
    if (team.possession && team.possession.totalMs > 0) {
      const usPos = pctNum(team.possession.usMs, team.possession.totalMs);
      const oppPos = 100 - usPos;
      compRows.push({
        label: isSeason ? 'Posesión media (%)' : 'Posesión (%)',
        ...orient(usPos, oppPos),
        fmt: (v) => `${v}%`
      });
    }

    const compHtml = `
      <div class="card stats-section-card">
        <div class="stats-section-head">
          <div>
            <h3 class="stats-section-title">${isSeason ? 'Nosotros vs Rivales (Acumulado)' : 'Nosotros vs Rival'}</h3>
            <div class="card-subtitle">Comparativa directa de volumen ofensivo, faltas y posesión</div>
          </div>
        </div>
        <div class="stats-vs-legend">
          <span class="stats-vs-side is-left">
            <span class="stats-vs-swatch" style="background:${escapeHtml(leftColor)};"></span>
            <span class="stats-vs-name">${escapeHtml(leftName)}</span>
          </span>
          <span class="stats-vs-side is-right">
            <span class="stats-vs-name">${escapeHtml(rightName)}</span>
            <span class="stats-vs-swatch" style="background:${escapeHtml(rightColor)};"></span>
          </span>
        </div>
        <div class="stats-vs-rows">
          ${compRows
            .map((cr) => {
              const mx = Math.max(cr.l, cr.r, 1);
              const lPct = Math.round((cr.l / mx) * 100);
              const rPct = Math.round((cr.r / mx) * 100);
              return `
                <div class="stats-vs-row">
                  <strong class="stats-vs-val is-left">${escapeHtml(cr.fmt(cr.l))}</strong>
                  <div class="stats-vs-bar-left">
                    <span class="stats-vs-fill" style="width:${lPct}%; background:${escapeHtml(leftColor)};"></span>
                  </div>
                  <span class="stats-vs-metric">${escapeHtml(cr.label)}</span>
                  <div class="stats-vs-bar-right">
                    <span class="stats-vs-fill" style="width:${rPct}%; background:${escapeHtml(rightColor)};"></span>
                  </div>
                  <strong class="stats-vs-val is-right">${escapeHtml(cr.fmt(cr.r))}</strong>
                </div>
              `;
            })
            .join('')}
        </div>
        <div class="stats-section-note">
          * Tiros a puerta ${isSeason ? 'de los rivales = paradas de nuestros porteros + goles encajados en partidos registrados en la app.' : 'del rival = paradas de nuestro portero + goles encajados.'}
        </div>
      </div>
    `;

    let contextHtml = '';
    if (isSeason) {
      const venueSplit = (seasonAnalysis && seasonAnalysis.venueSplit) || [
        { label: 'Local', pj: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0 },
        { label: 'Visitante', pj: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0 }
      ];
      contextHtml = `
        <div class="card stats-section-card">
          <div class="stats-section-head">
            <div>
              <h3 class="stats-section-title">Local vs Visitante</h3>
              <div class="card-subtitle">Rendimiento del equipo según la condición del partido</div>
            </div>
          </div>
          <div class="table-wrap">
            <table class="data-table stats-compact-table">
              <thead>
                <tr>
                  <th>Condición</th>
                  <th class="num-cell">PJ</th>
                  <th class="num-cell">V-E-D</th>
                  <th class="num-cell">GF</th>
                  <th class="num-cell">GC</th>
                  <th class="num-cell">Dif.</th>
                  <th class="num-cell">GF/GC part.</th>
                </tr>
              </thead>
              <tbody>
                ${venueSplit
                  .map((vs) => {
                    const diff = vs.gf - vs.ga;
                    const diffStr = vs.pj > 0 ? (diff > 0 ? `+${diff}` : String(diff)) : '—';
                    const diffCls = vs.pj > 0 ? (diff > 0 ? 'val-pos' : diff < 0 ? 'val-neg' : '') : 'is-zero-cell';
                    const avgStr = vs.pj > 0 ? `${(vs.gf / vs.pj).toFixed(1)} - ${(vs.ga / vs.pj).toFixed(1)}` : '—';
                    return `
                      <tr>
                        <td><strong>${escapeHtml(vs.label)}</strong></td>
                        <td class="num-cell ${vs.pj === 0 ? 'is-zero-cell' : ''}">${vs.pj}</td>
                        <td class="num-cell ${vs.pj === 0 ? 'is-zero-cell' : ''}">${vs.w}-${vs.d}-${vs.l}</td>
                        <td class="num-cell ${vs.pj === 0 ? 'is-zero-cell' : ''}">${vs.gf}</td>
                        <td class="num-cell ${vs.pj === 0 ? 'is-zero-cell' : ''}">${vs.ga}</td>
                        <td class="num-cell ${diffCls}"><strong>${diffStr}</strong></td>
                        <td class="num-cell ${vs.pj === 0 ? 'is-zero-cell' : ''}">${avgStr}</td>
                      </tr>
                    `;
                  })
                  .join('')}
              </tbody>
            </table>
          </div>
          <div class="stats-section-note">Desglose de resultados y goles acumulados jugando en casa frente a visitante.</div>
        </div>
      `;
    } else {
      const kitOpts = global.FutsalUIKit.getKitJerseyOptions(settings);
      const events = matchForScope ? global.FutsalState.getMatchEvents(matchForScope.id) : [];
      const goalEvents = events
        .filter((ev) => ev.type === 'goal')
        .slice()
        .sort((a, b) => {
          if (a.half !== b.half) return a.half - b.half;
          if (a.elapsedSec !== b.elapsedSec) return a.elapsedSec - b.elapsedSec;
          return (a.createdAt || 0) - (b.createdAt || 0);
        });

      const scorersHtml =
        goalEvents.length === 0
          ? `<div class="stats-empty-note">Sin goles anotados en este partido.</div>`
          : `<div class="stats-scorers-list">
              ${goalEvents
                .map((ev) => {
                  const scorer = ev.playerId ? global.FutsalState.getPlayerById(ev.playerId) : null;
                  const assist = ev.assistPlayerId ? global.FutsalState.getPlayerById(ev.assistPlayerId) : null;
                  const dorsal = scorer ? scorer.number : '?';
                  const sName = scorer ? scorer.name : 'Jugador eliminado';
                  const isGk = scorer ? getPosKey(scorer.position) === 'gk' : false;
                  const min = Math.floor((ev.elapsedSec || 0) / 60);
                  const halfLabel = ev.half === 2 ? '2.ª' : '1.ª';
                  const assistTxt = assist
                    ? `Asist. ${assist.number} ${assist.name}`
                    : ev.assistPlayerId
                    ? 'Asist. jugador eliminado'
                    : 'Sin asistencia';
                  const clickable = Boolean(scorer && !scorer.deleted);
                  const tag = clickable ? 'button' : 'div';
                  const attrs = clickable ? `type="button" data-open-stats-player="${scorer.id}"` : '';
                  return `
                    <${tag} class="stats-scorer-chip ${clickable ? 'is-clickable' : ''}" ${attrs}>
                      <span class="stats-scorer-jersey">
                        ${renderJerseySVG(dorsal, {
                          isGoalkeeper: isGk,
                          shirtColor: kitOpts.shirtColor,
                          numberColor: kitOpts.numberColor,
                          gkShirtColor: kitOpts.gkShirtColor,
                          gkNumberColor: kitOpts.gkNumberColor,
                          extraClass: 'jersey-svg-mini'
                        })}
                      </span>
                      <span class="stats-scorer-info">
                        <span class="stats-scorer-name">${escapeHtml(sName)}</span>
                        <span class="stats-scorer-sub">${escapeHtml(assistTxt)}</span>
                      </span>
                      <span class="stats-scorer-time">${halfLabel} · ${min}'</span>
                    </${tag}>
                  `;
                })
                .join('')}
            </div>`;

      contextHtml = `
        <div class="card stats-section-card">
          <div class="stats-section-head">
            <div>
              <h3 class="stats-section-title">Goleadores</h3>
              <div class="card-subtitle">Detalle de cada gol a favor con dorsal, parte, minuto y asistente</div>
            </div>
            ${
              goalEvents.length > 0
                ? `<span class="stats-kpi-chip">${goalEvents.length} ${goalEvents.length === 1 ? 'gol' : 'goles'}</span>`
                : ''
            }
          </div>
          ${scorersHtml}
          ${
            matchReportData && matchReportData.match && String(matchReportData.match.notes || '').trim()
              ? `<div class="stats-section-note"><strong>Notas:</strong> ${escapeHtml(String(matchReportData.match.notes).trim())}</div>`
              : `<div class="stats-section-note">Pulsa sobre un goleador para abrir su ficha individual.</div>`
          }
        </div>
      `;
    }

    return `<div class="stats-dual-grid">${compHtml}${contextHtml}</div>`;
  }

  function renderBucketsHeatmapHtml(buckets, isSeason) {
    const { escapeHtml } = global.FutsalUIKit;
    const list = Array.isArray(buckets) ? buckets : [];
    const metrics = [
      { key: 'gf', label: 'Goles a favor', tone: 'green' },
      { key: 'ga', label: 'Goles en contra', tone: 'red' },
      { key: 'shots', label: 'Tiros nuestros', tone: 'green' },
      { key: 'oppShotsOn', label: 'Tiros rival a puerta', tone: 'red' },
      { key: 'rec', label: 'Recuperaciones', tone: 'green' },
      { key: 'foulsC', label: 'Faltas cometidas', tone: 'red' },
      { key: 'foulsR', label: 'Faltas recibidas', tone: 'green' }
    ];

    const h2Idx = list.findIndex((b, idx) => idx > 0 && b.half === 2 && list[idx - 1].half === 1);
    const noteText = isSeason
      ? 'Suma de acciones en tramos de 5 minutos a lo largo de la temporada (verde: ataque, recuperaciones y faltas recibidas; rojo: goles/tiros rivales y faltas cometidas).'
      : 'Distribución de acciones por tramos de 5 minutos (verde: ataque, recuperaciones y faltas recibidas; rojo: goles/tiros rivales y faltas cometidas).';

    return `
      <div class="card stats-section-card">
        <div class="stats-section-head">
          <div>
            <h3 class="stats-section-title">${isSeason ? 'Tramos de 5 minutos · Acumulado de temporada' : 'Tramos de 5 minutos'}</h3>
            <div class="card-subtitle">Mapa de calor por intensidad en cada franja del partido</div>
          </div>
        </div>
        ${
          list.length === 0
            ? `<div class="stats-empty-note">Sin tramos disponibles.</div>`
            : `<div class="table-wrap">
                <table class="data-table stats-buckets-table">
                  <thead>
                    <tr>
                      <th class="stats-bucket-metric-col">Métrica</th>
                      ${list
                        .map(
                          (b, idx) =>
                            `<th class="num-cell stats-bucket-col ${idx === h2Idx ? 'is-half-split' : ''}">${escapeHtml(b.label)}</th>`
                        )
                        .join('')}
                    </tr>
                  </thead>
                  <tbody>
                    ${metrics
                      .map((m) => {
                        const rowMax = Math.max(1, ...list.map((b) => Number(b[m.key]) || 0));
                        return `
                          <tr>
                            <td class="stats-bucket-metric-col"><strong>${escapeHtml(m.label)}</strong></td>
                            ${list
                              .map((b, idx) => {
                                const val = Number(b[m.key]) || 0;
                                const splitCls = idx === h2Idx ? 'is-half-split' : '';
                                if (val <= 0) {
                                  return `<td class="num-cell stats-bucket-cell is-zero-cell ${splitCls}">0</td>`;
                                }
                                const alpha = (0.14 + 0.44 * (val / rowMax)).toFixed(2);
                                const bg =
                                  m.tone === 'green'
                                    ? `rgba(22, 163, 74, ${alpha})`
                                    : `rgba(220, 38, 38, ${alpha})`;
                                return `<td class="num-cell stats-bucket-cell is-hot ${splitCls}" style="background:${bg};"><strong>${val}</strong></td>`;
                              })
                              .join('')}
                          </tr>
                        `;
                      })
                      .join('')}
                  </tbody>
                </table>
              </div>`
        }
        <div class="stats-section-note">${noteText}</div>
      </div>
    `;
  }

  function renderMatchTimelineHtml(analysis, accents, settings) {
    const { escapeHtml } = global.FutsalUIKit;
    const halves = (analysis && analysis.halves) || [1];
    const halfLenSec = Math.max(60, Number(analysis && analysis.halfLenSec) || 1500);
    const durationMin = Math.max(5, Math.round(halfLenSec / 60));
    const marks = (analysis && analysis.timelineMarks) || [];
    const usColor = accents.usHex;
    const oppColor = accents.oppHex;

    const svgW = 500;
    const svgH = 134;
    const plotX = 58;
    const plotW = 426;
    const axisY = 70;

    const renderHalfSvg = (halfNum) => {
      const hMarks = marks.filter((mk) => mk.half === halfNum && mk.kind !== 'timeout');
      const gridLines = [];
      for (let mMark = 0; mMark <= durationMin; mMark += 5) {
        const gx = (plotX + (mMark / durationMin) * plotW).toFixed(1);
        gridLines.push(
          `<line x1="${gx}" y1="24" x2="${gx}" y2="120" stroke="#E2E8F0" stroke-width="1"/>` +
            `<text x="${gx}" y="17" text-anchor="middle" fill="#64748B" font-size="10" font-weight="700" font-family="var(--font-mono)">${mMark}'</text>`
        );
      }

      const nonGoalEls = [];
      const goalEls = [];
      hMarks.forEach((mk) => {
        const ratio = Math.max(0, Math.min(1, (Number(mk.sec) || 0) / halfLenSec));
        const mx = (plotX + ratio * plotW).toFixed(1);
        const minTxt = `${Math.floor((mk.sec || 0) / 60)}'`;

        if (mk.kind === 'shot_off') {
          nonGoalEls.push(
            `<line x1="${mx}" y1="${axisY - 2}" x2="${mx}" y2="${axisY - 11}" stroke="#94A3B8" stroke-width="2.2" stroke-linecap="round"><title>Tiro fuera (${minTxt})</title></line>`
          );
        } else if (mk.kind === 'shot_on') {
          nonGoalEls.push(
            `<line x1="${mx}" y1="${axisY - 2}" x2="${mx}" y2="${axisY - 16}" stroke="#2563EB" stroke-width="2.6" stroke-linecap="round"><title>Tiro a puerta (${minTxt})</title></line>`
          );
        } else if (mk.kind === 'save') {
          const x = Number(mx);
          const cy = axisY + 13;
          const pts = `${(x - 4.8).toFixed(1)},${(cy - 4.6).toFixed(1)} ${(x + 4.8).toFixed(1)},${(cy - 4.6).toFixed(1)} ${(x + 4.8).toFixed(1)},${(cy + 0.2).toFixed(1)} ${x.toFixed(1)},${(cy + 5.1).toFixed(1)} ${(x - 4.8).toFixed(1)},${(cy + 0.2).toFixed(1)}`;
          nonGoalEls.push(
            `<polygon points="${pts}" fill="#7C3AED" stroke="#0F172A" stroke-width="0.9" stroke-linejoin="round"><title>Parada (${minTxt})</title></polygon>`
          );
        } else if (mk.kind === 'foul_us') {
          nonGoalEls.push(
            `<circle cx="${mx}" cy="${axisY - 20}" r="2.9" fill="#F59E0B"><title>Falta nuestra (${minTxt})</title></circle>`
          );
        } else if (mk.kind === 'foul_opp') {
          nonGoalEls.push(
            `<circle cx="${mx}" cy="${axisY + 23}" r="2.9" fill="#F59E0B"><title>Falta del rival (${minTxt})</title></circle>`
          );
        } else if (mk.kind === 'card_yellow') {
          const x = Number(mx) - 3;
          nonGoalEls.push(
            `<rect x="${x.toFixed(1)}" y="${axisY - 35}" width="6" height="9" rx="1" fill="#FACC15" stroke="#0F172A" stroke-width="0.9"><title>Tarjeta amarilla (${minTxt})</title></rect>`
          );
        } else if (mk.kind === 'card_red') {
          const x = Number(mx) - 3;
          nonGoalEls.push(
            `<rect x="${x.toFixed(1)}" y="${axisY - 35}" width="6" height="9" rx="1" fill="#DC2626" stroke="#0F172A" stroke-width="0.9"><title>Tarjeta roja (${minTxt})</title></rect>`
          );
        } else if (mk.kind === 'fifth_foul') {
          const anchorEnd = ratio > 0.88;
          const lblX = (Number(mx) + (anchorEnd ? -4 : 3)).toFixed(1);
          const anchorAttr = anchorEnd ? 'text-anchor="end"' : '';
          if (mk.side === 'us') {
            nonGoalEls.push(
              `<line x1="${mx}" y1="${axisY - 42}" x2="${mx}" y2="${axisY}" stroke="#D97706" stroke-width="1.5" stroke-dasharray="3 2"/>` +
                `<text x="${lblX}" y="${axisY - 35}" ${anchorAttr} fill="#B45309" font-size="9" font-weight="800">5.ª F</text>`
            );
          } else {
            nonGoalEls.push(
              `<line x1="${mx}" y1="${axisY}" x2="${mx}" y2="${axisY + 44}" stroke="#D97706" stroke-width="1.5" stroke-dasharray="3 2"/>` +
                `<text x="${lblX}" y="${axisY + 44}" ${anchorAttr} fill="#B45309" font-size="9" font-weight="800">5.ª F</text>`
            );
          }
        } else if (mk.kind === 'goal') {
          const lbl = mk.label ? escapeHtml(mk.label) : '';
          goalEls.push(
            `<g>` +
              `<circle cx="${mx}" cy="${axisY - 31}" r="7.5" fill="#16A34A" stroke="#0F172A" stroke-width="1.1"><title>Gol ${lbl ? '#' + lbl : ''} (${minTxt})</title></circle>` +
              (lbl
                ? `<text x="${mx}" y="${axisY - 28.3}" text-anchor="middle" fill="#FFFFFF" font-size="7.8" font-weight="900" font-family="var(--font-sans)">${lbl}</text>`
                : '') +
            `</g>`
          );
        } else if (mk.kind === 'goal_conceded') {
          goalEls.push(
            `<circle cx="${mx}" cy="${axisY + 34}" r="6.5" fill="#DC2626" stroke="#0F172A" stroke-width="1.1"><title>Gol encajado (${minTxt})</title></circle>`
          );
        }
      });

      return `
        <div class="stats-tl-half-box">
          <div class="stats-tl-half-title">${halfNum}.ª PARTE</div>
          <svg class="stats-tl-svg" viewBox="0 0 ${svgW} ${svgH}" role="img" aria-label="Línea de tiempo ${halfNum}.ª parte">
            <text x="4" y="48" fill="#0F172A" font-size="10.5" font-weight="800">Nosotros</text>
            <rect x="4" y="53" width="38" height="3.5" rx="1.5" fill="${escapeHtml(usColor)}"/>
            <text x="4" y="96" fill="#0F172A" font-size="10.5" font-weight="800">Rival</text>
            <rect x="4" y="101" width="38" height="3.5" rx="1.5" fill="${escapeHtml(oppColor)}"/>
            ${gridLines.join('')}
            <line x1="${plotX}" y1="${axisY}" x2="${plotX + plotW}" y2="${axisY}" stroke="#0F172A" stroke-width="1.6"/>
            ${nonGoalEls.join('')}
            ${goalEls.join('')}
          </svg>
        </div>
      `;
    };

    const legendItems = [
      {
        label: 'Gol',
        svg: '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="5.5" fill="#16A34A" stroke="#0F172A" stroke-width="1"/></svg>'
      },
      {
        label: 'Gol encajado',
        svg: '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="5.5" fill="#DC2626" stroke="#0F172A" stroke-width="1"/></svg>'
      },
      {
        label: 'Tiro a puerta',
        svg: '<svg width="8" height="14" viewBox="0 0 8 14" aria-hidden="true"><line x1="4" y1="2" x2="4" y2="12" stroke="#2563EB" stroke-width="2.6" stroke-linecap="round"/></svg>'
      },
      {
        label: 'Tiro fuera',
        svg: '<svg width="8" height="14" viewBox="0 0 8 14" aria-hidden="true"><line x1="4" y1="3" x2="4" y2="11.5" stroke="#94A3B8" stroke-width="2.2" stroke-linecap="round"/></svg>'
      },
      {
        label: 'Parada',
        svg: '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><polygon points="2.2,2.4 11.8,2.4 11.8,7.2 7,12.1 2.2,7.2" fill="#7C3AED" stroke="#0F172A" stroke-width="1" stroke-linejoin="round"/></svg>'
      },
      {
        label: 'Falta',
        svg: '<svg width="10" height="14" viewBox="0 0 10 14" aria-hidden="true"><circle cx="5" cy="7" r="3" fill="#F59E0B"/></svg>'
      },
      {
        label: '5.ª falta',
        svg: '<svg width="26" height="14" viewBox="0 0 26 14" aria-hidden="true"><line x1="3" y1="1.5" x2="3" y2="12.5" stroke="#D97706" stroke-width="1.5" stroke-dasharray="2.5 1.8"/><text x="6.5" y="10" fill="#B45309" font-size="8" font-weight="800">5.ª F</text></svg>'
      },
      {
        label: 'Tarjeta amarilla',
        svg: '<svg width="10" height="14" viewBox="0 0 10 14" aria-hidden="true"><rect x="2" y="2.5" width="6" height="9" rx="1" fill="#FACC15" stroke="#0F172A" stroke-width="0.9"/></svg>'
      },
      {
        label: 'Tarjeta roja',
        svg: '<svg width="10" height="14" viewBox="0 0 10 14" aria-hidden="true"><rect x="2" y="2.5" width="6" height="9" rx="1" fill="#DC2626" stroke="#0F172A" stroke-width="0.9"/></svg>'
      }
    ];

    return `
      <div class="card stats-section-card">
        <div class="stats-section-head">
          <div>
            <h3 class="stats-section-title">Línea de Tiempo</h3>
            <div class="card-subtitle">Cronología visual de goles, tiros, paradas, faltas y tarjetas por parte (${escapeHtml(settings.teamName || 'Nosotros')} arriba · Rival abajo)</div>
          </div>
        </div>
        <div class="stats-tl-halves-grid ${halves.length === 1 ? 'is-single-half' : ''}">
          ${halves.map((h) => renderHalfSvg(h)).join('')}
        </div>
        <div class="stats-tl-legend">
          ${legendItems
            .map(
              (it) => `<span class="stats-tl-legend-item">${it.svg}<span>${escapeHtml(it.label)}</span></span>`
            )
            .join('')}
        </div>
      </div>
    `;
  }

  function renderRotationsHtml(analysis, matchRows, usHex) {
    const { escapeHtml } = global.FutsalUIKit;
    const halves = (analysis && analysis.halves) || [1];
    const halfLenSec = Math.max(60, Number(analysis && analysis.halfLenSec) || 1500);
    const durationMin = Math.max(5, Math.round(halfLenSec / 60));
    const intervalsByPlayer = (analysis && analysis.intervalsByPlayer) || {};
    const marks = (analysis && analysis.timelineMarks) || [];
    const goalLines = marks.filter((mk) => mk.kind === 'goal' || mk.kind === 'goal_conceded');

    const rotRows = (matchRows || []).filter(
      (r) => (intervalsByPlayer[r.player.id] && intervalsByPlayer[r.player.id].length > 0) || r.totalMs > 0
    );

    const gridTicks = [];
    for (let mMark = 5; mMark < durationMin; mMark += 5) {
      gridTicks.push(((mMark / durationMin) * 100).toFixed(2));
    }

    return `
      <div class="card stats-section-card" id="stats-sec-rotations">
        <div class="stats-section-head">
          <div>
            <h3 class="stats-section-title">Minutos y Rotaciones</h3>
            <div class="card-subtitle">Tramos continuos de cada jugador en pista por parte</div>
          </div>
        </div>
        ${
          rotRows.length === 0
            ? `<div class="stats-empty-note">Sin minutos ni rotaciones registrados en este partido.</div>`
            : `<div class="table-wrap">
                <table class="data-table stats-rot-table">
                  <thead>
                    <tr>
                      <th class="stats-rot-player-col">Jugador</th>
                      ${halves.map((h) => `<th class="stats-rot-track-col">${h}.ª Parte</th>`).join('')}
                      <th class="num-cell stats-rot-min-col">Min.</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${rotRows
                      .map((r) => {
                        const pIntervals = intervalsByPlayer[r.player.id] || [];
                        return `
                          <tr>
                            <td class="stats-rot-player-col">
                              <span class="stats-rot-dorsal">${escapeHtml(r.player.number)}</span>
                              <span class="stats-rot-name">${escapeHtml(r.player.name)}</span>
                            </td>
                            ${halves
                              .map((h) => {
                                const hIvs = pIntervals.filter((iv) => iv.half === h);
                                const hGoals = goalLines.filter((gl) => gl.half === h);
                                return `
                                  <td class="stats-rot-track-col">
                                    <div class="stats-rot-track">
                                      ${gridTicks
                                        .map((pctPos) => `<span class="stats-rot-gridline" style="left:${pctPos}%;"></span>`)
                                        .join('')}
                                      ${hIvs
                                        .map((iv) => {
                                          const left = ((iv.start / halfLenSec) * 100).toFixed(2);
                                          const width = Math.max(1.2, ((iv.end - iv.start) / halfLenSec) * 100).toFixed(2);
                                          return `<span class="stats-rot-bar" style="left:${left}%; width:${width}%; background:${escapeHtml(usHex)};"></span>`;
                                        })
                                        .join('')}
                                      ${hGoals
                                        .map((gl) => {
                                          const left = ((gl.sec / halfLenSec) * 100).toFixed(2);
                                          const cls = gl.kind === 'goal' ? 'is-goal-for' : 'is-goal-against';
                                          return `<span class="stats-rot-goal-line ${cls}" style="left:${left}%;" title="${gl.kind === 'goal' ? 'Gol a favor' : 'Gol en contra'} (${Math.floor((gl.sec || 0) / 60)}')"></span>`;
                                        })
                                        .join('')}
                                    </div>
                                  </td>
                                `;
                              })
                              .join('')}
                            <td class="num-cell stats-rot-min-col"><strong>${global.FutsalTimer.formatElapsedClock(r.totalMs)}</strong></td>
                          </tr>
                        `;
                      })
                      .join('')}
                  </tbody>
                </table>
              </div>`
        }
        <div class="stats-rot-foot">
          <span class="stats-section-note">Tramos reconstruidos a partir de las sustituciones registradas; los minutos de la derecha son los cronometrados en directo.</span>
          <span class="stats-rot-legend">
            <strong>Líneas verticales:</strong>
            <span class="stats-rot-leg-item"><span class="stats-rot-leg-line is-goal-for"></span>Gol a favor</span>
            <span class="stats-rot-leg-item"><span class="stats-rot-leg-line is-goal-against"></span>Gol en contra</span>
          </span>
        </div>
      </div>
    `;
  }

  function renderCombosHtml(quintets, pairs, isSeason) {
    const { escapeHtml } = global.FutsalUIKit;
    const renderComboCard = (title, colLabel, timeLabel, items, noteText) => `
      <div class="card stats-section-card">
        <div class="stats-section-head">
          <h3 class="stats-section-title">${title}</h3>
        </div>
        <div class="table-wrap">
          <table class="data-table stats-compact-table stats-combo-table">
            <thead>
              <tr>
                <th>${colLabel}</th>
                <th class="num-cell">${timeLabel}</th>
                <th class="num-cell">GF</th>
                <th class="num-cell">GC</th>
                <th class="num-cell">+/-</th>
              </tr>
            </thead>
            <tbody>
              ${
                !items || items.length === 0
                  ? `<tr><td colspan="5" class="stats-empty-cell">Sin datos suficientes (mín. 30 s en pista)</td></tr>`
                  : items
                      .map((it) => {
                        const pmStr = it.pm > 0 ? `+${it.pm}` : String(it.pm);
                        const pmCls = it.pm > 0 ? 'val-pos' : it.pm < 0 ? 'val-neg' : 'is-zero-cell';
                        return `
                          <tr>
                            <td class="stats-combo-names">${escapeHtml(it.label)}</td>
                            <td class="num-cell"><strong>${global.FutsalTimer.formatElapsedClock((it.sec || 0) * 1000)}</strong></td>
                            <td class="num-cell ${it.gf === 0 ? 'is-zero-cell' : ''}">${it.gf}</td>
                            <td class="num-cell ${it.ga === 0 ? 'is-zero-cell' : ''}">${it.ga}</td>
                            <td class="num-cell ${pmCls}"><strong>${pmStr}</strong></td>
                          </tr>
                        `;
                      })
                      .join('')
              }
            </tbody>
          </table>
        </div>
        <div class="stats-section-note">${noteText}</div>
      </div>
    `;

    const qNote = isSeason
      ? 'Combinaciones de 5 jugadores que más tiempo han coincidido en pista a lo largo de los partidos disputados con registro (mín. 30 s). Min: tiempo juntos · GF/GC: goles a favor y en contra · +/-: balance.'
      : 'Combinaciones de 5 jugadores que más tiempo han coincidido en pista (mín. 30 s). Min: tiempo juntos · GF/GC: goles a favor y en contra · +/-: balance.';
    const pNote = isSeason
      ? 'Parejas de jugadores de pista (sin portero) que más tiempo han compartido juntas en todos los partidos con registro de tiempo (mín. 30 s). Min juntos: tiempo compartido · GF/GC y +/-: goles con ambos en pista.'
      : 'Parejas de jugadores de pista (sin portero) que más tiempo han compartido juntas (mín. 30 s). Min juntos: tiempo compartido · GF/GC y +/-: goles con ambos en pista.';

    return `
      <div class="stats-dual-grid">
        ${renderComboCard(
          isSeason ? 'Quintetos más utilizados (Temporada)' : 'Quintetos más utilizados',
          'Quinteto',
          'Min',
          quintets,
          qNote
        )}
        ${renderComboCard(
          isSeason ? 'Parejas de campo (Temporada)' : 'Parejas de campo',
          'Pareja',
          'Min juntos',
          pairs,
          pNote
        )}
      </div>
    `;
  }

  function extractJornadaOrder(title) {
    const mNum = String(title || '').match(/\d+/);
    if (!mNum) return Number.MAX_SAFE_INTEGER;
    const n = parseInt(mNum[0], 10);
    return Number.isFinite(n) && n < 1000 ? n : Number.MAX_SAFE_INTEGER;
  }

  function isPlayedMatch(m) {
    if (!m) return false;
    const evs = global.FutsalState.getMatchEvents(m.id);
    const live = m.liveState || {};
    const ids = new Set(
      Object.keys(live.playerTimes || {})
        .concat(live.onCourtIds || [])
        .concat(live.benchIds || [])
    );
    let hasTime = false;
    ids.forEach((id) => {
      if (global.FutsalState.getPlayerLiveTime(m, id).totalMs > 0) hasTime = true;
    });
    const gf = Number(live.teamScore) || 0;
    const ga = Number(live.opponentScore) || 0;
    return m.status !== 'pre' || gf > 0 || ga > 0 || evs.length > 0 || hasTime;
  }

  function sortMatchesChronological(matches) {
    return (matches || []).slice().sort((a, b) => {
      const ja = extractJornadaOrder(a.title);
      const jb = extractJornadaOrder(b.title);
      if (ja !== jb) return ja - jb;
      const da = String(a.date || '');
      const db = String(b.date || '');
      if (da !== db) return da.localeCompare(db);
      return (a.createdAt || 0) - (b.createdAt || 0);
    });
  }

  function renderMatchHistoryHtml(matches, team, record) {
    const { escapeHtml } = global.FutsalUIKit;
    const list = sortMatchesChronological(matches || []);
    const played = record ? record.played : team.matches;
    const wins = record ? record.wins : team.wins;
    const winPct = played > 0 ? pctNum(wins, played) : 0;
    const gfAvg = played > 0 ? (team.goalsFor / played).toFixed(1) : '0.0';
    const gaAvg = played > 0 ? (team.goalsAgainst / played).toFixed(1) : '0.0';
    const goalDiff = team.goalsFor - team.goalsAgainst;
    const diffStr = goalDiff > 0 ? `+${goalDiff}` : String(goalDiff);

    return `
      <div class="card stats-section-card" id="stats-sec-history">
        <div class="stats-section-head">
          <div>
            <h3 class="stats-section-title">Historial de Partidos</h3>
            <div class="card-subtitle">Pulsa cualquier fila para abrir el análisis detallado de ese partido</div>
          </div>
          <span class="stats-kpi-chip">${list.length} ${list.length === 1 ? 'partido' : 'partidos'}</span>
        </div>
        ${
          list.length === 0
            ? `<div class="stats-empty-note">No hay partidos registrados todavía.</div>`
            : `<div class="table-wrap">
                <table class="data-table stats-history-table">
                  <thead>
                    <tr>
                      <th>Jornada</th>
                      <th>Fecha</th>
                      <th>Condición</th>
                      <th>Rival</th>
                      <th>Estado</th>
                      <th class="num-cell">GF</th>
                      <th class="num-cell">GC</th>
                      <th>Resultado</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${list
                      .map((m) => {
                        const live = m.liveState || {};
                        const gf = live.teamScore || 0;
                        const ga = live.opponentScore || 0;
                        const isFin = m.status === 'finished';
                        const isPre = m.status === 'pre';
                        const isAway = global.FutsalState.isMatchAway(m);
                        const resLabel = !isFin ? '—' : gf > ga ? 'Victoria' : gf < ga ? 'Derrota' : 'Empate';
                        const rowTint = !isFin ? '' : gf > ga ? 'is-win-row' : gf < ga ? 'is-loss-row' : 'is-draw-row';
                        const resCls = !isFin ? 'is-muted' : gf > ga ? 'is-win' : gf < ga ? 'is-loss' : 'is-draw';
                        const statusLabel = isFin ? 'Finalizado' : isPre ? 'Pendiente' : 'En curso';
                        const statusCls = isFin ? 'is-finished' : isPre ? 'is-pre' : 'is-live';
                        return `
                          <tr class="stats-history-row ${rowTint}" data-open-history-match="${escapeHtml(m.id)}" tabindex="0" role="button" aria-label="Ver estadísticas de ${escapeHtml(m.title)} vs ${escapeHtml(m.opponentName || 'Rival')}">
                            <td data-label="Jornada"><strong>${escapeHtml(m.title)}</strong></td>
                            <td data-label="Fecha" class="stats-mono-cell">${escapeHtml(formatDisplayDate(m.date))}</td>
                            <td data-label="Condición">${isAway ? 'Visitante' : 'Local'}</td>
                            <td data-label="Rival">${escapeHtml(m.opponentName || 'Rival')}</td>
                            <td data-label="Estado"><span class="stats-status-pill ${statusCls}">${statusLabel}</span></td>
                            <td data-label="GF" class="num-cell ${isPre ? 'is-zero-cell' : ''}">${isPre ? '—' : gf}</td>
                            <td data-label="GC" class="num-cell ${isPre ? 'is-zero-cell' : ''}">${isPre ? '—' : ga}</td>
                            <td data-label="Resultado"><span class="stats-res-pill ${resCls}">${resLabel}</span></td>
                          </tr>
                        `;
                      })
                      .join('')}
                  </tbody>
                </table>
              </div>`
        }
        <div class="stats-section-note">
          ${
            played > 0
              ? `<strong>Resumen global (${played} PJ):</strong> ${winPct}% victorias · Media ${gfAvg} GF/partido · ${gaAvg} GC/partido · Diferencia total <strong>${diffStr}</strong>.`
              : 'Resumen global: sin partidos disputados todavía.'
          }
        </div>
      </div>
    `;
  }

  function getColumnsForTab(tab) {
    const ALL_COLS = {
      matchesPlayed: { key: 'matchesPlayed', label: 'PJ', title: 'Partidos jugados', fmt: (r) => r.matchesPlayed },
      subsIn: { key: 'subsIn', label: 'Camb.', title: 'Entradas desde banquillo', fmt: (r) => r.subsIn },
      totalMs: { key: 'totalMs', label: 'Min.', title: 'Tiempo en pista', fmt: (r) => global.FutsalTimer.formatElapsedClock(r.totalMs) },
      plusMinus: {
        key: 'plusMinus',
        label: '+/-',
        title: 'Diferencia de goles en pista',
        cls: (r) => (r.plusMinus > 0 ? 'val-pos' : r.plusMinus < 0 ? 'val-neg' : ''),
        fmt: (r) => (r.plusMinus > 0 ? '+' + r.plusMinus : String(r.plusMinus))
      },
      goals: { key: 'goals', label: 'Goles', title: 'Goles marcados', strong: true, fmt: (r) => r.goals },
      assists: { key: 'assists', label: 'Asist.', title: 'Asistencias', fmt: (r) => r.assists },
      passesOk: { key: 'passesOk', label: 'Pases OK', title: 'Pases acertados', fmt: (r) => r.passesOk },
      passesFail: { key: 'passesFail', label: 'P. Fall.', title: 'Pases fallados', fmt: (r) => r.passesFail },
      passPct: { key: 'passPct', label: '% Pase', title: 'Precisión de pase', fmt: (r) => pct(r.passesOk, r.passesOk + r.passesFail) },
      turnovers: { key: 'turnovers', label: 'Pérd.', title: 'Pérdidas de balón', fmt: (r) => r.turnovers },
      shotsOn: { key: 'shotsOn', label: 'T. Puerta', title: 'Tiros a puerta', fmt: (r) => r.shotsOn },
      shotsOff: { key: 'shotsOff', label: 'T. Fuera', title: 'Tiros fuera', fmt: (r) => r.shotsOff },
      shotPct: { key: 'shotPct', label: '% Tiro', title: 'Porcentaje a puerta', fmt: (r) => pct(r.shotsOn, r.shotsOn + r.shotsOff) },
      dribbleOk: { key: 'dribbleOk', label: 'Regates', title: 'Regates con éxito', fmt: (r) => r.dribbleOk },
      recoveries: { key: 'recoveries', label: 'Recup.', title: 'Recuperaciones', fmt: (r) => r.recoveries },
      foulsCommitted: { key: 'foulsCommitted', label: 'F. Com.', title: 'Faltas cometidas', fmt: (r) => r.foulsCommitted },
      foulsReceived: { key: 'foulsReceived', label: 'F. Rec.', title: 'Faltas recibidas', fmt: (r) => r.foulsReceived },
      cards: { key: 'cards', label: 'TA/TR', title: 'Tarjetas amarillas / rojas', fmt: (r) => `${r.yellow}/${r.red}` },
      saves: { key: 'saves', label: 'Paradas', title: 'Paradas de portero', fmt: (r) => r.saves },
      goalsConceded: { key: 'goalsConceded', label: 'Encaj.', title: 'Goles encajados', fmt: (r) => r.goalsConceded }
    };

    const map = {
      summary: ['matchesPlayed', 'totalMs', 'plusMinus', 'goals', 'assists', 'passPct', 'recoveries', 'cards'],
      attack: ['goals', 'assists', 'shotsOn', 'shotsOff', 'shotPct', 'dribbleOk'],
      passing: ['passesOk', 'passesFail', 'passPct', 'turnovers', 'recoveries'],
      defense: ['recoveries', 'foulsCommitted', 'foulsReceived', 'cards', 'saves', 'goalsConceded'],
      all: [
        'matchesPlayed', 'subsIn', 'totalMs', 'plusMinus', 'goals', 'assists',
        'passesOk', 'passesFail', 'passPct', 'turnovers',
        'shotsOn', 'shotsOff', 'shotPct',
        'dribbleOk',
        'recoveries', 'foulsCommitted', 'foulsReceived', 'cards', 'saves', 'goalsConceded'
      ]
    };

    return (map[tab] || map.summary).map((k) => ALL_COLS[k]);
  }

  function isRowActive(r) {
    if (!r || !r.player) return false;
    const p = r.player;
    if (p.deleted) return false;
    return (
      r.matchesPlayed > 0 ||
      r.totalMs > 0 ||
      r.goals > 0 ||
      r.assists > 0 ||
      r.passesOk > 0 ||
      r.passesFail > 0 ||
      r.turnovers > 0 ||
      r.shotsOn > 0 ||
      r.shotsOff > 0 ||
      r.dribbleOk > 0 ||
      r.recoveries > 0 ||
      r.foulsCommitted > 0 ||
      r.foulsReceived > 0 ||
      r.yellow > 0 ||
      r.red > 0 ||
      r.saves > 0 ||
      r.goalsConceded > 0
    );
  }

  function renderPlayersSectionHtml(opts) {
    const {
      sortedRows,
      rows,
      team,
      cols,
      playerTab,
      sortKey,
      sortDir,
      kitOpts,
      isSeason
    } = opts;
    const { escapeHtml, renderJerseySVG } = global.FutsalUIKit;

    const sortArrow = (key) => {
      if (sortKey !== key) return ' <span class="sort-indicator-idle" aria-hidden="true">⇅</span>';
      return sortDir === 'desc' ? ' ▼' : ' ▲';
    };

    const positiveLeaderKeys = new Set([
      ...(isSeason ? ['matchesPlayed'] : []),
      'totalMs',
      'plusMinus',
      'goals',
      'assists',
      'passesOk',
      'shotsOn',
      'dribbleOk',
      'recoveries',
      'foulsReceived',
      'saves'
    ]);

    const activeRows = (rows || []).filter(isRowActive);
    const maxByKey = {};
    cols.forEach((c) => {
      if (!positiveLeaderKeys.has(c.key)) return;
      let mx = -Infinity;
      activeRows.forEach((r) => {
        if (r.player && r.player.active === false) return;
        const val = Number(r[c.key] || 0);
        if (val > mx) mx = val;
      });
      if (mx > 0) maxByKey[c.key] = mx;
    });

    const getHeatCls = (c, r, isTotal) => {
      if (c.key === 'passPct') {
        const att = r.passesOk + r.passesFail;
        if (att <= 0 || (!isTotal && att < 5)) return '';
        const p = pctNum(r.passesOk, att);
        return p >= 85 ? 'is-heat-green' : p >= 70 ? 'is-heat-amber' : 'is-heat-red';
      }
      if (c.key === 'shotPct') {
        const att = r.shotsOn + r.shotsOff;
        if (att <= 0 || (!isTotal && att < 2)) return '';
        const p = pctNum(r.shotsOn, att);
        return p >= 60 ? 'is-heat-green' : p >= 40 ? 'is-heat-amber' : 'is-heat-red';
      }
      return '';
    };

    const getCellCls = (c, r, text, rowActive) => {
      const base = c.cls ? c.cls(r) : '';
      const isLeader =
        rowActive &&
        (!r.player || r.player.active !== false) &&
        maxByKey[c.key] !== undefined &&
        Number(r[c.key] || 0) === maxByKey[c.key];
      const heatCls = rowActive ? getHeatCls(c, r, false) : '';
      if (c.key === 'cards') {
        return [base, r.yellow > 0 || r.red > 0 ? 'val-cards-active' : 'is-zero-cell']
          .filter(Boolean)
          .join(' ');
      }
      const str = String(text);
      const isZero = str === '0' || str === '—' || str === '00:00';
      return [
        base,
        isLeader ? 'is-gold-leader' : '',
        heatCls,
        !isLeader && !heatCls && isZero ? 'is-zero-cell' : ''
      ]
        .filter(Boolean)
        .join(' ');
    };

    const colSums = (rows || []).reduce(
      (acc, r) => {
        acc.subsIn += r.subsIn || 0;
        acc.assists += r.assists || 0;
        acc.foulsCommitted += r.foulsCommitted || 0;
        acc.foulsReceived += r.foulsReceived || 0;
        acc.yellow += r.yellow || 0;
        acc.red += r.red || 0;
        return acc;
      },
      { subsIn: 0, assists: 0, foulsCommitted: 0, foulsReceived: 0, yellow: 0, red: 0 }
    );
    const goalDiff = team.goalsFor - team.goalsAgainst;
    const totalRow = {
      matchesPlayed: team.matches,
      subsIn: colSums.subsIn,
      totalMs: 0,
      plusMinus: goalDiff,
      goals: team.goalsFor,
      assists: colSums.assists,
      passesOk: team.passesOk,
      passesFail: team.passesFail,
      turnovers: team.turnovers,
      shotsOn: team.shotsOn,
      shotsOff: team.shotsOff,
      dribbleOk: team.dribbleOk,
      recoveries: team.recoveries,
      foulsCommitted: team.foulsAgainstH1 + team.foulsAgainstH2,
      foulsReceived: team.foulsForH1 + team.foulsForH2,
      yellow: colSums.yellow,
      red: colSums.red,
      saves: team.saves,
      goalsConceded: team.goalsAgainst
    };
    const formatTotalCell = (c) => {
      if (c.key === 'totalMs') return '—';
      if (c.key === 'matchesPlayed') return isSeason ? String(team.matches) : String(team.matches || 0);
      return c.fmt(totalRow);
    };

    const glossaryItems = [
      ['+/-', 'Balance de goles con el jugador en pista (goles a favor menos en contra mientras está en juego)'],
      ['PJ', 'Partidos jugados'],
      ['Camb.', 'Entradas desde el banquillo'],
      ['Min.', 'Tiempo en pista'],
      ['Goles', 'Goles marcados'],
      ['Asist.', 'Asistencias'],
      ['Pases OK', 'Pases acertados'],
      ['P. Fall.', 'Pases fallados'],
      ['% Pase', 'Porcentaje de acierto en el pase'],
      ['Pérd.', 'Pérdidas de balón'],
      ['T. Puerta', 'Tiros a puerta'],
      ['T. Fuera', 'Tiros fuera'],
      ['% Tiro', 'Porcentaje de tiros a puerta'],
      ['Regates', 'Regates con éxito'],
      ['Recup.', 'Recuperaciones'],
      ['F. Com.', 'Faltas cometidas'],
      ['F. Rec.', 'Faltas recibidas'],
      ['TA/TR', 'Tarjetas amarillas / rojas'],
      ['Paradas', 'Paradas de portero'],
      ['Encaj.', 'Goles encajados']
    ];

    return `
      <div class="card stats-players-card" id="stats-players-section">
        <div class="stats-players-head">
          <div>
            <h3 style="margin:0;">Rendimiento por Jugador</h3>
            <div class="card-subtitle">Toca una columna para ordenar o pulsa un jugador para abrir su ficha</div>
          </div>

          <div class="stats-cat-tabs" role="group" aria-label="Categoría de estadísticas">
            <button type="button" class="stats-cat-btn ${playerTab === 'summary' ? 'active' : ''}" data-player-tab="summary">Resumen</button>
            <button type="button" class="stats-cat-btn ${playerTab === 'attack' ? 'active' : ''}" data-player-tab="attack">Ataque</button>
            <button type="button" class="stats-cat-btn ${playerTab === 'passing' ? 'active' : ''}" data-player-tab="passing">Pases</button>
            <button type="button" class="stats-cat-btn ${playerTab === 'defense' ? 'active' : ''}" data-player-tab="defense">Defensa</button>
            <button type="button" class="stats-cat-btn ${playerTab === 'all' ? 'active' : ''}" data-player-tab="all">Todo</button>
          </div>
        </div>

        <div class="table-wrap">
          <table class="data-table stats-modern-table ${playerTab === 'all' ? 'is-full-table' : ''}">
            <thead>
              <tr>
                <th class="sortable-th ${sortKey === 'number' ? 'is-sorted' : ''}" data-sort-col="number">Jugador${sortArrow('number')}</th>
                ${cols
                  .map(
                    (c) =>
                      `<th class="num-cell sortable-th ${sortKey === c.key ? 'is-sorted' : ''}" data-sort-col="${c.key}" title="${c.title}">${c.label}${sortArrow(c.key)}</th>`
                  )
                  .join('')}
              </tr>
            </thead>
            <tbody>
              ${sortedRows
                .map((r) => {
                  const p = r.player;
                  const posKey = getPosKey(p.position);
                  const isGk = posKey === 'gk';
                  const rowActive = isRowActive(r);
                  const clickable = !p.deleted;
                  return `
                    <tr class="${!rowActive ? 'row-inactive' : ''} ${clickable ? 'stats-player-row-clickable' : ''}" ${
                      clickable ? `data-open-stats-player="${p.id}"` : ''
                    }>
                      <td class="stats-player-cell">
                        <div class="stats-player-id-wrap">
                          <span class="stats-row-jersey">
                            ${renderJerseySVG(p.number, {
                              isGoalkeeper: isGk,
                              shirtColor: kitOpts.shirtColor,
                              numberColor: kitOpts.numberColor,
                              gkShirtColor: kitOpts.gkShirtColor,
                              gkNumberColor: kitOpts.gkNumberColor,
                              extraClass: 'jersey-svg-row'
                            })}
                          </span>
                          <div class="stats-player-name-box">
                            <div class="stats-player-name-line">
                              <strong>${escapeHtml(p.name)}</strong>
                              ${p.isCaptain ? '<span class="captain-badge" title="Capitán">C</span>' : ''}
                              ${p.active === false ? '<small class="card-subtitle">(Baja)</small>' : ''}
                            </div>
                            <span class="pos-badge is-pos-${posKey} is-xs">${escapeHtml(p.position)}</span>
                          </div>
                        </div>
                      </td>
                      ${cols
                        .map((c) => {
                          const text = c.fmt(r);
                          const cellCls = getCellCls(c, r, text, rowActive);
                          const valHtml = c.strong || cellCls.includes('is-gold-leader') ? `<strong>${text}</strong>` : text;
                          return `<td class="num-cell ${cellCls}">${valHtml}</td>`;
                        })
                        .join('')}
                    </tr>
                  `;
                })
                .join('')}
            </tbody>
            <tfoot>
              <tr class="stats-total-row">
                <td class="stats-player-cell">
                  <div class="stats-total-label">
                    <strong>TOTAL EQUIPO</strong>
                    <span class="stats-total-sub">${rows.length} ${rows.length === 1 ? 'jugador' : 'jugadores'}</span>
                  </div>
                </td>
                ${cols
                  .map((c) => {
                    const text = formatTotalCell(c);
                    const pmCls =
                      c.key === 'plusMinus'
                        ? goalDiff > 0
                          ? 'val-pos'
                          : goalDiff < 0
                          ? 'val-neg'
                          : ''
                        : '';
                    const heatCls = getHeatCls(c, totalRow, true);
                    return `<td class="num-cell ${pmCls} ${heatCls}"><strong>${text}</strong></td>`;
                  })
                  .join('')}
              </tr>
            </tfoot>
          </table>
        </div>

        <div class="stats-glossary-box">
          <div class="stats-glossary-lead">
            <strong>Glosario y lectura:</strong> ${glossaryItems
              .map(([sigla, desc]) => `<span class="stats-glossary-item"><strong>${escapeHtml(sigla)}</strong>: ${escapeHtml(desc)}</span>`)
              .join(' · ')}
          </div>
          <div class="stats-glossary-scales">
            <span class="stats-glossary-chip is-gold">Fondo dorado = líder del equipo en esa estadística positiva (entre jugadores activos)</span>
            <span class="stats-glossary-chip is-heat-legend">
              <strong>% Pase</strong> (mín. 5 intentos): verde ≥ 85%, ámbar ≥ 70%, rojo &lt; 70% ·
              <strong>% Tiro</strong> (mín. 2 tiros): verde ≥ 60%, ámbar ≥ 40%, rojo &lt; 40%
            </span>
          </div>
        </div>
      </div>
    `;
  }

  function getScopeAnalysisData(isSeason, matchForScope, dataset, matches, settings) {
    const reportApi = global.FutsalReport || {};
    if (isSeason) {
      if (typeof reportApi.buildSeasonAnalysis === 'function') {
        return {
          matchReportData: null,
          seasonAnalysis: reportApi.buildSeasonAnalysis(dataset, matches, settings)
        };
      }
      return {
        matchReportData: null,
        seasonAnalysis: {
          record: {
            played: dataset.team.matches,
            wins: dataset.team.wins,
            draws: dataset.team.draws,
            losses: dataset.team.losses
          },
          durationMin: Number((settings && settings.defaultHalfMinutes) || 25),
          venueSplit: [
            { label: 'Local', pj: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0 },
            { label: 'Visitante', pj: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0 }
          ],
          buckets: [],
          quintets: [],
          pairs: [],
          efficiency: computeFallbackEfficiency(dataset.team),
          leaders: []
        }
      };
    }

    if (matchForScope && typeof reportApi.buildMatchReport === 'function') {
      const rep = reportApi.buildMatchReport(matchForScope);
      let analysis = rep && rep.analysis ? rep.analysis : null;
      if (!analysis && typeof reportApi.buildMatchAnalysis === 'function' && rep) {
        const events = global.FutsalState.getMatchEvents(matchForScope.id);
        analysis = reportApi.buildMatchAnalysis({
          match: matchForScope,
          events,
          rows: rep.rows || dataset.rows,
          team: rep.team || dataset.team,
          durationMin: rep.durationMin || 25,
          starters: rep.starters || (matchForScope.squad && matchForScope.squad.starters) || []
        });
      }
      return {
        matchReportData: rep,
        matchAnalysis: analysis || {
          halves: [1],
          halfLenSec: 1500,
          intervalsByPlayer: {},
          quintets: [],
          pairs: [],
          buckets: [],
          timelineMarks: [],
          leaders: [],
          efficiency: computeFallbackEfficiency(dataset.team)
        },
        seasonAnalysis: null
      };
    }

    return {
      matchReportData: null,
      matchAnalysis: {
        halves: [1],
        halfLenSec: 1500,
        intervalsByPlayer: {},
        quintets: [],
        pairs: [],
        buckets: [],
        timelineMarks: [],
        leaders: [],
        efficiency: computeFallbackEfficiency(dataset.team)
      },
      seasonAnalysis: null
    };
  }

  function renderStatsView() {
    const container = document.getElementById('view-stats');
    if (!container || !container.classList.contains('active')) return;

    const { state, getActiveMatch } = global.FutsalState;
    const { escapeHtml, renderKitSVG } = global.FutsalUIKit;
    const { settings, matches } = state;

    const matchForScope =
      (selectedMatchId && matches.find((m) => m.id === selectedMatchId)) ||
      getActiveMatch() ||
      matches[0] ||
      null;
    if (matchForScope) selectedMatchId = matchForScope.id;

    const isSeason = scopeMode === 'season';
    const targetMatches = isSeason ? matches : matchForScope ? [matchForScope] : [];

    const hasBaseline =
      global.FutsalState && typeof global.FutsalState.hasSeasonBaseline === 'function'
        ? global.FutsalState.hasSeasonBaseline()
        : false;
    const baselineMatchCount = hasBaseline
      ? (() => {
          const bt = global.FutsalState.getSeasonBaseline().team || {};
          return (Number(bt.wins) || 0) + (Number(bt.draws) || 0) + (Number(bt.losses) || 0);
        })()
      : 0;
    const seasonMatchesCount = matches.filter(isPlayedMatch).length + baselineMatchCount;
    const orderedMatchesList = sortMatchesChronological(matches);
    const dataset = buildStatsDataset(targetMatches, { includeBaseline: isSeason });
    const { team, rows } = dataset;
    const sortedRows = sortRows(rows);
    const cols = getColumnsForTab(playerTab);
    const kitOpts = global.FutsalUIKit.getKitJerseyOptions(settings);
    const scopeData = getScopeAnalysisData(isSeason, matchForScope, dataset, matches, settings);
    const activeAnalysis = isSeason ? scopeData.seasonAnalysis : scopeData.matchAnalysis;
    const efficiency = (activeAnalysis && activeAnalysis.efficiency) || computeFallbackEfficiency(team);

    const returnLabel =
      returnView === 'matches'
        ? 'Partidos'
        : returnView === 'live'
        ? 'Partido en Vivo'
        : returnView === 'home'
        ? 'Inicio'
        : '';

    const shotTotal = team.shotsOn + team.shotsOff;
    const passP = pctNum(team.passesOk, team.passesOk + team.passesFail);
    const shotP = pctNum(team.shotsOn, shotTotal);
    const ourFouls = team.foulsAgainstH1 + team.foulsAgainstH2;
    const oppFouls = team.foulsForH1 + team.foulsForH2;
    const foulsTotal = ourFouls + oppFouls;
    const foulsPct = pctNum(ourFouls, foulsTotal);
    const cornersTotal = team.cornersFor + team.cornersAgainst;
    const cornersPct = pctNum(team.cornersFor, cornersTotal);
    const gkTotal = team.saves + team.goalsAgainst;
    const gkPct = pctNum(team.saves, gkTotal);
    const goalDiff = team.goalsFor - team.goalsAgainst;
    const totalYellow = (rows || []).reduce((sum, r) => sum + (r.yellow || 0), 0);
    const totalRed = (rows || []).reduce((sum, r) => sum + (r.red || 0), 0);

    // Banner de balance (Temporada o Partido concreto)
    let balanceBannerHtml = '';
    if (isSeason) {
      const playedMatchesOrdered = sortMatchesChronological(matches).filter(isPlayedMatch);

      const lastFive = playedMatchesOrdered.slice(-5);
      const streakHtml =
        lastFive.length > 0
          ? `<span class="season-streak-wrap">
               <span class="season-streak-label">Racha</span>
               <span class="season-streak-pills" aria-label="Racha de los últimos ${lastFive.length} partidos">
                 ${lastFive
                   .map((m, idx) => {
                     const gf = (m.liveState && m.liveState.teamScore) || 0;
                     const ga = (m.liveState && m.liveState.opponentScore) || 0;
                     const isAway = global.FutsalState.isMatchAway(m);
                     const scoreTxt = isAway ? `${ga}-${gf}` : `${gf}-${ga}`;
                     const letter = gf > ga ? 'V' : gf < ga ? 'D' : 'E';
                     const cls = gf > ga ? 'is-win' : gf < ga ? 'is-loss' : 'is-draw';
                     const latestCls = idx === lastFive.length - 1 ? ' is-latest' : '';
                     const tip = `${m.title} (${isAway ? 'Visitante' : 'Local'}) vs ${m.opponentName}: ${scoreTxt}`;
                     return `<button type="button" class="streak-pill ${cls}${latestCls}" data-streak-match="${m.id}" title="${escapeHtml(tip)}" aria-label="${escapeHtml(tip)}">${letter}</button>`;
                   })
                   .join('')}
               </span>
             </span>`
          : '';

      balanceBannerHtml = `
        <div class="card stats-balance-banner">
          <div class="stats-balance-team">
            <span class="squad-hero-kit is-club-kit">
              ${renderKitSVG(settings.shirtColor, settings.shortsColor, 'kit-svg-lg')}
            </span>
            <div class="stats-banner-meta">
              <div class="stats-banner-kicker">Resumen de temporada · ${team.matches} ${team.matches === 1 ? 'partido' : 'partidos'}</div>
              <div class="stats-banner-title-row">
                <span class="stats-banner-title is-club-name">${escapeHtml(settings.teamName)}</span>
                ${streakHtml}
              </div>
            </div>
          </div>

          <div class="stats-b-grid">
            <div class="stats-b-card">
              <span class="stats-b-label">Balance</span>
              <div class="stats-b-val stats-b-record">
                <span class="is-win">${team.wins}V</span>
                <span class="b-sep">·</span>
                <span class="is-draw">${team.draws}E</span>
                <span class="b-sep">·</span>
                <span class="is-loss">${team.losses}D</span>
              </div>
            </div>

            <div class="stats-b-card">
              <span class="stats-b-label">Goles F / C</span>
              <div class="stats-b-val">
                <span>${team.goalsFor} <small class="b-slash">/</small> ${team.goalsAgainst}</span>
                <span class="goal-diff-pill ${goalDiff > 0 ? 'is-pos' : goalDiff < 0 ? 'is-neg' : ''}">${goalDiff > 0 ? '+' + goalDiff : goalDiff}</span>
              </div>
            </div>

            <div class="stats-b-card">
              <span class="stats-b-label">Por partes</span>
              <div class="stats-b-val is-splits">
                <span>1.ª <strong>${team.goalsForH1}-${team.goalsAgainstH1}</strong></span>
                <span class="b-sep">·</span>
                <span>2.ª <strong>${team.goalsForH2}-${team.goalsAgainstH2}</strong></span>
              </div>
            </div>
          </div>
        </div>
      `;
    } else if (matchForScope) {
      const m = matchForScope;
      const isAway = global.FutsalState.isMatchAway(m);
      const gf = m.liveState.teamScore || 0;
      const ga = m.liveState.opponentScore || 0;
      const leftTeam = isAway
        ? { name: m.opponentName, shirt: m.opponentColor, shorts: m.opponentShortsColor || '#111827', score: ga, h1: team.goalsAgainstH1, h2: team.goalsAgainstH2, isClub: false }
        : { name: settings.teamName, shirt: settings.shirtColor, shorts: settings.shortsColor, score: gf, h1: team.goalsForH1, h2: team.goalsForH2, isClub: true };
      const rightTeam = isAway
        ? { name: settings.teamName, shirt: settings.shirtColor, shorts: settings.shortsColor, score: gf, h1: team.goalsForH1, h2: team.goalsForH2, isClub: true }
        : { name: m.opponentName, shirt: m.opponentColor, shorts: m.opponentShortsColor || '#111827', score: ga, h1: team.goalsAgainstH1, h2: team.goalsAgainstH2, isClub: false };
      const resText =
        m.status === 'pre'
          ? 'PENDIENTE'
          : m.status !== 'finished'
          ? 'EN CURSO'
          : gf > ga
          ? 'VICTORIA'
          : gf < ga
          ? 'DERROTA'
          : 'EMPATE';
      const resCls =
        resText === 'VICTORIA' ? 'is-win' : resText === 'DERROTA' ? 'is-loss' : 'is-draw';

      balanceBannerHtml = `
        <div class="card stats-balance-banner is-match-mode">
          <div class="stats-matchup-strip">
            <div class="stats-matchup-side">
              <span class="squad-hero-kit ${leftTeam.isClub ? 'is-club-kit' : ''}">${renderKitSVG(leftTeam.shirt, leftTeam.shorts, 'kit-svg-lg')}</span>
              <span class="stats-matchup-name ${leftTeam.isClub ? 'is-club-name' : ''}">${escapeHtml(leftTeam.name)}</span>
            </div>
            <div class="stats-matchup-center">
              <div class="stats-matchup-meta">${escapeHtml(m.title)} (${isAway ? 'Visitante' : 'Local'}) · ${escapeHtml(formatDisplayDate(m.date))}</div>
              <div class="stats-matchup-score">${leftTeam.score} : ${rightTeam.score}</div>
              <div class="stats-matchup-splits">
                <span class="record-pill ${resCls}">${resText}</span>
                <span>1.ª P (${leftTeam.h1}-${rightTeam.h1}) · 2.ª P (${leftTeam.h2}-${rightTeam.h2})</span>
              </div>
            </div>
            <div class="stats-matchup-side is-away">
              <span class="stats-matchup-name ${rightTeam.isClub ? 'is-club-name' : ''}">${escapeHtml(rightTeam.name)}</span>
              <span class="squad-hero-kit ${rightTeam.isClub ? 'is-club-kit' : ''}">${renderKitSVG(rightTeam.shirt, rightTeam.shorts, 'kit-svg-lg')}</span>
            </div>
          </div>
        </div>
      `;
    }

    const renderSplitBar = (leftVal, rightVal, leftPct, leftCls, rightCls) => {
      if (leftVal + rightVal === 0) {
        return '<div class="stats-split-track"><span class="stats-split-empty"></span></div>';
      }
      const rightPct = Math.max(0, 100 - leftPct);
      return `<div class="stats-split-track">
        ${leftPct > 0 ? `<span class="stats-split-fill ${leftCls}" style="width:${leftPct}%;"></span>` : ''}
        ${rightPct > 0 ? `<span class="stats-split-fill ${rightCls || 'is-opp'}" style="width:${rightPct}%;"></span>` : ''}
      </div>`;
    };

    const pos = team.possession || {};
    const hasPossession = pos.totalMs > 0;
    const possessionCardHtml = hasPossession
      ? (() => {
          const usPosPct = pctNum(pos.usMs, pos.totalMs);
          const oppPosPct = 100 - usPosPct;
          const h1Tot = (pos.usH1Ms || 0) + (pos.oppH1Ms || 0);
          const h2Tot = (pos.usH2Ms || 0) + (pos.oppH2Ms || 0);
          const h1Txt = h1Tot > 0 ? `${pctNum(pos.usH1Ms, h1Tot)}%-${100 - pctNum(pos.usH1Ms, h1Tot)}%` : '—';
          const h2Txt = h2Tot > 0 ? `${pctNum(pos.usH2Ms, h2Tot)}%-${100 - pctNum(pos.usH2Ms, h2Tot)}%` : '—';
          const usTimeTxt = global.FutsalTimer.formatElapsedClock(pos.usMs);
          const oppTimeTxt = global.FutsalTimer.formatElapsedClock(pos.oppMs);
          return `
            <div class="stats-kpi-card stats-kpi-card-wide">
              <div class="stats-kpi-top">
                <span class="stats-kpi-label stats-kpi-label-inline">Posesión estimada (Nos. vs Rival)${
                  isSeason
                    ? `<span class="stats-kpi-chip">${pos.matches} ${pos.matches === 1 ? 'Partido' : 'Partidos'}</span>`
                    : ''
                }</span>
                <strong class="stats-kpi-big"><span class="is-pos-us">${usPosPct}%</span> <small class="kpi-vs-sep">vs</small> <span class="is-pos-opp">${oppPosPct}%</span></strong>
              </div>
              ${renderSplitBar(pos.usMs, pos.oppMs, usPosPct, 'is-green', 'is-opp-red')}
              <div class="stats-kpi-foot">
                ${escapeHtml(settings.teamName || 'Nosotros')}: <strong>${usTimeTxt}</strong> · Rival: <strong>${oppTimeTxt}</strong> · 1.ª P: ${h1Txt} · 2.ª P: ${h2Txt}
              </div>
            </div>
          `;
        })()
      : `
        <div class="stats-kpi-card stats-kpi-card-wide is-empty-possession">
          <div class="stats-kpi-top">
            <span class="stats-kpi-label">Posesión estimada (Nos. vs Rival)</span>
            <strong class="stats-kpi-big is-muted-text">Sin registro</strong>
          </div>
          <div class="stats-split-track"><span class="stats-split-empty"></span></div>
          <div class="stats-kpi-foot">Activa el seguimiento de pases en directo para medir la posesión</div>
        </div>
      `;

    const matchAccents = getMatchAccentColors(settings, matchForScope);
    const accents = {
      usHex: matchAccents.usHex,
      oppHex: isSeason ? '#64748B' : matchAccents.oppHex
    };

    container.innerHTML = `
      <div class="page-shell">
        <!-- Cabecera limpia de Estadísticas -->
        <div class="card stats-hero-bar">
          <div class="stats-hero-left">
            ${
              returnView
                ? `<button type="button" id="btn-stats-back" class="btn-back-pill">← Volver a ${returnLabel}</button>`
                : `<span class="stats-hero-icon">${getStatsIconSvg('chart')}</span>`
            }
            <div>
              <h2 style="margin:0;">Estadísticas</h2>
              <div class="match-card-sub">
                ${
                  isSeason
                    ? `Acumulado global de la temporada (${team.matches} ${team.matches === 1 ? 'partido' : 'partidos'}${hasBaseline ? ' · incluye datos previos' : ''})`
                    : matchForScope
                    ? `${escapeHtml(matchForScope.title)} (${global.FutsalState.isMatchAway(matchForScope) ? 'Visitante' : 'Local'}) · vs ${escapeHtml(matchForScope.opponentName)}`
                    : 'Sin partidos registrados'
                }
              </div>
            </div>
          </div>

          <div class="stats-hero-controls">
            <div class="stats-seg-control" role="group" aria-label="Alcance">
              <button type="button" class="stats-seg-btn ${isSeason ? 'active' : ''}" id="btn-scope-season">Temporada (${seasonMatchesCount})</button>
              <button type="button" class="stats-seg-btn ${!isSeason ? 'active' : ''}" id="btn-scope-match" ${matches.length === 0 ? 'disabled' : ''}>Por partido</button>
            </div>

            ${
              !isSeason && orderedMatchesList.length > 0
                ? (() => {
                    const curIdx = matchForScope ? orderedMatchesList.findIndex((m) => m.id === matchForScope.id) : 0;
                    const hasPrev = curIdx > 0;
                    const hasNext = curIdx >= 0 && curIdx < orderedMatchesList.length - 1;
                    return `<div class="stats-match-nav-group">
                      ${orderedMatchesList.length > 1 ? `<button type="button" class="btn btn-sm stats-match-nav-btn" id="btn-stats-prev-match" ${hasPrev ? '' : 'disabled'} title="Jornada anterior" aria-label="Partido anterior">‹</button>` : ''}
                      <select id="stats-match-select" class="control-select stats-match-select">
                        ${orderedMatchesList
                          .map(
                            (m) =>
                              `<option value="${escapeHtml(m.id)}" ${matchForScope && m.id === matchForScope.id ? 'selected' : ''}>${escapeHtml(m.title)} · ${global.FutsalState.isMatchAway(m) ? 'Visitante' : 'Local'} vs ${escapeHtml(m.opponentName)}</option>`
                          )
                          .join('')}
                      </select>
                      ${orderedMatchesList.length > 1 ? `<button type="button" class="btn btn-sm stats-match-nav-btn" id="btn-stats-next-match" ${hasNext ? '' : 'disabled'} title="Siguiente jornada" aria-label="Siguiente partido">›</button>` : ''}
                    </div>`;
                  })()
                : ''
            }

            ${
              isSeason
                ? `<button type="button" id="btn-stats-baseline" class="btn btn-sm btn-stats-sec ${hasBaseline ? 'is-active' : ''}" title="Cargar o editar estadísticas acumuladas de jornadas anteriores">${getStatsIconSvg('history')}<span>Datos previos</span></button>`
                : ''
            }

            <button type="button" id="btn-stats-export" class="btn btn-sm btn-stats-export" ${matches.length === 0 && !hasBaseline ? 'disabled' : ''}>${getStatsIconSvg('download')}<span>Exportar</span></button>
          </div>
        </div>

        <div class="stats-jump-bar" aria-label="Ir rápido a sección">
          <button type="button" class="stats-jump-chip" data-jump-target="stats-sec-kpis">Resumen</button>
          <button type="button" class="stats-jump-chip" data-jump-target="stats-sec-analysis">Análisis</button>
          ${!isSeason && matchForScope ? '<button type="button" class="stats-jump-chip" data-jump-target="stats-sec-rotations">Rotaciones</button>' : ''}
          <button type="button" class="stats-jump-chip" data-jump-target="stats-players-section">Jugadores</button>
          ${isSeason ? '<button type="button" class="stats-jump-chip" data-jump-target="stats-sec-history">Historial</button>' : ''}
        </div>

        ${balanceBannerHtml}

        <!-- 1. Rejilla KPI principal + Posesión siempre visible -->
        <div class="stats-kpi-grid" id="stats-sec-kpis">
          ${
            !isSeason &&
            matchForScope &&
            !global.FutsalState.isTrackPassesEnabled(matchForScope) &&
            team.passesOk + team.passesFail === 0
              ? `<div class="stats-kpi-card">
                  <div class="stats-kpi-top">
                    <span class="stats-kpi-label">Precisión de pase</span>
                    <strong class="stats-kpi-big is-muted-text">Sin registro</strong>
                  </div>
                  <div class="stats-progress-track"><span class="stats-progress-fill is-green" style="width:0%;"></span></div>
                  <div class="stats-kpi-foot">Partido en modo Sin pases · ${team.turnovers} pérdidas</div>
                </div>`
              : isSeason && team.passesMatches === 0
              ? `<div class="stats-kpi-card">
                  <div class="stats-kpi-top">
                    <span class="stats-kpi-label">Precisión de pase</span>
                    <strong class="stats-kpi-big is-muted-text">Sin registro</strong>
                  </div>
                  <div class="stats-progress-track"><span class="stats-progress-fill is-green" style="width:0%;"></span></div>
                  <div class="stats-kpi-foot">Sin conteo de pases en los ${team.matches} ${team.matches === 1 ? 'partido' : 'partidos'} · ${team.turnovers} pérdidas</div>
                </div>`
              : `<div class="stats-kpi-card">
                  <div class="stats-kpi-top">
                    <span class="stats-kpi-label stats-kpi-label-inline">Precisión de pase${
                      isSeason
                        ? `<span class="stats-kpi-chip">${team.passesMatches} ${team.passesMatches === 1 ? 'Partido' : 'Partidos'}</span>`
                        : ''
                    }</span>
                    <strong class="stats-kpi-big is-green">${passP}%</strong>
                  </div>
                  <div class="stats-progress-track"><span class="stats-progress-fill is-green" style="width:${passP}%;"></span></div>
                  <div class="stats-kpi-foot">${team.passesOk} acertados · ${team.passesFail} fallados · ${team.turnovers} pérdidas</div>
                </div>`
          }

          <div class="stats-kpi-card">
            <div class="stats-kpi-top">
              <span class="stats-kpi-label">Puntería de tiro</span>
              <strong class="stats-kpi-big ${shotTotal > 0 ? 'is-blue' : 'is-muted'}">${shotTotal > 0 ? `${shotP}%` : '—'}</strong>
            </div>
            <div class="stats-progress-track"><span class="stats-progress-fill is-blue" style="width:${shotTotal > 0 ? shotP : 0}%;"></span></div>
            <div class="stats-kpi-foot">${shotTotal > 0 ? `${team.shotsOn} a puerta · ${team.shotsOff} fuera (${shotTotal} totales)` : 'Sin tiros registrados'}</div>
          </div>

          <div class="stats-kpi-card">
            <div class="stats-kpi-top">
              <span class="stats-kpi-label">Regates con éxito</span>
              <strong class="stats-kpi-big ${team.dribbleOk > 0 ? 'is-violet' : 'is-muted'}">${team.dribbleOk}</strong>
            </div>
            <div class="stats-kpi-foot">${
              team.dribbleOk > 0
                ? isSeason && team.matches > 0
                  ? `Media: ${(team.dribbleOk / team.matches).toFixed(1).replace('.', ',')} por partido`
                  : `${team.dribbleOk === 1 ? '1 regate completado' : `${team.dribbleOk} regates completados`}`
                : 'Sin regates registrados'
            }</div>
          </div>

          <div class="stats-kpi-card">
            <div class="stats-kpi-top">
              <span class="stats-kpi-label">Faltas (Nos. vs Rival)</span>
              <strong class="stats-kpi-big">${ourFouls} <small class="kpi-vs-sep">vs</small> ${oppFouls}</strong>
            </div>
            ${renderSplitBar(ourFouls, oppFouls, foulsPct, 'is-amber')}
            <div class="stats-kpi-foot">1.ª P: ${team.foulsAgainstH1}-${team.foulsForH1} · 2.ª P: ${team.foulsAgainstH2}-${team.foulsForH2}</div>
          </div>

          <div class="stats-kpi-card">
            <div class="stats-kpi-top">
              <span class="stats-kpi-label">Córners (Favor / Contra)</span>
              <strong class="stats-kpi-big">${team.cornersFor} <small class="kpi-vs-sep">vs</small> ${team.cornersAgainst}</strong>
            </div>
            ${renderSplitBar(team.cornersFor, team.cornersAgainst, cornersPct, 'is-blue')}
            <div class="stats-kpi-foot">${team.cornersFor} a favor · ${team.cornersAgainst} en contra</div>
          </div>

          <div class="stats-kpi-card">
            <div class="stats-kpi-top">
              <span class="stats-kpi-label">Defensa y portería</span>
              <strong class="stats-kpi-big is-defense-val">${team.recoveries} <small class="kpi-unit">recup.</small> · ${team.saves} <small class="kpi-unit">paradas</small></strong>
            </div>
            ${renderSplitBar(team.saves, team.goalsAgainst, gkPct, 'is-teal')}
            <div class="stats-kpi-foot">Recuperaciones: <strong>${team.recoveries}</strong> · Paradas: <strong>${team.saves}</strong> · Encajados: <strong>${team.goalsAgainst}</strong>${gkTotal > 0 ? ` (${gkPct}%)` : ''} · ${totalYellow} TA / ${totalRed} TR</div>
          </div>

          ${possessionCardHtml}
        </div>

        <!-- 2. Eficiencia (6 tarjetas explicadas) -->
        <div id="stats-sec-analysis"></div>
        ${renderEfficiencyHtml(efficiency, isSeason)}

        <!-- 3. Nosotros vs Rival(es) + Local vs Visitante / Goleadores -->
        ${renderComparisonAndContextHtml({
          isSeason,
          team,
          settings,
          matchForScope,
          seasonAnalysis: scopeData.seasonAnalysis,
          matchReportData: scopeData.matchReportData
        })}

        <!-- 4. Destacados ampliados -->
        ${renderLeadersSectionHtml(activeAnalysis && activeAnalysis.leaders, rows, isSeason)}

        <!-- 5. Tramos de 5 minutos (Mapa de calor) -->
        ${renderBucketsHeatmapHtml(activeAnalysis && activeAnalysis.buckets, isSeason)}

        <!-- 6. Línea de Tiempo + Minutos y Rotaciones (Por partido) -->
        ${
          !isSeason && matchForScope
            ? `${renderMatchTimelineHtml(activeAnalysis, accents, settings)}
               ${renderRotationsHtml(
                 activeAnalysis,
                 (scopeData.matchReportData && scopeData.matchReportData.rows) || rows,
                 accents.usHex
               )}`
            : ''
        }

        <!-- 6b. Quintetos más utilizados y Parejas de campo (ambos modos) -->
        ${renderCombosHtml(activeAnalysis && activeAnalysis.quintets, activeAnalysis && activeAnalysis.pairs, isSeason)}

        <!-- 7. Rendimiento por Jugador mejorado + Total Equipo + Glosario -->
        ${renderPlayersSectionHtml({
          sortedRows,
          rows,
          team,
          cols,
          playerTab,
          sortKey,
          sortDir,
          kitOpts,
          isSeason
        })}

        <!-- 8. Historial de Partidos (Temporada) -->
        ${isSeason ? renderMatchHistoryHtml(matches, team, scopeData.seasonAnalysis && scopeData.seasonAnalysis.record) : ''}
      </div>
    `;

    if (pendingScrollTarget === 'players') {
      pendingScrollTarget = null;
      global.requestAnimationFrame(() => {
        const playersCard = document.getElementById('stats-players-section');
        if (playersCard) playersCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }

    // Eventos
    const backBtn = container.querySelector('#btn-stats-back');
    if (backBtn) {
      backBtn.addEventListener('click', () => {
        const target = returnView || 'matches';
        returnView = null;
        pendingScrollTarget = null;
        global.FutsalState.setView(target);
      });
    }

    const seasonBtn = container.querySelector('#btn-scope-season');
    if (seasonBtn) {
      seasonBtn.addEventListener('click', () => {
        scopeMode = 'season';
        renderStatsView();
      });
    }

    const matchBtn = container.querySelector('#btn-scope-match');
    if (matchBtn) {
      matchBtn.addEventListener('click', () => {
        scopeMode = 'match';
        renderStatsView();
      });
    }

    const matchSelect = container.querySelector('#stats-match-select');
    if (matchSelect) {
      matchSelect.addEventListener('change', () => {
        selectedMatchId = matchSelect.value;
        renderStatsView();
      });
    }

    const prevMatchBtn = container.querySelector('#btn-stats-prev-match');
    if (prevMatchBtn) {
      prevMatchBtn.addEventListener('click', () => {
        const curIdx = matchForScope ? orderedMatchesList.findIndex((m) => m.id === matchForScope.id) : 0;
        if (curIdx > 0) {
          selectedMatchId = orderedMatchesList[curIdx - 1].id;
          renderStatsView();
        }
      });
    }

    const nextMatchBtn = container.querySelector('#btn-stats-next-match');
    if (nextMatchBtn) {
      nextMatchBtn.addEventListener('click', () => {
        const curIdx = matchForScope ? orderedMatchesList.findIndex((m) => m.id === matchForScope.id) : -1;
        if (curIdx >= 0 && curIdx < orderedMatchesList.length - 1) {
          selectedMatchId = orderedMatchesList[curIdx + 1].id;
          renderStatsView();
        }
      });
    }

    container.querySelectorAll('[data-jump-target]').forEach((jBtn) => {
      jBtn.addEventListener('click', () => {
        const target = document.getElementById(jBtn.dataset.jumpTarget);
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });

    function bindPlayersSectionEvents(sectionEl) {
      if (!sectionEl) return;
      sectionEl.querySelectorAll('[data-player-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          playerTab = btn.dataset.playerTab || 'summary';
          rerenderPlayersSectionOnly();
        });
      });

      sectionEl.querySelectorAll('[data-sort-col]').forEach((th) => {
        th.addEventListener('click', () => {
          const key = th.dataset.sortCol;
          if (sortKey === key) {
            sortDir = sortDir === 'desc' ? 'asc' : 'desc';
          } else {
            sortKey = key;
            sortDir = key === 'number' || key === 'name' ? 'asc' : 'desc';
          }
          rerenderPlayersSectionOnly();
        });
      });

      sectionEl.querySelectorAll('[data-open-stats-player]').forEach((el) => {
        el.addEventListener('click', () => {
          const plId = el.dataset.openStatsPlayer;
          if (plId && global.FutsalUISquad && typeof global.FutsalUISquad.openPlayerProfile === 'function') {
            global.FutsalUISquad.openPlayerProfile(plId);
          }
        });
      });
    }

    function rerenderPlayersSectionOnly() {
      const curSection = document.getElementById('stats-players-section');
      if (!curSection) {
        renderStatsView();
        return;
      }
      const nextSorted = sortRows(rows);
      const nextCols = getColumnsForTab(playerTab);
      curSection.outerHTML = renderPlayersSectionHtml({
        sortedRows: nextSorted,
        rows,
        team,
        cols: nextCols,
        playerTab,
        sortKey,
        sortDir,
        kitOpts,
        isSeason
      });
      bindPlayersSectionEvents(document.getElementById('stats-players-section'));
    }

    bindPlayersSectionEvents(document.getElementById('stats-players-section'));

    container.querySelectorAll('[data-streak-match]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mId = btn.dataset.streakMatch;
        if (!mId) return;
        scopeMode = 'match';
        selectedMatchId = mId;
        renderStatsView();
      });
    });

    container.querySelectorAll('[data-open-history-match]').forEach((rowEl) => {
      const openHistoryMatch = () => {
        const mId = rowEl.dataset.openHistoryMatch;
        if (!mId) return;
        scopeMode = 'match';
        selectedMatchId = mId;
        renderStatsView();
        container.scrollTop = 0;
      };
      rowEl.addEventListener('click', openHistoryMatch);
      rowEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openHistoryMatch();
        }
      });
    });

    const baselineBtn = container.querySelector('#btn-stats-baseline');
    if (baselineBtn) {
      baselineBtn.addEventListener('click', openSeasonBaselineModal);
    }

    const exportBtn = container.querySelector('#btn-stats-export');
    if (exportBtn) {
      exportBtn.addEventListener('click', () => {
        if (scopeMode === 'match' && matchForScope) {
          global.FutsalReport.openDownloadModal(matchForScope);
        } else {
          global.FutsalReport.openSeasonDownloadModal(dataset, matches);
        }
      });
    }
  }

  function openSeasonBaselineModal() {
    const { openModal, closeModal, escapeHtml, showToast } = global.FutsalUIKit;
    const baseline = global.FutsalState.getSeasonBaseline();
    const players = (global.FutsalState.state.players || [])
      .slice()
      .sort((a, b) => Number(a.number || 999) - Number(b.number || 999));
    const bt = baseline.team;

    openModal(`
      <div class="baseline-modal">
        <h3 class="modal-title">Datos previos de temporada</h3>
        <p class="modal-desc" style="margin-bottom:10px;">
          Introduce el acumulado de las jornadas jugadas antes de empezar a usar la app. Se sumará automáticamente a <strong>Temporada</strong> y al perfil de cada jugador, sin alterar los partidos individuales ni las medias de minutos en vivo.
        </p>

        <div class="baseline-section-title">Balance previo del equipo (opcional)</div>
        <div class="baseline-team-grid">
          <div class="baseline-team-field">
            <label for="bl-team-w">Victorias</label>
            <input id="bl-team-w" type="number" min="0" max="99" inputmode="numeric" value="${bt.wins}" />
          </div>
          <div class="baseline-team-field">
            <label for="bl-team-d">Empates</label>
            <input id="bl-team-d" type="number" min="0" max="99" inputmode="numeric" value="${bt.draws}" />
          </div>
          <div class="baseline-team-field">
            <label for="bl-team-l">Derrotas</label>
            <input id="bl-team-l" type="number" min="0" max="99" inputmode="numeric" value="${bt.losses}" />
          </div>
          <div class="baseline-team-field">
            <label for="bl-team-gf">Goles favor</label>
            <input id="bl-team-gf" type="number" min="0" max="999" inputmode="numeric" value="${bt.goalsFor}" />
          </div>
          <div class="baseline-team-field">
            <label for="bl-team-ga">Goles contra</label>
            <input id="bl-team-ga" type="number" min="0" max="999" inputmode="numeric" value="${bt.goalsAgainst}" />
          </div>
        </div>

        <div class="baseline-section-title" style="margin-top:12px;">Acumulado previo por jugador</div>
        <div class="baseline-table-wrap">
          <table class="baseline-table">
            <thead>
              <tr>
                <th class="bl-col-player">Jugador</th>
                <th>Titular</th>
                <th>Suplente</th>
                <th>Goles</th>
                <th>Asist.</th>
                <th title="Tarjetas amarillas"><span class="kpi-card-icon is-yellow bl-th-card" aria-label="Amarillas"></span></th>
                <th title="Tarjetas rojas"><span class="kpi-card-icon is-red bl-th-card" aria-label="Rojas"></span></th>
              </tr>
            </thead>
            <tbody>
              ${
                players.length === 0
                  ? '<tr><td colspan="7" style="text-align:center; padding:14px; color:var(--text-muted);">No hay jugadores en la plantilla.</td></tr>'
                  : players
                      .map((p) => {
                        const bp = baseline.players[p.id] || { starts: 0, subs: 0, goals: 0, assists: 0, yellow: 0, red: 0 };
                        return `
                          <tr data-bl-player="${p.id}">
                            <td class="bl-col-player">
                              <span class="bl-dorsal">${p.number}</span>
                              <span class="bl-name">${escapeHtml(p.name)}</span>
                            </td>
                            <td><input type="number" min="0" max="99" inputmode="numeric" data-bl-field="starts" value="${bp.starts}" aria-label="Titular ${escapeHtml(p.name)}" /></td>
                            <td><input type="number" min="0" max="99" inputmode="numeric" data-bl-field="subs" value="${bp.subs}" aria-label="Suplente ${escapeHtml(p.name)}" /></td>
                            <td><input type="number" min="0" max="999" inputmode="numeric" data-bl-field="goals" value="${bp.goals}" aria-label="Goles ${escapeHtml(p.name)}" /></td>
                            <td><input type="number" min="0" max="999" inputmode="numeric" data-bl-field="assists" value="${bp.assists}" aria-label="Asistencias ${escapeHtml(p.name)}" /></td>
                            <td><input type="number" min="0" max="99" inputmode="numeric" data-bl-field="yellow" value="${bp.yellow}" aria-label="Amarillas ${escapeHtml(p.name)}" /></td>
                            <td><input type="number" min="0" max="99" inputmode="numeric" data-bl-field="red" value="${bp.red}" aria-label="Rojas ${escapeHtml(p.name)}" /></td>
                          </tr>
                        `;
                      })
                      .join('')
              }
            </tbody>
          </table>
        </div>

        <div class="modal-actions modal-actions-spread" style="margin-top:12px;">
          <button type="button" class="btn btn-danger-soft btn-bl-reset" id="btn-bl-reset">Poner a cero</button>
          <button type="button" class="btn" id="btn-bl-cancel">Cancelar</button>
          <button type="button" class="btn btn-primary" id="btn-bl-save">Guardar datos previos</button>
        </div>
      </div>
    `, { wide: true });

    const modalCard = document.getElementById('modal-card');
    if (modalCard) {
      modalCard.querySelectorAll('input[type="number"]').forEach((inp) => {
        inp.addEventListener('focus', () => inp.select());
      });
    }

    const cleanupWide = () => {
      closeModal();
    };

    const cancelBtn = document.getElementById('btn-bl-cancel');
    if (cancelBtn) cancelBtn.addEventListener('click', cleanupWide);

    const resetBtn = document.getElementById('btn-bl-reset');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        if (modalCard) {
          modalCard.querySelectorAll('input[type="number"]').forEach((inp) => {
            inp.value = '0';
          });
        }
      });
    }

    const saveBtn = document.getElementById('btn-bl-save');
    if (saveBtn) {
      saveBtn.addEventListener('click', async () => {
        const readVal = (id) => Math.max(0, parseInt((document.getElementById(id) || {}).value, 10) || 0);
        const nextBaseline = {
          team: {
            wins: readVal('bl-team-w'),
            draws: readVal('bl-team-d'),
            losses: readVal('bl-team-l'),
            goalsFor: readVal('bl-team-gf'),
            goalsAgainst: readVal('bl-team-ga')
          },
          players: {}
        };
        if (modalCard) {
          modalCard.querySelectorAll('tr[data-bl-player]').forEach((tr) => {
            const pId = tr.dataset.blPlayer;
            const getF = (field) => {
              const el = tr.querySelector(`[data-bl-field="${field}"]`);
              return Math.max(0, parseInt(el ? el.value : '0', 10) || 0);
            };
            nextBaseline.players[pId] = {
              starts: getF('starts'),
              subs: getF('subs'),
              goals: getF('goals'),
              assists: getF('assists'),
              yellow: getF('yellow'),
              red: getF('red')
            };
          });
        }
        await global.FutsalState.saveSeasonBaseline(nextBaseline);
        cleanupWide();
        showToast('Datos previos de temporada guardados');
      });
    }
  }

  global.FutsalUIStats = {
    renderStatsView,
    openMatchStats,
    resetNavigationState,
    buildStatsDataset,
    openSeasonBaselineModal,
    isPlayedMatch,
    sortMatchesChronological
  };
})(window);

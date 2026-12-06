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

      const isPlayed = match.status !== 'pre' || events.length > 0 || hasRecordedTime;
      if (isPlayed) {
        team.matches += 1;
        const gf = live.teamScore || 0;
        const ga = live.opponentScore || 0;
        if (gf > ga) team.wins += 1;
        else if (gf < ga) team.losses += 1;
        else team.draws += 1;
      }

      team.goalsFor += live.teamScore || 0;
      team.goalsAgainst += live.opponentScore || 0;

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
        const row = playerRows[pId];
        if (!row) return;
        const starts = Number(bp.starts) || 0;
        const subs = Number(bp.subs) || 0;
        row.matchesPlayed += starts + subs;
        row.subsIn += subs;
        row.goals += Number(bp.goals) || 0;
        row.assists += Number(bp.assists) || 0;
        row.yellow += Number(bp.yellow) || 0;
        row.red += Number(bp.red) || 0;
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

  function pickLeader(rows, metricFn, tieBreakerFn) {
    let best = null;
    let bestVal = 0;
    let bestTie = -Infinity;
    rows.forEach((r) => {
      if (r.player.deleted) return;
      const val = metricFn(r);
      const tie = tieBreakerFn ? tieBreakerFn(r) : r.totalMs;
      if (val > bestVal || (val === bestVal && val > 0 && tie > bestTie)) {
        best = r;
        bestVal = val;
        bestTie = tie;
      }
    });
    return bestVal > 0 ? { row: best, val: bestVal } : null;
  }

  function buildLeadersHtml(rows) {
    const { escapeHtml, renderJerseySVG } = global.FutsalUIKit;

    const topScorer = pickLeader(rows, (r) => r.goals, (r) => r.assists);
    const topAssist = pickLeader(rows, (r) => r.assists, (r) => r.goals);
    const topMinutes = pickLeader(rows, (r) => r.totalMs, (r) => r.matchesPlayed);
    const topDefense =
      pickLeader(rows, (r) => r.recoveries, (r) => r.totalMs) ||
      pickLeader(rows, (r) => r.passesOk, (r) => pctNum(r.passesOk, r.passesOk + r.passesFail));

    const fourthLabel =
      topDefense && topDefense.row.recoveries > 0 ? 'Más recuperaciones' : 'Más pases OK';
    const fourthIcon = topDefense && topDefense.row.recoveries > 0 ? 'shield' : 'pass';
    const fourthVal =
      topDefense && topDefense.row.recoveries > 0
        ? `${topDefense.row.recoveries} rec.`
        : topDefense
        ? `${topDefense.row.passesOk} OK`
        : '—';

    const items = [
      {
        icon: 'goal',
        title: 'Máximo goleador',
        accent: 'is-blue',
        leader: topScorer,
        statText: topScorer ? `${topScorer.val} ${topScorer.val === 1 ? 'gol' : 'goles'}` : 'Sin goles'
      },
      {
        icon: 'assist',
        title: 'Máximo asistente',
        accent: 'is-green',
        leader: topAssist,
        statText: topAssist ? `${topAssist.val} asist.` : 'Sin asistencias'
      },
      {
        icon: 'clock',
        title: 'Más minutos',
        accent: 'is-slate',
        leader: topMinutes,
        statText: topMinutes ? global.FutsalTimer.formatElapsedClock(topMinutes.val) : '00:00'
      },
      {
        icon: fourthIcon,
        title: fourthLabel,
        accent: 'is-violet',
        leader: topDefense,
        statText: topDefense ? fourthVal : 'Sin datos'
      }
    ];

    const kitOpts = global.FutsalUIKit.getKitJerseyOptions(global.FutsalState.state.settings);

    return `
      <div class="stats-leaders-grid">
        ${items
          .map((item) => {
            const pl = item.leader ? item.leader.row.player : null;
            const isGk = pl ? getPosKey(pl.position) === 'gk' : false;
            const tag = pl && !pl.deleted ? 'button' : 'div';
            const attrs = pl && !pl.deleted ? `type="button" data-open-stats-player="${pl.id}"` : '';
            return `
              <${tag} class="stats-leader-card ${pl && !pl.deleted ? 'is-clickable' : ''}" ${attrs}>
                <div class="stats-leader-head">
                  <span class="stats-leader-badge ${item.accent}">${getStatsIconSvg(item.icon)}</span>
                  <span class="stats-leader-title">${item.title}</span>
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
                        </span>
                        <span class="stats-leader-name">${escapeHtml(pl.name)}</span>
                        <span class="stats-leader-pill ${item.accent}">${item.statText}</span>`
                      : `<span class="stats-leader-empty">${item.statText}</span>`
                  }
                </div>
              </${tag}>
            `;
          })
          .join('')}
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

  function renderStatsView() {
    const container = document.getElementById('view-stats');
    if (!container || !container.classList.contains('active')) return;

    const { state, getActiveMatch } = global.FutsalState;
    const { escapeHtml, renderKitSVG, renderJerseySVG } = global.FutsalUIKit;
    const { settings, matches } = state;

    const matchForScope =
      (selectedMatchId && matches.find((m) => m.id === selectedMatchId)) ||
      getActiveMatch() ||
      matches[0] ||
      null;
    if (matchForScope) selectedMatchId = matchForScope.id;

    const targetMatches =
      scopeMode === 'season'
        ? matches
        : matchForScope
        ? [matchForScope]
        : [];

    const hasBaseline =
      global.FutsalState && typeof global.FutsalState.hasSeasonBaseline === 'function'
        ? global.FutsalState.hasSeasonBaseline()
        : false;
    const dataset = buildStatsDataset(targetMatches, { includeBaseline: scopeMode === 'season' });
    const { team, rows } = dataset;
    const sortedRows = sortRows(rows);
    const cols = getColumnsForTab(playerTab);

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

    // Banner de balance (Temporada o Partido concreto)
    let balanceBannerHtml = '';
    if (scopeMode === 'season') {
      const extractJ = (t) => {
        const mNum = String(t || '').match(/\d+/);
        return mNum ? parseInt(mNum[0], 10) : Number.MAX_SAFE_INTEGER;
      };
      const playedMatchesOrdered = matches
        .filter((m) => {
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
          return m.status !== 'pre' || evs.length > 0 || hasTime;
        })
        .sort((a, b) => {
          const ja = extractJ(a.title);
          const jb = extractJ(b.title);
          if (ja !== jb) return ja - jb;
          const da = String(a.date || '');
          const db = String(b.date || '');
          if (da !== db) return da.localeCompare(db);
          return (a.createdAt || 0) - (b.createdAt || 0);
        });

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
              <div class="stats-matchup-meta">${escapeHtml(m.title)} (${isAway ? 'Visitante' : 'Local'}) · ${escapeHtml(m.date)}</div>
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

    const sortArrow = (key) => {
      if (sortKey !== key) return '';
      return sortDir === 'desc' ? ' ▼' : ' ▲';
    };

    const kitOpts = global.FutsalUIKit.getKitJerseyOptions(settings);
    const getCellCls = (c, r, text) => {
      const base = c.cls ? c.cls(r) : '';
      if (c.key === 'cards') {
        return [base, r.yellow > 0 || r.red > 0 ? 'val-cards-active' : 'is-zero-cell'].filter(Boolean).join(' ');
      }
      const str = String(text);
      const isZero = str === '0' || str === '—' || str === '00:00';
      return [base, isZero ? 'is-zero-cell' : ''].filter(Boolean).join(' ');
    };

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
                  scopeMode === 'season'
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
              <button type="button" class="stats-seg-btn ${scopeMode === 'season' ? 'active' : ''}" id="btn-scope-season">Temporada (${team.matches})</button>
              <button type="button" class="stats-seg-btn ${scopeMode === 'match' ? 'active' : ''}" id="btn-scope-match" ${matches.length === 0 ? 'disabled' : ''}>Por partido</button>
            </div>

            ${
              scopeMode === 'match' && matches.length > 0
                ? `<select id="stats-match-select" class="control-select stats-match-select">
                    ${matches
                      .map(
                        (m) =>
                          `<option value="${m.id}" ${matchForScope && m.id === matchForScope.id ? 'selected' : ''}>${escapeHtml(m.title)} · ${global.FutsalState.isMatchAway(m) ? 'Visitante' : 'Local'} vs ${escapeHtml(m.opponentName)}</option>`
                      )
                      .join('')}
                  </select>`
                : ''
            }

            ${
              scopeMode === 'season'
                ? `<button type="button" id="btn-stats-baseline" class="btn btn-sm btn-stats-sec ${hasBaseline ? 'is-active' : ''}" title="Cargar o editar estadísticas acumuladas de jornadas anteriores">${getStatsIconSvg('history')}<span>Datos previos</span></button>`
                : ''
            }

            <button type="button" id="btn-stats-export" class="btn btn-sm btn-stats-export" ${matches.length === 0 && !hasBaseline ? 'disabled' : ''}>${getStatsIconSvg('download')}<span>Exportar</span></button>
          </div>
        </div>

        ${balanceBannerHtml}

        <!-- 6 Tarjetas KPI simétricas (3x2 en tablet, 2x3 en móvil) -->
        <div class="stats-kpi-grid">
          ${
            scopeMode === 'match' &&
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
              : scopeMode === 'season' && team.passesMatches === 0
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
                      scopeMode === 'season'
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
                ? scopeMode === 'season' && team.matches > 0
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
              <strong class="stats-kpi-big">${team.recoveries} <small class="kpi-unit">rec.</small> · ${team.saves} <small class="kpi-unit">par.</small></strong>
            </div>
            ${renderSplitBar(team.saves, team.goalsAgainst, gkPct, 'is-teal')}
            <div class="stats-kpi-foot">Encajados: <strong>${team.goalsAgainst}</strong>${gkTotal > 0 ? ` · Eficacia portería: <strong>${gkPct}%</strong>` : ` · Recuperaciones: <strong>${team.recoveries}</strong>`}</div>
          </div>

          ${
            team.possession && team.possession.totalMs > 0
              ? (() => {
                  const pos = team.possession;
                  const usPosPct = pctNum(pos.usMs, pos.totalMs);
                  const oppPosPct = 100 - usPosPct;
                  const h1Tot = pos.usH1Ms + pos.oppH1Ms;
                  const h2Tot = pos.usH2Ms + pos.oppH2Ms;
                  const h1Txt = h1Tot > 0 ? `${pctNum(pos.usH1Ms, h1Tot)}%-${100 - pctNum(pos.usH1Ms, h1Tot)}%` : '—';
                  const h2Txt = h2Tot > 0 ? `${pctNum(pos.usH2Ms, h2Tot)}%-${100 - pctNum(pos.usH2Ms, h2Tot)}%` : '—';
                  const usTimeTxt = global.FutsalTimer.formatElapsedClock(pos.usMs);
                  const oppTimeTxt = global.FutsalTimer.formatElapsedClock(pos.oppMs);
                  return `
                    <div class="stats-kpi-card stats-kpi-card-wide">
                      <div class="stats-kpi-top">
                        <span class="stats-kpi-label stats-kpi-label-inline">Posesión estimada (Nos. vs Rival)${
                          scopeMode === 'season'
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
              : ''
          }
        </div>

        <!-- Líderes destacados -->
        ${buildLeadersHtml(rows)}

        <!-- Rendimiento por Jugador con pestañas de categoría y ordenación -->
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
                    const clickable = !p.deleted;
                    return `
                      <tr class="${p.deleted || p.active === false ? 'row-inactive' : ''} ${clickable ? 'stats-player-row-clickable' : ''}" ${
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
                            const cellCls = getCellCls(c, r, text);
                            const valHtml = c.strong ? `<strong>${text}</strong>` : text;
                            return `<td class="num-cell ${cellCls}">${valHtml}</td>`;
                          })
                          .join('')}
                      </tr>
                    `;
                  })
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>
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

    container.querySelectorAll('[data-player-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        playerTab = btn.dataset.playerTab || 'summary';
        renderStatsView();
      });
    });

    container.querySelectorAll('[data-sort-col]').forEach((th) => {
      th.addEventListener('click', () => {
        const key = th.dataset.sortCol;
        if (sortKey === key) {
          sortDir = sortDir === 'desc' ? 'asc' : 'desc';
        } else {
          sortKey = key;
          sortDir = key === 'number' || key === 'name' ? 'asc' : 'desc';
        }
        renderStatsView();
      });
    });

    container.querySelectorAll('[data-open-stats-player]').forEach((el) => {
      el.addEventListener('click', () => {
        const plId = el.dataset.openStatsPlayer;
        if (plId && global.FutsalUISquad && typeof global.FutsalUISquad.openPlayerProfile === 'function') {
          global.FutsalUISquad.openPlayerProfile(plId);
        }
      });
    });

    container.querySelectorAll('[data-streak-match]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mId = btn.dataset.streakMatch;
        if (!mId) return;
        scopeMode = 'match';
        selectedMatchId = mId;
        renderStatsView();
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

        <div class="modal-actions" style="margin-top:12px;">
          <button type="button" class="btn btn-danger-soft" id="btn-bl-reset" style="margin-right:auto;">Poner a cero</button>
          <button type="button" class="btn" id="btn-bl-cancel">Cancelar</button>
          <button type="button" class="btn btn-primary" id="btn-bl-save">Guardar datos previos</button>
        </div>
      </div>
    `);

    const modalCard = document.getElementById('modal-card');
    if (modalCard) {
      modalCard.classList.add('is-wide-modal');
      modalCard.querySelectorAll('input[type="number"]').forEach((inp) => {
        inp.addEventListener('focus', () => inp.select());
      });
    }

    const cleanupWide = () => {
      if (modalCard) modalCard.classList.remove('is-wide-modal');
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
    openSeasonBaselineModal
  };
})(window);

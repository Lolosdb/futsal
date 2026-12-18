(function (global) {
  'use strict';

  const EVENT_TEXT_LABELS = {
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

  // Fallback de solo lectura para eventos legados guardados en IndexedDB
  const LEGACY_EVENT_TEXT_LABELS = {
    dribble_fail: 'Regate fallado (hist.)'
  };

  function pctNum(part, total) {
    if (!total) return 0;
    return Math.round((part / total) * 100);
  }

  function stripHashFromNumber(str) {
    return String(str || '').replace(/#(?=\d)/g, '');
  }

  function formatPlayerText(id) {
    if (!id) return '—';
    const pl = global.FutsalState.getPlayerById(id);
    if (!pl) return 'Jugador eliminado';
    return `${pl.number} ${pl.name}`;
  }

  function formatPlayerClean(id) {
    if (!id) return '';
    const pl = global.FutsalState.getPlayerById(id);
    if (!pl) return 'Jugador eliminado';
    return `${pl.number} ${pl.name}`;
  }

  function formatDisplayDate(iso) {
    const s = String(iso || '').trim();
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : s || '—';
  }

  function buildMatchReport(match) {
    const { state, getMatchEvents, getPlayerById, getPlayerLiveTime } = global.FutsalState;
    const settings = state.settings;
    const live = match.liveState;
    const events = getMatchEvents(match.id)
      .slice()
      .sort((a, b) => {
        if (a.half !== b.half) return a.half - b.half;
        if (a.elapsedSec !== b.elapsedSec) return a.elapsedSec - b.elapsedSec;
        return (a.createdAt || 0) - (b.createdAt || 0);
      });

    const starters = (match.squad && match.squad.starters) || [];
    const bench = (match.squad && match.squad.bench) || [];
    const starterSet = new Set(starters);

    // Recopilar todos los jugadores implicados en el partido (convocatoria + cualquiera con datos)
    const idSet = new Set(starters.concat(bench));
    Object.keys(live.playerTimes || {}).forEach((id) => idSet.add(id));
    const c = live.counters || {};
    Object.keys(c.passesOk || {}).forEach((id) => idSet.add(id));
    Object.keys(c.passesFail || {}).forEach((id) => idSet.add(id));
    Object.keys(c.turnovers || {}).forEach((id) => idSet.add(id));
    events.forEach((ev) => {
      if (ev.playerId) idSet.add(ev.playerId);
      if (ev.assistPlayerId) idSet.add(ev.assistPlayerId);
      if (ev.playerInId) idSet.add(ev.playerInId);
      if (ev.playerOutId) idSet.add(ev.playerOutId);
    });

    const rowsMap = {};
    const ensureRow = (id) => {
      if (!id) return null;
      if (!rowsMap[id]) {
        const pl = getPlayerById(id) || {
          id,
          number: '?',
          name: 'Jugador eliminado',
          position: '—',
          deleted: true
        };
        const t = getPlayerLiveTime(match, id);
        rowsMap[id] = {
          player: pl,
          role: starterSet.has(id) ? 'Titular' : bench.includes(id) ? 'Suplente' : 'Extra',
          totalMs: t.totalMs || 0,
          subsIn: 0,
          plusMinus: 0,
          goals: 0,
          assists: 0,
          passesOk: 0,
          passesFail: 0,
          turnovers: 0,
          shotsOn: 0,
          shotsOff: 0,
          dribbleOk: 0,
          recoveries: 0,
          foulsCommitted: 0,
          foulsReceived: 0,
          yellow: 0,
          red: 0,
          saves: 0,
          goalsConceded: 0
        };
      }
      return rowsMap[id];
    };

    idSet.forEach((id) => ensureRow(id));

    const team = {
      goalsFor: live.teamScore || 0,
      goalsAgainst: live.opponentScore || 0,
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
      turnovers: 0,
      shotsOn: 0,
      shotsOff: 0,
      dribbleOk: 0,
      recoveries: 0,
      saves: 0,
      yellow: 0,
      red: 0
    };

    Object.entries(c.passesOk || {}).forEach(([id, v]) => {
      if (!v) return;
      team.passesOk += v;
      const r = ensureRow(id);
      if (r) r.passesOk += v;
    });
    Object.entries(c.passesFail || {}).forEach(([id, v]) => {
      if (!v) return;
      team.passesFail += v;
      const r = ensureRow(id);
      if (r) r.passesFail += v;
    });
    Object.entries(c.turnovers || {}).forEach(([id, v]) => {
      if (!v) return;
      team.turnovers += v;
      const r = ensureRow(id);
      if (r) r.turnovers += v;
    });

    const simCourt = new Set(starters);
    const simYellows = {};
    const goalScorers = [];
    const excelGoalScorers = [];

    const timeline = events.map((ev) => {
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
      if (ev.type === 'sub' && ev.playerInId) {
        const rin = ensureRow(ev.playerInId);
        if (rin) rin.subsIn += 1;
      } else if (ev.type === 'goal') {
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
        const min = Math.floor((ev.elapsedSec || 0) / 60);
        const assistTxt = ev.assistPlayerId ? ` (Asist: ${formatPlayerText(ev.assistPlayerId)})` : '';
        goalScorers.push(`${formatPlayerText(ev.playerId)} ${ev.half}.ª ${min}'${assistTxt}`);
        const cleanAssist = ev.assistPlayerId ? `, asist. ${formatPlayerClean(ev.assistPlayerId)}` : '';
        excelGoalScorers.push(`${formatPlayerClean(ev.playerId)} (${ev.half}.ª · ${min}'${cleanAssist})`);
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
        team.yellow += 1;
        if (pr) pr.yellow += 1;
      } else if (ev.type === 'card_red') {
        team.red += 1;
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

      const cleanNote = stripHashFromNumber(ev.note || '');
      let detail = '';
      if (ev.type === 'sub') {
        detail = ev.playerOutId
          ? `Entra ${formatPlayerText(ev.playerInId)} / Sale ${formatPlayerText(ev.playerOutId)}`
          : `Entra ${formatPlayerText(ev.playerInId)} (Completa quinteto)`;
      } else if (ev.type === 'goal') {
        detail = ev.assistPlayerId
          ? `${formatPlayerText(ev.playerId)} (Asist: ${formatPlayerText(ev.assistPlayerId)})`
          : `${formatPlayerText(ev.playerId)} (Sin asistencia)`;
      } else if (ev.type === 'foul_for' || ev.type === 'foul_against') {
        detail = ev.playerId ? formatPlayerText(ev.playerId) : 'Global equipo';
      } else if (ev.type === 'corner_for' || ev.type === 'corner_against') {
        detail = 'Acción global de equipo';
      } else if (ev.type === 'timeout') {
        detail = cleanNote || 'Tiempo muerto';
      } else {
        detail = formatPlayerText(ev.playerId) + (cleanNote ? ` · ${cleanNote}` : '');
      }

      let excelDetail = cleanNote;
      if (ev.type === 'sub') {
        if (!ev.playerOutId) {
          excelDetail =
            cleanNote && cleanNote !== 'Completa quinteto'
              ? `Completa quinteto · ${cleanNote}`
              : 'Completa quinteto';
        } else {
          excelDetail = cleanNote || '—';
        }
      } else if (ev.type === 'goal') {
        excelDetail = (ev.assistPlayerId ? 'Con asistencia' : 'Sin asistencia') + (cleanNote ? ` · ${cleanNote}` : '');
      } else if (ev.type === 'foul_for' || ev.type === 'foul_against') {
        excelDetail = !ev.playerId
          ? 'Sin jugador asignado' + (cleanNote ? ` · ${cleanNote}` : '')
          : cleanNote || '—';
      } else {
        excelDetail = cleanNote || '—';
      }

      const excelPlayer =
        ev.type === 'sub'
          ? formatPlayerClean(ev.playerInId) || '—'
          : ev.type === 'corner_for' || ev.type === 'corner_against' || ev.type === 'timeout'
          ? 'Equipo'
          : ev.playerId
          ? formatPlayerClean(ev.playerId)
          : 'Equipo';

      const excelOther =
        ev.type === 'sub'
          ? formatPlayerClean(ev.playerOutId)
          : ev.type === 'goal'
          ? formatPlayerClean(ev.assistPlayerId)
          : '';

      return {
        half: ev.half === 2 ? '2.ª Parte' : '1.ª Parte',
        halfNum: ev.half === 2 ? 2 : 1,
        minute: global.FutsalTimer.formatMatchMinute(ev.half, ev.elapsedSec || 0),
        type: ev.type,
        label: stripHashFromNumber(EVENT_TEXT_LABELS[ev.type] || LEGACY_EVENT_TEXT_LABELS[ev.type] || ev.type),
        player: ev.type === 'sub' ? formatPlayerText(ev.playerInId) : formatPlayerText(ev.playerId),
        other:
          ev.type === 'sub'
            ? formatPlayerText(ev.playerOutId)
            : ev.type === 'goal'
            ? formatPlayerText(ev.assistPlayerId)
            : '',
        detail,
        excelPlayer,
        excelOther,
        excelDetail,
        note: cleanNote
      };
    });

    const rows = Object.values(rowsMap).sort((a, b) => {
      if (a.role !== b.role) {
        const order = { Titular: 0, Suplente: 1, Extra: 2 };
        return (order[a.role] ?? 3) - (order[b.role] ?? 3);
      }
      return Number(a.player.number || 999) - Number(b.player.number || 999);
    });

    const timeouts = live.timeouts || {};
    const durationMin =
      match.halfMinutes ||
      Math.round(((live.clock && live.clock.durationMs) || global.FutsalTimer.HALF_DURATION_MS) / 60000);

    const resultText =
      match.status === 'pre'
        ? 'PENDIENTE'
        : match.status !== 'finished'
        ? 'EN CURSO'
        : team.goalsFor > team.goalsAgainst
        ? 'VICTORIA'
        : team.goalsFor < team.goalsAgainst
        ? 'DERROTA'
        : 'EMPATE';

    const possession =
      global.FutsalState && typeof global.FutsalState.getLivePossession === 'function'
        ? global.FutsalState.getLivePossession(match)
        : { usH1Ms: 0, oppH1Ms: 0, usH2Ms: 0, oppH2Ms: 0, usMs: 0, oppMs: 0, totalMs: 0, usPct: 0, oppPct: 0 };

    const analysis = buildMatchAnalysis({ match, events, rows, team, durationMin, starters });

    return {
      match,
      settings,
      durationMin,
      resultText,
      team,
      possession,
      timeouts: {
        teamUsed: (timeouts.teamH1 ? 1 : 0) + (timeouts.teamH2 ? 1 : 0),
        oppUsed: (timeouts.oppH1 ? 1 : 0) + (timeouts.oppH2 ? 1 : 0),
        teamH1: Boolean(timeouts.teamH1),
        teamH2: Boolean(timeouts.teamH2),
        oppH1: Boolean(timeouts.oppH1),
        oppH2: Boolean(timeouts.oppH2)
      },
      goalScorers,
      excelGoalScorers,
      rows,
      timeline,
      analysis
    };
  }

  /** Reconstruye los tramos de jugadores en pista y el balance GF/GC por tramo en un partido. */
  function extractCourtSegments(match, events, durationMin, starters) {
    const live = (match && match.liveState) || {};
    const clock = live.clock || {};
    const hasH2Event = events.some((ev) => ev.half === 2);
    const hasRecordedPlayerTime = Object.values(live.playerTimes || {}).some(
      (pt) => Number(pt && pt.totalMs) > 0 || Boolean(pt && pt.activeSince)
    );
    const halves = [1];
    if (
      match.status === 'half2' ||
      clock.half === 2 ||
      hasH2Event ||
      (match.status === 'finished' && !clock.half && !events.length && !hasRecordedPlayerTime)
    ) {
      halves.push(2);
    }

    const halfLenSec = Math.max(60, (Number(durationMin) || 25) * 60);
    const clampSec = (s) => Math.max(0, Math.min(halfLenSec, Number(s) || 0));
    if (match.status === 'pre' || (events.length === 0 && !hasRecordedPlayerTime)) {
      return { halves, halfLenSec, halfEndSec: { 1: 0, 2: 0 }, segments: [] };
    }

    const halfEndSec = {};
    halves.forEach((h) => {
      const maxEvSec = events.reduce((mx, ev) => (ev.half === h ? Math.max(mx, clampSec(ev.elapsedSec)) : mx), 0);
      if (h === clock.half) {
        const liveSec =
          global.FutsalTimer && typeof global.FutsalTimer.getElapsedSeconds === 'function'
            ? clampSec(global.FutsalTimer.getElapsedSeconds(clock))
            : 0;
        if (match.status === 'finished') {
          const remMs = Number(clock.remainingMs);
          if (Number.isFinite(remMs) && remMs > 0 && liveSec > 0) {
            halfEndSec[h] = Math.max(maxEvSec, liveSec);
          } else {
            halfEndSec[h] = halfLenSec;
          }
        } else {
          halfEndSec[h] = Math.max(maxEvSec, liveSec);
        }
      } else {
        halfEndSec[h] = halfLenSec;
      }
    });

    const sameCourt = (setObj, arr) => {
      if (setObj.size !== arr.length) return false;
      for (let i = 0; i < arr.length; i += 1) {
        if (!setObj.has(arr[i])) return false;
      }
      return true;
    };

    let court = new Set((starters || []).slice(0, 5));
    const yellowCount = {};
    const segments = [];

    halves.forEach((h) => {
      const hEvents = events.filter((ev) => (ev.half === 2 ? 2 : 1) === h);
      const endLimit = halfEndSec[h];
      let curStart = 0;
      let curSeg = {
        half: h,
        start: 0,
        end: 0,
        ids: Array.from(court).sort(),
        gf: 0,
        ga: 0
      };

      const switchCourt = (tSec, nextSet) => {
        const t = Math.min(endLimit, Math.max(curStart, tSec));
        if ((t > curStart || curSeg.gf > 0 || curSeg.ga > 0) && curSeg.ids.length > 0) {
          curSeg.end = t;
          segments.push(curSeg);
        }
        curStart = t;
        curSeg = {
          half: h,
          start: t,
          end: t,
          ids: Array.from(nextSet).sort(),
          gf: 0,
          ga: 0
        };
      };

      hEvents.forEach((ev) => {
        const t = Math.min(endLimit, Math.max(curStart, clampSec(ev.elapsedSec)));
        if (ev.type === 'sub') {
          const next = new Set(court);
          if (ev.playerOutId) next.delete(ev.playerOutId);
          if (ev.playerInId) next.add(ev.playerInId);
          if (!sameCourt(court, Array.from(next))) {
            court = next;
            switchCourt(t, court);
          }
        } else if (ev.type === 'card_red' && ev.playerId) {
          if (court.has(ev.playerId)) {
            const next = new Set(court);
            next.delete(ev.playerId);
            court = next;
            switchCourt(t, court);
          }
        } else if (ev.type === 'card_yellow' && ev.playerId) {
          yellowCount[ev.playerId] = (yellowCount[ev.playerId] || 0) + 1;
          if (yellowCount[ev.playerId] >= 2 && court.has(ev.playerId)) {
            const next = new Set(court);
            next.delete(ev.playerId);
            court = next;
            switchCourt(t, court);
          }
        } else if (ev.type === 'goal' || ev.type === 'goal_conceded') {
          if (Array.isArray(ev.onCourtIds) && ev.onCourtIds.length > 0 && !sameCourt(court, ev.onCourtIds)) {
            court = new Set(ev.onCourtIds);
            switchCourt(t, court);
          }
          if (ev.type === 'goal') curSeg.gf += 1;
          else curSeg.ga += 1;
        }
      });

      if ((endLimit > curStart || curSeg.gf > 0 || curSeg.ga > 0) && curSeg.ids.length > 0) {
        curSeg.end = endLimit;
        segments.push(curSeg);
      }
    });

    return { halves, halfLenSec, halfEndSec, segments };
  }

  /** Acumula tiempos, GF y GC por quinteto y por pareja de pista (sin portero). */
  function accumulateComboStats(segments, quintetMap, pairMap) {
    const { getPlayerById } = global.FutsalState;
    segments.forEach((seg) => {
      const dur = seg.end - seg.start;
      if ((dur <= 0 && seg.gf === 0 && seg.ga === 0) || seg.ids.length === 0) return;

      const qKey = seg.ids.join('|');
      if (!quintetMap[qKey]) {
        quintetMap[qKey] = { ids: seg.ids.slice(), sec: 0, gf: 0, ga: 0 };
      }
      quintetMap[qKey].sec += dur;
      quintetMap[qKey].gf += seg.gf;
      quintetMap[qKey].ga += seg.ga;

      const fieldIds = seg.ids.filter((id) => {
        const pl = getPlayerById(id);
        return !pl || pl.position !== 'Portero';
      });
      for (let i = 0; i < fieldIds.length; i += 1) {
        for (let j = i + 1; j < fieldIds.length; j += 1) {
          const a = fieldIds[i];
          const b = fieldIds[j];
          const pIds = a < b ? [a, b] : [b, a];
          const pKey = `${pIds[0]}|${pIds[1]}`;
          if (!pairMap[pKey]) {
            pairMap[pKey] = { ids: pIds, sec: 0, gf: 0, ga: 0 };
          }
          pairMap[pKey].sec += dur;
          pairMap[pKey].gf += seg.gf;
          pairMap[pKey].ga += seg.ga;
        }
      }
    });
  }

  /** Ordena y formatea los top quintetos (6) y parejas (8) con al menos 30 s juntos. */
  function finalizeComboLists(quintetMap, pairMap) {
    const formatIdsLabel = (ids) => ids.map((id) => formatPlayerText(id)).join(' · ');
    const quintets = Object.values(quintetMap)
      .filter((q) => q.sec >= 30)
      .sort((a, b) => b.sec - a.sec)
      .slice(0, 6)
      .map((q) => ({
        ...q,
        label: formatIdsLabel(q.ids),
        pm: q.gf - q.ga
      }));
    const pairs = Object.values(pairMap)
      .filter((p) => p.sec >= 30)
      .sort((a, b) => b.sec - a.sec)
      .slice(0, 8)
      .map((p) => ({
        ...p,
        label: formatIdsLabel(p.ids),
        pm: p.gf - p.ga
      }));
    return { quintets, pairs };
  }

  /** Crea la estructura de tramos de 5 minutos para las partes indicadas. */
  function createEmptyBuckets(halves, durationMin) {
    const buckets = [];
    const dur = Math.max(5, Number(durationMin) || 25);
    halves.forEach((h) => {
      for (let start = 0; start < dur; start += 5) {
        const end = Math.min(start + 5, dur);
        buckets.push({
          half: h,
          startMin: start,
          endMin: end,
          label: `${h}.ª ${start}-${end}'`,
          shortLabel: `${start}-${end}'`,
          gf: 0,
          ga: 0,
          shots: 0,
          oppShotsOn: 0,
          rec: 0,
          foulsC: 0,
          foulsR: 0
        });
      }
    });
    return buckets;
  }

  /** Suma los eventos de un partido en los tramos de 5 minutos correspondientes. */
  function accumulateMatchBuckets(buckets, events, durationMin) {
    const dur = Math.max(5, Number(durationMin) || 25);
    const maxSec = dur * 60;
    const clampSec = (s) => Math.max(0, Math.min(maxSec, Number(s) || 0));
    events.forEach((ev) => {
      const h = ev.half === 2 ? 2 : 1;
      const sec = clampSec(ev.elapsedSec);
      const b = buckets.find((bk) => {
        if (bk.half !== h) return false;
        const isLast = bk.endMin >= dur;
        return sec >= bk.startMin * 60 && (isLast ? sec <= bk.endMin * 60 : sec < bk.endMin * 60);
      });
      if (!b) return;
      if (ev.type === 'goal') {
        b.gf += 1;
        b.shots += 1;
      } else if (ev.type === 'goal_conceded') {
        b.ga += 1;
        b.oppShotsOn += 1;
      } else if (ev.type === 'shot_on' || ev.type === 'shot_off') {
        b.shots += 1;
      } else if (ev.type === 'save') {
        b.oppShotsOn += 1;
      } else if (ev.type === 'recovery') {
        b.rec += 1;
      } else if (ev.type === 'foul_against') {
        b.foulsC += 1;
      } else if (ev.type === 'foul_for') {
        b.foulsR += 1;
      }
    });
  }

  /** Calcula los indicadores globales de eficiencia a partir de los totales de equipo. */
  function computeEfficiencyMetrics(team) {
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

  function extractJornadaOrderReport(title) {
    const mNum = String(title || '').match(/\d+/);
    if (!mNum) return Number.MAX_SAFE_INTEGER;
    const n = parseInt(mNum[0], 10);
    return Number.isFinite(n) && n < 1000 ? n : Number.MAX_SAFE_INTEGER;
  }

  function sortMatchesChronologicalReport(matches) {
    return (matches || []).slice().sort((a, b) => {
      const ja = extractJornadaOrderReport(a.title);
      const jb = extractJornadaOrderReport(b.title);
      if (ja !== jb) return ja - jb;
      const da = String(a.date || '');
      const db = String(b.date || '');
      if (da !== db) return da.localeCompare(db);
      return (a.createdAt || 0) - (b.createdAt || 0);
    });
  }

  function isPlayedMatchReport(m, preloadedEvents) {
    if (!m) return false;
    const live = m.liveState || {};
    const gf = Number(live.teamScore) || 0;
    const ga = Number(live.opponentScore) || 0;
    if (m.status !== 'pre' || gf > 0 || ga > 0) return true;
    const evs =
      preloadedEvents ||
      (global.FutsalState && typeof global.FutsalState.getMatchEvents === 'function'
        ? global.FutsalState.getMatchEvents(m.id)
        : []);
    if (evs && evs.length > 0) return true;
    if (global.FutsalState && typeof global.FutsalState.getPlayerLiveTime === 'function') {
      const ids = new Set(
        Object.keys(live.playerTimes || {})
          .concat(live.onCourtIds || [])
          .concat(live.benchIds || [])
      );
      let hasTime = false;
      ids.forEach((id) => {
        if (global.FutsalState.getPlayerLiveTime(m, id).totalMs > 0) hasTime = true;
      });
      if (hasTime) return true;
    }
    return false;
  }

  function isRowActiveReport(r) {
    if (!r) return false;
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

  /** Selecciona los líderes por categoría para Partido o Temporada. */
  function pickLeadersFromRows(rows, options) {
    const opts = options || {};
    const seasonMode = Boolean(opts.seasonMode);
    const formatWinners = (winners) => {
      const names = winners.map((r) => `${r.player.number} ${r.player.name}`);
      if (names.length <= 2) return names.join(' / ');
      return `${names[0]} / ${names[1]} y ${names.length - 2} más`;
    };
    const getPj = (w, useLive) => {
      const raw = useLive && w.liveMatchesPlayed !== undefined ? w.liveMatchesPlayed : w.matchesPlayed;
      return Math.max(0, Number(raw) || 0);
    };
    const hasUniformPositivePj = (ws, useLive) =>
      ws.length > 0 && getPj(ws[0], useLive) > 0 && ws.every((w) => getPj(w, useLive) === getPj(ws[0], useLive));
    const perMatchSuffix = (m, ws, signed, useLive) => {
      if (!seasonMode || !hasUniformPositivePj(ws, useLive)) return '';
      const avg = (m / getPj(ws[0], useLive)).toFixed(1);
      return ` (${signed && m >= 0 ? '+' : ''}${avg}/PJ)`;
    };

    const leaders = [];
    const activePool = (rows || []).filter((r) => {
      if (!r || !r.player || r.player.deleted || r.player.active === false) return false;
      return true;
    });
    const pickFrom = (title, getVal, formatVal) => {
      let max = -Infinity;
      let winners = [];
      activePool.forEach((r) => {
        const v = getVal(r);
        if (v > max) {
          max = v;
          winners = [r];
        } else if (v === max) {
          winners.push(r);
        }
      });
      if (!winners.length || max <= 0) return;
      leaders.push({
        title,
        players: formatWinners(winners),
        playerIds: winners.map((r) => r.player.id),
        value: formatVal(max, winners)
      });
    };

    pickFrom('Más goles', (r) => r.goals, (m, ws) => `${m}${perMatchSuffix(m, ws, false, false)}`);
    pickFrom('Más asistencias', (r) => r.assists, (m, ws) => `${m}${perMatchSuffix(m, ws, false, false)}`);
    pickFrom(
      'Más pases buenos',
      (r) => r.passesOk,
      (m, ws) => {
        const pcts = ws.map((w) => pctNum(w.passesOk, w.passesOk + w.passesFail));
        const samePct = pcts.every((p) => p === pcts[0]);
        if (seasonMode) {
          const pjTxt = hasUniformPositivePj(ws, true) ? ` · ${(m / getPj(ws[0], true)).toFixed(1)}/PJ` : '';
          return samePct ? `${m} (${pcts[0]}%${pjTxt})` : `${m} pases${perMatchSuffix(m, ws, false, true)}`;
        }
        return samePct ? `${m} (${pcts[0]}%)` : `${m} pases`;
      }
    );
    pickFrom('Más recuperaciones', (r) => r.recoveries, (m, ws) => `${m}${perMatchSuffix(m, ws, false, true)}`);
    pickFrom(
      'Más tiros',
      (r) => r.shotsOn + r.shotsOff,
      (m, ws) => {
        const ons = ws.map((w) => w.shotsOn);
        const sameOn = ons.every((o) => o === ons[0]);
        if (seasonMode) {
          const pjTxt = hasUniformPositivePj(ws, true) ? ` · ${(m / getPj(ws[0], true)).toFixed(1)}/PJ` : '';
          return sameOn ? `${m} (${ons[0]} TP${pjTxt})` : `${m} tiros${perMatchSuffix(m, ws, false, true)}`;
        }
        return sameOn ? `${m} (${ons[0]} a puerta)` : `${m} tiros`;
      }
    );
    pickFrom(
      'Más minutos',
      (r) => r.totalMs,
      (m, ws) => {
        const totStr = global.FutsalTimer.formatElapsedClock(m);
        if (!seasonMode || !hasUniformPositivePj(ws, true)) return totStr;
        const avgStr = global.FutsalTimer.formatElapsedClock(Math.round(m / getPj(ws[0], true)));
        return `${totStr} (${avgStr}/PJ)`;
      }
    );
    pickFrom('Más regates', (r) => r.dribbleOk, (m, ws) => `${m}${perMatchSuffix(m, ws, false, true)}`);
    pickFrom('Mejor +/-', (r) => r.plusMinus, (m, ws) => `+${m}${perMatchSuffix(m, ws, true, true)}`);
    pickFrom('Más paradas', (r) => r.saves, (m, ws) => `${m}${perMatchSuffix(m, ws, false, true)}`);

    return leaders;
  }

  function buildMatchAnalysis(ctx) {
    const { match, events, rows, team, durationMin, starters } = ctx;
    const { halves, halfLenSec, halfEndSec, segments } = extractCourtSegments(match, events, durationMin, starters);

    const intervalsByPlayer = {};
    segments.forEach((seg) => {
      seg.ids.forEach((id) => {
        if (!intervalsByPlayer[id]) intervalsByPlayer[id] = [];
        const list = intervalsByPlayer[id];
        const prev = list[list.length - 1];
        if (prev && prev.half === seg.half && prev.end === seg.start) {
          prev.end = seg.end;
        } else {
          list.push({ half: seg.half, start: seg.start, end: seg.end });
        }
      });
    });

    const quintetMap = {};
    const pairMap = {};
    accumulateComboStats(segments, quintetMap, pairMap);
    const { quintets, pairs } = finalizeComboLists(quintetMap, pairMap);

    const buckets = createEmptyBuckets(halves, durationMin);
    accumulateMatchBuckets(buckets, events, durationMin);

    const clampSec = (s) => Math.max(0, Math.min(halfLenSec, Number(s) || 0));
    const timelineMarks = [];
    const foulUsCount = { 1: 0, 2: 0 };
    const foulOppCount = { 1: 0, 2: 0 };
    events.forEach((ev) => {
      const h = ev.half === 2 ? 2 : 1;
      const sec = clampSec(ev.elapsedSec);
      if (ev.type === 'goal') {
        const pl = ev.playerId ? global.FutsalState.getPlayerById(ev.playerId) : null;
        timelineMarks.push({ half: h, sec, kind: 'goal', side: 'us', label: pl ? String(pl.number) : '' });
      } else if (ev.type === 'goal_conceded') {
        timelineMarks.push({ half: h, sec, kind: 'goal_conceded', side: 'opp', label: '' });
      } else if (ev.type === 'shot_on') {
        timelineMarks.push({ half: h, sec, kind: 'shot_on', side: 'us', label: '' });
      } else if (ev.type === 'shot_off') {
        timelineMarks.push({ half: h, sec, kind: 'shot_off', side: 'us', label: '' });
      } else if (ev.type === 'save') {
        timelineMarks.push({ half: h, sec, kind: 'save', side: 'opp', label: '' });
      } else if (ev.type === 'card_yellow' || ev.type === 'card_red') {
        timelineMarks.push({ half: h, sec, kind: ev.type, side: 'us', label: '' });
      } else if (ev.type === 'foul_against') {
        timelineMarks.push({ half: h, sec, kind: 'foul_us', side: 'us', label: '' });
        foulUsCount[h] += 1;
        if (foulUsCount[h] === 5) {
          timelineMarks.push({ half: h, sec, kind: 'fifth_foul', side: 'us', label: '5.ª F' });
        }
      } else if (ev.type === 'foul_for') {
        timelineMarks.push({ half: h, sec, kind: 'foul_opp', side: 'opp', label: '' });
        foulOppCount[h] += 1;
        if (foulOppCount[h] === 5) {
          timelineMarks.push({ half: h, sec, kind: 'fifth_foul', side: 'opp', label: '5.ª F' });
        }
      } else if (ev.type === 'timeout') {
        const side = ev.teamSide === 'opp' ? 'opp' : 'us';
        timelineMarks.push({ half: h, sec, kind: 'timeout', side, label: 'TM' });
      }
    });

    const leaders = pickLeadersFromRows(rows, { seasonMode: false });
    const efficiency = computeEfficiencyMetrics(team);

    return {
      halves,
      halfLenSec,
      halfEndSec,
      segments,
      intervalsByPlayer,
      quintets,
      pairs,
      buckets,
      timelineMarks,
      leaders,
      efficiency
    };
  }

  /** Agrega métricas avanzadas de toda la temporada (tramos, quintetos, parejas, local/visitante y líderes). */
  function buildSeasonAnalysis(dataset, matches, settings) {
    const cfg = settings || (global.FutsalState && global.FutsalState.state && global.FutsalState.state.settings) || {};
    const { team, rows } = dataset;
    const record = computeSeasonRecord(matches);
    const durationMin = Number((cfg && (cfg.defaultHalfMinutes || cfg.halfDurationMin))) || 25;
    const getEventsFn =
      global.FutsalState && typeof global.FutsalState.getMatchEvents === 'function'
        ? global.FutsalState.getMatchEvents
        : () => [];
    const isAwayFn =
      global.FutsalState && typeof global.FutsalState.isMatchAway === 'function'
        ? global.FutsalState.isMatchAway
        : (m) => m && m.venue === 'away';

    const home = { label: 'Local', pj: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0 };
    const away = { label: 'Visitante', pj: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0 };
    const quintetMap = {};
    const pairMap = {};
    const buckets = createEmptyBuckets([1, 2], durationMin);

    (matches || []).forEach((m) => {
      if (!m) return;
      const live = m.liveState || {};
      const evs = (getEventsFn(m.id) || []).slice().sort((a, b) => {
        if (a.half !== b.half) return a.half - b.half;
        if (a.elapsedSec !== b.elapsedSec) return a.elapsedSec - b.elapsedSec;
        return (a.createdAt || 0) - (b.createdAt || 0);
      });
      if (!isPlayedMatchReport(m, evs)) return;

      const gf = live.teamScore || 0;
      const ga = live.opponentScore || 0;
      const vBucket = isAwayFn(m) ? away : home;
      vBucket.pj += 1;
      vBucket.gf += gf;
      vBucket.ga += ga;
      if (gf > ga) vBucket.w += 1;
      else if (gf < ga) vBucket.l += 1;
      else vBucket.d += 1;

      accumulateMatchBuckets(buckets, evs, durationMin);

      const mDur =
        m.halfMinutes ||
        Math.round(((live.clock && live.clock.durationMs) || durationMin * 60000) / 60000) ||
        durationMin;
      const mStarters = (m.squad && m.squad.starters) || [];
      const { segments } = extractCourtSegments(m, evs, mDur, mStarters);
      accumulateComboStats(segments, quintetMap, pairMap);
    });

    const { quintets, pairs } = finalizeComboLists(quintetMap, pairMap);
    const efficiency = computeEfficiencyMetrics(team);
    const leaders = pickLeadersFromRows(rows, { seasonMode: true, fallbackMatches: record.played });

    return {
      record,
      durationMin,
      venueSplit: [home, away],
      buckets,
      quintets,
      pairs,
      efficiency,
      leaders
    };
  }

  // =========================================================================
  // 1. GENERADOR DE PDF BINARIO NATIVO (A4 Apaisado, 100% offline)
  // =========================================================================
  const WINANSI_MAP = {
    0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85,
    0x2020: 0x86, 0x2021: 0x87, 0x02c6: 0x88, 0x2030: 0x89, 0x0160: 0x8a,
    0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x2018: 0x91, 0x2019: 0x92,
    0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97,
    0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b, 0x0153: 0x9c,
    0x017e: 0x9e, 0x0178: 0x9f
  };

  function encodePdfText(input) {
    const str = String(input === null || input === undefined ? '' : input);
    const bytes = [];
    for (let i = 0; i < str.length; i += 1) {
      const code = str.charCodeAt(i);
      if (code === 0x28 || code === 0x29 || code === 0x5c) {
        bytes.push(0x5c, code);
      } else if (code >= 0x20 && code <= 0x7e) {
        bytes.push(code);
      } else if (code >= 0xa0 && code <= 0xff) {
        bytes.push(code);
      } else if (WINANSI_MAP[code] !== undefined) {
        bytes.push(WINANSI_MAP[code]);
      } else if (code >= 0xd800 && code <= 0xdbff) {
        i += 1; // Omitir emojis / pares sustitutos
      } else {
        bytes.push(0x20);
      }
    }
    return bytes;
  }

  function parseHexRgb01(hex) {
    const clean = String(hex || '').replace('#', '');
    if (clean.length !== 6) return null;
    const r = parseInt(clean.slice(0, 2), 16) / 255;
    const g = parseInt(clean.slice(2, 4), 16) / 255;
    const b = parseInt(clean.slice(4, 6), 16) / 255;
    if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return null;
    return [r, g, b];
  }

  function hexToPdfRgb(hex) {
    const rgb = parseHexRgb01(hex);
    if (!rgb) return '0.15 0.39 0.92';
    return `${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)}`;
  }

  function hexLuminance(hex) {
    const rgb = parseHexRgb01(hex);
    if (!rgb) return null;
    return 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2];
  }

  function isDarkHexPdf(hex) {
    const lum = hexLuminance(hex);
    return lum !== null && lum < 0.45;
  }

  function pickAccentHex(shirt, shorts) {
    const sLum = hexLuminance(shirt);
    if (sLum !== null) {
      if (sLum <= 0.85) return shirt;
      const shLum = hexLuminance(shorts);
      if (shLum !== null && shLum <= 0.85) return shorts;
      return '#94A3B8';
    }
    const shLum = hexLuminance(shorts);
    if (shLum !== null && shLum <= 0.85) return shorts;
    return '#64748B';
  }

  function getTeamAccents(settings, match) {
    const usHex = pickAccentHex(settings && settings.shirtColor, settings && settings.shortsColor);
    let oppHex = pickAccentHex(match && match.opponentColor, match && match.opponentShortsColor);
    const u = parseHexRgb01(usHex) || [0.39, 0.45, 0.55];
    const o = parseHexRgb01(oppHex) || [0.39, 0.45, 0.55];
    const dist = Math.hypot(u[0] - o[0], u[1] - o[1], u[2] - o[2]) / Math.sqrt(3);
    if (dist < 0.18) {
      oppHex = usHex === '#64748B' ? '#94A3B8' : '#64748B';
    }
    return { usHex, oppHex };
  }

  function mixWithWhite(rgbHexOrStr, t) {
    const factor = Math.max(0, Math.min(1, Number(t) || 0));
    let rgb = parseHexRgb01(rgbHexOrStr);
    if (!rgb && typeof rgbHexOrStr === 'string') {
      const parts = rgbHexOrStr.trim().split(/\s+/).map(Number);
      if (parts.length === 3 && parts.every((n) => !Number.isNaN(n))) {
        rgb = parts;
      }
    }
    if (!rgb) rgb = [0.58, 0.64, 0.72];
    const r = 1 - factor * (1 - rgb[0]);
    const g = 1 - factor * (1 - rgb[1]);
    const b = 1 - factor * (1 - rgb[2]);
    return `${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)}`;
  }

  function pdfStrWidthApprox(text, size, bold) {
    const s = String(text || '');
    let w = 0;
    for (let i = 0; i < s.length; i += 1) {
      const ch = s[i];
      if ('ilI.,:;\'!| '.includes(ch)) w += 0.28;
      else if ('mwMW@#%&'.includes(ch)) w += 0.78;
      else if (ch >= 'A' && ch <= 'Z') w += 0.65;
      else w += 0.52;
    }
    return w * size * (bold ? 1.07 : 1);
  }

  function truncatePdfText(text, maxWidth, fontSize, bold) {
    const s = String(text || '');
    if (pdfStrWidthApprox(s, fontSize, bold) <= maxWidth) return s;
    let out = s;
    while (out.length > 1 && pdfStrWidthApprox(out + '...', fontSize, bold) > maxWidth) {
      out = out.slice(0, -1);
    }
    return out + '...';
  }

  function createPdfPageBuilder() {
    const W = 841.89;
    const H = 595.28;
    const pages = [];
    let cmds = [];

    const yPdf = (topY) => (H - topY).toFixed(2);

    const newPage = () => {
      cmds = [];
      pages.push(cmds);
    };

    const rect = (x, topY, w, h, fillRgb, strokeRgb, lineWidth) => {
      const by = (H - topY - h).toFixed(2);
      const parts = [];
      if (fillRgb) parts.push(`${fillRgb} rg`);
      if (strokeRgb) parts.push(`${strokeRgb} RG ${lineWidth || 0.75} w`);
      parts.push(`${x.toFixed(2)} ${by} ${w.toFixed(2)} ${h.toFixed(2)} re`);
      if (fillRgb && strokeRgb) parts.push('B');
      else if (fillRgb) parts.push('f');
      else parts.push('S');
      cmds.push(parts.join(' '));
    };

    const line = (x1, topY1, x2, topY2, strokeRgb, lineWidth) => {
      cmds.push(
        `${strokeRgb} RG ${lineWidth || 0.75} w ${x1.toFixed(2)} ${yPdf(topY1)} m ${x2.toFixed(2)} ${yPdf(topY2)} l S`
      );
    };

    const poly = (points, fillRgb, strokeRgb, lw) => {
      if (!Array.isArray(points) || points.length < 2) return;
      const parts = ['q 1 j 1 J'];
      if (fillRgb) parts.push(`${fillRgb} rg`);
      if (strokeRgb) parts.push(`${strokeRgb} RG ${lw || 0.75} w`);
      points.forEach((pt, idx) => {
        parts.push(`${Number(pt[0]).toFixed(2)} ${yPdf(pt[1])} ${idx === 0 ? 'm' : 'l'}`);
      });
      parts.push('h');
      if (fillRgb && strokeRgb) parts.push('B');
      else if (fillRgb) parts.push('f');
      else parts.push('S');
      parts.push('Q');
      cmds.push(parts.join(' '));
    };

    const circle = (cx, cy, r, fillRgb, strokeRgb, lw) => {
      const k = 0.5523 * r;
      const parts = ['q 1 j 1 J'];
      if (fillRgb) parts.push(`${fillRgb} rg`);
      if (strokeRgb) parts.push(`${strokeRgb} RG ${lw || 0.75} w`);
      parts.push(
        `${cx.toFixed(2)} ${yPdf(cy - r)} m`,
        `${(cx + k).toFixed(2)} ${yPdf(cy - r)} ${(cx + r).toFixed(2)} ${yPdf(cy - k)} ${(cx + r).toFixed(2)} ${yPdf(cy)} c`,
        `${(cx + r).toFixed(2)} ${yPdf(cy + k)} ${(cx + k).toFixed(2)} ${yPdf(cy + r)} ${cx.toFixed(2)} ${yPdf(cy + r)} c`,
        `${(cx - k).toFixed(2)} ${yPdf(cy + r)} ${(cx - r).toFixed(2)} ${yPdf(cy + k)} ${(cx - r).toFixed(2)} ${yPdf(cy)} c`,
        `${(cx - r).toFixed(2)} ${yPdf(cy - k)} ${(cx - k).toFixed(2)} ${yPdf(cy - r)} ${cx.toFixed(2)} ${yPdf(cy - r)} c`,
        'h'
      );
      if (fillRgb && strokeRgb) parts.push('B');
      else if (fillRgb) parts.push('f');
      else parts.push('S');
      parts.push('Q');
      cmds.push(parts.join(' '));
    };

    const dashedLine = (x1, y1, x2, y2, rgb, lw, dash) => {
      const d = dash || 2;
      cmds.push(
        `q [${d} ${d}] 0 d ${rgb || '0.06 0.09 0.16'} RG ${lw || 0.75} w ${x1.toFixed(2)} ${yPdf(y1)} m ${x2.toFixed(2)} ${yPdf(y2)} l S Q`
      );
    };

    const text = (str, x, topY, size, bold, rgb, align, maxW) => {
      const clean = maxW ? truncatePdfText(str, maxW, size, bold) : String(str === null || str === undefined ? '' : str);
      const font = bold ? '/F2' : '/F1';
      let drawX = x;
      if (align === 'right') {
        drawX = x - pdfStrWidthApprox(clean, size, bold);
      } else if (align === 'center') {
        drawX = x - pdfStrWidthApprox(clean, size, bold) / 2;
      }
      const bytes = encodePdfText(clean);
      const prefix = `BT ${font} ${size} Tf ${rgb || '0.06 0.09 0.16'} rg 1 0 0 1 ${drawX.toFixed(2)} ${yPdf(topY)} Tm (`;
      const suffix = ') Tj ET';
      cmds.push({ rawPrefix: prefix, textBytes: bytes, rawSuffix: suffix });
    };

    const drawKit = (cx, cy, shirtHex, shortsHex, scale = 0.5) => {
      const s = scale || 0.5;
      const sRgb = hexToPdfRgb(shirtHex);
      const pRgb = hexToPdfRgb(shortsHex);
      const stroke = '0.06 0.09 0.16';
      const collarStroke = isDarkHexPdf(shirtHex) ? '0.80 0.84 0.88' : stroke;
      const px = (x) => (cx + (x - 32) * s).toFixed(2);
      const py = (y) => (H - (cy + (y - 37) * s)).toFixed(2);

      // Silueta vectorial equivalente a renderKitSVG (camiseta, pantalón y cuello)
      const shirtPath =
        `${px(20)} ${py(8)} m ${px(26)} ${py(12)} l ` +
        `${px(30)} ${py(14)} ${px(34)} ${py(14)} ${px(38)} ${py(12)} c ` +
        `${px(44)} ${py(8)} l ${px(58)} ${py(17)} l ${px(52)} ${py(30)} l ` +
        `${px(45)} ${py(27)} l ${px(45)} ${py(43)} l ${px(19)} ${py(43)} l ` +
        `${px(19)} ${py(27)} l ${px(12)} ${py(30)} l ${px(6)} ${py(17)} l h B`;

      const shortsPath =
        `${px(19)} ${py(46)} m ${px(45)} ${py(46)} l ${px(48)} ${py(66)} l ` +
        `${px(34)} ${py(66)} l ${px(32)} ${py(56)} l ${px(30)} ${py(66)} l ` +
        `${px(16)} ${py(66)} l h B`;

      const collarPath =
        `${px(25)} ${py(9)} m ${px(29.67)} ${py(13.67)} ${px(34.33)} ${py(13.67)} ${px(39)} ${py(9)} c S`;

      cmds.push(
        `q 1 j 1 J ${sRgb} rg ${stroke} RG 0.9 w ${shirtPath} ` +
        `${pRgb} rg ${stroke} RG 0.9 w ${shortsPath} ` +
        `${collarStroke} RG 0.85 w ${collarPath} Q`
      );
    };

    const buildPdfBytes = () => {
      // Ensamblar bytes de cada stream de página
      const pageStreamBytes = pages.map((pageCmds) => {
        const chunks = [];
        pageCmds.forEach((cmd) => {
          if (typeof cmd === 'string') {
            chunks.push(...encodeRawAscii(cmd + '\n'));
          } else {
            chunks.push(...encodeRawAscii(cmd.rawPrefix));
            chunks.push(...cmd.textBytes);
            chunks.push(...encodeRawAscii(cmd.rawSuffix + '\n'));
          }
        });
        return new Uint8Array(chunks);
      });

      const objs = [];
      // 1: Catalog, 2: Pages, 3: Font F1 (Helvetica), 4: Font F2 (Helvetica-Bold)
      const pageObjIds = [];
      let nextId = 5;
      pageStreamBytes.forEach(() => {
        pageObjIds.push(nextId);
        nextId += 2; // page + content stream
      });

      objs.push({ id: 1, body: encodeRawAscii('<< /Type /Catalog /Pages 2 0 R >>') });
      objs.push({
        id: 2,
        body: encodeRawAscii(`<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageObjIds.length} >>`)
      });
      objs.push({
        id: 3,
        body: encodeRawAscii('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>')
      });
      objs.push({
        id: 4,
        body: encodeRawAscii('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>')
      });

      pageStreamBytes.forEach((streamBytes, idx) => {
        const pageId = pageObjIds[idx];
        const contentId = pageId + 1;
        objs.push({
          id: pageId,
          body: encodeRawAscii(
            `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`
          )
        });
        const header = encodeRawAscii(`<< /Length ${streamBytes.length} >>\nstream\n`);
        const footer = encodeRawAscii('\nendstream');
        const full = new Uint8Array(header.length + streamBytes.length + footer.length);
        full.set(header, 0);
        full.set(streamBytes, header.length);
        full.set(footer, header.length + streamBytes.length);
        objs.push({ id: contentId, body: full });
      });

      objs.sort((a, b) => a.id - b.id);

      const parts = [new Uint8Array(encodeRawAscii('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n'))];
      let offset = parts[0].length;
      const offsets = [0];

      objs.forEach((obj) => {
        offsets[obj.id] = offset;
        const head = new Uint8Array(encodeRawAscii(`${obj.id} 0 obj\n`));
        const tail = new Uint8Array(encodeRawAscii('\nendobj\n'));
        parts.push(head, obj.body, tail);
        offset += head.length + obj.body.length + tail.length;
      });

      const xrefStart = offset;
      let xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
      for (let i = 1; i <= objs.length; i += 1) {
        xref += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
      }
      xref += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;
      parts.push(new Uint8Array(encodeRawAscii(xref)));

      const totalLen = parts.reduce((acc, p) => acc + p.length, 0);
      const out = new Uint8Array(totalLen);
      let pos = 0;
      parts.forEach((p) => {
        out.set(p, pos);
        pos += p.length;
      });
      return out;
    };

    return { W, H, pages, newPage, rect, line, poly, circle, dashedLine, text, drawKit, buildPdfBytes };
  }

  function wrapPdfTextLines(str, maxW, fontSize, bold) {
    const words = String(str || '').trim().split(/\s+/).filter(Boolean);
    const lines = [];
    let cur = '';
    words.forEach((w) => {
      const cand = cur ? `${cur} ${w}` : w;
      if (pdfStrWidthApprox(cand, fontSize, bold) > maxW && cur) {
        lines.push(cur);
        cur = w;
      } else {
        cur = cand;
      }
    });
    if (cur) lines.push(cur);
    return lines;
  }

  function fitPdfFontSize(str, baseSize, maxW, bold, minSize) {
    let sz = baseSize;
    const floor = minSize || 6.0;
    while (sz > floor && pdfStrWidthApprox(str, sz, bold) > maxW) {
      sz = Math.round((sz - 0.2) * 10) / 10;
    }
    return Math.max(floor, sz);
  }

  const PDF_PALETTE = {
    DARK: '0.06 0.09 0.16',
    MUTED: '0.28 0.34 0.42',
    MUTED_NUM: '0.58 0.63 0.70',
    WHITE: '1 1 1',
    GREEN: '0.08 0.50 0.24',
    GREEN_BRIGHT: '0.09 0.64 0.29',
    GREEN_BG: '0.92 0.98 0.94',
    RED: '0.72 0.11 0.11',
    RED_BRIGHT: '0.86 0.15 0.15',
    RED_BG: '0.99 0.94 0.94',
    AMBER: '0.71 0.33 0.04',
    AMBER_BRIGHT: '0.96 0.62 0.04',
    YELLOW_CARD: '0.98 0.80 0.08',
    BLUE: '0.15 0.39 0.92',
    VIOLET: '0.43 0.16 0.85',
    SAVE_PURPLE: '0.49 0.23 0.93',
    GOLD_TEXT: '0.81 0.66 0.31',
    GOLD_BOX: '0.84 0.72 0.42',
    GOLD_BORDER: '0.66 0.52 0.21',
    BORDER: '0.80 0.84 0.88',
    ZEBRA: '0.97 0.98 0.99',
    GOLD_CELL: '1 0.95 0.78',
    HEAT_GREEN: '0.86 0.96 0.89',
    HEAT_AMBER: '1 0.95 0.82',
    HEAT_RED: '0.99 0.89 0.89',
    OPP_SLATE: '0.42 0.48 0.56',
    OPP_BAR_NEUTRAL: '0.58 0.63 0.70'
  };

  /** Dibuja una fila de 5 tarjetas KPI centradas (con barra opcional de posesión). */
  function renderPdfKpiStrip(pdf, M, CW, kpiY, kpis, leftBarRgb, rightBarRgb) {
    const { DARK, MUTED, WHITE, BORDER } = PDF_PALETTE;
    const kpiGap = 8;
    const kpiW = (CW - kpiGap * 4) / 5;
    const kpiH = 52;
    const kMaxW = kpiW - 12;

    kpis.forEach((k, idx) => {
      const kx = M + idx * (kpiW + kpiGap);
      const kCenterX = kx + kpiW / 2;
      const bigSz = fitPdfFontSize(k.big, k.bigSize || 9.6, kMaxW, true, 7.6);
      const subSz = fitPdfFontSize(k.sub, k.subSize || 7.1, kMaxW, false, 6.2);
      pdf.rect(kx, kpiY, kpiW, kpiH, WHITE, BORDER, 0.75);
      pdf.text(k.title, kCenterX, kpiY + 13, 6.8, true, MUTED, 'center', kMaxW);
      pdf.text(k.big, kCenterX, kpiY + 28, bigSz, true, DARK, 'center', kMaxW);
      pdf.text(k.sub, kCenterX, kpiY + (k.posBar ? 40 : 42), subSz, false, MUTED, 'center', kMaxW);
      if (k.posBar) {
        const barW = kpiW - 14;
        const barX = kx + (kpiW - barW) / 2;
        const lw = (barW * k.posBar.leftPct) / 100;
        const rw = barW - lw;
        if (lw > 0) pdf.rect(barX, kpiY + 45, lw, 3, leftBarRgb);
        if (rw > 0) pdf.rect(barX + lw, kpiY + 45, rw, 3, rightBarRgb);
      }
    });
  }

  /** Dibuja la tabla de rendimiento por jugador (oculta columnas en 0, resaltado dorado, %P/%T y glosario). */
  function renderPdfPlayerTableSection(pdf, M, CW, startY, opts) {
    const {
      DARK, MUTED, MUTED_NUM, WHITE, GREEN, RED, AMBER, BORDER, ZEBRA,
      GOLD_CELL, HEAT_GREEN, HEAT_AMBER, HEAT_RED
    } = PDF_PALETTE;
    const {
      sectionTitle,
      rows,
      team,
      mode,
      playedCount,
      glossaryLead
    } = opts;
    const isSeason = mode === 'season';
    const pdfPct = (part, total) => (total > 0 ? `${pctNum(part, total)}%` : '—');
    let y = startY;

    pdf.text(sectionTitle, M, y, 10, true, DARK);
    y += 8;

    const colSums = {
      goals: rows.reduce((a, r) => a + r.goals, 0),
      assists: rows.reduce((a, r) => a + r.assists, 0),
      passesOk: rows.reduce((a, r) => a + r.passesOk, 0),
      passesFail: rows.reduce((a, r) => a + r.passesFail, 0),
      turnovers: rows.reduce((a, r) => a + r.turnovers, 0),
      shotsOn: rows.reduce((a, r) => a + r.shotsOn, 0),
      shotsOff: rows.reduce((a, r) => a + r.shotsOff, 0),
      dribbleOk: rows.reduce((a, r) => a + r.dribbleOk, 0),
      recoveries: rows.reduce((a, r) => a + r.recoveries, 0),
      foulsCommitted: rows.reduce((a, r) => a + r.foulsCommitted, 0),
      foulsReceived: rows.reduce((a, r) => a + r.foulsReceived, 0),
      yellow: rows.reduce((a, r) => a + r.yellow, 0),
      red: rows.reduce((a, r) => a + r.red, 0),
      saves: rows.reduce((a, r) => a + r.saves, 0),
      goalsConceded: rows.reduce((a, r) => a + r.goalsConceded, 0)
    };
    const rowsPassTot = colSums.passesOk + colSums.passesFail;
    const rowsShotTot = colSums.shotsOn + colSums.shotsOff;

    const allCols = [
      { key: 'num', label: 'Dor', w: 22, align: 'center', always: true, numeric: false, desc: 'Dor Dorsal' },
      { key: 'name', label: 'Jugador', w: isSeason ? 124 : 112, align: 'left', always: true, numeric: false, desc: '' },
      isSeason
        ? { key: 'pj', label: 'PJ', w: 24, align: 'center', always: true, numeric: true, desc: 'PJ Partidos' }
        : { key: 'role', label: 'Rol', w: 40, align: 'left', always: true, numeric: false, desc: '' },
      { key: 'min', label: 'Min', w: 34, align: 'center', always: true, numeric: true, desc: 'Min Minutos' },
      { key: 'pm', label: '+/-', w: 28, align: 'center', always: true, numeric: true, desc: '' },
      { key: 'g', label: 'G', w: 22, align: 'center', sumKey: 'goals', numeric: true, desc: 'G Goles' },
      { key: 'a', label: 'A', w: 22, align: 'center', sumKey: 'assists', numeric: true, desc: 'A Asist.' },
      { key: 'pok', label: 'P+', w: 26, align: 'center', showGroup: 'pass', numeric: true, desc: 'P+ Pases OK' },
      { key: 'pf', label: 'P-', w: 26, align: 'center', showGroup: 'pass', numeric: true, desc: 'P- Pases fall.' },
      { key: 'pp', label: '%P', w: 30, align: 'center', showGroup: 'pass', numeric: true, desc: '%P % Pase' },
      { key: 'per', label: 'Per', w: 26, align: 'center', sumKey: 'turnovers', numeric: true, desc: 'Per Pérdidas' },
      { key: 'son', label: 'TP', w: 24, align: 'center', showGroup: 'shot', numeric: true, desc: 'TP Tiro puerta' },
      { key: 'sof', label: 'TF', w: 24, align: 'center', showGroup: 'shot', numeric: true, desc: 'TF Tiro fuera' },
      { key: 'sp', label: '%T', w: 30, align: 'center', showGroup: 'shot', numeric: true, desc: '%T % Tiro' },
      { key: 'dok', label: 'R+', w: 24, align: 'center', sumKey: 'dribbleOk', numeric: true, desc: 'R+ Regates' },
      { key: 'rec', label: 'Rec', w: 26, align: 'center', sumKey: 'recoveries', numeric: true, desc: 'Rec Recup.' },
      { key: 'fc', label: 'FC', w: 24, align: 'center', sumKey: 'foulsCommitted', numeric: true, desc: 'FC Faltas com.' },
      { key: 'fr', label: 'FR', w: 24, align: 'center', sumKey: 'foulsReceived', numeric: true, desc: 'FR Faltas rec.' },
      { key: 'ta', label: 'TA', w: 22, align: 'center', sumKey: 'yellow', numeric: true, desc: 'TA Amarillas' },
      { key: 'tr', label: 'TR', w: 22, align: 'center', sumKey: 'red', numeric: true, desc: 'TR Rojas' },
      { key: 'par', label: 'Par', w: 26, align: 'center', sumKey: 'saves', numeric: true, desc: 'Par Paradas' },
      { key: 'enc', label: 'Enc', w: 26, align: 'center', sumKey: 'goalsConceded', numeric: true, desc: 'Enc Encajados' }
    ];

    const cols = allCols
      .filter((col) => {
        if (col.always) return true;
        if (col.showGroup === 'pass') return rowsPassTot > 0;
        if (col.showGroup === 'shot') return rowsShotTot > 0;
        if (col.key === 'fc') return colSums.foulsCommitted > 0 || (team.foulsAgainstH1 + team.foulsAgainstH2) > 0;
        if (col.key === 'fr') return colSums.foulsReceived > 0 || (team.foulsForH1 + team.foulsForH2) > 0;
        if (col.key === 'enc') return colSums.goalsConceded > 0 || team.goalsAgainst > 0;
        return Boolean(col.sumKey && colSums[col.sumKey] > 0);
      })
      .map((col) => ({ ...col }));

    const baseUsedW = cols.reduce((acc, col) => acc + col.w, 0);
    const extraW = CW - baseUsedW;
    if (extraW > 0) {
      const nameCol = cols.find((c) => c.key === 'name');
      const giveName = nameCol ? Math.min(extraW, Math.max(0, 170 - nameCol.w)) : 0;
      if (nameCol && giveName > 0) nameCol.w += giveName;
      const rem = extraW - giveName;
      const numCols = cols.filter((c) => c.numeric);
      if (rem > 0 && numCols.length > 0) {
        const sumNumW = numCols.reduce((acc, c) => acc + c.w, 0);
        let distributed = 0;
        numCols.forEach((c, idx) => {
          const add = idx === numCols.length - 1 ? rem - distributed : Math.floor((rem * c.w) / sumNumW);
          c.w += add;
          distributed += add;
        });
      } else if (rem > 0 && nameCol) {
        nameCol.w += rem;
      }
    }

    const maxStatSpecs = isSeason
      ? [
          { key: 'pj', get: (r) => r.matchesPlayed },
          { key: 'min', get: (r) => r.totalMs },
          { key: 'pm', get: (r) => r.plusMinus },
          { key: 'g', get: (r) => r.goals },
          { key: 'a', get: (r) => r.assists },
          { key: 'pok', get: (r) => r.passesOk },
          { key: 'son', get: (r) => r.shotsOn },
          { key: 'dok', get: (r) => r.dribbleOk },
          { key: 'rec', get: (r) => r.recoveries },
          { key: 'fr', get: (r) => r.foulsReceived },
          { key: 'par', get: (r) => r.saves }
        ]
      : [
          { key: 'min', get: (r) => r.totalMs },
          { key: 'g', get: (r) => r.goals },
          { key: 'a', get: (r) => r.assists },
          { key: 'pok', get: (r) => r.passesOk },
          { key: 'rec', get: (r) => r.recoveries },
          { key: 'son', get: (r) => r.shotsOn },
          { key: 'dok', get: (r) => r.dribbleOk },
          { key: 'fr', get: (r) => r.foulsReceived },
          { key: 'par', get: (r) => r.saves },
          { key: 'pm', get: (r) => r.plusMinus }
        ];

    const maxByKey = {};
    const activeRowsForMax = rows.filter(
      (r) => r.player && !r.player.deleted && r.player.active !== false && (!isSeason || isRowActiveReport(r))
    );
    maxStatSpecs.forEach((spec) => {
      const mx = activeRowsForMax.reduce((best, r) => Math.max(best, spec.get(r)), -Infinity);
      if (mx > 0) maxByKey[spec.key] = { max: mx, get: spec.get };
    });

    const drawPlayersHeader = (topY) => {
      pdf.rect(M, topY, CW, 18, DARK);
      let cx = M;
      cols.forEach((col) => {
        const tx = col.align === 'center' ? cx + col.w / 2 : cx + 4;
        pdf.text(col.label, tx, topY + 12, 7.5, true, WHITE, col.align);
        cx += col.w;
      });
      return topY + 18;
    };

    y = drawPlayersHeader(y);

    const drawPlayerRow = (vals, topY, isTotal, isEven, rowMeta) => {
      const bg = isTotal ? '0.89 0.91 0.94' : isEven ? ZEBRA : WHITE;
      pdf.rect(M, topY, CW, 16, bg, BORDER, 0.4);
      const meta = rowMeta || {};
      const isInactive = !isTotal && Boolean(meta.inactive);
      let cx = M;
      cols.forEach((col) => {
        const val = vals[col.key];
        let cellBg = null;
        let isMaxCell = false;
        if (!isTotal && !isInactive) {
          if (meta.maxFlags && meta.maxFlags[col.key]) {
            cellBg = GOLD_CELL;
            isMaxCell = true;
          } else if (col.key === 'pp' && meta.passAttempts >= 5) {
            cellBg = meta.passPctNum >= 85 ? HEAT_GREEN : meta.passPctNum >= 70 ? HEAT_AMBER : HEAT_RED;
          } else if (col.key === 'sp' && meta.shotAttempts >= 2) {
            cellBg = meta.shotPctNum >= 60 ? HEAT_GREEN : meta.shotPctNum >= 40 ? HEAT_AMBER : HEAT_RED;
          }
        }
        if (cellBg) {
          pdf.rect(cx + 0.8, topY + 0.8, col.w - 1.6, 14.4, cellBg);
        }

        let color = isInactive ? MUTED_NUM : DARK;
        if (!isInactive) {
          const isMutedZero =
            !isTotal &&
            !cellBg &&
            col.key !== 'num' &&
            col.key !== 'name' &&
            col.key !== 'role' &&
            (val === 0 || val === '0' || val === '—' || val === '00:00');
          if (isMutedZero) {
            color = MUTED_NUM;
          } else if (col.key === 'pm' && typeof val === 'string') {
            if (val.startsWith('+')) color = GREEN;
            else if (val.startsWith('-')) color = RED;
          } else if (col.key === 'ta' && Number(val) > 0) {
            color = AMBER;
          } else if (col.key === 'tr' && Number(val) > 0) {
            color = RED;
          }
        }
        const tx = col.align === 'center' ? cx + col.w / 2 : cx + 4;
        const isBoldCell =
          isTotal ||
          (!isInactive && (isMaxCell || col.key === 'num' || ((col.key === 'g' || col.key === 'a') && Number(val) > 0)));
        pdf.text(String(val), tx, topY + 11, 7.5, isBoldCell, color, col.align, col.w - 4);
        cx += col.w;
      });
      return topY + 16;
    };

    rows.forEach((r, idx) => {
      if (y + 18 > pdf.H - 36) {
        pdf.newPage();
        y = 34;
        pdf.text(`${sectionTitle} (continuación)`, M, y, 10, true, DARK);
        y += 8;
        y = drawPlayersHeader(y);
      }
      const pAttempts = r.passesOk + r.passesFail;
      const sAttempts = r.shotsOn + r.shotsOff;
      const isInactive = isSeason && !isRowActiveReport(r);
      const maxFlags = {};
      if (!isInactive && r.player && !r.player.deleted && r.player.active !== false) {
        Object.keys(maxByKey).forEach((k) => {
          if (maxByKey[k].get(r) === maxByKey[k].max) maxFlags[k] = true;
        });
      }
      y = drawPlayerRow(
        {
          num: r.player.number,
          name: r.player.name,
          role: r.role ? (r.role === 'Extra' ? 'Extra' : r.role.slice(0, 5) + '.') : '',
          pj: r.matchesPlayed,
          min: global.FutsalTimer.formatElapsedClock(r.totalMs),
          pm: r.plusMinus > 0 ? `+${r.plusMinus}` : String(r.plusMinus),
          g: r.goals,
          a: r.assists,
          pok: r.passesOk,
          pf: r.passesFail,
          pp: pdfPct(r.passesOk, pAttempts),
          per: r.turnovers,
          son: r.shotsOn,
          sof: r.shotsOff,
          sp: pdfPct(r.shotsOn, sAttempts),
          dok: r.dribbleOk,
          rec: r.recoveries,
          fc: r.foulsCommitted,
          fr: r.foulsReceived,
          ta: r.yellow,
          tr: r.red,
          par: r.saves,
          enc: r.goalsConceded
        },
        y,
        false,
        idx % 2 === 1,
        {
          inactive: isInactive,
          maxFlags,
          passAttempts: pAttempts,
          passPctNum: pctNum(r.passesOk, pAttempts),
          shotAttempts: sAttempts,
          shotPctNum: pctNum(r.shotsOn, sAttempts)
        }
      );
    });

    if (y + 20 > pdf.H - 36) {
      pdf.newPage();
      y = 34;
      y = drawPlayersHeader(y);
    }
    const passTot = team.passesOk + team.passesFail;
    const shotTot = team.shotsOn + team.shotsOff;
    const goalDiff = team.goalsFor - team.goalsAgainst;
    y = drawPlayerRow(
      {
        num: '',
        name: 'TOTAL EQUIPO',
        role: `${rows.length} jug.`,
        pj: playedCount,
        min: '—',
        pm: goalDiff > 0 ? `+${goalDiff}` : String(goalDiff),
        g: team.goalsFor,
        a: colSums.assists,
        pok: team.passesOk,
        pf: team.passesFail,
        pp: pdfPct(team.passesOk, passTot),
        per: team.turnovers,
        son: team.shotsOn,
        sof: team.shotsOff,
        sp: pdfPct(team.shotsOn, shotTot),
        dok: team.dribbleOk,
        rec: team.recoveries,
        fc: team.foulsAgainstH1 + team.foulsAgainstH2,
        fr: team.foulsForH1 + team.foulsForH2,
        ta: isSeason ? colSums.yellow : team.yellow,
        tr: isSeason ? colSums.red : team.red,
        par: team.saves,
        enc: team.goalsAgainst
      },
      y,
      true,
      false
    );

    const descTokens = cols.filter((c) => c.desc).map((c) => c.desc);
    const descLines = [];
    let curDesc = '';
    descTokens.forEach((tok) => {
      const cand = curDesc ? `${curDesc} · ${tok}` : tok;
      if (pdfStrWidthApprox(cand, 7) <= CW - 16) {
        curDesc = cand;
      } else {
        if (curDesc) descLines.push(curDesc);
        curDesc = tok;
      }
    });
    if (curDesc) descLines.push(curDesc);

    const legendTotalLines = 1 + descLines.length + 1;
    const legendBoxH = 8 + legendTotalLines * 11;
    if (y + 10 + legendBoxH > pdf.H - 28) {
      pdf.newPage();
      y = 34;
    } else {
      y += 10;
    }
    pdf.rect(M, y, CW, legendBoxH, ZEBRA, BORDER, 0.5);
    pdf.text(glossaryLead, M + 8, y + 12, 7.2, true, DARK, 'left', CW - 16);
    descLines.forEach((ln, idx) => {
      pdf.text(ln, M + 8, y + 23 + idx * 11, 7, false, MUTED, 'left', CW - 16);
    });
    pdf.text(
      'Fondo dorado = máximo del equipo · %P/%T (mín. 5 pases / 2 tiros): verde >= 85/60, ámbar >= 70/40, rojo por debajo',
      M + 8,
      y + 23 + descLines.length * 11,
      7,
      false,
      MUTED,
      'left',
      CW - 16
    );
    return y + legendBoxH;
  }

  /** Dibuja el bloque comparativo Nosotros vs Rival(es) con barras enfrentadas. */
  function renderPdfComparisonBlock(pdf, leftColX, leftColW, startY, opts) {
    const { DARK, MUTED, BORDER, ZEBRA } = PDF_PALETTE;
    const { title, leftName, rightName, leftColor, rightColor, rows, footnote } = opts;
    let ly = startY;
    pdf.text(title, leftColX, ly + 8, 9.5, true, DARK);
    ly += 16;

    pdf.rect(leftColX, ly + 2, 8, 8, leftColor, DARK, 0.4);
    pdf.text(leftName, leftColX + 14, ly + 9, 8, true, DARK, 'left', 150);
    pdf.rect(leftColX + leftColW - 8, ly + 2, 8, 8, rightColor, DARK, 0.4);
    pdf.text(rightName, leftColX + leftColW - 14, ly + 9, 8, true, DARK, 'right', 150);
    ly += 16;

    const midX = leftColX + leftColW / 2;
    const maxCompBarW = 114;
    rows.forEach((cr, idx) => {
      if (idx % 2 === 0) {
        pdf.rect(leftColX, ly, leftColW, 22, ZEBRA);
      }
      pdf.line(leftColX, ly + 22, leftColX + leftColW, ly + 22, '0.90 0.92 0.95', 0.4);
      pdf.text(cr.label, midX, ly + 13.5, 7.5, false, MUTED, 'center', 88);
      pdf.text(cr.fmt(cr.l), leftColX + 4, ly + 14, 9, true, DARK, 'left');
      pdf.text(cr.fmt(cr.r), leftColX + leftColW - 4, ly + 14, 9, true, DARK, 'right');

      const scMax = Math.max(cr.l, cr.r, 1);
      const lw = (cr.l / scMax) * maxCompBarW;
      const rw = (cr.r / scMax) * maxCompBarW;
      if (lw > 0) pdf.rect(midX - 46 - lw, ly + 7, lw, 8, leftColor, BORDER, 0.4);
      if (rw > 0) pdf.rect(midX + 46, ly + 7, rw, 8, rightColor, BORDER, 0.4);
      ly += 22;
    });
    if (footnote) {
      pdf.text(footnote, leftColX, ly + 10, 6.8, false, MUTED, 'left', leftColW);
      ly += 14;
    }
    return ly;
  }

  /** Dibuja la cuadrícula de 6 tarjetas de eficiencia centradas. */
  function renderPdfEfficiencyGrid(pdf, rightColX, rightColW, startY, title, efficiency, noteText) {
    const { DARK, MUTED, BORDER, ZEBRA } = PDF_PALETTE;
    let ry = startY;
    pdf.text(title, rightColX, ry + 8, 9.5, true, DARK);
    ry += 14;

    const effCards = [
      { label: 'Acierto de pase', val: efficiency.passPct },
      { label: 'Tiros a puerta (%)', val: efficiency.shotsOnPct },
      { label: 'Conversión (goles/tiros)', val: efficiency.conversion },
      { label: 'Tiros por gol', val: efficiency.shotsPerGoal },
      { label: '% de paradas', val: efficiency.savePct },
      { label: 'Recup. / pérdidas', val: efficiency.recVsTurn }
    ];
    const effGap = 6;
    const effCardW = (rightColW - effGap * 2) / 3;
    const effCardH = 38;
    effCards.forEach((ec, idx) => {
      const colIdx = idx % 3;
      const rowIdx = Math.floor(idx / 3);
      const ex = rightColX + colIdx * (effCardW + effGap);
      const ey = ry + rowIdx * (effCardH + effGap);
      pdf.rect(ex, ey, effCardW, effCardH, ZEBRA, BORDER, 0.5);
      pdf.text(ec.label, ex + effCardW / 2, ey + 12, 6.8, false, MUTED, 'center', effCardW - 6);
      pdf.text(ec.val, ex + effCardW / 2, ey + 29, 12, true, DARK, 'center', effCardW - 6);
    });
    ry += effCardH * 2 + effGap;
    if (noteText) {
      pdf.text(noteText, rightColX, ry + 10, 6.8, false, MUTED, 'left', rightColW);
      ry += 14;
    } else {
      ry += 12;
    }
    return ry;
  }

  /** Dibuja la tabla compacta de líderes destacados. */
  function renderPdfLeadersTable(pdf, rightColX, rightColW, startY, title, leaders, noteText) {
    const { DARK, MUTED, WHITE, BLUE, BORDER, ZEBRA } = PDF_PALETTE;
    let ry = startY;
    pdf.text(title, rightColX, ry + 8, 9.5, true, DARK);
    ry += 14;

    const leadCatW = 102;
    const leadPlyW = 148;
    const leadValX = rightColX + leadCatW + leadPlyW + 6;
    const leadValW = rightColW - leadCatW - leadPlyW - 10;
    pdf.rect(rightColX, ry, rightColW, 15, DARK);
    pdf.text('Categoría', rightColX + 5, ry + 10.5, 7.2, true, WHITE);
    pdf.text('Jugador(es)', rightColX + leadCatW + 4, ry + 10.5, 7.2, true, WHITE);
    pdf.text('Dato', leadValX, ry + 10.5, 7.2, true, WHITE);
    ry += 15;

    if (!leaders || leaders.length === 0) {
      pdf.rect(rightColX, ry, rightColW, 16, WHITE, BORDER, 0.4);
      pdf.text('Sin datos suficientes', rightColX + 6, ry + 11, 7.5, false, MUTED);
      ry += 16;
    } else {
      leaders.forEach((ld, idx) => {
        if (ry + 15 > pdf.H - 28) {
          pdf.newPage();
          ry = 34;
        }
        pdf.rect(rightColX, ry, rightColW, 15, idx % 2 === 1 ? ZEBRA : WHITE, BORDER, 0.4);
        pdf.text(ld.title, rightColX + 5, ry + 10.5, 7.2, true, DARK, 'left', leadCatW - 8);
        pdf.text(ld.players, rightColX + leadCatW + 4, ry + 10.5, 7.2, false, DARK, 'left', leadPlyW - 8);
        pdf.text(ld.value, leadValX, ry + 10.5, 7.2, true, BLUE, 'left', leadValW);
        ry += 15;
      });
    }
    if (noteText) {
      pdf.text(noteText, rightColX, ry + 10, 6.8, false, MUTED, 'left', rightColW);
      ry += 14;
    }
    return ry;
  }

  /** Dibuja la tabla de tramos de 5 minutos con mapa de calor y separador de partes. */
  function renderPdfBucketsTable(pdf, M, CW, startY, title, buckets, noteText) {
    const { DARK, MUTED, MUTED_NUM, WHITE, GREEN_BRIGHT, RED_BRIGHT, BORDER, ZEBRA } = PDF_PALETTE;
    const bucketMetrics = [
      { key: 'gf', label: 'Goles a favor', tone: GREEN_BRIGHT },
      { key: 'ga', label: 'Goles en contra', tone: RED_BRIGHT },
      { key: 'shots', label: 'Tiros nuestros', tone: GREEN_BRIGHT },
      { key: 'oppShotsOn', label: 'Tiros rival a puerta', tone: RED_BRIGHT },
      { key: 'rec', label: 'Recuperaciones', tone: GREEN_BRIGHT },
      { key: 'foulsC', label: 'Faltas cometidas', tone: RED_BRIGHT },
      { key: 'foulsR', label: 'Faltas recibidas', tone: GREEN_BRIGHT }
    ];
    const noteH = noteText ? 14 : 0;
    const bucketsH = 14 + 16 + bucketMetrics.length * 15 + noteH;
    let y = startY;
    if (y + bucketsH > pdf.H - 28) {
      pdf.newPage();
      y = 34;
    }

    pdf.text(title, M, y + 8, 9.5, true, DARK);
    y += 14;

    const bucketTopY = y;
    const bLabelW = 120;
    const bColW = buckets.length > 0 ? (CW - bLabelW) / buckets.length : CW - bLabelW;

    pdf.rect(M, y, CW, 16, DARK);
    pdf.text('Métrica', M + 6, y + 11, 7.3, true, WHITE);
    buckets.forEach((b, idx) => {
      const bx = M + bLabelW + idx * bColW;
      pdf.text(b.label, bx + bColW / 2, y + 11, 7.1, true, WHITE, 'center', bColW - 4);
    });
    y += 16;

    bucketMetrics.forEach((bm, rIdx) => {
      const rowBg = rIdx % 2 === 1 ? ZEBRA : WHITE;
      pdf.rect(M, y, CW, 15, rowBg, BORDER, 0.4);
      pdf.text(bm.label, M + 6, y + 10.5, 7.3, true, DARK, 'left', bLabelW - 10);
      const rowMax = Math.max(1, ...buckets.map((b) => b[bm.key]));
      buckets.forEach((b, cIdx) => {
        const bx = M + bLabelW + cIdx * bColW;
        const val = b[bm.key];
        if (val > 0) {
          const t = 0.15 + 0.55 * (val / rowMax);
          pdf.rect(bx + 0.6, y + 0.6, bColW - 1.2, 13.8, mixWithWhite(bm.tone, t));
          pdf.text(String(val), bx + bColW / 2, y + 10.5, 7.5, true, DARK, 'center');
        } else {
          pdf.text('0', bx + bColW / 2, y + 10.5, 7.3, false, MUTED_NUM, 'center');
        }
        pdf.line(bx, y, bx, y + 15, BORDER, 0.4);
      });
      y += 15;
    });

    const h2Idx = buckets.findIndex((b, idx) => idx > 0 && b.half === 2 && buckets[idx - 1].half === 1);
    if (h2Idx > 0) {
      const sepX = M + bLabelW + h2Idx * bColW;
      pdf.line(sepX, bucketTopY, sepX, y, DARK, 1.4);
    }
    if (noteText) {
      pdf.text(noteText, M, y + 10, 6.8, false, MUTED, 'left', CW);
      y += 14;
    }
    return y;
  }

  /** Dibuja en 2 columnas las tablas de Quintetos más utilizados y Parejas de campo con sus notas. */
  function renderPdfComboTables(pdf, M, CW, startY, qOpts, pOpts) {
    const { DARK, MUTED, WHITE, GREEN, RED, BORDER, ZEBRA } = PDF_PALETTE;
    const qpGap = 16;
    const qpW = (CW - qpGap) / 2;
    const qNoteLines = wrapPdfTextLines(qOpts.note, qpW - 4, 6.8);
    const pNoteLines = wrapPdfTextLines(pOpts.note, qpW - 4, 6.8);
    const qpNoteH = 4 + Math.max(qNoteLines.length, pNoteLines.length) * 9.5;
    const qpRowsMax = Math.max(qOpts.items.length, pOpts.items.length, 1);
    const qpNeedH = 14 + 15 + qpRowsMax * 14 + qpNoteH;
    let y = startY;
    if (y + qpNeedH > pdf.H - 28) {
      pdf.newPage();
      y = 34;
    }

    const drawComboTable = (startX, title, items, timeHeader, timeW, noteLines, colLabel) => {
      let cy = y;
      pdf.text(title, startX, cy + 8, 9, true, DARK);
      cy += 14;
      const gfW = 26;
      const gcW = 26;
      const pmW = 30;
      const lblW = qpW - timeW - gfW - gcW - pmW;
      pdf.rect(startX, cy, qpW, 15, DARK);
      pdf.text(colLabel, startX + 5, cy + 10.5, 7.2, true, WHITE);
      pdf.text(timeHeader, startX + lblW + timeW / 2, cy + 10.5, 7.2, true, WHITE, 'center');
      pdf.text('GF', startX + lblW + timeW + gfW / 2, cy + 10.5, 7.2, true, WHITE, 'center');
      pdf.text('GC', startX + lblW + timeW + gfW + gcW / 2, cy + 10.5, 7.2, true, WHITE, 'center');
      pdf.text('+/-', startX + lblW + timeW + gfW + gcW + pmW / 2, cy + 10.5, 7.2, true, WHITE, 'center');
      cy += 15;

      if (items.length === 0) {
        pdf.rect(startX, cy, qpW, 14, WHITE, BORDER, 0.4);
        pdf.text('Sin datos suficientes', startX + 6, cy + 10, 7.2, false, MUTED);
        cy += 14;
      } else {
        items.forEach((it, idx) => {
          pdf.rect(startX, cy, qpW, 14, idx % 2 === 1 ? ZEBRA : WHITE, BORDER, 0.4);
          pdf.text(it.label, startX + 5, cy + 10, 6.8, false, DARK, 'left', lblW - 8);
          pdf.text(
            global.FutsalTimer.formatElapsedClock(it.sec * 1000),
            startX + lblW + timeW / 2,
            cy + 10,
            7.1,
            true,
            DARK,
            'center'
          );
          pdf.text(String(it.gf), startX + lblW + timeW + gfW / 2, cy + 10, 7.1, false, DARK, 'center');
          pdf.text(String(it.ga), startX + lblW + timeW + gfW + gcW / 2, cy + 10, 7.1, false, DARK, 'center');
          const pmStr = it.pm > 0 ? `+${it.pm}` : String(it.pm);
          const pmColor = it.pm > 0 ? GREEN : it.pm < 0 ? RED : DARK;
          pdf.text(pmStr, startX + lblW + timeW + gfW + gcW + pmW / 2, cy + 10, 7.1, true, pmColor, 'center');
          cy += 14;
        });
      }
      if (noteLines.length > 0) {
        noteLines.forEach((ln, idx) => {
          pdf.text(ln, startX, cy + 10 + idx * 9.5, 6.8, false, MUTED, 'left', qpW - 2);
        });
        cy += 4 + noteLines.length * 9.5;
      }
      return cy;
    };

    const y1 = drawComboTable(M, qOpts.title, qOpts.items, 'Min', 34, qNoteLines, 'Quinteto');
    const y2 = drawComboTable(M + qpW + qpGap, pOpts.title, pOpts.items, 'Min juntos', 44, pNoteLines, 'Pareja');
    return Math.max(y1, y2);
  }

  function encodeRawAscii(str) {
    const arr = [];
    for (let i = 0; i < str.length; i += 1) {
      arr.push(str.charCodeAt(i) & 0xff);
    }
    return arr;
  }

  function downloadMatchPDF(match, options) {
    const opts = options || {};
    const actaMode = opts.actaMode === 'summary' ? 'summary' : 'full';
    const data = buildMatchReport(match);
    const { settings, team, possession, goalScorers, rows, timeline, durationMin, resultText, analysis } = data;
    const pdf = createPdfPageBuilder();
    const M = 32;
    const CW = pdf.W - M * 2;

    const {
      DARK, MUTED, MUTED_NUM, WHITE, GREEN, GREEN_BRIGHT, GREEN_BG, RED, RED_BRIGHT, RED_BG,
      AMBER, AMBER_BRIGHT, YELLOW_CARD, BLUE, SAVE_PURPLE, BORDER, ZEBRA
    } = PDF_PALETTE;

    pdf.newPage();

    // Cabecera superior azul marino
    pdf.rect(0, 0, pdf.W, 64, DARK);
    pdf.text('FUTSAL LIVE · INFORME DE PARTIDO', M, 24, 14, true, WHITE);
    pdf.text(
      `${match.title}  |  ${formatDisplayDate(match.date)}  |  Partes de ${durationMin} min`,
      M,
      44,
      9.5,
      false,
      '0.80 0.84 0.90'
    );

    // Badge resultado arriba derecha
    const resRgb =
      resultText === 'VICTORIA'
        ? GREEN_BRIGHT
        : resultText === 'DERROTA'
        ? RED_BRIGHT
        : resultText === 'PENDIENTE'
        ? MUTED
        : BLUE;
    pdf.rect(pdf.W - M - 110, 18, 110, 26, resRgb);
    pdf.text(resultText, pdf.W - M - 55, 35, 11, true, WHITE, 'center');

    // Bloque marcador hero (Local izquierda, Visitante derecha) con acentos de color
    const isAway = global.FutsalState && typeof global.FutsalState.isMatchAway === 'function'
      ? global.FutsalState.isMatchAway(match)
      : match.venue === 'away';
    const accents = getTeamAccents(settings, match);
    const usRgb = hexToPdfRgb(accents.usHex);
    const oppRgb = hexToPdfRgb(accents.oppHex);
    const leftAccentRgb = isAway ? oppRgb : usRgb;
    const rightAccentRgb = isAway ? usRgb : oppRgb;

    const pdfLeft = isAway
      ? {
          name: match.opponentName || 'Rival',
          shirt: match.opponentColor,
          shorts: match.opponentShortsColor || '#111827',
          score: team.goalsAgainst,
          foulsTxt: `Faltas: ${team.foulsForH1 + team.foulsForH2} (${team.foulsForH1}+${team.foulsForH2})`,
          h1: team.goalsAgainstH1,
          h2: team.goalsAgainstH2
        }
      : {
          name: settings.teamName || 'Nuestro Equipo',
          shirt: settings.shirtColor,
          shorts: settings.shortsColor,
          score: team.goalsFor,
          foulsTxt: `Faltas: ${team.foulsAgainstH1 + team.foulsAgainstH2} (${team.foulsAgainstH1}+${team.foulsAgainstH2})`,
          h1: team.goalsForH1,
          h2: team.goalsForH2
        };
    const pdfRight = isAway
      ? {
          name: settings.teamName || 'Nuestro Equipo',
          shirt: settings.shirtColor,
          shorts: settings.shortsColor,
          score: team.goalsFor,
          foulsTxt: `Faltas: ${team.foulsAgainstH1 + team.foulsAgainstH2} (${team.foulsAgainstH1}+${team.foulsAgainstH2})`,
          h1: team.goalsForH1,
          h2: team.goalsForH2
        }
      : {
          name: match.opponentName || 'Rival',
          shirt: match.opponentColor,
          shorts: match.opponentShortsColor || '#111827',
          score: team.goalsAgainst,
          foulsTxt: `Faltas: ${team.foulsForH1 + team.foulsForH2} (${team.foulsForH1}+${team.foulsForH2})`,
          h1: team.goalsAgainstH1,
          h2: team.goalsAgainstH2
        };

    const heroY = 74;
    const scoreBoxW = 92;
    const scoreBoxX = pdf.W / 2 - scoreBoxW / 2;
    const heroScoreGap = 20;
    const heroMaxW = 248;
    const leftTextX = scoreBoxX - heroScoreGap;
    const rightTextX = scoreBoxX + scoreBoxW + heroScoreGap;
    const leftNameLabel = truncatePdfText(`${pdfLeft.name} (L)`, heroMaxW, 13, true);
    const rightNameLabel = truncatePdfText(`${pdfRight.name} (V)`, heroMaxW, 13, true);
    const leftBlockW = Math.max(pdfStrWidthApprox(leftNameLabel, 13, true), pdfStrWidthApprox(pdfLeft.foulsTxt, 8.5, false));
    const rightBlockW = Math.max(pdfStrWidthApprox(rightNameLabel, 13, true), pdfStrWidthApprox(pdfRight.foulsTxt, 8.5, false));
    const leftKitX = Math.max(M + 30, leftTextX - leftBlockW - 28);
    const rightKitX = Math.min(pdf.W - M - 30, rightTextX + rightBlockW + 28);

    pdf.rect(M, heroY, CW, 56, ZEBRA, BORDER, 0.8);
    pdf.rect(M, heroY, 4, 56, leftAccentRgb);
    pdf.rect(M + CW - 4, heroY, 4, 56, rightAccentRgb);
    pdf.drawKit(leftKitX, heroY + 28, pdfLeft.shirt, pdfLeft.shorts);
    pdf.text(leftNameLabel, leftTextX, heroY + 28, 13, true, DARK, 'right', heroMaxW);
    pdf.text(pdfLeft.foulsTxt, leftTextX, heroY + 44, 8.5, false, MUTED, 'right', heroMaxW);

    pdf.rect(scoreBoxX, heroY + 10, scoreBoxW, 36, DARK);
    pdf.text(`${pdfLeft.score} : ${pdfRight.score}`, pdf.W / 2, heroY + 34, 20, true, WHITE, 'center');

    pdf.drawKit(rightKitX, heroY + 28, pdfRight.shirt, pdfRight.shorts);
    pdf.text(rightNameLabel, rightTextX, heroY + 28, 13, true, DARK, 'left', heroMaxW);
    pdf.text(pdfRight.foulsTxt, rightTextX, heroY + 44, 8.5, false, MUTED, 'left', heroMaxW);

    // 5 Tarjetas KPI (incluye Posesión dedicada)
    const kpiY = 138;
    const passTot = team.passesOk + team.passesFail;
    const shotTot = team.shotsOn + team.shotsOff;
    const passPct = pctNum(team.passesOk, passTot);
    const shotPct = pctNum(team.shotsOn, shotTot);

    let posBig = 'No registrada';
    let posSub = 'Activa el seguimiento de pases';
    let posBar = null;
    if (possession && possession.totalMs > 0) {
      const leftPos = isAway ? possession.oppPct : possession.usPct;
      const rightPos = isAway ? possession.usPct : possession.oppPct;
      const h1TotPos = (possession.usH1Ms || 0) + (possession.oppH1Ms || 0);
      const h2TotPos = (possession.usH2Ms || 0) + (possession.oppH2Ms || 0);
      const h1Us = h1TotPos > 0 ? Math.round(((possession.usH1Ms || 0) / h1TotPos) * 100) : null;
      const h2Us = h2TotPos > 0 ? Math.round(((possession.usH2Ms || 0) / h2TotPos) * 100) : null;
      const h1Str = h1Us === null ? '—' : isAway ? `${100 - h1Us}-${h1Us}` : `${h1Us}-${100 - h1Us}`;
      const h2Str = h2Us === null ? '—' : isAway ? `${100 - h2Us}-${h2Us}` : `${h2Us}-${100 - h2Us}`;
      posBig = `${leftPos}% - ${rightPos}%`;
      posSub = `1.ª ${h1Str} · 2.ª ${h2Str}`;
      posBar = { leftPct: leftPos, rightPct: rightPos };
    }

    const kpis = [
      {
        title: 'PARCIALES Y CÓRNERS',
        big: `1.ª ${pdfLeft.h1}-${pdfRight.h1} · 2.ª ${pdfLeft.h2}-${pdfRight.h2}`,
        sub: `Córners: ${team.cornersFor} fav / ${team.cornersAgainst} con`
      },
      {
        title: 'POSESIÓN',
        big: posBig,
        sub: posSub,
        posBar
      },
      {
        title: 'PASES (% ACIERTO)',
        big: passTot > 0 ? `${passPct}% (${team.passesOk}/${passTot})` : 'Sin registro',
        sub: `Fallados: ${team.passesFail} · Pérdidas: ${team.turnovers}`
      },
      {
        title: 'TIROS Y EFICACIA',
        big: shotTot > 0 ? `${team.shotsOn}/${shotTot} puerta (${shotPct}%)` : '0 tiros',
        sub: `Conv.: ${analysis.efficiency.conversion} · ${analysis.efficiency.shotsPerGoal} tiros/gol`
      },
      {
        title: 'DEFENSA Y PORTERÍA',
        big: `${team.recoveries} Recuperaciones · ${team.saves} Paradas`,
        bigSize: 8.2,
        sub: `% par: ${analysis.efficiency.savePct} · ${team.yellow} TA / ${team.red} TR`
      }
    ];

    renderPdfKpiStrip(pdf, M, CW, kpiY, kpis, leftAccentRgb, rightAccentRgb);

    // Goleadores resumen en línea
    const scorY = 198;
    pdf.rect(M, scorY, CW, 20, GREEN_BG, '0.53 0.94 0.67', 0.75);
    const scorLine = goalScorers.length ? `Goleadores: ${goalScorers.join('  |  ')}` : 'Goleadores: Sin goles anotados';
    pdf.text(scorLine, M + 8, scorY + 13, 8.5, true, GREEN, 'left', CW - 16);

    // Tabla de Rendimiento por Jugador (oculta columnas en 0)
    let y = renderPdfPlayerTableSection(pdf, M, CW, 232, {
      sectionTitle: 'RENDIMIENTO POR JUGADOR',
      rows,
      team,
      mode: 'match',
      playedCount: '—',
      glossaryLead: '+/- : goles a favor menos en contra con el jugador en pista.'
    });

    // Notas del partido en Página 1 (debajo del glosario si hay hueco, si no al final del acta)
    const matchNotesText = String(match.notes || '').trim();
    const renderMatchNotesBox = (notesStr) => {
      const noteLines = [];
      notesStr.split(/\r?\n/).forEach((paragraph) => {
        const words = paragraph.trim().split(/\s+/).filter(Boolean);
        if (words.length === 0) {
          noteLines.push('');
          return;
        }
        let line = '';
        words.forEach((w) => {
          const cand = line ? `${line} ${w}` : w;
          if (cand.length > 106 && line) {
            noteLines.push(line);
            line = w;
          } else {
            line = cand;
          }
        });
        if (line) noteLines.push(line);
      });
      const bodyH = Math.max(24, noteLines.length * 12 + 10);
      const boxH = 18 + bodyH;
      if (y + 10 + boxH > pdf.H - 28) {
        pdf.newPage();
        y = 34;
      } else {
        y += 10;
      }
      pdf.rect(M, y, CW, 18, DARK);
      pdf.text('NOTAS DEL PARTIDO', M + 8, y + 12, 8.5, true, WHITE);
      y += 18;
      pdf.rect(M, y, CW, bodyH, ZEBRA, BORDER, 0.5);
      noteLines.forEach((ln, idx) => {
        if (ln) {
          pdf.text(ln, M + 8, y + 13 + idx * 12, 8.5, false, DARK, 'left', CW - 16);
        }
      });
      y += bodyH;
    };

    let notesRenderedEarly = false;
    if (matchNotesText && y + 52 <= pdf.H - 28) {
      renderMatchNotesBox(matchNotesText);
      notesRenderedEarly = true;
    }

    // =====================================================================
    // PÁGINA 2: ANÁLISIS DEL PARTIDO
    // =====================================================================
    pdf.newPage();
    pdf.rect(0, 0, pdf.W, 44, DARK);
    pdf.text(`ANÁLISIS DEL PARTIDO · ${match.title} vs ${match.opponentName}`, M, 26, 12, true, WHITE, 'left', CW - 180);
    pdf.text(`${formatDisplayDate(match.date)} · Partes de ${durationMin} min`, pdf.W - M, 26, 9, false, '0.80 0.84 0.90', 'right');
    y = 56;

    const leftColX = M;
    const leftColW = 380;
    const rightColX = M + 398;
    const rightColW = CW - 398;

    const orientPair = (usVal, oppVal) => (isAway ? { l: oppVal, r: usVal } : { l: usVal, r: oppVal });
    const compRows = [
      { label: 'Goles', ...orientPair(team.goalsFor, team.goalsAgainst), fmt: (v) => String(v) },
      { label: 'Tiros a puerta*', ...orientPair(team.shotsOn, team.saves + team.goalsAgainst), fmt: (v) => String(v) },
      { label: 'Córners', ...orientPair(team.cornersFor, team.cornersAgainst), fmt: (v) => String(v) },
      {
        label: 'Faltas cometidas',
        ...orientPair(team.foulsAgainstH1 + team.foulsAgainstH2, team.foulsForH1 + team.foulsForH2),
        fmt: (v) => String(v)
      }
    ];
    if (possession && possession.totalMs > 0) {
      compRows.push({ label: 'Posesión (%)', ...orientPair(possession.usPct, possession.oppPct), fmt: (v) => `${v}%` });
    }

    const ly = renderPdfComparisonBlock(pdf, leftColX, leftColW, y, {
      title: 'NOSOTROS VS RIVAL',
      leftName: pdfLeft.name,
      rightName: pdfRight.name,
      leftColor: leftAccentRgb,
      rightColor: rightAccentRgb,
      rows: compRows,
      footnote: '* Tiros a puerta del rival = paradas de nuestro portero + goles encajados.'
    });

    let ry = renderPdfEfficiencyGrid(pdf, rightColX, rightColW, y, 'EFICIENCIA', analysis.efficiency);
    ry = renderPdfLeadersTable(pdf, rightColX, rightColW, ry, 'DESTACADOS', analysis.leaders);

    // Tramos de 5 minutos (ancho completo debajo de ambas columnas)
    renderPdfBucketsTable(pdf, M, CW, Math.max(ly, ry) + 16, 'TRAMOS DE 5 MINUTOS', analysis.buckets);

    // =====================================================================
    // PÁGINA 3: LÍNEA DE TIEMPO, MINUTOS Y QUINTETOS
    // =====================================================================
    pdf.newPage();
    pdf.rect(0, 0, pdf.W, 44, DARK);
    pdf.text(`LÍNEA DE TIEMPO Y ROTACIONES · ${match.title} vs ${match.opponentName}`, M, 26, 12, true, WHITE, 'left', CW - 110);
    pdf.text(`Partes de ${durationMin} min`, pdf.W - M, 26, 9, false, '0.80 0.84 0.90', 'right');
    y = 56;

    // Línea de tiempo visual
    const halves = analysis.halves;
    const tlLabelW = 60;
    const tlGap = 20;
    const tlPlotW = halves.length === 2 ? (CW - tlLabelW - tlGap) / 2 : CW - tlLabelW;
    const tlBoxH = 92;
    pdf.rect(M, y, CW, tlBoxH, ZEBRA, BORDER, 0.6);

    const tlAxisY = y + 54;
    pdf.text('Nosotros', M + 6, tlAxisY - 14, 7.5, true, DARK);
    pdf.rect(M + 6, tlAxisY - 9, 18, 2.5, usRgb);
    pdf.text('Rival', M + 6, tlAxisY + 18, 7.5, true, DARK);
    pdf.rect(M + 6, tlAxisY + 22, 18, 2.5, oppRgb);

    const drawSaveIcon = (cx, cy) => {
      pdf.poly(
        [
          [cx - 3.4, cy - 3.3],
          [cx + 3.4, cy - 3.3],
          [cx + 3.4, cy + 0.1],
          [cx, cy + 3.6],
          [cx - 3.4, cy + 0.1]
        ],
        SAVE_PURPLE,
        DARK,
        0.5
      );
    };

    halves.forEach((h, hIdx) => {
      const hx = M + tlLabelW + hIdx * (tlPlotW + tlGap);
      pdf.text(`${h}.ª PARTE`, hx, y + 10, 7.8, true, DARK);
      for (let mMark = 0; mMark <= durationMin; mMark += 5) {
        const mx = hx + (mMark / durationMin) * tlPlotW;
        pdf.line(mx, y + 22, mx, y + 86, '0.88 0.91 0.94', 0.45);
        pdf.text(`${mMark}'`, mx, y + 19, 6.4, false, MUTED, 'center');
      }
      pdf.line(hx, tlAxisY, hx + tlPlotW, tlAxisY, DARK, 0.9);

      const hMarks = analysis.timelineMarks.filter((mk) => mk.half === h);
      hMarks.forEach((mk) => {
        const mx = hx + (mk.sec / analysis.halfLenSec) * tlPlotW;
        if (mk.kind === 'shot_off') {
          pdf.line(mx, tlAxisY - 1.5, mx, tlAxisY - 6.5, MUTED_NUM, 1.1);
        } else if (mk.kind === 'shot_on') {
          pdf.line(mx, tlAxisY - 1.5, mx, tlAxisY - 8.5, BLUE, 1.4);
        } else if (mk.kind === 'save') {
          drawSaveIcon(mx, tlAxisY + 7);
        } else if (mk.kind === 'foul_us') {
          pdf.circle(mx, tlAxisY - 14, 1.8, AMBER_BRIGHT, null);
        } else if (mk.kind === 'foul_opp') {
          pdf.circle(mx, tlAxisY + 14, 1.8, AMBER_BRIGHT, null);
        } else if (mk.kind === 'card_yellow') {
          pdf.rect(mx - 2, tlAxisY - 22, 4, 6, YELLOW_CARD, DARK, 0.4);
        } else if (mk.kind === 'card_red') {
          pdf.rect(mx - 2, tlAxisY - 22, 4, 6, RED_BRIGHT, DARK, 0.4);
        } else if (mk.kind === 'fifth_foul') {
          if (mk.side === 'us') {
            pdf.dashedLine(mx, tlAxisY - 29, mx, tlAxisY, AMBER, 0.9, 2);
            pdf.text('5.ª F', mx + 2, tlAxisY - 24, 6, true, AMBER);
          } else {
            pdf.dashedLine(mx, tlAxisY, mx, tlAxisY + 29, AMBER, 0.9, 2);
            pdf.text('5.ª F', mx + 2, tlAxisY + 29, 6, true, AMBER);
          }
        }
      });

      // Dibujar goles al final para que no queden tapados
      hMarks.forEach((mk) => {
        const mx = hx + (mk.sec / analysis.halfLenSec) * tlPlotW;
        if (mk.kind === 'goal') {
          pdf.circle(mx, tlAxisY - 21, 4.5, GREEN_BRIGHT, DARK, 0.5);
          if (mk.label) pdf.text(mk.label, mx, tlAxisY - 27.5, 6.5, true, DARK, 'center');
        } else if (mk.kind === 'goal_conceded') {
          pdf.circle(mx, tlAxisY + 21, 4.5, RED_BRIGHT, DARK, 0.5);
        }
      });
    });

    const legY = y + tlBoxH + 4;
    const legH = 18;
    const legCy = legY + legH / 2;
    const legFontSz = 7.0;
    const legIconGap = 4.5;
    const legPadX = 12;
    const legendItems = [
      {
        label: 'Gol',
        iconW: 9,
        draw: (ix) => pdf.circle(ix + 4.5, legCy, 4.2, GREEN_BRIGHT, DARK, 0.5)
      },
      {
        label: 'Gol encajado',
        iconW: 9,
        draw: (ix) => pdf.circle(ix + 4.5, legCy, 4.2, RED_BRIGHT, DARK, 0.5)
      },
      {
        label: 'Tiro a puerta',
        iconW: 4,
        draw: (ix) => pdf.line(ix + 2, legCy - 4, ix + 2, legCy + 4, BLUE, 1.5)
      },
      {
        label: 'Tiro fuera',
        iconW: 4,
        draw: (ix) => pdf.line(ix + 2, legCy - 3, ix + 2, legCy + 3.5, MUTED_NUM, 1.2)
      },
      {
        label: 'Parada',
        iconW: 8,
        draw: (ix) => drawSaveIcon(ix + 4, legCy)
      },
      {
        label: 'Falta',
        iconW: 5,
        draw: (ix) => pdf.circle(ix + 2.5, legCy, 2.0, AMBER_BRIGHT, null)
      },
      {
        label: '5.ª falta',
        iconW: 18,
        draw: (ix) => {
          pdf.dashedLine(ix + 1, legCy - 4.5, ix + 1, legCy + 4.5, AMBER, 0.9, 2);
          pdf.text('5.ª F', ix + 3.5, legCy + 2.0, 5.8, true, AMBER);
        }
      },
      {
        label: 'Tarjeta amarilla',
        iconW: 5,
        draw: (ix) => pdf.rect(ix, legCy - 3.5, 4.5, 7, YELLOW_CARD, DARK, 0.4)
      },
      {
        label: 'Tarjeta roja',
        iconW: 5,
        draw: (ix) => pdf.rect(ix, legCy - 3.5, 4.5, 7, RED_BRIGHT, DARK, 0.4)
      }
    ];

    pdf.rect(M, legY, CW, legH, WHITE, BORDER, 0.4);
    const legWidths = legendItems.map((it) => it.iconW + legIconGap + pdfStrWidthApprox(it.label, legFontSz));
    const legSumW = legWidths.reduce((a, b) => a + b, 0);
    const legGap = legendItems.length > 1
      ? Math.max(10, (CW - legPadX * 2 - legSumW) / (legendItems.length - 1))
      : 0;
    let lx = M + legPadX;
    legendItems.forEach((it, idx) => {
      it.draw(lx);
      pdf.text(it.label, lx + it.iconW + legIconGap, legCy + 2.4, legFontSz, false, MUTED);
      lx += legWidths[idx] + legGap;
    });
    y += tlBoxH + 30;

    // Minutos y rotaciones por jugador
    const rotRows = rows.filter(
      (r) => (analysis.intervalsByPlayer[r.player.id] && analysis.intervalsByPlayer[r.player.id].length > 0) || r.totalMs > 0
    );
    const rotNameW = 130;
    const rotMinW = 44;
    const rotPartsGap = 10;
    const rotAreaW = CW - rotNameW - rotMinW;
    const rotPartW = halves.length === 2 ? (rotAreaW - rotPartsGap) / 2 : rotAreaW;

    const drawRotHeader = (topY) => {
      pdf.rect(M, topY, CW, 14, DARK);
      pdf.text('Jugador', M + 5, topY + 10, 7.2, true, WHITE);
      halves.forEach((h, idx) => {
        const px0 = M + rotNameW + idx * (rotPartW + rotPartsGap);
        pdf.text(`${h}.ª Parte`, px0 + rotPartW / 2, topY + 10, 7.2, true, WHITE, 'center');
      });
      pdf.text('Min.', M + CW - rotMinW / 2, topY + 10, 7.2, true, WHITE, 'center');
      return topY + 14;
    };

    if (y + 40 > pdf.H - 28) {
      pdf.newPage();
      y = 34;
    }
    pdf.text('MINUTOS Y ROTACIONES', M, y + 8, 9.5, true, DARK);
    y += 14;
    y = drawRotHeader(y);

    const goalLines = analysis.timelineMarks.filter((mk) => mk.kind === 'goal' || mk.kind === 'goal_conceded');

    if (rotRows.length === 0) {
      pdf.rect(M, y, CW, 16, WHITE, BORDER, 0.4);
      pdf.text('Sin minutos ni rotaciones registrados.', M + 6, y + 11, 7.5, false, MUTED);
      y += 16;
    } else {
      rotRows.forEach((r, idx) => {
        if (y + 14 > pdf.H - 38) {
          pdf.newPage();
          y = 34;
          pdf.text('MINUTOS Y ROTACIONES (continuación)', M, y + 8, 9.5, true, DARK);
          y += 14;
          y = drawRotHeader(y);
        }
        pdf.rect(M, y, CW, 12, idx % 2 === 1 ? ZEBRA : WHITE, BORDER, 0.35);
        pdf.text(`${r.player.number} ${r.player.name}`, M + 5, y + 8.5, 7.1, false, DARK, 'left', rotNameW - 10);

        const pIntervals = analysis.intervalsByPlayer[r.player.id] || [];
        halves.forEach((h, hIdx) => {
          const px0 = M + rotNameW + hIdx * (rotPartW + rotPartsGap);
          for (let mMark = 0; mMark <= durationMin; mMark += 5) {
            const gx = px0 + (mMark / durationMin) * rotPartW;
            pdf.line(gx, y, gx, y + 12, '0.88 0.90 0.94', 0.35);
          }
          pIntervals
            .filter((iv) => iv.half === h)
            .forEach((iv) => {
              const bx = px0 + (iv.start / analysis.halfLenSec) * rotPartW;
              const bw = Math.max(1.5, ((iv.end - iv.start) / analysis.halfLenSec) * rotPartW);
              pdf.rect(bx, y + 2, bw, 8, usRgb, DARK, 0.3);
            });
          goalLines
            .filter((gl) => gl.half === h)
            .forEach((gl) => {
              const gx = px0 + (gl.sec / analysis.halfLenSec) * rotPartW;
              pdf.line(gx, y, gx, y + 12, gl.kind === 'goal' ? GREEN_BRIGHT : RED_BRIGHT, 0.7);
            });
        });

        pdf.text(
          global.FutsalTimer.formatElapsedClock(r.totalMs),
          M + CW - rotMinW / 2,
          y + 8.5,
          7.1,
          true,
          DARK,
          'center'
        );
        y += 12;
      });
    }
    const rotNoteY = y + 10;
    const rotNoteSz = 6.8;
    pdf.text(
      'Tramos reconstruidos a partir de las sustituciones registradas; los minutos de la derecha son los cronometrados en directo.',
      M,
      rotNoteY,
      rotNoteSz,
      false,
      MUTED,
      'left',
      CW - 185
    );
    const rotLegPrefix = 'Líneas verticales:';
    const rotLegGreen = 'Gol a favor';
    const rotLegRed = 'Gol en contra';
    const rotLegW =
      pdfStrWidthApprox(rotLegPrefix, rotNoteSz) +
      8 + 4 +
      pdfStrWidthApprox(rotLegGreen, rotNoteSz) +
      10 + 4 +
      pdfStrWidthApprox(rotLegRed, rotNoteSz);
    let rlx = M + CW - rotLegW;
    pdf.text(rotLegPrefix, rlx, rotNoteY, rotNoteSz, true, MUTED);
    rlx += pdfStrWidthApprox(rotLegPrefix, rotNoteSz) + 8;
    pdf.line(rlx, rotNoteY - 6, rlx, rotNoteY + 1, GREEN_BRIGHT, 1.4);
    rlx += 4;
    pdf.text(rotLegGreen, rlx, rotNoteY, rotNoteSz, false, MUTED);
    rlx += pdfStrWidthApprox(rotLegGreen, rotNoteSz) + 10;
    pdf.line(rlx, rotNoteY - 6, rlx, rotNoteY + 1, RED_BRIGHT, 1.4);
    rlx += 4;
    pdf.text(rotLegRed, rlx, rotNoteY, rotNoteSz, false, MUTED);
    y += 18;

    // Quintetos más utilizados y Parejas de campo en 2 columnas
    renderPdfComboTables(
      pdf,
      M,
      CW,
      y,
      {
        title: 'QUINTETOS MÁS UTILIZADOS',
        items: analysis.quintets,
        note: 'Combinaciones de 5 jugadores que más tiempo han coincidido en pista (mín. 30 s). Min: tiempo juntos · GF/GC: goles a favor y en contra · +/-: balance.'
      },
      {
        title: 'PAREJAS DE CAMPO',
        items: analysis.pairs,
        note: 'Parejas de jugadores de pista (sin portero) que más tiempo han compartido juntas (mín. 30 s). Min juntos: tiempo compartido · GF/GC y +/-: goles con ambos en pista.'
      }
    );

    // =====================================================================
    // PÁGINA SIGUIENTE: ACTA CRONOLÓGICA (completa o resumida)
    // =====================================================================
    const SUMMARY_TYPES = new Set([
      'goal',
      'goal_conceded',
      'card_yellow',
      'card_red',
      'sub',
      'foul_for',
      'foul_against',
      'timeout'
    ]);
    const actaEvents = actaMode === 'summary' ? timeline.filter((ev) => SUMMARY_TYPES.has(ev.type)) : timeline;
    const actaItems = [];
    let lastHalf = null;
    actaEvents.forEach((ev) => {
      if (ev.halfNum !== lastHalf) {
        actaItems.push({ kind: 'sep', label: ev.halfNum === 2 ? '2.ª PARTE' : '1.ª PARTE' });
        lastHalf = ev.halfNum;
      }
      actaItems.push({ kind: 'ev', ev });
    });

    pdf.newPage();
    pdf.rect(0, 0, pdf.W, 44, DARK);
    const actaTitlePrefix = actaMode === 'summary' ? 'ACTA CRONOLÓGICA (RESUMIDA)' : 'ACTA CRONOLÓGICA';
    pdf.text(`${actaTitlePrefix} · ${match.title} vs ${match.opponentName}`, M, 26, 12, true, WHITE, 'left', CW - 165);
    const actaCountTxt =
      actaMode === 'summary'
        ? `Eventos mostrados: ${actaEvents.length} de ${timeline.length}`
        : `Eventos registrados: ${timeline.length}`;
    pdf.text(actaCountTxt, pdf.W - M, 26, 9, false, '0.80 0.84 0.90', 'right');
    y = 54;

    const colGap = 14;
    const halfW = (CW - colGap) / 2;
    const evCols = [
      { label: 'Parte / Min', w: 72 },
      { label: 'Evento', w: 122 },
      { label: 'Detalle', w: halfW - 194 }
    ];

    const drawTimelineHeader = (startX, topY) => {
      pdf.rect(startX, topY, halfW, 16, DARK);
      let cx = startX;
      evCols.forEach((c) => {
        pdf.text(c.label, cx + 5, topY + 11, 7.5, true, WHITE);
        cx += c.w;
      });
      return topY + 16;
    };

    const drawTimelineItemRow = (item, startX, topY, isEven) => {
      const rowH = 14;
      if (item.kind === 'sep') {
        pdf.rect(startX, topY, halfW, rowH, '0.89 0.91 0.94', BORDER, 0.4);
        pdf.text(item.label, startX + 6, topY + 10, 7.3, true, DARK, 'left', halfW - 12);
        return topY + rowH;
      }
      const ev = item.ev;
      const bg =
        ev.type === 'goal'
          ? GREEN_BG
          : ev.type === 'goal_conceded' || ev.type === 'card_red'
          ? RED_BG
          : isEven
          ? ZEBRA
          : WHITE;
      pdf.rect(startX, topY, halfW, rowH, bg, BORDER, 0.4);
      let cx = startX;
      pdf.text(ev.minute, cx + 5, topY + 10, 7.3, true, DARK, 'left', evCols[0].w - 8);
      cx += evCols[0].w;
      const evColor =
        ev.type === 'goal'
          ? GREEN
          : ev.type === 'goal_conceded' || ev.type === 'card_red'
          ? RED
          : ev.type === 'card_yellow' || ev.type === 'timeout'
          ? AMBER
          : ev.type === 'sub' || ev.type === 'substitution'
          ? BLUE
          : DARK;
      const dotColor = evColor === DARK ? MUTED_NUM : evColor;
      pdf.rect(cx + 5, topY + 4.5, 5, 5, dotColor);
      pdf.text(stripHashFromNumber(ev.label), cx + 14, topY + 10, 7.3, ev.type === 'goal', evColor, 'left', evCols[1].w - 17);
      cx += evCols[1].w;
      pdf.text(stripHashFromNumber(ev.detail), cx + 5, topY + 10, 7.3, false, DARK, 'left', evCols[2].w - 8);
      return topY + rowH;
    };

    if (actaItems.length === 0) {
      pdf.rect(M, y, CW, 16, DARK);
      pdf.text('ACTA DE EVENTOS', M + 6, y + 11, 7.5, true, WHITE);
      y += 16;
      pdf.rect(M, y, CW, 24, WHITE, BORDER, 0.5);
      const emptyMsg =
        actaMode === 'summary' && timeline.length > 0
          ? 'No hay goles, tarjetas, cambios, faltas ni tiempos muertos registrados para el acta resumida.'
          : 'No hay eventos registrados en el acta de este partido.';
      pdf.text(emptyMsg, M + 8, y + 15, 8.5, false, MUTED, 'left', CW - 16);
      y += 24;
    } else {
      let evIdx = 0;
      let pageTopY = y;
      while (evIdx < actaItems.length) {
        if (evIdx > 0) {
          pdf.newPage();
          pageTopY = 34;
        }
        const rowsStartY = pageTopY + 16;
        const maxRowsPerCol = Math.max(1, Math.floor((pdf.H - 28 - rowsStartY) / 14));
        const pageSlice = actaItems.slice(evIdx, evIdx + maxRowsPerCol * 2);
        const leftCount = Math.ceil(pageSlice.length / 2);
        const leftItems = pageSlice.slice(0, leftCount);
        const rightItems = pageSlice.slice(leftCount);

        let leftY = drawTimelineHeader(M, pageTopY);
        leftItems.forEach((item, idx) => {
          leftY = drawTimelineItemRow(item, M, leftY, idx % 2 === 1);
        });

        let rightY = pageTopY;
        if (rightItems.length > 0) {
          const rightX = M + halfW + colGap;
          rightY = drawTimelineHeader(rightX, pageTopY);
          rightItems.forEach((item, idx) => {
            rightY = drawTimelineItemRow(item, rightX, rightY, idx % 2 === 1);
          });
        }

        y = Math.max(leftY, rightY);
        evIdx += pageSlice.length;
      }
    }

    if (matchNotesText && !notesRenderedEarly) {
      renderMatchNotesBox(matchNotesText);
    }

    // Numeración y fecha de generación en pie de página
    const totalPages = pdf.pages.length;
    const now = new Date();
    const pad2 = (n) => String(n).padStart(2, '0');
    const generatedText = `Generado el ${pad2(now.getDate())}/${pad2(now.getMonth() + 1)}/${now.getFullYear()} ${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
    const genBytes = encodePdfText(generatedText);
    const genX = (pdf.W - M - pdfStrWidthApprox(generatedText, 7.5)).toFixed(2);
    const yFoot = (pdf.H - (pdf.H - 14)).toFixed(2);

    for (let i = 0; i < totalPages; i += 1) {
      const pageNumText = `Futsal Live · ${settings.teamName} vs ${match.opponentName} · Página ${i + 1} de ${totalPages}`;
      const bytes = encodePdfText(pageNumText);
      pdf.pages[i].push({
        rawPrefix: `BT /F1 7.5 Tf 0.45 0.50 0.58 rg 1 0 0 1 ${M.toFixed(2)} ${yFoot} Tm (`,
        textBytes: bytes,
        rawSuffix: ') Tj ET'
      });
      pdf.pages[i].push({
        rawPrefix: `BT /F1 7.5 Tf 0.45 0.50 0.58 rg 1 0 0 1 ${genX} ${yFoot} Tm (`,
        textBytes: genBytes,
        rawSuffix: ') Tj ET'
      });
    }

    const pdfBytes = pdf.buildPdfBytes();
    const filename = `partido_${match.title}_${match.opponentName}.pdf`;
    triggerBinaryDownload(pdfBytes, filename, 'application/pdf');
  }

  // =========================================================================
  // 2. GENERADOR DE EXCEL (.xlsx OpenXML nativo con 4 hojas, 100% offline)
  // =========================================================================
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i += 1) {
      let c = i;
      for (let j = 0; j < 8; j += 1) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      t[i] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i += 1) {
      crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function buildZipStore(files) {
    const encoder = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    files.forEach((f) => {
      const nameBytes = encoder.encode(f.name);
      const dataBytes = typeof f.content === 'string' ? encoder.encode(f.content) : f.content;
      const crc = crc32(dataBytes);

      const local = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(local.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
      lv.setUint16(8, 0, true); // STORE
      lv.setUint16(10, 0, true);
      lv.setUint16(12, 0x5421, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, dataBytes.length, true);
      lv.setUint32(22, dataBytes.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      local.set(nameBytes, 30);

      localParts.push(local, dataBytes);

      const central = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(central.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, 0, true);
      cv.setUint16(14, 0x5421, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, dataBytes.length, true);
      cv.setUint32(24, dataBytes.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      central.set(nameBytes, 46);

      centralParts.push(central);
      offset += local.length + dataBytes.length;
    });

    const centralSize = centralParts.reduce((a, p) => a + p.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    const allParts = localParts.concat(centralParts, [eocd]);
    const total = allParts.reduce((a, p) => a + p.length, 0);
    const out = new Uint8Array(total);
    let pos = 0;
    allParts.forEach((p) => {
      out.set(p, pos);
      pos += p.length;
    });
    return out;
  }

  function xmlEsc(v) {
    return String(v === null || v === undefined ? '' : v)
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function colLetters(idx) {
    let n = idx + 1;
    let s = '';
    while (n > 0) {
      const rem = (n - 1) % 26;
      s = String.fromCharCode(65 + rem) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  }

  const EXCEL_FONTS = [
    '<font><sz val="10"/><name val="Calibri"/><color rgb="FF0F172A"/></font>',
    '<font><b/><sz val="14"/><name val="Calibri"/><color rgb="FFFFFFFF"/></font>',
    '<font><b/><sz val="10"/><name val="Calibri"/><color rgb="FFFFFFFF"/></font>',
    '<font><b/><sz val="10"/><name val="Calibri"/><color rgb="FF0F172A"/></font>',
    '<font><b/><sz val="10"/><name val="Calibri"/><color rgb="FF1E3A8A"/></font>',
    '<font><b/><sz val="10"/><name val="Calibri"/><color rgb="FF166534"/></font>',
    '<font><b/><sz val="10"/><name val="Calibri"/><color rgb="FF991B1B"/></font>',
    '<font><b/><sz val="10"/><name val="Calibri"/><color rgb="FF92400E"/></font>',
    '<font><sz val="10"/><name val="Calibri"/><color rgb="FF475569"/></font>',
    '<font><b/><sz val="18"/><name val="Calibri"/><color rgb="FFFFFFFF"/></font>',
    '<font><b/><sz val="12"/><name val="Calibri"/><color rgb="FF0F172A"/></font>',
    '<font><b/><sz val="9"/><name val="Calibri"/><color rgb="FF475569"/></font>',
    '<font><b/><sz val="10"/><name val="Calibri"/><color rgb="FF1D4ED8"/></font>',
    '<font><b/><sz val="10"/><name val="Calibri"/><color rgb="FF334155"/></font>',
    '<font><b/><sz val="12"/><name val="Calibri"/><color rgb="FF166534"/></font>',
    '<font><b/><sz val="12"/><name val="Calibri"/><color rgb="FF991B1B"/></font>',
    '<font><b/><sz val="10"/><name val="Calibri"/><color rgb="FF0F766E"/></font>',
    '<font><b/><sz val="14"/><name val="Calibri"/><color rgb="FFCFA84F"/></font>',
    '<font><b/><sz val="10"/><name val="Calibri"/><color rgb="FFCFA84F"/></font>',
    '<font><sz val="9"/><name val="Calibri"/><color rgb="FF475569"/></font>',
    '<font><sz val="10"/><name val="Calibri"/><color rgb="FF94A3B8"/></font>',
    '<font><b/><sz val="11"/><name val="Calibri"/><color rgb="FF0F172A"/></font>',
    '<font><b/><sz val="9"/><name val="Calibri"/><color rgb="FF0F172A"/></font>',
    '<font><sz val="9"/><name val="Calibri"/><color rgb="FFCBD5E1"/></font>',
    '<font><sz val="9"/><name val="Calibri"/><color rgb="FF334155"/></font>'
  ];

  const EXCEL_FILLS = [
    '<fill><patternFill patternType="none"/></fill>',
    '<fill><patternFill patternType="gray125"/></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FF0F172A"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FF1E293B"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FFEFF6FF"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FFF8FAFC"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FFDCFCE7"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FFFEE2E2"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FFFEF3C7"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FFE0E7FF"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FF334155"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FF065F46"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FF0F766E"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FF1D4ED8"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FF6D28D9"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FF0369A1"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FFB45309"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FFDBEAFE"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FFCCFBF1"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FFFFFFFF"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FFFEF0C3"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FFBBF7D0"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FF86EFAC"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FFFECACA"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FFFCA5A5"/></patternFill></fill>'
  ];

  const EXCEL_BORDERS = [
    '<border><left/><right/><top/><bottom/><diagonal/></border>',
    '<border><left style="thin"><color rgb="FFCBD5E1"/></left><right style="thin"><color rgb="FFCBD5E1"/></right><top style="thin"><color rgb="FFCBD5E1"/></top><bottom style="thin"><color rgb="FFCBD5E1"/></bottom></border>',
    '<border><left style="thin"><color rgb="FFCBD5E1"/></left><right style="thin"><color rgb="FFCBD5E1"/></right><top style="thin"><color rgb="FFCBD5E1"/></top><bottom style="medium"><color rgb="FF0F172A"/></bottom></border>',
    '<border><left style="thin"><color rgb="FFCBD5E1"/></left><right style="thin"><color rgb="FFCBD5E1"/></right><top style="medium"><color rgb="FF94A3B8"/></top><bottom style="medium"><color rgb="FF0F172A"/></bottom></border>',
    '<border><left style="thin"><color rgb="FF94A3B8"/></left><right style="thin"><color rgb="FF94A3B8"/></right><top style="thin"><color rgb="FF94A3B8"/></top><bottom style="thin"><color rgb="FF94A3B8"/></bottom></border>',
    '<border><left style="thin"><color rgb="FF1E293B"/></left><right style="thin"><color rgb="FF1E293B"/></right><top style="thin"><color rgb="FF1E293B"/></top><bottom style="medium"><color rgb="FFA88536"/></bottom></border>'
  ];

  const EXCEL_STYLE_SPECS = [
    ['CELL', 0, 0, 0, 1, true, 'center'],
    ['CELL_LEFT', 0, 0, 0, 1, true, 'left'],
    ['BANNER', 0, 1, 2, 0, true, 'center'],
    ['SEASON_BANNER', 0, 17, 2, 5, true, 'center'],
    ['SUBBANNER', 0, 4, 4, 1, true, 'center'],
    ['SEASON_SUBBANNER', 0, 23, 3, 5, true, 'center'],
    ['TH', 0, 2, 2, 2, true, 'center'],
    ['SECTION_HDR', 0, 2, 3, 2, true, 'center'],
    ['SECTION_HDR_LEFT', 0, 2, 3, 2, true, 'left'],
    ['SEASON_SECTION_HDR', 0, 18, 2, 5, true, 'center'],
    ['SEASON_SECTION_HDR_LEFT', 0, 18, 2, 5, true, 'left'],
    ['LABEL_SLATE', 0, 3, 10, 1, true, 'center'],
    ['CELL_NUM', 0, 0, 0, 1, false, 'center'],
    ['ZEBRA_TEXT', 0, 0, 5, 1, true, 'center'],
    ['ZEBRA_LEFT', 0, 0, 5, 1, true, 'left'],
    ['ZEBRA_NUM', 0, 0, 5, 1, false, 'center'],
    ['DETAIL', 0, 8, 0, 1, true, 'left'],
    ['ZEBRA_DETAIL', 0, 8, 5, 1, true, 'left'],
    ['TOTAL_TEXT', 0, 3, 4, 3, true, 'center'],
    ['TOTAL_LEFT', 0, 3, 4, 3, true, 'left'],
    ['TOTAL_NUM', 0, 3, 4, 3, false, 'center'],
    ['EVT_GREEN', 0, 5, 7, 1, true, 'center'],
    ['EVT_RED', 0, 6, 8, 1, true, 'center'],
    ['EVT_AMBER', 0, 7, 9, 1, true, 'center'],
    ['EVT_BLUE', 0, 12, 19, 1, true, 'center'],
    ['EVT_MINT', 0, 16, 20, 1, true, 'center'],
    ['EVT_SLATE', 0, 13, 10, 1, true, 'center'],
    ['PM_POS', 164, 5, 0, 1, false, 'center'],
    ['PM_NEG', 164, 6, 0, 1, false, 'center'],
    ['PM_ZERO', 164, 0, 0, 1, false, 'center'],
    ['ZEBRA_PM_POS', 164, 5, 5, 1, false, 'center'],
    ['ZEBRA_PM_NEG', 164, 6, 5, 1, false, 'center'],
    ['ZEBRA_PM_ZERO', 164, 0, 5, 1, false, 'center'],
    ['PCT', 9, 0, 0, 1, false, 'center'],
    ['ZEBRA_PCT', 9, 0, 5, 1, false, 'center'],
    ['TOTAL_PCT', 9, 3, 4, 3, false, 'center'],
    ['TOTAL_PM', 164, 3, 4, 3, false, 'center'],
    ['HALF_SEP', 0, 3, 6, 2, true, 'center'],
    ['EMPH_VAL', 0, 3, 10, 2, true, 'center'],
    ['EMPH_LABEL', 0, 3, 10, 2, true, 'left'],
    ['SPACER', 0, 0, 0, 0, false, 'center'],
    ['GRP_JUGADOR', 0, 2, 3, 2, true, 'center'],
    ['GRP_PARTICIPACION', 0, 2, 12, 2, true, 'center'],
    ['GRP_GOL', 0, 2, 13, 2, true, 'center'],
    ['GRP_CONTROL', 0, 2, 14, 2, true, 'center'],
    ['GRP_TIRO', 0, 2, 15, 2, true, 'center'],
    ['GRP_REGATE', 0, 2, 16, 2, true, 'center'],
    ['GRP_DEFENSA', 0, 2, 17, 2, true, 'center'],
    ['GRP_DISCIPLINA', 0, 2, 18, 2, true, 'center'],
    ['SCORE_NUM', 0, 9, 2, 4, false, 'center'],
    ['TEAM_NAME', 0, 10, 10, 4, true, 'center'],
    ['SIDE_HDR', 0, 11, 10, 4, true, 'center'],
    ['KPI_HDR', 0, 4, 11, 4, true, 'center'],
    ['KPI_VAL', 0, 10, 21, 4, true, 'center'],
    ['KPI_VAL_SM', 0, 21, 21, 4, true, 'center'],
    ['KPI_VAL_POS', 0, 14, 7, 4, true, 'center'],
    ['KPI_VAL_NEG', 0, 15, 8, 4, true, 'center'],
    ['KPI_SUB', 0, 24, 5, 4, true, 'center'],
    ['SCORERS_BOX', 0, 0, 5, 1, true, 'left'],
    ['PLAYER_BOLD', 0, 3, 0, 1, true, 'left'],
    ['ZEBRA_PLAYER_BOLD', 0, 3, 5, 1, true, 'left'],
    ['MUTED_TEXT', 0, 20, 0, 1, true, 'left'],
    ['MUTED_NUM', 0, 20, 0, 1, false, 'center'],
    ['ZEBRA_MUTED_TEXT', 0, 20, 5, 1, true, 'left'],
    ['ZEBRA_MUTED_NUM', 0, 20, 5, 1, false, 'center'],
    ['GOLD_NUM', 0, 7, 22, 1, false, 'center'],
    ['GOLD_CENTER', 0, 7, 22, 1, true, 'center'],
    ['GOLD_PM', 164, 7, 22, 1, false, 'center'],
    ['HEAT_GREEN_PCT', 9, 5, 7, 1, false, 'center'],
    ['HEAT_AMBER_PCT', 9, 7, 9, 1, false, 'center'],
    ['HEAT_RED_PCT', 9, 6, 8, 1, false, 'center'],
    ['BUCK_G1', 0, 5, 7, 1, false, 'center'],
    ['BUCK_G2', 0, 5, 23, 1, false, 'center'],
    ['BUCK_G3', 0, 5, 24, 1, false, 'center'],
    ['BUCK_R1', 0, 6, 8, 1, false, 'center'],
    ['BUCK_R2', 0, 6, 25, 1, false, 'center'],
    ['BUCK_R3', 0, 6, 26, 1, false, 'center'],
    ['NOTE_BOX', 0, 19, 5, 1, true, 'left'],
    ['GLOSSARY_HDR', 0, 22, 10, 1, true, 'left'],
    ['GLOSSARY_BODY', 0, 19, 5, 1, true, 'left']
  ];

  const XS = {};
  const EXCEL_XFS = EXCEL_STYLE_SPECS.map(([key, numFmtId, fontId, fillId, borderId, wrap, align], idx) => {
    XS[key] = idx;
    const attrs = [`numFmtId="${numFmtId}"`, `fontId="${fontId}"`, `fillId="${fillId}"`, `borderId="${borderId}"`, 'xfId="0"'];
    if (numFmtId > 0) attrs.push('applyNumberFormat="1"');
    if (fontId > 0) attrs.push('applyFont="1"');
    if (fillId > 0) attrs.push('applyFill="1"');
    if (borderId > 0) attrs.push('applyBorder="1"');
    attrs.push('applyAlignment="1"');
    const hAlign = align || 'center';
    const wrapAttr = wrap ? ' wrapText="1"' : '';
    return `<xf ${attrs.join(' ')}><alignment horizontal="${hAlign}" vertical="center"${wrapAttr}/></xf>`;
  });

  function buildExcelStylesXml() {
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="1">
    <numFmt numFmtId="164" formatCode="+0;-0;0"/>
  </numFmts>
  <fonts count="${EXCEL_FONTS.length}">
    ${EXCEL_FONTS.join('\n    ')}
  </fonts>
  <fills count="${EXCEL_FILLS.length}">
    ${EXCEL_FILLS.join('\n    ')}
  </fills>
  <borders count="${EXCEL_BORDERS.length}">
    ${EXCEL_BORDERS.join('\n    ')}
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="${EXCEL_XFS.length}">
    ${EXCEL_XFS.join('\n    ')}
  </cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;
  }

  function buildWorksheetXml(rowsData, colWidthsOrOpts) {
    const opts = Array.isArray(colWidthsOrOpts) ? { colWidths: colWidthsOrOpts } : colWidthsOrOpts || {};
    const colWidths = opts.colWidths || null;
    const merges = opts.merges || [];
    const freeze = opts.freeze || null;
    const showGridLines = opts.showGridLines !== false;
    const landscape = opts.landscape !== false;

    const colsXml = colWidths
      ? `<cols>${colWidths
          .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
          .join('')}</cols>`
      : '';

    const rowsXml = rowsData
      .map((entry, rIdx) => {
        const rNum = rIdx + 1;
        const isRowObj = entry && !Array.isArray(entry) && Array.isArray(entry.cells);
        const cellsArr = isRowObj ? entry.cells : entry;
        const htAttr = isRowObj && entry.h ? ` ht="${entry.h}" customHeight="1"` : '';
        const cells = cellsArr
          .map((cell, cIdx) => {
            const ref = colLetters(cIdx) + rNum;
            const obj = cell !== null && typeof cell === 'object' && 'v' in cell ? cell : { v: cell, s: 0 };
            const styleAttr = ` s="${obj.s || 0}"`;
            if (typeof obj.v === 'number' && Number.isFinite(obj.v)) {
              return `<c r="${ref}"${styleAttr} t="n"><v>${obj.v}</v></c>`;
            }
            return `<c r="${ref}"${styleAttr} t="inlineStr"><is><t>${xmlEsc(obj.v)}</t></is></c>`;
          })
          .join('');
        return `<row r="${rNum}"${htAttr}>${cells}</row>`;
      })
      .join('');

    const paneXml = freeze
      ? `<pane${freeze.xSplit ? ` xSplit="${freeze.xSplit}"` : ''}${freeze.ySplit ? ` ySplit="${freeze.ySplit}"` : ''} topLeftCell="${freeze.topLeftCell || 'A2'}" activePane="${freeze.xSplit ? 'bottomRight' : 'bottomLeft'}" state="frozen"/>`
      : '';
    const sheetViewsXml = `<sheetViews><sheetView workbookViewId="0" showGridLines="${showGridLines ? '1' : '0'}">${paneXml}</sheetView></sheetViews>`;
    const mergeXml = merges.length
      ? `<mergeCells count="${merges.length}">${merges.map((ref) => `<mergeCell ref="${ref}"/>`).join('')}</mergeCells>`
      : '';

    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
  ${sheetViewsXml}
  <sheetFormatPr defaultRowHeight="22"/>
  ${colsXml}
  <sheetData>${rowsXml}</sheetData>
  ${mergeXml}
  <pageMargins left="0.35" right="0.35" top="0.45" bottom="0.45" header="0.2" footer="0.2"/>
  <pageSetup orientation="${landscape ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/>
</worksheet>`;
  }

  function buildXlsxBytes(sheets) {
    const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${sheets
    .map(
      (_s, i) =>
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
    .join('\n  ')}
</Types>`;

    const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

    const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    ${sheets.map((s, i) => `<sheet name="${xmlEsc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('\n    ')}
  </sheets>
</workbook>`;

    const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${sheets
    .map(
      (_s, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
    )
    .join('\n  ')}
  <Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

    const zipEntries = [
      { name: '[Content_Types].xml', content: contentTypesXml },
      { name: '_rels/.rels', content: rootRelsXml },
      { name: 'xl/workbook.xml', content: workbookXml },
      { name: 'xl/_rels/workbook.xml.rels', content: workbookRelsXml },
      { name: 'xl/styles.xml', content: buildExcelStylesXml() }
    ];
    sheets.forEach((s, i) => {
      zipEntries.push({ name: `xl/worksheets/sheet${i + 1}.xml`, content: s.xml });
    });

    return buildZipStore(zipEntries);
  }

  function pushExcelMerge(merges, c1, r1, c2, r2) {
    if (c2 < c1 || r2 < r1 || (c1 === c2 && r1 === r2)) return;
    merges.push(`${colLetters(c1)}${r1}:${colLetters(c2)}${r2}`);
  }

  function makeExcelMergedRow(colCount, rowHeight, val, style, merges, rowNum) {
    if (colCount > 1) pushExcelMerge(merges, 0, rowNum, colCount - 1, rowNum);
    return {
      h: rowHeight,
      cells: [{ v: val, s: style }, ...Array(Math.max(0, colCount - 1)).fill({ v: '', s: style })]
    };
  }

  function buildExcelPlayerSheet(titleBanner, rows, team, options) {
    const opts = options || {};
    const isSeason = Boolean(opts.isSeason);
    const colSums = {
      goals: rows.reduce((a, r) => a + r.goals, 0),
      assists: rows.reduce((a, r) => a + r.assists, 0),
      passesOk: rows.reduce((a, r) => a + r.passesOk, 0),
      passesFail: rows.reduce((a, r) => a + r.passesFail, 0),
      turnovers: rows.reduce((a, r) => a + r.turnovers, 0),
      shotsOn: rows.reduce((a, r) => a + r.shotsOn, 0),
      shotsOff: rows.reduce((a, r) => a + r.shotsOff, 0),
      dribbleOk: rows.reduce((a, r) => a + r.dribbleOk, 0),
      recoveries: rows.reduce((a, r) => a + r.recoveries, 0),
      foulsCommitted: rows.reduce((a, r) => a + r.foulsCommitted, 0),
      foulsReceived: rows.reduce((a, r) => a + r.foulsReceived, 0),
      yellow: rows.reduce((a, r) => a + r.yellow, 0),
      red: rows.reduce((a, r) => a + r.red, 0),
      saves: rows.reduce((a, r) => a + r.saves, 0),
      goalsConceded: rows.reduce((a, r) => a + r.goalsConceded, 0)
    };
    const rowsPassTot = colSums.passesOk + colSums.passesFail;
    const rowsShotTot = colSums.shotsOn + colSums.shotsOff;

    const allCols = [
      { key: 'num', label: 'Dorsal', width: 8, always: true, groupKey: 'JUG', groupLabel: 'JUGADOR', groupStyle: XS.GRP_JUGADOR, desc: 'Dorsal' },
      { key: 'name', label: 'Jugador', width: 20, always: true, groupKey: 'JUG', groupLabel: 'JUGADOR', groupStyle: XS.GRP_JUGADOR, desc: '' },
      { key: 'pos', label: 'Posición', width: 12, always: true, groupKey: 'JUG', groupLabel: 'JUGADOR', groupStyle: XS.GRP_JUGADOR, desc: '' },
      isSeason
        ? { key: 'pj', label: 'PJ', width: 7.5, always: true, groupKey: 'JUG', groupLabel: 'JUGADOR', groupStyle: XS.GRP_JUGADOR, desc: 'PJ Partidos' }
        : { key: 'role', label: 'Rol', width: 10, always: true, groupKey: 'JUG', groupLabel: 'JUGADOR', groupStyle: XS.GRP_JUGADOR, desc: '' },
      isSeason
        ? { key: 'subs', label: 'Camb.', width: 8, always: true, groupKey: 'PART', groupLabel: 'PARTICIPACIÓN', groupStyle: XS.GRP_PARTICIPACION, desc: 'Camb. Entradas' }
        : { key: 'min', label: 'Min.', width: 9, always: true, groupKey: 'PART', groupLabel: 'PARTICIPACIÓN', groupStyle: XS.GRP_PARTICIPACION, desc: 'Min. Minutos' },
      isSeason
        ? { key: 'min', label: 'Min.', width: 9, always: true, groupKey: 'PART', groupLabel: 'PARTICIPACIÓN', groupStyle: XS.GRP_PARTICIPACION, desc: 'Min. Minutos' }
        : { key: 'subs', label: 'Camb.', width: 8, always: true, groupKey: 'PART', groupLabel: 'PARTICIPACIÓN', groupStyle: XS.GRP_PARTICIPACION, desc: 'Camb. Entradas' },
      { key: 'pm', label: '+/-', width: 7.5, always: true, groupKey: 'PART', groupLabel: 'PARTICIPACIÓN', groupStyle: XS.GRP_PARTICIPACION, desc: '' },
      { key: 'g', label: 'Goles', width: 8, sumKey: 'goals', groupKey: 'GOL', groupLabel: 'GOL', groupStyle: XS.GRP_GOL, desc: 'Goles' },
      { key: 'a', label: 'Asist.', width: 8, sumKey: 'assists', groupKey: 'GOL', groupLabel: 'GOL', groupStyle: XS.GRP_GOL, desc: 'Asist. Asistencias' },
      { key: 'pok', label: 'P. OK', width: 8.5, showGroup: 'pass', groupKey: 'CTRL', groupLabel: 'CONTROL Y PASE', groupStyle: XS.GRP_CONTROL, desc: 'P. OK Pases OK' },
      { key: 'pf', label: 'P. Fall.', width: 8.5, showGroup: 'pass', groupKey: 'CTRL', groupLabel: 'CONTROL Y PASE', groupStyle: XS.GRP_CONTROL, desc: 'P. Fall. Pases fall.' },
      { key: 'pp', label: '% Pase', width: 9.5, showGroup: 'pass', groupKey: 'CTRL', groupLabel: 'CONTROL Y PASE', groupStyle: XS.GRP_CONTROL, desc: '% Pase' },
      { key: 'per', label: 'Pérd.', width: 8, sumKey: 'turnovers', groupKey: 'CTRL', groupLabel: 'CONTROL Y PASE', groupStyle: XS.GRP_CONTROL, desc: 'Pérd. Pérdidas' },
      { key: 'son', label: 'T. Pta.', width: 8.5, showGroup: 'shot', groupKey: 'TIRO', groupLabel: 'TIRO', groupStyle: XS.GRP_TIRO, desc: 'T. Pta. Tiro puerta' },
      { key: 'sof', label: 'T. Fue.', width: 8.5, showGroup: 'shot', groupKey: 'TIRO', groupLabel: 'TIRO', groupStyle: XS.GRP_TIRO, desc: 'T. Fue. Tiro fuera' },
      { key: 'sp', label: '% Tiro', width: 9.5, showGroup: 'shot', groupKey: 'TIRO', groupLabel: 'TIRO', groupStyle: XS.GRP_TIRO, desc: '% Tiro' },
      { key: 'dok', label: 'Reg. OK', width: 9, sumKey: 'dribbleOk', groupKey: 'REG', groupLabel: 'REGATE', groupStyle: XS.GRP_REGATE, desc: 'Reg. OK Regates' },
      { key: 'rec', label: 'Recup.', width: 8.5, sumKey: 'recoveries', groupKey: 'DEF', groupLabel: 'DEFENSA', groupStyle: XS.GRP_DEFENSA, desc: 'Recup. Recuperaciones' },
      { key: 'fc', label: 'F. Com.', width: 8.5, sumKey: 'foulsCommitted', groupKey: 'DEF', groupLabel: 'DEFENSA', groupStyle: XS.GRP_DEFENSA, desc: 'F. Com. Faltas com.' },
      { key: 'fr', label: 'F. Rec.', width: 8.5, sumKey: 'foulsReceived', groupKey: 'DEF', groupLabel: 'DEFENSA', groupStyle: XS.GRP_DEFENSA, desc: 'F. Rec. Faltas rec.' },
      { key: 'ta', label: 'TA', width: 6.5, sumKey: 'yellow', groupKey: 'DISC', groupLabel: 'DISCIPLINA Y PORTERÍA', groupStyle: XS.GRP_DISCIPLINA, desc: 'TA Amarillas' },
      { key: 'tr', label: 'TR', width: 6.5, sumKey: 'red', groupKey: 'DISC', groupLabel: 'DISCIPLINA Y PORTERÍA', groupStyle: XS.GRP_DISCIPLINA, desc: 'TR Rojas' },
      { key: 'par', label: 'Par.', width: 7.5, sumKey: 'saves', groupKey: 'DISC', groupLabel: 'DISCIPLINA Y PORTERÍA', groupStyle: XS.GRP_DISCIPLINA, desc: 'Par. Paradas' },
      { key: 'enc', label: 'Enc.', width: 7.5, sumKey: 'goalsConceded', groupKey: 'DISC', groupLabel: 'DISCIPLINA Y PORTERÍA', groupStyle: XS.GRP_DISCIPLINA, desc: 'Enc. Encajados' }
    ];

    const visibleCols = allCols.filter((col) => {
      if (col.always) return true;
      if (col.showGroup === 'pass') return rowsPassTot > 0;
      if (col.showGroup === 'shot') return rowsShotTot > 0;
      if (col.key === 'fc') return colSums.foulsCommitted > 0 || (team.foulsAgainstH1 + team.foulsAgainstH2) > 0;
      if (col.key === 'fr') return colSums.foulsReceived > 0 || (team.foulsForH1 + team.foulsForH2) > 0;
      if (col.key === 'enc') return colSums.goalsConceded > 0 || team.goalsAgainst > 0;
      return Boolean(col.sumKey && colSums[col.sumKey] > 0);
    });
    const colCount = visibleCols.length;
    const merges = [];
    pushExcelMerge(merges, 0, 1, colCount - 1, 1);

    const groupRow = [];
    let gStart = 0;
    while (gStart < colCount) {
      const curGroup = visibleCols[gStart].groupKey;
      let gEnd = gStart;
      while (gEnd + 1 < colCount && visibleCols[gEnd + 1].groupKey === curGroup) {
        gEnd += 1;
      }
      const gStyle = visibleCols[gStart].groupStyle;
      const gLabel = visibleCols[gStart].groupLabel;
      groupRow.push({ v: gLabel, s: gStyle });
      for (let k = gStart + 1; k <= gEnd; k += 1) {
        groupRow.push({ v: '', s: gStyle });
      }
      pushExcelMerge(merges, gStart, 2, gEnd, 2);
      gStart = gEnd + 1;
    }

    const bannerStyle = isSeason ? XS.SEASON_BANNER : XS.BANNER;
    const sheetRows = [
      { h: 34, cells: [{ v: titleBanner, s: bannerStyle }, ...Array(colCount - 1).fill({ v: '', s: bannerStyle })] },
      { h: 24, cells: groupRow },
      { h: 30, cells: visibleCols.map((c) => ({ v: c.label, s: XS.TH })) }
    ];

    const maxStatSpecs = isSeason
      ? [
          { key: 'pj', get: (r) => r.matchesPlayed },
          { key: 'min', get: (r) => r.totalMs },
          { key: 'pm', get: (r) => r.plusMinus },
          { key: 'g', get: (r) => r.goals },
          { key: 'a', get: (r) => r.assists },
          { key: 'pok', get: (r) => r.passesOk },
          { key: 'son', get: (r) => r.shotsOn },
          { key: 'dok', get: (r) => r.dribbleOk },
          { key: 'rec', get: (r) => r.recoveries },
          { key: 'fr', get: (r) => r.foulsReceived },
          { key: 'par', get: (r) => r.saves }
        ]
      : [
          { key: 'min', get: (r) => r.totalMs },
          { key: 'g', get: (r) => r.goals },
          { key: 'a', get: (r) => r.assists },
          { key: 'pok', get: (r) => r.passesOk },
          { key: 'rec', get: (r) => r.recoveries },
          { key: 'son', get: (r) => r.shotsOn },
          { key: 'dok', get: (r) => r.dribbleOk },
          { key: 'fr', get: (r) => r.foulsReceived },
          { key: 'par', get: (r) => r.saves },
          { key: 'pm', get: (r) => r.plusMinus }
        ];
    const activeRowsForMax = rows.filter(
      (r) => r.player && !r.player.deleted && r.player.active !== false && (!isSeason || isRowActiveReport(r))
    );
    const maxByKey = {};
    maxStatSpecs.forEach((spec) => {
      const mx = activeRowsForMax.reduce((best, r) => Math.max(best, spec.get(r)), -Infinity);
      if (mx > 0) maxByKey[spec.key] = { max: mx, get: spec.get };
    });

    rows.forEach((r, idx) => {
      const z = idx % 2 === 1;
      const isInactive = isSeason && !isRowActiveReport(r);
      const nameC = isInactive ? (z ? XS.ZEBRA_MUTED_TEXT : XS.MUTED_TEXT) : (z ? XS.ZEBRA_PLAYER_BOLD : XS.PLAYER_BOLD);
      const txtC = isInactive ? (z ? XS.ZEBRA_MUTED_NUM : XS.MUTED_NUM) : (z ? XS.ZEBRA_TEXT : XS.CELL);
      const numC = isInactive ? (z ? XS.ZEBRA_MUTED_NUM : XS.MUTED_NUM) : (z ? XS.ZEBRA_NUM : XS.CELL_NUM);
      const mutedC = z ? XS.ZEBRA_MUTED_NUM : XS.MUTED_NUM;
      const passTot = r.passesOk + r.passesFail;
      const shotTot = r.shotsOn + r.shotsOff;
      const passPctN = pctNum(r.passesOk, passTot);
      const shotPctN = pctNum(r.shotsOn, shotTot);
      const dorsalVal = Number(r.player.number);

      const maxFlags = {};
      if (!isInactive && r.player && !r.player.deleted && r.player.active !== false) {
        Object.keys(maxByKey).forEach((k) => {
          if (maxByKey[k].get(r) === maxByKey[k].max) maxFlags[k] = true;
        });
      }

      const cells = visibleCols.map((col) => {
        const k = col.key;
        const isMax = Boolean(maxFlags[k]);
        if (k === 'num') return { v: Number.isFinite(dorsalVal) ? dorsalVal : r.player.number, s: numC };
        if (k === 'name') return { v: r.player.name, s: nameC };
        if (k === 'pos') return { v: r.player.position || '—', s: txtC };
        if (k === 'role') return { v: r.role || '—', s: txtC };
        if (k === 'pj') return { v: r.matchesPlayed, s: isMax ? XS.GOLD_NUM : numC };
        if (k === 'subs') return { v: r.subsIn, s: numC };
        if (k === 'min') {
          return { v: global.FutsalTimer.formatElapsedClock(r.totalMs), s: isMax ? XS.GOLD_CENTER : numC };
        }
        if (k === 'pm') {
          const pmS = isInactive
            ? mutedC
            : isMax
            ? XS.GOLD_PM
            : r.plusMinus > 0
            ? (z ? XS.ZEBRA_PM_POS : XS.PM_POS)
            : r.plusMinus < 0
            ? (z ? XS.ZEBRA_PM_NEG : XS.PM_NEG)
            : (z ? XS.ZEBRA_PM_ZERO : XS.PM_ZERO);
          return { v: r.plusMinus, s: pmS };
        }
        if (k === 'pp') {
          if (passTot === 0) return { v: '—', s: mutedC };
          const ppS = isInactive
            ? mutedC
            : passTot >= 5
            ? passPctN >= 85
              ? XS.HEAT_GREEN_PCT
              : passPctN >= 70
              ? XS.HEAT_AMBER_PCT
              : XS.HEAT_RED_PCT
            : (z ? XS.ZEBRA_PCT : XS.PCT);
          return { v: r.passesOk / passTot, s: ppS };
        }
        if (k === 'sp') {
          if (shotTot === 0) return { v: '—', s: mutedC };
          const spS = isInactive
            ? mutedC
            : shotTot >= 2
            ? shotPctN >= 60
              ? XS.HEAT_GREEN_PCT
              : shotPctN >= 40
              ? XS.HEAT_AMBER_PCT
              : XS.HEAT_RED_PCT
            : (z ? XS.ZEBRA_PCT : XS.PCT);
          return { v: r.shotsOn / shotTot, s: spS };
        }
        const fieldMap = {
          g: r.goals,
          a: r.assists,
          pok: r.passesOk,
          pf: r.passesFail,
          per: r.turnovers,
          son: r.shotsOn,
          sof: r.shotsOff,
          dok: r.dribbleOk,
          rec: r.recoveries,
          fc: r.foulsCommitted,
          fr: r.foulsReceived,
          ta: r.yellow,
          tr: r.red,
          par: r.saves,
          enc: r.goalsConceded
        };
        const val = fieldMap[k] || 0;
        let cellS = numC;
        if (!isInactive) {
          if (isMax) cellS = XS.GOLD_NUM;
          else if (k === 'g' && val > 0) cellS = XS.EVT_GREEN;
          else if (k === 'ta' && val > 0) cellS = XS.EVT_AMBER;
          else if (k === 'tr' && val > 0) cellS = XS.EVT_RED;
          else if (val === 0) cellS = mutedC;
        }
        return { v: val, s: cellS };
      });

      sheetRows.push({ h: 23, cells });
    });

    const tPassTot = team.passesOk + team.passesFail;
    const tShotTot = team.shotsOn + team.shotsOff;
    const totSubs = rows.reduce((a, r) => a + r.subsIn, 0);
    const totConc = isSeason ? team.goalsAgainst : team.goalsAgainst;

    const totalCells = visibleCols.map((col) => {
      const k = col.key;
      if (k === 'num') return { v: '—', s: XS.TOTAL_NUM };
      if (k === 'name') return { v: 'TOTAL EQUIPO', s: XS.TOTAL_LEFT };
      if (k === 'pos') return { v: `${rows.length} jug.`, s: XS.TOTAL_TEXT };
      if (k === 'role') return { v: '—', s: XS.TOTAL_NUM };
      if (k === 'pj') return { v: opts.playedMatches !== undefined ? opts.playedMatches : '—', s: XS.TOTAL_NUM };
      if (k === 'subs') return { v: totSubs, s: XS.TOTAL_NUM };
      if (k === 'min') return { v: '—', s: XS.TOTAL_NUM };
      if (k === 'pm') return { v: team.goalsFor - team.goalsAgainst, s: XS.TOTAL_PM };
      if (k === 'pp') return { v: tPassTot > 0 ? team.passesOk / tPassTot : '—', s: tPassTot > 0 ? XS.TOTAL_PCT : XS.TOTAL_NUM };
      if (k === 'sp') return { v: tShotTot > 0 ? team.shotsOn / tShotTot : '—', s: tShotTot > 0 ? XS.TOTAL_PCT : XS.TOTAL_NUM };
      const totMap = {
        g: team.goalsFor,
        a: colSums.assists,
        pok: team.passesOk,
        pf: team.passesFail,
        per: team.turnovers,
        son: team.shotsOn,
        sof: team.shotsOff,
        dok: team.dribbleOk,
        rec: team.recoveries,
        fc: team.foulsAgainstH1 + team.foulsAgainstH2,
        fr: team.foulsForH1 + team.foulsForH2,
        ta: isSeason ? colSums.yellow : team.yellow,
        tr: isSeason ? colSums.red : team.red,
        par: team.saves,
        enc: totConc
      };
      return { v: totMap[k] !== undefined ? totMap[k] : 0, s: XS.TOTAL_NUM };
    });
    sheetRows.push({ h: 26, cells: totalCells });

    // Glosario completo al pie
    sheetRows.push({ h: 10, cells: Array(colCount).fill({ v: '', s: XS.SPACER }) });
    sheetRows.push(
      makeExcelMergedRow(
        colCount,
        22,
        '+/- : Balance de goles con el jugador en pista (goles marcados menos encajados mientras está en juego).',
        XS.GLOSSARY_HDR,
        merges,
        sheetRows.length + 1
      )
    );
    const descLine = visibleCols.filter((c) => c.desc).map((c) => c.desc).join(' · ');
    sheetRows.push(
      makeExcelMergedRow(
        colCount,
        28,
        `Siglas visibles: ${descLine}`,
        XS.GLOSSARY_BODY,
        merges,
        sheetRows.length + 1
      )
    );
    sheetRows.push(
      makeExcelMergedRow(
        colCount,
        22,
        'Resaltado dorado = líder del equipo en columna positiva · Semáforo %P / %T (mín. 5 pases / 2 tiros): verde >= 85% / 60%, ámbar >= 70% / 40%, rojo por debajo.',
        XS.GLOSSARY_BODY,
        merges,
        sheetRows.length + 1
      )
    );

    return buildWorksheetXml(sheetRows, {
      colWidths: visibleCols.map((c) => c.width),
      merges,
      freeze: { xSplit: 2, ySplit: 3, topLeftCell: 'C4' },
      showGridLines: false
    });
  }

  /** Construye la hoja Resumen (5 columnas simétricas A..E) para Partido o Temporada. */
  function buildExcelSummarySheet(opts) {
    const isSeason = Boolean(opts.isSeason);
    const merges = [];
    const rows = [];
    const addMerged = (h, val, style) => {
      rows.push(makeExcelMergedRow(5, h, val, style, merges, rows.length + 1));
    };

    addMerged(36, opts.bannerTitle, isSeason ? XS.SEASON_BANNER : XS.BANNER);
    addMerged(24, opts.subtitle, isSeason ? XS.SEASON_SUBBANNER : XS.SUBBANNER);
    rows.push({ h: 10, cells: Array(5).fill({ v: '', s: XS.SPACER }) });

    // Bloque Hero / Identidad
    if (!isSeason && opts.hero) {
      const h = opts.hero;
      const rHdr = rows.length + 1;
      pushExcelMerge(merges, 0, rHdr, 1, rHdr);
      pushExcelMerge(merges, 3, rHdr, 4, rHdr);
      rows.push({
        h: 22,
        cells: [
          { v: 'EQUIPO LOCAL', s: XS.SIDE_HDR },
          { v: '', s: XS.SIDE_HDR },
          { v: h.resultText, s: h.resultStyle },
          { v: 'EQUIPO VISITANTE', s: XS.SIDE_HDR },
          { v: '', s: XS.SIDE_HDR }
        ]
      });
      const rTeam = rows.length + 1;
      pushExcelMerge(merges, 0, rTeam, 1, rTeam);
      pushExcelMerge(merges, 3, rTeam, 4, rTeam);
      rows.push({
        h: 38,
        cells: [
          { v: h.localName, s: XS.TEAM_NAME },
          { v: '', s: XS.TEAM_NAME },
          { v: `${h.localScore} : ${h.awayScore}`, s: XS.SCORE_NUM },
          { v: h.awayName, s: XS.TEAM_NAME },
          { v: '', s: XS.TEAM_NAME }
        ]
      });
      const rScor = rows.length + 1;
      pushExcelMerge(merges, 1, rScor, 4, rScor);
      rows.push({
        h: h.scorersHeight,
        cells: [
          { v: 'Goleadores', s: XS.LABEL_SLATE },
          { v: h.scorersText, s: XS.SCORERS_BOX },
          ...Array(3).fill({ v: '', s: XS.SCORERS_BOX })
        ]
      });
      if (h.notesText) {
        const rNotes = rows.length + 1;
        pushExcelMerge(merges, 1, rNotes, 4, rNotes);
        rows.push({
          h: h.notesHeight,
          cells: [
            { v: 'Notas del partido', s: XS.LABEL_SLATE },
            { v: h.notesText, s: XS.SCORERS_BOX },
            ...Array(3).fill({ v: '', s: XS.SCORERS_BOX })
          ]
        });
      }
    } else if (isSeason && opts.seasonHero) {
      const sh = opts.seasonHero;
      const rHdr = rows.length + 1;
      pushExcelMerge(merges, 0, rHdr, 1, rHdr);
      rows.push({
        h: 22,
        cells: [
          { v: 'EQUIPO / CLUB', s: XS.SIDE_HDR },
          { v: '', s: XS.SIDE_HDR },
          { v: 'VICTORIAS', s: XS.EVT_GREEN },
          { v: 'EMPATES', s: XS.EVT_BLUE },
          { v: 'DERROTAS', s: XS.EVT_RED }
        ]
      });
      const rVal = rows.length + 1;
      pushExcelMerge(merges, 0, rVal, 1, rVal);
      rows.push({
        h: 34,
        cells: [
          { v: sh.teamName, s: XS.TEAM_NAME },
          { v: '', s: XS.TEAM_NAME },
          { v: `${sh.wins} V`, s: XS.KPI_VAL_POS },
          { v: `${sh.draws} E`, s: XS.KPI_VAL },
          { v: `${sh.losses} D`, s: XS.KPI_VAL_NEG }
        ]
      });
    }

    // 5 Tarjetas KPI (1:1 en las 5 columnas)
    rows.push({ h: 10, cells: Array(5).fill({ v: '', s: XS.SPACER }) });
    rows.push({ h: 22, cells: opts.kpis.map((k) => ({ v: k.title, s: XS.KPI_HDR })) });
    rows.push({ h: 28, cells: opts.kpis.map((k) => ({ v: k.big, s: k.bigStyle || XS.KPI_VAL })) });
    rows.push({ h: 24, cells: opts.kpis.map((k) => ({ v: k.sub, s: XS.KPI_SUB })) });

    // Nosotros vs Rival(es)
    const secStyle = isSeason ? XS.SEASON_SECTION_HDR_LEFT : XS.SECTION_HDR_LEFT;
    rows.push({ h: 12, cells: Array(5).fill({ v: '', s: XS.SPACER }) });
    const rCompHdr = rows.length + 1;
    pushExcelMerge(merges, 0, rCompHdr, 2, rCompHdr);
    rows.push({
      h: 26,
      cells: [
        { v: opts.comparison.title, s: secStyle },
        { v: '', s: secStyle },
        { v: '', s: secStyle },
        { v: opts.comparison.leftLabel, s: XS.TH },
        { v: opts.comparison.rightLabel, s: XS.TH }
      ]
    });
    opts.comparison.rows.forEach(([label, v1, v2, isEmph], idx) => {
      const z = idx % 2 === 1;
      const lblS = isEmph ? XS.EMPH_LABEL : z ? XS.ZEBRA_LEFT : XS.CELL_LEFT;
      const valS = isEmph ? XS.EMPH_VAL : z ? XS.ZEBRA_NUM : XS.CELL_NUM;
      const rIdx = rows.length + 1;
      pushExcelMerge(merges, 0, rIdx, 2, rIdx);
      rows.push({
        h: 22,
        cells: [
          { v: label, s: lblS },
          { v: '', s: lblS },
          { v: '', s: lblS },
          { v: v1, s: valS },
          { v: v2, s: valS }
        ]
      });
    });
    if (opts.comparison.footnote) {
      addMerged(22, opts.comparison.footnote, XS.NOTE_BOX);
    }

    // Local vs Visitante (solo Temporada)
    if (opts.venueSplit && opts.venueSplit.length > 0) {
      rows.push({ h: 12, cells: Array(5).fill({ v: '', s: XS.SPACER }) });
      addMerged(25, 'LOCAL VS VISITANTE', secStyle);
      rows.push({
        h: 24,
        cells: ['Condición', 'PJ (V-E-D)', 'GF / GC', 'Dif.', 'GF/GC part.'].map((h) => ({ v: h, s: XS.TH }))
      });
      opts.venueSplit.forEach((vs, idx) => {
        const z = idx % 2 === 1;
        const txtS = z ? XS.ZEBRA_LEFT : XS.CELL_LEFT;
        const numS = z ? XS.ZEBRA_NUM : XS.CELL_NUM;
        const diff = vs.gf - vs.ga;
        const diffS = vs.pj === 0 ? XS.MUTED_NUM : diff > 0 ? (z ? XS.ZEBRA_PM_POS : XS.PM_POS) : diff < 0 ? (z ? XS.ZEBRA_PM_NEG : XS.PM_NEG) : numS;
        rows.push({
          h: 23,
          cells: [
            { v: vs.label, s: z ? XS.ZEBRA_PLAYER_BOLD : XS.PLAYER_BOLD },
            { v: `${vs.pj} (${vs.w}-${vs.d}-${vs.l})`, s: vs.pj > 0 ? numS : XS.MUTED_NUM },
            { v: vs.pj > 0 ? `${vs.gf} / ${vs.ga}` : '—', s: vs.pj > 0 ? numS : XS.MUTED_NUM },
            { v: vs.pj > 0 ? diff : '—', s: diffS },
            { v: vs.pj > 0 ? `${(vs.gf / vs.pj).toFixed(1)} - ${(vs.ga / vs.pj).toFixed(1)}` : '—', s: vs.pj > 0 ? numS : XS.MUTED_NUM }
          ]
        });
      });
      addMerged(22, 'Desglose de resultados y goles acumulados jugando en casa frente a visitante.', XS.NOTE_BOX);
    }

    // Eficiencia
    rows.push({ h: 12, cells: Array(5).fill({ v: '', s: XS.SPACER }) });
    const rEffHdr = rows.length + 1;
    pushExcelMerge(merges, 0, rEffHdr, 1, rEffHdr);
    pushExcelMerge(merges, 3, rEffHdr, 4, rEffHdr);
    rows.push({
      h: 26,
      cells: [
        { v: opts.efficiencyTitle, s: secStyle },
        { v: '', s: secStyle },
        { v: 'VALOR', s: XS.TH },
        { v: 'QUÉ MIDE', s: XS.TH },
        { v: '', s: XS.TH }
      ]
    });
    const effList = [
      ['Acierto de pase', opts.efficiency.passPct, 'Porcentaje de pases completados sobre el total de pases'],
      ['Tiros a puerta (%)', opts.efficiency.shotsOnPct, 'Porcentaje de tiros propios que van entre los tres palos'],
      ['Conversión (goles/tiros)', opts.efficiency.conversion, 'Eficacia goleadora sobre el total de tiros realizados'],
      ['Tiros por gol', opts.efficiency.shotsPerGoal, 'Media de tiros necesarios para anotar un gol'],
      ['% de paradas', opts.efficiency.savePct, 'Paradas sobre tiros recibidos a puerta (paradas + goles en contra)'],
      ['Recup. / pérdidas', opts.efficiency.recVsTurn, 'Balance entre balones recuperados y pérdidas cometidas']
    ];
    effList.forEach(([lbl, val, desc], idx) => {
      const z = idx % 2 === 1;
      const lblS = z ? XS.ZEBRA_LEFT : XS.CELL_LEFT;
      const valS = z ? XS.ZEBRA_PLAYER_BOLD : XS.PLAYER_BOLD;
      const descS = z ? XS.ZEBRA_DETAIL : XS.DETAIL;
      const rIdx = rows.length + 1;
      pushExcelMerge(merges, 0, rIdx, 1, rIdx);
      pushExcelMerge(merges, 3, rIdx, 4, rIdx);
      rows.push({
        h: 23,
        cells: [
          { v: lbl, s: lblS },
          { v: '', s: lblS },
          { v: val, s: z ? XS.ZEBRA_NUM : XS.CELL_NUM },
          { v: desc, s: descS },
          { v: '', s: descS }
        ]
      });
      void valS;
    });

    // Destacados
    rows.push({ h: 12, cells: Array(5).fill({ v: '', s: XS.SPACER }) });
    const rLeadHdr = rows.length + 1;
    pushExcelMerge(merges, 0, rLeadHdr, 1, rLeadHdr);
    pushExcelMerge(merges, 2, rLeadHdr, 3, rLeadHdr);
    rows.push({
      h: 26,
      cells: [
        { v: opts.leadersTitle, s: secStyle },
        { v: '', s: secStyle },
        { v: 'JUGADOR(ES)', s: XS.TH },
        { v: '', s: XS.TH },
        { v: 'DATO', s: XS.TH }
      ]
    });
    if (!opts.leaders || opts.leaders.length === 0) {
      addMerged(24, 'Sin datos suficientes registrados todavía.', XS.NOTE_BOX);
    } else {
      opts.leaders.forEach((ld, idx) => {
        const z = idx % 2 === 1;
        const catS = z ? XS.ZEBRA_PLAYER_BOLD : XS.PLAYER_BOLD;
        const plyS = z ? XS.ZEBRA_LEFT : XS.CELL_LEFT;
        const rIdx = rows.length + 1;
        pushExcelMerge(merges, 0, rIdx, 1, rIdx);
        pushExcelMerge(merges, 2, rIdx, 3, rIdx);
        rows.push({
          h: 23,
          cells: [
            { v: ld.title, s: catS },
            { v: '', s: catS },
            { v: ld.players, s: plyS },
            { v: '', s: plyS },
            { v: ld.value, s: XS.EVT_BLUE }
          ]
        });
      });
    }
    if (opts.leadersNote) {
      addMerged(22, opts.leadersNote, XS.NOTE_BOX);
    }

    return buildWorksheetXml(rows, {
      colWidths: [25, 25, 24, 25, 29],
      merges,
      showGridLines: false
    });
  }

  /** Construye la hoja Análisis y Cohesión (Tramos de 5 min con mapa de calor + Quintetos + Parejas). */
  function buildExcelAnalysisSheet(opts) {
    const isSeason = Boolean(opts.isSeason);
    const buckets = opts.buckets || [];
    const totalCols = Math.max(6, 1 + buckets.length);
    const merges = [];
    const rows = [];
    const addMerged = (h, val, style) => {
      rows.push(makeExcelMergedRow(totalCols, h, val, style, merges, rows.length + 1));
    };
    const secStyle = isSeason ? XS.SEASON_SECTION_HDR_LEFT : XS.SECTION_HDR_LEFT;

    addMerged(34, opts.bannerTitle, isSeason ? XS.SEASON_BANNER : XS.BANNER);
    rows.push({ h: 10, cells: Array(totalCols).fill({ v: '', s: XS.SPACER }) });

    // Bloque 1: Tramos de 5 minutos
    addMerged(25, opts.bucketsTitle, secStyle);
    const bucketHdrCells = [{ v: 'Métrica', s: XS.TH }].concat(buckets.map((b) => ({ v: b.label, s: XS.TH })));
    while (bucketHdrCells.length < totalCols) bucketHdrCells.push({ v: '', s: XS.TH });
    rows.push({ h: 26, cells: bucketHdrCells });

    const bucketMetrics = [
      { key: 'gf', label: 'Goles a favor', isRed: false },
      { key: 'ga', label: 'Goles en contra', isRed: true },
      { key: 'shots', label: 'Tiros nuestros', isRed: false },
      { key: 'oppShotsOn', label: 'Tiros rival a puerta', isRed: true },
      { key: 'rec', label: 'Recuperaciones', isRed: false },
      { key: 'foulsC', label: 'Faltas cometidas', isRed: true },
      { key: 'foulsR', label: 'Faltas recibidas', isRed: false }
    ];

    bucketMetrics.forEach((bm, rIdx) => {
      const z = rIdx % 2 === 1;
      const rowMax = Math.max(1, ...buckets.map((b) => b[bm.key]));
      const rCells = [{ v: bm.label, s: z ? XS.ZEBRA_PLAYER_BOLD : XS.PLAYER_BOLD }];
      buckets.forEach((b) => {
        const val = b[bm.key];
        let s = z ? XS.ZEBRA_MUTED_NUM : XS.MUTED_NUM;
        if (val > 0) {
          const ratio = val / rowMax;
          if (ratio >= 0.67) s = bm.isRed ? XS.BUCK_R3 : XS.BUCK_G3;
          else if (ratio >= 0.34) s = bm.isRed ? XS.BUCK_R2 : XS.BUCK_G2;
          else s = bm.isRed ? XS.BUCK_R1 : XS.BUCK_G1;
        }
        rCells.push({ v: val, s });
      });
      while (rCells.length < totalCols) rCells.push({ v: '', s: z ? XS.ZEBRA_NUM : XS.CELL_NUM });
      rows.push({ h: 23, cells: rCells });
    });
    addMerged(24, opts.bucketsNote, XS.NOTE_BOX);

    // Helper para bloques de Quintetos y Parejas alineados sobre el mismo grid
    const appendComboBlock = (title, colLabel, timeLabel, items, note) => {
      rows.push({ h: 12, cells: Array(totalCols).fill({ v: '', s: XS.SPACER }) });
      addMerged(25, title, secStyle);
      const nameSpanEnd = totalCols - 5;
      const rHdr = rows.length + 1;
      pushExcelMerge(merges, 0, rHdr, nameSpanEnd, rHdr);
      const hdrCells = [{ v: colLabel, s: XS.TH }];
      for (let k = 1; k <= nameSpanEnd; k += 1) hdrCells.push({ v: '', s: XS.TH });
      hdrCells.push({ v: timeLabel, s: XS.TH }, { v: 'GF', s: XS.TH }, { v: 'GC', s: XS.TH }, { v: '+/-', s: XS.TH });
      rows.push({ h: 25, cells: hdrCells });

      if (!items || items.length === 0) {
        addMerged(24, 'Sin datos suficientes (se requieren al menos 30 segundos compartidos con alineación o sustituciones registradas).', XS.NOTE_BOX);
      } else {
        items.forEach((it, idx) => {
          const z = idx % 2 === 1;
          const lblS = z ? XS.ZEBRA_LEFT : XS.CELL_LEFT;
          const numS = z ? XS.ZEBRA_NUM : XS.CELL_NUM;
          const pmS = it.pm > 0 ? (z ? XS.ZEBRA_PM_POS : XS.PM_POS) : it.pm < 0 ? (z ? XS.ZEBRA_PM_NEG : XS.PM_NEG) : (z ? XS.ZEBRA_PM_ZERO : XS.PM_ZERO);
          const rIdx = rows.length + 1;
          pushExcelMerge(merges, 0, rIdx, nameSpanEnd, rIdx);
          const cells = [{ v: it.label, s: lblS }];
          for (let k = 1; k <= nameSpanEnd; k += 1) cells.push({ v: '', s: lblS });
          cells.push(
            { v: global.FutsalTimer.formatElapsedClock(it.sec * 1000), s: numS },
            { v: it.gf, s: numS },
            { v: it.ga, s: numS },
            { v: it.pm, s: pmS }
          );
          rows.push({ h: 23, cells });
        });
      }
      addMerged(26, note, XS.NOTE_BOX);
    };

    appendComboBlock(opts.quintetsTitle, 'Quinteto', 'Min', opts.quintets, opts.quintetsNote);
    appendComboBlock(opts.pairsTitle, 'Pareja', 'Min juntos', opts.pairs, opts.pairsNote);

    const colWidths = [24];
    for (let i = 1; i < totalCols; i += 1) {
      colWidths.push(i >= totalCols - 4 ? 11 : 10);
    }
    return buildWorksheetXml(rows, {
      colWidths,
      merges,
      freeze: { xSplit: 1, ySplit: 1, topLeftCell: 'B2' },
      showGridLines: false
    });
  }

  function downloadMatchExcel(match) {
    const data = buildMatchReport(match);
    const { settings, team, possession, excelGoalScorers, rows, timeline, durationMin, resultText, analysis } = data;
    const isAwayXls =
      global.FutsalState && typeof global.FutsalState.isMatchAway === 'function'
        ? global.FutsalState.isMatchAway(match)
        : match.venue === 'away';
    const ourFoulsTot = team.foulsAgainstH1 + team.foulsAgainstH2;
    const oppFoulsTot = team.foulsForH1 + team.foulsForH2;
    const passTot = team.passesOk + team.passesFail;
    const shotTot = team.shotsOn + team.shotsOff;
    const passPct = pctNum(team.passesOk, passTot);
    const shotPct = pctNum(team.shotsOn, shotTot);

    const localName = isAwayXls ? (match.opponentName || 'Rival') : (settings.teamName || 'Nuestro Equipo');
    const awayName = isAwayXls ? (settings.teamName || 'Nuestro Equipo') : (match.opponentName || 'Rival');
    const localScore = isAwayXls ? team.goalsAgainst : team.goalsFor;
    const awayScore = isAwayXls ? team.goalsFor : team.goalsAgainst;
    const localH1 = isAwayXls ? team.goalsAgainstH1 : team.goalsForH1;
    const localH2 = isAwayXls ? team.goalsAgainstH2 : team.goalsForH2;
    const awayH1 = isAwayXls ? team.goalsForH1 : team.goalsAgainstH1;
    const awayH2 = isAwayXls ? team.goalsForH2 : team.goalsAgainstH2;
    const resultBadgeStyle =
      resultText === 'VICTORIA'
        ? XS.EVT_GREEN
        : resultText === 'DERROTA'
        ? XS.EVT_RED
        : resultText === 'PENDIENTE'
        ? XS.CELL_NUM
        : XS.EVT_BLUE;
    const scorersText = excelGoalScorers.length ? excelGoalScorers.join('   |   ') : 'Sin goles anotados';
    const scorersRowHeight = Math.max(26, Math.ceil(scorersText.length / 76) * 16 + 10);
    const notesText = String(match.notes || '').trim();
    const notesHeight = Math.max(26, Math.ceil(notesText.length / 76) * 16 + 10);

    let posBig = 'No registrada';
    let posSub = 'Activa el seguimiento de pases';
    if (possession && possession.totalMs > 0) {
      const leftPos = isAwayXls ? possession.oppPct : possession.usPct;
      const rightPos = isAwayXls ? possession.usPct : possession.oppPct;
      const h1TotPos = (possession.usH1Ms || 0) + (possession.oppH1Ms || 0);
      const h2TotPos = (possession.usH2Ms || 0) + (possession.oppH2Ms || 0);
      const h1Us = h1TotPos > 0 ? Math.round(((possession.usH1Ms || 0) / h1TotPos) * 100) : null;
      const h2Us = h2TotPos > 0 ? Math.round(((possession.usH2Ms || 0) / h2TotPos) * 100) : null;
      const h1Str = h1Us === null ? '—' : isAwayXls ? `${100 - h1Us}-${h1Us}` : `${h1Us}-${100 - h1Us}`;
      const h2Str = h2Us === null ? '—' : isAwayXls ? `${100 - h2Us}-${h2Us}` : `${h2Us}-${100 - h2Us}`;
      posBig = `${leftPos}% - ${rightPos}%`;
      posSub = `1.ª ${h1Str} · 2.ª ${h2Str}`;
    }

    const matchKpis = [
      {
        title: 'PARCIALES Y CÓRNERS',
        big: `1.ª ${localH1}-${awayH1} · 2.ª ${localH2}-${awayH2}`,
        sub: `Córners: ${team.cornersFor} fav / ${team.cornersAgainst} con`
      },
      {
        title: 'POSESIÓN',
        big: posBig,
        sub: posSub
      },
      {
        title: 'PASES (% ACIERTO)',
        big: passTot > 0 ? `${passPct}% (${team.passesOk}/${passTot})` : 'Sin registro',
        sub: `Fallados: ${team.passesFail} · Pérdidas: ${team.turnovers}`
      },
      {
        title: 'TIROS Y EFICACIA',
        big: shotTot > 0 ? `${team.shotsOn}/${shotTot} puerta (${shotPct}%)` : '0 tiros',
        sub: `Conv.: ${analysis.efficiency.conversion} · ${analysis.efficiency.shotsPerGoal} tiros/gol`
      },
      {
        title: 'DEFENSA Y PORTERÍA',
        big: `${team.recoveries} Recuperaciones · ${team.saves} Paradas`,
        bigStyle: XS.KPI_VAL_SM,
        sub: `% par: ${analysis.efficiency.savePct} · ${team.yellow} TA / ${team.red} TR`
      }
    ];

    const orientExcelRow = (label, usVal, oppVal, isBold) =>
      isAwayXls ? [label, oppVal, usVal, isBold] : [label, usVal, oppVal, isBold];
    const compRows = [
      orientExcelRow('Goles totales', team.goalsFor, team.goalsAgainst, true),
      orientExcelRow('Goles 1.ª Parte', team.goalsForH1, team.goalsAgainstH1, false),
      orientExcelRow('Goles 2.ª Parte', team.goalsForH2, team.goalsAgainstH2, false),
      orientExcelRow('Tiros a puerta*', team.shotsOn, team.saves + team.goalsAgainst, false),
      orientExcelRow('Córners', team.cornersFor, team.cornersAgainst, false),
      orientExcelRow('Faltas 1.ª Parte', team.foulsAgainstH1, team.foulsForH1, false),
      orientExcelRow('Faltas 2.ª Parte', team.foulsAgainstH2, team.foulsForH2, false),
      orientExcelRow('Faltas totales', ourFoulsTot, oppFoulsTot, true),
      ...(possession && possession.totalMs > 0
        ? [orientExcelRow('Posesión estimada (%)', `${possession.usPct}%`, `${possession.oppPct}%`, false)]
        : [])
    ];

    // Hoja 1: Resumen
    const sheet1 = buildExcelSummarySheet({
      isSeason: false,
      bannerTitle: 'FUTSAL LIVE · INFORME DE PARTIDO',
      subtitle: `${match.title}  ·  ${formatDisplayDate(match.date)}  ·  ${isAwayXls ? 'Visitante' : 'Local'}  ·  ${durationMin} min/parte`,
      hero: {
        localName,
        awayName,
        localScore,
        awayScore,
        resultText,
        resultStyle: resultBadgeStyle,
        scorersText,
        scorersHeight: scorersRowHeight,
        notesText,
        notesHeight
      },
      kpis: matchKpis,
      comparison: {
        title: 'NOSOTROS VS RIVAL',
        leftLabel: localName,
        rightLabel: awayName,
        rows: compRows,
        footnote: '* Tiros a puerta del rival = paradas de nuestro portero + goles encajados.'
      },
      efficiencyTitle: 'EFICIENCIA',
      efficiency: analysis.efficiency,
      leadersTitle: 'DESTACADOS DEL PARTIDO',
      leaders: analysis.leaders
    });

    // Hoja 2: Análisis y Cohesión
    const sheet2 = buildExcelAnalysisSheet({
      isSeason: false,
      bannerTitle: `ANÁLISIS Y COHESIÓN  ·  ${match.title} (${settings.teamName || 'Nuestro Equipo'} vs ${match.opponentName || 'Rival'})`,
      bucketsTitle: 'TRAMOS DE 5 MINUTOS',
      buckets: analysis.buckets,
      bucketsNote: 'Suma de acciones en tramos de 5 minutos durante el partido (verde: ataque/recuperación; rojo: goles/tiros rivales y faltas).',
      quintetsTitle: 'QUINTETOS MÁS UTILIZADOS',
      quintets: analysis.quintets,
      quintetsNote: 'Combinaciones de 5 jugadores que más tiempo han coincidido en pista (mín. 30 s). Min: tiempo juntos · GF/GC: goles a favor y en contra · +/-: balance.',
      pairsTitle: 'PAREJAS DE CAMPO',
      pairs: analysis.pairs,
      pairsNote: 'Parejas de jugadores de pista (sin portero) que más tiempo han compartido juntas (mín. 30 s). Min juntos: tiempo compartido · GF/GC y +/-: goles con ambos en pista.'
    });

    // Hoja 3: Jugadores
    const sheet3 = buildExcelPlayerSheet(
      `ESTADÍSTICAS POR JUGADOR  ·  ${match.title} vs ${match.opponentName || 'Rival'}`,
      rows,
      team,
      { isSeason: false }
    );

    // Hoja 4: Cronología
    const tlMerges = ['A1:E1'];
    const tlRows = [
      { h: 34, cells: [{ v: `CRONOLOGÍA DEL PARTIDO  ·  ${match.title}  (${settings.teamName || 'Nuestro Equipo'} vs ${match.opponentName || 'Rival'})`, s: XS.BANNER }, ...Array(4).fill({ v: '', s: XS.BANNER })] },
      { h: 28, cells: ['Parte / Minuto', 'Evento', 'Protagonista', 'Asist. / Sale', 'Detalle'].map((h) => ({ v: h, s: XS.TH })) }
    ];

    if (timeline.length === 0) {
      tlMerges.push('A3:E3');
      tlRows.push({ h: 26, cells: [{ v: 'No hay eventos registrados en la cronología de este partido.', s: XS.CELL_LEFT }, ...Array(4).fill({ v: '', s: XS.CELL_LEFT })] });
    } else {
      let currentHalf = 0;
      let rowStripe = 0;
      timeline.forEach((ev) => {
        if (ev.halfNum !== currentHalf) {
          currentHalf = ev.halfNum;
          const rNum = tlRows.length + 1;
          tlMerges.push(`A${rNum}:E${rNum}`);
          tlRows.push({
            h: 24,
            cells: [{ v: currentHalf === 2 ? '2.ª PARTE' : '1.ª PARTE', s: XS.HALF_SEP }, ...Array(4).fill({ v: '', s: XS.HALF_SEP })]
          });
          rowStripe = 0;
        }
        const z = rowStripe % 2 === 1;
        rowStripe += 1;
        const cCenter = z ? XS.ZEBRA_NUM : XS.CELL_NUM;
        const cText = z ? XS.ZEBRA_LEFT : XS.CELL_LEFT;
        const cDetail = z ? XS.ZEBRA_DETAIL : XS.DETAIL;
        let evtStyle = cCenter;
        if (ev.type === 'goal') evtStyle = XS.EVT_GREEN;
        else if (ev.type === 'goal_conceded' || ev.type === 'card_red') evtStyle = XS.EVT_RED;
        else if (ev.type === 'card_yellow' || ev.type === 'timeout') evtStyle = XS.EVT_AMBER;
        else if (
          ev.type === 'shot_on' ||
          ev.type === 'dribble_ok' ||
          ev.type === 'recovery' ||
          ev.type === 'save' ||
          ev.type === 'corner_for' ||
          ev.type === 'foul_for'
        ) {
          evtStyle = XS.EVT_BLUE;
        } else if (ev.type === 'sub') {
          evtStyle = XS.EVT_SLATE;
        }

        tlRows.push({
          h: 24,
          cells: [
            { v: ev.minute, s: cCenter },
            { v: stripHashFromNumber(ev.label), s: evtStyle },
            { v: ev.excelPlayer, s: cText },
            { v: ev.excelOther || '—', s: ev.excelOther ? cText : cCenter },
            { v: stripHashFromNumber(ev.excelDetail) || '—', s: ev.excelDetail && ev.excelDetail !== '—' ? cDetail : cCenter }
          ]
        });
      });
    }

    const sheet4 = buildWorksheetXml(tlRows, {
      colWidths: [15, 24, 22, 22, 30],
      merges: tlMerges,
      freeze: { xSplit: 0, ySplit: 2, topLeftCell: 'A3' },
      showGridLines: false
    });

    const xlsxBytes = buildXlsxBytes([
      { name: 'Resumen', xml: sheet1 },
      { name: 'Análisis y Cohesión', xml: sheet2 },
      { name: 'Jugadores', xml: sheet3 },
      { name: 'Cronología', xml: sheet4 }
    ]);

    const filename = `partido_${match.title}_${match.opponentName}.xlsx`;
    triggerBinaryDownload(
      xlsxBytes,
      filename,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
  }

  function triggerBinaryDownload(bytes, filename, mimeType) {
    const safeName = String(filename || 'partido')
      .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
      .replace(/\s+/g, '_');
    const blob = new Blob([bytes], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = safeName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 15000);
  }

  function getReportModalIconSvg(kind) {
    const attrs = 'viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
    if (kind === 'header') {
      return `<svg ${attrs}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`;
    }
    if (kind === 'pdf') {
      return `<svg ${attrs}><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg>`;
    }
    if (kind === 'excel') {
      return `<svg ${attrs}><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="3" y1="15" x2="21" y2="15"/><line x1="9" y1="3" x2="9" y2="21"/><line x1="15" y1="9" x2="15" y2="21"/></svg>`;
    }
    if (kind === 'arrow') {
      return `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`;
    }
    if (kind === 'close') {
      return `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`;
    }
    return '';
  }

  function showExportFormatModal(opts) {
    const { openModal, closeModal, showToast } = global.FutsalUIKit;

    openModal(`
      <div class="report-export-modal">
        <div class="report-modal-head">
          <div class="report-modal-title-wrap">
            <span class="report-modal-icon">${getReportModalIconSvg('header')}</span>
            <div>
              <h3 class="modal-title" style="margin:0;">${opts.title}</h3>
              <div class="report-modal-kicker">${opts.subtitle}</div>
            </div>
          </div>
          <button type="button" class="report-modal-close" id="btn-report-close-x" aria-label="Cerrar">${getReportModalIconSvg('close')}</button>
        </div>

        <div class="report-modal-context">
          ${opts.contextHtml}
        </div>

        ${opts.pdfOptionsHtml || ''}

        <div class="report-format-list">
          <button type="button" class="report-format-card is-pdf" id="btn-report-dl-pdf">
            <span class="report-format-badge is-pdf">${getReportModalIconSvg('pdf')}</span>
            <span class="report-format-info">
              <span class="report-format-title">Informe en PDF <span class="report-ext-pill is-pdf">.pdf</span></span>
              <span class="report-format-sub">${opts.pdfDesc}</span>
            </span>
            <span class="report-format-arrow">${getReportModalIconSvg('arrow')}</span>
          </button>

          <button type="button" class="report-format-card is-excel" id="btn-report-dl-excel">
            <span class="report-format-badge is-excel">${getReportModalIconSvg('excel')}</span>
            <span class="report-format-info">
              <span class="report-format-title">Libro en Excel <span class="report-ext-pill is-excel">.xlsx</span></span>
              <span class="report-format-sub">${opts.excelDesc}</span>
            </span>
            <span class="report-format-arrow">${getReportModalIconSvg('arrow')}</span>
          </button>
        </div>

        <div class="report-modal-foot">
          <button type="button" class="btn btn-sm report-cancel-btn" id="btn-report-cancel">Cerrar</button>
        </div>
      </div>
    `);

    const closeX = document.getElementById('btn-report-close-x');
    const cancelBtn = document.getElementById('btn-report-cancel');
    const pdfBtn = document.getElementById('btn-report-dl-pdf');
    const excelBtn = document.getElementById('btn-report-dl-excel');

    if (closeX) closeX.addEventListener('click', closeModal);
    if (cancelBtn) cancelBtn.addEventListener('click', closeModal);
    if (pdfBtn) {
      pdfBtn.addEventListener('click', () => {
        try {
          opts.onPdf();
          closeModal();
          showToast(opts.pdfToast);
        } catch (err) {
          console.error('[Report] Error exportando PDF:', err);
          showToast('No se pudo generar el informe PDF', 'error');
        }
      });
    }
    if (excelBtn) {
      excelBtn.addEventListener('click', () => {
        try {
          opts.onExcel();
          closeModal();
          showToast(opts.excelToast);
        } catch (err) {
          console.error('[Report] Error exportando Excel:', err);
          showToast('No se pudo generar el archivo Excel', 'error');
        }
      });
    }
  }

  function openDownloadModal(match) {
    if (!match) return;
    const { escapeHtml, renderKitSVG } = global.FutsalUIKit;
    const settings = (global.FutsalState && global.FutsalState.state && global.FutsalState.state.settings) || {};
    const teamName = settings.teamName || 'Nuestro Equipo';
    const isAwayModal =
      global.FutsalState && typeof global.FutsalState.isMatchAway === 'function'
        ? global.FutsalState.isMatchAway(match)
        : match.venue === 'away';
    const gf = (match.liveState && match.liveState.teamScore) || 0;
    const ga = (match.liveState && match.liveState.opponentScore) || 0;
    const leftSide = isAwayModal
      ? { name: match.opponentName || 'Rival', shirt: match.opponentColor, shorts: match.opponentShortsColor || '#111827', score: ga, isClub: false }
      : { name: teamName, shirt: settings.shirtColor, shorts: settings.shortsColor, score: gf, isClub: true };
    const rightSide = isAwayModal
      ? { name: teamName, shirt: settings.shirtColor, shorts: settings.shortsColor, score: gf, isClub: true }
      : { name: match.opponentName || 'Rival', shirt: match.opponentColor, shorts: match.opponentShortsColor || '#111827', score: ga, isClub: false };

    const kitFn = typeof renderKitSVG === 'function' ? renderKitSVG : () => '';
    const resText = match.status === 'pre' ? 'Pendiente' : gf > ga ? 'Victoria' : gf < ga ? 'Derrota' : 'Empate';
    const resCls = match.status === 'pre' ? 'is-draw' : gf > ga ? 'is-win' : gf < ga ? 'is-loss' : 'is-draw';

    showExportFormatModal({
      title: 'Descargar informe',
      subtitle: `${escapeHtml(match.title)} · ${isAwayModal ? 'Visitante' : 'Local'} · ${formatDisplayDate(match.date)}`,
      contextHtml: `
        <div class="report-matchup-row">
          <span class="report-team-side">
            <span class="report-kit-chip ${leftSide.isClub ? 'is-club-kit' : ''}">${kitFn(leftSide.shirt, leftSide.shorts, 'kit-svg-sm')}</span>
            <span class="report-team-name ${leftSide.isClub ? 'is-club-name' : ''}">${escapeHtml(leftSide.name)}</span>
          </span>
          <span class="report-score-center">
            <strong class="report-score-pill">${leftSide.score} : ${rightSide.score}</strong>
            <span class="report-res-tag ${resCls}">${resText}</span>
          </span>
          <span class="report-team-side is-right">
            <span class="report-team-name ${rightSide.isClub ? 'is-club-name' : ''}">${escapeHtml(rightSide.name)}</span>
            <span class="report-kit-chip ${rightSide.isClub ? 'is-club-kit' : ''}">${kitFn(rightSide.shirt, rightSide.shorts, 'kit-svg-sm')}</span>
          </span>
        </div>
      `,
      pdfOptionsHtml: `
        <div class="report-pdf-options">
          <span class="report-pdf-options-label">Acta en el PDF</span>
          <div class="report-seg" role="radiogroup" aria-label="Tipo de acta">
            <label class="report-seg-opt"><input type="radio" name="report-acta-mode" value="full" checked><span>Completa</span></label>
            <label class="report-seg-opt"><input type="radio" name="report-acta-mode" value="summary"><span>Resumida</span></label>
          </div>
          <span class="report-pdf-options-hint">Resumida: goles, tarjetas, cambios, faltas y tiempos muertos</span>
        </div>
      `,
      pdfDesc: 'A4 con estadísticas, análisis, rotaciones y acta',
      excelDesc: 'Libro editable con 4 hojas: Resumen, Análisis y Cohesión, Jugadores y Cronología',
      pdfToast: 'Informe PDF descargado',
      excelToast: 'Informe Excel (.xlsx) descargado',
      onPdf: () => {
        const sel = document.querySelector('input[name="report-acta-mode"]:checked');
        downloadMatchPDF(match, { actaMode: sel ? sel.value : 'full' });
      },
      onExcel: () => downloadMatchExcel(match)
    });
  }

  function computeSeasonRecord(matches) {
    let played = 0;
    let wins = 0;
    let draws = 0;
    let losses = 0;
    (matches || []).forEach((m) => {
      if (!isPlayedMatchReport(m)) return;
      const live = m.liveState || {};
      played += 1;
      const gf = live.teamScore || 0;
      const ga = live.opponentScore || 0;
      if (gf > ga) wins += 1;
      else if (gf < ga) losses += 1;
      else draws += 1;
    });
    if (global.FutsalState && typeof global.FutsalState.getSeasonBaseline === 'function') {
      const bt = global.FutsalState.getSeasonBaseline().team || {};
      const bw = Number(bt.wins) || 0;
      const bd = Number(bt.draws) || 0;
      const bl = Number(bt.losses) || 0;
      wins += bw;
      draws += bd;
      losses += bl;
      played += bw + bd + bl;
    }
    return { played, wins, draws, losses };
  }

  function downloadSeasonPDF(dataset, matches) {
    const settings = (global.FutsalState && global.FutsalState.state && global.FutsalState.state.settings) || {};
    const teamName = settings.teamName || 'Nuestro Equipo';
    const { team, rows } = dataset;
    const analysis = buildSeasonAnalysis(dataset, matches, settings);
    const { record, venueSplit, buckets, quintets, pairs, efficiency, leaders } = analysis;
    const pdf = createPdfPageBuilder();
    const M = 32;
    const CW = pdf.W - M * 2;

    const {
      DARK, MUTED, MUTED_NUM, WHITE, GREEN, GREEN_BG, RED, RED_BG, BLUE,
      GOLD_TEXT, GOLD_BOX, GOLD_BORDER, BORDER, ZEBRA, OPP_SLATE, OPP_BAR_NEUTRAL
    } = PDF_PALETTE;

    const usHex = pickAccentHex(settings.shirtColor, settings.shortsColor);
    const usRgb = hexToPdfRgb(usHex);
    const isAwayFn =
      global.FutsalState && typeof global.FutsalState.isMatchAway === 'function'
        ? global.FutsalState.isMatchAway
        : (m) => m && m.venue === 'away';

    const drawSeasonPageHeader = (titleText, rightMetaText) => {
      pdf.rect(0, 0, pdf.W, 44, DARK);
      pdf.line(0, 44, pdf.W, 44, GOLD_BORDER, 1.2);
      pdf.text(titleText, M, 27, 12, true, GOLD_TEXT, 'left', CW - 190);
      if (rightMetaText) {
        pdf.text(rightMetaText, pdf.W - M, 27, 9, false, '0.80 0.84 0.90', 'right');
      }
      return 56;
    };

    const passTot = team.passesOk + team.passesFail;
    const shotTot = team.shotsOn + team.shotsOff;
    const passPct = pctNum(team.passesOk, passTot);
    const shotPct = pctNum(team.shotsOn, shotTot);
    const goalDiff = team.goalsFor - team.goalsAgainst;
    const totTa = rows.reduce((a, r) => a + r.yellow, 0);
    const totTr = rows.reduce((a, r) => a + r.red, 0);

    // =====================================================================
    // PÁGINA 1: RESUMEN GENERAL Y RENDIMIENTO POR JUGADOR
    // =====================================================================
    pdf.newPage();

    // Cabecera superior con identidad del club en dorado mate
    pdf.rect(0, 0, pdf.W, 64, DARK);
    pdf.line(0, 64, pdf.W, 64, GOLD_BORDER, 1.4);

    // Cuadrado de equipación en dorado mate oscuro
    pdf.rect(M, 13, 38, 38, GOLD_BOX, GOLD_BORDER, 1.0);
    pdf.drawKit(M + 19, 32, settings.shirtColor, settings.shortsColor);

    const hasBaseline =
      global.FutsalState && typeof global.FutsalState.hasSeasonBaseline === 'function'
        ? global.FutsalState.hasSeasonBaseline()
        : false;
    pdf.text('FUTSAL LIVE · INFORME DE TEMPORADA', M + 48, 22, 8.2, true, '0.66 0.72 0.80');
    pdf.text(teamName, M + 48, 39, 14, true, GOLD_TEXT, 'left', 420);
    pdf.text(
      `${record.played} ${record.played === 1 ? 'partido disputado' : 'partidos disputados'}${hasBaseline ? ' (incluye datos previos)' : ''}  ·  Generado ${formatDisplayDate(new Date().toISOString().slice(0, 10))}`,
      M + 48,
      54,
      8.5,
      false,
      '0.80 0.84 0.90'
    );

    // Mini pastillas de balance V - E - D arriba derecha
    const badgeW = 52;
    const badgeGap = 6;
    const bx0 = pdf.W - M - (badgeW * 3 + badgeGap * 2);
    const pills = [
      { label: `${record.wins} V`, bg: '0.09 0.26 0.16', border: '0.20 0.56 0.34', fg: '0.49 0.91 0.62' },
      { label: `${record.draws} E`, bg: '0.15 0.19 0.28', border: '0.35 0.42 0.54', fg: '0.84 0.88 0.94' },
      { label: `${record.losses} D`, bg: '0.29 0.10 0.12', border: '0.62 0.24 0.26', fg: '0.98 0.56 0.56' }
    ];
    pills.forEach((pl, idx) => {
      const px = bx0 + idx * (badgeW + badgeGap);
      pdf.rect(px, 18, badgeW, 28, pl.bg, pl.border, 0.8);
      pdf.text(pl.label, px + badgeW / 2, 36, 10.5, true, pl.fg, 'center');
    });

    // 5 Tarjetas KPI centradas de temporada
    const seasonPoss = team.possession && team.possession.totalMs > 0 ? team.possession : null;
    const seasonUsPosPct = seasonPoss ? pctNum(seasonPoss.usMs, seasonPoss.totalMs) : 0;
    const seasonOppPosPct = seasonPoss ? 100 - seasonUsPosPct : 0;
    let posBig = 'No registrada';
    let posSub = 'Activa el seguimiento de pases';
    let posBar = null;
    if (seasonPoss) {
      const h1TotPos = (seasonPoss.usH1Ms || 0) + (seasonPoss.oppH1Ms || 0);
      const h2TotPos = (seasonPoss.usH2Ms || 0) + (seasonPoss.oppH2Ms || 0);
      const h1Us = h1TotPos > 0 ? Math.round(((seasonPoss.usH1Ms || 0) / h1TotPos) * 100) : null;
      const h2Us = h2TotPos > 0 ? Math.round(((seasonPoss.usH2Ms || 0) / h2TotPos) * 100) : null;
      const h1Str = h1Us === null ? '—' : `${h1Us}-${100 - h1Us}`;
      const h2Str = h2Us === null ? '—' : `${h2Us}-${100 - h2Us}`;
      posBig = `${seasonUsPosPct}% - ${seasonOppPosPct}%`;
      posSub = `1.ª ${h1Str} · 2.ª ${h2Str}`;
      posBar = { leftPct: seasonUsPosPct, rightPct: seasonOppPosPct };
    }

    const gfAvg = record.played > 0 ? (team.goalsFor / record.played).toFixed(1) : '0.0';
    const gaAvg = record.played > 0 ? (team.goalsAgainst / record.played).toFixed(1) : '0.0';

    const kpis = [
      {
        title: 'GOLES (FAVOR / CONTRA)',
        big: `${team.goalsFor} / ${team.goalsAgainst} (${goalDiff > 0 ? '+' + goalDiff : goalDiff})`,
        sub: `${gfAvg}-${gaAvg}/part · 1.ª ${team.goalsForH1}-${team.goalsAgainstH1} · 2.ª ${team.goalsForH2}-${team.goalsAgainstH2}`
      },
      {
        title: 'POSESIÓN MEDIA',
        big: posBig,
        sub: posSub,
        posBar
      },
      {
        title: 'PASES (% ACIERTO)',
        big: passTot > 0 ? `${passPct}% (${team.passesOk}/${passTot})` : 'Sin registro',
        sub: `Fallados: ${team.passesFail} · Pérdidas: ${team.turnovers}`
      },
      {
        title: 'TIROS Y EFICACIA',
        big: shotTot > 0 ? `${team.shotsOn}/${shotTot} puerta (${shotPct}%)` : '0 tiros',
        sub: `Conv.: ${efficiency.conversion} · ${efficiency.shotsPerGoal} tiros/gol`
      },
      {
        title: 'DEFENSA Y PORTERÍA',
        big: `${team.recoveries} Recuperaciones · ${team.saves} Paradas`,
        bigSize: 8.2,
        sub: `% par: ${efficiency.savePct} · ${totTa} TA / ${totTr} TR`
      }
    ];

    renderPdfKpiStrip(pdf, M, CW, 74, kpis, usRgb, OPP_BAR_NEUTRAL);

    // Tabla Rendimiento por Jugador + Total Equipo + Glosario completo
    renderPdfPlayerTableSection(pdf, M, CW, 140, {
      sectionTitle: 'RENDIMIENTO POR JUGADOR (ACUMULADO DE TEMPORADA)',
      rows,
      team,
      mode: 'season',
      playedCount: record.played,
      glossaryLead: '+/- : Balance de goles con el jugador en pista (goles marcados menos encajados mientras está en juego).'
    });

    // =====================================================================
    // PÁGINA 2: ANÁLISIS GLOBAL DE TEMPORADA
    // =====================================================================
    pdf.newPage();
    let y = drawSeasonPageHeader(
      `ANÁLISIS DE TEMPORADA · ${teamName}`,
      `${record.played} ${record.played === 1 ? 'partido' : 'partidos'} · ${record.wins}V ${record.draws}E ${record.losses}D`
    );

    const leftColX = M;
    const leftColW = 380;
    const rightColX = M + 398;
    const rightColW = CW - 398;

    const efGaSeason = typeof team.liveGoalsAgainst === 'number' ? team.liveGoalsAgainst : team.goalsAgainst;
    const compRows = [
      { label: 'Goles', l: team.goalsFor, r: team.goalsAgainst, fmt: (v) => String(v) },
      { label: 'Tiros a puerta*', l: team.shotsOn, r: team.saves + efGaSeason, fmt: (v) => String(v) },
      { label: 'Córners', l: team.cornersFor, r: team.cornersAgainst, fmt: (v) => String(v) },
      {
        label: 'Faltas cometidas',
        l: team.foulsAgainstH1 + team.foulsAgainstH2,
        r: team.foulsForH1 + team.foulsForH2,
        fmt: (v) => String(v)
      }
    ];
    if (seasonPoss) {
      compRows.push({ label: 'Posesión media (%)', l: seasonUsPosPct, r: seasonOppPosPct, fmt: (v) => `${v}%` });
    }

    let ly = renderPdfComparisonBlock(pdf, leftColX, leftColW, y, {
      title: 'NOSOTROS VS RIVALES (ACUMULADO)',
      leftName: teamName,
      rightName: 'Rivales',
      leftColor: usRgb,
      rightColor: OPP_SLATE,
      rows: compRows,
      footnote: '* Tiros a puerta de los rivales = paradas de nuestros porteros + goles encajados en partidos registrados en la app.'
    });

    // Tabla Local vs Visitante debajo de Nosotros vs Rivales
    ly += 10;
    pdf.text('LOCAL VS VISITANTE', leftColX, ly + 8, 9.5, true, DARK);
    ly += 14;

    const vCols = [
      { key: 'label', label: 'Condición', w: 66, align: 'left' },
      { key: 'pj', label: 'PJ', w: 34, align: 'center' },
      { key: 'ved', label: 'V-E-D', w: 66, align: 'center' },
      { key: 'gf', label: 'GF', w: 40, align: 'center' },
      { key: 'ga', label: 'GC', w: 40, align: 'center' },
      { key: 'diff', label: 'Dif.', w: 46, align: 'center' },
      { key: 'avg', label: 'GF/GC part.', w: 88, align: 'center' }
    ];
    pdf.rect(leftColX, ly, leftColW, 15, DARK);
    let vx = leftColX;
    vCols.forEach((vc) => {
      const tx = vc.align === 'center' ? vx + vc.w / 2 : vx + 5;
      pdf.text(vc.label, tx, ly + 10.5, 7.2, true, WHITE, vc.align);
      vx += vc.w;
    });
    ly += 15;

    venueSplit.forEach((vs, idx) => {
      pdf.rect(leftColX, ly, leftColW, 16, idx % 2 === 1 ? ZEBRA : WHITE, BORDER, 0.4);
      const diff = vs.gf - vs.ga;
      const diffStr = vs.pj > 0 ? (diff > 0 ? `+${diff}` : String(diff)) : '—';
      const avgStr = vs.pj > 0 ? `${(vs.gf / vs.pj).toFixed(1)} - ${(vs.ga / vs.pj).toFixed(1)}` : '—';
      const rowMap = {
        label: vs.label,
        pj: vs.pj,
        ved: `${vs.w}-${vs.d}-${vs.l}`,
        gf: vs.gf,
        ga: vs.ga,
        diff: diffStr,
        avg: avgStr
      };
      let rvx = leftColX;
      vCols.forEach((vc) => {
        const val = rowMap[vc.key];
        let fg = DARK;
        if (vs.pj === 0 && vc.key !== 'label') fg = MUTED_NUM;
        else if (vc.key === 'diff') fg = diff > 0 ? GREEN : diff < 0 ? RED : DARK;
        const tx = vc.align === 'center' ? rvx + vc.w / 2 : rvx + 5;
        pdf.text(String(val), tx, ly + 11, 7.4, vc.key === 'label' || vc.key === 'diff', fg, vc.align, vc.w - 6);
        rvx += vc.w;
      });
      ly += 16;
    });
    pdf.text(
      'Desglose de resultados y goles acumulados jugando en casa frente a visitante.',
      leftColX,
      ly + 10,
      6.8,
      false,
      MUTED,
      'left',
      leftColW
    );
    ly += 14;

    // Columna derecha: Eficiencia Global + Destacados de Temporada
    let ry = renderPdfEfficiencyGrid(
      pdf,
      rightColX,
      rightColW,
      y,
      'EFICIENCIA GLOBAL',
      efficiency,
      'Conversión: goles / tiros totales · % paradas: paradas / tiros recibidos a puerta.'
    );
    ry += 4;
    ry = renderPdfLeadersTable(
      pdf,
      rightColX,
      rightColW,
      ry,
      'DESTACADOS DE TEMPORADA',
      leaders,
      'Totales acumulados de temporada; entre paréntesis aparece la media por partido jugado (/PJ).'
    );

    // Tramos de 5 minutos acumulado debajo de ambas columnas
    renderPdfBucketsTable(
      pdf,
      M,
      CW,
      Math.max(ly, ry) + 14,
      'TRAMOS DE 5 MINUTOS · ACUMULADO DE TEMPORADA',
      buckets,
      'Suma de acciones en tramos de 5 minutos a lo largo de la temporada (verde: ataque/recuperación; rojo: goles/tiros rivales y faltas).'
    );

    // =====================================================================
    // PÁGINA 3: QUINTETOS, PAREJAS E HISTORIAL DE PARTIDOS
    // =====================================================================
    pdf.newPage();
    y = drawSeasonPageHeader(
      `COHESIÓN E HISTORIAL · ${teamName}`,
      `${record.played} ${record.played === 1 ? 'partido disputado' : 'partidos disputados'}`
    );

    y = renderPdfComboTables(
      pdf,
      M,
      CW,
      y,
      {
        title: 'QUINTETOS MÁS UTILIZADOS (TEMPORADA)',
        items: quintets,
        note: 'Combinaciones de 5 jugadores que más tiempo han coincidido en pista a lo largo de los partidos disputados con registro (mín. 30 s). Min: tiempo juntos · GF/GC: goles a favor y en contra · +/-: balance.'
      },
      {
        title: 'PAREJAS DE CAMPO (TEMPORADA)',
        items: pairs,
        note: 'Parejas de jugadores de pista (sin portero) que más tiempo han compartido juntas en todos los partidos con registro de tiempo (mín. 30 s). Min juntos: tiempo compartido · GF/GC y +/-: goles con ambos en pista.'
      }
    );

    // Historial de partidos (debajo si cabe cómodo, si no en Página 4)
    const matchList = sortMatchesChronologicalReport(matches || []);
    const matchRowH = 15;
    const neededMatchBlockH = 14 + 16 + Math.max(1, matchList.length) * matchRowH + 16;
    if (y + 16 + neededMatchBlockH <= pdf.H - 28) {
      y += 16;
    } else {
      pdf.newPage();
      y = drawSeasonPageHeader(`HISTORIAL DE PARTIDOS · ${teamName}`, `Partidos registrados: ${matchList.length}`);
    }

    pdf.text('HISTORIAL DE PARTIDOS', M, y + 6, 9.5, true, DARK);
    y += 12;

    const mCols = [
      { key: 'title', label: 'Jornada', w: 120, align: 'left' },
      { key: 'date', label: 'Fecha', w: 74, align: 'center' },
      { key: 'venue', label: 'Condición', w: 74, align: 'center' },
      { key: 'opp', label: 'Rival', w: CW - 510, align: 'left' },
      { key: 'status', label: 'Estado', w: 76, align: 'center' },
      { key: 'gf', label: 'GF', w: 42, align: 'center' },
      { key: 'gc', label: 'GC', w: 42, align: 'center' },
      { key: 'res', label: 'Resultado', w: 82, align: 'center' }
    ];

    const drawMatchHeader = (topY) => {
      pdf.rect(M, topY, CW, 16, DARK);
      let cx = M;
      mCols.forEach((col) => {
        const tx = col.align === 'center' ? cx + col.w / 2 : cx + 5;
        pdf.text(col.label, tx, topY + 11, 7.5, true, WHITE, col.align);
        cx += col.w;
      });
      return topY + 16;
    };

    y = drawMatchHeader(y);

    if (matchList.length === 0) {
      pdf.rect(M, y, CW, 20, WHITE, BORDER, 0.4);
      pdf.text('No hay partidos registrados todavía.', M + 8, y + 13, 8, false, MUTED);
      y += 20;
    } else {
      matchList.forEach((m, idx) => {
        if (y + matchRowH > pdf.H - 28) {
          pdf.newPage();
          y = drawSeasonPageHeader(`HISTORIAL DE PARTIDOS · ${teamName}`, `Partidos registrados: ${matchList.length}`);
          y = drawMatchHeader(y);
        }
        const live = m.liveState || {};
        const gf = live.teamScore || 0;
        const ga = live.opponentScore || 0;
        const isFin = m.status === 'finished';
        const isLive = m.status !== 'finished' && m.status !== 'pre';
        const resLabel = !isFin ? '—' : gf > ga ? 'Victoria' : gf < ga ? 'Derrota' : 'Empate';
        const rowBg = !isFin
          ? idx % 2 === 1
            ? ZEBRA
            : WHITE
          : gf > ga
          ? GREEN_BG
          : gf < ga
          ? RED_BG
          : idx % 2 === 1
          ? ZEBRA
          : WHITE;
        const resColor = !isFin ? MUTED_NUM : gf > ga ? GREEN : gf < ga ? RED : BLUE;

        pdf.rect(M, y, CW, matchRowH, rowBg, BORDER, 0.4);
        const rowVals = {
          title: m.title,
          date: formatDisplayDate(m.date),
          venue: isAwayFn(m) ? 'Visitante' : 'Local',
          opp: m.opponentName || 'Rival',
          status: isFin ? 'Finalizado' : m.status === 'pre' ? 'Pendiente' : 'En curso',
          gf: m.status === 'pre' ? '—' : gf,
          gc: m.status === 'pre' ? '—' : ga,
          res: resLabel
        };
        let cx = M;
        mCols.forEach((col) => {
          const val = rowVals[col.key];
          let fg = DARK;
          if (col.key === 'res') fg = resColor;
          else if (col.key === 'status' && isLive) fg = BLUE;
          else if (val === '—') fg = MUTED_NUM;
          const tx = col.align === 'center' ? cx + col.w / 2 : cx + 5;
          pdf.text(String(val), tx, y + 10.5, 7.5, col.key === 'title' || col.key === 'res', fg, col.align, col.w - 6);
          cx += col.w;
        });
        y += matchRowH;
      });
    }

    if (y + 16 > pdf.H - 24) {
      pdf.newPage();
      y = drawSeasonPageHeader(`HISTORIAL DE PARTIDOS · ${teamName}`, `Partidos registrados: ${matchList.length}`);
    }
    const winPct = record.played > 0 ? pctNum(record.wins, record.played) : 0;
    const diffStr = goalDiff > 0 ? `+${goalDiff}` : String(goalDiff);
    const historyNote =
      record.played > 0
        ? `Resumen global (${record.played} PJ): ${winPct}% victorias · Media ${gfAvg} GF/partido · ${gaAvg} GC/partido · Diferencia total ${diffStr}.`
        : 'Resumen global: sin partidos disputados todavía.';
    pdf.text(historyNote, M, y + 10, 6.8, false, MUTED, 'left', CW);

    // Numeración de pie de página en todas las páginas
    const totalPages = pdf.pages.length;
    for (let i = 0; i < totalPages; i += 1) {
      const pageNumText = `Futsal Live · ${teamName} · Temporada · Página ${i + 1} de ${totalPages}`;
      const bytesFoot = encodePdfText(pageNumText);
      const yFoot = (pdf.H - (pdf.H - 14)).toFixed(2);
      pdf.pages[i].push({
        rawPrefix: `BT /F1 7.5 Tf 0.45 0.50 0.58 rg 1 0 0 1 ${M.toFixed(2)} ${yFoot} Tm (`,
        textBytes: bytesFoot,
        rawSuffix: ') Tj ET'
      });
    }

    const bytes = pdf.buildPdfBytes();
    const safeTeam = (settings.teamName || 'equipo').replace(/\s+/g, '_');
    triggerBinaryDownload(bytes, `temporada_${safeTeam}_${new Date().toISOString().slice(0, 10)}.pdf`, 'application/pdf');
  }

  function downloadSeasonExcel(dataset, matches) {
    const settings = (global.FutsalState && global.FutsalState.state && global.FutsalState.state.settings) || {};
    const teamName = settings.teamName || 'Nuestro Equipo';
    const { team, rows } = dataset;
    const analysis = buildSeasonAnalysis(dataset, matches, settings);
    const { record, venueSplit, buckets, quintets, pairs, efficiency, leaders } = analysis;
    const isAwayFn =
      global.FutsalState && typeof global.FutsalState.isMatchAway === 'function'
        ? global.FutsalState.isMatchAway
        : (m) => m && m.venue === 'away';

    const passTot = team.passesOk + team.passesFail;
    const shotTot = team.shotsOn + team.shotsOff;
    const passPct = pctNum(team.passesOk, passTot);
    const shotPct = pctNum(team.shotsOn, shotTot);
    const goalDiff = team.goalsFor - team.goalsAgainst;
    const totTa = rows.reduce((a, r) => a + r.yellow, 0);
    const totTr = rows.reduce((a, r) => a + r.red, 0);

    const seasonPoss = team.possession && team.possession.totalMs > 0 ? team.possession : null;
    const seasonUsPosPct = seasonPoss ? pctNum(seasonPoss.usMs, seasonPoss.totalMs) : 0;
    const seasonOppPosPct = seasonPoss ? 100 - seasonUsPosPct : 0;
    let posBig = 'No registrada';
    let posSub = 'Activa el seguimiento de pases';
    if (seasonPoss) {
      const h1TotPos = (seasonPoss.usH1Ms || 0) + (seasonPoss.oppH1Ms || 0);
      const h2TotPos = (seasonPoss.usH2Ms || 0) + (seasonPoss.oppH2Ms || 0);
      const h1Us = h1TotPos > 0 ? Math.round(((seasonPoss.usH1Ms || 0) / h1TotPos) * 100) : null;
      const h2Us = h2TotPos > 0 ? Math.round(((seasonPoss.usH2Ms || 0) / h2TotPos) * 100) : null;
      const h1Str = h1Us === null ? '—' : `${h1Us}-${100 - h1Us}`;
      const h2Str = h2Us === null ? '—' : `${h2Us}-${100 - h2Us}`;
      posBig = `${seasonUsPosPct}% - ${seasonOppPosPct}%`;
      posSub = `1.ª ${h1Str} · 2.ª ${h2Str}`;
    }

    const hasBaseline =
      global.FutsalState && typeof global.FutsalState.hasSeasonBaseline === 'function'
        ? global.FutsalState.hasSeasonBaseline()
        : false;
    const gfAvg1 = record.played > 0 ? (team.goalsFor / record.played).toFixed(1) : '0.0';
    const gaAvg1 = record.played > 0 ? (team.goalsAgainst / record.played).toFixed(1) : '0.0';
    const diffStr = goalDiff > 0 ? `+${goalDiff}` : String(goalDiff);

    const seasonKpis = [
      {
        title: 'GOLES (FAVOR / CONTRA)',
        big: `${team.goalsFor} / ${team.goalsAgainst} (${diffStr})`,
        sub: `${gfAvg1}-${gaAvg1}/part · 1.ª ${team.goalsForH1}-${team.goalsAgainstH1} · 2.ª ${team.goalsForH2}-${team.goalsAgainstH2}`
      },
      {
        title: 'POSESIÓN MEDIA',
        big: posBig,
        sub: posSub
      },
      {
        title: 'PASES (% ACIERTO)',
        big: passTot > 0 ? `${passPct}% (${team.passesOk}/${passTot})` : 'Sin registro',
        sub: `Fallados: ${team.passesFail} · Pérdidas: ${team.turnovers}`
      },
      {
        title: 'TIROS Y EFICACIA',
        big: shotTot > 0 ? `${team.shotsOn}/${shotTot} puerta (${shotPct}%)` : '0 tiros',
        sub: `Conv.: ${efficiency.conversion} · ${efficiency.shotsPerGoal} tiros/gol`
      },
      {
        title: 'DEFENSA Y PORTERÍA',
        big: `${team.recoveries} Recuperaciones · ${team.saves} Paradas`,
        bigStyle: XS.KPI_VAL_SM,
        sub: `% par: ${efficiency.savePct} · ${totTa} TA / ${totTr} TR`
      }
    ];

    const efGaSeasonXls = typeof team.liveGoalsAgainst === 'number' ? team.liveGoalsAgainst : team.goalsAgainst;
    const compRows = [
      ['Goles totales', team.goalsFor, team.goalsAgainst, true],
      ['Goles 1.ª Parte', team.goalsForH1, team.goalsAgainstH1, false],
      ['Goles 2.ª Parte', team.goalsForH2, team.goalsAgainstH2, false],
      ['Tiros a puerta*', team.shotsOn, team.saves + efGaSeasonXls, false],
      ['Córners', team.cornersFor, team.cornersAgainst, false],
      ['Faltas 1.ª Parte', team.foulsAgainstH1, team.foulsForH1, false],
      ['Faltas 2.ª Parte', team.foulsAgainstH2, team.foulsForH2, false],
      ['Faltas totales', team.foulsAgainstH1 + team.foulsAgainstH2, team.foulsForH1 + team.foulsForH2, true],
      ...(seasonPoss ? [['Posesión media (%)', `${seasonUsPosPct}%`, `${seasonOppPosPct}%`, false]] : [])
    ];

    // Hoja 1: Resumen (identidad azul marino + dorado mate)
    const sheet1 = buildExcelSummarySheet({
      isSeason: true,
      bannerTitle: 'FUTSAL LIVE · INFORME DE TEMPORADA',
      subtitle: `${teamName}  ·  ${record.played} ${record.played === 1 ? 'partido disputado' : 'partidos disputados'}${hasBaseline ? ' (incluye datos previos)' : ''}  ·  ${record.wins}V · ${record.draws}E · ${record.losses}D  ·  Generado ${formatDisplayDate(new Date().toISOString().slice(0, 10))}`,
      seasonHero: {
        teamName,
        wins: record.wins,
        draws: record.draws,
        losses: record.losses
      },
      kpis: seasonKpis,
      comparison: {
        title: 'NOSOTROS VS RIVALES (ACUMULADO)',
        leftLabel: teamName,
        rightLabel: 'Rivales',
        rows: compRows,
        footnote: '* Tiros a puerta de los rivales = paradas de nuestros porteros + goles encajados.'
      },
      venueSplit,
      efficiencyTitle: 'EFICIENCIA GLOBAL',
      efficiency,
      leadersTitle: 'DESTACADOS DE TEMPORADA',
      leaders,
      leadersNote: 'Totales acumulados de temporada; entre paréntesis aparece la media por partido jugado (/PJ).'
    });

    // Hoja 2: Análisis y Cohesión
    const sheet2 = buildExcelAnalysisSheet({
      isSeason: true,
      bannerTitle: `ANÁLISIS Y COHESIÓN DE TEMPORADA  ·  ${teamName}`,
      bucketsTitle: 'TRAMOS DE 5 MINUTOS · ACUMULADO DE TEMPORADA',
      buckets,
      bucketsNote: 'Suma de acciones en tramos de 5 minutos a lo largo de la temporada (verde: ataque/recuperación; rojo: goles/tiros rivales y faltas).',
      quintetsTitle: 'QUINTETOS MÁS UTILIZADOS (TEMPORADA)',
      quintets,
      quintetsNote: 'Combinaciones de 5 jugadores que más tiempo han coincidido en pista a lo largo de los partidos disputados con registro (mín. 30 s). Min: tiempo juntos · GF/GC: goles a favor y en contra · +/-: balance.',
      pairsTitle: 'PAREJAS DE CAMPO (TEMPORADA)',
      pairs,
      pairsNote: 'Parejas de jugadores de pista (sin portero) que más tiempo han compartido juntas en todos los partidos con registro de tiempo (mín. 30 s). Min juntos: tiempo compartido · GF/GC y +/-: goles con ambos en pista.'
    });

    // Hoja 3: Jugadores
    const sheet3 = buildExcelPlayerSheet(
      `ESTADÍSTICAS DE TEMPORADA  ·  ${teamName}`,
      rows,
      team,
      { isSeason: true, playedMatches: record.played }
    );

    // Hoja 4: Partidos
    const matchMerges = ['A1:H1'];
    const matchRows = [
      { h: 34, cells: [{ v: `HISTORIAL DE PARTIDOS  ·  ${teamName}`, s: XS.SEASON_BANNER }, ...Array(7).fill({ v: '', s: XS.SEASON_BANNER })] },
      { h: 28, cells: ['Jornada', 'Fecha', 'Condición', 'Rival', 'Estado', 'GF', 'GC', 'Resultado'].map((h) => ({ v: h, s: XS.TH })) }
    ];
    const matchList = sortMatchesChronologicalReport(matches || []);
    if (matchList.length === 0) {
      matchMerges.push('A3:H3');
      matchRows.push({
        h: 26,
        cells: [{ v: 'No hay partidos registrados todavía.', s: XS.NOTE_BOX }, ...Array(7).fill({ v: '', s: XS.NOTE_BOX })]
      });
    } else {
      matchList.forEach((m, idx) => {
        const z = idx % 2 === 1;
        const cCenter = z ? XS.ZEBRA_NUM : XS.CELL_NUM;
        const cText = z ? XS.ZEBRA_LEFT : XS.CELL_LEFT;
        const live = m.liveState || {};
        const gf = live.teamScore || 0;
        const ga = live.opponentScore || 0;
        const isFin = m.status === 'finished';
        const isPre = m.status === 'pre';
        const resLabel = !isFin ? '—' : gf > ga ? 'Victoria' : gf < ga ? 'Derrota' : 'Empate';
        const resStyle = !isFin ? XS.MUTED_NUM : gf > ga ? XS.EVT_GREEN : gf < ga ? XS.EVT_RED : XS.EVT_BLUE;
        matchRows.push({
          h: 24,
          cells: [
            { v: m.title, s: z ? XS.ZEBRA_PLAYER_BOLD : XS.PLAYER_BOLD },
            { v: formatDisplayDate(m.date), s: cCenter },
            { v: isAwayFn(m) ? 'Visitante' : 'Local', s: cCenter },
            { v: m.opponentName || 'Rival', s: cText },
            { v: isFin ? 'Finalizado' : isPre ? 'Pendiente' : 'En curso', s: cCenter },
            { v: isPre ? '—' : gf, s: isPre ? XS.MUTED_NUM : cCenter },
            { v: isPre ? '—' : ga, s: isPre ? XS.MUTED_NUM : cCenter },
            { v: resLabel, s: resStyle }
          ]
        });
      });
    }

    const winPct = record.played > 0 ? pctNum(record.wins, record.played) : 0;
    const summaryText =
      record.played > 0
        ? `Resumen global (${record.played} PJ): ${winPct}% victorias · Media ${gfAvg1} GF/partido · ${gaAvg1} GC/partido · Diferencia total ${diffStr}.`
        : 'Resumen global: sin partidos disputados todavía.';
    matchRows.push({ h: 10, cells: Array(8).fill({ v: '', s: XS.SPACER }) });
    matchRows.push(makeExcelMergedRow(8, 24, summaryText, XS.NOTE_BOX, matchMerges, matchRows.length + 1));

    const sheet4 = buildWorksheetXml(matchRows, {
      colWidths: [18, 14, 13, 24, 14, 9, 9, 14],
      merges: matchMerges,
      freeze: { xSplit: 0, ySplit: 2, topLeftCell: 'A3' },
      showGridLines: false
    });

    const xlsxBytes = buildXlsxBytes([
      { name: 'Resumen', xml: sheet1 },
      { name: 'Análisis y Cohesión', xml: sheet2 },
      { name: 'Jugadores', xml: sheet3 },
      { name: 'Partidos', xml: sheet4 }
    ]);

    const safeTeam = (settings.teamName || 'equipo').replace(/\s+/g, '_');
    triggerBinaryDownload(
      xlsxBytes,
      `temporada_${safeTeam}_${new Date().toISOString().slice(0, 10)}.xlsx`,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
  }

  function openSeasonDownloadModal(dataset, matches) {
    const { escapeHtml, renderKitSVG } = global.FutsalUIKit;
    const settings = (global.FutsalState && global.FutsalState.state && global.FutsalState.state.settings) || {};
    const teamName = settings.teamName || 'Nuestro Equipo';
    const record = computeSeasonRecord(matches);
    const kitFn = typeof renderKitSVG === 'function' ? renderKitSVG : () => '';

    showExportFormatModal({
      title: 'Exportar estadísticas',
      subtitle: 'Resumen acumulado de la temporada',
      contextHtml: `
        <div class="report-season-row">
          <span class="report-team-side">
            <span class="report-kit-chip is-club-kit">${kitFn(settings.shirtColor, settings.shortsColor, 'kit-svg-sm')}</span>
            <span class="report-team-name is-club-name">${escapeHtml(teamName)}</span>
          </span>
          <span class="report-season-meta">
            ${record.played} ${record.played === 1 ? 'partido' : 'partidos'} · ${record.wins}V · ${record.draws}E · ${record.losses}D
          </span>
        </div>
      `,
      pdfDesc: 'Documento A4 con balance global y tabla por jugador',
      excelDesc: 'Libro editable con 4 hojas: Resumen, Análisis y Cohesión, Jugadores y Partidos',
      pdfToast: 'Informe de temporada PDF descargado',
      excelToast: 'Informe de temporada Excel (.xlsx) descargado',
      onPdf: () => downloadSeasonPDF(dataset, matches),
      onExcel: () => downloadSeasonExcel(dataset, matches)
    });
  }

  global.FutsalReport = {
    buildMatchReport,
    buildMatchAnalysis,
    buildSeasonAnalysis,
    downloadMatchPDF,
    downloadMatchExcel,
    openDownloadModal,
    downloadSeasonPDF,
    downloadSeasonExcel,
    openSeasonDownloadModal
  };
})(window);

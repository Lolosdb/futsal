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
      foulsForH1: live.opponentFouls ? live.opponentFouls.half1 || 0 : 0,
      foulsForH2: live.opponentFouls ? live.opponentFouls.half2 || 0 : 0,
      foulsAgainstH1: live.teamFouls ? live.teamFouls.half1 || 0 : 0,
      foulsAgainstH2: live.teamFouls ? live.teamFouls.half2 || 0 : 0,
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
        if (pr) pr.foulsReceived += 1;
      } else if (ev.type === 'foul_against') {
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
        clockSec: global.FutsalTimer.formatClock((ev.elapsedSec || 0) * 1000),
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
      team.goalsFor > team.goalsAgainst
        ? 'VICTORIA'
        : team.goalsFor < team.goalsAgainst
        ? 'DERROTA'
        : 'EMPATE';

    const possession =
      global.FutsalState && typeof global.FutsalState.getLivePossession === 'function'
        ? global.FutsalState.getLivePossession(match)
        : { usH1Ms: 0, oppH1Ms: 0, usH2Ms: 0, oppH2Ms: 0, usMs: 0, oppMs: 0, totalMs: 0, usPct: 0, oppPct: 0 };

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
      timeline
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

  function hexToPdfRgb(hex) {
    const clean = String(hex || '#2563EB').replace('#', '');
    if (clean.length !== 6) return '0.15 0.39 0.92';
    const r = (parseInt(clean.slice(0, 2), 16) / 255).toFixed(3);
    const g = (parseInt(clean.slice(2, 4), 16) / 255).toFixed(3);
    const b = (parseInt(clean.slice(4, 6), 16) / 255).toFixed(3);
    return `${r} ${g} ${b}`;
  }

  function pdfStrWidthApprox(text, size) {
    const s = String(text || '');
    let w = 0;
    for (let i = 0; i < s.length; i += 1) {
      const ch = s[i];
      if ('ilI.,:;\'!| '.includes(ch)) w += 0.28;
      else if ('mwMW@#%&'.includes(ch)) w += 0.78;
      else if (ch >= 'A' && ch <= 'Z') w += 0.65;
      else w += 0.52;
    }
    return w * size;
  }

  function truncatePdfText(text, maxWidth, fontSize) {
    const s = String(text || '');
    if (pdfStrWidthApprox(s, fontSize) <= maxWidth) return s;
    let out = s;
    while (out.length > 1 && pdfStrWidthApprox(out + '...', fontSize) > maxWidth) {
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

    const text = (str, x, topY, size, bold, rgb, align, maxW) => {
      const clean = maxW ? truncatePdfText(str, maxW, size) : String(str === null || str === undefined ? '' : str);
      const font = bold ? '/F2' : '/F1';
      let drawX = x;
      if (align === 'right') {
        drawX = x - pdfStrWidthApprox(clean, size);
      } else if (align === 'center') {
        drawX = x - pdfStrWidthApprox(clean, size) / 2;
      }
      const bytes = encodePdfText(clean);
      const prefix = `BT ${font} ${size} Tf ${rgb || '0.06 0.09 0.16'} rg 1 0 0 1 ${drawX.toFixed(2)} ${yPdf(topY)} Tm (`;
      const suffix = ') Tj ET';
      cmds.push({ rawPrefix: prefix, textBytes: bytes, rawSuffix: suffix });
    };

    const drawKit = (cx, topY, shirtHex, shortsHex) => {
      const sRgb = hexToPdfRgb(shirtHex);
      const pRgb = hexToPdfRgb(shortsHex);
      // Camiseta simplificada
      rect(cx - 10, topY, 20, 14, sRgb, '0.06 0.09 0.16', 0.8);
      rect(cx - 14, topY + 1, 5, 7, sRgb, '0.06 0.09 0.16', 0.8);
      rect(cx + 9, topY + 1, 5, 7, sRgb, '0.06 0.09 0.16', 0.8);
      // Pantalón
      rect(cx - 9, topY + 15, 8, 9, pRgb, '0.06 0.09 0.16', 0.8);
      rect(cx + 1, topY + 15, 8, 9, pRgb, '0.06 0.09 0.16', 0.8);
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

    return { W, H, pages, newPage, rect, line, text, drawKit, buildPdfBytes };
  }

  function encodeRawAscii(str) {
    const arr = [];
    for (let i = 0; i < str.length; i += 1) {
      arr.push(str.charCodeAt(i) & 0xff);
    }
    return arr;
  }

  function downloadMatchPDF(match) {
    const data = buildMatchReport(match);
    const { settings, team, possession, goalScorers, rows, timeline, durationMin, resultText } = data;
    const pdfPct = (part, total) => (total > 0 ? `${pctNum(part, total)}%` : '—');
    const pdf = createPdfPageBuilder();
    const M = 32;
    const CW = pdf.W - M * 2;

    const DARK = '0.06 0.09 0.16';
    const MUTED = '0.28 0.34 0.42';
    const MUTED_NUM = '0.58 0.63 0.70';
    const WHITE = '1 1 1';
    const GREEN = '0.08 0.50 0.24';
    const GREEN_BG = '0.92 0.98 0.94';
    const RED = '0.72 0.11 0.11';
    const RED_BG = '0.99 0.94 0.94';
    const AMBER = '0.71 0.33 0.04';
    const BLUE = '0.15 0.39 0.92';
    const BORDER = '0.80 0.84 0.88';
    const ZEBRA = '0.97 0.98 0.99';

    pdf.newPage();

    // Cabecera superior azul marino
    pdf.rect(0, 0, pdf.W, 64, '0.06 0.09 0.16');
    pdf.text('FUTSAL LIVE · INFORME DE PARTIDO', M, 24, 14, true, WHITE);
    pdf.text(
      `${match.title}  |  ${match.date}  |  Partes de ${durationMin} min`,
      M,
      44,
      9.5,
      false,
      '0.80 0.84 0.90'
    );

    // Badge resultado arriba derecha
    const resRgb =
      resultText === 'VICTORIA' ? '0.09 0.64 0.29' : resultText === 'DERROTA' ? '0.86 0.15 0.15' : BLUE;
    pdf.rect(pdf.W - M - 110, 18, 110, 26, resRgb);
    pdf.text(resultText, pdf.W - M - 55, 35, 11, true, WHITE, 'center');

    // Bloque marcador hero (Local izquierda, Visitante derecha)
    const isAway = global.FutsalState && typeof global.FutsalState.isMatchAway === 'function'
      ? global.FutsalState.isMatchAway(match)
      : match.venue === 'away';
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
    pdf.rect(M, heroY, CW, 56, ZEBRA, BORDER, 0.8);
    pdf.drawKit(M + 34, heroY + 16, pdfLeft.shirt, pdfLeft.shorts);
    pdf.text(`${pdfLeft.name} (L)`, M + 62, heroY + 28, 13, true, DARK, 'left', 220);
    pdf.text(pdfLeft.foulsTxt, M + 62, heroY + 44, 8.5, false, MUTED);

    pdf.rect(pdf.W / 2 - 46, heroY + 10, 92, 36, DARK);
    pdf.text(`${pdfLeft.score} : ${pdfRight.score}`, pdf.W / 2, heroY + 34, 20, true, WHITE, 'center');

    pdf.drawKit(pdf.W - M - 34, heroY + 16, pdfRight.shirt, pdfRight.shorts);
    pdf.text(`${pdfRight.name} (V)`, pdf.W - M - 62, heroY + 28, 13, true, DARK, 'right', 220);
    pdf.text(pdfRight.foulsTxt, pdf.W - M - 62, heroY + 44, 8.5, false, MUTED, 'right');

    // 4 Tarjetas KPI
    const kpiY = 138;
    const kpiGap = 8;
    const kpiW = (CW - kpiGap * 3) / 4;
    const passTot = team.passesOk + team.passesFail;
    const shotTot = team.shotsOn + team.shotsOff;
    const passPct = pctNum(team.passesOk, passTot);
    const shotPct = pctNum(team.shotsOn, shotTot);

    const kpis = [
      {
        title: 'PARCIALES Y CÓRNERS',
        big: `1.ª ${pdfLeft.h1}-${pdfRight.h1} · 2.ª ${pdfLeft.h2}-${pdfRight.h2}`,
        sub: `Córners: ${team.cornersFor} favor / ${team.cornersAgainst} contra`
      },
      {
        title: 'PASES (% ACIERTO)',
        big: passTot > 0 ? `${passPct}%  (${team.passesOk}/${passTot})` : 'Sin registro',
        sub:
          possession && possession.totalMs > 0
            ? `Fallados: ${team.passesFail} · Pérd: ${team.turnovers} · Pos: ${possession.usPct}%-${possession.oppPct}%`
            : `Fallados: ${team.passesFail} · Pérdidas: ${team.turnovers}`
      },
      {
        title: 'TIROS Y REGATES',
        big: shotTot > 0 ? `${team.shotsOn}/${shotTot} Tiros (${shotPct}%)` : '0 tiros registrados',
        sub: team.dribbleOk > 0 ? `Regates con éxito: ${team.dribbleOk}` : 'Sin regates registrados'
      },
      {
        title: 'DEFENSA Y PORTERÍA',
        big: `${team.recoveries} Recup. · ${team.saves} Paradas`,
        sub: `Tarjetas: ${team.yellow} TA / ${team.red} TR`
      }
    ];

    kpis.forEach((k, idx) => {
      const kx = M + idx * (kpiW + kpiGap);
      pdf.rect(kx, kpiY, kpiW, 48, WHITE, BORDER, 0.75);
      pdf.text(k.title, kx + 8, kpiY + 13, 7, true, MUTED);
      pdf.text(k.big, kx + 8, kpiY + 29, 10, true, DARK, 'left', kpiW - 14);
      pdf.text(k.sub, kx + 8, kpiY + 42, 7.5, false, MUTED, 'left', kpiW - 14);
    });

    // Goleadores resumen en línea
    const scorY = 194;
    pdf.rect(M, scorY, CW, 20, GREEN_BG, '0.53 0.94 0.67', 0.75);
    const scorLine = goalScorers.length ? `Goleadores: ${goalScorers.join('  |  ')}` : 'Goleadores: Sin goles anotados';
    pdf.text(scorLine, M + 8, scorY + 13, 8.5, true, GREEN, 'left', CW - 16);

    // Tabla de Rendimiento por Jugador
    let y = 228;
    pdf.text('RENDIMIENTO POR JUGADOR', M, y, 10, true, DARK);
    y += 8;

    const cols = [
      { key: 'num', label: 'Dor', w: 22, align: 'center' },
      { key: 'name', label: 'Jugador', w: 112, align: 'left' },
      { key: 'role', label: 'Rol', w: 42, align: 'left' },
      { key: 'min', label: 'Min', w: 36, align: 'center' },
      { key: 'pm', label: '+/-', w: 28, align: 'center' },
      { key: 'g', label: 'G', w: 22, align: 'center' },
      { key: 'a', label: 'A', w: 22, align: 'center' },
      { key: 'pok', label: 'P+', w: 26, align: 'center' },
      { key: 'pf', label: 'P-', w: 26, align: 'center' },
      { key: 'pp', label: '%P', w: 30, align: 'center' },
      { key: 'per', label: 'Per', w: 26, align: 'center' },
      { key: 'son', label: 'TP', w: 24, align: 'center' },
      { key: 'sof', label: 'TF', w: 24, align: 'center' },
      { key: 'sp', label: '%T', w: 30, align: 'center' },
      { key: 'dok', label: 'R+', w: 24, align: 'center' },
      { key: 'rec', label: 'Rec', w: 26, align: 'center' },
      { key: 'fc', label: 'FC', w: 24, align: 'center' },
      { key: 'fr', label: 'FR', w: 24, align: 'center' },
      { key: 'ta', label: 'TA', w: 22, align: 'center' },
      { key: 'tr', label: 'TR', w: 22, align: 'center' },
      { key: 'par', label: 'Par', w: 26, align: 'center' },
      { key: 'enc', label: 'Enc', w: 26, align: 'center' }
    ];
    // Ajustar ancho de Jugador al restante exacto de CW
    const usedW = cols.reduce((acc, col) => acc + col.w, 0);
    cols[1].w += CW - usedW;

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

    const drawPlayerRow = (vals, topY, isTotal, isEven) => {
      const bg = isTotal ? '0.89 0.91 0.94' : isEven ? ZEBRA : WHITE;
      pdf.rect(M, topY, CW, 16, bg, BORDER, 0.4);
      let cx = M;
      cols.forEach((col) => {
        const val = vals[col.key];
        let color = DARK;
        const isMutedZero =
          !isTotal &&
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
        const tx = col.align === 'center' ? cx + col.w / 2 : cx + 4;
        const isBoldCell = isTotal || col.key === 'num' || ((col.key === 'g' || col.key === 'a') && Number(val) > 0);
        pdf.text(String(val), tx, topY + 11, 7.5, isBoldCell, color, col.align, col.w - 4);
        cx += col.w;
      });
      return topY + 16;
    };

    rows.forEach((r, idx) => {
      if (y + 18 > pdf.H - 36) {
        pdf.newPage();
        y = 34;
        pdf.text('RENDIMIENTO POR JUGADOR (continuación)', M, y, 10, true, DARK);
        y += 8;
        y = drawPlayersHeader(y);
      }
      y = drawPlayerRow(
        {
          num: r.player.number,
          name: r.player.name,
          role: r.role.slice(0, 5) + '.',
          min: global.FutsalTimer.formatElapsedClock(r.totalMs),
          pm: r.plusMinus > 0 ? `+${r.plusMinus}` : String(r.plusMinus),
          g: r.goals,
          a: r.assists,
          pok: r.passesOk,
          pf: r.passesFail,
          pp: pdfPct(r.passesOk, r.passesOk + r.passesFail),
          per: r.turnovers,
          son: r.shotsOn,
          sof: r.shotsOff,
          sp: pdfPct(r.shotsOn, r.shotsOn + r.shotsOff),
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
        idx % 2 === 1
      );
    });

    // Fila Total Equipo
    if (y + 20 > pdf.H - 36) {
      pdf.newPage();
      y = 34;
      y = drawPlayersHeader(y);
    }
    const totAssists = rows.reduce((a, r) => a + r.assists, 0);
    const totFc = rows.reduce((a, r) => a + r.foulsCommitted, 0);
    const totFr = rows.reduce((a, r) => a + r.foulsReceived, 0);
    y = drawPlayerRow(
      {
        num: '',
        name: 'TOTAL EQUIPO',
        role: `${rows.length} jug.`,
        min: '—',
        pm: team.goalsFor - team.goalsAgainst > 0 ? `+${team.goalsFor - team.goalsAgainst}` : String(team.goalsFor - team.goalsAgainst),
        g: team.goalsFor,
        a: totAssists,
        pok: team.passesOk,
        pf: team.passesFail,
        pp: pdfPct(team.passesOk, passTot),
        per: team.turnovers,
        son: team.shotsOn,
        sof: team.shotsOff,
        sp: pdfPct(team.shotsOn, shotTot),
        dok: team.dribbleOk,
        rec: team.recoveries,
        fc: totFc,
        fr: totFr,
        ta: team.yellow,
        tr: team.red,
        par: team.saves,
        enc: team.goalsAgainst
      },
      y,
      true,
      false
    );

    // Caja de glosario y explicación explícita de +/-
    const legendBoxH = 44;
    if (y + 10 + legendBoxH > pdf.H - 28) {
      pdf.newPage();
      y = 34;
    } else {
      y += 10;
    }
    pdf.rect(M, y, CW, legendBoxH, ZEBRA, BORDER, 0.5);
    pdf.text(
      '+/- : Balance de goles con el jugador en pista (diferencia entre goles marcados y encajados mientras está en juego).',
      M + 8,
      y + 12,
      7.5,
      true,
      DARK,
      'left',
      CW - 16
    );
    pdf.text(
      'Ataque y pases: Dor = Dorsal · G = Goles · A = Asistencias · P+/P- = Pases OK/Fall. · %P = % Pase · Per = Pérdidas · TP/TF = Tiro Puerta/Fuera · %T = % Tiro',
      M + 8,
      y + 24,
      7,
      false,
      MUTED,
      'left',
      CW - 16
    );
    pdf.text(
      'Regate y defensa: R+ = Regates con éxito · Rec = Recuperaciones · FC/FR = Faltas Com./Rec. · TA/TR = Amarillas/Rojas · Par/Enc = Paradas/Encajados',
      M + 8,
      y + 36,
      7,
      false,
      MUTED,
      'left',
      CW - 16
    );
    y += legendBoxH;

    // Notas del partido en Página 1 (debajo del glosario si hay hueco, si no en página siguiente)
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

    // Página siguiente: Acta / Cronología del Partido en 2 columnas compactas
    pdf.newPage();
    pdf.rect(0, 0, pdf.W, 44, DARK);
    pdf.text(`ACTA CRONOLÓGICA · ${match.title} vs ${match.opponentName}`, M, 26, 12, true, WHITE);
    pdf.text(`Eventos registrados: ${timeline.length}`, pdf.W - M, 26, 9, false, '0.80 0.84 0.90', 'right');
    y = 54;

    const colGap = 14;
    const halfW = (CW - colGap) / 2;
    const evCols = [
      { label: 'Parte / Min', w: 72 },
      { label: 'Evento', w: 118 },
      { label: 'Detalle', w: halfW - 190 }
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

    const drawTimelineEventRow = (ev, startX, topY, isEven) => {
      const rowH = 14;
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
          : ev.type === 'card_yellow'
          ? AMBER
          : ev.type === 'substitution'
          ? BLUE
          : DARK;
      pdf.text(stripHashFromNumber(ev.label), cx + 5, topY + 10, 7.3, ev.type === 'goal', evColor, 'left', evCols[1].w - 8);
      cx += evCols[1].w;
      pdf.text(stripHashFromNumber(ev.detail), cx + 5, topY + 10, 7.3, false, DARK, 'left', evCols[2].w - 8);
      return topY + rowH;
    };

    if (timeline.length === 0) {
      pdf.rect(M, y, CW, 16, DARK);
      pdf.text('ACTA DE EVENTOS', M + 6, y + 11, 7.5, true, WHITE);
      y += 16;
      pdf.rect(M, y, CW, 24, WHITE, BORDER, 0.5);
      pdf.text('No hay eventos registrados en el acta de este partido.', M + 8, y + 15, 8.5, false, MUTED);
      y += 24;
    } else {
      let evIdx = 0;
      let pageTopY = y;
      while (evIdx < timeline.length) {
        if (evIdx > 0) {
          pdf.newPage();
          pageTopY = 34;
        }
        const rowsStartY = pageTopY + 16;
        const maxRowsPerCol = Math.max(1, Math.floor((pdf.H - 28 - rowsStartY) / 14));
        const pageSlice = timeline.slice(evIdx, evIdx + maxRowsPerCol * 2);
        const leftCount = Math.ceil(pageSlice.length / 2);
        const leftItems = pageSlice.slice(0, leftCount);
        const rightItems = pageSlice.slice(leftCount);

        let leftY = drawTimelineHeader(M, pageTopY);
        leftItems.forEach((ev, idx) => {
          leftY = drawTimelineEventRow(ev, M, leftY, idx % 2 === 1);
        });

        let rightY = pageTopY;
        if (rightItems.length > 0) {
          const rightX = M + halfW + colGap;
          rightY = drawTimelineHeader(rightX, pageTopY);
          rightItems.forEach((ev, idx) => {
            rightY = drawTimelineEventRow(ev, rightX, rightY, idx % 2 === 1);
          });
        }

        y = Math.max(leftY, rightY);
        evIdx += pageSlice.length;
      }
    }

    if (matchNotesText && !notesRenderedEarly) {
      renderMatchNotesBox(matchNotesText);
    }

    // Numeración de pie de página en todas las páginas
    const totalPages = pdf.pages.length;
    for (let i = 0; i < totalPages; i += 1) {
      // Añadir pie directamente al array de comandos de cada página
      const pageNumText = `Futsal Live · ${settings.teamName} vs ${match.opponentName} · Página ${i + 1} de ${totalPages}`;
      const bytes = encodePdfText(pageNumText);
      const yFoot = (pdf.H - (pdf.H - 14)).toFixed(2);
      pdf.pages[i].push({
        rawPrefix: `BT /F1 7.5 Tf 0.45 0.50 0.58 rg 1 0 0 1 ${M.toFixed(2)} ${yFoot} Tm (`,
        textBytes: bytes,
        rawSuffix: ') Tj ET'
      });
    }

    const pdfBytes = pdf.buildPdfBytes();
    const filename = `partido_${match.title}_${match.opponentName}.pdf`;
    triggerBinaryDownload(pdfBytes, filename, 'application/pdf');
  }

  // =========================================================================
  // 2. GENERADOR DE EXCEL (.xlsx OpenXML nativo con 3 hojas, 100% offline)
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
    '<font><b/><sz val="10"/><name val="Calibri"/><color rgb="FF0F766E"/></font>'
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
    '<fill><patternFill patternType="solid"><fgColor rgb="FFFFFFFF"/></patternFill></fill>'
  ];

  const EXCEL_BORDERS = [
    '<border><left/><right/><top/><bottom/><diagonal/></border>',
    '<border><left style="thin"><color rgb="FFCBD5E1"/></left><right style="thin"><color rgb="FFCBD5E1"/></right><top style="thin"><color rgb="FFCBD5E1"/></top><bottom style="thin"><color rgb="FFCBD5E1"/></bottom></border>',
    '<border><left style="thin"><color rgb="FFCBD5E1"/></left><right style="thin"><color rgb="FFCBD5E1"/></right><top style="thin"><color rgb="FFCBD5E1"/></top><bottom style="medium"><color rgb="FF0F172A"/></bottom></border>',
    '<border><left style="thin"><color rgb="FFCBD5E1"/></left><right style="thin"><color rgb="FFCBD5E1"/></right><top style="medium"><color rgb="FF94A3B8"/></top><bottom style="medium"><color rgb="FF0F172A"/></bottom></border>',
    '<border><left style="thin"><color rgb="FF94A3B8"/></left><right style="thin"><color rgb="FF94A3B8"/></right><top style="thin"><color rgb="FF94A3B8"/></top><bottom style="thin"><color rgb="FF94A3B8"/></bottom></border>'
  ];

  const EXCEL_STYLE_SPECS = [
    ['CELL', 0, 0, 0, 1, true],
    ['BANNER', 0, 1, 2, 0, true],
    ['SUBBANNER', 0, 4, 4, 1, true],
    ['TH', 0, 2, 2, 2, true],
    ['SECTION_HDR', 0, 2, 3, 2, true],
    ['LABEL_SLATE', 0, 3, 10, 1, true],
    ['CELL_NUM', 0, 0, 0, 1, false],
    ['ZEBRA_TEXT', 0, 0, 5, 1, true],
    ['ZEBRA_NUM', 0, 0, 5, 1, false],
    ['DETAIL', 0, 8, 0, 1, true],
    ['ZEBRA_DETAIL', 0, 8, 5, 1, true],
    ['TOTAL_TEXT', 0, 3, 4, 3, true],
    ['TOTAL_NUM', 0, 3, 4, 3, false],
    ['EVT_GREEN', 0, 5, 7, 1, true],
    ['EVT_RED', 0, 6, 8, 1, true],
    ['EVT_AMBER', 0, 7, 9, 1, true],
    ['EVT_BLUE', 0, 12, 19, 1, true],
    ['EVT_MINT', 0, 16, 20, 1, true],
    ['EVT_SLATE', 0, 13, 10, 1, true],
    ['PM_POS', 164, 5, 0, 1, false],
    ['PM_NEG', 164, 6, 0, 1, false],
    ['PM_ZERO', 164, 0, 0, 1, false],
    ['ZEBRA_PM_POS', 164, 5, 5, 1, false],
    ['ZEBRA_PM_NEG', 164, 6, 5, 1, false],
    ['ZEBRA_PM_ZERO', 164, 0, 5, 1, false],
    ['PCT', 9, 0, 0, 1, false],
    ['ZEBRA_PCT', 9, 0, 5, 1, false],
    ['TOTAL_PCT', 9, 3, 4, 3, false],
    ['TOTAL_PM', 164, 3, 4, 3, false],
    ['HALF_SEP', 0, 3, 6, 2, true],
    ['EMPH_VAL', 0, 3, 10, 2, true],
    ['EMPH_LABEL', 0, 3, 10, 2, true],
    ['SPACER', 0, 0, 0, 0, false],
    ['GRP_JUGADOR', 0, 2, 3, 2, true],
    ['GRP_PARTICIPACION', 0, 2, 12, 2, true],
    ['GRP_GOL', 0, 2, 13, 2, true],
    ['GRP_CONTROL', 0, 2, 14, 2, true],
    ['GRP_TIRO', 0, 2, 15, 2, true],
    ['GRP_REGATE', 0, 2, 16, 2, true],
    ['GRP_DEFENSA', 0, 2, 17, 2, true],
    ['GRP_DISCIPLINA', 0, 2, 18, 2, true],
    ['SCORE_NUM', 0, 9, 2, 4, false],
    ['TEAM_NAME', 0, 10, 10, 4, true],
    ['SIDE_HDR', 0, 11, 10, 4, true],
    ['KPI_HDR', 0, 4, 11, 4, true],
    ['KPI_VAL', 0, 10, 21, 4, true],
    ['KPI_VAL_POS', 0, 14, 7, 4, true],
    ['KPI_VAL_NEG', 0, 15, 8, 4, true],
    ['SCORERS_BOX', 0, 0, 5, 1, true],
    ['PLAYER_BOLD', 0, 3, 0, 1, true],
    ['ZEBRA_PLAYER_BOLD', 0, 3, 5, 1, true]
  ];

  const XS = {};
  const EXCEL_XFS = EXCEL_STYLE_SPECS.map(([key, numFmtId, fontId, fillId, borderId, wrap], idx) => {
    XS[key] = idx;
    const attrs = [`numFmtId="${numFmtId}"`, `fontId="${fontId}"`, `fillId="${fillId}"`, `borderId="${borderId}"`, 'xfId="0"'];
    if (numFmtId > 0) attrs.push('applyNumberFormat="1"');
    if (fontId > 0) attrs.push('applyFont="1"');
    if (fillId > 0) attrs.push('applyFill="1"');
    if (borderId > 0) attrs.push('applyBorder="1"');
    attrs.push('applyAlignment="1"');
    const wrapAttr = wrap ? ' wrapText="1"' : '';
    return `<xf ${attrs.join(' ')}><alignment horizontal="center" vertical="center"${wrapAttr}/></xf>`;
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

  function buildExcelPlayerSheet(titleBanner, rows, team, options) {
    const isSeason = Boolean(options && options.isSeason);
    const col4Label = isSeason ? 'PJ' : 'Rol';
    const col5Label = isSeason ? 'Camb.' : 'Min.';
    const col6Label = isSeason ? 'Min.' : 'Camb.';
    const groupRow = [
      { v: 'JUGADOR', s: XS.GRP_JUGADOR }, { v: '', s: XS.GRP_JUGADOR }, { v: '', s: XS.GRP_JUGADOR }, { v: '', s: XS.GRP_JUGADOR },
      { v: 'PARTICIPACIÓN', s: XS.GRP_PARTICIPACION }, { v: '', s: XS.GRP_PARTICIPACION }, { v: '', s: XS.GRP_PARTICIPACION },
      { v: 'GOL', s: XS.GRP_GOL }, { v: '', s: XS.GRP_GOL },
      { v: 'CONTROL Y PASE', s: XS.GRP_CONTROL }, { v: '', s: XS.GRP_CONTROL }, { v: '', s: XS.GRP_CONTROL }, { v: '', s: XS.GRP_CONTROL },
      { v: 'TIRO', s: XS.GRP_TIRO }, { v: '', s: XS.GRP_TIRO }, { v: '', s: XS.GRP_TIRO },
      { v: 'REGATE', s: XS.GRP_REGATE },
      { v: 'DEFENSA', s: XS.GRP_DEFENSA }, { v: '', s: XS.GRP_DEFENSA }, { v: '', s: XS.GRP_DEFENSA },
      { v: 'DISCIPLINA Y PORTERÍA', s: XS.GRP_DISCIPLINA }, { v: '', s: XS.GRP_DISCIPLINA }, { v: '', s: XS.GRP_DISCIPLINA }, { v: '', s: XS.GRP_DISCIPLINA }
    ];
    const headers = [
      'Dorsal', 'Jugador', 'Posición', col4Label, col5Label, col6Label, '+/-',
      'Goles', 'Asist.', 'P. OK', 'P. Fall.', '% Pase', 'Pérd.',
      'T. Pta.', 'T. Fue.', '% Tiro', 'Reg. OK',
      'Recup.', 'F. Com.', 'F. Rec.', 'TA', 'TR', 'Par.', 'Enc.'
    ].map((h) => ({ v: h, s: XS.TH }));

    const sheetRows = [
      { h: 34, cells: [Object.assign({ v: titleBanner, s: XS.BANNER }), ...Array(23).fill({ v: '', s: XS.BANNER })] },
      { h: 24, cells: groupRow },
      { h: 32, cells: headers }
    ];

    rows.forEach((r, idx) => {
      const z = idx % 2 === 1;
      const nameC = z ? XS.ZEBRA_PLAYER_BOLD : XS.PLAYER_BOLD;
      const txtC = z ? XS.ZEBRA_TEXT : XS.CELL;
      const numC = z ? XS.ZEBRA_NUM : XS.CELL_NUM;
      const pctC = z ? XS.ZEBRA_PCT : XS.PCT;
      const pmC = r.plusMinus > 0
        ? (z ? XS.ZEBRA_PM_POS : XS.PM_POS)
        : r.plusMinus < 0
        ? (z ? XS.ZEBRA_PM_NEG : XS.PM_NEG)
        : (z ? XS.ZEBRA_PM_ZERO : XS.PM_ZERO);
      const dorsalVal = Number(r.player.number);
      const passTot = r.passesOk + r.passesFail;
      const shotTot = r.shotsOn + r.shotsOff;

      sheetRows.push({
        h: 23,
        cells: [
          { v: Number.isFinite(dorsalVal) ? dorsalVal : r.player.number, s: numC },
          { v: r.player.name, s: nameC },
          { v: r.player.position || '—', s: txtC },
          { v: isSeason ? r.matchesPlayed : r.role, s: txtC },
          { v: isSeason ? r.subsIn : global.FutsalTimer.formatElapsedClock(r.totalMs), s: numC },
          { v: isSeason ? global.FutsalTimer.formatElapsedClock(r.totalMs) : r.subsIn, s: numC },
          { v: r.plusMinus, s: pmC },
          { v: r.goals, s: r.goals > 0 ? XS.EVT_GREEN : numC },
          { v: r.assists, s: numC },
          { v: r.passesOk, s: numC },
          { v: r.passesFail, s: numC },
          { v: passTot > 0 ? r.passesOk / passTot : 0, s: pctC },
          { v: r.turnovers, s: numC },
          { v: r.shotsOn, s: numC },
          { v: r.shotsOff, s: numC },
          { v: shotTot > 0 ? r.shotsOn / shotTot : 0, s: pctC },
          { v: r.dribbleOk, s: numC },
          { v: r.recoveries, s: numC },
          { v: r.foulsCommitted, s: numC },
          { v: r.foulsReceived, s: numC },
          { v: r.yellow, s: r.yellow > 0 ? XS.EVT_AMBER : numC },
          { v: r.red, s: r.red > 0 ? XS.EVT_RED : numC },
          { v: r.saves, s: numC },
          { v: r.goalsConceded, s: numC }
        ]
      });
    });

    const tPassTot = team.passesOk + team.passesFail;
    const tShotTot = team.shotsOn + team.shotsOff;
    const totSubs = rows.reduce((a, r) => a + r.subsIn, 0);
    const totAst = rows.reduce((a, r) => a + r.assists, 0);
    const totFCom = rows.reduce((a, r) => a + r.foulsCommitted, 0);
    const totFRec = rows.reduce((a, r) => a + r.foulsReceived, 0);
    const totConc = isSeason ? rows.reduce((a, r) => a + r.goalsConceded, 0) : team.goalsAgainst;

    sheetRows.push({
      h: 26,
      cells: [
        { v: '—', s: XS.TOTAL_NUM },
        { v: 'TOTAL EQUIPO', s: XS.TOTAL_TEXT },
        { v: `${rows.length} jug.`, s: XS.TOTAL_TEXT },
        { v: isSeason ? (options.playedMatches || '—') : '—', s: XS.TOTAL_NUM },
        { v: isSeason ? totSubs : '—', s: XS.TOTAL_NUM },
        { v: isSeason ? '—' : totSubs, s: XS.TOTAL_NUM },
        { v: team.goalsFor - team.goalsAgainst, s: XS.TOTAL_PM },
        { v: team.goalsFor, s: XS.TOTAL_NUM },
        { v: totAst, s: XS.TOTAL_NUM },
        { v: team.passesOk, s: XS.TOTAL_NUM },
        { v: team.passesFail, s: XS.TOTAL_NUM },
        { v: tPassTot > 0 ? team.passesOk / tPassTot : 0, s: XS.TOTAL_PCT },
        { v: team.turnovers, s: XS.TOTAL_NUM },
        { v: team.shotsOn, s: XS.TOTAL_NUM },
        { v: team.shotsOff, s: XS.TOTAL_NUM },
        { v: tShotTot > 0 ? team.shotsOn / tShotTot : 0, s: XS.TOTAL_PCT },
        { v: team.dribbleOk, s: XS.TOTAL_NUM },
        { v: team.recoveries, s: XS.TOTAL_NUM },
        { v: totFCom, s: XS.TOTAL_NUM },
        { v: totFRec, s: XS.TOTAL_NUM },
        { v: team.yellow, s: XS.TOTAL_NUM },
        { v: team.red, s: XS.TOTAL_NUM },
        { v: team.saves, s: XS.TOTAL_NUM },
        { v: totConc, s: XS.TOTAL_NUM }
      ]
    });

    return buildWorksheetXml(sheetRows, {
      colWidths: [
        8.5, 18, 11.5, 10, 9.5, 8.5, 7.5,
        8, 8, 8.5, 8.5, 9, 8,
        8.5, 8.5, 8.5, 9,
        8.5, 8.5, 8.5, 6.5, 6.5, 7.5, 7.5
      ],
      merges: [
        'A1:X1', 'A2:D2', 'E2:G2', 'H2:I2', 'J2:M2',
        'N2:P2', 'R2:T2', 'U2:X2'
      ],
      freeze: { xSplit: 2, ySplit: 3, topLeftCell: 'C4' },
      showGridLines: false
    });
  }

  function downloadMatchExcel(match) {
    const data = buildMatchReport(match);
    const { settings, team, possession, excelGoalScorers, rows, timeline, durationMin, resultText } = data;
    const isAwayXls = match.venue === 'away';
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
    const resultBadgeStyle = resultText === 'VICTORIA' ? XS.EVT_GREEN : resultText === 'DERROTA' ? XS.EVT_RED : XS.EVT_BLUE;
    const scorersText = excelGoalScorers.length ? excelGoalScorers.join('   |   ') : 'Sin goles anotados';
    const scorersRowHeight = Math.max(26, Math.ceil(scorersText.length / 64) * 16 + 10);
    const notesText = String(match.notes || '').trim();

    // Hoja 1: Resumen del partido (4 columnas simétricas centradas)
    const resumenMerges = ['A1:D1', 'A2:D2', 'B4:C4', 'B6:D6'];
    const resumenRows = [
      { h: 36, cells: [{ v: 'FUTSAL LIVE · INFORME DE PARTIDO', s: XS.BANNER }, { v: '', s: XS.BANNER }, { v: '', s: XS.BANNER }, { v: '', s: XS.BANNER }] },
      { h: 24, cells: [{ v: `${match.title}  ·  ${formatDisplayDate(match.date)}  ·  ${isAwayXls ? 'Visitante' : 'Local'}  ·  ${durationMin} min/parte`, s: XS.SUBBANNER }, { v: '', s: XS.SUBBANNER }, { v: '', s: XS.SUBBANNER }, { v: '', s: XS.SUBBANNER }] },
      { h: 10, cells: Array(4).fill({ v: '', s: XS.SPACER }) },
      { h: 22, cells: [{ v: 'EQUIPO LOCAL', s: XS.SIDE_HDR }, { v: resultText, s: resultBadgeStyle }, { v: '', s: resultBadgeStyle }, { v: 'EQUIPO VISITANTE', s: XS.SIDE_HDR }] },
      { h: 38, cells: [{ v: localName, s: XS.TEAM_NAME }, { v: localScore, s: XS.SCORE_NUM }, { v: awayScore, s: XS.SCORE_NUM }, { v: awayName, s: XS.TEAM_NAME }] },
      { h: scorersRowHeight, cells: [{ v: 'Goleadores', s: XS.LABEL_SLATE }, { v: scorersText, s: XS.SCORERS_BOX }, { v: '', s: XS.SCORERS_BOX }, { v: '', s: XS.SCORERS_BOX }] }
    ];
    if (notesText) {
      const notesHeight = Math.max(26, Math.ceil(notesText.length / 64) * 16 + 10);
      resumenMerges.push(`B${resumenRows.length + 1}:D${resumenRows.length + 1}`);
      resumenRows.push({ h: notesHeight, cells: [{ v: 'Notas del partido', s: XS.LABEL_SLATE }, { v: notesText, s: XS.SCORERS_BOX }, { v: '', s: XS.SCORERS_BOX }, { v: '', s: XS.SCORERS_BOX }] });
    }

    // Tira de 4 tarjetas KPI
    resumenRows.push({ h: 12, cells: Array(4).fill({ v: '', s: XS.SPACER }) });
    resumenRows.push({
      h: 22,
      cells: [
        { v: 'ACIERTO DE PASE', s: XS.KPI_HDR },
        { v: 'TIROS A PUERTA', s: XS.KPI_HDR },
        { v: 'RECUP. / PÉRDIDAS', s: XS.KPI_HDR },
        { v: 'PARADAS PORTERO', s: XS.KPI_HDR }
      ]
    });
    resumenRows.push({
      h: 32,
      cells: [
        { v: passTot > 0 ? `${passPct}% (${team.passesOk}/${passTot})` : '0% (0/0)', s: XS.KPI_VAL },
        { v: `${team.shotsOn}/${shotTot} (${shotPct}%)`, s: XS.KPI_VAL },
        { v: `${team.recoveries} / ${team.turnovers}`, s: XS.KPI_VAL },
        { v: team.saves, s: XS.KPI_VAL }
      ]
    });

    // Bloque COMPARATIVA DEL ENCUENTRO
    resumenRows.push({ h: 12, cells: Array(4).fill({ v: '', s: XS.SPACER }) });
    resumenMerges.push(`A${resumenRows.length + 1}:B${resumenRows.length + 1}`);
    resumenRows.push({
      h: 26,
      cells: [
        { v: 'COMPARATIVA DEL ENCUENTRO', s: XS.SECTION_HDR },
        { v: '', s: XS.SECTION_HDR },
        { v: settings.teamName || 'Nuestro Equipo', s: XS.TH },
        { v: match.opponentName || 'Rival', s: XS.TH }
      ]
    });

    const compRows = [
      ['Goles totales', team.goalsFor, team.goalsAgainst, true],
      ['Goles 1.ª Parte', team.goalsForH1, team.goalsAgainstH1, false],
      ['Goles 2.ª Parte', team.goalsForH2, team.goalsAgainstH2, false],
      ['Faltas 1.ª Parte', team.foulsAgainstH1, team.foulsForH1, false],
      ['Faltas 2.ª Parte', team.foulsAgainstH2, team.foulsForH2, false],
      ['Faltas totales', ourFoulsTot, oppFoulsTot, true],
      ['Córners', team.cornersFor, team.cornersAgainst, false]
    ];
    compRows.forEach(([label, v1, v2, isEmph], idx) => {
      const z = idx % 2 === 1;
      const lblStyle = isEmph ? XS.EMPH_LABEL : z ? XS.ZEBRA_TEXT : XS.CELL;
      const valStyle = isEmph ? XS.EMPH_VAL : z ? XS.ZEBRA_NUM : XS.CELL_NUM;
      resumenMerges.push(`A${resumenRows.length + 1}:B${resumenRows.length + 1}`);
      resumenRows.push({
        h: 23,
        cells: [
          { v: label, s: lblStyle },
          { v: '', s: lblStyle },
          { v: v1, s: valStyle },
          { v: v2, s: valStyle }
        ]
      });
    });

    // Bloque RENDIMIENTO DEL EQUIPO
    resumenRows.push({ h: 12, cells: Array(4).fill({ v: '', s: XS.SPACER }) });
    resumenMerges.push(`A${resumenRows.length + 1}:B${resumenRows.length + 1}`);
    resumenRows.push({
      h: 26,
      cells: [
        { v: 'RENDIMIENTO DEL EQUIPO', s: XS.SECTION_HDR },
        { v: '', s: XS.SECTION_HDR },
        { v: 'TOTAL', s: XS.TH },
        { v: 'DETALLE', s: XS.TH }
      ]
    });

    const teamMetrics = [
      ['Pases acertados', team.passesOk, passTot > 0 ? `${passPct}% de acierto` : '—'],
      ['Pases fallados', team.passesFail, passTot > 0 ? `de ${passTot} pases` : '—'],
      ['Pérdidas de balón', team.turnovers, '—'],
      ...(possession && possession.totalMs > 0
        ? [[
            'Posesión estimada (Nos. / Rival)',
            `${possession.usPct}% - ${possession.oppPct}%`,
            `${global.FutsalTimer.formatElapsedClock(possession.usMs)} vs ${global.FutsalTimer.formatElapsedClock(possession.oppMs)}`
          ]]
        : []),
      ['Tiros a puerta', team.shotsOn, shotTot > 0 ? `${shotPct}% a puerta` : '—'],
      ['Tiros fuera', team.shotsOff, shotTot > 0 ? `de ${shotTot} tiros` : '—'],
      ['Regates con éxito', team.dribbleOk, '—'],
      ['Recuperaciones', team.recoveries, '—'],
      ['Paradas de portero', team.saves, '—'],
      ['Tarjetas (Amarillas / Rojas)', `${team.yellow} / ${team.red}`, '—']
    ];
    teamMetrics.forEach(([label, val, detail], idx) => {
      const z = idx % 2 === 1;
      const lblStyle = z ? XS.ZEBRA_TEXT : XS.CELL;
      const valStyle = z ? XS.ZEBRA_NUM : XS.CELL_NUM;
      resumenMerges.push(`A${resumenRows.length + 1}:B${resumenRows.length + 1}`);
      resumenRows.push({
        h: 23,
        cells: [
          { v: label, s: lblStyle },
          { v: '', s: lblStyle },
          { v: val, s: valStyle },
          { v: detail, s: valStyle }
        ]
      });
    });

    const sheet1 = buildWorksheetXml(resumenRows, {
      colWidths: [24, 24, 24, 24],
      merges: resumenMerges,
      showGridLines: false
    });

    // Hoja 2: Jugadores
    const sheet2 = buildExcelPlayerSheet(
      `ESTADÍSTICAS POR JUGADOR  ·  ${match.title} vs ${match.opponentName}`,
      rows,
      team,
      { isSeason: false }
    );

    // Hoja 3: Cronología
    const tlMerges = ['A1:E1'];
    const tlRows = [
      { h: 34, cells: [{ v: `CRONOLOGÍA DEL PARTIDO  ·  ${match.title}  (${settings.teamName} vs ${match.opponentName})`, s: XS.BANNER }, ...Array(4).fill({ v: '', s: XS.BANNER })] },
      { h: 28, cells: ['Parte / Minuto', 'Evento', 'Protagonista', 'Asist. / Sale', 'Detalle'].map((h) => ({ v: h, s: XS.TH })) }
    ];

    if (timeline.length === 0) {
      tlMerges.push('A3:E3');
      tlRows.push({ h: 26, cells: [{ v: 'No hay eventos registrados en la cronología de este partido.', s: XS.CELL }, ...Array(4).fill({ v: '', s: XS.CELL })] });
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
        const cText = z ? XS.ZEBRA_TEXT : XS.CELL;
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
            { v: ev.excelOther || '—', s: cText },
            { v: stripHashFromNumber(ev.excelDetail) || '—', s: ev.excelDetail && ev.excelDetail !== '—' ? cDetail : cCenter }
          ]
        });
      });
    }

    const sheet3 = buildWorksheetXml(tlRows, {
      colWidths: [15, 24, 22, 22, 28],
      merges: tlMerges,
      freeze: { xSplit: 0, ySplit: 2, topLeftCell: 'A3' },
      showGridLines: false
    });

    const xlsxBytes = buildXlsxBytes([
      { name: 'Resumen', xml: sheet1 },
      { name: 'Jugadores', xml: sheet2 },
      { name: 'Cronología', xml: sheet3 }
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
    setTimeout(() => URL.revokeObjectURL(url), 1500);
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
        opts.onPdf();
        closeModal();
        showToast(opts.pdfToast);
      });
    }
    if (excelBtn) {
      excelBtn.addEventListener('click', () => {
        opts.onExcel();
        closeModal();
        showToast(opts.excelToast);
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
      pdfDesc: 'Maquetación A4 lista para imprimir o compartir (estadísticas y acta)',
      excelDesc: 'Libro editable con 3 hojas: Resumen, Jugadores y Cronología',
      pdfToast: 'Informe PDF descargado',
      excelToast: 'Informe Excel (.xlsx) descargado',
      onPdf: () => downloadMatchPDF(match),
      onExcel: () => downloadMatchExcel(match)
    });
  }

  function computeSeasonRecord(matches) {
    let played = 0;
    let wins = 0;
    let draws = 0;
    let losses = 0;
    (matches || []).forEach((m) => {
      const live = m.liveState || {};
      const hasScore = (live.teamScore || 0) > 0 || (live.opponentScore || 0) > 0;
      const isPlayed = m.status === 'finished' || m.status !== 'pre' || hasScore;
      if (!isPlayed) return;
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
    const record = computeSeasonRecord(matches);
    const pdfPct = (part, total) => (total > 0 ? `${pctNum(part, total)}%` : '—');
    const pdf = createPdfPageBuilder();
    const M = 32;
    const CW = pdf.W - M * 2;

    const DARK = '0.06 0.09 0.16';
    const MUTED = '0.28 0.34 0.42';
    const MUTED_NUM = '0.58 0.63 0.70';
    const WHITE = '1 1 1';
    const GREEN = '0.08 0.50 0.24';
    const GREEN_BG = '0.92 0.98 0.94';
    const RED = '0.72 0.11 0.11';
    const RED_BG = '0.99 0.94 0.94';
    const AMBER = '0.71 0.33 0.04';
    const BLUE = '0.15 0.39 0.92';
    const VIOLET = '0.43 0.16 0.85';
    const GOLD_TEXT = '0.81 0.66 0.31';
    const GOLD_BOX = '0.84 0.72 0.42';
    const GOLD_BORDER = '0.66 0.52 0.21';
    const BORDER = '0.80 0.84 0.88';
    const ZEBRA = '0.97 0.98 0.99';

    const passTot = team.passesOk + team.passesFail;
    const shotTot = team.shotsOn + team.shotsOff;
    const passPct = pctNum(team.passesOk, passTot);
    const shotPct = pctNum(team.shotsOn, shotTot);
    const goalDiff = team.goalsFor - team.goalsAgainst;

    pdf.newPage();

    // Cabecera superior con identidad del club en dorado mate
    pdf.rect(0, 0, pdf.W, 64, DARK);
    pdf.line(0, 64, pdf.W, 64, GOLD_BORDER, 1.4);

    // Cuadrado de equipación en dorado mate oscuro
    pdf.rect(M, 13, 38, 38, GOLD_BOX, GOLD_BORDER, 1.0);
    pdf.drawKit(M + 19, 20, settings.shirtColor, settings.shortsColor);

    pdf.text('FUTSAL LIVE · INFORME DE TEMPORADA', M + 48, 22, 8.2, true, '0.66 0.72 0.80');
    pdf.text(teamName, M + 48, 39, 14, true, GOLD_TEXT, 'left', 420);
    pdf.text(
      `${record.played} ${record.played === 1 ? 'partido disputado' : 'partidos disputados'}  ·  Generado ${formatDisplayDate(new Date().toISOString().slice(0, 10))}`,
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

    // 4 Tarjetas KPI de temporada
    let y = 74;
    const kpiGap = 8;
    const kpiW = (CW - kpiGap * 3) / 4;
    const seasonPoss = team.possession && team.possession.totalMs > 0 ? team.possession : null;
    const seasonUsPosPct = seasonPoss ? pctNum(seasonPoss.usMs, seasonPoss.totalMs) : 0;
    const seasonOppPosPct = seasonPoss ? 100 - seasonUsPosPct : 0;

    const kpis = [
      {
        title: 'GOLES (FAVOR / CONTRA)',
        val: `${team.goalsFor} / ${team.goalsAgainst}  (${goalDiff > 0 ? '+' + goalDiff : goalDiff})`,
        sub: `1.ª P: ${team.goalsForH1}-${team.goalsAgainstH1}  ·  2.ª P: ${team.goalsForH2}-${team.goalsAgainstH2}`
      },
      {
        title: 'PASES (% ACIERTO)',
        val: passTot > 0 ? `${passPct}%  (${team.passesOk}/${passTot})` : 'Sin registro',
        sub: seasonPoss
          ? `Fallados: ${team.passesFail} · Pérd: ${team.turnovers} · Pos. est: ${seasonUsPosPct}%-${seasonOppPosPct}%`
          : `Fallados: ${team.passesFail}  ·  Pérdidas: ${team.turnovers}`
      },
      {
        title: 'TIROS Y REGATES',
        val: shotTot > 0 ? `${team.shotsOn}/${shotTot} Tiros (${shotPct}%)` : '0 tiros registrados',
        sub: team.dribbleOk > 0 ? `Regates con éxito: ${team.dribbleOk}` : 'Sin regates registrados'
      },
      {
        title: 'DEFENSA Y PORTERÍA',
        val: `${team.recoveries} Rec. · ${team.saves} Par.`,
        sub: `Faltas: ${team.foulsAgainstH1 + team.foulsAgainstH2} nos. / ${team.foulsForH1 + team.foulsForH2} riv. · Córn: ${team.cornersFor}/${team.cornersAgainst}`
      }
    ];

    kpis.forEach((k, idx) => {
      const x = M + idx * (kpiW + kpiGap);
      pdf.rect(x, y, kpiW, 44, WHITE, BORDER, 0.7);
      pdf.text(k.title, x + 8, y + 12, 7, true, MUTED);
      pdf.text(k.val, x + 8, y + 27, 10, true, DARK, 'left', kpiW - 14);
      pdf.text(k.sub, x + 8, y + 39, 7.2, false, MUTED, 'left', kpiW - 14);
    });

    // Tira de 4 Líderes destacados
    y += 52;
    const pickTop = (metricFn, tieFn) => {
      let best = null;
      let bestVal = 0;
      let bestTie = -Infinity;
      rows.forEach((r) => {
        if (!r.player || r.player.deleted) return;
        const val = metricFn(r);
        const tie = tieFn ? tieFn(r) : r.totalMs;
        if (val > bestVal || (val === bestVal && val > 0 && tie > bestTie)) {
          best = r;
          bestVal = val;
          bestTie = tie;
        }
      });
      return bestVal > 0 ? { row: best, val: bestVal } : null;
    };
    const topScorer = pickTop((r) => r.goals, (r) => r.assists);
    const topAssist = pickTop((r) => r.assists, (r) => r.goals);
    const topMinutes = pickTop((r) => r.totalMs, (r) => r.matchesPlayed);
    const topRec = pickTop((r) => r.recoveries, (r) => r.totalMs);

    const leaders = [
      {
        title: 'MÁXIMO GOLEADOR',
        accent: BLUE,
        name: topScorer ? `${topScorer.row.player.number} ${topScorer.row.player.name}` : 'Sin goles',
        stat: topScorer ? `${topScorer.val} ${topScorer.val === 1 ? 'gol' : 'goles'}` : '—'
      },
      {
        title: 'MÁXIMO ASISTENTE',
        accent: GREEN,
        name: topAssist ? `${topAssist.row.player.number} ${topAssist.row.player.name}` : 'Sin asistencias',
        stat: topAssist ? `${topAssist.val} asist.` : '—'
      },
      {
        title: 'MÁS MINUTOS',
        accent: DARK,
        name: topMinutes ? `${topMinutes.row.player.number} ${topMinutes.row.player.name}` : 'Sin datos',
        stat: topMinutes ? global.FutsalTimer.formatElapsedClock(topMinutes.val) : '—'
      },
      {
        title: 'MÁS RECUPERACIONES',
        accent: VIOLET,
        name: topRec ? `${topRec.row.player.number} ${topRec.row.player.name}` : 'Sin datos',
        stat: topRec ? `${topRec.val} rec.` : '—'
      }
    ];

    leaders.forEach((ld, idx) => {
      const lx = M + idx * (kpiW + kpiGap);
      pdf.rect(lx, y, kpiW, 34, ZEBRA, BORDER, 0.7);
      pdf.rect(lx, y, 3.2, 34, ld.accent);
      pdf.text(ld.title, lx + 9, y + 12, 6.8, true, MUTED);
      pdf.text(ld.name, lx + 9, y + 26, 9, true, DARK, 'left', kpiW - 58);
      pdf.text(ld.stat, lx + kpiW - 8, y + 26, 8.8, true, ld.accent, 'right');
    });

    y += 48;
    pdf.text('RENDIMIENTO POR JUGADOR (ACUMULADO DE TEMPORADA)', M, y, 9.8, true, DARK);
    y += 7;

    const cols = [
      { key: 'num', label: 'Dor', w: 22, align: 'center' },
      { key: 'name', label: 'Jugador', w: 92, align: 'left' },
      { key: 'pj', label: 'PJ', w: 22, align: 'center' },
      { key: 'min', label: 'Min', w: 34, align: 'center' },
      { key: 'pm', label: '+/-', w: 26, align: 'center' },
      { key: 'g', label: 'G', w: 22, align: 'center' },
      { key: 'a', label: 'A', w: 22, align: 'center' },
      { key: 'pok', label: 'P+', w: 28, align: 'center' },
      { key: 'pf', label: 'P-', w: 26, align: 'center' },
      { key: 'pp', label: '%P', w: 30, align: 'center' },
      { key: 'per', label: 'Per', w: 26, align: 'center' },
      { key: 'son', label: 'TP', w: 24, align: 'center' },
      { key: 'sof', label: 'TF', w: 24, align: 'center' },
      { key: 'sp', label: '%T', w: 30, align: 'center' },
      { key: 'dok', label: 'R+', w: 24, align: 'center' },
      { key: 'rec', label: 'Rec', w: 26, align: 'center' },
      { key: 'fc', label: 'FC', w: 24, align: 'center' },
      { key: 'fr', label: 'FR', w: 24, align: 'center' },
      { key: 'ta', label: 'TA', w: 22, align: 'center' },
      { key: 'tr', label: 'TR', w: 22, align: 'center' },
      { key: 'par', label: 'Par', w: 26, align: 'center' },
      { key: 'enc', label: 'Enc', w: 26, align: 'center' }
    ];
    const usedW = cols.reduce((acc, col) => acc + col.w, 0);
    cols[1].w += CW - usedW;

    const drawHeader = (topY) => {
      pdf.rect(M, topY, CW, 17, DARK);
      let cx = M;
      cols.forEach((col) => {
        const tx = col.align === 'center' ? cx + col.w / 2 : cx + 4;
        pdf.text(col.label, tx, topY + 11.5, 7.5, true, WHITE, col.align);
        cx += col.w;
      });
      return topY + 17;
    };

    const drawRow = (vals, topY, isTotal, isEven) => {
      const bg = isTotal ? '0.89 0.91 0.94' : isEven ? ZEBRA : WHITE;
      const rowH = 15.5;
      pdf.rect(M, topY, CW, rowH, bg, BORDER, 0.4);
      let cx = M;
      cols.forEach((col) => {
        const val = vals[col.key];
        let color = DARK;
        const isMutedZero =
          !isTotal &&
          col.key !== 'num' &&
          col.key !== 'name' &&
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
        const tx = col.align === 'center' ? cx + col.w / 2 : cx + 4;
        const isBoldCell = isTotal || col.key === 'num' || ((col.key === 'g' || col.key === 'a') && Number(val) > 0);
        pdf.text(String(val), tx, topY + 10.8, 7.5, isBoldCell, color, col.align, col.w - 4);
        cx += col.w;
      });
      return topY + rowH;
    };

    y = drawHeader(y);

    rows.forEach((r, idx) => {
      if (y + 18 > pdf.H - 34) {
        pdf.newPage();
        y = 34;
        pdf.text('RENDIMIENTO POR JUGADOR (continuación)', M, y, 10, true, DARK);
        y += 8;
        y = drawHeader(y);
      }
      y = drawRow(
        {
          num: r.player.number,
          name: r.player.name,
          pj: r.matchesPlayed,
          min: global.FutsalTimer.formatElapsedClock(r.totalMs),
          pm: r.plusMinus > 0 ? `+${r.plusMinus}` : String(r.plusMinus),
          g: r.goals,
          a: r.assists,
          pok: r.passesOk,
          pf: r.passesFail,
          pp: pdfPct(r.passesOk, r.passesOk + r.passesFail),
          per: r.turnovers,
          son: r.shotsOn,
          sof: r.shotsOff,
          sp: pdfPct(r.shotsOn, r.shotsOn + r.shotsOff),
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
        idx % 2 === 1
      );
    });

    // Fila Total Equipo
    if (y + 18 > pdf.H - 34) {
      pdf.newPage();
      y = 34;
      y = drawHeader(y);
    }
    const totAssists = rows.reduce((a, r) => a + r.assists, 0);
    const totFc = rows.reduce((a, r) => a + r.foulsCommitted, 0);
    const totFr = rows.reduce((a, r) => a + r.foulsReceived, 0);
    const totTa = rows.reduce((a, r) => a + r.yellow, 0);
    const totTr = rows.reduce((a, r) => a + r.red, 0);
    y = drawRow(
      {
        num: '',
        name: 'TOTAL EQUIPO',
        pj: record.played,
        min: '—',
        pm: goalDiff > 0 ? `+${goalDiff}` : String(goalDiff),
        g: team.goalsFor,
        a: totAssists,
        pok: team.passesOk,
        pf: team.passesFail,
        pp: pdfPct(team.passesOk, passTot),
        per: team.turnovers,
        son: team.shotsOn,
        sof: team.shotsOff,
        sp: pdfPct(team.shotsOn, shotTot),
        dok: team.dribbleOk,
        rec: team.recoveries,
        fc: totFc,
        fr: totFr,
        ta: totTa,
        tr: totTr,
        par: team.saves,
        enc: team.goalsAgainst
      },
      y,
      true,
      false
    );

    // Caja de glosario con explicación de +/-
    const legendBoxH = 42;
    if (y + 8 + legendBoxH > pdf.H - 28) {
      pdf.newPage();
      y = 34;
    } else {
      y += 8;
    }
    pdf.rect(M, y, CW, legendBoxH, ZEBRA, BORDER, 0.5);
    pdf.text(
      '+/- : Balance de goles con el jugador en pista (diferencia entre goles marcados y encajados mientras está en juego).',
      M + 8,
      y + 11.5,
      7.4,
      true,
      DARK,
      'left',
      CW - 16
    );
    pdf.text(
      'Ataque y pases: Dor = Dorsal · PJ = Partidos · G = Goles · A = Asistencias · P+/P- = Pases OK/Fall. · %P = % Pase · Per = Pérdidas · TP/TF = Tiro Puerta/Fuera · %T = % Tiro',
      M + 8,
      y + 23.5,
      6.9,
      false,
      MUTED,
      'left',
      CW - 16
    );
    pdf.text(
      'Regate y defensa: R+ = Regates con éxito · Rec = Recuperaciones · FC/FR = Faltas Com./Rec. · TA/TR = Amarillas/Rojas · Par/Enc = Paradas/Encajados',
      M + 8,
      y + 35,
      6.9,
      false,
      MUTED,
      'left',
      CW - 16
    );
    y += legendBoxH;

    // Historial de partidos (en Página 1 si cabe, o en Página 2 cuando hay muchos encuentros)
    const matchList = matches || [];
    const matchRowH = 15;
    const neededMatchBlockH = 18 + 16 + Math.max(1, matchList.length) * matchRowH;
    if (y + 12 + neededMatchBlockH <= pdf.H - 28) {
      y += 12;
    } else {
      pdf.newPage();
      pdf.rect(0, 0, pdf.W, 44, DARK);
      pdf.line(0, 44, pdf.W, 44, GOLD_BORDER, 1.2);
      pdf.text(`HISTORIAL DE PARTIDOS · ${teamName}`, M, 27, 12, true, GOLD_TEXT);
      pdf.text(`Partidos registrados: ${matchList.length}`, pdf.W - M, 27, 9, false, '0.80 0.84 0.90', 'right');
      y = 54;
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
    } else {
      matchList.forEach((m, idx) => {
        if (y + matchRowH > pdf.H - 28) {
          pdf.newPage();
          y = 34;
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
          venue: m.venue === 'away' ? 'Visitante' : 'Local',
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
    const record = computeSeasonRecord(matches);
    const passTot = team.passesOk + team.passesFail;
    const shotTot = team.shotsOn + team.shotsOff;
    const passPct = pctNum(team.passesOk, passTot);
    const shotPct = pctNum(team.shotsOn, shotTot);
    const goalDiff = team.goalsFor - team.goalsAgainst;

    // Hoja 1: Resumen Temporada (4 columnas simétricas centradas)
    const resumenMerges = ['A1:D1', 'A2:D2'];
    const diffStyle = goalDiff > 0 ? XS.KPI_VAL_POS : goalDiff < 0 ? XS.KPI_VAL_NEG : XS.KPI_VAL;
    const resumenRows = [
      { h: 36, cells: [{ v: 'FUTSAL LIVE · INFORME DE TEMPORADA', s: XS.BANNER }, { v: '', s: XS.BANNER }, { v: '', s: XS.BANNER }, { v: '', s: XS.BANNER }] },
      { h: 24, cells: [{ v: `${teamName}  ·  ${record.played} partidos  (${record.wins}V · ${record.draws}E · ${record.losses}D)`, s: XS.SUBBANNER }, { v: '', s: XS.SUBBANNER }, { v: '', s: XS.SUBBANNER }, { v: '', s: XS.SUBBANNER }] },
      { h: 10, cells: Array(4).fill({ v: '', s: XS.SPACER }) },
      {
        h: 22,
        cells: [
          { v: 'PARTIDOS / RECORD', s: XS.KPI_HDR },
          { v: 'GOLES FAVOR / CONTRA', s: XS.KPI_HDR },
          { v: 'DIFERENCIA', s: XS.KPI_HDR },
          { v: 'ACIERTO DE PASE', s: XS.KPI_HDR }
        ]
      },
      {
        h: 32,
        cells: [
          { v: `${record.played} PJ (${record.wins}V · ${record.draws}E · ${record.losses}D)`, s: XS.KPI_VAL },
          { v: `${team.goalsFor} - ${team.goalsAgainst}`, s: XS.KPI_VAL },
          { v: `${goalDiff > 0 ? '+' : ''}${goalDiff}`, s: diffStyle },
          { v: passTot > 0 ? `${passPct}% (${team.passesOk}/${passTot})` : '0% (0/0)', s: XS.KPI_VAL }
        ]
      },
      { h: 12, cells: Array(4).fill({ v: '', s: XS.SPACER }) }
    ];

    resumenMerges.push(`A${resumenRows.length + 1}:B${resumenRows.length + 1}`);
    resumenRows.push({
      h: 26,
      cells: [
        { v: 'INDICADOR DE TEMPORADA', s: XS.SECTION_HDR },
        { v: '', s: XS.SECTION_HDR },
        { v: 'TOTAL', s: XS.TH },
        { v: 'DETALLE', s: XS.TH }
      ]
    });

    const seasonPossXls = team.possession && team.possession.totalMs > 0 ? team.possession : null;
    const seasonUsPosPctXls = seasonPossXls ? pctNum(seasonPossXls.usMs, seasonPossXls.totalMs) : 0;

    const seasonMetrics = [
      ['Goles 1.ª Parte (Favor / Contra)', `${team.goalsForH1} - ${team.goalsAgainstH1}`, '—'],
      ['Goles 2.ª Parte (Favor / Contra)', `${team.goalsForH2} - ${team.goalsAgainstH2}`, '—'],
      ['Pases acertados', team.passesOk, passTot > 0 ? `${passPct}% de acierto` : '—'],
      ['Pases fallados', team.passesFail, passTot > 0 ? `de ${passTot} pases` : '—'],
      ['Pérdidas de balón', team.turnovers, '—'],
      ...(seasonPossXls
        ? [[
            'Posesión estimada (Nos. / Rival)',
            `${seasonUsPosPctXls}% - ${100 - seasonUsPosPctXls}%`,
            `${seasonPossXls.matches} ${seasonPossXls.matches === 1 ? 'partido' : 'partidos'} con pases`
          ]]
        : []),
      ['Tiros a puerta', team.shotsOn, shotTot > 0 ? `${shotPct}% a puerta` : '—'],
      ['Tiros fuera', team.shotsOff, shotTot > 0 ? `de ${shotTot} tiros` : '—'],
      ['Regates con éxito', team.dribbleOk, '—'],
      ['Recuperaciones', team.recoveries, '—'],
      ['Paradas de portero', team.saves, '—'],
      ['Faltas cometidas (Nosotros)', team.foulsAgainstH1 + team.foulsAgainstH2, `1.ª: ${team.foulsAgainstH1} · 2.ª: ${team.foulsAgainstH2}`],
      ['Faltas recibidas (Rival)', team.foulsForH1 + team.foulsForH2, `1.ª: ${team.foulsForH1} · 2.ª: ${team.foulsForH2}`],
      ['Córners (Favor / Contra)', `${team.cornersFor} / ${team.cornersAgainst}`, '—'],
      ['Tarjetas (Amarillas / Rojas)', `${team.yellow || 0} / ${team.red || 0}`, '—']
    ];
    seasonMetrics.forEach(([label, val, detail], idx) => {
      const z = idx % 2 === 1;
      const lblStyle = z ? XS.ZEBRA_TEXT : XS.CELL;
      const valStyle = z ? XS.ZEBRA_NUM : XS.CELL_NUM;
      resumenMerges.push(`A${resumenRows.length + 1}:B${resumenRows.length + 1}`);
      resumenRows.push({
        h: 23,
        cells: [
          { v: label, s: lblStyle },
          { v: '', s: lblStyle },
          { v: val, s: valStyle },
          { v: detail, s: valStyle }
        ]
      });
    });

    const sheet1 = buildWorksheetXml(resumenRows, {
      colWidths: [24, 24, 24, 24],
      merges: resumenMerges,
      showGridLines: false
    });

    // Hoja 2: Jugadores
    const sheet2 = buildExcelPlayerSheet(
      `ESTADÍSTICAS DE TEMPORADA  ·  ${teamName}`,
      rows,
      team,
      { isSeason: true, playedMatches: record.played }
    );

    // Hoja 3: Partidos
    const matchRows = [
      { h: 34, cells: [{ v: `HISTORIAL DE PARTIDOS  ·  ${teamName}`, s: XS.BANNER }, ...Array(7).fill({ v: '', s: XS.BANNER })] },
      { h: 28, cells: ['Jornada', 'Fecha', 'Condición', 'Rival', 'Estado', 'GF', 'GC', 'Resultado'].map((h) => ({ v: h, s: XS.TH })) }
    ];
    (matches || []).forEach((m, idx) => {
      const z = idx % 2 === 1;
      const cCenter = z ? XS.ZEBRA_NUM : XS.CELL_NUM;
      const cText = z ? XS.ZEBRA_TEXT : XS.CELL;
      const live = m.liveState || {};
      const gf = live.teamScore || 0;
      const ga = live.opponentScore || 0;
      const isFin = m.status === 'finished';
      const resLabel = !isFin ? '—' : gf > ga ? 'Victoria' : gf < ga ? 'Derrota' : 'Empate';
      const resStyle = !isFin ? cCenter : gf > ga ? XS.EVT_GREEN : gf < ga ? XS.EVT_RED : XS.EVT_BLUE;
      matchRows.push({
        h: 24,
        cells: [
          { v: m.title, s: cText },
          { v: formatDisplayDate(m.date), s: cCenter },
          { v: m.venue === 'away' ? 'Visitante' : 'Local', s: cCenter },
          { v: m.opponentName, s: cText },
          { v: isFin ? 'Finalizado' : m.status === 'pre' ? 'Pendiente' : 'En curso', s: cCenter },
          { v: gf, s: cCenter },
          { v: ga, s: cCenter },
          { v: resLabel, s: resStyle }
        ]
      });
    });

    const sheet3 = buildWorksheetXml(matchRows, {
      colWidths: [18, 14, 13, 24, 14, 9, 9, 14],
      merges: ['A1:H1'],
      freeze: { xSplit: 0, ySplit: 2, topLeftCell: 'A3' },
      showGridLines: false
    });

    const xlsxBytes = buildXlsxBytes([
      { name: 'Resumen', xml: sheet1 },
      { name: 'Jugadores', xml: sheet2 },
      { name: 'Partidos', xml: sheet3 }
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
      excelDesc: 'Libro editable con 3 hojas: Resumen, Jugadores y Partidos',
      pdfToast: 'Informe de temporada PDF descargado',
      excelToast: 'Informe de temporada Excel (.xlsx) descargado',
      onPdf: () => downloadSeasonPDF(dataset, matches),
      onExcel: () => downloadSeasonExcel(dataset, matches)
    });
  }

  global.FutsalReport = {
    buildMatchReport,
    downloadMatchPDF,
    downloadMatchExcel,
    openDownloadModal,
    downloadSeasonPDF,
    downloadSeasonExcel,
    openSeasonDownloadModal
  };
})(window);

(function (global) {
  'use strict';

  const EVENT_TEXT_LABELS = {
    goal: 'Gol',
    goal_conceded: 'Gol encajado',
    shot_on: 'Tiro a puerta',
    shot_off: 'Tiro fuera',
    dribble_ok: 'Regate con éxito',
    dribble_fail: 'Regate fallado',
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

  function pctNum(part, total) {
    if (!total) return 0;
    return Math.round((part / total) * 100);
  }

  function formatPlayerText(id) {
    if (!id) return '—';
    const pl = global.FutsalState.getPlayerById(id);
    if (!pl) return 'Jugador eliminado';
    return `#${pl.number} ${pl.name}`;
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
          dribbleFail: 0,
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
      dribbleFail: 0,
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
      } else if (ev.type === 'dribble_fail') {
        team.dribbleFail += 1;
        if (pr) pr.dribbleFail += 1;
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
        detail = ev.note || 'Tiempo muerto';
      } else {
        detail = formatPlayerText(ev.playerId) + (ev.note ? ` · ${ev.note}` : '');
      }

      return {
        half: ev.half === 2 ? '2.ª Parte' : '1.ª Parte',
        minute: global.FutsalTimer.formatMatchMinute(ev.half, ev.elapsedSec || 0),
        remaining: global.FutsalTimer.formatClock(ev.remainingMs || 0),
        type: ev.type,
        label: EVENT_TEXT_LABELS[ev.type] || ev.type,
        player: ev.type === 'sub' ? formatPlayerText(ev.playerInId) : formatPlayerText(ev.playerId),
        other:
          ev.type === 'sub'
            ? formatPlayerText(ev.playerOutId)
            : ev.type === 'goal'
            ? formatPlayerText(ev.assistPlayerId)
            : '',
        detail,
        note: ev.note || ''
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

    return {
      match,
      settings,
      durationMin,
      resultText,
      team,
      timeouts: {
        teamUsed: (timeouts.teamH1 ? 1 : 0) + (timeouts.teamH2 ? 1 : 0),
        oppUsed: (timeouts.oppH1 ? 1 : 0) + (timeouts.oppH2 ? 1 : 0),
        teamH1: Boolean(timeouts.teamH1),
        teamH2: Boolean(timeouts.teamH2),
        oppH1: Boolean(timeouts.oppH1),
        oppH2: Boolean(timeouts.oppH2)
      },
      goalScorers,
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
    const { settings, team, timeouts, goalScorers, rows, timeline, durationMin, resultText } = data;
    const pdf = createPdfPageBuilder();
    const M = 32;
    const CW = pdf.W - M * 2;

    const DARK = '0.06 0.09 0.16';
    const MUTED = '0.28 0.34 0.42';
    const WHITE = '1 1 1';
    const GREEN = '0.08 0.50 0.24';
    const GREEN_BG = '0.92 0.98 0.94';
    const RED = '0.72 0.11 0.11';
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
          foulsTxt: `Faltas: ${team.foulsForH1 + team.foulsForH2} (${team.foulsForH1}+${team.foulsForH2}) · TM usados: ${timeouts.oppUsed}/2`,
          h1: team.goalsAgainstH1,
          h2: team.goalsAgainstH2
        }
      : {
          name: settings.teamName || 'Nuestro Equipo',
          shirt: settings.shirtColor,
          shorts: settings.shortsColor,
          score: team.goalsFor,
          foulsTxt: `Faltas: ${team.foulsAgainstH1 + team.foulsAgainstH2} (${team.foulsAgainstH1}+${team.foulsAgainstH2}) · TM usados: ${timeouts.teamUsed}/2`,
          h1: team.goalsForH1,
          h2: team.goalsForH2
        };
    const pdfRight = isAway
      ? {
          name: settings.teamName || 'Nuestro Equipo',
          shirt: settings.shirtColor,
          shorts: settings.shortsColor,
          score: team.goalsFor,
          foulsTxt: `Faltas: ${team.foulsAgainstH1 + team.foulsAgainstH2} (${team.foulsAgainstH1}+${team.foulsAgainstH2}) · TM usados: ${timeouts.teamUsed}/2`,
          h1: team.goalsForH1,
          h2: team.goalsForH2
        }
      : {
          name: match.opponentName || 'Rival',
          shirt: match.opponentColor,
          shorts: match.opponentShortsColor || '#111827',
          score: team.goalsAgainst,
          foulsTxt: `Faltas: ${team.foulsForH1 + team.foulsForH2} (${team.foulsForH1}+${team.foulsForH2}) · TM usados: ${timeouts.oppUsed}/2`,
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
    const passPct = pctNum(team.passesOk, team.passesOk + team.passesFail);
    const shotPct = pctNum(team.shotsOn, team.shotsOn + team.shotsOff);
    const dribPct = pctNum(team.dribbleOk, team.dribbleOk + team.dribbleFail);

    const kpis = [
      {
        title: 'PARCIALES Y CÓRNERS',
        big: `1.ª ${pdfLeft.h1}-${pdfRight.h1} · 2.ª ${pdfLeft.h2}-${pdfRight.h2}`,
        sub: `Córners: ${team.cornersFor} favor / ${team.cornersAgainst} contra`
      },
      {
        title: 'PASES (% ACIERTO)',
        big: `${passPct}%  (${team.passesOk}/${team.passesOk + team.passesFail})`,
        sub: `Fallados: ${team.passesFail} · Pérdidas: ${team.turnovers}`
      },
      {
        title: 'TIROS Y REGATES',
        big: `${team.shotsOn}/${team.shotsOn + team.shotsOff} Tiros (${shotPct}%)`,
        sub: `Regates: ${team.dribbleOk}/${team.dribbleOk + team.dribbleFail} (${dribPct}%)`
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
      { key: 'num', label: '#', w: 22, align: 'center' },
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
      { key: 'df', label: 'R-', w: 24, align: 'center' },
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
        if (col.key === 'pm' && typeof val === 'string') {
          if (val.startsWith('+')) color = GREEN;
          else if (val.startsWith('-')) color = RED;
        }
        const tx = col.align === 'center' ? cx + col.w / 2 : cx + 4;
        pdf.text(String(val), tx, topY + 11, 7.5, isTotal || col.key === 'g' || col.key === 'num', color, col.align, col.w - 4);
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
          pp: pctNum(r.passesOk, r.passesOk + r.passesFail) + '%',
          per: r.turnovers,
          son: r.shotsOn,
          sof: r.shotsOff,
          sp: pctNum(r.shotsOn, r.shotsOn + r.shotsOff) + '%',
          dok: r.dribbleOk,
          df: r.dribbleFail,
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
        pp: `${passPct}%`,
        per: team.turnovers,
        son: team.shotsOn,
        sof: team.shotsOff,
        sp: `${shotPct}%`,
        dok: team.dribbleOk,
        df: team.dribbleFail,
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

    // Leyenda abreviaturas
    y += 12;
    if (y < pdf.H - 40) {
      pdf.text(
        'Abrev.: G=Goles, A=Asistencias, P+/P-=Pases OK/Fall., Per=Pérdidas, TP/TF=Tiro Puerta/Fuera, R+/R-=Regates, Rec=Recup., FC/FR=Faltas Com./Rec., TA/TR=Tarjetas, Par=Paradas, Enc=Encajados',
        M,
        y,
        7,
        false,
        MUTED,
        'left',
        CW
      );
    }

    // Página siguiente: Acta / Cronología del Partido
    pdf.newPage();
    y = 38;
    pdf.rect(0, 0, pdf.W, 44, DARK);
    pdf.text(`ACTA CRONOLÓGICA · ${match.title} vs ${match.opponentName}`, M, 26, 12, true, WHITE);
    pdf.text(`Eventos registrados: ${timeline.length}`, pdf.W - M, 26, 9, false, '0.80 0.84 0.90', 'right');
    y = 58;

    const evCols = [
      { label: 'Parte / Minuto', w: 108 },
      { label: 'Reloj', w: 62 },
      { label: 'Evento', w: 155 },
      { label: 'Detalle', w: CW - 325 }
    ];

    const drawTimelineHeader = (topY) => {
      pdf.rect(M, topY, CW, 18, DARK);
      let cx = M;
      evCols.forEach((c) => {
        pdf.text(c.label, cx + 6, topY + 12, 8, true, WHITE);
        cx += c.w;
      });
      return topY + 18;
    };

    y = drawTimelineHeader(y);

    if (timeline.length === 0) {
      pdf.rect(M, y, CW, 24, WHITE, BORDER, 0.5);
      pdf.text('No hay eventos registrados en el acta de este partido.', M + 8, y + 15, 8.5, false, MUTED);
      y += 24;
    } else {
      timeline.forEach((ev, idx) => {
        if (y + 18 > pdf.H - 34) {
          pdf.newPage();
          y = 34;
          y = drawTimelineHeader(y);
        }
        const bg = ev.type === 'goal' ? GREEN_BG : idx % 2 === 1 ? ZEBRA : WHITE;
        pdf.rect(M, y, CW, 16, bg, BORDER, 0.4);
        let cx = M;
        pdf.text(ev.minute, cx + 6, y + 11, 8, true, DARK, 'left', evCols[0].w - 10);
        cx += evCols[0].w;
        pdf.text(ev.remaining, cx + 6, y + 11, 8, false, MUTED, 'left', evCols[1].w - 10);
        cx += evCols[1].w;
        const evColor =
          ev.type === 'goal' ? GREEN : ev.type === 'goal_conceded' || ev.type === 'card_red' ? RED : DARK;
        pdf.text(ev.label, cx + 6, y + 11, 8, ev.type === 'goal', evColor, 'left', evCols[2].w - 10);
        cx += evCols[2].w;
        pdf.text(ev.detail, cx + 6, y + 11, 8, false, DARK, 'left', evCols[3].w - 10);
        y += 16;
      });
    }

    // Notas del partido (si existen)
    const matchNotesText = String(match.notes || '').trim();
    if (matchNotesText) {
      const noteLines = [];
      matchNotesText.split(/\r?\n/).forEach((paragraph) => {
        const words = paragraph.trim().split(/\s+/).filter(Boolean);
        if (words.length === 0) {
          noteLines.push('');
          return;
        }
        let line = '';
        words.forEach((w) => {
          const cand = line ? `${line} ${w}` : w;
          if (cand.length > 102 && line) {
            noteLines.push(line);
            line = w;
          } else {
            line = cand;
          }
        });
        if (line) noteLines.push(line);
      });
      const boxH = 26 + noteLines.length * 12;
      if (y + 16 + boxH > pdf.H - 34) {
        pdf.newPage();
        y = 34;
      } else {
        y += 14;
      }
      pdf.rect(M, y, CW, 18, DARK);
      pdf.text('NOTAS DEL PARTIDO', M + 8, y + 12, 8.5, true, WHITE);
      y += 18;
      pdf.rect(M, y, CW, Math.max(24, noteLines.length * 12 + 10), ZEBRA, BORDER, 0.5);
      noteLines.forEach((ln, idx) => {
        if (ln) {
          pdf.text(ln, M + 8, y + 13 + idx * 12, 8.5, false, DARK, 'left', CW - 16);
        }
      });
      y += Math.max(24, noteLines.length * 12 + 10);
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

  function buildWorksheetXml(rowsData, colWidths) {
    const colsXml = colWidths
      ? `<cols>${colWidths
          .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
          .join('')}</cols>`
      : '';

    const rowsXml = rowsData
      .map((row, rIdx) => {
        const rNum = rIdx + 1;
        const cells = row
          .map((cell, cIdx) => {
            const ref = colLetters(cIdx) + rNum;
            const obj = cell !== null && typeof cell === 'object' && 'v' in cell ? cell : { v: cell, s: 0 };
            const styleAttr = obj.s ? ` s="${obj.s}"` : '';
            if (typeof obj.v === 'number' && Number.isFinite(obj.v)) {
              return `<c r="${ref}"${styleAttr} t="n"><v>${obj.v}</v></c>`;
            }
            return `<c r="${ref}"${styleAttr} t="inlineStr"><is><t>${xmlEsc(obj.v)}</t></is></c>`;
          })
          .join('');
        return `<row r="${rNum}">${cells}</row>`;
      })
      .join('');

    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  ${colsXml}
  <sheetData>${rowsXml}</sheetData>
</worksheet>`;
  }

  function downloadMatchExcel(match) {
    const data = buildMatchReport(match);
    const { settings, team, timeouts, goalScorers, rows, timeline, durationMin, resultText } = data;
    const passPct = pctNum(team.passesOk, team.passesOk + team.passesFail);
    const shotPct = pctNum(team.shotsOn, team.shotsOn + team.shotsOff);
    const dribPct = pctNum(team.dribbleOk, team.dribbleOk + team.dribbleFail);

    // Hoja 1: Resumen
    const isAwayXls = match.venue === 'away';
    const scoreStrXls = isAwayXls
      ? `${team.goalsAgainst} - ${team.goalsFor} (${resultText})`
      : `${team.goalsFor} - ${team.goalsAgainst} (${resultText})`;
    const resumenRows = [
      [{ v: 'FUTSAL LIVE — RESUMEN DEL PARTIDO', s: 1 }, { v: '', s: 1 }, { v: '', s: 1 }],
      [{ v: 'Competición / Jornada', s: 3 }, { v: match.title, s: 0 }, { v: '', s: 0 }],
      [{ v: 'Fecha', s: 3 }, { v: match.date, s: 0 }, { v: '', s: 0 }],
      [{ v: 'Condición', s: 3 }, { v: isAwayXls ? 'Visitante' : 'Local', s: 0 }, { v: '', s: 0 }],
      [{ v: 'Duración por parte (min)', s: 3 }, { v: durationMin, s: 5 }, { v: '', s: 0 }],
      [{ v: 'Nuestro Equipo', s: 3 }, { v: settings.teamName, s: 0 }, { v: '', s: 0 }],
      [{ v: 'Equipo Rival', s: 3 }, { v: match.opponentName, s: 0 }, { v: '', s: 0 }],
      [{ v: 'Resultado (Local - Visitante)', s: 3 }, { v: scoreStrXls, s: 4 }, { v: '', s: 0 }],
      [{ v: '', s: 0 }],
      [{ v: 'INDICADOR', s: 2 }, { v: settings.teamName, s: 2 }, { v: match.opponentName, s: 2 }],
      [{ v: 'Goles totales', s: 0 }, { v: team.goalsFor, s: 5 }, { v: team.goalsAgainst, s: 5 }],
      [{ v: 'Goles 1.ª Parte', s: 0 }, { v: team.goalsForH1, s: 5 }, { v: team.goalsAgainstH1, s: 5 }],
      [{ v: 'Goles 2.ª Parte', s: 0 }, { v: team.goalsForH2, s: 5 }, { v: team.goalsAgainstH2, s: 5 }],
      [{ v: 'Faltas 1.ª Parte', s: 0 }, { v: team.foulsAgainstH1, s: 5 }, { v: team.foulsForH1, s: 5 }],
      [{ v: 'Faltas 2.ª Parte', s: 0 }, { v: team.foulsAgainstH2, s: 5 }, { v: team.foulsForH2, s: 5 }],
      [{ v: 'Faltas Totales', s: 4 }, { v: team.foulsAgainstH1 + team.foulsAgainstH2, s: 4 }, { v: team.foulsForH1 + team.foulsForH2, s: 4 }],
      [{ v: 'Tiempos muertos usados', s: 0 }, { v: `${timeouts.teamUsed}/2`, s: 5 }, { v: `${timeouts.oppUsed}/2`, s: 5 }],
      [{ v: 'Córners', s: 0 }, { v: team.cornersFor, s: 5 }, { v: team.cornersAgainst, s: 5 }],
      [{ v: '', s: 0 }],
      [{ v: 'ESTADÍSTICAS OFENSIVAS / DEFENSIVAS', s: 2 }, { v: 'VALOR', s: 2 }, { v: 'DETALLE', s: 2 }],
      [{ v: 'Pases acertados', s: 0 }, { v: team.passesOk, s: 5 }, { v: `${passPct}% acierto`, s: 0 }],
      [{ v: 'Pases fallados', s: 0 }, { v: team.passesFail, s: 5 }, { v: '', s: 0 }],
      [{ v: 'Pérdidas de balón', s: 0 }, { v: team.turnovers, s: 5 }, { v: '', s: 0 }],
      [{ v: 'Tiros a puerta', s: 0 }, { v: team.shotsOn, s: 5 }, { v: `${shotPct}% a puerta`, s: 0 }],
      [{ v: 'Tiros fuera', s: 0 }, { v: team.shotsOff, s: 5 }, { v: '', s: 0 }],
      [{ v: 'Regates con éxito', s: 0 }, { v: team.dribbleOk, s: 5 }, { v: `${dribPct}% éxito`, s: 0 }],
      [{ v: 'Regates fallados', s: 0 }, { v: team.dribbleFail, s: 5 }, { v: '', s: 0 }],
      [{ v: 'Recuperaciones', s: 0 }, { v: team.recoveries, s: 5 }, { v: '', s: 0 }],
      [{ v: 'Paradas portero', s: 0 }, { v: team.saves, s: 5 }, { v: '', s: 0 }],
      [{ v: 'Tarjetas Amarillas / Rojas', s: 0 }, { v: `${team.yellow} / ${team.red}`, s: 5 }, { v: '', s: 0 }],
      [{ v: 'Goleadores', s: 3 }, { v: goalScorers.length ? goalScorers.join(' | ') : 'Sin goles', s: 0 }, { v: '', s: 0 }]
    ];
    if (String(match.notes || '').trim()) {
      resumenRows.push([
        { v: 'Notas del partido', s: 3 },
        { v: String(match.notes || '').trim(), s: 0 },
        { v: '', s: 0 }
      ]);
    }

    // Hoja 2: Jugadores
    const playerHeaders = [
      'Dorsal', 'Nombre', 'Demarcación', 'Rol', 'Minutos', 'Cambios', '+/-',
      'Goles', 'Asistencias', 'Pases OK', 'Pases Fall.', '% Pase', 'Pérdidas',
      'T. Puerta', 'T. Fuera', '% Tiro', 'Reg. OK', 'Reg. Fall.', '% Regate',
      'Recup.', 'F. Com.', 'F. Rec.', 'Amarillas', 'Rojas', 'Paradas', 'Encajados'
    ].map((h) => ({ v: h, s: 2 }));

    const playerRowsXml = [playerHeaders];
    rows.forEach((r) => {
      playerRowsXml.push([
        { v: Number(r.player.number) || r.player.number, s: 5 },
        { v: r.player.name, s: 0 },
        { v: r.player.position, s: 0 },
        { v: r.role, s: 0 },
        { v: global.FutsalTimer.formatElapsedClock(r.totalMs), s: 5 },
        { v: r.subsIn, s: 5 },
        { v: r.plusMinus, s: r.plusMinus > 0 ? 6 : r.plusMinus < 0 ? 7 : 5 },
        { v: r.goals, s: 5 },
        { v: r.assists, s: 5 },
        { v: r.passesOk, s: 5 },
        { v: r.passesFail, s: 5 },
        { v: `${pctNum(r.passesOk, r.passesOk + r.passesFail)}%`, s: 5 },
        { v: r.turnovers, s: 5 },
        { v: r.shotsOn, s: 5 },
        { v: r.shotsOff, s: 5 },
        { v: `${pctNum(r.shotsOn, r.shotsOn + r.shotsOff)}%`, s: 5 },
        { v: r.dribbleOk, s: 5 },
        { v: r.dribbleFail, s: 5 },
        { v: `${pctNum(r.dribbleOk, r.dribbleOk + r.dribbleFail)}%`, s: 5 },
        { v: r.recoveries, s: 5 },
        { v: r.foulsCommitted, s: 5 },
        { v: r.foulsReceived, s: 5 },
        { v: r.yellow, s: 5 },
        { v: r.red, s: 5 },
        { v: r.saves, s: 5 },
        { v: r.goalsConceded, s: 5 }
      ]);
    });

    playerRowsXml.push([
      { v: '', s: 4 },
      { v: 'TOTAL EQUIPO', s: 4 },
      { v: '', s: 4 },
      { v: `${rows.length} jug.`, s: 4 },
      { v: '—', s: 4 },
      { v: rows.reduce((a, r) => a + r.subsIn, 0), s: 4 },
      { v: team.goalsFor - team.goalsAgainst, s: 4 },
      { v: team.goalsFor, s: 4 },
      { v: rows.reduce((a, r) => a + r.assists, 0), s: 4 },
      { v: team.passesOk, s: 4 },
      { v: team.passesFail, s: 4 },
      { v: `${passPct}%`, s: 4 },
      { v: team.turnovers, s: 4 },
      { v: team.shotsOn, s: 4 },
      { v: team.shotsOff, s: 4 },
      { v: `${shotPct}%`, s: 4 },
      { v: team.dribbleOk, s: 4 },
      { v: team.dribbleFail, s: 4 },
      { v: `${dribPct}%`, s: 4 },
      { v: team.recoveries, s: 4 },
      { v: rows.reduce((a, r) => a + r.foulsCommitted, 0), s: 4 },
      { v: rows.reduce((a, r) => a + r.foulsReceived, 0), s: 4 },
      { v: team.yellow, s: 4 },
      { v: team.red, s: 4 },
      { v: team.saves, s: 4 },
      { v: team.goalsAgainst, s: 4 }
    ]);

    // Hoja 3: Cronología
    const timelineHeaders = [
      'Parte', 'Minuto corrido', 'Reloj restante', 'Evento', 'Jugador', 'Asistencia / Sale', 'Detalle', 'Nota'
    ].map((h) => ({ v: h, s: 2 }));
    const timelineRowsXml = [timelineHeaders];
    timeline.forEach((ev) => {
      timelineRowsXml.push([
        { v: ev.half, s: 0 },
        { v: ev.minute, s: 0 },
        { v: ev.remaining, s: 5 },
        { v: ev.label, s: ev.type === 'goal' ? 6 : 0 },
        { v: ev.player, s: 0 },
        { v: ev.other, s: 0 },
        { v: ev.detail, s: 0 },
        { v: ev.note, s: 0 }
      ]);
    });

    const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="5">
    <font><sz val="11"/><name val="Calibri"/><color rgb="FF0F172A"/></font>
    <font><b/><sz val="14"/><name val="Calibri"/><color rgb="FF0F172A"/></font>
    <font><b/><sz val="11"/><name val="Calibri"/><color rgb="FFFFFFFF"/></font>
    <font><b/><sz val="11"/><name val="Calibri"/><color rgb="FF15803D"/></font>
    <font><b/><sz val="11"/><name val="Calibri"/><color rgb="FFB91C1C"/></font>
  </fonts>
  <fills count="5">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF0F172A"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFCBD5E1"/></left>
      <right style="thin"><color rgb="FFCBD5E1"/></right>
      <top style="thin"><color rgb="FFCBD5E1"/></top>
      <bottom style="thin"><color rgb="FFCBD5E1"/></bottom>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="8">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="4" borderId="1" xfId="0" applyFill="1" applyBorder="1"/>
    <xf numFmtId="0" fontId="1" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>
    <xf numFmtId="0" fontId="3" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>
    <xf numFmtId="0" fontId="4" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>
  </cellXfs>
</styleSheet>`;

    const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet3.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`;

    const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

    const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Resumen" sheetId="1" r:id="rId1"/>
    <sheet name="Jugadores" sheetId="2" r:id="rId2"/>
    <sheet name="Cronología" sheetId="3" r:id="rId3"/>
  </sheets>
</workbook>`;

    const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/>
  <Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

    const sheet1 = buildWorksheetXml(resumenRows, [34, 28, 28]);
    const sheet2 = buildWorksheetXml(
      playerRowsXml,
      [8, 20, 14, 11, 10, 9, 7, 8, 11, 10, 11, 9, 9, 10, 10, 9, 9, 10, 9, 9, 9, 9, 10, 8, 9, 10]
    );
    const sheet3 = buildWorksheetXml(timelineRowsXml, [12, 18, 14, 22, 20, 20, 38, 24]);

    const xlsxBytes = buildZipStore([
      { name: '[Content_Types].xml', content: contentTypesXml },
      { name: '_rels/.rels', content: rootRelsXml },
      { name: 'xl/workbook.xml', content: workbookXml },
      { name: 'xl/_rels/workbook.xml.rels', content: workbookRelsXml },
      { name: 'xl/styles.xml', content: stylesXml },
      { name: 'xl/worksheets/sheet1.xml', content: sheet1 },
      { name: 'xl/worksheets/sheet2.xml', content: sheet2 },
      { name: 'xl/worksheets/sheet3.xml', content: sheet3 }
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

  function openDownloadModal(match) {
    if (!match) return;
    const { openModal, closeModal, escapeHtml, showToast } = global.FutsalUIKit;
    const teamName =
      (global.FutsalState && global.FutsalState.state && global.FutsalState.state.settings && global.FutsalState.state.settings.teamName) ||
      'Nuestro Equipo';

    const isAwayModal = match.venue === 'away';
    const modalMatchLine = isAwayModal
      ? `${escapeHtml(match.opponentName)} ${match.liveState.opponentScore} : ${match.liveState.teamScore} ${escapeHtml(teamName)}`
      : `${escapeHtml(teamName)} ${match.liveState.teamScore} : ${match.liveState.opponentScore} ${escapeHtml(match.opponentName)}`;

    openModal(`
      <h3 class="modal-title">Descargar informe del partido</h3>
      <p class="modal-desc">
        <strong>${escapeHtml(match.title)}</strong> (${isAwayModal ? 'Visitante' : 'Local'}) · ${modalMatchLine}
      </p>
      <div class="modal-stack-actions">
        <button type="button" class="btn btn-danger quick-pick-btn" id="btn-dl-pdf">
          📄 Descargar en PDF (.pdf)
        </button>
        <button type="button" class="btn btn-success quick-pick-btn" id="btn-dl-excel">
          📊 Descargar en Excel (.xlsx)
        </button>
        <button type="button" class="btn" id="btn-dl-cancel">Cancelar</button>
      </div>
    `);

    const cancelBtn = document.getElementById('btn-dl-cancel');
    const pdfBtn = document.getElementById('btn-dl-pdf');
    const excelBtn = document.getElementById('btn-dl-excel');

    if (cancelBtn) cancelBtn.addEventListener('click', closeModal);
    if (pdfBtn) {
      pdfBtn.addEventListener('click', () => {
        downloadMatchPDF(match);
        closeModal();
        showToast('📄 Informe PDF descargado');
      });
    }
    if (excelBtn) {
      excelBtn.addEventListener('click', () => {
        downloadMatchExcel(match);
        closeModal();
        showToast('📊 Informe Excel (.xlsx) descargado');
      });
    }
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
    const { team, rows } = dataset;
    const record = computeSeasonRecord(matches);
    const pdf = createPdfPageBuilder();
    const M = 32;
    const CW = pdf.W - M * 2;

    const DARK = '0.06 0.09 0.16';
    const MUTED = '0.28 0.34 0.42';
    const WHITE = '1 1 1';
    const GREEN = '0.08 0.50 0.24';
    const RED = '0.72 0.11 0.11';
    const BLUE = '0.15 0.39 0.92';
    const BORDER = '0.80 0.84 0.88';
    const ZEBRA = '0.97 0.98 0.99';

    const passPct = pctNum(team.passesOk, team.passesOk + team.passesFail);
    const shotPct = pctNum(team.shotsOn, team.shotsOn + team.shotsOff);
    const dribPct = pctNum(team.dribbleOk, team.dribbleOk + team.dribbleFail);
    const goalDiff = team.goalsFor - team.goalsAgainst;

    pdf.newPage();

    // Cabecera
    pdf.rect(0, 0, pdf.W, 64, DARK);
    pdf.text('FUTSAL LIVE · INFORME DE TEMPORADA', M, 24, 14, true, WHITE);
    pdf.text(
      `${settings.teamName || 'Nuestro Equipo'}  |  ${record.played} partidos disputados  |  Generado ${new Date().toISOString().slice(0, 10)}`,
      M,
      44,
      9.5,
      false,
      '0.80 0.84 0.90'
    );

    // Balance V-E-D arriba derecha
    pdf.rect(pdf.W - M - 134, 18, 134, 26, BLUE);
    pdf.text(`${record.wins}V · ${record.draws}E · ${record.losses}D`, pdf.W - M - 67, 35, 11, true, WHITE, 'center');

    // KPIs de temporada
    let y = 76;
    const kpiW = (CW - 24) / 4;
    const kpis = [
      {
        title: 'GOLES (FAVOR / CONTRA)',
        val: `${team.goalsFor} - ${team.goalsAgainst}`,
        sub: `Dif: ${goalDiff > 0 ? '+' + goalDiff : goalDiff} · 1.ª: ${team.goalsForH1}-${team.goalsAgainstH1} · 2.ª: ${team.goalsForH2}-${team.goalsAgainstH2}`
      },
      {
        title: 'PASES (% ACIERTO)',
        val: `${passPct}%`,
        sub: `${team.passesOk} OK / ${team.passesFail} fall. · Pérdidas: ${team.turnovers}`
      },
      {
        title: 'TIROS (% A PUERTA)',
        val: `${shotPct}%`,
        sub: `${team.shotsOn} a puerta / ${team.shotsOff} fuera · Regates: ${dribPct}%`
      },
      {
        title: 'DEFENSA Y DISCIPLINA',
        val: `${team.recoveries} Rec · ${team.saves} Par`,
        sub: `Faltas: ${team.foulsAgainstH1 + team.foulsAgainstH2} nos. / ${team.foulsForH1 + team.foulsForH2} riv. · Córn: ${team.cornersFor}/${team.cornersAgainst}`
      }
    ];

    kpis.forEach((k, idx) => {
      const x = M + idx * (kpiW + 8);
      pdf.rect(x, y, kpiW, 54, ZEBRA, BORDER, 0.7);
      pdf.text(k.title, x + 8, y + 14, 7.5, true, MUTED);
      pdf.text(k.val, x + 8, y + 33, 13, true, DARK);
      pdf.text(k.sub, x + 8, y + 46, 7.2, false, MUTED, 'left', kpiW - 14);
    });

    y += 68;
    pdf.text('RENDIMIENTO POR JUGADOR (ACUMULADO DE TEMPORADA)', M, y, 10, true, DARK);
    y += 8;

    const cols = [
      { key: 'num', label: '#', w: 22, align: 'center' },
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
      { key: 'df', label: 'R-', w: 24, align: 'center' },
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
      pdf.rect(M, topY, CW, 18, DARK);
      let cx = M;
      cols.forEach((col) => {
        const tx = col.align === 'center' ? cx + col.w / 2 : cx + 4;
        pdf.text(col.label, tx, topY + 12, 7.5, true, WHITE, col.align);
        cx += col.w;
      });
      return topY + 18;
    };

    const drawRow = (vals, topY, isTotal, isEven) => {
      const bg = isTotal ? '0.89 0.91 0.94' : isEven ? ZEBRA : WHITE;
      pdf.rect(M, topY, CW, 16, bg, BORDER, 0.4);
      let cx = M;
      cols.forEach((col) => {
        const val = vals[col.key];
        let color = DARK;
        if (col.key === 'pm' && typeof val === 'string') {
          if (val.startsWith('+')) color = GREEN;
          else if (val.startsWith('-')) color = RED;
        }
        const tx = col.align === 'center' ? cx + col.w / 2 : cx + 4;
        pdf.text(String(val), tx, topY + 11, 7.5, isTotal || col.key === 'g' || col.key === 'num', color, col.align, col.w - 4);
        cx += col.w;
      });
      return topY + 16;
    };

    y = drawHeader(y);

    rows.forEach((r, idx) => {
      if (y + 18 > pdf.H - 36) {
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
          pp: pctNum(r.passesOk, r.passesOk + r.passesFail) + '%',
          per: r.turnovers,
          son: r.shotsOn,
          sof: r.shotsOff,
          sp: pctNum(r.shotsOn, r.shotsOn + r.shotsOff) + '%',
          dok: r.dribbleOk,
          df: r.dribbleFail,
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

    const bytes = pdf.build();
    const safeTeam = (settings.teamName || 'equipo').replace(/\s+/g, '_');
    triggerBinaryDownload(bytes, `temporada_${safeTeam}_${new Date().toISOString().slice(0, 10)}.pdf`, 'application/pdf');
  }

  function downloadSeasonExcel(dataset, matches) {
    const settings = (global.FutsalState && global.FutsalState.state && global.FutsalState.state.settings) || {};
    const { team, rows } = dataset;
    const record = computeSeasonRecord(matches);
    const passPct = pctNum(team.passesOk, team.passesOk + team.passesFail);
    const shotPct = pctNum(team.shotsOn, team.shotsOn + team.shotsOff);
    const dribPct = pctNum(team.dribbleOk, team.dribbleOk + team.dribbleFail);

    // Hoja 1: Resumen Temporada
    const resumenRows = [
      [{ v: 'FUTSAL LIVE — ESTADÍSTICAS DE TEMPORADA', s: 1 }, { v: '', s: 1 }, { v: '', s: 1 }],
      [{ v: 'Equipo', s: 3 }, { v: settings.teamName || 'Nuestro Equipo', s: 0 }, { v: '', s: 0 }],
      [{ v: 'Partidos disputados', s: 3 }, { v: record.played, s: 5 }, { v: `${record.wins}V · ${record.draws}E · ${record.losses}D`, s: 0 }],
      [{ v: 'Goles a favor / en contra', s: 3 }, { v: `${team.goalsFor} - ${team.goalsAgainst}`, s: 4 }, { v: `Dif: ${team.goalsFor - team.goalsAgainst >= 0 ? '+' : ''}${team.goalsFor - team.goalsAgainst}`, s: 0 }],
      [{ v: '', s: 0 }],
      [{ v: 'INDICADOR', s: 2 }, { v: 'VALOR', s: 2 }, { v: 'DETALLE', s: 2 }],
      [{ v: 'Goles 1.ª Parte (F / C)', s: 0 }, { v: `${team.goalsForH1} - ${team.goalsAgainstH1}`, s: 5 }, { v: '', s: 0 }],
      [{ v: 'Goles 2.ª Parte (F / C)', s: 0 }, { v: `${team.goalsForH2} - ${team.goalsAgainstH2}`, s: 5 }, { v: '', s: 0 }],
      [{ v: 'Pases acertados', s: 0 }, { v: team.passesOk, s: 5 }, { v: `${passPct}% acierto`, s: 0 }],
      [{ v: 'Pases fallados', s: 0 }, { v: team.passesFail, s: 5 }, { v: '', s: 0 }],
      [{ v: 'Pérdidas de balón', s: 0 }, { v: team.turnovers, s: 5 }, { v: '', s: 0 }],
      [{ v: 'Tiros a puerta', s: 0 }, { v: team.shotsOn, s: 5 }, { v: `${shotPct}% a puerta`, s: 0 }],
      [{ v: 'Tiros fuera', s: 0 }, { v: team.shotsOff, s: 5 }, { v: '', s: 0 }],
      [{ v: 'Regates con éxito', s: 0 }, { v: team.dribbleOk, s: 5 }, { v: `${dribPct}% éxito`, s: 0 }],
      [{ v: 'Regates fallados', s: 0 }, { v: team.dribbleFail, s: 5 }, { v: '', s: 0 }],
      [{ v: 'Recuperaciones', s: 0 }, { v: team.recoveries, s: 5 }, { v: '', s: 0 }],
      [{ v: 'Paradas portero', s: 0 }, { v: team.saves, s: 5 }, { v: '', s: 0 }],
      [{ v: 'Faltas cometidas (Nos.)', s: 0 }, { v: team.foulsAgainstH1 + team.foulsAgainstH2, s: 5 }, { v: `1.ª: ${team.foulsAgainstH1} · 2.ª: ${team.foulsAgainstH2}`, s: 0 }],
      [{ v: 'Faltas rival', s: 0 }, { v: team.foulsForH1 + team.foulsForH2, s: 5 }, { v: `1.ª: ${team.foulsForH1} · 2.ª: ${team.foulsForH2}`, s: 0 }],
      [{ v: 'Córners (Favor / Contra)', s: 0 }, { v: `${team.cornersFor} / ${team.cornersAgainst}`, s: 5 }, { v: '', s: 0 }]
    ];

    // Hoja 2: Jugadores
    const playerHeaders = [
      'Dorsal', 'Jugador', 'Demarcación', 'PJ', 'Cambios', 'Minutos', '+/-',
      'Goles', 'Asist.', 'Pases OK', 'Pases Fall.', '% Pase', 'Pérdidas',
      'Tiros Puerta', 'Tiros Fuera', '% Tiro', 'Reg. OK', 'Reg. Fall.', '% Regate',
      'Recup.', 'F. Com.', 'F. Rec.', 'TA', 'TR', 'Paradas', 'Encaj.'
    ].map((h) => ({ v: h, s: 2 }));

    const playerRowsXml = [playerHeaders];
    rows.forEach((r) => {
      const pmStyle = r.plusMinus > 0 ? 6 : r.plusMinus < 0 ? 7 : 5;
      playerRowsXml.push([
        { v: r.player.number, s: 5 },
        { v: r.player.name, s: 0 },
        { v: r.player.position, s: 0 },
        { v: r.matchesPlayed, s: 5 },
        { v: r.subsIn, s: 5 },
        { v: global.FutsalTimer.formatElapsedClock(r.totalMs), s: 5 },
        { v: r.plusMinus > 0 ? `+${r.plusMinus}` : String(r.plusMinus), s: pmStyle },
        { v: r.goals, s: 5 },
        { v: r.assists, s: 5 },
        { v: r.passesOk, s: 5 },
        { v: r.passesFail, s: 5 },
        { v: `${pctNum(r.passesOk, r.passesOk + r.passesFail)}%`, s: 5 },
        { v: r.turnovers, s: 5 },
        { v: r.shotsOn, s: 5 },
        { v: r.shotsOff, s: 5 },
        { v: `${pctNum(r.shotsOn, r.shotsOn + r.shotsOff)}%`, s: 5 },
        { v: r.dribbleOk, s: 5 },
        { v: r.dribbleFail, s: 5 },
        { v: `${pctNum(r.dribbleOk, r.dribbleOk + r.dribbleFail)}%`, s: 5 },
        { v: r.recoveries, s: 5 },
        { v: r.foulsCommitted, s: 5 },
        { v: r.foulsReceived, s: 5 },
        { v: r.yellow, s: 5 },
        { v: r.red, s: 5 },
        { v: r.saves, s: 5 },
        { v: r.goalsConceded, s: 5 }
      ]);
    });

    // Hoja 3: Partidos
    const matchHeaders = ['Jornada', 'Fecha', 'Condición', 'Rival', 'Estado', 'Goles Favor', 'Goles Contra'].map((h) => ({ v: h, s: 2 }));
    const matchRowsXml = [matchHeaders];
    (matches || []).forEach((m) => {
      const live = m.liveState || {};
      matchRowsXml.push([
        { v: m.title, s: 0 },
        { v: m.date, s: 5 },
        { v: m.venue === 'away' ? 'Visitante' : 'Local', s: 5 },
        { v: m.opponentName, s: 0 },
        { v: m.status === 'finished' ? 'Finalizado' : m.status === 'pre' ? 'Pendiente' : 'En curso', s: 5 },
        { v: live.teamScore || 0, s: 5 },
        { v: live.opponentScore || 0, s: 5 }
      ]);
    });

    const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="5">
    <font><sz val="11"/><name val="Calibri"/><color rgb="FF0F172A"/></font>
    <font><b/><sz val="14"/><name val="Calibri"/><color rgb="FF0F172A"/></font>
    <font><b/><sz val="11"/><name val="Calibri"/><color rgb="FFFFFFFF"/></font>
    <font><b/><sz val="11"/><name val="Calibri"/><color rgb="FF15803D"/></font>
    <font><b/><sz val="11"/><name val="Calibri"/><color rgb="FFB91C1C"/></font>
  </fonts>
  <fills count="5">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF0F172A"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFCBD5E1"/></left>
      <right style="thin"><color rgb="FFCBD5E1"/></right>
      <top style="thin"><color rgb="FFCBD5E1"/></top>
      <bottom style="thin"><color rgb="FFCBD5E1"/></bottom>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="8">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="4" borderId="1" xfId="0" applyFill="1" applyBorder="1"/>
    <xf numFmtId="0" fontId="1" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>
    <xf numFmtId="0" fontId="3" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>
    <xf numFmtId="0" fontId="4" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>
  </cellXfs>
</styleSheet>`;

    const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet3.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`;

    const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

    const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Resumen" sheetId="1" r:id="rId1"/>
    <sheet name="Jugadores" sheetId="2" r:id="rId2"/>
    <sheet name="Partidos" sheetId="3" r:id="rId3"/>
  </sheets>
</workbook>`;

    const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/>
  <Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

    const sheet1 = buildWorksheetXml(resumenRows, [32, 20, 32]);
    const sheet2 = buildWorksheetXml(
      playerRowsXml,
      [8, 20, 14, 7, 9, 10, 8, 8, 8, 10, 11, 9, 10, 12, 11, 9, 9, 10, 10, 9, 9, 9, 7, 7, 9, 9]
    );
    const sheet3 = buildWorksheetXml(matchRowsXml, [16, 14, 13, 24, 14, 14, 14]);

    const xlsxBytes = buildZipStore([
      { name: '[Content_Types].xml', content: contentTypesXml },
      { name: '_rels/.rels', content: rootRelsXml },
      { name: 'xl/workbook.xml', content: workbookXml },
      { name: 'xl/_rels/workbook.xml.rels', content: workbookRelsXml },
      { name: 'xl/styles.xml', content: stylesXml },
      { name: 'xl/worksheets/sheet1.xml', content: sheet1 },
      { name: 'xl/worksheets/sheet2.xml', content: sheet2 },
      { name: 'xl/worksheets/sheet3.xml', content: sheet3 }
    ]);

    const safeTeam = (settings.teamName || 'equipo').replace(/\s+/g, '_');
    triggerBinaryDownload(
      xlsxBytes,
      `temporada_${safeTeam}_${new Date().toISOString().slice(0, 10)}.xlsx`,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
  }

  function openSeasonDownloadModal(dataset, matches) {
    const { openModal, closeModal, escapeHtml, showToast } = global.FutsalUIKit;
    const teamName =
      (global.FutsalState && global.FutsalState.state && global.FutsalState.state.settings && global.FutsalState.state.settings.teamName) ||
      'Nuestro Equipo';
    const record = computeSeasonRecord(matches);

    openModal(`
      <h3 class="modal-title">Exportar estadísticas de temporada</h3>
      <p class="modal-desc">
        <strong>${escapeHtml(teamName)}</strong> · ${record.played} ${record.played === 1 ? 'partido' : 'partidos'} (${record.wins}V · ${record.draws}E · ${record.losses}D)
      </p>
      <div class="modal-stack-actions">
        <button type="button" class="btn btn-danger quick-pick-btn" id="btn-season-dl-pdf">
          📄 Descargar en PDF (.pdf)
        </button>
        <button type="button" class="btn btn-success quick-pick-btn" id="btn-season-dl-excel">
          📊 Descargar en Excel (.xlsx)
        </button>
        <button type="button" class="btn" id="btn-season-dl-cancel">Cancelar</button>
      </div>
    `);

    const cancelBtn = document.getElementById('btn-season-dl-cancel');
    const pdfBtn = document.getElementById('btn-season-dl-pdf');
    const excelBtn = document.getElementById('btn-season-dl-excel');

    if (cancelBtn) cancelBtn.addEventListener('click', closeModal);
    if (pdfBtn) {
      pdfBtn.addEventListener('click', () => {
        downloadSeasonPDF(dataset, matches);
        closeModal();
        showToast('📄 Informe de temporada PDF descargado');
      });
    }
    if (excelBtn) {
      excelBtn.addEventListener('click', () => {
        downloadSeasonExcel(dataset, matches);
        closeModal();
        showToast('📊 Informe de temporada Excel (.xlsx) descargado');
      });
    }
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

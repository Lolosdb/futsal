(function (global) {
  'use strict';

  function sanitizeFilename(filename) {
    return String(filename || 'export')
      .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
      .replace(/\s+/g, '_');
  }

  function downloadBlob(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = sanitizeFilename(filename);
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 15000);
  }

  function exportJSON(data, filename) {
    const json = JSON.stringify(data, null, 2);
    downloadBlob(json, filename, 'application/json;charset=utf-8');
  }

  function escapeCsvCell(value) {
    const raw = value === null || value === undefined ? '' : String(value);
    const isSignedNumber = /^[+-]?\d+([.,]\d+)?$/.test(raw.trim());
    const str = !isSignedNumber && /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    if (/[;"\n\r,]/.test(str)) {
      return '"' + str.replace(/"/g, '""') + '"';
    }
    return str;
  }

  function exportCSV(headers, rows, filename) {
    const sep = ';';
    const lines = [headers.map(escapeCsvCell).join(sep)];
    rows.forEach((row) => {
      lines.push(row.map(escapeCsvCell).join(sep));
    });
    // BOM UTF-8 para abrir correctamente tildes en Excel
    const csvContent = '\uFEFF' + lines.join('\r\n');
    downloadBlob(csvContent, filename, 'text/csv;charset=utf-8');
  }

  global.FutsalExport = {
    exportJSON,
    exportCSV
  };
})(window);

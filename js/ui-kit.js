(function (global) {
  'use strict';

  const PRESET_COLORS = [
    { name: 'Blanco', hex: '#FFFFFF' },
    { name: 'Negro', hex: '#111827' },
    { name: 'Gris', hex: '#64748B' },
    { name: 'Rojo', hex: '#DC2626' },
    { name: 'Granate', hex: '#881337' },
    { name: 'Azul', hex: '#2563EB' },
    { name: 'Azul Marino', hex: '#1E3A8A' },
    { name: 'Celeste', hex: '#0EA5E9' },
    { name: 'Verde', hex: '#16A34A' },
    { name: 'Verde Lima', hex: '#84CC16' },
    { name: 'Amarillo', hex: '#FACC15' },
    { name: 'Naranja', hex: '#F97316' },
    { name: 'Morado', hex: '#7C3AED' },
    { name: 'Fucsia', hex: '#EC4899' }
  ];

  function isDarkHex(hex) {
    const clean = String(hex || '').replace('#', '');
    if (clean.length !== 6) return false;
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if ([r, g, b].some((n) => Number.isNaN(n))) return false;
    return (0.299 * r + 0.587 * g + 0.114 * b) < 72;
  }

  function sanitizeHexColor(raw, fallback) {
    const s = String(raw || '').trim();
    if (/^#[0-9a-fA-F]{6}$/.test(s) || /^#[0-9a-fA-F]{3}$/.test(s)) return s;
    return fallback;
  }

  function renderKitSVG(shirtColor, shortsColor, extraClass) {
    const shirt = sanitizeHexColor(shirtColor, '#2563EB');
    const shorts = sanitizeHexColor(shortsColor, '#111827');
    const cls = extraClass ? 'kit-svg ' + escapeHtml(extraClass) : 'kit-svg';
    const collarStroke = isDarkHex(shirt) ? '#CBD5E1' : '#0F172A';

    return `
      <svg class="${cls}" viewBox="0 0 64 72" aria-hidden="true">
        <!-- Camiseta fútbol sala -->
        <path d="M20 8 L26 12 Q32 15 38 12 L44 8 L58 17 L52 30 L45 27 L45 43 L19 43 L19 27 L12 30 L6 17 Z"
              fill="${shirt}" stroke="#0F172A" stroke-width="2.5" stroke-linejoin="round"/>
        <!-- Cuello -->
        <path d="M25 9 Q32 16 39 9" fill="none" stroke="${collarStroke}" stroke-width="2" stroke-linecap="round"/>
        <!-- Pantalón fútbol sala -->
        <path d="M19 46 L45 46 L48 66 L34 66 L32 56 L30 66 L16 66 Z"
              fill="${shorts}" stroke="#0F172A" stroke-width="2.5" stroke-linejoin="round"/>
      </svg>
    `;
  }

  function renderJerseySVG(number, options) {
    const opts = options || {};
    const isGk = Boolean(opts.isGoalkeeper);
    const shirt = isGk
      ? sanitizeHexColor(opts.gkShirtColor, '#FACC15')
      : sanitizeHexColor(opts.shirtColor, '#111827');
    const numColor = isGk
      ? sanitizeHexColor(opts.gkNumberColor, '#111827')
      : sanitizeHexColor(opts.numberColor, '#C9A449');
    const outlineColor = isGk ? '#111827' : '#0B1120';
    const cls = opts.extraClass ? 'jersey-svg ' + escapeHtml(opts.extraClass) : 'jersey-svg';
    const numStr = String(number === null || number === undefined ? '' : number);
    const fontSize = numStr.length >= 2 ? 19 : 22;

    return `
      <svg class="${cls}" viewBox="0 0 64 58" aria-hidden="true">
        <path d="M19 6 L25 9 Q32 13 39 9 L45 6 L60 16 L54 29 L46 25 L46 52 Q32 54 18 52 L18 25 L10 29 L4 16 Z"
              fill="${shirt}" stroke="${outlineColor}" stroke-width="2.4" stroke-linejoin="round"/>
        ${isGk ? '<path d="M24 7.5 Q32 15 40 7.5" fill="none" stroke="#111827" stroke-width="2" stroke-linecap="round"/>' : ''}
        <text x="32" y="38.5" text-anchor="middle" fill="${numColor}"
              font-family="system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
              font-weight="900" font-size="${fontSize}" letter-spacing="${numStr.length >= 2 ? '-0.6' : '0'}">${escapeHtml(numStr)}</text>
      </svg>
    `;
  }

  function getKitJerseyOptions(settings) {
    const rawColor = String((settings && settings.shirtColor) || '#111827').trim();
    let hex = rawColor.replace('#', '');
    if (hex.length === 3) {
      hex = hex
        .split('')
        .map((c) => c + c)
        .join('');
    }

    let r = 17;
    let g = 24;
    let b = 39;
    let valid = false;
    if (/^[0-9a-fA-F]{6}$/.test(hex)) {
      r = parseInt(hex.slice(0, 2), 16);
      g = parseInt(hex.slice(2, 4), 16);
      b = parseInt(hex.slice(4, 6), 16);
      valid = true;
    }

    const shirtColor = valid ? `#${hex.toUpperCase()}` : '#111827';
    const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
    const isLightShirt = luminance >= 140;
    const isYellowish = r >= 200 && g >= 170 && b <= 120;

    return {
      shirtColor,
      numberColor: isLightShirt ? '#0F172A' : '#C9A449',
      gkShirtColor: isLightShirt || isYellowish ? '#0EA5E9' : '#FACC15',
      gkNumberColor: isLightShirt || isYellowish ? '#FFFFFF' : '#111827'
    };
  }

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  let toastTimer = null;
  function showToast(message) {
    const el = document.getElementById('toast-msg');
    if (!el) return;
    el.textContent = message;
    el.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.remove('show');
    }, 2200);
  }

  function openModal(htmlContent, options) {
    const opts = options || {};
    const backdrop = document.getElementById('modal-backdrop');
    const card = document.getElementById('modal-card');
    if (!backdrop || !card) return;
    card.classList.toggle('is-wide-modal', Boolean(opts.wide));
    backdrop.dataset.locked = opts.lockBackdrop ? '1' : '0';
    card.innerHTML = htmlContent;
    card.scrollTop = 0;
    backdrop.classList.add('open');
  }

  function closeModal() {
    const backdrop = document.getElementById('modal-backdrop');
    const card = document.getElementById('modal-card');
    if (card) card.classList.remove('is-wide-modal');
    if (backdrop) {
      backdrop.dataset.locked = '0';
      backdrop.classList.remove('open');
    }
  }

  function openConfirmModal(options) {
    const title = options.title || 'Confirmar acción';
    const message = options.message || '';
    const confirmText = options.confirmText || 'Confirmar';
    const cancelText = options.cancelText || 'Cancelar';
    const confirmClass = options.confirmClass || 'btn-primary';
    openModal(`
      <h3 class="modal-title">${escapeHtml(title)}</h3>
      ${message ? `<p class="modal-desc">${escapeHtml(message)}</p>` : ''}
      <div class="modal-actions">
        <button type="button" class="btn" id="ui-confirm-no">${escapeHtml(cancelText)}</button>
        <button type="button" class="btn ${confirmClass}" id="ui-confirm-yes">${escapeHtml(confirmText)}</button>
      </div>
    `, { lockBackdrop: Boolean(options.lockBackdrop) });
    const noBtn = document.getElementById('ui-confirm-no');
    const yesBtn = document.getElementById('ui-confirm-yes');
    if (noBtn) noBtn.addEventListener('click', closeModal);
    if (yesBtn) {
      yesBtn.addEventListener('click', async () => {
        if (yesBtn.disabled) return;
        yesBtn.disabled = true;
        if (noBtn) noBtn.disabled = true;
        try {
          if (typeof options.onConfirm === 'function') {
            await options.onConfirm();
          }
          closeModal();
        } catch (err) {
          console.error('Error en confirmación:', err);
          yesBtn.disabled = false;
          if (noBtn) noBtn.disabled = false;
          showToast('No se pudo completar la acción');
        }
      });
    }
  }

  function getTeamAcronym(fullName, shortName) {
    const sh = String(shortName || '').trim();
    if (sh) return sh;
    const words = String(fullName || '').trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) return 'EQ';
    if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
    const connectors = new Set(['de', 'del', 'la', 'las', 'los', 'el', 'y', 'das', 'dos', 'da', 'do']);
    return words
      .slice(0, 4)
      .map((w, idx) => {
        if (idx > 0 && connectors.has(w.toLowerCase())) return w[0].toLowerCase();
        if (w.length <= 2 && w === w.toUpperCase()) return w;
        return w[0].toUpperCase();
      })
      .join('');
  }

  function vibrateTap(pattern) {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(pattern || 18);
      } catch (_err) {
        // Ignorar si el navegador bloquea vibración sin gesto
      }
    }
  }

  global.FutsalUIKit = {
    PRESET_COLORS,
    renderKitSVG,
    renderJerseySVG,
    getKitJerseyOptions,
    getTeamAcronym,
    escapeHtml,
    showToast,
    openModal,
    closeModal,
    openConfirmModal,
    vibrateTap
  };
})(window);

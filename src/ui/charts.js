import { formatCOP, formatCompactCOP } from '../core/currency.js';
import { escapeHtml } from './icons.js';

/**
 * Interactive SVG ring donut chart for monthly spending by category.
 */
export function renderCategoryDonut(
  container,
  breakdown,
  { masked = false, onSelectCategory = null } = {}
) {
  if (!breakdown || breakdown.grandTotal <= 0 || breakdown.items.length === 0) {
    container.innerHTML = `
      <div class="empty-state" style="padding: 20px 12px;">
        <p class="empty-desc">Sin gastos registrados en este mes para mostrar la distribución.</p>
      </div>
    `;
    return;
  }

  let selectedId = null;
  let expanded = false;
  const radius = 72;
  const strokeWidth = 24;
  const circumference = 2 * Math.PI * radius;

  const wrapCenterLabel = (label) => {
    const clean = String(label || '').trim();
    if (clean.length <= 15) {
      return `<text x="98" y="90" text-anchor="middle" class="donut-center-label">${escapeHtml(clean)}</text>`;
    }
    const words = clean.split(/\s+/);
    let line1 = '';
    let line2 = '';
    for (const w of words) {
      if ((`${line1} ${w}`).trim().length <= 14 || !line1) line1 = (`${line1} ${w}`).trim();
      else line2 = (`${line2} ${w}`).trim();
    }
    if (!line2) {
      line1 = clean.slice(0, 14);
      line2 = clean.slice(14, 28);
    } else if (line2.length > 15) {
      line2 = `${line2.slice(0, 14)}…`;
    }
    return `
      <text x="98" y="83" text-anchor="middle" class="donut-center-label">
        <tspan x="98" dy="0">${escapeHtml(line1)}</tspan>
        <tspan x="98" dy="13">${escapeHtml(line2)}</tspan>
      </text>
    `;
  };

  const paint = () => {
    let offset = 0;
    const slicesMarkup = breakdown.items.map((item) => {
      const fraction = item.total / breakdown.grandTotal;
      const segLen = Math.max(0.5, fraction * circumference);
      const dashArray = `${Math.max(0.5, segLen - (breakdown.items.length > 1 ? 2 : 0))} ${circumference}`;
      const dashOffset = -offset;
      offset += segLen;

      const isActive = selectedId === null || selectedId === item.categoryId;
      const opacity = isActive ? '1' : '0.3';
      const sw = selectedId === item.categoryId ? strokeWidth + 4 : strokeWidth;

      return `
        <circle
          class="donut-slice"
          data-cat-id="${escapeHtml(item.categoryId)}"
          role="button"
          tabindex="0"
          aria-label="${escapeHtml(item.name)}: ${escapeHtml(formatCOP(item.total, { masked }))} (${item.percent}%)"
          aria-pressed="${selectedId === item.categoryId ? 'true' : 'false'}"
          cx="98"
          cy="98"
          r="${radius}"
          fill="none"
          stroke="${escapeHtml(item.color)}"
          stroke-width="${sw}"
          stroke-dasharray="${dashArray}"
          stroke-dashoffset="${dashOffset}"
          opacity="${opacity}"
          transform="rotate(-90 98 98)"
        >
          <title>${escapeHtml(item.name)}: ${escapeHtml(formatCOP(item.total, { masked }))} (${item.percent}%)</title>
        </circle>
      `;
    }).join('');

    const activeItem = selectedId
      ? breakdown.items.find((i) => i.categoryId === selectedId)
      : null;

    const centerLabel = activeItem ? activeItem.name : 'Total gastos';
    const centerValue = activeItem
      ? formatCOP(activeItem.total, { masked })
      : formatCOP(breakdown.grandTotal, { masked });

    const shownItems = expanded ? breakdown.items : breakdown.items.slice(0, 7);
    const legendMarkup = shownItems.map((item) => `
      <button type="button" class="legend-row ${selectedId === item.categoryId ? 'is-selected' : ''}" data-cat-id="${escapeHtml(item.categoryId)}">
        <span class="legend-left">
          <span class="legend-swatch" style="background:${escapeHtml(item.color)}"></span>
          <span class="legend-name">${escapeHtml(item.name)}</span>
        </span>
        <span class="legend-right">
          <span class="fw-700 amount">${escapeHtml(formatCOP(item.total, { masked }))}</span>
          <span class="legend-pct num">${item.percent}%</span>
        </span>
      </button>
    `).join('');

    const moreCount = breakdown.items.length > 7 ? breakdown.items.length - 7 : 0;

    container.innerHTML = `
      <div class="donut-wrap">
        <div class="donut-stage">
          <svg class="donut-svg" viewBox="0 0 196 196" role="img" aria-label="Gráfica de gastos por categoría">
            <circle cx="98" cy="98" r="${radius}" fill="none" stroke="var(--surface-muted)" stroke-width="${strokeWidth}" />
            ${slicesMarkup}
            ${wrapCenterLabel(centerLabel)}
            <text x="98" y="${centerLabel.length > 15 ? '116' : '112'}" text-anchor="middle" class="donut-center-value">${escapeHtml(centerValue)}</text>
          </svg>
        </div>
        <div class="chart-legend">
          ${legendMarkup}
          ${moreCount > 0 ? `
            <button type="button" class="card-link" id="donut-toggle-more" style="align-self:center;">
              ${expanded ? 'Mostrar menos' : `Mostrar ${moreCount} categoría(s) más`}
            </button>
          ` : ''}
        </div>
      </div>
    `;

    container.querySelector('#donut-toggle-more')?.addEventListener('click', () => {
      expanded = !expanded;
      paint();
    });

    const handleSelect = (id) => {
      if (selectedId === id && typeof onSelectCategory === 'function') {
        onSelectCategory(id);
        return;
      }
      selectedId = selectedId === id ? null : id;
      paint();
    };

    container.querySelectorAll('[data-cat-id]').forEach((el) => {
      el.addEventListener('click', () => handleSelect(el.getAttribute('data-cat-id')));
      if (el.tagName.toLowerCase() === 'circle') {
        el.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleSelect(el.getAttribute('data-cat-id'));
          }
        });
      }
    });
  };

  paint();
}

/**
 * Interactive SVG grouped column chart showing 6 consecutive months of Ingresos vs Gastos.
 */
export function renderSixMonthChart(container, series, { masked = false } = {}) {
  if (!Array.isArray(series) || series.length === 0) {
    container.innerHTML = '';
    return;
  }

  const maxVal = Math.max(
    1,
    ...series.map((s) => Math.max(s.income || 0, s.expense || 0))
  );
  const hasAnyData = series.some((s) => (s.income || 0) > 0 || (s.expense || 0) > 0);
  if (!hasAnyData) {
    container.innerHTML = `
      <div class="empty-state" style="padding: 18px 12px;">
        <p class="empty-desc">Agrega ingresos o gastos para ver tu evolución de los últimos 6 meses.</p>
      </div>
    `;
    return;
  }

  let selectedIdx = series.length - 1;
  const W = 340;
  const H = 178;
  const padLeft = 48;
  const padRight = 10;
  const padTop = 14;
  const padBottom = 30;
  const plotW = W - padLeft - padRight;
  const plotH = H - padTop - padBottom;
  const slotW = plotW / series.length;
  const barW = Math.min(16, Math.floor((slotW - 14) / 2));

  const paint = () => {
    const gridLevels = [0, 0.5, 1];
    const gridMarkup = gridLevels.map((lvl) => {
      const y = padTop + plotH * (1 - lvl);
      const val = Math.round(maxVal * lvl);
      return `
        <line x1="${padLeft}" y1="${y}" x2="${W - padRight}" y2="${y}" stroke="var(--border)" stroke-width="1" stroke-dasharray="${lvl === 0 ? '' : '3 3'}" />
        <text x="${padLeft - 6}" y="${y + 4}" text-anchor="end" fill="var(--text-muted)" font-size="10" font-weight="600">${escapeHtml(masked ? '•••' : formatCompactCOP(val))}</text>
      `;
    }).join('');

    const barsMarkup = series.map((item, idx) => {
      const cx = padLeft + slotW * idx + slotW / 2;
      const incH = Math.max(item.income > 0 ? 3 : 0, Math.round((item.income / maxVal) * plotH));
      const expH = Math.max(item.expense > 0 ? 3 : 0, Math.round((item.expense / maxVal) * plotH));
      const incY = padTop + plotH - incH;
      const expY = padTop + plotH - expH;
      const isSelected = idx === selectedIdx;

      return `
        <g data-month-idx="${idx}" role="button" tabindex="0" aria-label="${escapeHtml(item.fullLabel)}: ingresos ${escapeHtml(formatCOP(item.income, { masked }))}, gastos ${escapeHtml(formatCOP(item.expense, { masked }))}" aria-pressed="${isSelected ? 'true' : 'false'}" style="cursor:pointer;">
          <rect x="${padLeft + slotW * idx + 2}" y="${padTop}" width="${slotW - 4}" height="${plotH + padBottom - 4}" rx="8" fill="${isSelected ? 'var(--surface-muted)' : 'transparent'}" />
          <rect x="${cx - barW - 2}" y="${incY}" width="${barW}" height="${incH}" rx="4" fill="var(--income)" opacity="${isSelected ? 1 : 0.72}" />
          <rect x="${cx + 2}" y="${expY}" width="${barW}" height="${expH}" rx="4" fill="var(--expense)" opacity="${isSelected ? 1 : 0.72}" />
          <text x="${cx}" y="${H - 10}" text-anchor="middle" fill="${isSelected ? 'var(--text)' : 'var(--text-muted)'}" font-size="11" font-weight="${isSelected ? 700 : 600}">${escapeHtml(item.label)}</text>
        </g>
      `;
    }).join('');

    const sel = series[selectedIdx];
    const netClass = sel.net >= 0 ? 'text-income' : 'text-expense';

    container.innerHTML = `
      <div class="chart-key-row">
        <div class="chart-key-items">
          <span class="chart-key-item"><span class="legend-swatch" style="background:var(--income)"></span>Ingresos</span>
          <span class="chart-key-item"><span class="legend-swatch" style="background:var(--expense)"></span>Gastos</span>
        </div>
        <span class="text-muted" style="font-size:11px;">Toca un mes</span>
      </div>
      <svg class="bar-chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Evolución de ingresos y gastos en los últimos 6 meses">
        ${gridMarkup}
        ${barsMarkup}
      </svg>
      <div class="chart-detail-pill">
        <span class="fw-700">${escapeHtml(sel.fullLabel)}</span>
        <span class="amount text-income">${masked ? escapeHtml(formatCOP(0, { masked })) : `+${escapeHtml(formatCOP(sel.income))}`}</span>
        <span class="amount text-expense">${masked ? escapeHtml(formatCOP(0, { masked })) : `-${escapeHtml(formatCOP(sel.expense))}`}</span>
        <span class="amount fw-700 ${netClass}">${sel.net >= 0 ? 'Balance ' : 'Déficit '}${escapeHtml(formatCOP(Math.abs(sel.net), { masked }))}</span>
      </div>
    `;

    container.querySelectorAll('[data-month-idx]').forEach((el) => {
      const selectBar = () => {
        selectedIdx = Number(el.getAttribute('data-month-idx'));
        paint();
      };
      el.addEventListener('click', selectBar);
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          selectBar();
        }
      });
    });
  };

  paint();
}

/**
 * Interactive horizontal bar breakdown of monthly expenses by payment method (account or credit card).
 */
export function renderPaymentMethodBreakdown(
  container,
  breakdown,
  { masked = false, onSelectAccount = null } = {}
) {
  if (!breakdown || breakdown.grandTotal <= 0 || breakdown.items.length === 0) {
    container.innerHTML = `
      <div class="empty-state" style="padding: 18px 12px;">
        <p class="empty-desc">Sin gastos para mostrar por medio de pago con los filtros actuales.</p>
      </div>
    `;
    return;
  }

  const maxTotal = Math.max(1, ...breakdown.items.map((item) => item.total));

  const rowsMarkup = breakdown.items.map((item) => {
    const widthPct = Math.max(3, Math.round((item.total / maxTotal) * 100));
    const kindBadge = item.kind === 'credit'
      ? '<span class="badge badge-warning pm-kind-badge">Tarjeta</span>'
      : '';
    const countLabel = item.count === 1 ? '1 mov.' : `${item.count} movs.`;
    return `
      <button type="button" class="pm-row" data-pm-account="${escapeHtml(item.accountId)}">
        <div class="pm-row-top">
          <span class="pm-row-left">
            <span class="legend-swatch" style="background:${escapeHtml(item.color)}"></span>
            <span class="pm-row-name">${escapeHtml(item.name)}</span>
          </span>
          <span class="pm-row-right">
            <span class="fw-700 amount">${escapeHtml(formatCOP(item.total, { masked }))}</span>
            <span class="legend-pct num">${item.percent}%</span>
          </span>
        </div>
        <div class="pm-bar-track">
          <div class="pm-bar-fill" style="width:${widthPct}%;background:${escapeHtml(item.color)}"></div>
        </div>
        <div class="pm-row-sub">${kindBadge}<span>${escapeHtml(countLabel)}</span></div>
      </button>
    `;
  }).join('');

  container.innerHTML = `<div class="pm-breakdown-list">${rowsMarkup}</div>`;

  if (typeof onSelectAccount === 'function') {
    container.querySelectorAll('[data-pm-account]').forEach((btn) => {
      btn.addEventListener('click', () => {
        onSelectAccount(btn.getAttribute('data-pm-account'));
      });
    });
  }
}

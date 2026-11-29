/**
 * FarmRoutes — Spatial Dispatch Command Center & Interactive Algorithm Engine
 *
 * Manages:
 *   1. Instant bootstrap & client-side caching across Normal, Rain, and High Fuel scenarios
 *   2. Interactive What-If Sandbox (editable costs, capacities, road-flood blocks, auto-balancing)
 *   3. Single-call /api/solve-all execution powering live KPIs, Farmer Dispatch cards, & Benchmark Chart
 *   4. Bidirectional Map Highlighting synced with Dispatch Cards & Map Overlay toggle
 *   5. Interactive Level 1 Algorithm Tableau Stepper (Prev / Play / Pause / Next / Jump-to-Step)
 *   6. Level 3 WhatsApp Farmer Route Alert preview, Copy, & Print Dispatch Sheet
 */

(function () {
  'use strict';

  // ---- State ----
  var bootstrap = window.FARMROUTES_BOOTSTRAP || null;
  var geoData = bootstrap ? bootstrap.geo : null;

  var currentScenario = (bootstrap && bootstrap.defaultScenario) || 'normal';
  var selectedMethod = 'vam';
  var activeTab = 'dispatch';
  var currentOverlayMode = 'optimal'; // 'optimal' | 'habit' | 'compare'
  var selectedWaFarmIdx = 0;

  var sandboxActive = false;
  var sandboxModified = false;

  var scenarioMeta = null;   // Base scenario definition
  var workingCosts = [];     // Deep copy used by matrix/solver
  var workingSupply = [];
  var workingDemand = [];
  var blockedCells = {};     // "i-j": true if road blocked ($999 penalty)

  var allResults = null;     // Response from /api/solve-all
  var solveCache = {};       // In-memory cache keyed by matrix signature

  // Stepper & debounce state
  var stepIndex = 0;
  var playTimer = null;
  var sandboxDebounceTimer = null;

  // Resilience, Undo, Dialog & Wizard state
  var BLOCKED_ROAD_COST = 999;
  var MAX_SANDBOX_VALUE = 1000000;
  var FETCH_TIMEOUT_MS = 8000;
  var STORAGE_KEY = 'farmroutes_sandbox_draft_v1';
  var MAX_UNDO = 15;
  var undoStack = [];
  var focusUndoCaptured = false;
  var pendingSolveRetry = false;
  var sandboxValidationErrors = [];
  var lastFocusedEl = null;
  var wizardState = {
    open: false,
    mode: 'tour', // 'tour' | 'setup'
    tourStep: 1,
    step: 1,
    dirty: false,
    scenario: currentScenario,
    method: 'vam',
    costs: [],
    supply: [],
    demand: [],
    blocked: {},
  };

  // ---- DOM helpers ----
  function $(id) { return document.getElementById(id); }

  function deepCopy2D(matrix) {
    return matrix.map(function (row) { return row.slice(); });
  }

  function escapeHtml(str) {
    var div = document.createElement('div');
    div.textContent = String(str == null ? '' : str);
    return div.innerHTML;
  }

  function buildCacheKey(costs, supply, demand) {
    return JSON.stringify({ c: costs, s: supply, d: demand });
  }

  // ---- Typed Toast Queue ----
  function showToast(type, msg, options) {
    var stack = $('toast-stack');
    if (!stack) return;
    options = options || {};
    var kind = (type === 'success' || type === 'info' || type === 'warning' || type === 'error') ? type : 'info';

    while (stack.children.length >= 3) {
      stack.removeChild(stack.firstChild);
    }

    var iconMap = {
      success: 'check-circle-2',
      info: 'info',
      warning: 'alert-triangle',
      error: 'alert-circle',
    };
    var colorMap = {
      success: 'text-cost-good',
      info: 'text-blue-600 dark:text-blue-400',
      warning: 'text-brand-amber',
      error: 'text-cost-bad',
    };

    var item = document.createElement('div');
    item.className = 'toast-item toast-item--' + kind;
    item.setAttribute('role', kind === 'error' ? 'alert' : 'status');

    var iconWrap = document.createElement('i');
    iconWrap.setAttribute('data-lucide', iconMap[kind]);
    iconWrap.className = 'w-4 h-4 shrink-0 mt-0.5 ' + colorMap[kind];
    item.appendChild(iconWrap);

    var body = document.createElement('div');
    body.className = 'flex-1 min-w-0';
    var msgEl = document.createElement('p');
    msgEl.className = 'text-xs leading-snug';
    msgEl.textContent = msg;
    body.appendChild(msgEl);

    if (options.actionLabel && typeof options.onAction === 'function') {
      var actBtn = document.createElement('button');
      actBtn.type = 'button';
      actBtn.className = 'mt-1.5 inline-flex items-center gap-1 px-2.5 py-1 rounded bg-brand-green text-white text-[11px] font-semibold hover:opacity-90';
      actBtn.textContent = options.actionLabel;
      actBtn.addEventListener('click', function () {
        dismissToast(item);
        options.onAction();
      });
      body.appendChild(actBtn);
    }
    item.appendChild(body);

    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Dismiss notification');
    closeBtn.className = 'p-1 -m-1 text-txt-muted hover:text-txt-primary dark:hover:text-white shrink-0';
    closeBtn.innerHTML = '<i data-lucide="x" class="w-3.5 h-3.5"></i>';
    closeBtn.addEventListener('click', function () { dismissToast(item); });
    item.appendChild(closeBtn);

    stack.appendChild(item);
    if (window.lucide) lucide.createIcons();

    if (!options.persistent) {
      var ttl = kind === 'warning' ? 6500 : 4500;
      item._timer = setTimeout(function () { dismissToast(item); }, ttl);
    }
  }

  function dismissToast(item) {
    if (!item || !item.parentNode) return;
    if (item._timer) clearTimeout(item._timer);
    item.parentNode.removeChild(item);
  }

  function showError(msg) {
    showToast('error', msg, { persistent: true });
  }

  // ---- Accessible Native Dialog & Confirm System ----
  function openModal(dialogEl) {
    if (!dialogEl) return;
    lastFocusedEl = document.activeElement;
    if (typeof dialogEl.showModal === 'function') {
      if (!dialogEl.open) dialogEl.showModal();
    } else {
      dialogEl.setAttribute('open', 'open');
    }
    if (window.lucide) lucide.createIcons();
  }

  function closeModal(dialogEl) {
    if (!dialogEl) return;
    if (typeof dialogEl.close === 'function') {
      if (dialogEl.open) dialogEl.close();
    } else {
      dialogEl.removeAttribute('open');
    }
    if (lastFocusedEl && typeof lastFocusedEl.focus === 'function') {
      lastFocusedEl.focus();
      lastFocusedEl = null;
    }
  }

  function anyModalOpen() {
    var ids = ['confirm-modal', 'dispatch-wizard-modal', 'dispatch-receipt-modal', 'shortcuts-modal'];
    return ids.some(function (id) {
      var el = $(id);
      return el && el.open;
    });
  }

  function showConfirmDialog(opts) {
    return new Promise(function (resolve) {
      var dialog = $('confirm-modal');
      if (!dialog) {
        resolve(true);
        return;
      }

      var titleEl = $('confirm-modal-title');
      var msgEl = $('confirm-modal-message');
      var acceptBtn = $('confirm-accept-btn');
      var cancelBtn = $('confirm-cancel-btn');
      var iconWrap = $('confirm-modal-icon-wrap');

      if (titleEl) titleEl.textContent = opts.title || 'Confirm Action';
      if (msgEl) msgEl.textContent = opts.message || '';
      if (acceptBtn) acceptBtn.textContent = opts.confirmLabel || 'Confirm';
      if (cancelBtn) cancelBtn.textContent = opts.cancelLabel || 'Cancel';

      var isDanger = opts.tone === 'danger';
      if (iconWrap) {
        iconWrap.className = 'w-10 h-10 rounded-full flex items-center justify-center shrink-0 ' +
          (isDanger ? 'bg-red-100 text-cost-bad dark:bg-red-950/60' : 'bg-brand-amber-tint text-brand-amber dark:bg-brand-amber/20');
      }
      if (acceptBtn) {
        acceptBtn.className = 'px-4 py-2.5 rounded-lg text-white text-sm font-semibold transition-opacity hover:opacity-90 min-h-[44px] ' +
          (isDanger ? 'bg-cost-bad' : 'bg-brand-amber');
      }

      var settled = false;
      function finish(answer) {
        if (settled) return;
        settled = true;
        acceptBtn.removeEventListener('click', onAccept);
        cancelBtn.removeEventListener('click', onCancel);
        dialog.removeEventListener('cancel', onDialogCancel);
        dialog.removeEventListener('click', onBackdrop);
        closeModal(dialog);
        resolve(answer);
      }
      function onAccept() { finish(true); }
      function onCancel() { finish(false); }
      function onDialogCancel(e) { e.preventDefault(); finish(false); }
      function onBackdrop(e) { if (e.target === dialog) finish(false); }

      acceptBtn.addEventListener('click', onAccept);
      cancelBtn.addEventListener('click', onCancel);
      dialog.addEventListener('cancel', onDialogCancel);
      dialog.addEventListener('click', onBackdrop);

      openModal(dialog);
      cancelBtn.focus();
    });
  }

  // ---- LocalStorage Sandbox Draft & Connectivity ----
  function saveDraftToStorage() {
    if (!sandboxModified) {
      clearDraftFromStorage();
      return;
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        scenario: currentScenario,
        method: selectedMethod,
        costs: workingCosts,
        supply: workingSupply,
        demand: workingDemand,
        blocked: blockedCells,
        savedAt: Date.now(),
      }));
    } catch (_) { /* ignore storage quota/privacy failures */ }
  }

  function clearDraftFromStorage() {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch (_) {}
  }

  function tryLoadDraftFromStorage() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.costs) || !Array.isArray(parsed.supply) || !Array.isArray(parsed.demand)) {
        return null;
      }
      if (parsed.costs.length !== 3 || parsed.supply.length !== 3 || parsed.demand.length !== 3) {
        return null;
      }
      return parsed;
    } catch (_) {
      return null;
    }
  }

  function updateConnectivityBanner() {
    var banner = $('offline-banner');
    if (!banner) return;
    var online = typeof navigator.onLine === 'boolean' ? navigator.onLine : true;
    banner.classList.toggle('hidden', online);
    if (window.lucide) lucide.createIcons();
  }

  // ---- Scenario Initialization & Switching ----
  function requestScenarioSwitch(targetScenario, forceReset) {
    if (!targetScenario) return;
    if (!forceReset && targetScenario === currentScenario && !sandboxModified) return;

    if (sandboxModified) {
      var isReset = targetScenario === currentScenario || forceReset;
      showConfirmDialog({
        title: isReset ? 'Discard Sandbox Edits?' : 'Switch Operating Scenario?',
        message: isReset
          ? 'This will discard your custom What-If Sandbox tariffs, harvest tonnages, and road closures to restore the preset baseline.'
          : 'You have unsaved What-If Sandbox changes. Switching scenarios will overwrite them.',
        confirmLabel: isReset ? 'Discard & Reset' : 'Discard & Switch',
        cancelLabel: 'Keep Custom Data',
        tone: 'warning',
      }).then(function (confirmed) {
        if (confirmed) {
          undoStack = [];
          clearDraftFromStorage();
          loadScenario(targetScenario);
          showToast('info', isReset ? 'Restored preset scenario baseline.' : 'Switched to ' + targetScenario + ' scenario.');
        }
      });
      return;
    }

    loadScenario(targetScenario);
  }

  function loadScenario(scenarioKey, draftOverride) {
    stopPlayback();
    currentScenario = scenarioKey;
    sandboxModified = false;
    blockedCells = {};
    undoStack = [];
    sandboxValidationErrors = [];
    updateValidationBanner([]);
    updateUndoButton();
    updateScenarioCards(scenarioKey);

    if (bootstrap && bootstrap.scenarios && bootstrap.scenarios[scenarioKey]) {
      applyScenarioData(bootstrap.scenarios[scenarioKey], draftOverride);
      return;
    }

    fetch('/api/preset?scenario=' + encodeURIComponent(scenarioKey))
      .then(function (res) {
        if (!res.ok) throw new Error('Failed to load scenario preset');
        return res.json();
      })
      .then(function (data) {
        applyScenarioData(data, draftOverride);
      })
      .catch(function () {
        showToast('error', 'Could not load scenario preset. Check server connection.', {
          actionLabel: 'Retry',
          onAction: function () { loadScenario(scenarioKey, draftOverride); },
          persistent: true,
        });
      });
  }

  function applyScenarioData(data, draftOverride) {
    scenarioMeta = data;
    if (!geoData && data.farms && data.markets) {
      geoData = {
        farms: data.farms,
        markets: data.markets,
        distance_matrix: data.distance_matrix,
      };
    }

    if (draftOverride) {
      workingCosts = deepCopy2D(draftOverride.costs);
      workingSupply = draftOverride.supply.slice();
      workingDemand = draftOverride.demand.slice();
      blockedCells = Object.assign({}, draftOverride.blocked || {});
      sandboxModified = true;
      var resetBtnDraft = $('reset-scenario-btn');
      if (resetBtnDraft) resetBtnDraft.classList.remove('hidden');
    } else {
      workingCosts = deepCopy2D(data.costs);
      workingSupply = data.supply.slice();
      workingDemand = data.demand.slice();
      clearDraftFromStorage();
      var resetBtnClean = $('reset-scenario-btn');
      if (resetBtnClean) resetBtnClean.classList.add('hidden');
    }

    var descEl = $('scenario-description');
    if (descEl) descEl.textContent = data.description || '';

    var badgeEl = $('active-scenario-badge');
    if (badgeEl) {
      badgeEl.innerHTML = '<i data-lucide="activity" class="w-3.5 h-3.5"></i> ' + escapeHtml(data.name + (sandboxModified ? ' (Custom)' : ''));
      if (window.lucide) lucide.createIcons();
    }

    updateBalancePill();
    renderCostMatrix();
    solveAllAndRender();
  }

  function updateScenarioCards(scenarioKey) {
    document.querySelectorAll('.scenario-card').forEach(function (card) {
      var isMatch = card.getAttribute('data-scenario') === scenarioKey;
      card.classList.toggle('selected', isMatch);
      card.setAttribute('aria-checked', isMatch ? 'true' : 'false');
    });
  }

  // ---- Method Selection ----
  function selectMethod(method) {
    stopPlayback();
    selectedMethod = method;

    document.querySelectorAll('.method-pill').forEach(function (btn) {
      var isMatch = btn.getAttribute('data-method') === method;
      btn.classList.toggle('selected', isMatch);
      btn.setAttribute('aria-checked', isMatch ? 'true' : 'false');
    });

    if (sandboxDebounceTimer) {
      clearTimeout(sandboxDebounceTimer);
      sandboxDebounceTimer = null;
      solveAllAndRender();
      return;
    }

    if (allResults) {
      renderActiveMethodOutputs();
    }
  }

  // ---- Sandbox Toggle & Edits ----
  function toggleSandbox() {
    sandboxActive = !sandboxActive;
    var btn = $('toggle-sandbox-btn');
    var banner = $('sandbox-banner');
    var solveBtn = $('solve-custom-btn');

    if (btn) {
      btn.setAttribute('aria-pressed', sandboxActive ? 'true' : 'false');
      btn.classList.toggle('border-brand-amber', sandboxActive);
      btn.classList.toggle('bg-brand-amber-tint/50', sandboxActive);
    }
    if (banner) banner.classList.toggle('hidden', !sandboxActive);
    if (solveBtn) solveBtn.classList.toggle('hidden', !sandboxActive);
    updateUndoButton();

    renderCostMatrix();
    if (window.lucide) lucide.createIcons();
  }

  function updateBalancePill() {
    var pill = $('balance-status-pill');
    if (!pill) return;

    var totalS = workingSupply.reduce(function (a, b) { return a + b; }, 0);
    var totalD = workingDemand.reduce(function (a, b) { return a + b; }, 0);

    if (Math.abs(totalS - totalD) < 1e-6) {
      pill.textContent = 'Balanced (' + totalS + 't = ' + totalD + 't)';
      pill.className = 'text-[11px] font-mono px-2.5 py-1 rounded-full bg-brand-green-tint dark:bg-brand-green/20 text-brand-green font-medium';
    } else if (totalS > totalD) {
      pill.textContent = 'Supply +' + (totalS - totalD) + 't (Auto Dummy Market)';
      pill.className = 'text-[11px] font-mono px-2.5 py-1 rounded-full bg-brand-amber-tint dark:bg-brand-amber/20 text-brand-amber font-medium';
    } else {
      pill.textContent = 'Demand +' + (totalD - totalS) + 't (Auto Dummy Farm)';
      pill.className = 'text-[11px] font-mono px-2.5 py-1 rounded-full bg-brand-amber-tint dark:bg-brand-amber/20 text-brand-amber font-medium';
    }
  }

  function setCustomLoading(isLoading) {
    var btn = $('solve-custom-btn');
    var spinner = $('solve-btn-spinner');
    if (!btn) return;
    btn.disabled = isLoading;
    btn.classList.toggle('opacity-70', isLoading);
    if (spinner) spinner.classList.toggle('hidden', !isLoading);
  }

  // ---- Cost & Capacity Matrix Rendering ----
  function renderCostMatrix() {
    var container = $('cost-matrix-container');
    if (!container || !scenarioMeta) return;

    var farms = scenarioMeta.farm_names;
    var markets = scenarioMeta.market_names;
    var rows = workingCosts.length;
    var cols = workingCosts[0].length;
    var activeAlloc = (allResults && allResults.results[selectedMethod])
      ? allResults.results[selectedMethod].allocations
      : null;

    var html = '<table class="w-full border-collapse text-xs sm:text-sm">';
    html += '<thead><tr class="bg-brand-green text-white">';
    html += '<th class="p-2.5 text-left font-medium rounded-tl-lg">Corridor</th>';
    for (var j = 0; j < cols; j++) {
      var shortM = markets[j].replace(' Market', '');
      html += '<th class="p-2.5 text-center font-medium">' + escapeHtml(shortM) + '</th>';
    }
    html += '<th class="p-2.5 text-center font-medium rounded-tr-lg">Supply</th>';
    html += '</tr></thead>';

    html += '<tbody class="text-txt-secondary dark:text-txt-secondary-dark">';
    for (var i = 0; i < rows; i++) {
      var rowBg = i % 2 === 0 ? 'bg-surface dark:bg-surface-dark' : 'bg-canvas dark:bg-canvas-dark';
      var shortF = farms[i].replace(' District', '').replace(' Area', '');

      html += '<tr class="' + rowBg + ' border-b border-border dark:border-border-dark">';
      html += '<td class="p-2.5 font-medium text-brand-green whitespace-nowrap">' + escapeHtml(shortF) + '</td>';

      for (var jj = 0; jj < cols; jj++) {
        var key = i + '-' + jj;
        var isBlocked = !!blockedCells[key];
        var allocQty = (activeAlloc && activeAlloc[i] && activeAlloc[i][jj] > 0) ? activeAlloc[i][jj] : 0;
        var km = (geoData && geoData.distance_matrix && geoData.distance_matrix[i]) ? geoData.distance_matrix[i][jj] : null;

        if (sandboxActive) {
          html += '<td class="p-1.5 text-center align-middle">';
          html += '<div class="inline-flex flex-col items-center gap-1">';
          html += '<div class="flex items-center gap-1">';
          html += '<input type="number" min="0" step="1" class="sandbox-cost-input ' + (isBlocked ? 'opacity-50 line-through border-cost-bad' : '') + '" ';
          html += 'aria-label="' + escapeHtml(farms[i] + ' to ' + markets[jj] + ' unit cost') + '" ';
          html += 'data-row="' + i + '" data-col="' + jj + '" value="' + workingCosts[i][jj] + '" ' + (isBlocked ? 'disabled' : '') + '>';
          html += '<button type="button" class="road-block-btn ' + (isBlocked ? 'blocked' : '') + '" data-row="' + i + '" data-col="' + jj + '" ';
          html += 'title="' + (isBlocked ? 'Unblock corridor' : 'Simulate road closure') + '" aria-label="' + (isBlocked ? 'Unblock corridor' : 'Simulate road closure') + '">';
          html += '<i data-lucide="ban" class="w-3 h-3"></i></button>';
          html += '</div>';
          if (km != null) {
            html += '<span class="text-[10px] font-mono text-txt-muted dark:text-txt-muted-dark">' + km + 'km</span>';
          }
          html += '</div></td>';
        } else {
          var cellCls = allocQty > 0 ? 'bg-brand-green-tint/70 dark:bg-brand-green/20 font-semibold' : '';
          html += '<td class="p-2.5 text-center border-l border-border/50 dark:border-border-dark ' + cellCls + '">';
          html += '<div class="font-mono text-txt-primary dark:text-txt-primary-dark">' + (isBlocked ? 'CLOSED' : '$' + workingCosts[i][jj]) + '</div>';
          if (allocQty > 0) {
            html += '<div class="text-[10px] font-mono text-brand-green font-bold mt-0.5">' + allocQty + 't</div>';
          } else if (km != null) {
            html += '<div class="text-[10px] font-mono text-txt-muted dark:text-txt-muted-dark mt-0.5">' + km + 'km</div>';
          }
          html += '</td>';
        }
      }

      if (sandboxActive) {
        html += '<td class="p-1.5 text-center">';
        html += '<input type="number" min="0" step="10" class="sandbox-cap-input text-brand-green" ';
        html += 'aria-label="' + escapeHtml(farms[i] + ' supply tonnes') + '" data-supply-row="' + i + '" value="' + workingSupply[i] + '">';
        html += '</td>';
      } else {
        html += '<td class="p-2.5 text-center font-mono font-semibold text-brand-green">' + workingSupply[i] + 't</td>';
      }
      html += '</tr>';
    }

    // Demand row
    html += '<tr class="bg-brand-amber-tint/60 dark:bg-brand-amber/10">';
    html += '<td class="p-2.5 font-medium text-brand-amber rounded-bl-lg">Demand</td>';
    for (var k = 0; k < cols; k++) {
      if (sandboxActive) {
        html += '<td class="p-1.5 text-center">';
        html += '<input type="number" min="0" step="10" class="sandbox-cap-input text-brand-amber" ';
        html += 'aria-label="' + escapeHtml(markets[k] + ' demand tonnes') + '" data-demand-col="' + k + '" value="' + workingDemand[k] + '">';
        html += '</td>';
      } else {
        html += '<td class="p-2.5 text-center font-mono font-semibold text-brand-amber">' + workingDemand[k] + 't</td>';
      }
    }
    var totalDemand = workingDemand.reduce(function (a, b) { return a + b; }, 0);
    html += '<td class="p-2.5 text-center font-mono text-txt-primary dark:text-txt-primary-dark font-semibold rounded-br-lg">' + totalDemand + 't</td>';
    html += '</tr>';

    html += '</tbody></table>';
    container.innerHTML = html;

    if (sandboxActive) {
      wireSandboxInputs(container);
    }
    if (window.lucide) lucide.createIcons();
  }

  // ---- Undo & Sandbox Validation ----
  function captureUndoSnapshot() {
    undoStack.push({
      costs: deepCopy2D(workingCosts),
      supply: workingSupply.slice(),
      demand: workingDemand.slice(),
      blocked: Object.assign({}, blockedCells),
      modified: sandboxModified,
    });
    if (undoStack.length > MAX_UNDO) {
      undoStack.shift();
    }
    updateUndoButton();
  }

  function undoLastSandboxEdit() {
    if (undoStack.length === 0) return;
    var snap = undoStack.pop();
    workingCosts = deepCopy2D(snap.costs);
    workingSupply = snap.supply.slice();
    workingDemand = snap.demand.slice();
    blockedCells = Object.assign({}, snap.blocked || {});
    sandboxModified = !!snap.modified;

    var resetBtn = $('reset-scenario-btn');
    if (resetBtn) resetBtn.classList.toggle('hidden', !sandboxModified);

    updateUndoButton();
    updateBalancePill();
    updateValidationBanner([]);
    saveDraftToStorage();
    renderCostMatrix();
    solveAllAndRender();
    showToast('info', 'Reverted last Sandbox change.');
  }

  function updateUndoButton() {
    var btn = $('undo-sandbox-btn');
    if (!btn) return;
    btn.classList.toggle('hidden', !sandboxActive || undoStack.length === 0);
  }

  function updateValidationBanner(errs) {
    sandboxValidationErrors = errs || [];
    var banner = $('sandbox-validation-banner');
    var txt = $('sandbox-validation-text');
    if (!banner || !txt) return;
    if (sandboxValidationErrors.length === 0) {
      banner.classList.add('hidden');
      txt.textContent = '';
    } else {
      txt.textContent = sandboxValidationErrors[0];
      banner.classList.remove('hidden');
      if (window.lucide) lucide.createIcons();
    }
  }

  function validateNumericInput(inp, minVal, maxVal, label) {
    var raw = inp.value.trim();
    if (raw === '') {
      inp.classList.add('sandbox-input-invalid');
      return { ok: false, error: label + ' cannot be empty.' };
    }
    var n = Number(raw);
    if (!Number.isFinite(n)) {
      inp.classList.add('sandbox-input-invalid');
      return { ok: false, error: label + ' must be a finite number.' };
    }
    if (n < minVal || n > maxVal) {
      inp.classList.add('sandbox-input-invalid');
      return { ok: false, error: label + ' must be between ' + minVal + ' and ' + maxVal.toLocaleString() + '.' };
    }
    inp.classList.remove('sandbox-input-invalid');
    return { ok: true, value: n };
  }

  function validateAllSandboxInputs(container) {
    var errs = [];
    container.querySelectorAll('.sandbox-cost-input:not(:disabled)').forEach(function (inp) {
      var res = validateNumericInput(inp, 0, MAX_SANDBOX_VALUE, 'Unit cost');
      if (!res.ok) errs.push(res.error);
    });
    container.querySelectorAll('.sandbox-cap-input').forEach(function (inp) {
      var isSupply = inp.hasAttribute('data-supply-row');
      var res = validateNumericInput(inp, 0, MAX_SANDBOX_VALUE, isSupply ? 'Farm supply' : 'Market demand');
      if (!res.ok) errs.push(res.error);
    });
    var totalS = workingSupply.reduce(function (a, b) { return a + b; }, 0);
    var totalD = workingDemand.reduce(function (a, b) { return a + b; }, 0);
    if (errs.length === 0 && totalS <= 0 && totalD <= 0) {
      errs.push('Total farm supply and market demand cannot both be zero.');
    }
    updateValidationBanner(errs);
    return errs.length === 0;
  }

  function scheduleSandboxRecalc() {
    if (sandboxDebounceTimer) clearTimeout(sandboxDebounceTimer);
    sandboxDebounceTimer = setTimeout(function () {
      sandboxDebounceTimer = null;
      if (sandboxValidationErrors.length === 0) {
        solveAllAndRender();
      }
    }, 450);
  }

  function wireSandboxInputs(container) {
    container.querySelectorAll('.sandbox-cost-input, .sandbox-cap-input').forEach(function (inp) {
      inp.addEventListener('focus', function () { focusUndoCaptured = false; });
      inp.addEventListener('blur', function () {
        focusUndoCaptured = false;
        validateAllSandboxInputs(container);
      });
    });

    container.querySelectorAll('.sandbox-cost-input').forEach(function (inp) {
      inp.addEventListener('input', function () {
        if (!focusUndoCaptured) {
          captureUndoSnapshot();
          focusUndoCaptured = true;
        }
        var r = parseInt(inp.getAttribute('data-row'), 10);
        var c = parseInt(inp.getAttribute('data-col'), 10);
        var check = validateNumericInput(inp, 0, MAX_SANDBOX_VALUE, 'Unit cost');
        if (check.ok) {
          workingCosts[r][c] = check.value;
          markSandboxModified();
        }
        if (validateAllSandboxInputs(container)) {
          scheduleSandboxRecalc();
        }
      });
    });

    container.querySelectorAll('.sandbox-cap-input[data-supply-row]').forEach(function (inp) {
      inp.addEventListener('input', function () {
        if (!focusUndoCaptured) {
          captureUndoSnapshot();
          focusUndoCaptured = true;
        }
        var r = parseInt(inp.getAttribute('data-supply-row'), 10);
        var check = validateNumericInput(inp, 0, MAX_SANDBOX_VALUE, 'Farm supply');
        if (check.ok) {
          workingSupply[r] = check.value;
          markSandboxModified();
          updateBalancePill();
        }
        if (validateAllSandboxInputs(container)) {
          scheduleSandboxRecalc();
        }
      });
    });

    container.querySelectorAll('.sandbox-cap-input[data-demand-col]').forEach(function (inp) {
      inp.addEventListener('input', function () {
        if (!focusUndoCaptured) {
          captureUndoSnapshot();
          focusUndoCaptured = true;
        }
        var c = parseInt(inp.getAttribute('data-demand-col'), 10);
        var check = validateNumericInput(inp, 0, MAX_SANDBOX_VALUE, 'Market demand');
        if (check.ok) {
          workingDemand[c] = check.value;
          markSandboxModified();
          updateBalancePill();
        }
        if (validateAllSandboxInputs(container)) {
          scheduleSandboxRecalc();
        }
      });
    });

    container.querySelectorAll('.road-block-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var r = parseInt(btn.getAttribute('data-row'), 10);
        var c = parseInt(btn.getAttribute('data-col'), 10);
        var key = r + '-' + c;

        function applyToggle() {
          captureUndoSnapshot();
          if (blockedCells[key]) {
            delete blockedCells[key];
            workingCosts[r][c] = scenarioMeta.costs[r][c];
          } else {
            blockedCells[key] = true;
            workingCosts[r][c] = BLOCKED_ROAD_COST;
          }
          markSandboxModified();
          renderCostMatrix();
          solveAllAndRender();
        }

        // Guard if user is blocking the last remaining open corridor out of an active farm
        if (!blockedCells[key] && workingSupply[r] > 0) {
          var openOthers = 0;
          for (var col = 0; col < workingCosts[r].length; col++) {
            if (col !== c && !blockedCells[r + '-' + col]) openOthers++;
          }
          if (openOthers === 0) {
            var farmLabel = (scenarioMeta.farm_names && scenarioMeta.farm_names[r]) || ('Farm ' + (r + 1));
            showConfirmDialog({
              title: 'Block Final Open Corridor?',
              message: 'Blocking this road leaves zero direct open routes out of ' + farmLabel + ' (' + workingSupply[r] + 't supply). The optimizer will force emergency detour penalties ($999/t). Continue?',
              confirmLabel: 'Apply Emergency Penalty',
              cancelLabel: 'Keep Route Open',
              tone: 'danger',
            }).then(function (ok) { if (ok) applyToggle(); });
            return;
          }
        }

        applyToggle();
      });
    });
  }

  function markSandboxModified() {
    sandboxModified = true;
    var resetBtn = $('reset-scenario-btn');
    if (resetBtn) resetBtn.classList.remove('hidden');
    var badgeEl = $('active-scenario-badge');
    if (badgeEl && scenarioMeta) {
      badgeEl.innerHTML = '<i data-lucide="activity" class="w-3.5 h-3.5"></i> ' + escapeHtml(scenarioMeta.name + ' (Custom)');
      if (window.lucide) lucide.createIcons();
    }
    saveDraftToStorage();
  }

  // ---- Solver Execution (Single /api/solve-all + Client Cache + Timeout/Retry) ----
  function fetchJsonWithTimeout(url, options, timeoutMs) {
    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, timeoutMs) : null;
    var fetchOpts = Object.assign({}, options, controller ? { signal: controller.signal } : {});
    return fetch(url, fetchOpts).finally(function () {
      if (timer) clearTimeout(timer);
    });
  }

  function solveAllAndRender(retryAttempt) {
    if (!scenarioMeta) return;
    if (sandboxValidationErrors.length > 0) {
      showToast('warning', sandboxValidationErrors[0]);
      return;
    }

    var attempt = retryAttempt || 0;
    var cacheKey = buildCacheKey(workingCosts, workingSupply, workingDemand);
    if (solveCache[cacheKey]) {
      pendingSolveRetry = false;
      allResults = solveCache[cacheKey];
      renderActiveMethodOutputs();
      return;
    }

    if (typeof navigator.onLine === 'boolean' && !navigator.onLine) {
      pendingSolveRetry = true;
      updateConnectivityBanner();
      showToast('warning', 'You are offline. Cached scenarios work offline; custom solves will retry automatically once reconnected.', {
        actionLabel: 'Retry Now',
        onAction: function () { solveAllAndRender(0); },
      });
      return;
    }

    setCustomLoading(true);

    var payload = {
      costs: workingCosts,
      supply: workingSupply,
      demand: workingDemand,
      farm_names: scenarioMeta.farm_names,
      market_names: scenarioMeta.market_names,
    };

    fetchJsonWithTimeout('/api/solve-all', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }, FETCH_TIMEOUT_MS)
      .then(function (res) {
        if (!res.ok) {
          return res.json().catch(function () { return {}; }).then(function (b) {
            var details = Array.isArray(b.details) && b.details.length ? ' ' + b.details[0] : '';
            var err = new Error((b.error || 'Optimization failed') + details);
            err.noRetry = res.status >= 400 && res.status < 500;
            throw err;
          });
        }
        return res.json();
      })
      .then(function (data) {
        pendingSolveRetry = false;
        solveCache[cacheKey] = data;
        allResults = data;
        setCustomLoading(false);
        renderActiveMethodOutputs();
      })
      .catch(function (err) {
        var transient = !err.noRetry && (err.name === 'AbortError' || err instanceof TypeError);
        if (transient && attempt < 1) {
          setTimeout(function () { solveAllAndRender(attempt + 1); }, 700);
          return;
        }
        setCustomLoading(false);
        if (transient) pendingSolveRetry = true;
        var msg = err.name === 'AbortError'
          ? 'Route calculation timed out after 8 seconds. Check connection and try again.'
          : (err.message || 'Failed to compute optimal routes.');
        showToast('error', msg, {
          persistent: true,
          actionLabel: 'Retry',
          onAction: function () { solveAllAndRender(0); },
        });
      });
  }

  function renderSolverWarnings(warnings) {
    var banner = $('solver-warnings-banner');
    var list = $('solver-warnings-list');
    if (!banner || !list) return;
    if (!warnings || warnings.length === 0) {
      banner.classList.add('hidden');
      list.innerHTML = '';
      return;
    }
    list.innerHTML = warnings.map(function (w) {
      return '<p>' + escapeHtml(w) + '</p>';
    }).join('');
    banner.classList.remove('hidden');
    if (window.lucide) lucide.createIcons();
  }

  // ---- Master Render Pipeline ----
  function renderActiveMethodOutputs() {
    if (!allResults || !allResults.results || !allResults.results[selectedMethod]) return;

    var solution = allResults.results[selectedMethod];
    var methodBadge = $('result-method-badge');
    if (methodBadge) methodBadge.textContent = solution.method;

    var stepperMethodName = $('stepper-method-name');
    if (stepperMethodName) stepperMethodName.textContent = solution.method;

    // Determine fair comparison baseline (Farmer Habit when preset unmodified, else NWC)
    var baselineCost = (!sandboxModified && scenarioMeta.habit_cost != null)
      ? scenarioMeta.habit_cost
      : allResults.results.nwc.total_cost;
    var baselineLabel = (!sandboxModified && scenarioMeta.habit_label)
      ? scenarioMeta.habit_label
      : 'Northwest Corner Baseline';

    updateKpiStrip(solution, baselineCost, baselineLabel);
    renderSolverWarnings(solution.warnings || allResults.warnings || []);
    if (!sandboxActive) {
      renderCostMatrix();
    }
    renderFarmerAdvice(solution);
    renderSavingsComparison(solution, baselineCost, baselineLabel);
    renderAllocationTable(solution);
    renderWhatsAppAlert(solution);
    renderMethodBenchmark();
    refreshReceiptSheets(solution, baselineCost, baselineLabel);

    // Initialize interactive stepper to final state by default, preserving user inspection capability
    var totalSteps = solution.steps ? solution.steps.length : 0;
    stepIndex = totalSteps > 0 ? totalSteps - 1 : 0;
    var pill = $('stepper-count-pill');
    if (pill) pill.textContent = totalSteps;
    renderStepperState();

    // Sync Map
    dispatchMapRoutes(solution, baselineCost);

    // Sync Benchmark Chart
    window.dispatchEvent(new CustomEvent('resultsReady', {
      detail: {
        habit: !sandboxModified ? scenarioMeta.habit_cost : null,
        habitLabel: scenarioMeta.habit_label || 'Farmer Habit (Before)',
        nwc: allResults.results.nwc.total_cost,
        least_cost: allResults.results.least_cost.total_cost,
        vam: allResults.results.vam.total_cost,
        optimal: allResults.optimal_cost || solution.optimal_cost || 0,
      },
    }));

    if (window.lucide) lucide.createIcons();
  }

  function updateKpiStrip(solution, baselineCost, baselineLabel) {
    var selectedCost = solution.total_cost;
    var optCost = solution.optimal_cost != null ? solution.optimal_cost : selectedCost;

    var costEl = $('kpi-optimal-cost');
    var costSubEl = $('kpi-optimal-sub');
    if (costEl) costEl.textContent = '$' + Math.round(selectedCost).toLocaleString();
    if (costSubEl) {
      if (Math.abs(selectedCost - optCost) < 0.01) {
        costSubEl.textContent = 'Matches LP Optimal ($' + Math.round(optCost).toLocaleString() + ')';
        costSubEl.className = 'text-xs text-cost-good font-medium mt-0.5';
      } else {
        var extra = selectedCost - optCost;
        var extraPct = optCost > 0 ? ((extra / optCost) * 100).toFixed(1) : '0.0';
        costSubEl.textContent = '+$' + Math.round(extra) + ' (+' + extraPct + '%) above LP Optimal ($' + Math.round(optCost).toLocaleString() + ')';
        costSubEl.className = 'text-xs text-brand-amber font-medium mt-0.5';
      }
    }

    // Savings vs Baseline (explicitly highlight optimization gap when Sandbox + NWC is selected)
    var savEl = $('kpi-savings');
    var savSubEl = $('kpi-savings-sub');
    var isSandboxNwc = sandboxModified && selectedMethod === 'nwc';
    if (savEl && savSubEl) {
      if (isSandboxNwc) {
        var optGap = selectedCost - optCost;
        var gapPct = selectedCost > 0 ? ((optGap / selectedCost) * 100).toFixed(1) : '0.0';
        if (optGap >= 0.5) {
          savEl.textContent = '$' + Math.round(optGap).toLocaleString() + ' Gap';
          savEl.className = 'font-heading font-bold text-2xl text-brand-amber font-mono';
          savSubEl.textContent = 'Switch to VAM to save $' + Math.round(optGap).toLocaleString() + ' (' + gapPct + '%)';
        } else {
          savEl.textContent = '$0';
          savEl.className = 'font-heading font-bold text-2xl text-cost-good font-mono';
          savSubEl.textContent = 'Matches LP Optimal on this matrix';
        }
      } else {
        var diff = baselineCost - selectedCost;
        var pct = baselineCost > 0 ? ((diff / baselineCost) * 100).toFixed(1) : '0.0';
        if (diff >= 0.5) {
          savEl.textContent = '$' + Math.round(diff).toLocaleString();
          savEl.className = 'font-heading font-bold text-2xl text-cost-good font-mono';
          savSubEl.textContent = pct + '% saved vs. ' + baselineLabel;
        } else if (diff <= -0.5) {
          savEl.textContent = '+$' + Math.round(Math.abs(diff)).toLocaleString() + ' Higher';
          savEl.className = 'font-heading font-bold text-2xl text-cost-bad font-mono';
          savSubEl.textContent = 'Switch to VAM to achieve optimal savings';
        } else {
          savEl.textContent = '$0';
          savEl.className = 'font-heading font-bold text-2xl text-txt-primary dark:text-txt-primary-dark font-mono';
          savSubEl.textContent = 'Same cost as ' + baselineLabel;
        }
      }
    }

    // Produce & Balance KPI
    var totalS = workingSupply.reduce(function (a, b) { return a + b; }, 0);
    var totalD = workingDemand.reduce(function (a, b) { return a + b; }, 0);
    var tonnesEl = $('kpi-tonnes');
    var balSubEl = $('kpi-balance-sub');
    if (tonnesEl) tonnesEl.textContent = Math.max(totalS, totalD) + 't';
    if (balSubEl) {
      balSubEl.textContent = solution.was_balanced
        ? 'Supply = Demand (' + totalS + 't Balanced)'
        : (solution.balance_action || 'Balanced with Dummy Route');
    }

    // Route Efficiency KPI (Slide 8 metric: km / tonne)
    var alloc = solution.allocations;
    var distMatrix = geoData ? geoData.distance_matrix : null;
    var activeRoutes = 0;
    var realTonnes = 0;
    var totalTonneKm = 0;

    for (var i = 0; i < workingCosts.length; i++) {
      for (var j = 0; j < workingCosts[0].length; j++) {
        var qty = (alloc[i] && alloc[i][j]) ? alloc[i][j] : 0;
        if (qty > 0) {
          activeRoutes++;
          realTonnes += qty;
          if (distMatrix && distMatrix[i] && distMatrix[i][j] != null) {
            totalTonneKm += qty * distMatrix[i][j];
          }
        }
      }
    }

    var effEl = $('kpi-efficiency');
    var effSubEl = $('kpi-efficiency-sub');
    var avgKm = realTonnes > 0 ? (totalTonneKm / realTonnes).toFixed(1) : '0.0';
    if (effEl) effEl.textContent = activeRoutes + ' Active';
    if (effSubEl) effSubEl.textContent = 'Avg ' + avgKm + ' km/tonne hauled';

    var distSummary = $('map-distance-summary');
    if (distSummary) {
      distSummary.textContent = Math.round(totalTonneKm).toLocaleString() + ' tonne-km total';
    }
  }

  // ---- Shared Manifest & Dispatch Builders ----
  function buildCorridorManifest(solution) {
    var alloc = solution.allocations || [];
    var farms = (scenarioMeta && scenarioMeta.farm_names) ? scenarioMeta.farm_names.slice() : [];
    var markets = (scenarioMeta && scenarioMeta.market_names) ? scenarioMeta.market_names.slice() : [];
    var realRows = farms.length;
    var realCols = markets.length;
    var distMatrix = geoData ? geoData.distance_matrix : null;
    var farmObjs = geoData ? geoData.farms : null;

    var items = [];
    var realTonnes = 0;
    var totalTonneKm = 0;
    var activeRealRoutes = 0;

    for (var i = 0; i < alloc.length; i++) {
      for (var j = 0; j < (alloc[i] ? alloc[i].length : 0); j++) {
        var qty = alloc[i][j];
        if (qty <= 0) continue;

        var isDummyFarm = i >= realRows;
        var isDummyMarket = j >= realCols;
        var isDummy = isDummyFarm || isDummyMarket;
        var unitCost = (solution.costs_used && solution.costs_used[i]) ? solution.costs_used[i][j] : 0;
        var km = (!isDummy && distMatrix && distMatrix[i]) ? distMatrix[i][j] : null;
        var color = (!isDummyFarm && farmObjs && farmObjs[i]) ? farmObjs[i].color : '#64746B';
        var isDetour = !isDummy && unitCost >= BLOCKED_ROAD_COST;

        if (!isDummy) {
          realTonnes += qty;
          activeRealRoutes++;
          if (km != null) totalTonneKm += qty * km;
        }

        items.push({
          farmIdx: i,
          marketIdx: j,
          farm: isDummyFarm ? 'Surplus Unmet Demand (Dummy)' : farms[i],
          market: isDummyMarket ? 'Reserve Storage (Unallocated Surplus)' : markets[j],
          tonnes: qty,
          cost: unitCost,
          routeCost: qty * unitCost,
          km: km,
          color: color,
          isDummy: isDummy,
          isDetour: isDetour,
        });
      }
    }

    items.sort(function (a, b) {
      if (a.isDummy !== b.isDummy) return a.isDummy ? 1 : -1;
      return b.tonnes - a.tonnes;
    });

    var closedCorridors = [];
    Object.keys(blockedCells).forEach(function (k) {
      var parts = k.split('-');
      var r = parseInt(parts[0], 10);
      var c = parseInt(parts[1], 10);
      if (farms[r] && markets[c]) {
        closedCorridors.push(farms[r] + ' -> ' + markets[c]);
      }
    });

    return {
      items: items,
      farms: farms,
      markets: markets,
      realRows: realRows,
      realCols: realCols,
      realTonnes: realTonnes,
      totalTonneKm: totalTonneKm,
      avgKmPerTonne: realTonnes > 0 ? (totalTonneKm / realTonnes) : 0,
      activeRealRoutes: activeRealRoutes,
      closedCorridors: closedCorridors,
    };
  }

  // ---- Dispatch Route Cards + Hover Sync to Map ----
  function renderFarmerAdvice(solution) {
    var container = $('farmer-advice');
    if (!container) return;

    var items = buildCorridorManifest(solution).items;

    var html = '';
    items.forEach(function (item, idx) {
      html += '<div class="dispatch-card flex items-start gap-3 p-3.5 rounded-xl bg-canvas dark:bg-canvas-dark border border-border dark:border-border-dark" ';
      html += 'data-farm-idx="' + item.farmIdx + '" data-market-idx="' + item.marketIdx + '" tabindex="0">';

      html += '<div class="w-8 h-8 rounded-full flex items-center justify-center text-white text-xs font-bold shrink-0 mt-0.5" style="background:' + item.color + '">' + (idx + 1) + '</div>';

      html += '<div class="flex-1 min-w-0">';
      html += '<div class="flex flex-wrap items-center justify-between gap-2">';
      html += '<p class="text-sm font-medium text-txt-primary dark:text-txt-primary-dark">';
      if (item.isDummy) {
        html += '<span class="font-mono font-bold text-brand-amber">' + item.tonnes + 't</span> &mdash; ' + escapeHtml(item.farm) + ' &rarr; ' + escapeHtml(item.market);
      } else {
        html += 'Send <span class="font-mono font-bold text-brand-green">' + item.tonnes + 't</span> from ';
        html += '<span class="font-semibold">' + escapeHtml(item.farm) + '</span> to ';
        html += '<span class="font-semibold text-brand-amber">' + escapeHtml(item.market) + '</span>';
      }
      html += '</p>';
      html += '<span class="font-mono text-xs font-semibold px-2 py-0.5 rounded bg-surface dark:bg-surface-dark border border-border dark:border-border-dark">$' + Math.round(item.routeCost).toLocaleString() + '</span>';
      html += '</div>';

      html += '<div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-txt-muted dark:text-txt-muted-dark mt-1">';
      html += '<span>Rate: $' + item.cost + '/t</span>';
      if (item.km != null) {
        html += '<span>Corridor: ~' + item.km + ' km</span>';
      }
      if (!item.isDummy) {
        html += '<span class="text-brand-green inline-flex items-center gap-1"><i data-lucide="map-pin" class="w-3 h-3"></i> Mapped</span>';
      }
      html += '</div></div></div>';
    });

    container.innerHTML = html;

    // Wire hover/focus bidirectional highlighting with Leaflet map
    container.querySelectorAll('.dispatch-card').forEach(function (card) {
      var fi = parseInt(card.getAttribute('data-farm-idx'), 10);
      var mj = parseInt(card.getAttribute('data-market-idx'), 10);

      function activate() {
        card.classList.add('highlighted');
        window.dispatchEvent(new CustomEvent('routeHighlight', { detail: { farmIdx: fi, marketIdx: mj } }));
      }
      function deactivate() {
        card.classList.remove('highlighted');
        window.dispatchEvent(new CustomEvent('routeHighlight', { detail: { farmIdx: null, marketIdx: null } }));
      }

      card.addEventListener('mouseenter', activate);
      card.addEventListener('focus', activate);
      card.addEventListener('mouseleave', deactivate);
      card.addEventListener('blur', deactivate);
    });
  }

  function renderSavingsComparison(solution, baselineCost, baselineLabel) {
    var container = $('savings-comparison');
    if (!container) return;

    var selectedCost = solution.total_cost;
    var optCost = solution.optimal_cost != null ? solution.optimal_cost : selectedCost;
    var isSandboxNwc = sandboxModified && selectedMethod === 'nwc';

    var leftLabel = isSandboxNwc ? 'Northwest Corner (Selected)' : baselineLabel;
    var leftVal = '$' + Math.round(baselineCost).toLocaleString();
    var leftSub = isSandboxNwc ? 'Initial unoptimized route' : 'Before optimization';

    var midLabel = isSandboxNwc ? 'LP / VAM Benchmark' : solution.method;
    var midVal = '$' + Math.round(isSandboxNwc ? optCost : selectedCost).toLocaleString();
    var midSub = isSandboxNwc ? 'True lowest route cost' : ('LP Optimal: $' + Math.round(optCost).toLocaleString());

    var saved = isSandboxNwc ? (selectedCost - optCost) : (baselineCost - selectedCost);
    var denom = isSandboxNwc ? selectedCost : baselineCost;
    var savedPct = denom > 0 ? ((saved / denom) * 100).toFixed(1) : '0.0';
    var isPositive = saved >= 0.5;

    var html = '<div class="grid grid-cols-1 sm:grid-cols-3 gap-3">';

    html += '<div class="p-3.5 rounded-xl bg-canvas dark:bg-canvas-dark border border-border dark:border-border-dark">';
    html += '<div class="text-[11px] text-txt-muted dark:text-txt-muted-dark uppercase tracking-wide">' + escapeHtml(leftLabel) + '</div>';
    html += '<div class="text-xl font-heading font-bold text-cost-bad font-mono mt-1">' + leftVal + '</div>';
    html += '<div class="text-[11px] text-txt-muted dark:text-txt-muted-dark mt-0.5">' + leftSub + '</div>';
    html += '</div>';

    html += '<div class="p-3.5 rounded-xl bg-canvas dark:bg-canvas-dark border border-border dark:border-border-dark">';
    html += '<div class="text-[11px] text-txt-muted dark:text-txt-muted-dark uppercase tracking-wide">' + escapeHtml(midLabel) + '</div>';
    html += '<div class="text-xl font-heading font-bold text-brand-green font-mono mt-1">' + midVal + '</div>';
    html += '<div class="text-[11px] text-txt-muted dark:text-txt-muted-dark mt-0.5">' + midSub + '</div>';
    html += '</div>';

    var cardCls = isSandboxNwc
      ? 'bg-brand-amber-tint/50 dark:bg-brand-amber/10 border-brand-amber/30'
      : (isPositive ? 'bg-green-50 dark:bg-green-900/15 border-green-200 dark:border-green-800/40' : 'bg-brand-amber-tint/50 dark:bg-brand-amber/10 border-brand-amber/30');
    var numCls = isSandboxNwc ? 'text-brand-amber' : (isPositive ? 'text-cost-good' : 'text-brand-amber');

    html += '<div class="p-3.5 rounded-xl border ' + cardCls + '">';
    html += '<div class="text-[11px] text-txt-muted dark:text-txt-muted-dark uppercase tracking-wide">' + (isSandboxNwc ? 'Optimization Potential' : 'Net Savings') + '</div>';
    html += '<div class="text-xl font-heading font-bold font-mono mt-1 ' + numCls + '">';
    if (isSandboxNwc) {
      html += (isPositive ? '$' + Math.round(saved).toLocaleString() + ' (' + savedPct + '%)' : '$0 (At Optimal)');
    } else {
      html += (isPositive ? '$' + Math.round(saved).toLocaleString() + ' (' + savedPct + '%)' : '+$' + Math.round(Math.abs(saved)) + ' Extra');
    }
    html += '</div>';
    html += '<div class="text-[11px] mt-0.5 ' + numCls + '">';
    if (isSandboxNwc) {
      html += isPositive ? 'Available by switching to VAM' : 'Already at minimum cost';
    } else {
      html += isPositive ? 'Achieves cost reduction goal' : 'Use VAM to minimize route spend';
    }
    html += '</div></div>';

    html += '</div>';
    container.innerHTML = html;
  }

  function renderAllocationTable(solution) {
    var container = $('result-allocation-table');
    if (!container) return;

    var alloc = solution.allocations;
    var farms = scenarioMeta.farm_names.slice();
    var markets = scenarioMeta.market_names.slice();
    while (farms.length < alloc.length) farms.push('Dummy Farm');
    while (markets.length < alloc[0].length) markets.push('Reserve Surplus');

    var html = '<div class="overflow-x-auto"><table class="w-full border-collapse text-xs sm:text-sm rounded-lg overflow-hidden border border-border dark:border-border-dark">';
    html += '<thead><tr class="bg-brand-green text-white">';
    html += '<th class="p-2.5 text-left font-medium">From / To</th>';
    for (var j = 0; j < markets.length; j++) {
      html += '<th class="p-2.5 text-center font-medium">' + escapeHtml(markets[j].replace(' Market', '')) + '</th>';
    }
    html += '<th class="p-2.5 text-center font-medium">Row Total</th>';
    html += '</tr></thead><tbody>';

    for (var i = 0; i < alloc.length; i++) {
      var rowSum = alloc[i].reduce(function (a, b) { return a + b; }, 0);
      html += '<tr class="border-b border-border dark:border-border-dark">';
      html += '<td class="p-2.5 font-medium text-brand-green bg-surface dark:bg-surface-dark whitespace-nowrap">' + escapeHtml(farms[i]) + '</td>';
      for (var jj = 0; jj < alloc[0].length; jj++) {
        var val = alloc[i][jj];
        var cls = val > 0 ? 'alloc-cell-active' : 'alloc-cell-zero';
        html += '<td class="p-2.5 text-center font-mono ' + cls + '">' + (val > 0 ? val + 't' : '-') + '</td>';
      }
      html += '<td class="p-2.5 text-center font-mono font-semibold text-txt-primary dark:text-txt-primary-dark bg-canvas dark:bg-canvas-dark">' + rowSum + 't</td>';
      html += '</tr>';
    }

    html += '</tbody></table></div>';
    container.innerHTML = html;
  }

  // ---- Level 3 WhatsApp Alert Generator ----
  function buildFarmWhatsAppLines(solution, farmIdx) {
    var farms = scenarioMeta.farm_names;
    var markets = scenarioMeta.market_names;
    var fi = Math.min(farmIdx, farms.length - 1);
    var allocRow = solution.allocations[fi] || [];
    var costsRow = (solution.costs_used && solution.costs_used[fi]) ? solution.costs_used[fi] : workingCosts[fi];
    var distRow = (geoData && geoData.distance_matrix && geoData.distance_matrix[fi]) ? geoData.distance_matrix[fi] : [];
    var supplyTonnes = workingSupply[fi] || 0;

    var lines = [];
    lines.push('FARMROUTES DISPATCH ORDER');
    lines.push('Origin: ' + farms[fi] + ' (' + supplyTonnes + 't)');
    lines.push('Conditions: ' + scenarioMeta.name + (sandboxModified ? ' [Custom]' : ''));
    lines.push('Method: ' + solution.method);
    lines.push('--------------------------------');

    var routeCount = 0;
    var corridorTotal = 0;
    for (var j = 0; j < markets.length; j++) {
      var qty = allocRow[j] || 0;
      if (qty > 0) {
        routeCount++;
        var unitC = costsRow[j] || 0;
        var subC = qty * unitC;
        corridorTotal += subC;
        var km = distRow[j] != null ? '~' + distRow[j] + 'km' : '';
        lines.push(routeCount + ') Send ' + qty + 't -> ' + markets[j]);
        lines.push('   Cost: $' + unitC + '/t (' + km + ') = $' + Math.round(subC));
      }
    }

    if (routeCount === 0 && !(allocRow.length > markets.length && allocRow[markets.length] > 0)) {
      lines.push('* No outbound market dispatches assigned.');
    }

    if (allocRow.length > markets.length && allocRow[markets.length] > 0) {
      lines.push('* Hold ' + allocRow[markets.length] + 't in local storage (surplus supply)');
    }

    lines.push('--------------------------------');
    lines.push('Corridor Spend: $' + Math.round(corridorTotal).toLocaleString());
    lines.push('Reply STATUS to confirm dispatch.');

    return {
      query: 'ROUTE ' + farms[fi].split(' ')[0].toUpperCase() + ' ' + supplyTonnes + 'T',
      text: lines.join('\n'),
    };
  }

  function renderWhatsAppAlert(solution) {
    var box = $('wa-preview-box');
    var queryEl = $('wa-farmer-query');
    if (!box || !scenarioMeta) return;

    var built = buildFarmWhatsAppLines(solution, selectedWaFarmIdx);
    if (queryEl) queryEl.textContent = built.query;
    box.textContent = built.text;
  }

  // ---- Interactive Algorithm Tableau Stepper (Tab 2) ----
  function computeStepperSnapshot(targetIdx) {
    var solution = allResults.results[selectedMethod];
    var steps = solution.steps || [];
    var costsUsed = solution.costs_used || workingCosts;
    var initSupply = solution.supply_used || workingSupply;
    var initDemand = solution.demand_used || workingDemand;

    var m = costsUsed.length;
    var n = costsUsed[0].length;
    var remSupply = initSupply.slice();
    var remDemand = initDemand.slice();
    var cumAlloc = [];
    for (var r = 0; r < m; r++) {
      cumAlloc.push(new Array(n).fill(0));
    }

    var exhaustedRows = {};
    var exhaustedCols = {};
    var limit = Math.min(targetIdx, steps.length - 1);

    for (var k = 0; k <= limit; k++) {
      var st = steps[k];
      if (st.action === 'allocate' && st.row != null && st.col != null && st.allocation != null) {
        cumAlloc[st.row][st.col] += st.allocation;
        remSupply[st.row] = Math.max(0, remSupply[st.row] - st.allocation);
        remDemand[st.col] = Math.max(0, remDemand[st.col] - st.allocation);
      } else if (st.action === 'exhaust') {
        if (st.row != null && remSupply[st.row] <= 1e-6) exhaustedRows[st.row] = true;
        if (st.col != null && remDemand[st.col] <= 1e-6) exhaustedCols[st.col] = true;
      }
    }

    return {
      step: steps[limit] || null,
      totalSteps: steps.length,
      cumAlloc: cumAlloc,
      remSupply: remSupply,
      remDemand: remDemand,
      initSupply: initSupply,
      initDemand: initDemand,
      costsUsed: costsUsed,
      exhaustedRows: exhaustedRows,
      exhaustedCols: exhaustedCols,
    };
  }

  function renderStepperState() {
    if (!allResults || !allResults.results[selectedMethod]) return;
    var solution = allResults.results[selectedMethod];
    var steps = solution.steps || [];
    var snap = computeStepperSnapshot(stepIndex);

    // Update playback buttons & progress
    var badge = $('step-counter-badge');
    if (badge) badge.textContent = 'Step ' + (steps.length > 0 ? stepIndex + 1 : 0) + ' / ' + steps.length;

    var progress = $('step-progress-bar');
    if (progress) {
      var pct = steps.length > 1 ? ((stepIndex + 1) / steps.length) * 100 : 100;
      progress.style.width = pct + '%';
    }

    var resetBtn = $('step-reset-btn');
    var prevBtn = $('step-prev-btn');
    var nextBtn = $('step-next-btn');
    var endBtn = $('step-end-btn');
    if (resetBtn) resetBtn.disabled = stepIndex <= 0;
    if (prevBtn) prevBtn.disabled = stepIndex <= 0;
    if (nextBtn) nextBtn.disabled = stepIndex >= steps.length - 1;
    if (endBtn) endBtn.disabled = stepIndex >= steps.length - 1;

    renderStepperTableau(snap);
    renderStepLog(steps);

    // If user is currently viewing Stepper tab, also show progressive partial allocations on map
    if (activeTab === 'stepper') {
      window.dispatchEvent(new CustomEvent('stepperMapPreview', {
        detail: {
          allocations: snap.cumAlloc,
          activeRow: snap.step ? snap.step.row : null,
          activeCol: snap.step ? snap.step.col : null,
        },
      }));
    }
  }

  function renderStepperTableau(snap) {
    var container = $('stepper-tableau');
    if (!container) return;

    var farms = scenarioMeta.farm_names.slice();
    var markets = scenarioMeta.market_names.slice();
    while (farms.length < snap.costsUsed.length) farms.push('Dummy Farm');
    while (markets.length < snap.costsUsed[0].length) markets.push('Dummy Market');

    var curStep = snap.step;
    var curAction = curStep ? curStep.action : '';

    var html = '<table class="w-full border-collapse text-xs sm:text-sm">';
    html += '<thead><tr class="bg-brand-green text-white">';
    html += '<th class="p-2 text-left font-medium">From / To</th>';
    for (var j = 0; j < markets.length; j++) {
      var colCross = snap.exhaustedCols[j] ? 'opacity-50 line-through' : '';
      html += '<th class="p-2 text-center font-medium ' + colCross + '">' + escapeHtml(markets[j].replace(' Market', '')) + '</th>';
    }
    html += '<th class="p-2 text-center font-medium">Rem. Supply</th>';
    html += '</tr></thead><tbody>';

    for (var i = 0; i < snap.costsUsed.length; i++) {
      var isRowCrossed = !!snap.exhaustedRows[i];
      html += '<tr class="border-b border-border dark:border-border-dark bg-surface dark:bg-surface-dark">';
      html += '<td class="p-2 font-medium text-brand-green ' + (isRowCrossed ? 'tableau-cell-exhausted' : '') + '">' + escapeHtml(farms[i].replace(' District', '').replace(' Area', '')) + '</td>';

      for (var jj = 0; jj < snap.costsUsed[0].length; jj++) {
        var isTarget = curStep && curStep.row === i && curStep.col === jj;
        var isRowTarget = curStep && curAction === 'select' && curStep.row === i;
        var isColTarget = curStep && curAction === 'select' && curStep.col === jj;
        var isCrossed = isRowCrossed || !!snap.exhaustedCols[jj];
        var allocVal = snap.cumAlloc[i][jj];

        var cellCls = '';
        if (isTarget) {
          cellCls = 'tableau-cell-target';
        } else if (allocVal > 0) {
          cellCls = 'bg-brand-green-tint/70 dark:bg-brand-green/20';
        } else if (isRowTarget || isColTarget) {
          cellCls = 'bg-brand-amber-tint/40 dark:bg-brand-amber/10';
        } else if (isCrossed) {
          cellCls = 'tableau-cell-exhausted';
        }

        html += '<td class="p-2 text-center border-l border-border/60 dark:border-border-dark transition-colors ' + cellCls + '">';
        html += '<div class="text-[10px] font-mono text-txt-muted dark:text-txt-muted-dark">$' + snap.costsUsed[i][jj] + '</div>';
        html += '<div class="font-mono font-bold text-sm ' + (allocVal > 0 ? 'text-brand-green' : 'text-txt-muted/40') + '">';
        html += allocVal > 0 ? allocVal + 't' : '&middot;';
        html += '</div></td>';
      }

      html += '<td class="p-2 text-center font-mono text-xs ' + (isRowCrossed ? 'tableau-cell-exhausted text-cost-bad' : 'text-brand-green font-semibold') + '">';
      html += snap.remSupply[i] + ' / ' + snap.initSupply[i] + 't</td>';
      html += '</tr>';
    }

    html += '<tr class="bg-brand-amber-tint/50 dark:bg-brand-amber/10">';
    html += '<td class="p-2 font-medium text-brand-amber">Rem. Demand</td>';
    for (var k = 0; k < markets.length; k++) {
      var colEx = !!snap.exhaustedCols[k];
      html += '<td class="p-2 text-center font-mono text-xs ' + (colEx ? 'tableau-cell-exhausted text-cost-bad' : 'text-brand-amber font-semibold') + '">';
      html += snap.remDemand[k] + ' / ' + snap.initDemand[k] + 't</td>';
    }
    html += '<td class="p-2 text-center font-mono text-xs font-semibold text-txt-primary dark:text-txt-primary-dark">Step ' + (curStep ? curStep.number : 0) + '</td>';
    html += '</tr>';

    html += '</tbody></table>';
    container.innerHTML = html;
  }

  function renderStepLog(steps) {
    var container = $('result-step-log');
    if (!container) return;

    if (!steps || steps.length === 0) {
      container.innerHTML = '<p class="text-sm text-txt-muted dark:text-txt-muted-dark p-4">No steps recorded.</p>';
      return;
    }

    var actionLabels = {
      allocate: 'Allocate',
      exhaust: 'Exhausted',
      select: 'Select Cell',
      penalty: 'Penalty',
      balance: 'Balance',
      complete: 'Completed',
    };

    var html = '';
    steps.forEach(function (step, idx) {
      var desc = replaceGenericNames(step.description);
      var action = step.action || 'allocate';
      var label = actionLabels[action] || action;
      var activeCls = idx === stepIndex ? ' active-step' : '';

      html += '<div class="step-entry clickable' + activeCls + '" data-step-idx="' + idx + '" tabindex="0">';
      html += '<div class="step-number" data-action="' + action + '">' + step.number + '</div>';
      html += '<div class="step-desc">';
      html += '<span class="step-action-tag" data-action="' + action + '">' + escapeHtml(label) + '</span>';
      html += '<span class="step-desc-text">' + escapeHtml(desc) + '</span>';
      if (step.allocation != null && step.allocation > 0) {
        html += '<span class="step-allocation-badge">+' + step.allocation + 't</span>';
      }
      html += '</div></div>';
    });

    container.innerHTML = html;

    // Wire click-to-jump
    container.querySelectorAll('.step-entry').forEach(function (entry) {
      entry.addEventListener('click', function () {
        stopPlayback();
        stepIndex = parseInt(entry.getAttribute('data-step-idx'), 10);
        renderStepperState();
      });
    });

    // Keep active row visible INSIDE the log container without scrolling the outer page
    var activeRow = container.querySelector('.step-entry.active-step');
    if (activeRow) {
      var targetTop = activeRow.offsetTop - container.clientHeight / 2 + activeRow.clientHeight / 2;
      container.scrollTop = Math.max(0, targetTop);
    }
  }

  function replaceGenericNames(text) {
    if (!scenarioMeta) return text;
    var farms = scenarioMeta.farm_names;
    var markets = scenarioMeta.market_names;
    for (var i = 0; i < farms.length; i++) {
      text = text.split('Farm ' + (i + 1)).join(farms[i]);
    }
    for (var j = 0; j < markets.length; j++) {
      text = text.split('Market ' + String.fromCharCode(65 + j)).join(markets[j]);
    }
    return text;
  }

  // ---- Playback Controls ----
  function stopPlayback() {
    if (playTimer) {
      clearInterval(playTimer);
      playTimer = null;
    }
    var label = $('step-play-label');
    if (label) label.textContent = 'Play Steps';
  }

  function togglePlayback() {
    if (playTimer) {
      stopPlayback();
      return;
    }
    var solution = allResults && allResults.results[selectedMethod];
    if (!solution || !solution.steps || solution.steps.length === 0) return;

    if (stepIndex >= solution.steps.length - 1) {
      stepIndex = 0;
      renderStepperState();
    }

    var label = $('step-play-label');
    if (label) label.textContent = 'Pause';

    playTimer = setInterval(function () {
      if (stepIndex < solution.steps.length - 1) {
        stepIndex++;
        renderStepperState();
      } else {
        stopPlayback();
      }
    }, 950);
  }

  // ---- Tab 3: Method Benchmark Table ----
  function renderMethodBenchmark() {
    var panel = $('comparison-panel');
    var insightEl = $('method-insight-text');
    if (!panel || !allResults) return;

    var res = allResults.results;
    var optCost = allResults.optimal_cost != null ? allResults.optimal_cost : res.vam.total_cost;
    var habitCost = !sandboxModified ? scenarioMeta.habit_cost : null;

    var rows = [
      { key: 'nwc', name: res.nwc.method, cost: res.nwc.total_cost, steps: res.nwc.steps.length },
      { key: 'least_cost', name: res.least_cost.method, cost: res.least_cost.total_cost, steps: res.least_cost.steps.length },
      { key: 'vam', name: res.vam.method, cost: res.vam.total_cost, steps: res.vam.steps.length },
    ];

    var html = '<h3 class="font-heading font-semibold text-base text-txt-primary dark:text-txt-primary-dark mb-3">Method Performance Matrix</h3>';
    html += '<div class="overflow-x-auto"><table class="w-full border-collapse text-xs sm:text-sm">';
    html += '<thead><tr class="bg-brand-green text-white">';
    html += '<th class="p-2.5 text-left font-medium rounded-tl-lg">Strategy / Method</th>';
    html += '<th class="p-2.5 text-center font-medium">Total Cost</th>';
    html += '<th class="p-2.5 text-center font-medium">vs. Optimal</th>';
    html += '<th class="p-2.5 text-center font-medium rounded-tr-lg">Steps</th>';
    html += '</tr></thead><tbody>';

    if (habitCost != null) {
      var habitDiffPct = (((habitCost - optCost) / optCost) * 100).toFixed(1);
      html += '<tr class="border-b border-border dark:border-border-dark bg-red-50/70 dark:bg-red-900/10">';
      html += '<td class="p-2.5 font-medium text-cost-bad">' + escapeHtml(scenarioMeta.habit_label || 'Farmer Habit Baseline') + '</td>';
      html += '<td class="p-2.5 text-center font-mono font-bold text-cost-bad">$' + Math.round(habitCost).toLocaleString() + '</td>';
      html += '<td class="p-2.5 text-center text-cost-bad font-mono">+' + habitDiffPct + '%</td>';
      html += '<td class="p-2.5 text-center text-txt-muted">Unguided</td>';
      html += '</tr>';
    }

    rows.forEach(function (r) {
      var isOpt = Math.abs(r.cost - optCost) < 0.01;
      var diffPct = optCost > 0 ? (((r.cost - optCost) / optCost) * 100).toFixed(1) : '0.0';
      var activeRowCls = r.key === selectedMethod ? 'ring-1 ring-inset ring-brand-green ' : '';
      var bestCls = isOpt ? 'comparison-best' : '';

      html += '<tr class="border-b border-border dark:border-border-dark ' + bestCls + ' ' + activeRowCls + '">';
      html += '<td class="p-2.5 font-medium">' + escapeHtml(r.name) + (isOpt ? ' <span class="text-[11px] text-cost-good">(Optimal)</span>' : '') + '</td>';
      html += '<td class="p-2.5 text-center font-mono font-bold">$' + Math.round(r.cost).toLocaleString() + '</td>';
      html += '<td class="p-2.5 text-center font-mono ' + (isOpt ? 'text-cost-good' : 'text-brand-amber') + '">' + (isOpt ? 'Optimal' : '+' + diffPct + '%') + '</td>';
      html += '<td class="p-2.5 text-center font-mono">' + r.steps + '</td>';
      html += '</tr>';
    });

    html += '<tr class="bg-green-50 dark:bg-green-900/15">';
    html += '<td class="p-2.5 font-medium text-cost-good rounded-bl-lg">HiGHS LP Solver (Benchmark)</td>';
    html += '<td class="p-2.5 text-center font-mono font-bold text-cost-good">$' + Math.round(optCost).toLocaleString() + '</td>';
    html += '<td class="p-2.5 text-center text-cost-good font-mono">True Min</td>';
    html += '<td class="p-2.5 text-center rounded-br-lg">-</td>';
    html += '</tr></tbody></table></div>';
    panel.innerHTML = html;

    if (insightEl) {
      var msg = '';
      if (res.vam.total_cost < res.least_cost.total_cost) {
        msg = "Vogel's Approximation ($" + Math.round(res.vam.total_cost).toLocaleString() + ') outperforms Least Cost ($' + Math.round(res.least_cost.total_cost).toLocaleString() + ') and NWC ($' + Math.round(res.nwc.total_cost).toLocaleString() + ') by accounting for opportunity penalties before making greedy allocations.';
      } else if (res.vam.total_cost < res.nwc.total_cost) {
        msg = "Both Least Cost and Vogel's Method achieve the mathematical optimum ($" + Math.round(optCost).toLocaleString() + '), saving $' + Math.round(res.nwc.total_cost - optCost).toLocaleString() + ' over Northwest Corner ($' + Math.round(res.nwc.total_cost).toLocaleString() + ').';
      } else {
        msg = 'All three heuristics reached $' + Math.round(optCost).toLocaleString() + ' on this matrix configuration.';
      }
      if (habitCost != null && habitCost > optCost) {
        var pctVsHabit = (((habitCost - optCost) / habitCost) * 100).toFixed(1);
        msg += ' Compared to unguided farmer habit ($' + Math.round(habitCost).toLocaleString() + '), FarmRoutes saves $' + Math.round(habitCost - optCost).toLocaleString() + ' (' + pctVsHabit + '% reduction).';
      }
      insightEl.textContent = msg;
    }
  }

  // ---- Map Communication ----
  function dispatchMapRoutes(solution, baselineCost) {
    window.dispatchEvent(new CustomEvent('routesSolved', {
      detail: {
        geo: geoData,
        allocations: solution.allocations,
        habitAllocations: (!sandboxModified && scenarioMeta.habit_allocations) ? scenarioMeta.habit_allocations : null,
        costs: solution.costs_used || workingCosts,
        distanceMatrix: geoData ? geoData.distance_matrix : null,
        total_cost: solution.total_cost,
        optimal_cost: solution.optimal_cost,
        habit_cost: baselineCost,
        method: solution.method,
        farm_names: scenarioMeta.farm_names,
        market_names: scenarioMeta.market_names,
        overlayMode: currentOverlayMode,
      },
    }));
  }

  // ---- Workspace Tab Switching ----
  function switchTab(tabName) {
    activeTab = tabName;
    if (tabName !== 'stepper') {
      stopPlayback();
    }

    document.querySelectorAll('.workspace-tab-btn').forEach(function (btn) {
      var isMatch = btn.getAttribute('data-tab') === tabName;
      btn.classList.toggle('active', isMatch);
      btn.setAttribute('aria-selected', isMatch ? 'true' : 'false');
    });

    ['dispatch', 'stepper', 'benchmark'].forEach(function (t) {
      var p = $('panel-' + t);
      if (p) p.classList.toggle('hidden', t !== tabName);
    });

    if (tabName === 'stepper') {
      renderStepperState();
    } else if (allResults && allResults.results[selectedMethod]) {
      // Restore full route visualization on map when leaving Stepper
      var baselineCost = (!sandboxModified && scenarioMeta.habit_cost != null)
        ? scenarioMeta.habit_cost
        : allResults.results.nwc.total_cost;
      dispatchMapRoutes(allResults.results[selectedMethod], baselineCost);
    }

    if (tabName === 'benchmark') {
      requestAnimationFrame(function () {
        window.dispatchEvent(new CustomEvent('resizeChart'));
      });
    }
  }

  // ---- Comprehensive Official Dispatch Receipt & CSV Export ----
  function generateReceiptRef() {
    var d = new Date();
    function pad(n) { return n < 10 ? '0' + n : String(n); }
    return 'FR-BYO-' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes());
  }

  function buildDispatchReceiptData(solution, baselineCost, baselineLabel) {
    if (!solution || !scenarioMeta) return null;
    var manifest = buildCorridorManifest(solution);
    var selectedCost = solution.total_cost;
    var optCost = solution.optimal_cost != null ? solution.optimal_cost : selectedCost;
    var isSandboxNwc = sandboxModified && selectedMethod === 'nwc';

    var gapCost = Math.max(0, selectedCost - optCost);
    var savedCost = isSandboxNwc ? gapCost : (baselineCost - selectedCost);
    var denom = isSandboxNwc ? selectedCost : baselineCost;
    var savedPct = denom > 0 ? ((savedCost / denom) * 100).toFixed(1) : '0.0';

    var totalSupply = workingSupply.reduce(function (a, b) { return a + b; }, 0);
    var totalDemand = workingDemand.reduce(function (a, b) { return a + b; }, 0);

    var waBriefs = [];
    for (var fi = 0; fi < manifest.farms.length; fi++) {
      waBriefs.push({
        farm: manifest.farms[fi],
        text: buildFarmWhatsAppLines(solution, fi).text,
      });
    }

    return {
      refId: generateReceiptRef(),
      timestamp: new Date().toLocaleString(),
      scenarioName: scenarioMeta.name + (sandboxModified ? ' (Custom Sandbox)' : ''),
      scenarioKey: currentScenario,
      methodName: solution.method,
      selectedCost: selectedCost,
      optCost: optCost,
      gapCost: gapCost,
      baselineCost: baselineCost,
      baselineLabel: baselineLabel,
      isSandboxNwc: isSandboxNwc,
      savedCost: savedCost,
      savedPct: savedPct,
      totalSupply: totalSupply,
      totalDemand: totalDemand,
      wasBalanced: solution.was_balanced,
      balanceAction: solution.balance_action,
      warnings: solution.warnings || [],
      manifest: manifest,
      waBriefs: waBriefs,
      allocations: solution.allocations,
      costsUsed: solution.costs_used || workingCosts,
    };
  }

  function buildDispatchReceiptHTML(receipt) {
    if (!receipt) return '';
    var m = receipt.manifest;
    var totalTonnesAll = Math.max(receipt.totalSupply, receipt.totalDemand) || 1;
    var totalTonneKm = Math.round(m.totalTonneKm);
    var avgKm = m.avgKmPerTonne.toFixed(1);

    var statusPill = receipt.gapCost < 0.5
      ? '<span style="display:inline-block;padding:2px 8px;border-radius:999px;background:#dcfce7;color:#15803d;font-weight:700;font-size:11px;border:1px solid #86efac;">MATCHES LP OPTIMUM</span>'
      : '<span style="display:inline-block;padding:2px 8px;border-radius:999px;background:#fef3c7;color:#b45309;font-weight:700;font-size:11px;border:1px solid #fcd34d;">+$' + Math.round(receipt.gapCost).toLocaleString() + ' OPTIMIZATION GAP</span>';

    var html = '';
    // Header Band
    html += '<div class="receipt-header-band">';
    html += '  <div style="display:flex;align-items:flex-start;gap:12px;">';
    html += '    <svg width="38" height="38" viewBox="0 0 38 38" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">';
    html += '      <rect width="38" height="38" rx="8" fill="#1b5e3b"/>';
    html += '      <path d="M10 25L18 11L28 24M14 25h14" stroke="#f59e0b" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" fill="none"/>';
    html += '      <circle cx="10" cy="25" r="2.2" fill="#fff"/><circle cx="18" cy="11" r="2.2" fill="#fff"/><circle cx="28" cy="24" r="2.2" fill="#fff"/>';
    html += '    </svg>';
    html += '    <div>';
    html += '      <div style="font-size:11px;font-weight:700;letter-spacing:0.08em;color:#1b5e3b;text-transform:uppercase;">FarmRoutes Cooperative Logistics &amp; Optimization</div>';
    html += '      <h3 style="margin:2px 0 3px;font-size:18px;font-weight:800;color:#0f172a;letter-spacing:-0.01em;">OFFICIAL DISPATCH MANIFEST &amp; ROUTE RECEIPT</h3>';
    html += '      <div style="font-size:11px;color:#475569;">Bulawayo Agricultural Corridors &middot; Research Author: Marvellous Chaipa (NUST, Bulawayo)</div>';
    html += '    </div>';
    html += '  </div>';
    html += '  <div style="text-align:right;font-size:11px;color:#334155;">';
    html += '    <div><strong>Ref ID:</strong> <span style="font-family:JetBrains Mono,monospace;">' + escapeHtml(receipt.refId) + '</span></div>';
    html += '    <div><strong>Generated:</strong> ' + escapeHtml(receipt.timestamp) + '</div>';
    html += '    <div style="margin-top:4px;">' + statusPill + '</div>';
    html += '  </div>';
    html += '</div>';

    // Operating Profile Strip
    html += '<div style="display:flex;flex-wrap:wrap;gap:12px 24px;padding:8px 12px;margin-bottom:12px;border-radius:6px;background:#f1f5f9;border:1px solid #cbd5e1;font-size:11.5px;color:#1e293b;">';
    html += '  <div><strong>Operating Scenario:</strong> ' + escapeHtml(receipt.scenarioName) + '</div>';
    html += '  <div><strong>Solving Algorithm:</strong> ' + escapeHtml(receipt.methodName) + '</div>';
    html += '  <div><strong>Balancing Status:</strong> ' + (receipt.wasBalanced ? 'Balanced (' + receipt.totalSupply + 't = ' + receipt.totalDemand + 't)' : escapeHtml(receipt.balanceAction || 'Dummy-Balanced')) + '</div>';
    html += '</div>';

    // Warnings if any
    if (receipt.warnings.length > 0 || m.closedCorridors.length > 0) {
      html += '<div style="padding:8px 12px;margin-bottom:12px;border-radius:6px;background:#fffbeb;border:1px solid #f59e0b;color:#78350f;font-size:11.5px;">';
      html += '  <strong>Operational Notices &amp; Road Closures:</strong>';
      if (m.closedCorridors.length > 0) {
        html += '<div>Closed Corridors ($999/t penalty): ' + escapeHtml(m.closedCorridors.join('; ')) + '</div>';
      }
      receipt.warnings.forEach(function (w) {
        html += '<div>&bull; ' + escapeHtml(w) + '</div>';
      });
      html += '</div>';
    }

    // 4-Box Financial & Efficiency KPI Grid
    var thirdTitle = receipt.isSandboxNwc ? 'Optimization Potential' : 'Savings vs. Baseline';
    var thirdVal = receipt.isSandboxNwc
      ? ('$' + Math.round(receipt.savedCost).toLocaleString() + ' (' + receipt.savedPct + '%)')
      : (receipt.savedCost >= 0.5 ? '$' + Math.round(receipt.savedCost).toLocaleString() + ' (' + receipt.savedPct + '%)' : '+$' + Math.round(Math.abs(receipt.savedCost)).toLocaleString() + ' Higher');
    var thirdSub = receipt.isSandboxNwc
      ? 'Switch to VAM / LC benchmark'
      : ('vs. ' + receipt.baselineLabel + ' ($' + Math.round(receipt.baselineCost).toLocaleString() + ')');

    html += '<div class="receipt-kpi-grid">';
    html += '  <div class="receipt-kpi-box"><div style="font-size:10px;text-transform:uppercase;color:#475569;font-weight:600;">Total Dispatch Spend</div><div style="font-size:18px;font-weight:800;font-family:JetBrains Mono,monospace;color:#1b5e3b;">$' + Math.round(receipt.selectedCost).toLocaleString() + '</div><div style="font-size:10.5px;color:#64748b;">' + escapeHtml(receipt.methodName) + '</div></div>';
    html += '  <div class="receipt-kpi-box"><div style="font-size:10px;text-transform:uppercase;color:#475569;font-weight:600;">LP Optimal Benchmark</div><div style="font-size:18px;font-weight:800;font-family:JetBrains Mono,monospace;color:#0f172a;">$' + Math.round(receipt.optCost).toLocaleString() + '</div><div style="font-size:10.5px;color:#64748b;">SciPy HiGHS Reference</div></div>';
    html += '  <div class="receipt-kpi-box"><div style="font-size:10px;text-transform:uppercase;color:#475569;font-weight:600;">' + thirdTitle + '</div><div style="font-size:18px;font-weight:800;font-family:JetBrains Mono,monospace;color:' + (receipt.savedCost >= 0.5 && !receipt.isSandboxNwc ? '#15803d' : '#b45309') + ';">' + thirdVal + '</div><div style="font-size:10.5px;color:#64748b;">' + escapeHtml(thirdSub) + '</div></div>';
    html += '  <div class="receipt-kpi-box"><div style="font-size:10px;text-transform:uppercase;color:#475569;font-weight:600;">Network Load</div><div style="font-size:18px;font-weight:800;font-family:JetBrains Mono,monospace;color:#0f172a;">' + m.realTonnes + 't</div><div style="font-size:10.5px;color:#64748b;">' + m.activeRealRoutes + ' routes &middot; ' + totalTonneKm.toLocaleString() + ' t-km (' + avgKm + ' km/t)</div></div>';
    html += '</div>';

    // Itemized Corridor Manifest Table
    html += '<div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:#1b5e3b;margin-bottom:6px;">Itemized Corridor Dispatch Manifest</div>';
    html += '<table class="receipt-table">';
    html += '  <thead><tr>';
    html += '    <th>#</th><th>Origin Farm Hub</th><th>Destination Market</th><th style="text-align:right;">Distance</th><th style="text-align:right;">Tonnes</th><th style="text-align:right;">Rate ($/t)</th><th style="text-align:right;">Line Total</th><th style="text-align:right;">Share</th><th>Status</th>';
    html += '  </tr></thead>';
    html += '  <tbody>';
    m.items.forEach(function (it, idx) {
      var sharePct = ((it.tonnes / totalTonnesAll) * 100).toFixed(1) + '%';
      var statusTxt = it.isDummy ? 'Dummy Buffer' : (it.isDetour ? 'Emergency Detour' : 'Active Trunk');
      html += '  <tr>';
      html += '    <td style="font-family:JetBrains Mono,monospace;">' + (idx + 1) + '</td>';
      html += '    <td style="font-weight:600;">' + escapeHtml(it.farm) + '</td>';
      html += '    <td>' + escapeHtml(it.market) + '</td>';
      html += '    <td style="text-align:right;font-family:JetBrains Mono,monospace;">' + (it.km != null ? '~' + it.km + ' km' : '-') + '</td>';
      html += '    <td style="text-align:right;font-family:JetBrains Mono,monospace;font-weight:700;">' + it.tonnes + 't</td>';
      html += '    <td style="text-align:right;font-family:JetBrains Mono,monospace;">$' + it.cost + '</td>';
      html += '    <td style="text-align:right;font-family:JetBrains Mono,monospace;font-weight:700;">$' + Math.round(it.routeCost).toLocaleString() + '</td>';
      html += '    <td style="text-align:right;font-family:JetBrains Mono,monospace;">' + sharePct + '</td>';
      html += '    <td>' + statusTxt + '</td>';
      html += '  </tr>';
    });
    html += '  </tbody>';
    html += '  <tfoot><tr>';
    html += '    <td colspan="3">TOTAL AUTHORIZED NETWORK DISPATCH</td>';
    html += '    <td style="text-align:right;font-family:JetBrains Mono,monospace;">' + totalTonneKm.toLocaleString() + ' t-km</td>';
    html += '    <td style="text-align:right;font-family:JetBrains Mono,monospace;">' + m.realTonnes + 't</td>';
    html += '    <td style="text-align:right;">-</td>';
    html += '    <td style="text-align:right;font-family:JetBrains Mono,monospace;">$' + Math.round(receipt.selectedCost).toLocaleString() + '</td>';
    html += '    <td style="text-align:right;font-family:JetBrains Mono,monospace;">100%</td>';
    html += '    <td>Verified</td>';
    html += '  </tr></tfoot>';
    html += '</table>';

    // Supply & Demand Constraint Audit Table
    html += '<div class="receipt-keep-together" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-bottom:12px;">';
    html += '  <div>';
    html += '    <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#334155;margin-bottom:4px;">Farm Supply Verification</div>';
    html += '    <table class="receipt-table" style="margin-bottom:0;"><thead><tr><th>Farm Hub</th><th style="text-align:right;">Available</th><th style="text-align:right;">Dispatched</th></tr></thead><tbody>';
    for (var fi = 0; fi < m.farms.length; fi++) {
      var dispatchedF = 0;
      for (var mc = 0; mc < m.markets.length; mc++) {
        dispatchedF += (receipt.allocations[fi] && receipt.allocations[fi][mc]) || 0;
      }
      html += '<tr><td>' + escapeHtml(m.farms[fi]) + '</td><td style="text-align:right;font-family:JetBrains Mono,monospace;">' + workingSupply[fi] + 't</td><td style="text-align:right;font-family:JetBrains Mono,monospace;font-weight:700;">' + dispatchedF + 't</td></tr>';
    }
    html += '    </tbody></table>';
    html += '  </div>';
    html += '  <div>';
    html += '    <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#334155;margin-bottom:4px;">Market Demand Verification</div>';
    html += '    <table class="receipt-table" style="margin-bottom:0;"><thead><tr><th>Wholesale Market</th><th style="text-align:right;">Required</th><th style="text-align:right;">Delivered</th></tr></thead><tbody>';
    for (var mi = 0; mi < m.markets.length; mi++) {
      var deliveredM = 0;
      for (var fr = 0; fr < m.farms.length; fr++) {
        deliveredM += (receipt.allocations[fr] && receipt.allocations[fr][mi]) || 0;
      }
      html += '<tr><td>' + escapeHtml(m.markets[mi]) + '</td><td style="text-align:right;font-family:JetBrains Mono,monospace;">' + workingDemand[mi] + 't</td><td style="text-align:right;font-family:JetBrains Mono,monospace;font-weight:700;">' + deliveredM + 't</td></tr>';
    }
    html += '    </tbody></table>';
    html += '  </div>';
    html += '</div>';

    // Cooperative Driver SMS / WhatsApp Quick-Send Reference
    html += '<div class="receipt-keep-together" style="margin-bottom:10px;">';
    html += '  <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#334155;margin-bottom:5px;">Cooperative Driver Dispatch Commands (WhatsApp / SMS Level 3)</div>';
    html += '  <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;">';
    receipt.waBriefs.forEach(function (b) {
      html += '  <pre style="margin:0;padding:7px 9px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:6px;font-family:JetBrains Mono,monospace;font-size:9.5px;line-height:1.35;white-space:pre-wrap;color:#0f172a;">' + escapeHtml(b.text) + '</pre>';
    });
    html += '  </div>';
    html += '</div>';

    // Field Verification & Sign-Off Block
    html += '<div class="receipt-sig-grid receipt-keep-together">';
    html += '  <div><div style="height:26px;border-bottom:1px solid #334155;margin-bottom:4px;"></div><div style="font-size:10.5px;font-weight:700;color:#0f172a;">Cooperative Dispatch Officer</div><div style="font-size:9.5px;color:#64748b;">Signature &amp; Authorization Date</div></div>';
    html += '  <div><div style="height:26px;border-bottom:1px solid #334155;margin-bottom:4px;"></div><div style="font-size:10.5px;font-weight:700;color:#0f172a;">Haulage Driver / Vehicle Reg</div><div style="font-size:9.5px;color:#64748b;">Depart Time &amp; Waybill Check</div></div>';
    html += '  <div><div style="height:26px;border-bottom:1px solid #334155;margin-bottom:4px;"></div><div style="font-size:10.5px;font-weight:700;color:#0f172a;">Market Intake Clerk</div><div style="font-size:9.5px;color:#64748b;">Weighbridge Verification &amp; Stamp</div></div>';
    html += '</div>';

    return html;
  }

  function refreshReceiptSheets(solution, baselineCost, baselineLabel) {
    var receipt = buildDispatchReceiptData(solution, baselineCost, baselineLabel);
    if (!receipt) return;
    window._latestDispatchReceipt = receipt;
    var markup = buildDispatchReceiptHTML(receipt);
    var printSheet = $('printable-dispatch-receipt');
    if (printSheet) printSheet.innerHTML = markup;
    var modalBody = $('receipt-modal-body');
    if (modalBody && $('dispatch-receipt-modal') && $('dispatch-receipt-modal').open) {
      modalBody.innerHTML = markup;
    }
  }

  function openReceiptModal() {
    var solution = allResults && allResults.results && allResults.results[selectedMethod];
    if (!solution) {
      showToast('info', 'Wait for the current route optimization to finish before opening the receipt.');
      return;
    }
    var baselineCost = (!sandboxModified && scenarioMeta.habit_cost != null)
      ? scenarioMeta.habit_cost
      : allResults.results.nwc.total_cost;
    var baselineLabel = (!sandboxModified && scenarioMeta.habit_label)
      ? scenarioMeta.habit_label
      : 'Northwest Corner Baseline';

    var receipt = buildDispatchReceiptData(solution, baselineCost, baselineLabel);
    window._latestDispatchReceipt = receipt;
    var markup = buildDispatchReceiptHTML(receipt);
    var printSheet = $('printable-dispatch-receipt');
    var modalBody = $('receipt-modal-body');
    if (printSheet) printSheet.innerHTML = markup;
    if (modalBody) modalBody.innerHTML = markup;

    openModal($('dispatch-receipt-modal'));
  }

  function csvCell(val) {
    var s = String(val == null ? '' : val);
    if (s.indexOf(',') !== -1 || s.indexOf('"') !== -1 || s.indexOf('\n') !== -1) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  }

  function exportDispatchCSV() {
    var r = window._latestDispatchReceipt;
    if (!r) {
      showToast('warning', 'No route calculation available to export.');
      return;
    }
    var rows = [];
    rows.push(['FarmRoutes Official Dispatch Manifest']);
    rows.push(['Reference ID', r.refId]);
    rows.push(['Generated', r.timestamp]);
    rows.push(['Scenario', r.scenarioName]);
    rows.push(['Algorithm', r.methodName]);
    rows.push(['Total Dispatch Cost (USD)', r.selectedCost]);
    rows.push(['LP Optimal Benchmark (USD)', r.optCost]);
    rows.push([r.isSandboxNwc ? 'Optimization Potential vs VAM/LP (USD)' : ('Savings vs ' + r.baselineLabel + ' (USD)'), r.savedCost]);
    rows.push([]);
    rows.push(['Route #', 'Origin Farm', 'Destination Market', 'Distance (km)', 'Tonnes (t)', 'Unit Rate ($/t)', 'Line Cost ($)', 'Status']);
    r.manifest.items.forEach(function (it, idx) {
      rows.push([
        idx + 1,
        it.farm,
        it.market,
        it.km != null ? it.km : 'N/A',
        it.tonnes,
        it.cost,
        Math.round(it.routeCost),
        it.isDummy ? 'Dummy Buffer' : (it.isDetour ? 'Emergency Detour' : 'Active Trunk'),
      ]);
    });

    var csvText = rows.map(function (line) {
      return line.map(csvCell).join(',');
    }).join('\r\n');

    var blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
    var url = URL.createObjectURL(blob);
    var link = document.createElement('a');
    link.href = url;
    link.download = 'farmroutes-dispatch-' + r.scenarioKey + '.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(function () { URL.revokeObjectURL(url); }, 250);
    showToast('success', 'Exported Excel CSV manifest (' + link.download + ').');
  }

  function printOfficialReceipt() {
    var solution = allResults && allResults.results && allResults.results[selectedMethod];
    if (solution) {
      var baselineCost = (!sandboxModified && scenarioMeta.habit_cost != null)
        ? scenarioMeta.habit_cost
        : allResults.results.nwc.total_cost;
      var baselineLabel = (!sandboxModified && scenarioMeta.habit_label)
        ? scenarioMeta.habit_label
        : 'Northwest Corner Baseline';
      refreshReceiptSheets(solution, baselineCost, baselineLabel);
    }

    var receiptDialog = $('dispatch-receipt-modal');
    var wasOpen = receiptDialog && receiptDialog.open;
    if (wasOpen) {
      closeModal(receiptDialog);
    }

    if (wasOpen) {
      var restoreAfterPrint = function () {
        window.removeEventListener('afterprint', restoreAfterPrint);
        openModal(receiptDialog);
      };
      window.addEventListener('afterprint', restoreAfterPrint);
    }

    window.print();
  }

  function copyReceiptSummary() {
    var r = window._latestDispatchReceipt;
    if (!r) return;
    var lines = [
      'FARMROUTES DISPATCH RECEIPT (' + r.refId + ')',
      'Scenario: ' + r.scenarioName + ' | Method: ' + r.methodName,
      'Total Cost: $' + Math.round(r.selectedCost).toLocaleString() + ' (LP Optimal: $' + Math.round(r.optCost).toLocaleString() + ')',
      '--- Routes ---',
    ];
    r.manifest.items.forEach(function (it, idx) {
      lines.push((idx + 1) + '. ' + it.farm + ' -> ' + it.market + ': ' + it.tonnes + 't @ $' + it.cost + '/t = $' + Math.round(it.routeCost));
    });
    var text = lines.join('\n');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        showToast('success', 'Dispatch manifest summary copied to clipboard.');
      }).catch(function () {
        showToast('error', 'Clipboard permission denied; copy manually from preview.');
      });
    }
  }

  // ---- Guided System Walkthrough & Custom Setup Wizard ----
  function openDispatchWizard(initialMode) {
    if (!scenarioMeta) return;
    wizardState = {
      open: true,
      mode: initialMode === 'setup' ? 'setup' : 'tour',
      tourStep: 1,
      step: 1,
      dirty: false,
      scenario: currentScenario,
      method: selectedMethod,
      costs: deepCopy2D(workingCosts),
      supply: workingSupply.slice(),
      demand: workingDemand.slice(),
      blocked: Object.assign({}, blockedCells),
    };
    var guard = $('wizard-dirty-guard');
    if (guard) guard.classList.add('hidden');
    showWizardValidation('');
    renderWizardContents();
    setWizardMode(wizardState.mode);
    openModal($('dispatch-wizard-modal'));
  }

  function setWizardMode(mode) {
    wizardState.mode = mode === 'setup' ? 'setup' : 'tour';
    var isTour = wizardState.mode === 'tour';

    var tourBtn = $('wizard-mode-tour-btn');
    var setupBtn = $('wizard-mode-setup-btn');
    if (tourBtn) {
      tourBtn.setAttribute('aria-selected', isTour ? 'true' : 'false');
      tourBtn.className = 'wiz-mode-btn px-3 py-1.5 rounded-md transition-colors ' +
        (isTour ? 'font-semibold bg-brand-green text-white' : 'font-medium text-txt-secondary dark:text-txt-secondary-dark hover:text-txt-primary dark:hover:text-white');
    }
    if (setupBtn) {
      setupBtn.setAttribute('aria-selected', !isTour ? 'true' : 'false');
      setupBtn.className = 'wiz-mode-btn px-3 py-1.5 rounded-md transition-colors ' +
        (!isTour ? 'font-semibold bg-brand-green text-white' : 'font-medium text-txt-secondary dark:text-txt-secondary-dark hover:text-txt-primary dark:hover:text-white');
    }

    var titleEl = $('wizard-title');
    var subEl = $('wizard-subtitle');
    if (titleEl) titleEl.textContent = isTour ? 'FarmRoutes System Guide' : 'Custom Dispatch Scenario Builder';
    if (subEl) {
      subEl.textContent = isTour
        ? 'Step-by-step walkthrough of how FarmRoutes optimizes Bulawayo produce routes'
        : 'Configure custom farm supply, market demand, road closures, and solving algorithm';
    }

    if ($('wizard-tour-stepper')) $('wizard-tour-stepper').classList.toggle('hidden', !isTour);
    if ($('wizard-stepper')) $('wizard-stepper').classList.toggle('hidden', isTour);
    if ($('wizard-tour-wrapper')) $('wizard-tour-wrapper').classList.toggle('hidden', !isTour);
    if ($('wizard-setup-wrapper')) $('wizard-setup-wrapper').classList.toggle('hidden', isTour);

    showWizardValidation('');
    if (isTour) {
      setTourStep(wizardState.tourStep);
    } else {
      setWizardStep(wizardState.step);
    }
  }

  function setTourStep(stepNum) {
    wizardState.tourStep = Math.max(1, Math.min(5, stepNum));
    var n = wizardState.tourStep;

    for (var s = 1; s <= 5; s++) {
      var pane = $('tour-step-' + s);
      if (pane) pane.classList.toggle('hidden', s !== n);
    }

    document.querySelectorAll('#wizard-tour-stepper .wizard-step').forEach(function (li) {
      var idx = parseInt(li.getAttribute('data-tour-step'), 10);
      li.classList.toggle('active', idx === n);
      li.classList.toggle('done', idx < n);
      if (idx === n) li.setAttribute('aria-current', 'step');
      else li.removeAttribute('aria-current');
    });

    if ($('wizard-prev-btn')) $('wizard-prev-btn').classList.toggle('hidden', n === 1);
    if ($('wizard-next-btn')) $('wizard-next-btn').classList.toggle('hidden', n === 5);
    if ($('wizard-tour-done-btn')) $('wizard-tour-done-btn').classList.toggle('hidden', n !== 5);
    if ($('wizard-apply-btn')) $('wizard-apply-btn').classList.add('hidden');

    var heading = document.querySelector('#tour-step-' + n + ' .wizard-step-heading');
    if (heading && typeof heading.focus === 'function') {
      setTimeout(function () { heading.focus(); }, 20);
    }
    if (window.lucide) lucide.createIcons();
  }

  function showWizardValidation(msg) {
    var box = $('wizard-validation-msg');
    var txt = $('wizard-validation-text');
    if (!box || !txt) return;
    if (!msg) {
      box.classList.add('hidden');
      txt.textContent = '';
    } else {
      txt.textContent = msg;
      box.classList.remove('hidden');
      if (window.lucide) lucide.createIcons();
    }
  }

  function renderWizardContents() {
    var scenarios = (bootstrap && bootstrap.scenarios) || {};
    var scMeta = scenarios[wizardState.scenario] || scenarioMeta;
    var farms = scMeta.farm_names;
    var markets = scMeta.market_names;
    var distMatrix = geoData ? geoData.distance_matrix : null;

    // Step 1: Operating Scenarios
    var scList = $('wizard-scenario-list');
    if (scList) {
      var keys = Object.keys(scenarios);
      if (keys.length === 0) keys = ['normal', 'rain', 'fuel'];
      var scHtml = '';
      keys.forEach(function (k) {
        var meta = scenarios[k] || { name: k, description: '' };
        var isSel = k === wizardState.scenario;
        scHtml += '<button type="button" class="wiz-scenario-card w-full p-3.5 rounded-xl border text-left ' + (isSel ? 'selected' : '') + '" data-wiz-scenario="' + escapeHtml(k) + '" role="radio" aria-checked="' + isSel + '">';
        scHtml += '<div class="flex items-center justify-between gap-2"><span class="font-heading font-semibold text-sm text-txt-primary dark:text-txt-primary-dark">' + escapeHtml(meta.name) + '</span>';
        scHtml += '<span class="font-mono text-[11px] px-2 py-0.5 rounded bg-brand-green-tint dark:bg-brand-green/20 text-brand-green">' + escapeHtml(meta.tag || k) + '</span></div>';
        scHtml += '<p class="text-xs text-txt-muted dark:text-txt-muted-dark mt-1">' + escapeHtml(meta.description || '') + '</p>';
        scHtml += '</button>';
      });
      scList.innerHTML = scHtml;
      scList.querySelectorAll('.wiz-scenario-card').forEach(function (card) {
        card.addEventListener('click', function () {
          var nextSc = card.getAttribute('data-wiz-scenario');
          wizardState.scenario = nextSc;
          wizardState.dirty = true;
          if (scenarios[nextSc]) {
            wizardState.costs = deepCopy2D(scenarios[nextSc].costs);
            wizardState.supply = scenarios[nextSc].supply.slice();
            wizardState.demand = scenarios[nextSc].demand.slice();
            wizardState.blocked = {};
          }
          renderWizardContents();
        });
      });
    }

    // Step 2: Farm Supply Sliders + Paired Numeric Inputs
    var supWrap = $('wizard-supply-controls');
    if (supWrap) {
      var supHtml = '';
      farms.forEach(function (fname, i) {
        supHtml += '<div class="p-3 rounded-xl bg-canvas dark:bg-canvas-dark border border-border dark:border-border-dark">';
        supHtml += '<div class="flex items-center justify-between gap-3 mb-2">';
        supHtml += '<label for="wiz-supply-num-' + i + '" class="font-medium text-xs text-txt-primary dark:text-txt-primary-dark">' + escapeHtml(fname) + '</label>';
        supHtml += '<div class="flex items-center gap-1.5"><input id="wiz-supply-num-' + i + '" type="number" min="0" max="1000" step="5" value="' + wizardState.supply[i] + '" data-wiz-supply="' + i + '" class="w-20 text-center font-mono text-xs px-2 py-1 rounded border border-border dark:border-border-dark bg-surface dark:bg-surface-dark text-brand-green font-semibold"><span class="text-xs text-txt-muted">t</span></div>';
        supHtml += '</div>';
        supHtml += '<input type="range" min="0" max="400" step="5" value="' + Math.min(400, wizardState.supply[i]) + '" data-wiz-supply-range="' + i + '" aria-label="' + escapeHtml(fname) + ' supply slider" class="w-full accent-[#1B5E3B]">';
        supHtml += '</div>';
      });
      supWrap.innerHTML = supHtml;
      updateWizardSupplyTotal();

      supWrap.querySelectorAll('input[data-wiz-supply]').forEach(function (num) {
        num.addEventListener('input', function () {
          var i = parseInt(num.getAttribute('data-wiz-supply'), 10);
          var v = Math.max(0, Math.min(10000, parseFloat(num.value) || 0));
          wizardState.supply[i] = v;
          wizardState.dirty = true;
          var rng = supWrap.querySelector('input[data-wiz-supply-range="' + i + '"]');
          if (rng) rng.value = Math.min(400, v);
          updateWizardSupplyTotal();
          updateWizardBalanceBadge();
        });
      });

      supWrap.querySelectorAll('input[data-wiz-supply-range]').forEach(function (rng) {
        rng.addEventListener('input', function () {
          var i = parseInt(rng.getAttribute('data-wiz-supply-range'), 10);
          var v = parseFloat(rng.value) || 0;
          wizardState.supply[i] = v;
          wizardState.dirty = true;
          var num = $('wiz-supply-num-' + i);
          if (num) num.value = v;
          updateWizardSupplyTotal();
          updateWizardBalanceBadge();
        });
      });
    }

    // Step 3: Market Demands & Road Closures
    var demWrap = $('wizard-demand-controls');
    if (demWrap) {
      var demHtml = '';
      markets.forEach(function (mname, j) {
        demHtml += '<div class="p-3 rounded-xl bg-canvas dark:bg-canvas-dark border border-border dark:border-border-dark">';
        demHtml += '<label for="wiz-demand-num-' + j + '" class="block text-xs font-medium text-txt-primary dark:text-txt-primary-dark mb-1.5">' + escapeHtml(mname.replace(' Market', '')) + '</label>';
        demHtml += '<div class="flex items-center gap-1.5"><input id="wiz-demand-num-' + j + '" type="number" min="0" max="10000" step="5" value="' + wizardState.demand[j] + '" data-wiz-demand="' + j + '" class="w-full text-center font-mono text-xs px-2 py-2 rounded border border-border dark:border-border-dark bg-surface dark:bg-surface-dark text-brand-amber font-semibold"><span class="text-xs text-txt-muted">t</span></div>';
        demHtml += '</div>';
      });
      demWrap.innerHTML = demHtml;
      updateWizardBalanceBadge();

      demWrap.querySelectorAll('input[data-wiz-demand]').forEach(function (inp) {
        inp.addEventListener('input', function () {
          var j = parseInt(inp.getAttribute('data-wiz-demand'), 10);
          wizardState.demand[j] = Math.max(0, Math.min(10000, parseFloat(inp.value) || 0));
          wizardState.dirty = true;
          updateWizardBalanceBadge();
        });
      });
    }

    var roadGrid = $('wiz-road-closures-grid');
    if (roadGrid) {
      var rHtml = '';
      for (var ri = 0; ri < farms.length; ri++) {
        for (var ci = 0; ci < markets.length; ci++) {
          var key = ri + '-' + ci;
          var isBlk = !!wizardState.blocked[key];
          var km = distMatrix && distMatrix[ri] ? distMatrix[ri][ci] : null;
          var shortPair = farms[ri].split(' ')[0] + ' -> ' + markets[ci].replace(' Market', '');
          rHtml += '<button type="button" class="wiz-road-toggle p-2.5 rounded-lg border text-left transition-colors flex items-center justify-between gap-2 ' +
            (isBlk ? 'bg-red-50 dark:bg-red-950/40 border-cost-bad text-cost-bad' : 'bg-canvas dark:bg-canvas-dark border-border dark:border-border-dark hover:border-brand-amber') + '" data-wiz-road="' + key + '">';
          rHtml += '<span><span class="block font-medium">' + escapeHtml(shortPair) + '</span><span class="block text-[10px] font-mono opacity-80">' + (km != null ? km + 'km · ' : '') + '$' + wizardState.costs[ri][ci] + '/t</span></span>';
          rHtml += '<span class="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded ' + (isBlk ? 'bg-cost-bad text-white' : 'bg-surface dark:bg-surface-dark border border-border dark:border-border-dark') + '">' + (isBlk ? 'CLOSED' : 'OPEN') + '</span>';
          rHtml += '</button>';
        }
      }
      roadGrid.innerHTML = rHtml;
      roadGrid.querySelectorAll('.wiz-road-toggle').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var k = btn.getAttribute('data-wiz-road');
          var parts = k.split('-');
          var r = parseInt(parts[0], 10);
          var c = parseInt(parts[1], 10);
          if (wizardState.blocked[k]) {
            delete wizardState.blocked[k];
            wizardState.costs[r][c] = scMeta.costs[r][c];
          } else {
            wizardState.blocked[k] = true;
            wizardState.costs[r][c] = BLOCKED_ROAD_COST;
          }
          wizardState.dirty = true;
          renderWizardContents();
        });
      });
    }

    // Step 4 Method cards & review summary
    document.querySelectorAll('.wiz-method-card').forEach(function (card) {
      var isSel = card.getAttribute('data-wiz-method') === wizardState.method;
      card.classList.toggle('selected', isSel);
      card.setAttribute('aria-checked', isSel ? 'true' : 'false');
    });
    updateWizardReviewSummary();
  }

  function updateWizardSupplyTotal() {
    var tot = wizardState.supply.reduce(function (a, b) { return a + b; }, 0);
    var el = $('wiz-total-supply');
    if (el) el.textContent = 'Total: ' + Math.round(tot) + 't';
  }

  function updateWizardBalanceBadge() {
    var totS = wizardState.supply.reduce(function (a, b) { return a + b; }, 0);
    var totD = wizardState.demand.reduce(function (a, b) { return a + b; }, 0);
    var badge = $('wiz-balance-badge');
    if (!badge) return;
    if (Math.abs(totS - totD) < 1e-6) {
      badge.textContent = 'Balanced (' + totS + 't = ' + totD + 't)';
      badge.className = 'px-2.5 py-1 rounded-full bg-brand-green-tint dark:bg-brand-green/20 text-brand-green font-mono text-xs font-semibold';
    } else if (totS > totD) {
      badge.textContent = 'Supply +' + (totS - totD) + 't (Auto Dummy Market)';
      badge.className = 'px-2.5 py-1 rounded-full bg-brand-amber-tint dark:bg-brand-amber/20 text-brand-amber font-mono text-xs font-semibold';
    } else {
      badge.textContent = 'Demand +' + (totD - totS) + 't (Auto Dummy Farm)';
      badge.className = 'px-2.5 py-1 rounded-full bg-brand-amber-tint dark:bg-brand-amber/20 text-brand-amber font-mono text-xs font-semibold';
    }
  }

  function updateWizardReviewSummary() {
    var box = $('wiz-review-summary');
    if (!box) return;
    var scenarios = (bootstrap && bootstrap.scenarios) || {};
    var scName = (scenarios[wizardState.scenario] && scenarios[wizardState.scenario].name) || wizardState.scenario;
    var totS = wizardState.supply.reduce(function (a, b) { return a + b; }, 0);
    var totD = wizardState.demand.reduce(function (a, b) { return a + b; }, 0);
    var closedCount = Object.keys(wizardState.blocked).length;
    var mLabels = { vam: "Vogel's Approximation (VAM)", least_cost: 'Least Cost Method', nwc: 'Northwest Corner Method' };

    box.innerHTML =
      '<div class="flex justify-between gap-2"><span class="text-txt-muted dark:text-txt-muted-dark">Scenario Profile:</span><span class="font-semibold text-txt-primary dark:text-txt-primary-dark">' + escapeHtml(scName) + '</span></div>' +
      '<div class="flex justify-between gap-2"><span class="text-txt-muted dark:text-txt-muted-dark">Supply / Demand Tonnage:</span><span class="font-mono font-semibold text-brand-green">' + totS + 't supply &rarr; ' + totD + 't demand</span></div>' +
      '<div class="flex justify-between gap-2"><span class="text-txt-muted dark:text-txt-muted-dark">Simulated Road Closures:</span><span class="font-mono font-semibold ' + (closedCount > 0 ? 'text-cost-bad' : 'text-txt-primary dark:text-txt-primary-dark') + '">' + closedCount + ' corridor(s) blocked</span></div>' +
      '<div class="flex justify-between gap-2"><span class="text-txt-muted dark:text-txt-muted-dark">Primary Algorithm:</span><span class="font-semibold text-brand-amber">' + escapeHtml(mLabels[wizardState.method] || wizardState.method) + '</span></div>';
  }

  function setWizardStep(stepNum) {
    wizardState.step = stepNum;
    showWizardValidation('');

    for (var s = 1; s <= 4; s++) {
      var pane = $('wizard-step-' + s);
      if (pane) pane.classList.toggle('hidden', s !== stepNum);
    }

    document.querySelectorAll('#wizard-stepper .wizard-step').forEach(function (li) {
      var n = parseInt(li.getAttribute('data-step'), 10);
      li.classList.toggle('active', n === stepNum);
      li.classList.toggle('done', n < stepNum);
      if (n === stepNum) {
        li.setAttribute('aria-current', 'step');
      } else {
        li.removeAttribute('aria-current');
      }
    });

    var prevBtn = $('wizard-prev-btn');
    var nextBtn = $('wizard-next-btn');
    var applyBtn = $('wizard-apply-btn');
    var doneTourBtn = $('wizard-tour-done-btn');
    if (prevBtn) prevBtn.classList.toggle('hidden', stepNum === 1);
    if (nextBtn) nextBtn.classList.toggle('hidden', stepNum === 4);
    if (applyBtn) applyBtn.classList.toggle('hidden', stepNum !== 4);
    if (doneTourBtn) doneTourBtn.classList.add('hidden');

    if (stepNum === 4) updateWizardReviewSummary();

    var heading = document.querySelector('#wizard-step-' + stepNum + ' .wizard-step-heading');
    if (heading && typeof heading.focus === 'function') {
      setTimeout(function () { heading.focus(); }, 20);
    }
  }

  function attemptCloseWizard() {
    if (wizardState.mode === 'setup' && wizardState.dirty) {
      var guard = $('wizard-dirty-guard');
      if (guard) {
        guard.classList.remove('hidden');
        var keepBtn = $('wizard-keep-editing-btn');
        if (keepBtn) keepBtn.focus();
      }
      return;
    }
    wizardState.open = false;
    closeModal($('dispatch-wizard-modal'));
  }

  function applyWizardConfig() {
    var totS = wizardState.supply.reduce(function (a, b) { return a + b; }, 0);
    var totD = wizardState.demand.reduce(function (a, b) { return a + b; }, 0);
    if (totS <= 0 && totD <= 0) {
      showWizardValidation('Total supply and demand cannot both be zero.');
      return;
    }

    captureUndoSnapshot();
    var scenarios = (bootstrap && bootstrap.scenarios) || {};
    var targetMeta = scenarios[wizardState.scenario] || scenarioMeta;
    var baseCosts = deepCopy2D(targetMeta.costs);
    var baseSup = targetMeta.supply.slice();
    var baseDem = targetMeta.demand.slice();

    var isCustom = (JSON.stringify(wizardState.costs) !== JSON.stringify(baseCosts)) ||
      (JSON.stringify(wizardState.supply) !== JSON.stringify(baseSup)) ||
      (JSON.stringify(wizardState.demand) !== JSON.stringify(baseDem)) ||
      Object.keys(wizardState.blocked).length > 0;

    currentScenario = wizardState.scenario;
    scenarioMeta = targetMeta;
    selectedMethod = wizardState.method;
    workingCosts = deepCopy2D(wizardState.costs);
    workingSupply = wizardState.supply.slice();
    workingDemand = wizardState.demand.slice();
    blockedCells = Object.assign({}, wizardState.blocked);
    sandboxModified = isCustom;

    updateScenarioCards(currentScenario);
    document.querySelectorAll('.method-pill').forEach(function (btn) {
      var isMatch = btn.getAttribute('data-method') === selectedMethod;
      btn.classList.toggle('selected', isMatch);
      btn.setAttribute('aria-checked', isMatch ? 'true' : 'false');
    });

    var descEl = $('scenario-description');
    if (descEl) descEl.textContent = targetMeta.description || '';
    var badgeEl = $('active-scenario-badge');
    if (badgeEl) {
      badgeEl.innerHTML = '<i data-lucide="activity" class="w-3.5 h-3.5"></i> ' + escapeHtml(targetMeta.name + (sandboxModified ? ' (Custom)' : ''));
    }
    var resetBtn = $('reset-scenario-btn');
    if (resetBtn) resetBtn.classList.toggle('hidden', !sandboxModified);

    saveDraftToStorage();
    updateUndoButton();
    updateBalancePill();
    updateValidationBanner([]);
    renderCostMatrix();

    wizardState.dirty = false;
    wizardState.open = false;
    closeModal($('dispatch-wizard-modal'));

    solveAllAndRender();
    showToast('success', 'Applied custom dispatch configuration via ' + wizardState.method.toUpperCase() + '.');
  }

  // ---- Event Wiring ----
  document.addEventListener('DOMContentLoaded', function () {
    updateConnectivityBanner();
    window.addEventListener('online', function () {
      updateConnectivityBanner();
      showToast('success', 'Connection restored.');
      if (pendingSolveRetry) {
        solveAllAndRender(0);
      }
    });
    window.addEventListener('offline', function () {
      updateConnectivityBanner();
      showToast('warning', 'Offline mode active — sandbox changes are saved locally.');
    });

    var retryConnBtn = $('retry-connection-btn');
    if (retryConnBtn) {
      retryConnBtn.addEventListener('click', function () {
        updateConnectivityBanner();
        if (window.FarmRoutesMap) window.FarmRoutesMap.retryTiles();
        solveAllAndRender(0);
      });
    }

    // Scenario cards (with dirty check)
    document.querySelectorAll('.scenario-card').forEach(function (card) {
      card.addEventListener('click', function () {
        requestScenarioSwitch(card.getAttribute('data-scenario'), false);
      });
      card.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          requestScenarioSwitch(card.getAttribute('data-scenario'), false);
        }
      });
    });

    // Method pills
    document.querySelectorAll('.method-pill').forEach(function (btn) {
      btn.addEventListener('click', function () {
        selectMethod(btn.getAttribute('data-method'));
      });
    });

    // Sandbox toggle & actions
    var toggleSandboxBtn = $('toggle-sandbox-btn');
    if (toggleSandboxBtn) toggleSandboxBtn.addEventListener('click', toggleSandbox);

    var undoBtn = $('undo-sandbox-btn');
    if (undoBtn) undoBtn.addEventListener('click', undoLastSandboxEdit);

    var resetBtn = $('reset-scenario-btn');
    if (resetBtn) {
      resetBtn.addEventListener('click', function () {
        requestScenarioSwitch(currentScenario, true);
      });
    }

    var solveCustomBtn = $('solve-custom-btn');
    if (solveCustomBtn) solveCustomBtn.addEventListener('click', function () { solveAllAndRender(0); });

    // Map overlay switcher
    document.querySelectorAll('.map-overlay-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        currentOverlayMode = btn.getAttribute('data-overlay');
        document.querySelectorAll('.map-overlay-btn').forEach(function (b) {
          b.classList.toggle('active', b === btn);
        });
        if (allResults && allResults.results[selectedMethod]) {
          var baselineCost = (!sandboxModified && scenarioMeta.habit_cost != null)
            ? scenarioMeta.habit_cost
            : allResults.results.nwc.total_cost;
          dispatchMapRoutes(allResults.results[selectedMethod], baselineCost);
        }
      });
    });

    // Workspace tabs
    document.querySelectorAll('.workspace-tab-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        switchTab(btn.getAttribute('data-tab'));
      });
    });

    // WhatsApp farm corridor buttons
    document.querySelectorAll('.wa-farm-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        selectedWaFarmIdx = parseInt(btn.getAttribute('data-farm-idx'), 10) || 0;
        document.querySelectorAll('.wa-farm-btn').forEach(function (b) {
          b.classList.toggle('active', b === btn);
        });
        if (allResults && allResults.results[selectedMethod]) {
          renderWhatsAppAlert(allResults.results[selectedMethod]);
        }
      });
    });

    // Copy Alert
    var copyBtn = $('wa-copy-btn');
    if (copyBtn) {
      copyBtn.addEventListener('click', function () {
        var text = $('wa-preview-box') ? $('wa-preview-box').textContent : '';
        if (!text) return;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text);
        }
        var label = $('wa-copy-label');
        if (label) {
          label.textContent = 'Copied!';
          setTimeout(function () { label.textContent = 'Copy Alert Text'; }, 2000);
        }
        showToast('success', 'WhatsApp dispatch alert copied to clipboard.');
      });
    }

    // Dispatch Receipt Modal & Print / CSV Actions
    var printDispatchBtn = $('print-dispatch-btn');
    var waPrintBtn = $('wa-print-btn');
    [printDispatchBtn, waPrintBtn].forEach(function (b) {
      if (b) b.addEventListener('click', openReceiptModal);
    });

    var receiptDialog = $('dispatch-receipt-modal');
    if ($('receipt-close-btn')) $('receipt-close-btn').addEventListener('click', function () { closeModal(receiptDialog); });
    if ($('receipt-print-btn')) $('receipt-print-btn').addEventListener('click', printOfficialReceipt);
    if ($('receipt-csv-btn')) $('receipt-csv-btn').addEventListener('click', exportDispatchCSV);
    if ($('receipt-copy-btn')) $('receipt-copy-btn').addEventListener('click', copyReceiptSummary);
    if (receiptDialog) {
      receiptDialog.addEventListener('click', function (e) { if (e.target === receiptDialog) closeModal(receiptDialog); });
      receiptDialog.addEventListener('close', function () {
        if (lastFocusedEl && typeof lastFocusedEl.focus === 'function') {
          lastFocusedEl.focus();
          lastFocusedEl = null;
        }
      });
    }

    // Ensure Ctrl+P always prints an up-to-date Official Dispatch Receipt
    window.addEventListener('beforeprint', function () {
      var solution = allResults && allResults.results && allResults.results[selectedMethod];
      if (solution) {
        var baselineCost = (!sandboxModified && scenarioMeta && scenarioMeta.habit_cost != null)
          ? scenarioMeta.habit_cost
          : allResults.results.nwc.total_cost;
        var baselineLabel = (!sandboxModified && scenarioMeta && scenarioMeta.habit_label)
          ? scenarioMeta.habit_label
          : 'Northwest Corner Baseline';
        refreshReceiptSheets(solution, baselineCost, baselineLabel);
      }
    });

    // Guided System Guide & Custom Setup Wizard Modal
    if ($('open-wizard-btn')) $('open-wizard-btn').addEventListener('click', function () { openDispatchWizard('tour'); });
    var wizardDialog = $('dispatch-wizard-modal');
    if ($('wizard-mode-tour-btn')) $('wizard-mode-tour-btn').addEventListener('click', function () { setWizardMode('tour'); });
    if ($('wizard-mode-setup-btn')) $('wizard-mode-setup-btn').addEventListener('click', function () { setWizardMode('setup'); });
    document.querySelectorAll('#wizard-tour-stepper .wizard-step').forEach(function (li) {
      li.addEventListener('click', function () {
        setTourStep(parseInt(li.getAttribute('data-tour-step'), 10) || 1);
      });
    });
    if ($('wizard-close-btn')) $('wizard-close-btn').addEventListener('click', attemptCloseWizard);
    if ($('wizard-cancel-btn')) $('wizard-cancel-btn').addEventListener('click', attemptCloseWizard);
    if ($('wizard-tour-done-btn')) {
      $('wizard-tour-done-btn').addEventListener('click', function () {
        wizardState.open = false;
        closeModal(wizardDialog);
      });
    }
    if ($('wizard-keep-editing-btn')) {
      $('wizard-keep-editing-btn').addEventListener('click', function () {
        var guard = $('wizard-dirty-guard');
        if (guard) guard.classList.add('hidden');
      });
    }
    if ($('wizard-discard-exit-btn')) {
      $('wizard-discard-exit-btn').addEventListener('click', function () {
        wizardState.dirty = false;
        wizardState.open = false;
        closeModal(wizardDialog);
      });
    }
    if (wizardDialog) {
      wizardDialog.addEventListener('cancel', function (e) {
        if (wizardState.mode === 'setup' && wizardState.dirty) {
          e.preventDefault();
          attemptCloseWizard();
        } else {
          wizardState.open = false;
        }
      });
      wizardDialog.addEventListener('click', function (e) {
        if (e.target === wizardDialog) attemptCloseWizard();
      });
    }
    if ($('wizard-prev-btn')) {
      $('wizard-prev-btn').addEventListener('click', function () {
        if (wizardState.mode === 'tour') {
          if (wizardState.tourStep > 1) setTourStep(wizardState.tourStep - 1);
        } else if (wizardState.step > 1) {
          setWizardStep(wizardState.step - 1);
        }
      });
    }
    if ($('wizard-next-btn')) {
      $('wizard-next-btn').addEventListener('click', function () {
        if (wizardState.mode === 'tour') {
          if (wizardState.tourStep < 5) setTourStep(wizardState.tourStep + 1);
          return;
        }
        if (wizardState.step === 2 || wizardState.step === 3) {
          var totS = wizardState.supply.reduce(function (a, b) { return a + b; }, 0);
          var totD = wizardState.demand.reduce(function (a, b) { return a + b; }, 0);
          if (wizardState.step === 3 && totS <= 0 && totD <= 0) {
            showWizardValidation('Enter at least one positive supply or demand tonnage before solving.');
            return;
          }
        }
        if (wizardState.step < 4) setWizardStep(wizardState.step + 1);
      });
    }
    if ($('wizard-apply-btn')) $('wizard-apply-btn').addEventListener('click', applyWizardConfig);

    // Interactive Tour Action Buttons inside System Guide
    document.querySelectorAll('[data-tour-action]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var act = btn.getAttribute('data-tour-action');
        if (act === 'switch-custom-setup') {
          setWizardMode('setup');
          return;
        }
        wizardState.open = false;
        closeModal(wizardDialog);
        if (act === 'load-rain') {
          requestScenarioSwitch('rain', false);
        } else if (act === 'compare-map') {
          currentOverlayMode = 'compare';
          document.querySelectorAll('.map-overlay-btn').forEach(function (b) {
            b.classList.toggle('active', b.getAttribute('data-overlay') === 'compare');
          });
          if (allResults && allResults.results[selectedMethod]) {
            var baselineCost = (!sandboxModified && scenarioMeta.habit_cost != null)
              ? scenarioMeta.habit_cost
              : allResults.results.nwc.total_cost;
            dispatchMapRoutes(allResults.results[selectedMethod], baselineCost);
          }
          showToast('info', 'Map set to "Compare Both" — dashed red shows habitual routing vs. solid optimized corridors.');
        } else if (act === 'open-stepper') {
          switchTab('stepper');
          var stEl = $('tab-btn-stepper');
          if (stEl) stEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } else if (act === 'open-benchmark') {
          switchTab('benchmark');
          var bmEl = $('tab-btn-benchmark');
          if (bmEl) bmEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } else if (act === 'open-sandbox') {
          if (!sandboxActive) toggleSandbox();
          var mtx = $('cost-matrix-container');
          if (mtx) mtx.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } else if (act === 'open-receipt') {
          openReceiptModal();
        } else if (act === 'export-csv') {
          exportDispatchCSV();
        }
      });
    });

    document.querySelectorAll('.wiz-preset-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var scale = parseFloat(btn.getAttribute('data-scale')) || 1;
        var scMeta = (bootstrap && bootstrap.scenarios && bootstrap.scenarios[wizardState.scenario]) || scenarioMeta;
        wizardState.supply = scMeta.supply.map(function (v) { return Math.round(v * scale); });
        wizardState.dirty = true;
        renderWizardContents();
      });
    });

    document.querySelectorAll('.wiz-method-card').forEach(function (card) {
      card.addEventListener('click', function () {
        wizardState.method = card.getAttribute('data-wiz-method');
        wizardState.dirty = true;
        renderWizardContents();
      });
    });

    // Keyboard Shortcuts Modal + Global Keys
    var shortcutsDialog = $('shortcuts-modal');
    if ($('open-shortcuts-btn')) {
      $('open-shortcuts-btn').addEventListener('click', function () { openModal(shortcutsDialog); });
    }
    if ($('shortcuts-close-btn')) {
      $('shortcuts-close-btn').addEventListener('click', function () { closeModal(shortcutsDialog); });
    }
    if (shortcutsDialog) {
      shortcutsDialog.addEventListener('click', function (e) { if (e.target === shortcutsDialog) closeModal(shortcutsDialog); });
    }

    document.addEventListener('keydown', function (e) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      var tag = e.target && e.target.tagName ? e.target.tagName.toUpperCase() : '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target && e.target.isContentEditable)) {
        return;
      }

      if (e.key === '?') {
        e.preventDefault();
        if (shortcutsDialog && shortcutsDialog.open) {
          closeModal(shortcutsDialog);
        } else if (!anyModalOpen()) {
          openModal(shortcutsDialog);
        }
        return;
      }

      if (anyModalOpen()) return;

      if (e.key === '1') { requestScenarioSwitch('normal', false); }
      else if (e.key === '2') { requestScenarioSwitch('rain', false); }
      else if (e.key === '3') { requestScenarioSwitch('fuel', false); }
      else if (e.key === 's' || e.key === 'S') { toggleSandbox(); }
      else if (e.key === 'w' || e.key === 'W') { openDispatchWizard(); }
      else if (e.key === 'r' || e.key === 'R') { openReceiptModal(); }
      else if (e.key === 'z' || e.key === 'Z') { undoLastSandboxEdit(); }
      else if (activeTab === 'stepper') {
        if (e.key === ' ') { e.preventDefault(); togglePlayback(); }
        else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          stopPlayback();
          if (stepIndex > 0) { stepIndex--; renderStepperState(); }
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          stopPlayback();
          var steps = allResults && allResults.results[selectedMethod].steps;
          if (steps && stepIndex < steps.length - 1) { stepIndex++; renderStepperState(); }
        }
      }
    });

    // Stepper controls
    var sReset = $('step-reset-btn');
    var sPrev = $('step-prev-btn');
    var sPlay = $('step-play-btn');
    var sNext = $('step-next-btn');
    var sEnd = $('step-end-btn');

    if (sReset) sReset.addEventListener('click', function () { stopPlayback(); stepIndex = 0; renderStepperState(); });
    if (sPrev) sPrev.addEventListener('click', function () { stopPlayback(); if (stepIndex > 0) { stepIndex--; renderStepperState(); } });
    if (sPlay) sPlay.addEventListener('click', togglePlayback);
    if (sNext) sNext.addEventListener('click', function () {
      stopPlayback();
      var steps = allResults && allResults.results[selectedMethod].steps;
      if (steps && stepIndex < steps.length - 1) { stepIndex++; renderStepperState(); }
    });
    if (sEnd) sEnd.addEventListener('click', function () {
      stopPlayback();
      var steps = allResults && allResults.results[selectedMethod].steps;
      if (steps && steps.length > 0) { stepIndex = steps.length - 1; renderStepperState(); }
    });

    // Bootstrap immediately on load (checking for localStorage Sandbox draft recovery)
    var savedDraft = tryLoadDraftFromStorage();
    if (savedDraft) {
      if (savedDraft.method) {
        selectedMethod = savedDraft.method;
        document.querySelectorAll('.method-pill').forEach(function (btn) {
          var isMatch = btn.getAttribute('data-method') === selectedMethod;
          btn.classList.toggle('selected', isMatch);
          btn.setAttribute('aria-checked', isMatch ? 'true' : 'false');
        });
      }
      loadScenario(savedDraft.scenario || currentScenario, savedDraft);
      showToast('info', 'Restored your unsaved What-If Sandbox edits.', {
        actionLabel: 'Discard Draft',
        onAction: function () {
          clearDraftFromStorage();
          loadScenario(currentScenario);
        },
      });
    } else {
      loadScenario(currentScenario);
    }
  });

  // Public API
  window.FarmRoutesDemo = {
    loadScenario: loadScenario,
    selectMethod: selectMethod,
    switchTab: switchTab,
    solveAll: solveAllAndRender,
    openWizard: openDispatchWizard,
    openReceipt: openReceiptModal,
    exportCSV: exportDispatchCSV,
    showToast: showToast,
    showConfirm: showConfirmDialog,
  };
})();

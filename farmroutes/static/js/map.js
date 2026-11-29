/**
 * FarmRoutes — Interactive Bulawayo Spatial Dispatch Map
 *
 * Driven cleanly by single-source GPS data from /demo bootstrap (`data/bulawayo.py`).
 * Uses OpenStreetMap Light tiles (no API key required) with buffer caching.
 *
 * Features:
 *   - Color-coded SVG farm corridor pins & market hub markers
 *   - Animated Farm -> Market route curves scaled by tonnage
 *   - Habit Baseline vs. Optimized comparison overlay
 *   - Bidirectional hover highlight synced with Dispatch Cards
 *   - Progressive route preview during Algorithm Stepper playback
 */

(function () {
  'use strict';

  var TILES_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
  var ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

  var bootstrapGeo = (window.FARMROUTES_BOOTSTRAP && window.FARMROUTES_BOOTSTRAP.geo) || {
    center: { lat: -20.15, lng: 28.58, zoom: 10 },
    farms: [],
    markets: [],
    distance_matrix: [],
  };

  var FARMS = bootstrapGeo.farms || [];
  var MARKETS = bootstrapGeo.markets || [];
  var CENTER = bootstrapGeo.center || { lat: -20.15, lng: 28.58, zoom: 10 };

  var map = null;
  var tileLayer = null;
  var staticMarkersAdded = false;
  var activeRouteItems = []; // { farmIdx, marketIdx, baseLine, flowLine, label, km, tonnes, cost }
  var habitLines = [];
  var lastDetail = null;
  var tileErrorCount = 0;
  var tileErrorTimer = null;
  var tileWarnDismissed = false;

  function setTileWarningVisible(visible) {
    var el = document.getElementById('map-tile-warning');
    if (!el) return;
    el.classList.toggle('hidden', !visible);
    if (visible && window.lucide) lucide.createIcons();
  }

  function retryTiles() {
    tileWarnDismissed = false;
    tileErrorCount = 0;
    setTileWarningVisible(false);
    if (tileLayer && map) {
      tileLayer.redraw();
    }
  }

  // ---- Clean SVG Pins (Zero Emojis) ----
  function makeFarmIcon(color, shortName) {
    var svg = '<svg width="26" height="26" viewBox="0 0 26 26" xmlns="http://www.w3.org/2000/svg">' +
      '<circle cx="13" cy="13" r="11" fill="' + color + '" stroke="#FFFFFF" stroke-width="2.5"/>' +
      '<path d="M9 14c0-3 2-5 4-6 2 1 4 3 4 6M13 8v10" stroke="#FFFFFF" stroke-width="1.6" stroke-linecap="round" fill="none"/>' +
      '</svg>';
    return L.divIcon({
      className: 'custom-map-pin',
      html: '<div class="flex flex-col items-center -translate-x-1/2 -translate-y-1/2">' +
            svg +
            '<span class="mt-0.5 px-1.5 py-0.5 rounded bg-white/95 dark:bg-slate-900/95 text-[#0F1715] dark:text-slate-100 text-[10px] font-semibold shadow border border-slate-200 dark:border-slate-700 whitespace-nowrap">' +
            shortName + '</span></div>',
      iconSize: [0, 0],
    });
  }

  function makeMarketIcon(shortName) {
    var svg = '<svg width="24" height="24" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">' +
      '<rect x="2" y="2" width="20" height="20" rx="5" fill="#0F1715" stroke="#FFFFFF" stroke-width="2.5"/>' +
      '<path d="M7 10h10v7H7zM6 10l1.5-3h9L18 10" stroke="#F59E0B" stroke-width="1.5" stroke-linejoin="round" fill="none"/>' +
      '</svg>';
    return L.divIcon({
      className: 'custom-map-pin',
      html: '<div class="flex flex-col items-center -translate-x-1/2 -translate-y-1/2">' +
            svg +
            '<span class="mt-0.5 px-1.5 py-0.5 rounded bg-[#0F1715]/90 text-white text-[10px] font-semibold shadow whitespace-nowrap">' +
            shortName + '</span></div>',
      iconSize: [0, 0],
    });
  }

  // ---- Map Initialization ----
  function createMap() {
    var container = document.getElementById('demo-map');
    if (!container || map) return;

    map = L.map('demo-map', {
      center: [CENTER.lat, CENTER.lng],
      zoom: CENTER.zoom || 10,
      scrollWheelZoom: false,
      fadeAnimation: true,
    });

    tileLayer = L.tileLayer(TILES_URL, {
      attribution: ATTRIBUTION,
      maxZoom: 18,
      minZoom: 8,
      keepBuffer: 6,
      updateWhenIdle: true,
      updateWhenZooming: false,
    }).addTo(map);

    tileLayer.on('tileerror', function () {
      tileErrorCount++;
      if (tileErrorTimer) clearTimeout(tileErrorTimer);
      tileErrorTimer = setTimeout(function () {
        if (!tileWarnDismissed && (tileErrorCount >= 2 || !navigator.onLine)) {
          setTileWarningVisible(true);
        }
      }, 600);
    });

    tileLayer.on('tileload', function () {
      if (tileErrorCount > 0) {
        tileErrorCount = 0;
        setTileWarningVisible(false);
      }
    });

    addMarkers();
  }

  function addMarkers() {
    if (!map || staticMarkersAdded) return;
    staticMarkersAdded = true;

    FARMS.forEach(function (f) {
      L.marker([f.lat, f.lng], { icon: makeFarmIcon(f.color || '#1B5E3B', f.short_name || f.name), zIndexOffset: 200 })
        .bindPopup(
          '<strong>' + f.name + '</strong><br>' +
          '<span style="font-size:0.82em;color:#33413B">' + (f.corridor || '') + ' &mdash; ' + f.description + '</span>'
        )
        .addTo(map);
    });

    MARKETS.forEach(function (m) {
      L.marker([m.lat, m.lng], { icon: makeMarketIcon(m.short_name || m.name), zIndexOffset: 300 })
        .bindPopup(
          '<strong>' + m.name + '</strong><br>' +
          '<span style="font-size:0.82em;color:#33413B">' + m.description + '</span>'
        )
        .addTo(map);
    });
  }

  // ---- Curved Arc Helper ----
  function computeCurvedPoints(farm, market, curveOffset) {
    var midLat = (farm.lat + market.lat) / 2;
    var midLng = (farm.lng + market.lng) / 2;
    var dx = market.lng - farm.lng;
    var dy = market.lat - farm.lat;
    var ctrlLat = midLat + dx * curveOffset;
    var ctrlLng = midLng - dy * curveOffset;

    var pts = [];
    var steps = 16;
    for (var s = 0; s <= steps; s++) {
      var t = s / steps;
      var inv = 1 - t;
      var lat = inv * inv * farm.lat + 2 * inv * t * ctrlLat + t * t * market.lat;
      var lng = inv * inv * farm.lng + 2 * inv * t * ctrlLng + t * t * market.lng;
      pts.push([lat, lng]);
    }
    return { pts: pts, mid: pts[Math.floor(steps / 2)] };
  }

  function clearRoutes() {
    if (!map) return;
    activeRouteItems.forEach(function (item) {
      if (item.baseLine) map.removeLayer(item.baseLine);
      if (item.flowLine) map.removeLayer(item.flowLine);
      if (item.label) map.removeLayer(item.label);
    });
    activeRouteItems = [];

    habitLines.forEach(function (l) { map.removeLayer(l); });
    habitLines = [];
  }

  function drawRoutes(detail) {
    if (!map) createMap();
    if (!map || !detail || !detail.allocations) return;

    if (detail.geo && detail.geo.farms && FARMS.length === 0) {
      FARMS = detail.geo.farms;
      MARKETS = detail.geo.markets;
      addMarkers();
    }

    lastDetail = detail;
    clearRoutes();

    var overlayMode = detail.overlayMode || 'optimal';
    var alloc = detail.allocations;
    var habitAlloc = detail.habitAllocations;
    var distMatrix = detail.distanceMatrix || bootstrapGeo.distance_matrix || [];
    var costs = detail.costs || [];

    // 1. Draw Habit Baseline Overlay when requested
    if ((overlayMode === 'habit' || overlayMode === 'compare') && habitAlloc) {
      for (var hi = 0; hi < habitAlloc.length && hi < FARMS.length; hi++) {
        for (var hj = 0; hj < habitAlloc[0].length && hj < MARKETS.length; hj++) {
          var hTonnes = habitAlloc[hi][hj];
          if (hTonnes <= 0) continue;

          var hCurve = computeCurvedPoints(FARMS[hi], MARKETS[hj], -0.06 - hi * 0.02);
          var hLine = L.polyline(hCurve.pts, {
            color: '#DC2626',
            weight: overlayMode === 'habit' ? 4 : 2.5,
            opacity: overlayMode === 'habit' ? 0.78 : 0.48,
            dashArray: '6, 8',
          }).addTo(map);

          hLine.bindTooltip(
            'Habit Baseline: ' + hTonnes + 't (' + FARMS[hi].short_name + ' &rarr; ' + MARKETS[hj].short_name + ')',
            { className: 'route-tooltip' }
          );
          habitLines.push(hLine);
        }
      }
    }

    // 2. Draw Optimized / Selected Method Routes
    if (overlayMode === 'optimal' || overlayMode === 'compare') {
      var maxAlloc = 0;
      for (var i = 0; i < alloc.length && i < FARMS.length; i++) {
        for (var j = 0; j < alloc[0].length && j < MARKETS.length; j++) {
          if (alloc[i][j] > maxAlloc) maxAlloc = alloc[i][j];
        }
      }

      if (maxAlloc > 0) {
        for (var fi = 0; fi < alloc.length && fi < FARMS.length; fi++) {
          for (var mj = 0; mj < alloc[0].length && mj < MARKETS.length; mj++) {
            var tonnes = alloc[fi][mj];
            if (tonnes <= 0) continue;

            var farm = FARMS[fi];
            var market = MARKETS[mj];
            var color = farm.color || '#1B5E3B';
            var weight = Math.max(3, Math.round((tonnes / maxAlloc) * 8));
            var curve = computeCurvedPoints(farm, market, 0.04 + fi * 0.02 + mj * 0.015);
            var km = (distMatrix[fi] && distMatrix[fi][mj] != null) ? distMatrix[fi][mj] : null;
            var unitC = (costs[fi] && costs[fi][mj] != null) ? costs[fi][mj] : null;

            var baseLine = L.polyline(curve.pts, {
              color: color,
              weight: weight,
              opacity: 0.78,
            }).addTo(map);

            var flowLine = L.polyline(curve.pts, {
              color: '#FFFFFF',
              weight: Math.max(1.5, Math.round(weight * 0.35)),
              opacity: 0.75,
              dashArray: '6, 8',
              className: 'route-flow-animated',
            }).addTo(map);

            var tipText = '<strong>' + tonnes + 't</strong>: ' + farm.short_name + ' &rarr; ' + market.short_name;
            if (km != null) tipText += ' (~' + km + 'km)';
            if (unitC != null) tipText += ' &middot; $' + Math.round(tonnes * unitC).toLocaleString();

            baseLine.bindTooltip(tipText, { className: 'route-tooltip' });
            flowLine.bindTooltip(tipText, { className: 'route-tooltip' });

            (function (fIdx, mIdx, tVal, kmVal, cVal, fObj, mObj) {
              function onFocus() {
                highlightRoute(fIdx, mIdx);
                updateFocusBar(fObj.name, mObj.name, tVal, kmVal, cVal);
              }
              function onBlur() {
                clearHighlight();
                resetFocusBar();
              }
              baseLine.on('mouseover', onFocus);
              flowLine.on('mouseover', onFocus);
              baseLine.on('mouseout', onBlur);
              flowLine.on('mouseout', onBlur);
            })(fi, mj, tonnes, km, unitC != null ? tonnes * unitC : null, farm, market);

            var labelText = tonnes + 't' + (km != null ? ' &middot; ' + km + 'km' : '');
            var label = L.marker(curve.mid, {
              interactive: false,
              icon: L.divIcon({
                className: 'route-label',
                html: '<span class="route-label-text" style="background:' + color + '">' + labelText + '</span>',
                iconSize: [78, 20],
                iconAnchor: [39, 10],
              }),
            }).addTo(map);

            activeRouteItems.push({
              farmIdx: fi,
              marketIdx: mj,
              baseLine: baseLine,
              flowLine: flowLine,
              label: label,
              weight: weight,
              tonnes: tonnes,
              km: km,
              cost: unitC != null ? tonnes * unitC : null,
            });
          }
        }
      }
    }

    var allLayers = activeRouteItems.map(function (r) { return r.baseLine; }).concat(habitLines);
    if (allLayers.length > 0) {
      var group = L.featureGroup(allLayers);
      map.fitBounds(group.getBounds().pad(0.18));
    }
    invalidateSize();
  }

  function highlightRoute(farmIdx, marketIdx) {
    activeRouteItems.forEach(function (item) {
      if (farmIdx == null || marketIdx == null) {
        item.baseLine.setStyle({ opacity: 0.78, weight: item.weight });
        item.flowLine.setStyle({ opacity: 0.75 });
      } else if (item.farmIdx === farmIdx && item.marketIdx === marketIdx) {
        item.baseLine.setStyle({ opacity: 1, weight: item.weight + 3 });
        item.flowLine.setStyle({ opacity: 0.95 });
        item.baseLine.bringToFront();
        item.flowLine.bringToFront();
        if (FARMS[farmIdx] && MARKETS[marketIdx]) {
          updateFocusBar(FARMS[farmIdx].name, MARKETS[marketIdx].name, item.tonnes, item.km, item.cost);
        }
      } else {
        item.baseLine.setStyle({ opacity: 0.18, weight: Math.max(2, item.weight - 1) });
        item.flowLine.setStyle({ opacity: 0.12 });
      }
    });
  }

  function clearHighlight() {
    highlightRoute(null, null);
    resetFocusBar();
  }

  function updateFocusBar(farmName, marketName, tonnes, km, totalCost) {
    var bar = document.getElementById('map-focus-bar');
    if (!bar) return;
    var leftSpan = bar.querySelector('span');
    if (!leftSpan) return;
    var info = 'Active Corridor: <strong>' + farmName + ' &rarr; ' + marketName + '</strong> &middot; ' + tonnes + 't';
    if (km != null) info += ' &middot; ~' + km + ' km';
    if (totalCost != null) info += ' &middot; $' + Math.round(totalCost).toLocaleString();
    leftSpan.innerHTML = info;
  }

  function resetFocusBar() {
    var bar = document.getElementById('map-focus-bar');
    if (!bar) return;
    var leftSpan = bar.querySelector('span');
    if (leftSpan) {
      leftSpan.textContent = 'Hover any route line or dispatch instruction below to inspect corridor metrics.';
    }
  }

  function invalidateSize() {
    if (!map) {
      createMap();
      return;
    }
    setTimeout(function () {
      if (map) map.invalidateSize();
    }, 60);
  }

  // ---- Event Listeners ----
  document.addEventListener('DOMContentLoaded', function () {
    createMap();
    var retryBtn = document.getElementById('retry-tiles-btn');
    if (retryBtn) retryBtn.addEventListener('click', retryTiles);
    var dismissBtn = document.getElementById('dismiss-tile-warning-btn');
    if (dismissBtn) {
      dismissBtn.addEventListener('click', function () {
        tileWarnDismissed = true;
        setTileWarningVisible(false);
      });
    }
  });

  window.addEventListener('online', function () {
    if (tileErrorCount > 0) {
      retryTiles();
    }
  });

  window.addEventListener('routesSolved', function (e) {
    if (e.detail) drawRoutes(e.detail);
  });

  window.addEventListener('routesClear', clearRoutes);

  window.addEventListener('routeHighlight', function (e) {
    if (!e.detail || e.detail.farmIdx == null) {
      clearHighlight();
    } else {
      highlightRoute(e.detail.farmIdx, e.detail.marketIdx);
    }
  });

  window.addEventListener('stepperMapPreview', function (e) {
    if (!e.detail || !lastDetail) return;
    var previewDetail = Object.assign({}, lastDetail, {
      allocations: e.detail.allocations,
      overlayMode: 'optimal',
    });
    drawRoutes(previewDetail);
    if (e.detail.activeRow != null && e.detail.activeCol != null) {
      highlightRoute(e.detail.activeRow, e.detail.activeCol);
    }
  });

  window.FarmRoutesMap = {
    drawRoutes: drawRoutes,
    clearRoutes: clearRoutes,
    invalidateSize: invalidateSize,
    highlightRoute: highlightRoute,
    retryTiles: retryTiles,
  };
})();

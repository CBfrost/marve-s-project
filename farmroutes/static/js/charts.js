/**
 * FarmRoutes — Chart.js Cost Comparison Chart
 *
 * Listens for 'resultsReady' custom event (dispatched by demo.js).
 * Displays Habit Baseline (when applicable), NWC, Least Cost, VAM, and Optimal LP.
 * Handles light/dark theme changes seamlessly.
 */

(function () {
  'use strict';

  var chartInstance = null;
  var lastData = null;

  function isDark() {
    return document.documentElement.classList.contains('dark');
  }

  function getColors() {
    var dark = isDark();
    return {
      habit:     '#DC2626',  // Unguided Habit (before)
      nwc:       '#6366F1',  // Northwest Corner
      lc:        '#0284C7',  // Least Cost
      vam:       '#D97706',  // Vogel's Approximation
      optimal:   '#16A34A',  // Optimal LP
      gridColor: dark ? 'rgba(148,163,184,0.12)' : '#E2E8E4',
      textColor: dark ? '#CBD5E1' : '#33413B',
      bgColor:   dark ? '#141c24' : '#FFFFFF',
    };
  }

  /**
   * Build or update the horizontal bar chart with comparison data.
   * @param {Object} data - { habit: number|null, habitLabel: string, nwc: number, least_cost: number, vam: number, optimal: number }
   */
  function renderChart(data) {
    lastData = data;
    var canvas = document.getElementById('cost-chart');
    var fallback = document.getElementById('chart-fallback-notice');
    if (!canvas) return;
    if (typeof Chart === 'undefined') {
      if (fallback) fallback.classList.remove('hidden');
      return;
    }
    if (fallback) fallback.classList.add('hidden');

    var colors = getColors();
    var labels = [];
    var values = [];
    var barColors = [];

    if (data.habit != null && data.habit > 0) {
      labels.push(data.habitLabel || 'Farmer Habit (Before)');
      values.push(data.habit);
      barColors.push(colors.habit);
    }

    labels.push('Northwest Corner', 'Least Cost', "Vogel's (VAM)", 'Optimal (LP)');
    values.push(data.nwc, data.least_cost, data.vam, data.optimal);
    barColors.push(colors.nwc, colors.lc, colors.vam, colors.optimal);

    var chartData = {
      labels: labels,
      datasets: [{
        label: 'Total Cost ($)',
        data: values,
        backgroundColor: barColors,
        borderColor: barColors,
        borderWidth: 1,
        borderRadius: 6,
        barPercentage: 0.62,
      }],
    };

    var chartOptions = {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 350 },
      plugins: {
        title: {
          display: true,
          text: 'Total Transport Cost Comparison (USD)',
          color: colors.textColor,
          font: { family: "'Space Grotesk', sans-serif", size: 15, weight: 600 },
          padding: { bottom: 14 },
        },
        legend: { display: false },
        tooltip: {
          backgroundColor: colors.bgColor,
          titleColor: colors.textColor,
          bodyColor: colors.textColor,
          borderColor: colors.gridColor,
          borderWidth: 1,
          callbacks: {
            label: function (ctx) {
              return ' $' + Number(ctx.parsed.x).toLocaleString();
            },
          },
        },
      },
      scales: {
        x: {
          beginAtZero: true,
          grid: { color: colors.gridColor },
          ticks: {
            color: colors.textColor,
            font: { family: "'JetBrains Mono', monospace", size: 12 },
            callback: function (val) { return '$' + Number(val).toLocaleString(); },
          },
        },
        y: {
          grid: { display: false },
          ticks: {
            color: colors.textColor,
            font: { family: "'Inter', sans-serif", size: 12 },
          },
        },
      },
    };

    if (chartInstance) {
      chartInstance.destroy();
    }

    chartInstance = new Chart(canvas.getContext('2d'), {
      type: 'bar',
      data: chartData,
      options: chartOptions,
    });
  }

  window.addEventListener('resultsReady', function (e) {
    if (e.detail) {
      renderChart(e.detail);
    }
  });

  window.addEventListener('themechange', function () {
    if (lastData) {
      renderChart(lastData);
    }
  });

  window.addEventListener('resizeChart', function () {
    if (chartInstance) {
      chartInstance.resize();
    } else if (lastData) {
      renderChart(lastData);
    }
  });
})();

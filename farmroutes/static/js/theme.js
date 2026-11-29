/**
 * FarmRoutes — Theme Toggle (Dark/Light Mode)
 *
 * - Checks localStorage for saved preference
 * - Falls back to prefers-color-scheme media query
 * - Defaults to LIGHT mode
 * - Dispatches 'themechange' custom event for other scripts
 */

(function () {
  'use strict';

  const HTML = document.documentElement;
  const STORAGE_KEY = 'farmroutes-theme';

  /**
   * Apply the given theme ('light' or 'dark') to the page.
   */
  function applyTheme(theme) {
    if (theme === 'dark') {
      HTML.classList.add('dark');
    } else {
      HTML.classList.remove('dark');
    }
    updateIcons(theme);
    window.dispatchEvent(new CustomEvent('themechange', { detail: { theme: theme } }));
  }

  /**
   * Toggle between sun (shown in dark mode) and moon (shown in light mode).
   */
  function updateIcons(theme) {
    var sunIcon = document.getElementById('theme-icon-sun');
    var moonIcon = document.getElementById('theme-icon-moon');
    if (!sunIcon || !moonIcon) return;

    if (theme === 'dark') {
      sunIcon.classList.remove('hidden');
      moonIcon.classList.add('hidden');
    } else {
      sunIcon.classList.add('hidden');
      moonIcon.classList.remove('hidden');
    }
  }

  /**
   * Determine the initial theme.
   */
  function getInitialTheme() {
    var saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') return saved;

    // Check OS preference
    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }

    // Default to light
    return 'light';
  }

  /**
   * Get the current active theme.
   */
  function getCurrentTheme() {
    return HTML.classList.contains('dark') ? 'dark' : 'light';
  }

  // Apply on load (runs immediately, not waiting for DOMContentLoaded, to prevent flash)
  var initialTheme = getInitialTheme();
  applyTheme(initialTheme);

  // Wire up toggle button after DOM ready
  document.addEventListener('DOMContentLoaded', function () {
    // Re-apply icons now that DOM is loaded
    updateIcons(getCurrentTheme());

    var toggleBtn = document.getElementById('theme-toggle');
    if (toggleBtn) {
      toggleBtn.addEventListener('click', function () {
        var current = getCurrentTheme();
        var next = current === 'dark' ? 'light' : 'dark';
        localStorage.setItem(STORAGE_KEY, next);
        applyTheme(next);

        // Re-create lucide icons after swap
        if (typeof lucide !== 'undefined') {
          lucide.createIcons();
        }
        // Re-update visibility after lucide recreates them
        updateIcons(next);
      });
    }

    // Mobile menu toggle
    var mobileBtn = document.getElementById('mobile-menu-btn');
    var mobileMenu = document.getElementById('mobile-menu');
    var iconOpen = document.getElementById('mobile-menu-icon-open');
    var iconClose = document.getElementById('mobile-menu-icon-close');

    if (mobileBtn && mobileMenu) {
      mobileBtn.addEventListener('click', function () {
        var isOpen = mobileMenu.classList.contains('open');
        if (isOpen) {
          mobileMenu.classList.remove('open');
          mobileMenu.classList.add('hidden');
          if (iconOpen) iconOpen.classList.remove('hidden');
          if (iconClose) iconClose.classList.add('hidden');
          mobileBtn.setAttribute('aria-label', 'Open navigation menu');
        } else {
          mobileMenu.classList.remove('hidden');
          // Force reflow so transition triggers
          mobileMenu.offsetHeight;
          mobileMenu.classList.add('open');
          if (iconOpen) iconOpen.classList.add('hidden');
          if (iconClose) iconClose.classList.remove('hidden');
          mobileBtn.setAttribute('aria-label', 'Close navigation menu');
        }
      });

      // Close mobile menu on nav link click
      var mobileLinks = mobileMenu.querySelectorAll('.mobile-nav-link');
      mobileLinks.forEach(function (link) {
        link.addEventListener('click', function () {
          mobileMenu.classList.remove('open');
          setTimeout(function () {
            mobileMenu.classList.add('hidden');
          }, 300);
          if (iconOpen) iconOpen.classList.remove('hidden');
          if (iconClose) iconClose.classList.add('hidden');
          mobileBtn.setAttribute('aria-label', 'Open navigation menu');
        });
      });
    }
  });
})();

/**
 * FarmRoutes — Scroll Animations & Animated Counters
 *
 * - Initializes AOS (Animate On Scroll)
 * - Animated number counters using IntersectionObserver
 * - Respects prefers-reduced-motion
 */

(function () {
  'use strict';

  var prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /**
   * Initialize AOS library.
   */
  function initAOS() {
    if (typeof AOS === 'undefined') return;

    if (prefersReducedMotion) {
      AOS.init({ disable: true });
      return;
    }

    AOS.init({
      duration: 800,
      once: true,
      offset: 100,
      easing: 'ease-out-cubic',
    });
  }

  /**
   * Animate a number from 0 to its target value over a duration.
   */
  function animateCounter(element, target, duration, suffix) {
    if (prefersReducedMotion) {
      element.textContent = target + (suffix || '');
      element.classList.add('counter-animated');
      return;
    }

    var start = 0;
    var startTime = null;

    function step(timestamp) {
      if (!startTime) startTime = timestamp;
      var progress = Math.min((timestamp - startTime) / duration, 1);
      // Ease-out cubic
      var eased = 1 - Math.pow(1 - progress, 3);
      var current = Math.round(start + (target - start) * eased);
      element.textContent = current + (suffix || '');

      if (progress < 1) {
        requestAnimationFrame(step);
      } else {
        element.textContent = target + (suffix || '');
        element.classList.add('counter-animated');
      }
    }

    requestAnimationFrame(step);
  }

  /**
   * Set up IntersectionObserver for counter elements.
   */
  function initCounters() {
    var counters = document.querySelectorAll('[data-counter]');
    if (counters.length === 0) return;

    if (!('IntersectionObserver' in window)) {
      // Fallback: show final values immediately
      counters.forEach(function (el) {
        var target = parseInt(el.getAttribute('data-counter'), 10);
        var suffix = el.getAttribute('data-counter-suffix') || '';
        el.textContent = target + suffix;
      });
      return;
    }

    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          var el = entry.target;
          var target = parseInt(el.getAttribute('data-counter'), 10);
          var suffix = el.getAttribute('data-counter-suffix') || '';
          animateCounter(el, target, 2000, suffix);
          observer.unobserve(el);
        }
      });
    }, { threshold: 0.3 });

    counters.forEach(function (el) {
      el.textContent = '0' + (el.getAttribute('data-counter-suffix') || '');
      observer.observe(el);
    });
  }

  // Initialize on DOM ready
  document.addEventListener('DOMContentLoaded', function () {
    initAOS();
    initCounters();
  });
})();

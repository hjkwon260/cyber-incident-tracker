// Minimal runtime for the tracker page: loads the data files, runs derived
// calculations, and redraws every [data-draw] element when data or size changes.
(function () {
  'use strict';
  var SOURCES = {
    incidents: {url: 'data/incidents.csv', type: 'csv'},
    world: {url: 'data/world.json', type: 'json'}
  };

  // Parse CSV without d3.csvParse, which builds a function from a string and so needs 'unsafe-eval' under the site's CSP.
  function parseCsv(text) {
    var rows = d3.csvParseRows(text), head = rows.shift() || [], out = [];
    rows.forEach(function (r) {
      var o = {};
      head.forEach(function (h, i) { o[h] = r[i] === undefined ? '' : r[i]; });
      out.push(o);
    });
    out.columns = head;
    return out;
  }

  var store = {}, calcs = {}, draws = {};
  var dash = {
    colors: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263']
  };
  dash.data = function (name) { return store[name] || {status: 'loading', data: null}; };
  dash.calc = function (name, spec) { calcs[name] = spec; };
  dash.draw = function (name, fn) {
    if (fn) draws[name] = fn;
    var f = draws[name];
    if (!f) return;
    document.querySelectorAll('[data-draw="' + name + '"]').forEach(function (el) {
      try { f(el); } catch (e) { console.error('draw ' + name, e); }
    });
  };
  function recalc() {
    for (var pass = 0; pass < 3; pass++) {
      Object.keys(calcs).forEach(function (name) {
        var spec = calcs[name];
        var ins = spec.inputs.map(dash.data);
        if (ins.every(function (x) { return x.status === 'ok'; })) {
          try { store[name] = {status: 'ok', data: spec.fn.apply(null, ins.map(function (x) { return x.data; }))}; }
          catch (e) { console.error('calc ' + name, e); store[name] = {status: 'error', data: null}; }
        } else if (ins.some(function (x) { return x.status === 'error'; })) {
          store[name] = {status: 'error', data: null};
        }
      });
    }
  }
  function redrawAll() { Object.keys(draws).forEach(function (n) { dash.draw(n); }); }
  function load() {
    var init = {cache: 'no-cache'};
    return Promise.all(Object.keys(SOURCES).map(function (name) {
      var s = SOURCES[name];
      var p = s.type === 'csv' ? d3.text(s.url, init).then(parseCsv) : d3.json(s.url, init);
      return p.then(function (data) { store[name] = {status: 'ok', data: data}; },
                    function (err) { console.error('load ' + name, err); store[name] = {status: 'error', data: null}; });
    }));
  }
  window.dash = dash;
  document.addEventListener('DOMContentLoaded', function () {
    load().then(function () { recalc(); redrawAll(); });
    var w = window.innerWidth, t;
    window.addEventListener('resize', function () {
      if (window.innerWidth === w) return;
      w = window.innerWidth; clearTimeout(t); t = setTimeout(redrawAll, 200);
    });
  });
})();

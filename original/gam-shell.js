/* =====================================================================
   GAM · Shell compartido — barra lateral única para todos los paneles.
   Una sola definición de la navegación (en función de las metodologías).
   Cada pilar con varias vistas las despliega como sub-items cuando está
   activo (acordeón). Rutas absolutas desde la raíz para que funcionen
   igual sin importar la subcarpeta del panel.
   Cada panel incluye <nav class="sidebar-nav" id="gamNav"></nav>
   y <script src="/gam-shell.js"></script>.
   ===================================================================== */
(function () {
  var NAV = [
    { sec: 'General' },
    { label: 'Resumen del día', href: '/index.html', icon: 'home' },

    { sec: 'Pilares' },
    { label: 'Seguridad', href: '/Seguridad/GAM-Seguridad.html', icon: 'shield', views: [
      { label: 'Panorama (incidencia)', href: '/Seguridad/GAM-Seguridad.html' },
      { label: 'Seguridad ciudadana',   href: '/Seguridad/GAM-Seguridad-Ciudadana.html' },
      { label: 'Medios',                href: '/Seguridad/GAM-Seguridad-Medios.html' },
      { label: 'Redes sociales',        href: '/Comunicaci%C3%B3n%20social/GAM-Seguridad-Redes.html' },
      { label: 'Catálogo de fuentes',   href: '/Seguridad/Catalogo%20de%20medios%20Seguridad-v4.html' }
    ] },
    { label: 'Servicios Urbanos', href: '/Servicios%20Urbanos/GAM-ServiciosUrbanos.html', icon: 'wrench' },
    { label: 'Protección Civil',  href: '/Proteccion%20civil/GAM-ProteccionCivil.html', icon: 'alert' },
    { label: 'Comunicación / Percepción', href: '/Comunicaci%C3%B3n%20social/GAM-Panorama-B2.html', icon: 'msg', views: [
      { label: 'Opinión pública', href: '/Comunicaci%C3%B3n%20social/GAM-Panorama-B2.html' },
      { label: 'Medios',          href: '/Comunicaci%C3%B3n%20social/GAM-Panorama-B3.html' },
      { label: 'Redes',           href: '/Comunicaci%C3%B3n%20social/GAM-Panorama-B4.html' }
    ] },
    { label: 'Electoral',      soon: true, icon: 'vote' },
    { label: 'Eje financiero', soon: true, icon: 'money' },

    { sec: 'Análisis' },
    { label: 'Mapa territorial', href: '/index.html#map', icon: 'map' },

    { sec: 'Sistema' },
    { label: 'Captura de cifras', href: '/Seguridad/GAM-Captura.html', icon: 'capture' },
    { label: 'Administración',    soon: true, icon: 'gear' }
  ];

  var ICONS = {
    home:   '<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
    wrench: '<path d="M14.7 6.3a4 4 0 0 1-5.4 5.4L4 17l3 3 5.3-5.3a4 4 0 0 0 5.4-5.4z"/>',
    alert:  '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
    msg:    '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    vote:   '<rect x="3" y="4" width="18" height="4"/><path d="M5 8v12h14V8"/>',
    money:  '<line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
    map:    '<polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6"/><line x1="8" y1="2" x2="8" y2="18"/><line x1="16" y1="6" x2="16" y2="22"/>',
    capture:'<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
    gear:   '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>'
  };

  function svg(name) {
    return '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
           'stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + (ICONS[name] || '') + '</svg>';
  }

  var here = decodeURIComponent(location.pathname).split('/').pop() || 'index.html';
  function fileOf(href) { return decodeURIComponent(href.split('#')[0]).split('/').pop(); }
  function isActive(it) {
    if (it.href && fileOf(it.href) === here) return true;
    if (it.views) return it.views.some(function (v) { return fileOf(v.href) === here; });
    return false;
  }

  var parts = [];
  NAV.forEach(function (it) {
    if (it.sec) { parts.push('<div class="nav-section-label">' + it.sec + '</div>'); return; }
    var icon = '<span class="icon">' + svg(it.icon) + '</span>';
    if (it.soon) {
      parts.push('<div class="nav-item" style="opacity:.4;cursor:default">' + icon +
                 '<span class="label">' + it.label +
                 ' <span style="font-size:9px;opacity:.85;letter-spacing:.04em">· próximo</span></span></div>');
      return;
    }
    var act = isActive(it);
    parts.push('<a class="nav-item sidebar-link' + (act ? ' active' : '') + '" href="' + it.href + '">' +
               icon + '<span class="label">' + it.label + '</span></a>');
    if (it.views && act) {
      it.views.forEach(function (v) {
        var va = (fileOf(v.href) === here) ? ' active' : '';
        parts.push('<a class="nav-item sidebar-link' + va + '" href="' + v.href +
                   '" style="padding-top:7px;padding-bottom:7px;padding-left:50px;font-size:13px;opacity:.92">' +
                   '<span class="label">' + v.label + '</span></a>');
      });
    }
  });
  var html = parts.join('');

  function mount() {
    var el = document.getElementById('gamNav');
    if (el) el.innerHTML = html;
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
})();

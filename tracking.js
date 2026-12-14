/*
 * Climatización HD · tracking.js
 * Va en la raíz del sitio (/tracking.js) y se carga con defer ANTES de app.js.
 *
 * Hace cuatro cosas:
 *  1. Guarda el gclid y los UTM de la URL durante 90 días.
 *  2. Se los pasa al formulario de GHL (iframe), para que el lead quede
 *     asociado al clic de Google Ads.
 *  3. Manda a GA4 el evento BL_GA4.Click_Whatsapp en cada clic a WhatsApp.
 *  4. Si la visita vino de un anuncio de Google (trae gclid/gbraid/wbraid),
 *     el mensaje de WhatsApp sale con un código corto «(ref Gxxxxx)» y el
 *     código queda registrado con su clic. Cuando el mensaje entra al CRM,
 *     un workflow lee el código, guarda el gclid en el contacto y manda la
 *     conversión «Lead WhatsApp - Google Ads (GHL)». (SOL-261214-13)
 *
 * Los nombres de los eventos son los mismos que usaba la web anterior.
 * No hay que cambiarlos: Google Ads los importa con esos nombres exactos.
 */
(function () {
  var EV_WHATSAPP = 'BL_GA4.Click_Whatsapp';
  var PARAMS = ['gclid', 'gbraid', 'wbraid', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];
  var KEY = 'hd_attr';
  var DIAS = 90;
 
  // 1. Guardar gclid / UTM
  var attr = {};
  try { attr = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) {}
  if (attr._ts && Date.now() - attr._ts > DIAS * 864e5) attr = {};
 
  var qs = new URLSearchParams(location.search);
  var nuevos = PARAMS.filter(function (k) { return qs.get(k); });
  if (nuevos.length) {
    attr = { _ts: Date.now() };
    nuevos.forEach(function (k) { attr[k] = qs.get(k); });
    try { localStorage.setItem(KEY, JSON.stringify(attr)); } catch (e) {}
  }
 
  // 2. Agregarlos a la URL del formulario de GHL
  function conAtribucion(url) {
    try {
      var u = new URL(url, location.href);
      PARAMS.forEach(function (k) {
        if (attr[k] && !u.searchParams.has(k)) u.searchParams.set(k, attr[k]);
      });
      return u.toString();
    } catch (e) { return url; }
  }
 
  function prepararFormularios() {
    var sel = 'iframe[data-form-id], iframe[data-src*="leadconnectorhq.com/widget/form"], iframe[src*="leadconnectorhq.com/widget/form"]';
    document.querySelectorAll(sel).forEach(function (f) {
      var ds = f.getAttribute('data-src');
      if (ds) f.setAttribute('data-src', conAtribucion(ds));
      var s = f.getAttribute('src');
      if (s && s.indexOf('leadconnectorhq.com') > -1) {
        var n = conAtribucion(s);
        if (n !== s) f.setAttribute('src', n);
      }
    });
  }
  prepararFormularios();
  document.addEventListener('DOMContentLoaded', prepararFormularios);
 
  // 4. Código corto para los WhatsApp que vienen de Google Ads
  var REF_API = 'https://uefqwkrnapyrbupspcfw.supabase.co/rest/v1/rpc/wa_ref_guardar';
  var REF_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVlZnF3a3JuYXB5cmJ1cHNwY2Z3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzMjg5NjUsImV4cCI6MjExMTkwNDk2NX0._lF-9Gz95-BB6eSzr_82SePQ2APl5BNgS_73K7CzfpE'; // clave pública (anon): sólo puede llamar a wa_ref_guardar / wa_ref_leer
  var ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  function codigoRef() {
    if (!(attr.gclid || attr.gbraid || attr.wbraid)) return '';
    if (!/^G[A-HJ-NP-Z2-9]{5}$/.test(attr.ref || '')) {
      var c = 'G', r = new Uint32Array(5);
      (window.crypto || window.msCrypto).getRandomValues(r);
      for (var i = 0; i < 5; i++) c += ABC.charAt(r[i] % ABC.length);
      attr.ref = c;
      try { localStorage.setItem(KEY, JSON.stringify(attr)); } catch (e) {}
    }
    return attr.ref;
  }
  function registrarRef(c) {
    try {
      fetch(REF_API, {
        method: 'POST', keepalive: true,
        headers: { 'Content-Type': 'application/json', apikey: REF_KEY, Authorization: 'Bearer ' + REF_KEY },
        body: JSON.stringify({ p_codigo: c, p_gclid: attr.gclid || null, p_gbraid: attr.gbraid || null,
          p_wbraid: attr.wbraid || null, p_utm_source: attr.utm_source || null,
          p_utm_campaign: attr.utm_campaign || null, p_pagina: location.pathname })
      }).catch(function () {});
    } catch (e) {}
  }
  function conRef(a) {
    var c = codigoRef();
    if (!c) return;
    try {
      var u = new URL(a.href);
      var t = u.searchParams.get('text') || '';
      registrarRef(c);
      if (/\(ref G[A-Z0-9]{5}\)/.test(t)) return;
      u.searchParams.set('text', (t ? t + ' ' : '') + '(ref ' + c + ')');
      // URLSearchParams pone «+» por espacio; wa.me se lleva mejor con %20 (un «+» real queda como %2B)
      a.href = u.toString().replace(/\+/g, '%20');
    } catch (e) {}
  }

  // 3. Clic a WhatsApp
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest && e.target.closest('a[href*="wa.me"], a[href*="api.whatsapp.com"], a[href^="whatsapp:"]');
    if (a) conRef(a);
    if (!a || typeof window.gtag !== 'function') return;
    window.gtag('event', EV_WHATSAPP, {
      link_url: a.href.split('?')[0],
      link_text: (a.innerText || '').trim().slice(0, 100),
      transport_type: 'beacon'
    });
  }, true);
})();

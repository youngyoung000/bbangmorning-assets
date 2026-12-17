/*
 * 빵모닝 스마트링크 공용 — 유입 출처(UTM) 전달과 웹 GA 기록.
 * 규약: 작업공간 docs/runbooks/2026-12-11-캠페인-링크-규약.md
 *
 * - 들어온 주소의 utm_source·utm_medium·utm_campaign·utm_content 만 읽는다(허용 목록).
 * - 값은 소문자 a-z 0-9 _ - 36자 이하. 어긋나면 그 값은 버린다. 필수 3개가 없으면 출처 없음으로 본다.
 * - Play 스토어: referrer= 로 넘긴다(설치 후 GA 첫 사용자 소스/매체/캠페인).
 * - App Store: 캠페인 링크(pt·ct). PROVIDER_TOKEN 이 비어 있으면 붙이지 않는다.
 * - 앱 딥링크: DIRECT_UTM 이 true 일 때만 화면 라우트에 UTM 을 붙인다.
 *   ⚠️ 구버전 앱은 쿼리가 붙은 화면 라우트를 열지 못한다. 앱 최소 버전이 "UTM 허용 버전" 이상으로
 *   올라간 뒤에만 true 로 바꾼다.
 */
(function (root) {
  'use strict';

  var GA_ID = 'G-JK5EXMS3BD';
  var PKG = 'io.ohmyapp.bbangmorning.aos';
  var PLAY_BASE = 'https://play.google.com/store/apps/details?id=' + PKG;
  var APPSTORE_BASE = 'https://apps.apple.com/kr/app/id6755493725';
  var PROVIDER_TOKEN = ''; // App Store Connect provider token(숫자). PM 확인 후 채운다.
  var DIRECT_UTM = true;   // 화면 라우트 딥링크에 UTM 을 붙인다. 2026-12-17 운영 최소 버전 1.13.0 상향 뒤 켬.

  var KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content'];
  var VALUE_RE = /^[a-z0-9][a-z0-9_-]{0,35}$/;
  var LONG_DIGITS_RE = /[0-9]{9,}/; // 전화번호 같은 긴 숫자열 방어

  function cleanValue(raw) {
    if (typeof raw !== 'string') return null;
    var v = raw.trim().toLowerCase();
    if (!VALUE_RE.test(v) || LONG_DIGITS_RE.test(v)) return null;
    return v;
  }

  /** 주소의 쿼리 문자열에서 출처 값을 읽는다. 필수 3개가 유효하지 않으면 null. */
  function readUtm(search) {
    var params = new URLSearchParams(search || '');
    var out = {};
    for (var i = 0; i < KEYS.length; i++) {
      var all = params.getAll(KEYS[i]);
      if (all.length !== 1) continue; // 없거나 중복이면 버린다
      var v = cleanValue(all[0]);
      if (v) out[KEYS[i]] = v;
    }
    if (!out.utm_source || !out.utm_medium || !out.utm_campaign) return null;
    return out;
  }

  function utmQuery(utm) {
    if (!utm) return '';
    var parts = [];
    for (var i = 0; i < KEYS.length; i++) {
      if (utm[KEYS[i]]) parts.push(KEYS[i] + '=' + utm[KEYS[i]]);
    }
    return parts.join('&');
  }

  /** https 페이지 주소에 출처 값을 덧붙인다(웹 GA·앱 웹뷰 진입 기록용). */
  function withUtm(url, utm) {
    var q = utmQuery(utm);
    if (!q) return url;
    return url + (url.indexOf('?') === -1 ? '?' : '&') + q;
  }

  function playUrl(utm) {
    var q = utmQuery(utm);
    return q ? PLAY_BASE + '&referrer=' + encodeURIComponent(q) : PLAY_BASE;
  }

  function appStoreUrl(utm, providerToken) {
    var pt = providerToken === undefined ? PROVIDER_TOKEN : providerToken;
    if (!utm || !/^[0-9]+$/.test(pt || '')) return APPSTORE_BASE;
    return APPSTORE_BASE + '?pt=' + pt + '&ct=' + utm.utm_campaign + '&mt=8';
  }

  /** route 예: 'bakery/<24hex>', 'market/product/<24hex>' */
  function routeQuery(utm, directUtm) {
    var on = directUtm === undefined ? DIRECT_UTM : directUtm;
    var q = on ? utmQuery(utm) : '';
    return q ? '?' + q : '';
  }

  function deepLink(route, utm, directUtm) {
    return 'bbangmorning://' + route + routeQuery(utm, directUtm);
  }

  function intentUrl(route, utm, directUtm) {
    return 'intent://' + route + routeQuery(utm, directUtm)
      + '#Intent;scheme=bbangmorning;package=' + PKG
      + ';S.browser_fallback_url=' + encodeURIComponent(playUrl(utm)) + ';end';
  }

  function inAppBrowser(ua) {
    ua = ua || '';
    if (/Instagram/i.test(ua)) return 'instagram';
    if (/KAKAOTALK/i.test(ua)) return 'kakao';
    if (/FBAN|FBAV|Line\/|NAVER\(inapp/i.test(ua)) return 'other';
    return 'none';
  }

  // ── 웹 GA (브라우저에서만) ──────────────────────────────────────────
  var gaReady = false;
  function initGa(pageTitle) {
    if (gaReady || typeof document === 'undefined') return;
    gaReady = true;
    root.dataLayer = root.dataLayer || [];
    root.gtag = function () { root.dataLayer.push(arguments); };
    var s = document.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA_ID;
    document.head.appendChild(s);
    root.gtag('js', new Date());
    root.gtag('config', GA_ID, { transport_type: 'beacon', page_title: pageTitle || 'go' });
  }

  /**
   * 이동 직전 기록. done 은 GA 전송 뒤(또는 최대 waitMs 뒤) 한 번만 불린다.
   * target: app | play_store | app_store
   */
  function trackRedirect(target, extra, done, waitMs) {
    var called = false;
    function finish() { if (!called) { called = true; if (done) done(); } }
    try {
      var p = { target: target, transport_type: 'beacon', event_callback: finish };
      for (var k in (extra || {})) p[k] = extra[k];
      if (root.gtag) root.gtag('event', 'go_redirect', p);
    } catch (e) { /* 측정 실패는 이동을 막지 않는다 */ }
    setTimeout(finish, waitMs === undefined ? 700 : waitMs);
  }

  var api = {
    GA_ID: GA_ID, PKG: PKG, DIRECT_UTM: DIRECT_UTM,
    readUtm: readUtm, utmQuery: utmQuery, withUtm: withUtm, playUrl: playUrl, appStoreUrl: appStoreUrl,
    deepLink: deepLink, intentUrl: intentUrl, inAppBrowser: inAppBrowser,
    initGa: initGa, trackRedirect: trackRedirect
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BbangGo = api;
})(typeof window !== 'undefined' ? window : globalThis);

/*
 * 2026 빵 결산 — 페이지 로직(빌드 도구 없음)
 *
 * 계약: 서버 PRD 5.1(API A~J)·5.5(앱 브리지)·5.6(웹페이지)·7(엣지)·8(GA 웹 이벤트)
 * 라우팅: /wrapped/ 홈 · ?id=<10자> 상세(from=og|share|created|smartlink) · ?create=1 만들기
 *
 * 개인정보: 웹뷰 토큰은 이 파일의 메모리(S.session)에만 둔다(저장소·쿠키·URL·GA 금지).
 *          토큰은 /api/bbang-wrapped/* 에만 보낸다. GA 에 표시 이름·설명·토큰을 싣지 않는다.
 */
(function () {
  'use strict';

  // ── 설정 ──────────────────────────────────────────────────────────
  var API_ORIGIN = 'https://api.bbangmorning.com'; // 비우면 목 서버로 동작
  var SHARE_ORIGIN = 'https://api.bbangmorning.com'; // 공유 미리보기 /share/wrapped/:id 원점(서버 SHARE_PUBLIC_ORIGIN)
  var PAGE_URL = 'https://event.bbangmorning.com/wrapped/';
  var GO_OPEN = 'https://event.bbangmorning.com/go/open/';
  var GO_WRAPPED = 'https://event.bbangmorning.com/go/wrapped/'; // 12차: 브라우저 좋아요 → 앱(없으면 스토어)
  var GA_ID = 'G-JK5EXMS3BD';
  var UTM_DEFAULT = 'utm_source=bbang_wrapped&utm_medium=web&utm_campaign=202612_bbang-wrapped';
  var BRIDGE_WAIT_MS = 500;
  // 11차(D3): 브리지 객체가 문서 시작 시점에 이미 있으면(브리지가 켜진 결산 페이지에서만 붙음 = 지원 표식) ready 를 3초까지 기다린다.
  var BRIDGE_WAIT_LONG_MS = 3000;
  var BRIDGE_AT_START = !!window.BbangmorningBridge;
  var BRIDGE_MAX_B64 = 3 * 1024 * 1024;
  var AV_COLORS = ['#C9431C', '#3D5A80', '#1E7A46', '#8A4FB3', '#B0356B'];
  // 14차: 생성 POST 구서버 호환 값(서버가 displayName·theme·description 을 생략 가능하게 바꾸기 전까지 보낸다)
  var COMPAT_NAME = '빵덕후', COMPAT_THEME = 't1';

  var Q0 = new URLSearchParams(location.search);
  var IS_LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  var MOCK = Q0.get('mock') === '1' || !API_ORIGIN;
  var GA_ON = !MOCK && !IS_LOCAL;
  var DEBUG_GA = Q0.get('debug_mode') === '1';
  if (MOCK && Q0.get('mock_bridge_max')) BRIDGE_MAX_B64 = Number(Q0.get('mock_bridge_max')); // 목 검증용: 3MB 초과 경로 재현

  // ── 상태 ──────────────────────────────────────────────────────────
  var S = {
    config: { createEnabled: false, limits: { maxBakeries: 5, displayNameMax: 12, descriptionMax: 20 }, defaultDescription: '올해 내가 사랑한 빵집들', participantCount: null },
    env: 'browser',          // app_bridge | app_webview | browser
    bridge: false,
    session: { loggedIn: false },
    view: null,
    home: { built: false, viewed: false, scrollY: 0, featured: [], top: null },
    detail: null,
    create: null,
    inAppNav: 0              // 이 페이지 안에서 쌓은 history 항목 수(뒤로가기 판단)
  };

  // ── 공용 도구 ────────────────────────────────────────────────────
  var $ = function (id) { return document.getElementById(id); };
  function h(tag, attrs, kids) {
    var el = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'html') el.innerHTML = v; // 고정 문자열(SVG)에만 쓴다 — 사용자 입력 금지
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else if (k === 'style') el.setAttribute('style', v);
      else el.setAttribute(k, v === true ? '' : v);
    });
    (kids || []).forEach(function (c) { if (c !== null && c !== undefined && c !== false) el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return el;
  }
  var graphemes = Receipt.graphemes;
  function glen(s) { return graphemes(s).length; }
  // 페이지 밖으로 이동(스마트링크·앱 딥링크). 목 검증에서는 window.__wrappedNav 로 가로채 확인한다.
  function goTo(url) { if (MOCK && typeof window.__wrappedNav === 'function') { window.__wrappedNav(url); return; } location.href = url; }
  function isMobileUa() {
    var ua = navigator.userAgent || '';
    return /iPhone|iPad|iPod|Android/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }
  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    var b = new Uint8Array(16); crypto.getRandomValues(b);
    b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    var x = Array.from(b, function (v) { return ('0' + v.toString(16)).slice(-2); }).join('');
    return x.slice(0, 8) + '-' + x.slice(8, 12) + '-' + x.slice(12, 16) + '-' + x.slice(16, 20) + '-' + x.slice(20);
  }
  function hash(s) { var n = 0; for (var i = 0; i < s.length; i++) n = (n * 31 + s.charCodeAt(i)) | 0; return Math.abs(n); }
  var toastTimer = null;
  function toast(msg, ms) {
    var t = $('toast');
    t.textContent = msg; t.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('on'); }, ms || 2000);
  }
  function clearToast() { clearTimeout(toastTimer); $('toast').classList.remove('on'); }
  function member() { return !!(S.session && S.session.loggedIn && S.session.token); }
  function loadScript(src) {
    return new Promise(function (res, rej) { var s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
  }
  var ICON = {
    heart: function (on, size) {
      return '<svg aria-hidden="true" width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="' + (on ? '#FF3B4E' : 'none') + '" stroke="' + (on ? '#FF3B4E' : '#8B9099') + '" stroke-width="2" stroke-linejoin="round"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></svg>';
    },
    up: '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#292A2B" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 15l6-6 6 6"/></svg>',
    down: '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#292A2B" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>',
    x: '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#6B6E72" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    search: '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="#8B8E92" stroke-width="1.8" stroke-linecap="round"><circle cx="9" cy="9" r="6"/><path d="m14 14 4 4"/></svg>',
    // 12차: 직접 입력한 빵집 자리표시(사진 대신)
    pen: '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#8B8E92" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/></svg>',
  };

  // ── GA(8절) ──────────────────────────────────────────────────────
  window.__gaLog = [];
  function initGa() {
    if (!GA_ON) return;
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    var s = document.createElement('script'); s.async = true; s.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA_ID; document.head.appendChild(s);
    gtag('js', new Date());
    // page_location 에 남는 주소는 id·from·utm 만 있다(토큰·이름 없음).
    gtag('config', GA_ID, { transport_type: 'beacon', page_title: 'bbang-wrapped', send_page_view: true });
  }
  function track(name, params) {
    var p = { env: S.env, logged_in: member() ? 'true' : 'false' };
    Object.keys(params || {}).forEach(function (k) { p[k] = params[k]; });
    window.__gaLog.push([name, JSON.parse(JSON.stringify(p))]);
    if (DEBUG_GA) p.debug_mode = true;
    p.transport_type = 'beacon';
    try { if (GA_ON && window.gtag) gtag('event', name, p); } catch (e) { /* 측정 실패는 무시 */ }
  }

  // ── API ─────────────────────────────────────────────────────────
  /** 반환: { ok, status, data, code, field, network } — code·HTTP 상태로만 분기한다(message 는 계약 아님). */
  function api(method, path, opts) {
    opts = opts || {};
    var useToken = opts.auth && member() && path.indexOf('/api/bbang-wrapped') === 0;
    var token = useToken ? S.session.token : null;
    var done = function (status, body) {
      body = body || {};
      if (status >= 200 && status < 300 && body.success !== false) return { ok: true, status: status, data: body.data, raw: body };
      return { ok: false, status: status, code: body.code || ('HTTP_' + status), field: body.field || null };
    };
    if (MOCK) {
      return window.WrappedMock.handle(method, path, opts.body || null, token).then(function (r) {
        if (r.network) return { ok: false, network: true, code: 'network' };
        return done(r.status, r.body);
      });
    }
    var headers = {};
    if (opts.body) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = 'Bearer ' + token;
    var ctl = window.AbortController ? new AbortController() : null;
    var tm = setTimeout(function () { if (ctl) ctl.abort(); }, opts.timeout || 15000);
    return fetch(API_ORIGIN + path, { method: method, headers: headers, body: opts.body ? JSON.stringify(opts.body) : undefined, signal: ctl ? ctl.signal : undefined, credentials: 'omit' })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return done(r.status, j); }); })
      .catch(function () { return { ok: false, network: true, code: 'network' }; })
      .finally(function () { clearTimeout(tm); });
  }
  /** 토큰이 있는 결산 API: 401 WEBVIEW_TOKEN_INVALID 면 getSession 으로 새 토큰을 받아 1회 재시도(E3). */
  function apiAuth(method, path, opts) {
    return api(method, path, Object.assign({ auth: true }, opts)).then(function (r) {
      if (r.ok || r.code !== 'WEBVIEW_TOKEN_INVALID' || !S.bridge) return r;
      return refreshSession().then(function () {
        if (!member()) return Object.assign(r, { sessionLost: true });
        return api(method, path, Object.assign({ auth: true }, opts)).then(function (r2) {
          if (!r2.ok && r2.code === 'WEBVIEW_TOKEN_INVALID') r2.sessionLost = true;
          return r2;
        });
      });
    });
  }

  // ── 앱 브리지(5.5) ──────────────────────────────────────────────
  var bridgeSeq = 0, bridgePending = {}, bridgeReadyInfo = null, bridgeReadyWaiters = [];
  window.__bbangBridge = {
    resolve: function (id, json) {
      var p = bridgePending[id]; if (!p) return;
      delete bridgePending[id]; clearTimeout(p.timer);
      var v = json; if (typeof v === 'string') { try { v = JSON.parse(v); } catch (e) { v = null; } }
      p.resolve(v || { ok: false });
    },
    emit: function (event, json) {
      var v = json; if (typeof v === 'string') { try { v = JSON.parse(v); } catch (e) { v = {}; } }
      if (event === 'ready') {
        bridgeReadyInfo = v || {};
        bridgeReadyWaiters.splice(0).forEach(function (f) { f(); });
        if (bridgeDecided && !S.bridge && bridgeReadyInfo.bridgeVersion === 1) lateBridge(); // 11차(D3 c)
      }
      // 11차(D6): 앱 화면이 닫혀 웹뷰가 다시 맨 위가 됨 → 좋아요 상태 재조회만(대기 좋아요는 건드리지 않는다 — session 전용)
      if (event === 'resume' && S.bridge) refreshLikes('resume');
      if (event === 'session' && S.bridge) {
        // 로그인 복귀(5차): 비로그인 → 로그인으로 바뀐 session 에서만 대기 동작을 한 번 이어 간다.
        // loggedIn:false 면 대기 동작을 버린다. 이미 로그인 상태에서 오는 토큰 갱신 등은 대기 동작과 무관하다.
        var was = member();
        setSession(v);
        var run = !was && member() && pendingLike && Date.now() < pendingLike.exp ? pendingLike : null;
        clearPendingLike(); // 한 번 쓰면(또는 거부·무관한 session 이면) 비운다
        onSessionChanged(run);
      }
    }
  };
  function bridgeCall(method, params, timeoutMs) {
    if (!window.BbangmorningBridge || !window.BbangmorningBridge.postMessage) return Promise.resolve({ ok: false, error: 'NO_BRIDGE' });
    var id = ++bridgeSeq;
    return new Promise(function (resolve) {
      var timer = setTimeout(function () { delete bridgePending[id]; resolve({ ok: false, error: 'TIMEOUT' }); }, timeoutMs || 10000);
      bridgePending[id] = { resolve: resolve, timer: timer };
      try { window.BbangmorningBridge.postMessage(JSON.stringify({ id: id, method: method, params: params || {} })); }
      catch (e) { clearTimeout(timer); delete bridgePending[id]; resolve({ ok: false, error: 'POST_FAIL' }); }
    });
  }
  function waitBridgeReady() {
    // 11차(D3 a): 앱이 ready payload 를 문서에 미리 실어 둔 경우(window.__bbangBridgeReady, JSON 문자열) 즉시 ready.
    if (!bridgeReadyInfo && typeof window.__bbangBridgeReady === 'string') {
      try { var pre = JSON.parse(window.__bbangBridgeReady); if (pre && typeof pre === 'object') bridgeReadyInfo = pre; } catch (e) {}
    }
    if (bridgeReadyInfo) return Promise.resolve(bridgeReadyInfo);
    if (!window.BbangmorningBridge) return Promise.resolve(null);
    return new Promise(function (resolve) {
      var t = setTimeout(function () { resolve(null); }, BRIDGE_AT_START ? BRIDGE_WAIT_LONG_MS : BRIDGE_WAIT_MS);
      bridgeReadyWaiters.push(function () { clearTimeout(t); resolve(bridgeReadyInfo); });
    });
  }
  // 11차(D3 c): 대기가 끝나 '브리지 없음'으로 정한 뒤 늦게 ready(bridgeVersion 1)가 오면 앱 브리지로 다시 판정하고
  // 세션을 새로 받아 지금 화면을 그 흐름으로 다시 그린다(만들기 중이면 담은 빵집·입력값은 S.create 에 그대로).
  var bridgeDecided = false;
  function lateBridge() {
    S.bridge = true; S.env = 'app_bridge';
    refreshSession().then(function () { onSessionChanged(null); });
  }
  // ── 좋아요 상태 재조회(11차 D6) ──
  // 앱 화면(빵집 상세 등)에서 좋아요를 바꾸고 돌아오면 앱이 resume 을 보낸다. 상세 화면만 다시 받는다(만들기 1단계는 읽기 API 가 없어 보류 — 보고서 11차).
  // 진행 중이면 합치고(끝난 뒤 한 번 더), 요청 시작 뒤 사용자가 누른 하트(likeEpoch 증가)는 옛 응답으로 덮지 않는다.
  var likeEpoch = 0, likeRefresh = null;
  function refreshLikes(why) {
    if (!S.bridge || !member()) return;
    if (S.view === 'home' && S.home.top && S.home.top.length) { loadTop(); return; } // 14차: 홈 TOP 20 하트
    if (S.view !== 'detail' || !S.detail || !S.detail.card) return;
    if (likeRefresh) { likeRefresh.again = true; return; }
    var job = likeRefresh = { again: false, epoch: likeEpoch, id: S.detail.id, card: S.detail.card };
    window.__likeRefreshCount = (window.__likeRefreshCount || 0) + 1; // 검증용 계수
    apiAuth('GET', '/api/bbang-wrapped/' + encodeURIComponent(job.id)).then(function (r) {
      likeRefresh = null;
      if (r.ok && S.view === 'detail' && S.detail && S.detail.card === job.card) {
        var fresh = {};
        (r.data.bakeries || []).forEach(function (x) { fresh[x.id] = x; });
        (job.card.bakeries || []).forEach(function (b) {
          var f = fresh[b.id]; if (!f) return;
          if ((b._likeEpoch || 0) > job.epoch) return; // 요청 뒤 사용자가 바꾼 하트는 그대로
          if (!!f.isLiked !== !!b.isLiked) { b.isLiked = !!f.isLiked; if (b._redraw) b._redraw(); }
        });
      }
      if (job.again) refreshLikes(why);
    });
  }
  // 브리지 이벤트가 없는 경우에 대비해 화면 복귀(visibilitychange·pageshow)에도 같은 재조회(앱 브리지 회원일 때만).
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') refreshLikes('visible'); });
  window.addEventListener('pageshow', function (e) { if (e.persisted) refreshLikes('pageshow'); });
  function setSession(v) {
    v = v || {};
    S.session = v.loggedIn && v.token ? { loggedIn: true, nickname: v.nickname || '', profileImageUrl: Receipt.imgUrl(v.profileImageUrl) || '', token: v.token } : { loggedIn: false };
  }
  function refreshSession() {
    return bridgeCall('getSession', {}, 5000).then(function (v) { if (v && v.error) v = { loggedIn: false }; setSession(v); });
  }
  function looksInApp() {
    return /bbangmorning/i.test(navigator.userAgent) || !!window.flutter_inappwebview || !!window.BbangmorningBridge;
  }

  // ── 라우팅·history ────────────────────────────────────────────────
  function urlFor(state) {
    var keep = [];
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'mock', 'debug_mode'].forEach(function (k) { if (Q0.get(k)) keep.push(k + '=' + encodeURIComponent(Q0.get(k))); });
    // 목 스위치(mock_*)는 로컬 검증 편의로 유지한다.
    if (MOCK) Q0.forEach(function (v, k) { if (k.indexOf('mock_') === 0) keep.push(k + '=' + encodeURIComponent(v)); });
    var q = [];
    if (state.v === 'detail') { q.push('id=' + state.id); if (state.from) q.push('from=' + state.from); }
    if (state.v === 'create') q.push('create=1');
    q = q.concat(keep);
    return location.pathname + (q.length ? '?' + q.join('&') : '');
  }
  function nav(state, replace) {
    if (replace) history.replaceState(state, '', urlFor(state));
    else { S.inAppNav++; state.depth = S.inAppNav; history.pushState(state, '', urlFor(state)); }
    render(state);
  }
  function stateFromUrl() {
    var p = new URLSearchParams(location.search);
    var id = p.get('id');
    if (id) return { v: 'detail', id: id, from: p.get('from') || '' };
    if (p.get('create') === '1') return { v: 'create', entry: 'smartlink' };
    return { v: 'home' };
  }
  window.addEventListener('popstate', function (e) {
    var st = e.state || stateFromUrl();
    S.inAppNav = st.depth || 0;
    render(st, true);
  });

  function showView(name) {
    if (S.view === 'home' && name !== 'home') S.home.scrollY = window.scrollY;
    ['home', 'detail', 'create', 'msg'].forEach(function (v) { $('v-' + v).hidden = v !== name; });
    var prev = S.view;
    S.view = name;
    if (name === 'home' && prev !== 'home') window.scrollTo(0, S.home.scrollY || 0);
    else if (name !== prev) window.scrollTo(0, 0);
  }

  function render(state, fromPop) {
    if (state.v === 'detail') return renderDetail(state);
    if (state.v === 'create') return renderCreate(state, fromPop);
    return renderHome();
  }

  // ── 영수증 ──────────────────────────────────────────────────────
  // 9차: 화면 표시는 원본(backgroundUrl, crossOrigin 없이 — 피드 수십 장이 프록시를 치지 않게),
  // 저장·공유는 서버 사진 프록시(backgroundExportUrl, CORS). exportView(완성 화면)는 표시도 프록시로 → 보이는 것 = 저장물.
  function recOf(card, exportView) {
    var r = card.receipt || {};
    var exp = r.backgroundExportUrl || null;
    // 14차: 테마와 상관없이 한 템플릿. 줄마다 빵집 이름 + 인스타그램 핸들(서버 items[].instagram, 없으면 점선만).
    return {
      bg: exportView ? exp : (r.backgroundUrl || null), bgCors: !!exportView, exportBg: exp,
      items: (r.items || []).map(function (it) { return { name: it.name, instagram: it.instagram || null }; })
    };
  }
  function recLabel(rec, who) {
    return (who ? who + '님의 ' : '') + '2026 빵 결산 이미지: ' + rec.items.map(function (it, i) { return (i + 1) + '. ' + it.name + (Receipt.handleOf(it.instagram) ? ' ' + Receipt.handleOf(it.instagram) : ''); }).join(', ');
  }
  // 화면에 들어올 때 그린다(피드가 길어도 보이는 것만).
  var io = 'IntersectionObserver' in window ? new IntersectionObserver(function (ents) {
    ents.forEach(function (en) {
      if (!en.isIntersecting) return;
      io.unobserve(en.target);
      Receipt.drawInto(en.target, en.target.__rec);
    });
  }, { rootMargin: '300px 0px' }) : null;
  function receiptBox(rec, lazy, who) {
    var cv = h('canvas', { role: 'img', 'aria-label': recLabel(rec, who) });
    cv.__rec = rec;
    var box = h('span', { class: 'rc-box' }, [cv]);
    if (lazy && io) io.observe(cv);
    else requestAnimationFrame(function () { Receipt.drawInto(cv, rec); });
    return box;
  }
  function avatar(author, seed, size) {
    var name = (author && author.displayName) || '';
    var el = h('span', { class: 'av', 'aria-hidden': 'true', style: 'background:' + AV_COLORS[hash(seed || name) % AV_COLORS.length] + (size ? ';width:' + size + 'px;height:' + size + 'px' : '') }, [graphemes(name)[0] || '']);
    var avUrl = author && Receipt.imgUrl(author.avatarUrl); // 8차: URL 이 아니면 사진 없음(글자 자리표시)
    if (avUrl) {
      var im = h('img', { src: avUrl, alt: '' });
      im.onerror = function () { im.remove(); };
      el.appendChild(im);
    }
    return el;
  }

  // ── 홈(14차: 히어로 → 참여자 수 → 사랑받은 빵집 TOP 20 → 빵잘알 결산 캐러셀) ──
  function renderHome() {
    showView('home');
    document.title = '2026 빵 결산 — 빵덕후들이 뽑은 올해의 빵집 | 빵모닝';
    var open = !!S.config.createEnabled;
    $('home-cta').hidden = !open;
    $('home-closed').hidden = open;
    if (!S.home.built) {
      S.home.built = true;
      $('home-share').addEventListener('click', function () { shareLink({ url: PAGE_URL, text: '2026 빵 결산 — 올해 가장 맛있었던 빵집 모아보기', surface: 'home' }); });
      $('home-cta').addEventListener('click', function () { startCreate('home_cta'); });
      drawCount();
      Promise.all([loadTop(), loadFeatured()]).then(homeViewed, homeViewed);
    }
  }
  function homeViewed() {
    if (S.home.viewed) return;
    S.home.viewed = true;
    var from = Q0.get('from');
    var entry = from === 'og' ? 'og' : from === 'smartlink' ? 'smartlink' : (Q0.get('utm_source') ? 'banner' : 'direct');
    track('wrapped_home_view', { entry: entry });
  }
  // 참여자 수: 서버 /config 의 participantCount(숫자)가 있을 때만 보인다(구서버면 섹션 숨김). 0명은 숨긴다(오픈 직후 "0명" 노출 방지).
  function drawCount() {
    var n = S.config.participantCount;
    $('count-sec').hidden = !(typeof n === 'number' && isFinite(n) && n >= 1);
    if ($('count-sec').hidden) return;
    var target = Math.floor(n), el = $('count-num'), fmt = function (v) { return v.toLocaleString('ko-KR'); };
    el.setAttribute('aria-label', fmt(target));
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // 처음 한 번만 0 → 목표로 올라간다(약 1.4초, 끝으로 갈수록 느려짐). 이후 갱신은 바로 바꾼다.
    if (countAnimated || reduce || !window.requestAnimationFrame) { countShown = target; el.textContent = fmt(target); return; }
    countAnimated = true;
    var t0 = null, dur = 1400, seq = ++countSeq;
    el.textContent = '0';
    requestAnimationFrame(function step(ts) {
      if (seq !== countSeq) return;
      if (t0 === null) t0 = ts;
      var p = Math.min(1, (ts - t0) / dur), e = 1 - Math.pow(1 - p, 3);
      var goal = Math.floor(S.config.participantCount) || target;
      countShown = Math.round(goal * e);
      el.textContent = fmt(countShown);
      if (p < 1) requestAnimationFrame(step); else el.textContent = fmt(goal);
    });
  }
  var countAnimated = false, countShown = 0, countSeq = 0;
  // 올해 사랑받은 빵집 TOP 20 — /popular-bakeries?limit=20 (1위부터). 회원 토큰이 있으면 같이 보내 isLiked 를 받는다(서버가 주면).
  function loadTop() {
    var startEpoch = likeEpoch;
    return apiAuth('GET', '/api/bbang-wrapped/popular-bakeries?limit=20').then(function (r) {
      var items = r.ok && r.data && Array.isArray(r.data.items) ? r.data.items.slice(0, 20) : [];
      var fresh = items.map(function (b) { return { id: String(b.id), name: b.name || '', region: b.region || '', photoUrl: b.photoUrl || null, mainMenu: typeof b.mainMenu === 'string' ? b.mainMenu.trim() : '', isLiked: b.isLiked === true }; });
      // 다시 받은 경우(로그인·앱 복귀): 요청 뒤 사용자가 바꾼 하트는 그대로 둔다
      var old = {}; (S.home.top || []).forEach(function (b) { old[b.id] = b; });
      fresh.forEach(function (b) { var o = old[b.id]; if (o && (o._likeEpoch || 0) > startEpoch) { b.isLiked = o.isLiked; b._likeEpoch = o._likeEpoch; } });
      S.home.top = fresh;
      var list = $('toplist'); list.textContent = '';
      $('top-sec').hidden = !fresh.length;
      fresh.forEach(function (b, i) { list.appendChild(topRow(b, i + 1)); });
    });
  }
  function topRow(b, rank) {
    var heart = h('button', {
      type: 'button', class: 'heart', 'aria-label': b.name + ' 좋아요', 'aria-pressed': b.isLiked ? 'true' : 'false',
      html: ICON.heart(!!b.isLiked, 24), onclick: function () { toggleLike(b, 'home', b._redraw); }
    });
    b._redraw = function () { heart.innerHTML = ICON.heart(!!b.isLiked, 24); heart.setAttribute('aria-pressed', b.isLiked ? 'true' : 'false'); };
    var pUrl = Receipt.imgUrl(b.photoUrl);
    var photo = pUrl ? h('img', { class: 'brow-photo', src: pUrl, alt: '', loading: 'lazy' }) : h('span', { class: 'brow-photo', 'aria-hidden': 'true' });
    if (pUrl) photo.onerror = function () { photo.replaceWith(h('span', { class: 'brow-photo', 'aria-hidden': 'true' })); };
    return h('li', { class: 'brow top-row' }, [
      h('button', { type: 'button', class: 'brow-open', 'aria-label': rank + '위 ' + b.name + ' 빵집 보기', onclick: function () { openBakery(b.id, 'home_top'); } }, [
        h('span', { class: 'top-thumb' }, [photo, h('span', { class: 'top-rank' + (rank <= 3 ? ' top3' : ''), 'aria-hidden': 'true', text: String(rank) })]),
        h('div', { class: 'brow-text' }, [
          h('div', { class: 'brow-name', text: b.name }),
          b.mainMenu ? h('div', { class: 'brow-desc', text: b.mainMenu }) : null
        ])
      ]),
      heart
    ]);
  }
  function loadFeatured() {
    return api('GET', '/api/bbang-wrapped/featured').then(function (r) {
      var items = r.ok && r.data && Array.isArray(r.data.items) ? r.data.items : [];
      S.home.featured = items;
      var sec = $('featured-sec'), car = $('carousel'), dots = $('dots');
      car.textContent = ''; dots.textContent = '';
      if (!items.length) { sec.hidden = true; return; }
      sec.hidden = false;
      items.forEach(function (c, i) {
        var rec = recOf(c);
        car.appendChild(h('button', { type: 'button', class: 'car-card', 'aria-label': c.author.displayName + '님의 빵 결산 보기', onclick: function () { openDetail(c.id, 'featured'); } }, [
          receiptBox(rec, false, c.author.displayName),
          h('span', { class: 'car-shade', 'aria-hidden': 'true' }),
          h('span', { class: 'car-who' }, [
            avatar(c.author, c.id, 36),
            h('span', { class: 'who-text' }, [h('span', { class: 'who-name', text: c.author.displayName }), c.author.handle ? h('span', { class: 'who-handle', text: c.author.handle }) : null])
          ])
        ]));
        dots.appendChild(h('span', { class: i === 0 ? 'on' : '' }));
      });
      car.onscroll = function () {
        var first = car.firstElementChild; if (!first) return;
        var step = first.getBoundingClientRect().width + 12;
        var idx = Math.max(0, Math.min(items.length - 1, Math.round(car.scrollLeft / step)));
        Array.from(dots.children).forEach(function (d, k) { d.className = k === idx ? 'on' : ''; });
      };
    });
  }

  // ── 상세 ────────────────────────────────────────────────────────
  function openDetail(id, source) { nav({ v: 'detail', id: id, source: source }); }
  function renderDetail(state, keep) {
    showView('detail');
    var body = $('detail-body');
    // keep(로그인 복귀 등 같은 화면 새로 고침): 지금 내용을 그대로 둔 채 다시 받아 그리고 스크롤을 되돌린다.
    var keepY = keep && S.detail && S.detail.card && S.detail.id === state.id ? window.scrollY : -1;
    if (keepY < 0) {
      body.textContent = '';
      $('detail-bar').hidden = true;
      body.appendChild(h('div', { class: 'state', text: '불러오는 중…' }));
    }
    var id = state.id;
    var source = state.source || (state.from === 'created' ? 'created' : 'share_link');
    var token = (S.detail = { id: id, card: null, source: source });
    if (!/^[0-9A-Za-z]{10}$/.test(id || '')) return detailNotFound();
    apiAuth('GET', '/api/bbang-wrapped/' + encodeURIComponent(id)).then(function (r) {
      if (S.detail !== token) return;
      if (!r.ok) return r.status === 404 ? detailNotFound() : detailError(state);
      if (keepY >= 0 && S.view !== 'detail') return;
      token.card = r.data;
      drawDetail(token);
      if (keepY >= 0) { window.scrollTo(0, keepY); if (keep.after) keep.after(); return; }
      track('wrapped_receipt_view', { wrapped_id: id, source: source, author: r.data.author && r.data.author.type === 'featured' ? 'featured' : 'user' });
    });
  }
  function detailNotFound() {
    var body = $('detail-body'); body.textContent = '';
    body.appendChild(h('div', { class: 'state' }, [
      h('p', { text: '빵 결산을 찾을 수 없어요.' }),
      h('button', { type: 'button', class: 'btn-main', text: '2026 빵 결산 보러 가기', onclick: function () { nav({ v: 'home' }, true); } })
    ]));
  }
  function detailError(state) {
    var body = $('detail-body'); body.textContent = '';
    body.appendChild(h('div', { class: 'state' }, [
      h('p', { text: '잠시 후 다시 시도해 주세요.' }),
      h('button', { type: 'button', class: 'btn-main', text: '다시 불러오기', onclick: function () { renderDetail(state); } })
    ]));
  }
  function drawDetail(d) {
    var c = d.card, body = $('detail-body');
    var featured = c.author && c.author.type === 'featured';
    // 14차: 공유 링크 상세는 프로필 줄 없이 이미지부터. 인플루언서 결산만 프로필 줄(인스타그램 링크)을 남긴다.
    document.title = (featured ? c.author.displayName + '님의 ' : '') + '2026 빵 결산 | 빵모닝';
    body.textContent = '';
    body.appendChild(h('div', { class: 'detail-card' }, [
      // 인플루언서 결산: 프로필 줄을 누르면 인스타그램 프로필로(핸들이 인스타그램 형식일 때만 링크)
      !featured ? null : (function () {
        var ig = c.author.type === 'featured' && /^@[A-Za-z0-9._]{1,30}$/.test(c.author.handle || '') ? 'https://www.instagram.com/' + c.author.handle.slice(1) + '/' : null;
        var kids = [
          avatar(c.author, c.id),
          h('div', { class: 'who-text' }, [h('div', { class: 'who-name', text: c.author.displayName }), c.author.handle ? h('div', { class: 'who-handle', text: c.author.handle }) : null])
        ];
        return ig
          ? h('a', { class: 'who detail-who who-link', href: ig, target: '_blank', rel: 'noopener noreferrer', 'aria-label': c.author.displayName + ' 인스타그램 프로필 열기' }, kids)
          : h('div', { class: 'who detail-who' }, kids);
      })(),
      receiptBox(recOf(c), false, featured ? c.author.displayName : null)
    ]));
    var list = c.bakeries || [];
    // 12차: 직접 입력 줄은 bakeries 에 없다 — 실제 빵집이 하나도 없으면 리스트 영역을 그리지 않는다
    if (list.length) {
      body.appendChild(h('div', { class: 'list-head' }, [h('h2', { text: '빵집 리스트' }), h('span', { text: list.length + '곳' }) /* PM 결정(12-22): 아래 목록에 보이는 수(bakeries 길이) — bakeryCount 아님 */]));
      var wrap = h('div', { class: 'blist' });
      list.forEach(function (b) { wrap.appendChild(detailRow(b)); });
      body.appendChild(wrap);
    }
    // 14차: 하단 버튼 = 빵 결산 더보기(결산 메인) · 나도 빵 결산하기(마감이면 더보기 하나만)
    $('detail-bar').hidden = false;
    $('detail-create').hidden = !S.config.createEnabled;
    $('detail-bar').querySelector('.two').classList.toggle('one', !S.config.createEnabled);
    $('detail-more').onclick = function () { track('wrapped_detail_cta', { action: 'more', wrapped_id: c.id }); goHome(); };
    $('detail-create').onclick = function () { track('wrapped_detail_cta', { action: 'create', wrapped_id: c.id }); startCreate('detail'); };
  }
  function detailRow(b) {
    var off = b.available === false;
    var heart = h('button', {
      type: 'button', class: 'heart', 'aria-label': b.name + ' 좋아요', 'aria-pressed': b.isLiked ? 'true' : 'false', disabled: off,
      html: ICON.heart(!!b.isLiked, 24),
      onclick: function () { toggleLike(b, 'detail', b._redraw); }
    });
    b._redraw = function () { heart.innerHTML = ICON.heart(!!b.isLiked, 24); heart.setAttribute('aria-pressed', b.isLiked ? 'true' : 'false'); };
    var pUrl = Receipt.imgUrl(b.photoUrl); // 8차: URL 이 아니면 "사진 없음" 자리표시
    var photo = pUrl ? h('img', { class: 'brow-photo', src: pUrl, alt: '', loading: 'lazy' }) : h('span', { class: 'brow-photo', 'aria-hidden': 'true' });
    if (pUrl) photo.onerror = function () { photo.replaceWith(h('span', { class: 'brow-photo', 'aria-hidden': 'true' })); };
    var inner = [photo, h('div', { class: 'brow-text' }, [
      b.region ? h('div', { class: 'brow-region', text: b.region }) : null,
      h('div', { class: 'brow-name', text: b.name }),
      b.description ? h('div', { class: 'brow-desc', text: b.description }) : null
    ])];
    var open = off
      ? h('div', { class: 'brow-open', 'aria-disabled': 'true' }, inner)
      : h('button', { type: 'button', class: 'brow-open', 'aria-label': b.name + ' 빵집 보기', onclick: function () { openBakery(b.id, 'detail'); } }, inner);
    return h('div', { class: 'brow' + (off ? ' off' : '') }, [open, heart]);
  }
  function openBakery(id, surface) {
    var inApp = S.env !== 'browser';
    track('wrapped_bakery_click', { bakery_id: id, target: inApp ? 'app' : 'smartlink', surface: surface || 'detail' });
    if (inApp) { goTo('bbangmorning://bakery/' + id); return; }
    var utm = utmKeep() || UTM_DEFAULT;
    goTo(GO_OPEN + '?to=bakery&id=' + id + '&' + utm);
  }
  function utmKeep() {
    var ok = /^[a-z0-9][a-z0-9_-]{0,35}$/, keep = [];
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content'].forEach(function (k) { var v = (Q0.get(k) || '').toLowerCase(); if (ok.test(v)) keep.push(k + '=' + v); });
    return keep.length >= 3 ? keep.join('&') : '';
  }
  // 12차(5): 상단 '2026 빵 결산'은 바로 홈으로. 홈에서 들어온 상세(피드·캐러셀)면 history 를 되돌려 스크롤 위치를 살리고,
  // 그 밖(공유 링크·완성 뒤 '내 빵 결산 보기')은 지금 항목을 홈으로 바꾼다.
  function goHome() {
    var st = history.state || {};
    if (S.view === 'detail' && S.inAppNav > 0 && st.source === 'featured') { history.back(); return; }
    S.inAppNav = 0;
    nav({ v: 'home' }, true);
  }

  // ── 좋아요(H절) ─────────────────────────────────────────────────
  /** 하트 한 개. b: { id, name, isLiked } — 결과에 따라 b.isLiked 를 바꾸고 redraw() 를 부른다. */
  function toggleLike(b, surface, redraw) {
    var want = !b.isLiked;
    var gate = likeGate('like', pendingAction('one', [b.id], want, surface));
    if (gate) {
      track('wrapped_like_click', { bakery_id: b.id, liked: String(want), surface: surface, result: gate });
      if (gate === 'app_required') appRequired(surface, b.id);
      return;
    }
    applyLike(b, want, surface, redraw);
  }
  // resumed: 로그인 복귀로 자동 실행된 하트 1건 — 성공하면 반영됐다는 토스트를 띄운다(6차). 직접 누른 하트는 토스트 없음.
  function applyLike(b, want, surface, redraw, resumed) {
    b._likeEpoch = ++likeEpoch; // 진행 중인 재조회의 옛 응답이 이 하트를 덮지 않게
    b.isLiked = want; redraw();
    putLikes([{ bakeryId: b.id, liked: want }]).then(function (res) {
      var it = res.items && res.items[0];
      if (!res.ok || !it || it.result === 'error' || it.result === 'unavailable') {
        b.isLiked = !want; redraw();
        if (!res.handled) toast(it && it.result === 'unavailable' ? '지금은 좋아요할 수 없는 빵집이에요' : '잠시 후 다시 시도해 주세요');
        track('wrapped_like_click', { bakery_id: b.id, liked: String(want), surface: surface, result: 'fail' });
        return;
      }
      b.isLiked = !!it.isLiked; redraw();
      if (resumed) toast(b.isLiked ? '좋아요 했어요' : '좋아요를 취소했어요');
      track('wrapped_like_click', { bakery_id: b.id, liked: String(want), surface: surface, result: 'liked' });
    });
  }
  /** 좋아요를 바로 쓸 수 없으면 사유(login_required/app_required)를, 쓸 수 있으면 null. */
  function likeGate(reason, action) {
    if (S.env !== 'app_bridge') return 'app_required';
    if (!member()) { requestLoginFor(reason, action); return 'login_required'; }
    return null;
  }
  // ── 로그인 복귀 뒤 좋아요 이어가기(5차, PRD 5.5 로그인 복귀 규칙) ──
  // 앱은 로그인 화면을 웹뷰 위에 덧씌우고, 끝나면 페이지를 다시 불러오지 않은 채 session 이벤트를 보낸다.
  // 로그인을 부른 동작을 메모리에만 기억했다가 loggedIn:true 가 오면 한 번 실행한다.
  // 7차: 앱은 로그인 → 약관 동의 → 휴대폰 인증이 모두 끝난 뒤 session 을 한 번 보낸다. 신규 가입은 2분을 쉽게 넘으므로 10분.
  // (대기 좋아요 유효 시간 + requestLogin 브리지 호출 제한 시간. 다른 브리지 호출 제한 시간은 그대로)
  var LOGIN_WAIT_MS = 10 * 60 * 1000, pendingLike = null;
  if (MOCK && Q0.get('mock_login_wait')) LOGIN_WAIT_MS = Number(Q0.get('mock_login_wait')); // 목 검증용: 시간 초과 경로 재현
  function clearPendingLike() { if (pendingLike) clearTimeout(pendingLike.timer); pendingLike = null; }
  function requestLoginFor(reason, action) {
    clearPendingLike();
    var p = null;
    if (action) {
      p = pendingLike = Object.assign({ exp: Date.now() + LOGIN_WAIT_MS }, action);
      p.timer = setTimeout(function () { if (pendingLike === p) pendingLike = null; }, LOGIN_WAIT_MS);
    }
    bridgeCall('requestLogin', { reason: reason }, LOGIN_WAIT_MS).then(function (r) {
      // 브리지 호출 자체가 실패·시간 초과면 버린다({ ok:true } 응답은 session 이벤트를 기다린다).
      if (p && pendingLike === p && (!r || r.ok === false)) clearPendingLike();
    });
  }
  function pendingAction(kind, ids, liked, surface) {
    return { kind: kind, ids: ids, liked: liked, surface: surface, view: S.view, detailId: S.view === 'detail' && S.detail ? S.detail.id : null, cid: S.view === 'create' && S.create ? S.create.cid : null };
  }
  /** 로그인 뒤 대기 동작 실행. 화면이 그대로일 때만(같은 상세·같은 만들기) 평소 좋아요 흐름을 그대로 탄다. */
  function resumeLike(run) {
    if (!run) return;
    if (run.view === 'home') {
      if (S.view !== 'home') return;
      var hb = (S.home.top || []).filter(function (x) { return x.id === run.ids[0]; })[0];
      if (hb) applyLike(hb, run.liked, run.surface, hb._redraw || function () {}, true);
      return;
    }
    if (run.view === 'detail') {
      if (S.view !== 'detail' || !S.detail || S.detail.id !== run.detailId || !S.detail.card) return;
      var b = (S.detail.card.bakeries || []).filter(function (x) { return x.id === run.ids[0] && x.available !== false; })[0];
      if (b) applyLike(b, run.liked, run.surface, b._redraw || function () {}, true);
      return;
    }
    if (run.view === 'create') {
      var d = S.create;
      if (S.view !== 'create' || !d || d.cid !== run.cid || d.result || d.step !== 1) return;
      var targets = d.picked.filter(function (p) { return !p.custom && run.ids.indexOf(p.id) >= 0; });
      if (!targets.length) return;
      if (run.kind === 'all') likeAllRun(targets);
      else applyLike(targets[0], run.liked, run.surface, function () { drawMine(); }, true);
    }
  }
  function appRequired(surface, bakeryId) {
    if (S.env === 'app_webview') {
      // 구버전 앱 웹뷰(브리지 없음): 기존 동작 그대로 — 만들기 중엔 업데이트 안내, 상세는 빵집 화면으로.
      if (surface === 'create' || !bakeryId) { toast('앱을 업데이트하면 여기서 바로 좋아요할 수 있어요', 2600); return; }
      // 홈 TOP 20·상세: 빵집 화면에서 좋아요(기존 동작)
      openBakery(bakeryId);
      return;
    }
    // 12차(3): 일반 브라우저 — 스마트링크 go/wrapped 로 앱을 연다(앱이 없으면 스토어, then=store).
    // 상세·완성 뒤에는 보고 있던 그 결산(id)을, 만들기 도중(아직 id 없음)에는 만들기 화면(create=1)을 앱에서 연다.
    // PC 는 앱을 열 수 없으므로 안내만 한다.
    if (!isMobileUa()) { toast('휴대폰의 빵모닝 앱에서 좋아요할 수 있어요', 2600); return; }
    // 14차: 홈 TOP 20 에서 누르면 앱의 결산 홈(id·create 없이)으로.
    var id = surface === 'detail' && S.detail && S.detail.id ? S.detail.id : (surface !== 'home' && S.create && S.create.result ? S.create.result.id : null);
    var q = (id && /^[0-9A-Za-z]{10}$/.test(id) ? 'id=' + id + '&' : surface === 'home' ? '' : 'create=1&') + 'then=store&' + (utmKeep() || UTM_DEFAULT);
    goTo(GO_WRAPPED + '?' + q);
  }
  function putLikes(items) {
    return apiAuth('PUT', '/api/bbang-wrapped/likes', { body: { items: items } }).then(function (r) {
      if (r.ok) {
        var changed = (r.data.items || []).filter(function (x) { return x.result === 'liked' || x.result === 'unliked'; }).map(function (x) { return x.bakeryId; });
        if (changed.length) bridgeCall('likesChanged', { bakeryIds: changed }, 5000);
        return { ok: true, items: r.data.items || [] };
      }
      if (r.sessionLost) { toast('앱에서 다시 열어 주세요'); return { ok: false, handled: true }; }
      return { ok: false };
    });
  }

  // ── 공유(5.4·5.5) ───────────────────────────────────────────────
  function shareUrlOf(id) {
    if (S.create && S.create.result && S.create.result.id === id && S.create.result.shareUrl) return S.create.result.shareUrl;
    return SHARE_ORIGIN ? SHARE_ORIGIN + '/share/wrapped/' + id : PAGE_URL + '?id=' + id + '&from=share';
  }
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return legacyCopy(text); });
    return Promise.resolve(legacyCopy(text));
  }
  function legacyCopy(text) {
    var ta = h('textarea', { style: 'position:fixed;top:-1000px;opacity:0', readonly: true }); ta.value = text;
    document.body.appendChild(ta); ta.select();
    var ok = false; try { ok = document.execCommand('copy'); } catch (e) {}
    ta.remove(); return ok;
  }
  function shareLink(o) {
    var log = function (result, reason) { var p = { method: 'link', surface: o.surface, result: result }; if (reason) p.reason = reason; if (o.wrappedId) p.wrapped_id = o.wrappedId; track('wrapped_share', p); };
    if (S.bridge) {
      return bridgeCall('shareLink', { url: o.url, text: o.text }, 120000).then(function (r) {
        if (r && r.ok && r.result === 'cancel') return log('cancel');
        if (r && r.ok && r.result !== 'fail') return log('shared');
        // 10차(D5): 브리지 공유가 실패({ok:false}·result fail·시간 초과)하면 조용히 끝내지 않고 링크 복사로 대신한다.
        // GA: 복사되면 result:copied + reason:bridge_fallback(실패가 아닌 결과의 reason — 8차 bg_fallback 과 같은 방식), 복사도 안 되면 fail/unsupported.
        return copyFallback(o, function (result, reason) { log(result, reason || (result === 'copied' ? 'bridge_fallback' : null)); });
      });
    }
    return webShareLink(o, log);
  }
  function webShareLink(o, log) {
    if (navigator.share) {
      return navigator.share({ title: '2026 빵 결산', text: o.text, url: o.url }).then(function () { log('shared'); }, function (e) {
        if (e && e.name === 'AbortError') return log('cancel');
        return copyFallback(o, log);
      });
    }
    return copyFallback(o, log);
  }
  function copyFallback(o, log) {
    return copyText(o.url).then(function (ok) {
      if (ok) { toast('링크를 복사했어요'); log('copied'); }
      else { toast('링크를 복사하지 못했어요'); log('fail', 'unsupported'); }
    });
  }
  function blobToBase64(blob) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(String(fr.result).split(',')[1] || ''); };
      fr.onerror = reject;
      fr.readAsDataURL(blob);
    });
  }
  var sharing = false;
  function shareImage(o) {
    if (sharing) return;
    sharing = true;
    var btn = o.btn, label = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = '이미지 만드는 중…'; }
    var finish = function () { sharing = false; if (btn) { btn.disabled = false; btn.textContent = label; } };
    // 8차: 배경 사진을 못 읽어 기본 배경으로 대신 만든 경우, 실패가 아닌 결과에 reason:'bg_fallback' 을 붙여 구분한다.
    var bgFallback = false;
    var log = function (method, result, reason) { var p = { method: method, surface: o.surface, result: result, wrapped_id: o.card.id }; if (!reason && bgFallback) reason = 'bg_fallback'; if (reason) p.reason = reason; track('wrapped_share', p); };
    var fileName = 'bbang-wrapped-' + o.card.id + '.png';
    var text = '나의 2026 빵 결산';
    Receipt.toBlob(recOf(o.card)).then(function (blob) {
      bgFallback = !!blob.bgFallback;
      if (S.bridge) {
        return blobToBase64(blob).then(function (b64) {
          if (b64.length <= BRIDGE_MAX_B64) return b64;
          // 사진 배경 PNG 가 브리지 상한(3MB)을 넘으면 같은 그림을 고화질 JPEG 로 보낸다(앱 쪽 확인 요청 — 보고서 5절).
          fileName = fileName.replace(/\.png$/, '.jpg');
          return Receipt.toBlob(recOf(o.card), 'image/jpeg', 0.92).then(blobToBase64);
        }).then(function (b64) {
          if (b64.length > BRIDGE_MAX_B64) { toast('이미지를 만들지 못했어요'); return log('image', 'fail', 'canvas'); }
          return bridgeCall('shareImage', { base64Png: b64, fileName: fileName, text: text }, 300000).then(function (r) {
            if (r && r.ok && r.result === 'shared') return log('image', 'shared');
            if (r && r.ok && r.result === 'cancel') return log('image', 'cancel');
            // 공유 시트가 실패하면 갤러리 저장으로 한 번 더 시도한다.
            return bridgeCall('saveImage', { base64Png: b64, fileName: fileName }, 120000).then(function (s) {
              if (s && s.ok && s.result === 'saved') { toast('이미지를 저장했어요'); return log('save', 'saved'); }
              if (s && s.result === 'denied') { toast('사진 저장 권한을 허용해 주세요'); return log('save', 'fail', 'denied'); }
              toast('이미지를 공유하지 못했어요'); return log('image', 'fail', 'unsupported');
            });
          });
        });
      }
      var file = null;
      try { file = new File([blob], fileName, { type: 'image/png' }); } catch (e) {}
      if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
        return navigator.share({ files: [file], text: text }).then(function () { log('image', 'shared'); }, function (e) {
          if (e && e.name === 'AbortError') return log('image', 'cancel');
          return imageFallback(blob, fileName, log);
        });
      }
      return imageFallback(blob, fileName, log);
    }).catch(function () {
      toast('이미지를 만들지 못했어요');
      log('image', 'fail', 'canvas');
    }).then(finish, finish);
  }
  function imageFallback(blob, fileName, log) {
    var url = URL.createObjectURL(blob);
    if (S.env === 'app_webview') {
      // 구버전 앱 웹뷰: 다운로드가 없으므로 이미지를 띄우고 길게 눌러 저장하게 한다.
      openImgSheet(url);
      return log('image', 'fail', 'unsupported');
    }
    var a = h('a', { href: url, download: fileName, style: 'display:none' });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
    toast('이미지를 저장했어요');
    return log('save', 'saved');
  }
  function openImgSheet(url) {
    var sh = $('img-sheet');
    $('img-sheet-img').src = url;
    sh.hidden = false;
    $('img-sheet-close').focus();
  }
  $('img-sheet-close').addEventListener('click', function () {
    $('img-sheet').hidden = true;
    var im = $('img-sheet-img'); if (im.src.indexOf('blob:') === 0) URL.revokeObjectURL(im.src); im.removeAttribute('src');
  });

  // ── 만들기 ──────────────────────────────────────────────────────
  // 14차: 프로필·한줄 설명·테마 단계 삭제 — 빵집만 고르면 바로 만들고(1) 완성(5).
  function startCreate(entry) {
    if (!S.config.createEnabled) { toast('이벤트가 마감됐어요'); return; }
    S.create = newDraft();
    track('wrapped_create_start', { entry: entry });
    nav({ v: 'create', step: 1, cid: S.create.cid });
  }
  function newDraft() {
    return {
      cid: uuid(), // clientRequestId — 만들기 시작 때 1회 생성, 재시도에 재사용(E7)
      step: 1, q: '', results: null, resultsTitle: '', searchDown: false, popular: null, picked: [],
      submitting: false, result: null
    };
  }
  function renderCreate(state, fromPop) {
    if (!S.create || (state.cid && state.cid !== S.create.cid)) {
      // 새로고침·스마트링크(?create=1)로 들어온 경우
      if (!S.config.createEnabled) { nav({ v: 'home' }, true); toast('이벤트가 마감됐어요'); return; }
      if (fromPop && state.cid) { nav({ v: 'home' }, true); return; }
      S.create = newDraft();
      track('wrapped_create_start', { entry: state.entry || 'smartlink' });
      history.replaceState({ v: 'create', step: 1, cid: S.create.cid, depth: S.inAppNav }, '', urlFor({ v: 'create' }));
      state = { v: 'create', step: 1, cid: S.create.cid };
    }
    var d = S.create;
    if (d.result && state.step !== 5) { nav({ v: 'home' }, true); return; } // 완성 뒤 뒤로가기로 단계에 돌아오지 않는다
    var step = state.step === 5 && d.result ? 5 : 1;
    d.step = step;
    showView('create');
    drawCreate();
  }
  function goStep(step, replace) { nav({ v: 'create', step: step, cid: S.create.cid }, replace); }
  $('create-back').addEventListener('click', function () { leaveCreate(); });
  function leaveCreate() {
    // 홈은 history 맨 아래에 있을 수도(스마트링크 진입) 없을 수도 있다 → 항상 홈으로 교체 이동.
    S.inAppNav = 0;
    nav({ v: 'home' }, true);
  }
  $('create-next').addEventListener('click', function () {
    var d = S.create;
    if (!canNext()) return;
    track('wrapped_create_step', { step: 'pick', step_index: 1, bakery_count: d.picked.length });
    submit();
  });
  function canNext() {
    var d = S.create;
    return !d.submitting && d.step === 1 && d.picked.length > 0;
  }
  function syncNext() {
    var d = S.create, btn = $('create-next');
    btn.textContent = d.submitting ? '만드는 중…' : '완성하기';
    btn.disabled = !canNext();
    // 완성 화면은 하단 고정 영역에 공유 버튼 두 개(2차 수정 11번), '내 빵 결산 보기'는 이미지 아래로 옮긴다.
    btn.hidden = d.step === 5;
    $('create-share').hidden = d.step !== 5;
  }
  function drawCreate() {
    var d = S.create;
    if (d.drawnStep !== d.step) { d.drawnStep = d.step; clearToast(); window.scrollTo(0, 0); } // 단계가 바뀌면 이전 안내를 지우고 맨 위로
    // 12차(5): 완성 화면 제목은 '2026 빵 결산'이고 누르면 홈으로. 1~4단계 제목은 누를 수 없다(입력 중 실수로 나가지 않게).
    var tt = $('create-title'); tt.textContent = '';
    if (d.step === 5) tt.appendChild(h('button', { type: 'button', class: 'title-home', text: '2026 빵 결산', onclick: leaveCreate }));
    else tt.textContent = '나도 빵 결산하기';
    var body = $('create-body'); body.textContent = '';
    if (d.step === 1) drawPick(body);
    else drawDone(body);
    syncNext();
  }

  // 1단계 — 빵집 고르기
  var searchTimer = null, searchSeq = 0;
  function drawPick(body) {
    var d = S.create;
    body.appendChild(h('h2', { class: 'h-step', html: '올해 가장 맛있었던<br>빵집을 골라 주세요' }));
    body.appendChild(h('p', { class: 'p-step', text: '5곳까지 담을 수 있어요.' }));
    var input = h('input', { class: 'field', type: 'search', inputmode: 'search', enterkeyhint: 'search', autocomplete: 'off', placeholder: '빵집 이름·지역 검색', 'aria-label': '빵집 검색' });
    input.value = d.q;
    input.addEventListener('input', function () {
      d.q = input.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(runSearch, 300);
      if (customOn()) drawResults(); // 12차: '그대로 추가' 줄은 검색 결과를 기다리지 않고 바로 바뀐다
    });
    body.appendChild(h('label', { class: 'search' }, [h('span', { html: ICON.search }), input]));
    body.appendChild(h('div', { class: 'box', id: 'pick-results' }));
    body.appendChild(h('div', { class: 'mine-head' }, [h('h3', { text: '내 리스트' }), h('span', { id: 'pick-count' })]));
    body.appendChild(h('div', { class: 'mine', id: 'pick-mine' }));
    body.appendChild(h('div', { id: 'pick-nudge' }));
    drawResults(); drawMine();
    if (d.results === null) runSearch();
  }
  function runSearch() {
    var d = S.create, q = d.q.trim(), seq = ++searchSeq;
    if (glen(q) < 2) {
      // 빈 검색어(또는 1글자): 많이 담긴 빵집
      var show = function () { if (seq !== searchSeq) return; d.results = d.popular || []; d.resultsSource = 'popular'; d.resultsTitle = '많이 담긴 빵집'; d.searchDown = false; drawResults(); };
      if (d.popular) return show();
      return api('GET', '/api/bbang-wrapped/popular-bakeries?limit=10').then(function (r) {
        d.popular = r.ok && r.data && Array.isArray(r.data.items) ? r.data.items.map(function (b) { return { id: b.id, name: b.name, region: b.region || '', photo: b.photoUrl || null }; }) : [];
        show();
      });
    }
    // J절: 검색 경로에는 Authorization 을 보내지 않는다.
    return api('GET', '/api/bakeries/search?q=' + encodeURIComponent(q) + '&limit=10').then(function (r) {
      if (seq !== searchSeq) return;
      if (!r.ok) {
        // 503(searchV2Enabled OFF) 등: 안내 + 많이 담긴 빵집만
        d.searchDown = true;
        var after = function () { d.results = d.popular || []; d.resultsSource = 'popular'; d.resultsTitle = '많이 담긴 빵집'; drawResults(); };
        if (d.popular) return after();
        return api('GET', '/api/bbang-wrapped/popular-bakeries?limit=10').then(function (p) {
          d.popular = p.ok && p.data && Array.isArray(p.data.items) ? p.data.items.map(function (b) { return { id: b.id, name: b.name, region: b.region || '', photo: b.photoUrl || null }; }) : [];
          after();
        });
      }
      d.searchDown = false;
      d.results = (Array.isArray(r.data) ? r.data : []).map(fromSearch);
      d.resultsSource = 'search';
      d.resultsTitle = '검색 결과';
      drawResults();
    });
  }
  function fromSearch(b) {
    var m = b.mainmenu_1, photo = null;
    if (typeof m === 'string' && m.trim()) photo = m.trim();
    else if (Array.isArray(m) && m[0] && m[0].path) photo = String(m[0].path);
    else if (Array.isArray(b.photo) && b.photo[0] && b.photo[0].path) photo = String(b.photo[0].path);
    var a = b.address || {};
    return { id: String(b._id || b.id), name: b.name || '', region: [a.region1DepthName, a.region2DepthName].filter(Boolean).join(' '), photo: photo };
  }
  function thumb(photo, cls) {
    photo = Receipt.imgUrl(photo); // 8차
    if (!photo) return h('span', { class: 'ph' + (cls ? ' ' + cls : ''), 'aria-hidden': 'true' });
    var im = h('img', { src: photo, alt: '', loading: 'lazy' });
    im.onerror = function () { im.replaceWith(h('span', { class: 'ph', 'aria-hidden': 'true' })); };
    return im;
  }
  function drawResults() {
    var d = S.create, box = $('pick-results'); if (!box) return;
    box.textContent = '';
    if (d.searchDown) box.appendChild(h('div', { class: 'err-msg', style: 'margin:0 0 8px;color:#6B6E72', text: '검색을 잠시 쓸 수 없어요' }));
    box.appendChild(h('div', { class: 'box-title', text: d.results === null ? '많이 담긴 빵집' : d.resultsTitle }));
    if (d.results === null) { box.appendChild(h('div', { class: 'box-empty', text: '불러오는 중…' })); return; }
    if (!d.results.length) {
      var hasCustom = customOn() && d.q.trim();
      box.appendChild(h('div', { class: 'box-empty' + (hasCustom ? ' box-empty--short' : ''), text: d.resultsSource === 'search' ? (hasCustom ? '찾는 빵집이 없어요. 이름 그대로 담을 수 있어요.' : '찾는 빵집이 없어요. 다른 이름이나 지역으로 검색해 보세요.') : '검색해서 담아 주세요' }));
      customRow(box);
      return;
    }
    d.results.forEach(function (b) {
      var added = d.picked.some(function (p) { return p.id === b.id; });
      box.appendChild(h('div', { class: 'res' }, [
        thumb(b.photo),
        h('div', { class: 'res-text' }, [h('div', { class: 'res-name', text: b.name }), h('div', { class: 'res-region', text: b.region })]),
        h('button', { type: 'button', class: 'add', disabled: added, 'aria-label': b.name + (added ? ' 담김' : ' 담기'), onclick: function () { addBakery(b); } }, [h('span', { text: added ? '담김' : '담기' })])
      ]));
    });
    customRow(box);
  }
  // ── 12차(4): 직접 입력 — 서버 /config 에 limits.customNameMax 가 있을 때만 켠다(구서버면 지금과 똑같이) ──
  function customOn() { var m = S.config && S.config.limits && S.config.limits.customNameMax; return typeof m === 'number' && m > 0; }
  function customKey(name) { return String(name).normalize('NFC').toLowerCase(); }
  /** 직접 입력 이름 검사 — 서버와 같은 규칙(trim → 제어문자·<> 금지 → 1~customNameMax grapheme). 문제 없으면 null. */
  function customProblem(name) {
    if (!name) return '이름을 입력해 주세요';
    if (/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069<>]/.test(name)) return '이름에 쓸 수 없는 문자가 있어요';
    if (glen(name) > S.config.limits.customNameMax) return '빵집 이름은 ' + S.config.limits.customNameMax + '자까지 담을 수 있어요';
    return null;
  }
  function customRow(box) {
    var d = S.create, name = d.q.trim();
    if (!customOn() || !name) return;
    var added = d.picked.some(function (p) { return p.custom && customKey(p.name) === customKey(name); });
    var label = '\u2018' + name + '\u2019 그대로 추가';
    box.appendChild(h('div', { class: 'res res-custom' }, [
      h('span', { class: 'ph ph-custom', 'aria-hidden': 'true', html: ICON.pen }),
      h('div', { class: 'res-text' }, [h('div', { class: 'res-name', text: label }), h('div', { class: 'res-region', text: '찾는 빵집이 없으면 이름 그대로 담아요' })]),
      h('button', { type: 'button', class: 'add', disabled: added, 'aria-label': label + (added ? ' 담김' : ''), onclick: function () { addCustom(name); } }, [h('span', { text: added ? '담김' : '추가' })])
    ]));
  }
  function addCustom(raw) {
    var d = S.create, name = String(raw).trim();
    var bad = customProblem(name);
    if (bad) { toast(bad); return; }
    if (d.picked.some(function (p) { return p.custom && customKey(p.name) === customKey(name); })) { toast('이미 담은 이름이에요'); return; }
    if (d.picked.length >= S.config.limits.maxBakeries) { toast('빵집은 5곳까지 담을 수 있어요'); return; }
    d.picked.push({ id: null, custom: true, name: name, region: '직접 입력', photo: null, isLiked: false });
    track('wrapped_bakery_add', { source: 'custom', count_after: d.picked.length });
    drawResults(); drawMine(); syncNext();
  }
  function addBakery(b) {
    var d = S.create;
    if (d.picked.some(function (p) { return p.id === b.id; })) return;
    if (d.picked.length >= S.config.limits.maxBakeries) { toast('빵집은 5곳까지 담을 수 있어요'); return; }
    d.picked.push({ id: b.id, name: b.name, region: b.region, photo: b.photo, isLiked: false });
    track('wrapped_bakery_add', { source: d.resultsSource === 'search' ? 'search' : 'popular', count_after: d.picked.length });
    drawResults(); drawMine(); syncNext();
  }
  function drawMine() {
    var d = S.create, box = $('pick-mine'), n = d.picked.length;
    $('pick-count').textContent = n + '/5';
    box.textContent = '';
    if (!n) box.appendChild(h('div', { class: 'mine-empty', text: '아직 담은 빵집이 없어요.' }));
    d.picked.forEach(function (p, i) {
      var heartBtn;
      if (p.custom) heartBtn = h('span', { class: 'mini h', 'aria-hidden': 'true' }); // 직접 입력은 좋아요 대상이 아니다(자리만)
      else {
        heartBtn = h('button', { type: 'button', class: 'mini h', 'aria-label': p.name + ' 좋아요', 'aria-pressed': p.isLiked ? 'true' : 'false', html: ICON.heart(p.isLiked, 22) });
        heartBtn.addEventListener('click', function () { toggleLike(p, 'create', function () { drawMine(); }); });
      }
      box.appendChild(h('div', { class: 'pick' + (p.custom ? ' pick-custom' : '') }, [
        h('span', { class: 'pick-no', text: String(i + 1) }),
        p.custom ? h('span', { class: 'ph ph-custom', 'aria-hidden': 'true', html: ICON.pen }) : thumb(p.photo),
        h('div', { class: 'pick-text' }, [h('div', { class: 'pick-name', text: p.name }), h('div', { class: 'pick-region', text: p.region })]),
        heartBtn,
        h('button', { type: 'button', class: 'mini', 'aria-label': '위로 옮기기', disabled: i === 0, html: ICON.up, onclick: function () { move(i, -1); } }),
        h('button', { type: 'button', class: 'mini', 'aria-label': '아래로 옮기기', disabled: i === n - 1, html: ICON.down, onclick: function () { move(i, 1); } }),
        h('button', { type: 'button', class: 'mini', 'aria-label': '리스트에서 빼기', html: ICON.x, onclick: function () { d.picked.splice(i, 1); drawResults(); drawMine(); syncNext(); } })
      ]));
    });
    drawNudge();
  }
  function move(i, dir) {
    var a = S.create.picked, j = i + dir;
    if (j < 0 || j >= a.length) return;
    var t = a[i]; a[i] = a[j]; a[j] = t;
    drawMine();
  }
  function drawNudge() {
    var d = S.create, box = $('pick-nudge'); box.textContent = '';
    var real = d.picked.filter(function (p) { return !p.custom; });
    if (!real.length) return; // 12차: 직접 입력만 담았으면 좋아요할 빵집이 없다
    var noBridge = S.env !== 'app_bridge';
    var all = !noBridge && real.every(function (p) { return p.isLiked; });
    var btn = h('button', { type: 'button', class: all ? 'done' : '', disabled: all, text: all ? '좋아요 완료' : (noBridge ? '앱에서 좋아요하기' : '모두 좋아요 누르기') });
    btn.addEventListener('click', likeAll);
    box.appendChild(h('div', { class: 'nudge' }, [
      h('div', { class: 'nudge-title', text: all ? '담은 빵집을 모두 좋아요 했어요' : '최애 빵집들 좋아요 누르고 최신 소식 받기' }),
      h('div', { class: 'nudge-body', text: all ? '새 소식이 올라오면 알려드릴게요.' : '담은 빵집을 한 번에 좋아요 할 수 있어요.' }),
      btn
    ]));
  }
  function likeAll() {
    var d = S.create, real = d.picked.filter(function (p) { return !p.custom; }), n = real.length;
    var gate = likeGate('like_all', pendingAction('all', real.map(function (p) { return p.id; }), true, 'create'));
    if (gate) {
      track('wrapped_like_all_click', { count: n, result: gate });
      if (gate === 'app_required') appRequired('create');
      return;
    }
    likeAllRun(real);
  }
  function likeAllRun(targets) {
    var n = targets.length;
    putLikes(targets.map(function (p) { return { bakeryId: p.id, liked: true }; })).then(function (res) {
      if (!res.ok) {
        if (!res.handled) toast('잠시 후 다시 시도해 주세요');
        track('wrapped_like_all_click', { count: n, result: 'fail' });
        return;
      }
      var okN = 0;
      res.items.forEach(function (it) {
        targets.forEach(function (p) { if (p.id === it.bakeryId && it.result !== 'error' && it.result !== 'unavailable') { p.isLiked = !!it.isLiked; if (p.isLiked) okN++; } });
      });
      drawMine();
      toast(okN === n ? '빵집 ' + n + '곳을 좋아요 했어요' : '빵집 ' + okN + '곳을 좋아요 했어요. 나머지는 잠시 후 다시 시도해 주세요');
      track('wrapped_like_all_click', { count: n, result: okN > 0 ? 'liked' : 'fail' });
    });
  }

  // 완성(E절)
  function submit() {
    var d = S.create;
    if (d.submitting) return;
    d.submitting = true; syncNext();
    // 14차: 프로필·설명·테마 입력이 없다. 서버가 생략을 받기 전까지 구서버 호환 값(테마 t1·빈 설명·비회원 이름 '빵덕후')을 보낸다.
    var body = { clientRequestId: d.cid, bakeryIds: d.picked.filter(function (p) { return !p.custom; }).map(function (p) { return p.id; }), theme: COMPAT_THEME, description: '' };
    // 12차: 직접 입력이 있을 때만 entries(순서 = 영수증 번호, 서버는 entries 를 원본으로 본다). 없으면 지금처럼 bakeryIds 만.
    if (d.picked.some(function (p) { return p.custom; })) body.entries = d.picked.map(function (p) { return p.custom ? { name: p.name } : { bakeryId: p.id }; });
    var asMember = member();
    if (!asMember) body.displayName = COMPAT_NAME;
    apiAuth('POST', '/api/bbang-wrapped', { body: body, timeout: 20000 }).then(function (r) {
      d.submitting = false;
      if (r.ok) {
        d.result = r.data;
        var authorMember = r.data.card && r.data.card.author && r.data.card.author.type === 'member';
        track('wrapped_create_complete', {
          wrapped_id: r.data.id, bakery_count: d.picked.length,
          custom_count: d.picked.filter(function (p) { return p.custom; }).length,
          author: authorMember ? 'member' : 'guest'
        });
        if (typeof S.config.participantCount === 'number' && r.status === 201) { S.config.participantCount++; if (S.home.built) drawCount(); }
        goStep(5, true);
        return;
      }
      track('wrapped_create_fail', { reason: r.network ? 'network' : r.code });
      handleCreateError(r);
    });
  }
  function handleCreateError(r) {
    var d = S.create, code = r.code;
    if ((code === 'BLOCKED_WORD' || code === 'INVALID_INPUT') && r.field === 'entries') {
      // 12차: 직접 입력한 이름 문제 → 1단계로 돌아가 고치게 한다
      goStep(1); toast(code === 'BLOCKED_WORD' ? '담을 수 없는 이름이 있어요. 리스트를 다시 확인해 주세요' : '직접 입력한 이름을 다시 확인해 주세요', 2800); return;
    }
    // 14차: 이름·설명·사진 입력이 없으므로 그 필드 오류(구서버 호환 값이 거절된 경우 등)는 일반 안내로.
    if (code === 'INVALID_BAKERY') { d.results = null; d.popular = null; goStep(1); toast('담을 수 없는 빵집이 있어요. 리스트를 다시 확인해 주세요', 2800); return; }
    else if (code === 'USER_DAILY_LIMIT') toast('오늘은 더 만들 수 없어요', 2600);
    else if (code === 'BBANG_WRAPPED_DISABLED') { S.config.createEnabled = false; toast('이벤트가 마감됐어요', 2600); $('home-cta').hidden = true; $('home-closed').hidden = false; }
    else if (r.sessionLost) toast('앱에서 다시 열어 주세요', 2600);
    else toast('잠시 후 다시 시도해 주세요', 2400); // 503 NOT_READY·CAPACITY·429 RATE_LIMITED·413·500·네트워크
    syncNext();
  }

  // 5단계 — 완성
  function drawDone(body) {
    var d = S.create, c = d.result.card;
    body.appendChild(h('h2', { class: 'done-h', text: '2026 빵 결산 완성!' }));
    body.appendChild(h('p', { class: 'done-p', text: '공익을 위해 올해의 빵집을 널리 알려주세요!' }));
    // 완성 이미지는 좌우 여백 20만 남기고 꽉 차게(2차 수정 11번)
    body.appendChild(h('div', { class: 'preview done-img' }, [receiptBox(recOf(c, true), false)]));
    body.appendChild(h('button', { type: 'button', class: 'btn-soft done-more', id: 'done-view', text: '내 빵 결산 보기', onclick: function () { nav({ v: 'detail', id: d.result.id, from: 'created', source: 'created' }); } }));
    var img = $('done-image');
    img.onclick = function () { shareImage({ card: c, surface: 'complete', btn: img }); };
    $('done-link').onclick = function () { shareLink({ url: d.result.shareUrl || shareUrlOf(c.id), text: '나의 2026 빵 결산', surface: 'complete', wrappedId: c.id }); };
  }

  // 세션이 바뀌면(로그인 성공 등) 화면을 다시 그린다.
  // run: 로그인 복귀로 이어 갈 대기 동작(없으면 null). 담은 빵집·순서·입력값(S.create)은 메모리에 그대로 있고,
  // 회원이 되면 submit 이 member() 를 보고 토큰으로 만든다.
  function onSessionChanged(run) {
    if (S.view === 'create' && S.create && !S.create.result) {
      drawCreate();
      resumeLike(run);
    } else if (S.view === 'home' && S.home.built) {
      loadTop().then(function () { resumeLike(run); });
    } else if (S.view === 'detail' && S.detail) {
      renderDetail({ v: 'detail', id: S.detail.id, source: S.detail.source }, { after: function () { resumeLike(run); } });
    }
  }

  // ── 부팅 ────────────────────────────────────────────────────────
  function msgView(title, bodyText, btnText, onClick) {
    showView('msg');
    $('msg-title').textContent = title; $('msg-body').textContent = bodyText;
    var b = $('msg-btn'); b.textContent = btnText; b.onclick = onClick;
  }
  function boot() {
    initGa();
    var ready = MOCK ? loadScript('mock.js') : Promise.resolve();
    ready.then(function () {
      return Promise.all([api('GET', '/api/bbang-wrapped/config'), waitBridgeReady()]);
    }).then(function (res) {
      var cfg = res[0], info = res[1];
      if (!cfg.ok && cfg.status === 404) {
        // 구서버(이 기능 배포 전): 준비 중 화면(5.4)
        msgView('빵 결산을 준비하고 있어요', '조금만 기다려 주세요. 곧 열려요!', '다시 열기', function () { location.reload(); });
        return;
      }
      if (cfg.ok && cfg.data) {
        var c = cfg.data;
        S.config.createEnabled = c.createEnabled === true;
        if (c.limits) S.config.limits = Object.assign(S.config.limits, c.limits);
        if (c.defaultDescription) S.config.defaultDescription = c.defaultDescription;
        // 14차 가정: 참여자 수는 /config 의 participantCount(서버 확정 필드명은 다시 맞춘다). 없으면 섹션 숨김.
        if (typeof c.participantCount === 'number') S.config.participantCount = c.participantCount;
        // 임시(PM 지시 12-23): 서버에 participantCount 가 생기기 전까지 목업 숫자를 보여 준다. 서버 배포 뒤 이 줄을 지운다.
        else if (!MOCK && c.participantCount === undefined) S.config.participantCount = 1234;
      } // 그 밖의 실패(네트워크·500)는 마감으로 보고 조회만 연다.
      var go = function () {
        Receipt.loadFonts();
        var st = history.state && history.state.v ? history.state : stateFromUrl();
        S.inAppNav = st.depth || 0;
        if (st.v === 'create') {
          if (!S.config.createEnabled) { nav({ v: 'home' }, true); toast('이벤트가 마감됐어요'); return; }
          S.create = null;
          return renderCreate({ v: 'create', entry: 'smartlink' });
        }
        history.replaceState(Object.assign({}, st, { depth: S.inAppNav }), '', location.href);
        render(st);
      };
      bridgeDecided = true;
      if (!info && bridgeReadyInfo) info = bridgeReadyInfo; // 대기 종료 직후에 도착한 ready
      if (info && info.bridgeVersion === 1) {
        S.bridge = true; S.env = 'app_bridge';
        return refreshSession().then(go);
      }
      S.env = looksInApp() ? 'app_webview' : 'browser';
      go();
    }).catch(function () {
      msgView('페이지를 열지 못했어요', '잠시 후 다시 시도해 주세요.', '다시 열기', function () { location.reload(); });
    });
  }
  boot();
})();

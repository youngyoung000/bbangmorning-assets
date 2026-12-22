/*
 * 2026 빵 결산 — 영수증 그리기(캔버스 한 벌로 미리보기·저장 모두 처리)
 *
 * 좌표 기준: design-v2/Receipt.dc.html (cqw 단위, 1cqw = 폭의 1%). 저장 해상도 1080×1350(4:5).
 * 13차(12-22): 피그마 템플릿 3종 갱신 — design-v4/t1~t3.svg 의 수치를 절대 px(1080×1350, 글자는 기준선 y)로 옮겼다.
 * 미리보기는 같은 함수를 작은 캔버스에 축척만 바꿔 호출한다 → 미리보기와 저장물이 같은 모양.
 *
 * rec = { theme:'t1'|'t2'|'t3', nick, desc, bg: 배경 URL|null, items: ['빵집 이름', ...] }
 */
(function (root) {
  'use strict';

  var BASE_W = 1080, BASE_H = 1350;
  var CQ = BASE_W / 100; // 1cqw(px, 1080 기준)
  var ASSET = new URL('assets/', document.currentScript ? document.currentScript.src : location.href).href;
  var DEFAULT_DESC = '올해 내가 사랑한 빵집들';

  var FONTS = {
    pretR: { css: '"Pretendard"', weight: 400 },
    pretM: { css: '"Pretendard"', weight: 500 },
    pretSB: { css: '"Pretendard"', weight: 600 },
    chosungu: { css: '"ChosunGu"', weight: 400 },     // t1 제목(조선굴림체, 제목 글자만 서브셋)
    seoulcyber: { css: '"SeoulCyber"', weight: 400 }, // t2 제목(서울사이버대학체 5 Bold, 제목 글자만 서브셋)
    kubulim: { css: '"Kubulim"', weight: 400 },       // t3 제목(배달의민족 꾸불림체, 제목 글자만 서브셋)
    sinyar: { css: '"Sinyar"', weight: 400 },         // t2 리스트(신야르체 B)
    ownglyph: { css: '"Ownglyph"', weight: 400 }      // t3 리스트(온글잎 해솜체)
  };
  var FALLBACK = ', "Pretendard", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';

  // ── 템플릿 수치(13차, design-v4/t1~t3.svg 그대로 — 1080×1350 절대 px, y 는 글자 기준선) ──
  var CARD = { x: 235, y: 101, w: 610, h: 1149 };
  var FOOT = { text: '빵모닝 앱에서 2026 빵 결산하기', size: 24 };
  var T = {
    t1: {
      shade: 0.5,
      title: { text: '\u26052026 빵 결산\u2605', font: 'chosungu', size: 96, boxX: 172, boxY: 150, boxH: 125, padX: 28, base: 247.06, bg: '#FF4701' },
      desc: 350.031, nick: 385.031, ink: '#fff',
      // 리스트: Pretendard 64 흰색 + 검정 바깥 선 3, 자간 -0.1em, 이름 x 397, 기준선 528.25 + 115n.
      // 번호 'N.' 은 이름보다 74px 왼쪽(t1.png 실측). 블록(번호~가장 긴 이름)을 가로 가운데에 둔다(PM 요구), 최대 폭 920.
      list: { size: 64, sp: -0.1, base0: 528.25, step: 115, markerToName: 74, maxBlockW: 920, stroke: 3 },
      logoY: 1009, footBase: 1206.03
    },
    t2: {
      shade: 0.3,
      title: { text: '2026 빵 결산', font: 'seoulcyber', size: 80, sp: -0.08, x: 321.069, base: 252.867, gradY0: 186.667, gradY1: 255.556, stroke: 1.5 },
      desc: 310.031, nick: 345.031, ink: '#000',
      rows: { x: 324.5, y: 469.5, w: 432, h: 81, step: 101, numX: 348, nameX: 403, base0: 524.274, size: 52, padR: 23 },
      logoY: 993, footBase: 1190.03,
      stops: [[0, '#F4FE87'], [0.168269, '#F4FE87'], [0.240385, '#FFFEED'], [0.365385, '#F4FE87'], [0.581731, '#F4FE87'], [0.711538, '#FFFEED'], [0.875, '#F4FE87'], [1, '#F4FE87']],
      // 별 3개: 피그마 SVG path 그대로(채움 + 안쪽 2px 검정 선)
      stars: [
        { fill: '#B9ABFF', d: 'M333.195 287.019L341.025 313.015L365.817 324.081L343.512 339.561L340.649 366.559L319.035 350.13L292.473 355.75L301.419 330.116L287.866 306.591L315.009 307.178L333.195 287.019Z' },
        { fill: '#D9FB5F', d: 'M757.143 1001.28L767.196 1030.03L795.519 1041.2L771.291 1059.65L769.413 1090.04L744.385 1072.69L714.901 1080.3L723.662 1051.14L707.318 1025.45L737.76 1024.77L757.143 1001.28Z' },
        { fill: '#B6FEFE', d: 'M387.178 345.115L395.908 357.547L411.023 359.065L401.897 371.21L405.124 386.054L390.754 381.128L377.634 388.784L377.878 373.595L366.542 363.482L381.063 359.021L387.178 345.115Z' }
      ],
      border: 3
    },
    t3: {
      shade: 0.3,
      title: { text: '2026 빵 결산', font: 'kubulim', size: 80, sp: -0.04, x: 337.089, base: 236.4 },
      desc: 310.031, nick: 345.031, ink: '#000',
      list: { size: 60, numX: 350, nameX: 438, base0: 526, step: 103, nameMaxX: 770 },
      // 종이(paper.jpg): 피그마 'image 41' 상자(159,100 761×1150, 카드 밖은 잘림)
      paper: { x: 159, y: 100, w: 761, h: 1150 },
      // 빨간 선(swirl.png = 피그마 마스크 결과를 잘라 둔 그림 203×88): 마스크 상자 x 438, y 369 / 979
      swirls: [369, 979], swirlX: 438,
      logoY: 993, footBase: 1190.03
    }
  };

  // ── 글꼴 ──────────────────────────────────────────────────────────
  var fontsReady = null;
  function loadFonts() {
    if (fontsReady) return fontsReady;
    if (!document.fonts || !document.fonts.load) return (fontsReady = Promise.resolve());
    var sample = '2026 빵 결산 가나다 abc @1.';
    var jobs = Object.keys(FONTS).map(function (k) {
      var f = FONTS[k];
      return document.fonts.load(f.weight + ' 40px ' + f.css, sample).catch(function () { return []; });
    });
    fontsReady = Promise.all(jobs).then(function () {});
    return fontsReady;
  }
  function font(key, sizeCq) {
    var f = FONTS[key];
    return f.weight + ' ' + (sizeCq * CQ).toFixed(2) + 'px ' + f.css + FALLBACK;
  }

  // ── 이미지 ────────────────────────────────────────────────────────
  // 같은 URL은 한 번만 받는다. cors:true 인 이미지만 저장(toBlob)에 쓸 수 있다.
  var imgCache = {};
  function loadImg(url, cors) {
    var key = (cors ? 'c|' : 'n|') + url;
    if (imgCache[key]) return imgCache[key];
    imgCache[key] = new Promise(function (resolve) {
      var im = new Image();
      if (cors) im.crossOrigin = 'anonymous';
      im.decoding = 'async';
      im.onload = function () { resolve(im); };
      im.onerror = function () { delete imgCache[key]; resolve(null); }; // 실패는 기억하지 않는다(다음에 다시 시도)
      im.src = url;
    });
    return imgCache[key];
  }
  /**
   * CORS 로 사진을 받아 캔버스를 오염시키지 않는 Image 로 만든다(9차, 서버 사진 프록시용).
   * fetch 로 받아 상태 코드를 보고, 503(BBANG_WRAPPED_CAPACITY)이면 Retry-After(없으면 2초, 1~5초)만큼 기다려 한 번 다시 받는다.
   * 404·429·그 밖의 실패·네트워크 오류는 null. 성공만 기억한다.
   */
  var corsCache = {};
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function fetchCors(url, retried) {
    var f = root.__wrappedImgFetch || function (u, o) { return fetch(u, o); }; // 목 서버가 프록시 응답을 흉내 낼 때만 바꾼다
    return f(url, { mode: 'cors', credentials: 'omit' }).then(function (res) {
      if (res.status === 503 && !retried) {
        var ra = parseFloat(res.headers.get('Retry-After'));
        return sleep(Math.min(5, Math.max(1, isFinite(ra) ? ra : 2)) * 1000).then(function () { return fetchCors(url, true); });
      }
      if (!res.ok) return null;
      return res.blob().then(function (bl) {
        var obj = URL.createObjectURL(bl);
        return new Promise(function (resolve) {
          var im = new Image();
          im.onload = function () { resolve(im); };
          im.onerror = function () { URL.revokeObjectURL(obj); resolve(null); };
          im.src = obj;
        });
      });
    }, function () { return null; });
  }
  function loadCors(url) {
    if (corsCache[url]) return corsCache[url];
    var p = corsCache[url] = fetchCors(url, false).then(function (im) { if (!im) delete corsCache[url]; return im; });
    return p;
  }
  /**
   * 이미지로 쓸 주소인지 확인(8차). 절대 http(s) URL(과 업로드 직후 미리보기용 data:image)만 통과,
   * 그 밖의 값(레거시 데이터 '소금빵' 같은 문자열, 상대 경로, 빈 값)은 null = 사진 없음.
   */
  function imgUrl(u) {
    if (typeof u !== 'string') return null;
    u = u.trim();
    if (/^data:image\//i.test(u)) return u;
    if (!/^https?:\/\/[^\s]+$/i.test(u)) return null;
    try { new URL(u); return u; } catch (e) { return null; }
  }
  /**
   * 배경 사진(9차 — 서버 사진 프록시).
   * rec.bg      화면 표시용 주소. 보통 원본(backgroundUrl, CORS 없음) → crossOrigin 없이 받아 화면 캔버스에만 그린다.
   * rec.bgCors  true 면 rec.bg 가 프록시 주소(만들기 미리보기·완성 화면) → CORS 로 받는다(보이는 것 = 저장물).
   * rec.exportBg 저장·공유용 주소(backgroundExportUrl, CORS 허용 프록시). 키가 없으면 rec.bg 를 CORS 로 시도.
   * 못 받으면 기본 배경. 사진이 있어야 하는데(표시·저장 주소 중 하나라도 유효) 못 그렸으면 fallback:true(GA bg_fallback).
   */
  function dfltBg(fb) { return loadImg(ASSET + 'bg-default.jpg', true).then(function (d) { return { im: d, cors: true, fallback: fb }; }); }
  function loadBgDisplay(rec) {
    var url = imgUrl(rec.bg);
    if (!url) return dfltBg(false);
    return (rec.bgCors ? loadCors(url) : loadImg(url, false)).then(function (im) {
      return im ? { im: im, cors: !!rec.bgCors, fallback: false } : dfltBg(true);
    });
  }
  function loadBgExport(rec) {
    var url = imgUrl('exportBg' in rec ? rec.exportBg : rec.bg);
    var hadPhoto = !!(url || imgUrl(rec.bg));
    if (!url) return dfltBg(hadPhoto);
    return loadCors(url).then(function (im) { return im ? { im: im, cors: true, fallback: false } : dfltBg(true); });
  }
  var STICKERS = ['swirl.png', 'paper.jpg', 'logo-box.png'];
  var stickersReady = null;
  function loadStickers() {
    if (stickersReady) return stickersReady;
    stickersReady = Promise.all(STICKERS.map(function (n) { return loadImg(ASSET + n, true); })).then(function (list) {
      var out = {};
      STICKERS.forEach(function (n, i) { out[n.split('.')[0]] = list[i]; });
      return out;
    });
    return stickersReady;
  }

  // ── 그리기 보조 ──────────────────────────────────────────────────
  function cover(ctx, im, x, y, w, h) {
    if (!im) return;
    var iw = im.naturalWidth || im.width, ih = im.naturalHeight || im.height;
    var s = Math.max(w / iw, h / ih);
    var sw = w / s, sh = h / s;
    ctx.drawImage(im, (iw - sw) / 2, (ih - sh) / 2, sw, sh, x, y, w, h);
  }
  function graphemes(s) {
    if (root.Intl && Intl.Segmenter) {
      var seg = new Intl.Segmenter('ko', { granularity: 'grapheme' });
      return Array.from(seg.segment(s), function (x) { return x.segment; });
    }
    return Array.from(s);
  }
  /** 폭을 넘으면 글자 단위로 줄이고 '…'를 붙인다(CSS text-overflow: ellipsis 와 같은 동작). */
  function fit(ctx, text, maxW) {
    if (ctx.measureText(text).width <= maxW) return text;
    var g = graphemes(text);
    var lo = 0, hi = g.length;
    while (lo < hi) {
      var mid = (lo + hi + 1) >> 1;
      if (ctx.measureText(g.slice(0, mid).join('') + '…').width <= maxW) lo = mid; else hi = mid - 1;
    }
    return g.slice(0, lo).join('') + '…';
  }
  // ── 자간(letter-spacing) — 캔버스 letterSpacing 은 브라우저마다 지원이 달라 글자 단위로 직접 놓는다 ──
  function spacedWidth(ctx, text, sp) {
    var g = graphemes(text), w = 0;
    for (var i = 0; i < g.length; i++) w += ctx.measureText(g[i]).width + (i < g.length - 1 ? sp : 0);
    return w;
  }
  function fitSpaced(ctx, text, maxW, sp) {
    if (spacedWidth(ctx, text, sp) <= maxW) return text;
    var g = graphemes(text), lo = 0, hi = g.length;
    while (lo < hi) {
      var mid = (lo + hi + 1) >> 1;
      if (spacedWidth(ctx, g.slice(0, mid).join('') + '…', sp) <= maxW) lo = mid; else hi = mid - 1;
    }
    return g.slice(0, lo).join('') + '…';
  }
  /** 왼쪽 x 에서 시작해 글자마다 sp 만큼 띄워 그린다. mode: 'fill' | 'stroke' */
  function drawSpaced(ctx, text, x, y, sp, mode) {
    var g = graphemes(text);
    ctx.textAlign = 'left';
    for (var i = 0; i < g.length; i++) {
      if (mode === 'stroke') ctx.strokeText(g[i], x, y); else ctx.fillText(g[i], x, y);
      x += ctx.measureText(g[i]).width + sp;
    }
  }

  /**
   * 기준선 y 에 글자를 놓는다(피그마 SVG 의 tspan x/y 와 같은 기준).
   * o: { font, size(px), x, y, align:'left'|'center', color, sp(em 단위 자간), maxW, stroke, strokeW(바깥으로 보이는 두께) }
   * 자간이 있으면 글자 단위로 놓는다. 선(stroke)은 먼저 두 배 두께로 긋고 채움을 얹어 바깥쪽만 보이게 한다(피그마 바깥 선).
   */
  function textAt(ctx, text, o) {
    ctx.font = font(o.font, o.size / CQ);
    ctx.textBaseline = 'alphabetic';
    var sp = (o.sp || 0) * o.size;
    var t = o.maxW ? (sp ? fitSpaced(ctx, text, o.maxW, sp) : fit(ctx, text, o.maxW)) : text;
    var w = spacedWidth(ctx, t, sp);
    var x = o.align === 'center' ? o.x - w / 2 : o.x;
    if (o.stroke) {
      ctx.strokeStyle = o.stroke; ctx.lineWidth = (o.strokeW || 1) * 2; ctx.lineJoin = 'round';
      drawSpaced(ctx, t, x, o.y, sp, 'stroke');
    }
    ctx.fillStyle = o.color || '#000';
    drawSpaced(ctx, t, x, o.y, sp, 'fill');
    return w;
  }
  function descNick(ctx, rec, th) {
    textAt(ctx, rec.desc || DEFAULT_DESC, { font: 'pretM', size: 24, x: BASE_W / 2, y: th.desc, align: 'center', color: th.ink, maxW: 560 });
    textAt(ctx, '@' + (rec.nick || ''), { font: 'pretM', size: 24, x: BASE_W / 2, y: th.nick, align: 'center', color: th.ink, maxW: 560 });
  }
  function footer(ctx, S, th) {
    var L = S['logo-box'];
    if (L) ctx.drawImage(L, 350, th.logoY, 380, 380 * (L.naturalHeight / L.naturalWidth));
    textAt(ctx, FOOT.text, { font: 'pretSB', size: FOOT.size, x: BASE_W / 2, y: th.footBase, align: 'center', color: th.ink });
  }

  // ── t1 '심플이즈더베스트' — 카드 없음 ──
  function paintT1(ctx, rec, S, th) {
    var ti = th.title;
    ctx.font = font(ti.font, ti.size / CQ);
    var tw = ctx.measureText(ti.text).width, boxW = Math.round(tw + ti.padX * 2);
    ctx.fillStyle = ti.bg;
    ctx.fillRect(Math.round((BASE_W - boxW) / 2), ti.boxY, boxW, ti.boxH);
    textAt(ctx, ti.text, { font: ti.font, size: ti.size, x: BASE_W / 2, y: ti.base, align: 'center', color: '#fff' });
    descNick(ctx, rec, th);
    // 리스트: 번호+이름 블록 전체(가장 긴 줄의 실제 폭)를 가로 가운데에. 줄끼리는 왼쪽 정렬(번호 열 맞춤).
    var L = th.list, sp = L.sp * L.size;
    ctx.font = font('pretR', L.size / CQ);
    var items = (rec.items || []).slice(0, 5);
    var names = items.map(function (n) { return fitSpaced(ctx, n, L.maxBlockW - L.markerToName, sp); });
    var widest = names.reduce(function (m, n) { return Math.max(m, spacedWidth(ctx, n, sp)); }, 0);
    var markerX = (BASE_W - (L.markerToName + widest)) / 2, nameX = markerX + L.markerToName;
    names.forEach(function (n, i) {
      var y = L.base0 + i * L.step, o = { font: 'pretR', size: L.size, sp: L.sp, y: y, color: '#fff', stroke: '#000', strokeW: L.stroke };
      textAt(ctx, (i + 1) + '.', Object.assign({ x: markerX }, o));
      textAt(ctx, n, Object.assign({ x: nameX }, o));
    });
    footer(ctx, S, th);
  }

  // ── t2 '힙생힙사' ──
  function paintT2(ctx, rec, S, th) {
    var g = ctx.createLinearGradient(0, CARD.y, 0, CARD.y + CARD.h);
    th.stops.forEach(function (st) { g.addColorStop(st[0], st[1]); });
    ctx.fillStyle = g; ctx.fillRect(CARD.x, CARD.y, CARD.w, CARD.h);
    footer(ctx, S, th);
    descNick(ctx, rec, th);
    // 리스트 줄: 흰 채움 + 1px 검정 테두리, 번호·이름은 신야르체 B 52
    var R = th.rows;
    (rec.items || []).slice(0, 5).forEach(function (name, i) {
      var y = R.y + i * R.step;
      ctx.fillStyle = '#fff'; ctx.fillRect(R.x, y, R.w, R.h);
      ctx.strokeStyle = '#000'; ctx.lineWidth = 1; ctx.strokeRect(R.x, y, R.w, R.h);
      var base = R.base0 + i * R.step;
      textAt(ctx, String(i + 1), { font: 'sinyar', size: R.size, x: R.numX, y: base });
      textAt(ctx, name, { font: 'sinyar', size: R.size, x: R.nameX, y: base, maxW: R.x + R.w - R.padR - R.nameX });
    });
    // 제목: 자간 -0.08em, 세로 그라데이션(흰색→#B6FFFF), 검정 선 1.5(피그마 SVG 는 채움 위에 가운데 선)
    var ti = th.title, tg = ctx.createLinearGradient(0, ti.gradY0, 0, ti.gradY1);
    tg.addColorStop(0, '#ffffff'); tg.addColorStop(1, '#B6FFFF');
    ctx.font = font(ti.font, ti.size / CQ);
    var sp = ti.sp * ti.size;
    ctx.fillStyle = tg; drawSpaced(ctx, ti.text, ti.x, ti.base, sp, 'fill');
    ctx.strokeStyle = '#000'; ctx.lineWidth = ti.stroke; ctx.lineJoin = 'round';
    drawSpaced(ctx, ti.text, ti.x, ti.base, sp, 'stroke');
    // 별: 채움 + 안쪽 검정 선(피그마 2px 선을 도형 안쪽으로 마스크 → 보이는 두께 1px)
    if (root.Path2D) th.stars.forEach(function (st) {
      var p = new Path2D(st.d);
      ctx.fillStyle = st.fill; ctx.fill(p);
      ctx.save(); ctx.clip(p); ctx.strokeStyle = '#000'; ctx.lineWidth = 2; ctx.stroke(p); ctx.restore();
    });
    // 카드 테두리 3px(안쪽)
    ctx.strokeStyle = '#000'; ctx.lineWidth = th.border;
    ctx.strokeRect(CARD.x + th.border / 2, CARD.y + th.border / 2, CARD.w - th.border, CARD.h - th.border);
  }

  // ── t3 '꾸안꾸' ──
  function paintT3(ctx, rec, S, th) {
    ctx.fillStyle = '#fff'; ctx.fillRect(CARD.x, CARD.y, CARD.w, CARD.h);
    var P = th.paper;
    cover(ctx, S.paper, P.x, P.y, P.w, P.h);
    if (S.swirl) th.swirls.forEach(function (y) { ctx.drawImage(S.swirl, th.swirlX, y, S.swirl.naturalWidth, S.swirl.naturalHeight); });
    footer(ctx, S, th);
    descNick(ctx, rec, th);
    var ti = th.title;
    textAt(ctx, ti.text, { font: ti.font, size: ti.size, sp: ti.sp, x: ti.x, y: ti.base });
    var L = th.list;
    (rec.items || []).slice(0, 5).forEach(function (name, i) {
      var y = L.base0 + i * L.step;
      textAt(ctx, (i + 1) + '.', { font: 'ownglyph', size: L.size, x: L.numX, y: y });
      textAt(ctx, name, { font: 'ownglyph', size: L.size, x: L.nameX, y: y, maxW: L.nameMaxX - L.nameX });
    });
  }

  // ── 본체 ──────────────────────────────────────────────────────────
  /**
   * 1080×1350 좌표계에 그린다. ctx 는 호출부가 원하는 축척으로 scale 해 둔 상태.
   * 배경 사진을 못 읽으면 기본 배경으로 대신 그린다(prepare → loadBg, 8차).
   */
  function paint(ctx, rec, assets, bg) {
    var key = T[rec.theme] ? rec.theme : 't1'; // 모르는 테마는 t1
    var th = T[key];
    // 글자 굵기(6차): 맥 크롬의 글꼴 스무딩 팽창을 없애 피그마와 같은 굵기로(사파리·iOS 웹뷰는 원래 팽창 없음).
    if ('textRendering' in ctx) ctx.textRendering = 'geometricPrecision';
    ctx.fillStyle = '#3a2a22';
    ctx.fillRect(0, 0, BASE_W, BASE_H);
    cover(ctx, bg, 0, 0, BASE_W, BASE_H);
    ctx.fillStyle = 'rgba(16,16,16,' + th.shade + ')';
    ctx.fillRect(0, 0, BASE_W, BASE_H);
    ctx.save();
    if (key !== 't1') { ctx.beginPath(); ctx.rect(CARD.x, CARD.y, CARD.w, CARD.h); ctx.clip(); }
    if (key === 't1') paintT1(ctx, rec, assets, th);
    else if (key === 't2') paintT2(ctx, rec, assets, th);
    else paintT3(ctx, rec, assets, th);
    ctx.restore();
  }

  // forExport: 저장·공유용(항상 CORS 이미지만 → 별도 캔버스가 오염되지 않음). 아니면 화면 표시용.
  function prepare(rec, forExport) {
    return Promise.all([loadFonts(), loadStickers(), forExport ? loadBgExport(rec) : loadBgDisplay(rec)]).then(function (r) {
      return { assets: r[1], bg: r[2] };
    });
  }

  /** 화면 미리보기: canvas 의 표시 폭에 맞춰(기기 배율 반영) 그린다. */
  function drawInto(canvas, rec) {
    var cssW = canvas.clientWidth || canvas.parentNode && canvas.parentNode.clientWidth || 300;
    var dpr = Math.min(root.devicePixelRatio || 1, 3);
    var w = Math.min(BASE_W, Math.round(cssW * dpr));
    var h = Math.round(w * BASE_H / BASE_W);
    var token = (canvas.__rcToken = (canvas.__rcToken || 0) + 1);
    return prepare(rec, false).then(function (p) {
      if (canvas.__rcToken !== token) return;
      canvas.width = w; canvas.height = h;
      var ctx = canvas.getContext('2d');
      ctx.setTransform(w / BASE_W, 0, 0, h / BASE_H, 0, 0);
      ctx.imageSmoothingQuality = 'high';
      paint(ctx, rec, p.assets, p.bg.im);
      canvas.setAttribute('data-ready', '1');
    });
  }

  /**
   * 저장용 1080×1350 PNG Blob. 화면 캔버스와 별개의 새 캔버스에 CORS 이미지로만 다시 그린다(화면 캔버스는 오염될 수 있음).
   * 배경을 못 받으면 기본 배경으로 그리고 blob.bgFallback=true. 캔버스 자체 실패만 Error('canvas').
   */
  function toBlob(rec, type, quality) {
    return prepare(rec, true).then(function (p) {
      if (!p.bg.im) throw new Error('canvas');
      var cv = document.createElement('canvas');
      cv.width = BASE_W; cv.height = BASE_H;
      var ctx = cv.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      paint(ctx, rec, p.assets, p.bg.im);
      return new Promise(function (resolve, reject) {
        try {
          cv.toBlob(function (b) { if (!b) return reject(new Error('canvas')); b.bgFallback = !!p.bg.fallback; resolve(b); }, type || 'image/png', quality);
        } catch (e) { reject(new Error('canvas')); }
      });
    });
  }

  root.Receipt = {
    imgUrl: imgUrl,
    W: BASE_W, H: BASE_H, DEFAULT_DESC: DEFAULT_DESC,
    loadFonts: loadFonts, drawInto: drawInto, toBlob: toBlob, graphemes: graphemes, paint: paint, prepare: prepare
  };
})(window);

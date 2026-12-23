/*
 * 2026 빵 결산 — 결산 이미지 그리기(캔버스 한 벌로 미리보기·저장 모두 처리)
 *
 * 14차(12-22): 템플릿을 인스타그램 스토리 한 장(1080×1920, design-v5/story-1line·story-2line.svg)으로 통일.
 * 옛 테마(t1~t3)로 만든 결산도 모두 이 템플릿으로 그린다(theme 값은 보지 않는다).
 * 좌표는 1080×1920 절대 px, 글자 y 는 SVG tspan 과 같은 기준선. 미리보기는 같은 함수를 축척만 바꿔 호출한다.
 *
 * rec = { bg: 배경 URL|null, bgCors, exportBg, items: [{ name, instagram: '@handle'|null } | '빵집 이름', ...] }
 */
(function (root) {
  'use strict';

  var BASE_W = 1080, BASE_H = 1920;
  var CQ = BASE_W / 100; // 1cqw(px, 1080 기준)
  var ASSET = new URL('assets/', document.currentScript ? document.currentScript.src : location.href).href;
  var DEFAULT_DESC = '올해 내가 사랑한 빵집들';

  var FONTS = {
    pretM: { css: '"Pretendard"', weight: 500 },
    seoulcyber: { css: '"SeoulCyber"', weight: 400 }, // 제목(서울사이버대학체 5 Bold, 제목 글자만 서브셋)
    nix: { css: '"Nixgon"', weight: 400 }              // 리스트(닉스곤체 2.0 M — 임의 글자라 KS 완성형 2,350자 묶음 + 기호 묶음, app.css 참고)
  };
  var FALLBACK = ', "Pretendard", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';

  // ── 템플릿 수치(design-v5/story-*.svg 그대로) ──
  var CARD = { x: 129.352, y: 187, w: 821.297, h: 1547, border: 4.03916,
    stops: [[0, '#F4FE87'], [0.206731, '#F4FE87'], [0.293269, '#FFFEED'], [0.394231, '#F4FE87'], [0.677885, '#F4FE87'], [0.778846, '#FFFEED'], [0.903846, '#F4FE87'], [1, '#F4FE87']] };
  var TITLE = { text: '2026 빵 결산', size: 107.711, sp: -0.08, x: 245.375, base: 391.46, gradY0: 302.337, gradY1: 395.072, stroke: 2.01958 };
  var SUB = { size: 32.3133, text: DEFAULT_DESC, base: 468.568, starBase: 474.486, stars: '********', starL: 245.131, starR: 707.131 };
  var FOOT = { text: '빵모닝 앱에서 2026 빵 결산하기', base: 1502.49, starBase: 1508.4, stars: '*****', starL: 245, starR: 755.163 };
  var BARCODE = { x: 213, y: 1284, w: 654, h: 218 };
  var LOGO = { x: 284.186, y: 1440, w: 511.852, h: 362.02 };
  // 리스트: 이름 닉스곤 58 · 점선(2px, 50%) · 인스타그램 핸들 닉스곤 36(50%) 오른쪽 끝 835.
  // 15차(PM 12-23): 글자를 조금 줄임 — 이름 64→58(하한 48→44), 핸들 40→36(하한 30→28). 줄 간격·둘째 줄·점선 위치·글자 높이도
  // 같은 비율(이름 58/64, 핸들 36/40)로 줄여 디자인과 같은 비례를 유지한다. 세로 가운데 기준(507~1279)은 그대로.
  // 한 줄에 안 들어가면 둘째 줄(점선 + 오른쪽 핸들). 블록은 제목 영역 아래(482)와 바코드 막대 위(1314) 사이 세로 가운데.
  var NK = 58 / 64, HK = 36 / 40;
  var LIST = {
    x0: 245, x1: 835, nameSize: 58, nameMin: 44, handleSize: 36, handleMin: 28,
    step: 112,                    // 줄 간격(14차 123 × 58/64 ≈ 111.5)
    line2: 66,                    // 둘째 줄(핸들) 기준선 = 이름 기준선 + 66 (14차 72.9 × 36/40)
    dotDy: -24.44 * NK,           // 점선 y = 이름 기준선 − 22.1 (이름 글자 가운데 높이)
    dot2Dy: 66 - 15.34 * HK,      // 둘째 줄 점선 y = 둘째 줄 기준선 − 13.8 (핸들 글자 가운데 높이)
    handleDy: -9.1 * NK,          // 한 줄 핸들 기준선 = 이름 기준선 − 8.2
    gapName: 13,                  // 이름 끝 → 점선 시작
    gapHandle: 9,                 // 점선 끝 → 핸들 시작
    minDots: 36,                  // 이름과 핸들 사이 점선 최소 길이(이보다 짧으면 둘째 줄로)
    cap: 47, desc: 9, handleDesc: 8, // 블록 높이 계산용 글자 위·아래(닉스곤 M 실측 × 비율)
    areaTop: 507, areaBottom: 1279, squeezePad: 32    // 리스트가 들어갈 세로 범위(제목 줄 482 + 25, 바코드 막대 1314 − 35)
  };

  // ── 글꼴 ──────────────────────────────────────────────────────────
  var fontsReady = null;
  function loadFonts() {
    if (fontsReady) return fontsReady;
    if (!document.fonts || !document.fonts.load) return (fontsReady = Promise.resolve());
    var sample = '2026 빵 결산 올해 내가 사랑한 빵집들 빵모닝 앱에서 하기 *@abc.';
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
  var STICKERS = ['logo-box.png', 'barcode.png'];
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
    return g.slice(0, lo).join('').replace(/\s+$/, '') + '…'; // "베이커리 …" 처럼 공백 뒤 말줄임이 되지 않게
  }
  // ── 자간(letter-spacing) — 캔버스 letterSpacing 은 브라우저마다 지원이 달라 글자 단위로 직접 놓는다 ──
  /** 왼쪽 x 에서 시작해 글자마다 sp 만큼 띄워 그린다. mode: 'fill' | 'stroke' */
  function drawSpaced(ctx, text, x, y, sp, mode) {
    var g = graphemes(text);
    ctx.textAlign = 'left';
    for (var i = 0; i < g.length; i++) {
      if (mode === 'stroke') ctx.strokeText(g[i], x, y); else ctx.fillText(g[i], x, y);
      x += ctx.measureText(g[i]).width + sp;
    }
  }

  function setFont(ctx, key, px) { ctx.font = font(key, px / CQ); ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left'; }

  /** 인스타그램 핸들 정리: 'abc'·'@abc' → '@abc'. 형식(영문·숫자·._ 1~30자)이 아니면 null(점선만). */
  function handleOf(v) {
    if (typeof v !== 'string') return null;
    var t = v.trim().replace(/^@/, '');
    return /^[A-Za-z0-9._]{1,30}$/.test(t) ? '@' + t : null;
  }
  function itemsOf(rec) {
    return (rec.items || []).slice(0, 5).map(function (it) {
      if (typeof it === 'string') return { name: it, instagram: null };
      return { name: String((it && it.name) || ''), instagram: handleOf(it && it.instagram) };
    });
  }

  /**
   * 리스트 배치 계산(그리기와 검사가 같은 값을 쓴다). 반환 { rows:[{ name, handle, two, base, nameW, dots:[[x0,x1,y],...], handleX, handleBase }], top, bottom, step }
   * 한 줄: 이름 ··· @핸들(오른쪽 끝). 핸들이 없으면 이름 ··· (오른쪽 끝까지).
   * 두 줄: 이름이 길어 '이름 + 점선 최소 + 핸들'이 590 폭에 안 들어가면 첫 줄은 이름 ··· 끝까지, 둘째 줄은 ··· @핸들.
   * 이름·핸들이 혼자서도 폭을 넘으면 말줄임(…).
   */
  function layout(ctx, rec) {
    var L = LIST, W = L.x1 - L.x0, items = itemsOf(rec);
    var rows = items.map(function (it) {
      // 긴 이름(지점명 등)은 먼저 글자 크기를 줄여(58 → 최소 44) 맞추고, 그래도 넘칠 때만 말줄임
      var nMax = W - L.gapName - L.minDots, ns = L.nameSize;
      setFont(ctx, 'nix', ns);
      var nw0 = ctx.measureText(it.name).width;
      if (nw0 > nMax) { ns = Math.max(L.nameMin, Math.floor(ns * nMax / nw0 * 10) / 10); setFont(ctx, 'nix', ns); }
      var name = fit(ctx, it.name, nMax);
      var nameW = ctx.measureText(name).width;
      var r = { name: name, handle: null, two: false, nameW: nameW, nameSize: ns };
      if (it.instagram) {
        // 핸들은 잘리면 쓸모가 없으므로 먼저 글자 크기를 줄여(36 → 최소 28) 맞추고, 그래도 넘칠 때만 말줄임
        var hMax = W - L.minDots - L.gapHandle, hs = L.handleSize;
        setFont(ctx, 'nix', hs);
        var hw0 = ctx.measureText(it.instagram).width;
        if (hw0 > hMax) { hs = Math.max(L.handleMin, Math.floor(hs * hMax / hw0 * 10) / 10); setFont(ctx, 'nix', hs); }
        var hd = fit(ctx, it.instagram, hMax);
        var hw = ctx.measureText(hd).width;
        r.handle = hd; r.handleW = hw; r.handleSize = hs;
        r.two = nameW + L.gapName + L.minDots + L.gapHandle + hw > W;
      }
      return r;
    });
    // 세로 배치: 블록(첫 이름 윗선 ~ 마지막 줄 아랫선)을 areaTop~areaBottom 가운데에. 넘치면 줄 간격을 줄인다.
    var extra = function (r) { return r.two ? L.line2 + L.handleDesc : L.desc; };
    var n = rows.length, step = L.step;
    var hOf = function (st) { var hh = L.cap; for (var i = 0; i < n; i++) hh += (i < n - 1 ? st + (rows[i].two ? L.line2 : 0) : 0); return hh + (n ? extra(rows[n - 1]) : 0); };
    // 넘칠 때는 위(설명 줄)·아래(바코드)와 32씩 띄운 안쪽 높이에 맞춰 줄인다 — 가운데 기준은 그대로
    var avail = L.areaBottom - L.areaTop - 2 * L.squeezePad, H = hOf(step);
    if (H > avail && n > 1) {
      // 줄 간격과 둘째 줄 간격을 같은 비율로 줄인다(5곳 모두 두 줄인 드문 경우)
      var fixed = L.cap + extra(rows[n - 1]), flex = H - fixed, k = Math.max(0.6, (avail - fixed) / flex);
      step = L.step * k; L = Object.assign({}, L, { line2: L.line2 * k, dot2Dy: L.dot2Dy * k });
      H = hOf(step);
    }
    var top = (L.areaTop + L.areaBottom) / 2 - H / 2, y = top + L.cap;
    rows.forEach(function (r) {
      r.base = y; r.dots = [];
      var dx0 = L.x0 + r.nameW + L.gapName;
      if (!r.handle) r.dots.push([dx0, L.x1, y + L.dotDy]);
      else if (!r.two) { r.handleX = L.x1 - r.handleW; r.handleBase = y + L.handleDy; r.dots.push([dx0, r.handleX - L.gapHandle, y + L.dotDy]); }
      else {
        r.dots.push([dx0, L.x1, y + L.dotDy]);
        r.handleX = L.x1 - r.handleW; r.handleBase = y + L.line2;
        r.dots.push([L.x0, r.handleX - L.gapHandle, y + L.dot2Dy]);
      }
      y += step + (r.two ? L.line2 : 0);
    });
    return { rows: rows, top: top, bottom: top + H, step: step };
  }
  /** 피그마 점선과 같은 모양: 대시=틈, 양 끝은 반 대시. 길이에 맞춰 대시 길이를 조금 늘이고 줄인다(약 5px). */
  function dottedLine(ctx, x0, x1, y) {
    var len = x1 - x0; if (len < 4) return;
    var k = Math.max(1, Math.round(len / 10 - 1)), s = len / (2 * k + 2);
    ctx.beginPath();
    ctx.moveTo(x0, y); ctx.lineTo(x0 + s / 2, y);
    for (var i = 0; i < k; i++) { var a = x0 + s / 2 + s + i * 2 * s; ctx.moveTo(a, y); ctx.lineTo(a + s, y); }
    ctx.moveTo(x1 - s / 2, y); ctx.lineTo(x1, y);
    ctx.stroke();
  }

  // ── 본체 ──────────────────────────────────────────────────────────
  /**
   * 1080×1920 좌표계에 그린다. ctx 는 호출부가 원하는 축척으로 scale 해 둔 상태.
   * 배경 사진을 못 읽으면 기본 배경으로 대신 그린다(prepare → loadBg, 8차).
   */
  function paint(ctx, rec, S, bg) {
    if ('textRendering' in ctx) ctx.textRendering = 'geometricPrecision'; // 6차: 맥 크롬 글꼴 팽창 없이
    ctx.fillStyle = '#3a2a22'; ctx.fillRect(0, 0, BASE_W, BASE_H);
    cover(ctx, bg, 0, 0, BASE_W, BASE_H);
    // 노란 카드(세로 그라데이션)
    var g = ctx.createLinearGradient(0, CARD.y, 0, CARD.y + CARD.h);
    CARD.stops.forEach(function (st) { g.addColorStop(st[0], st[1]); });
    ctx.fillStyle = g; ctx.fillRect(CARD.x, CARD.y, CARD.w, CARD.h);
    // 바코드·로고
    if (S.barcode) ctx.drawImage(S.barcode, BARCODE.x, BARCODE.y, BARCODE.w, BARCODE.h);
    if (S['logo-box']) ctx.drawImage(S['logo-box'], LOGO.x, LOGO.y, LOGO.w, LOGO.h);
    // 제목: 자간 -0.08em, 흰색→#B6FFFF 세로 그라데이션 + 검정 선(가운데)
    setFont(ctx, 'seoulcyber', TITLE.size);
    var tg = ctx.createLinearGradient(0, TITLE.gradY0, 0, TITLE.gradY1);
    tg.addColorStop(0, '#ffffff'); tg.addColorStop(1, '#B6FFFF');
    var sp = TITLE.sp * TITLE.size;
    ctx.fillStyle = tg; drawSpaced(ctx, TITLE.text, TITLE.x, TITLE.base, sp, 'fill');
    ctx.strokeStyle = '#000'; ctx.lineWidth = TITLE.stroke; ctx.lineJoin = 'round';
    drawSpaced(ctx, TITLE.text, TITLE.x, TITLE.base, sp, 'stroke');
    // 별표 줄(고정 문구) — Pretendard Medium 32.3
    setFont(ctx, 'pretM', SUB.size); ctx.fillStyle = '#000';
    [[SUB, SUB.text], [FOOT, FOOT.text]].forEach(function (z) {
      var o = z[0];
      ctx.fillText(o.stars, o.starL, o.starBase); ctx.fillText(o.stars, o.starR, o.starBase);
      ctx.textAlign = 'center'; ctx.fillText(z[1], BASE_W / 2, o.base); ctx.textAlign = 'left';
    });
    // 리스트
    var lay = layout(ctx, rec);
    ctx.save(); ctx.globalAlpha = 0.5; ctx.strokeStyle = '#000'; ctx.lineWidth = 2; ctx.lineCap = 'butt';
    lay.rows.forEach(function (r) { r.dots.forEach(function (d) { dottedLine(ctx, d[0], d[1], d[2]); }); });
    ctx.restore();
    lay.rows.forEach(function (r) {
      setFont(ctx, 'nix', r.nameSize || LIST.nameSize); ctx.fillStyle = '#000';
      ctx.fillText(r.name, LIST.x0, r.base);
      if (r.handle) {
        setFont(ctx, 'nix', r.handleSize || LIST.handleSize); ctx.fillStyle = 'rgba(0,0,0,.5)';
        ctx.fillText(r.handle, r.handleX, r.handleBase);
      }
    });
    // 카드 테두리(4px, 가운데 정렬 — 피그마 rect stroke 그대로)
    ctx.strokeStyle = '#000'; ctx.lineWidth = CARD.border;
    ctx.strokeRect(CARD.x + CARD.border / 2, CARD.y + CARD.border / 2, CARD.w - CARD.border, CARD.h - CARD.border);
  }
  /** 리스트 글자(빵집 이름·핸들)에 필요한 닉스곤 묶음을 먼저 받는다. 최대 6초 — 넘거나 실패하면 대체 글꼴(Pretendard)로 그린다. */
  function loadListFont(rec) {
    if (!document.fonts || !document.fonts.load) return Promise.resolve();
    var text = itemsOf(rec).map(function (it) { return it.name + (it.instagram || ''); }).join('') || '가';
    var job = document.fonts.load('400 64px "Nixgon"', text).catch(function () {});
    return Promise.race([job, new Promise(function (r) { setTimeout(r, 6000); })]);
  }

  // forExport: 저장·공유용(항상 CORS 이미지만 → 별도 캔버스가 오염되지 않음). 아니면 화면 표시용.
  function prepare(rec, forExport) {
    return Promise.all([loadFonts(), loadStickers(), forExport ? loadBgExport(rec) : loadBgDisplay(rec), loadListFont(rec)]).then(function (r) {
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
    loadFonts: loadFonts, drawInto: drawInto, toBlob: toBlob, graphemes: graphemes, paint: paint, prepare: prepare,
    handleOf: handleOf, LIST: LIST,
    layout: function (rec) { var c = document.createElement('canvas').getContext('2d'); return layout(c, rec); }
  };
})(window);

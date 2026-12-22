/*
 * 2026 빵 결산 — 영수증 그리기(캔버스 한 벌로 미리보기·저장 모두 처리)
 *
 * 좌표 기준: design-v2/Receipt.dc.html (cqw 단위, 1cqw = 폭의 1%). 저장 해상도 1080×1350(4:5).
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
    pretM: { css: '"Pretendard"', weight: 500 },
    pretSB: { css: '"Pretendard"', weight: 600 },
    ypair: { css: '"YPair"', weight: 400 },
    sinyar: { css: '"Sinyar"', weight: 400 },
    tvc: { css: '"TVC"', weight: 400 },
    kyobo: { css: '"Kyobo"', weight: 400 },
    ownglyph: { css: '"Ownglyph"', weight: 400 }
  };
  var FALLBACK = ', "Pretendard", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';

  // 테마별 값(Receipt.dc.html renderVals 그대로)
  var THEME = {
    t1: { cardBg: '#f1ebc7', border: 0, titleFont: 'ypair', titleSize: 7.31, titleTop: 5.86, descTop: 17.13, nickTop: 20.37, logoLeft: 10.65, logoTop: 82.59, footTop: 98.61 },
    t2: { cardBg: '#ffffff', border: 0.28, titleFont: 'sinyar', titleSize: 8.33, titleColor: '#d9fb5f', titleStroke: '#000', titleStrokeW: 2, titleTop: 5.09, descTop: 16.85, nickTop: 20.09, logoLeft: 10.37, logoTop: 82.31, footTop: 98.33 },
    t3: { cardBg: '#ffffff', border: 0, titleFont: 'tvc', titleSize: 6.48, titleTop: 6.39, descTop: 17.13, nickTop: 20.37, logoLeft: 10.65, logoTop: 82.59, footTop: 98.61 }
  };
  var CARD = { left: 21.76, top: 9.35, w: 56.48, h: 106.39 };
  var T2_BGS = ['#d9fb5f', '#ff7ab5', '#ff7ab5', '#d9fb5f', '#ff7ab5'];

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
  var T2_STARS = [
    { img: 'star1', left: 35.82, top: 173.82, side: 100.35, box: 84, rot: 12.65 },
    { img: 'star2', left: 125.79, top: 238.79, side: 51.41, box: 47, rot: -5.67 },
    { img: 'star3', left: 456.2, top: 889, side: 109.31, box: 94.21, rot: 10.13 }
  ];
  var STICKERS = ['baguette.png', 'swirl.png', 'paper.jpg', 'logo-box.png', 'star1.svg', 'star2.svg', 'star3.svg'];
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
  /**
   * CSS 줄 상자(top, line-height)와 같은 위치에 글자를 놓는다.
   * 반행간 = (줄 높이 − (ascent+descent))/2, 기준선 = top + 반행간 + ascent.
   */
  function baselineY(ctx, top, lineH) {
    var m = ctx.measureText('가Ag');
    var asc = m.fontBoundingBoxAscent, desc = m.fontBoundingBoxDescent;
    if (!(asc > 0)) { var sz = parseFloat(ctx.font.split('px')[0].split(' ').pop()); asc = sz * 0.8; desc = sz * 0.2; }
    return top + (lineH - (asc + desc)) / 2 + asc;
  }
  function textLine(ctx, text, opts) {
    // opts: font, sizeCq, top(px), left(px), width(px), align, color
    ctx.font = font(opts.font, opts.sizeCq);
    ctx.fillStyle = opts.color || '#000';
    ctx.textBaseline = 'alphabetic';
    // opts.stroke: 글자 외곽선 색(opts.strokeW 두께). 선을 먼저 긋고 채움을 위에 얹어 바깥쪽 절반만 보이게 한다
    // (Figma 의 바깥 정렬 선과 같음 — 채움 위에 그으면 라임 면적이 Figma 보다 36% 줄어든다. 6차 실측).
    if (opts.stroke) { ctx.strokeStyle = opts.stroke; ctx.lineWidth = opts.strokeW || 2; ctx.lineJoin = 'round'; }
    var lineH = opts.sizeCq * CQ * (opts.lh || 1.3);
    var y = baselineY(ctx, opts.top, lineH);
    var t = opts.width ? fit(ctx, text, opts.width) : text;
    if (opts.align === 'center') {
      ctx.textAlign = 'center';
      if (opts.stroke) ctx.strokeText(t, opts.left + opts.width / 2, y);
      ctx.fillText(t, opts.left + opts.width / 2, y);
    } else {
      ctx.textAlign = 'left';
      if (opts.stroke) ctx.strokeText(t, opts.left, y);
      ctx.fillText(t, opts.left, y);
    }
    ctx.textAlign = 'left';
    return ctx.measureText(t).width;
  }

  // ── 본체 ──────────────────────────────────────────────────────────
  /**
   * 1080×1350 좌표계에 그린다. ctx 는 호출부가 원하는 축척으로 scale 해 둔 상태.
   * 배경 사진을 못 읽으면 기본 배경으로 대신 그린다(prepare → loadBg, 8차).
   */
  function paint(ctx, rec, assets, bg) {
    var th = THEME[rec.theme] || THEME.t1;
    var S = assets;
    var c = function (v) { return v * CQ; };
    // 글자 굵기(6차): 맥 크롬은 캔버스 글자를 CoreText 로 래스터하며 글꼴 스무딩(획 팽창)을 얹어 Figma 보다 15~24% 굵게 나온다.
    // geometricPrecision 은 힌팅·스무딩 없이 윤곽 그대로 그리게 해서 Figma 와 같은 굵기가 된다(잉크량 ±1%).
    // 이 속성이 없는 브라우저(사파리·iOS 웹뷰)는 원래 스무딩 팽창이 없어 그대로 둔다.
    if ('textRendering' in ctx) ctx.textRendering = 'geometricPrecision';

    // 배경 + 어둡게
    ctx.fillStyle = '#3a2a22';
    ctx.fillRect(0, 0, BASE_W, BASE_H);
    cover(ctx, bg, 0, 0, BASE_W, BASE_H);
    ctx.fillStyle = 'rgba(16,16,16,.3)';
    ctx.fillRect(0, 0, BASE_W, BASE_H);

    // 카드
    var cx = c(CARD.left), cy = c(CARD.top), cw = c(CARD.w), ch = c(CARD.h);
    ctx.save();
    ctx.beginPath(); ctx.rect(cx, cy, cw, ch); ctx.clip();
    ctx.fillStyle = th.cardBg;
    ctx.fillRect(cx, cy, cw, ch);
    if (rec.theme === 't3') cover(ctx, S.paper, cx, cy, cw, ch);
    var bd = th.border ? c(th.border) : 0;
    if (bd) {
      ctx.strokeStyle = '#000'; ctx.lineWidth = bd;
      ctx.strokeRect(cx + bd / 2, cy + bd / 2, cw - bd, ch - bd);
    }
    // CSS 와 같게: 절대 위치 자식은 테두리 안쪽(padding box)이 원점이다(t2 테두리 .28cqw 만큼 안으로).
    ctx.translate(cx + bd, cy + bd);
    cw -= bd * 2;

    // 로고(로고 상자 비율 그대로)
    if (S['logo-box']) {
      var lw = c(35.19), lh = lw * (S['logo-box'].naturalHeight / S['logo-box'].naturalWidth);
      ctx.drawImage(S['logo-box'], c(th.logoLeft), c(th.logoTop), lw, lh);
    }
    textLine(ctx, '빵모닝 앱에서 2026 빵 결산하기', { font: 'pretSB', sizeCq: 2.22, top: c(th.footTop), left: 0, width: cw, align: 'center' });
    textLine(ctx, '2026 빵 결산', { font: th.titleFont, sizeCq: th.titleSize, top: c(th.titleTop), left: 0, width: cw, align: 'center', color: th.titleColor, stroke: th.titleStroke, strokeW: th.titleStrokeW });
    textLine(ctx, rec.desc || DEFAULT_DESC, { font: 'pretM', sizeCq: 2.22, top: c(th.descTop), left: c(3), width: cw - c(6), align: 'center' });
    textLine(ctx, '@' + (rec.nick || ''), { font: 'pretM', sizeCq: 2.22, top: c(th.nickTop), left: c(3), width: cw - c(6), align: 'center' });

    var items = (rec.items || []).slice(0, 5);
    if (rec.theme === 't2') {
      var x2 = c(7.96), w2 = c(40.09), y2 = c(33.8);
      var bw = c(0.09), padY = c(0.56), padX = c(2.13), fs2 = 4.81;
      var rowH = fs2 * CQ * 1.3 + padY * 2 + bw * 2;
      items.forEach(function (name, i) {
        ctx.fillStyle = T2_BGS[i % 5];
        ctx.fillRect(x2, y2, w2, rowH);
        ctx.strokeStyle = '#000'; ctx.lineWidth = bw;
        ctx.strokeRect(x2 + bw / 2, y2 + bw / 2, w2 - bw, rowH - bw);
        var tx = x2 + bw + padX, ty = y2 + bw + padY;
        var nw = textLine(ctx, String(i + 1), { font: 'sinyar', sizeCq: fs2, top: ty, left: tx });
        var nx = tx + nw + c(3.43);
        textLine(ctx, name, { font: 'sinyar', sizeCq: fs2, top: ty, left: nx, width: x2 + w2 - bw - padX - nx });
        y2 += rowH + c(1.76);
      });
      // 별 스티커 3개(Figma t2-v2): 좌표는 카드 안쪽 px(1080 기준). 바운딩 상자 가운데를 축으로 회전한
      // 정사각 상자 안에 inset 0 / 2.45% / 9.55% / 2.45% 로 svg 를 그린다. 카드 밖으로 나간 부분은 카드에 잘린다.
      T2_STARS.forEach(function (st) {
        var im = S[st.img]; if (!im) return;
        ctx.save();
        ctx.translate(st.left + st.side / 2, st.top + st.side / 2);
        ctx.rotate(st.rot * Math.PI / 180);
        var b = st.box;
        ctx.drawImage(im, -b / 2 + b * 0.0245, -b / 2, b * (1 - 0.049), b * (1 - 0.0955));
        ctx.restore();
      });
    } else if (rec.theme === 't3') {
      if (S.swirl) {
        var sw = c(18.74), sh = sw * (S.swirl.naturalHeight / S.swirl.naturalWidth);
        ctx.drawImage(S.swirl, c(19.17), c(24.83), sw, sh);
        ctx.drawImage(S.swirl, c(19.17), c(81.36), sw, sh);
      }
      var y3 = c(34.07), fs3 = 5.56;
      items.forEach(function (name, i) {
        textLine(ctx, (i + 1) + '.', { font: 'ownglyph', sizeCq: fs3, top: y3, left: c(10.65) });
        textLine(ctx, name, { font: 'ownglyph', sizeCq: fs3, top: y3, left: c(10.65 + 3.8 + 4.35), width: c(30.74) });
        y3 += fs3 * CQ * 1.3 + c(2.31);
      });
    } else {
      // t1 크림 카드: 위아래 선 + 노란 번호 스티커
      ctx.fillStyle = '#000';
      ctx.fillRect(c(4.54), c(31.85), c(47.41), c(0.19));
      ctx.fillRect(c(4.54), c(78.89), c(47.41), c(0.19));
      var y1 = c(36.57), d = c(5.93);
      items.forEach(function (name, i) {
        var ccx = c(8.33) + d / 2, ccy = y1 + d / 2;
        ctx.fillStyle = '#fce652';
        ctx.beginPath(); ctx.arc(ccx, ccy, d / 2, 0, Math.PI * 2); ctx.fill();
        // 번호: 원 안 가운데(줄 높이 1)
        ctx.font = font('kyobo', 3.7); ctx.fillStyle = '#000'; ctx.textAlign = 'center';
        ctx.fillText(String(i + 1), ccx, baselineY(ctx, ccy - c(3.7) / 2, c(3.7)));
        ctx.textAlign = 'left';
        var lhN = 4.81 * CQ * 1.3;
        textLine(ctx, name, { font: 'kyobo', sizeCq: 4.81, top: ccy - lhN / 2, left: c(8.33) + d + c(3.8), width: c(30.74) });
        y1 += d + c(2.04);
      });
    }
    ctx.restore();

    // 카드 밖으로 걸친 스티커
    if (rec.theme === 't1' && S.baguette) {
      var gw = c(48.06), gh = gw * (S.baguette.naturalHeight / S.baguette.naturalWidth);
      var gx = c(51.96), gy = c(72.8);
      ctx.save();
      ctx.translate(gx + gw / 2, gy + gh / 2);
      ctx.rotate(3.67 * Math.PI / 180);
      ctx.drawImage(S.baguette, -gw / 2, -gh / 2, gw, gh);
      ctx.restore();
    }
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

/* =========================================================
   Liquid Glass — Refraction Engine
   Inspired by kube.io / winaviation/liquid-glass-demo
   ---
   要素サイズに応じた屈折ベクトル場(displacement map)を Canvas で
   動的に生成し、SVG <feDisplacementMap> で背景を歪ませる。

   [拡張] applyShared(selector, opts):
     同じ size を持つ大量のセル（グリッド等）で
     1つのフィルターを共有する高効率モードを追加
   ========================================================= */

(function () {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';
  let _idCounter = 0;
  const _mapCache = new Map();

  /* ----- SVG <defs> コンテナを準備 ----- */
  function getDefs() {
    let svg = document.getElementById('lg-svg-root');
    if (svg) return svg.querySelector('defs');
    svg = document.createElementNS(SVG_NS, 'svg');
    svg.id = 'lg-svg-root';
    svg.setAttribute('width', '0');
    svg.setAttribute('height', '0');
    svg.style.cssText =
      'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
    const defs = document.createElementNS(SVG_NS, 'defs');
    svg.appendChild(defs);
    document.body.appendChild(svg);
    return defs;
  }

  function clamp255(v) {
    return Math.max(0, Math.min(255, Math.round(v)));
  }

  /* ===========================================================
     Displacement Map 生成
     Snell の法則で凸レンズベゼルの屈折を計算
     R/G チャンネルに X/Y 方向の変位を 128 中心で格納
     =========================================================== */
  function generateDisplacementMap(width, height, opts) {
    const {
      bezelWidth = 28,
      cornerRadius = 28,
      refractiveIndex = 1.5,
      displaceFactor = 1.0,
    } = opts;

    const cacheKey = `${width}x${height}_${bezelWidth}_${cornerRadius}_${refractiveIndex}_${displaceFactor}`;
    if (_mapCache.has(cacheKey)) return _mapCache.get(cacheKey);

    const w = Math.max(2, Math.round(width));
    const h = Math.max(2, Math.round(height));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    const imageData = ctx.createImageData(w, h);
    const data = imageData.data;

    const bw = Math.min(bezelWidth, Math.min(w, h) / 2 - 1);
    const r = Math.min(cornerRadius, Math.min(w, h) / 2);
    const eta = 1 / refractiveIndex;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;

        let edgeDist;
        let nx = 0, ny = 0;

        const inLeft = x < r;
        const inRight = x >= w - r;
        const inTop = y < r;
        const inBottom = y >= h - r;

        let cx = null, cy = null;
        if (inLeft && inTop)         { cx = r;       cy = r; }
        else if (inRight && inTop)   { cx = w - r;   cy = r; }
        else if (inLeft && inBottom) { cx = r;       cy = h - r; }
        else if (inRight && inBottom){ cx = w - r;   cy = h - r; }

        if (cx !== null) {
          const ddx = x - cx, ddy = y - cy;
          const dist = Math.sqrt(ddx * ddx + ddy * ddy);
          edgeDist = r - dist;
          if (dist > 0.0001) { nx = ddx / dist; ny = ddy / dist; }
        } else {
          const dl = x, dr = w - 1 - x, dt = y, db = h - 1 - y;
          const m = Math.min(dl, dr, dt, db);
          edgeDist = m;
          if (m === dl)      { nx = -1; ny = 0; }
          else if (m === dr) { nx = 1;  ny = 0; }
          else if (m === dt) { nx = 0;  ny = -1; }
          else               { nx = 0;  ny = 1; }
        }

        let dirX = 0, dirY = 0;

        if (edgeDist < 0) {
          /* 形状外 */
        } else if (edgeDist < bw) {
          const t = edgeDist / bw;
          const u = 1 - t;
          const sinI = Math.min(1, u);
          const sinT = eta * sinI;
          const refractAngle = Math.asin(sinI) - Math.asin(sinT);
          const norm = refractAngle / (Math.PI / 2);
          const strength = norm * Math.pow(u, 0.6) * displaceFactor * 1.6;
          dirX = Math.max(-1, Math.min(1, -nx * strength));
          dirY = Math.max(-1, Math.min(1, -ny * strength));
        }

        data[i]     = clamp255(128 + dirX * 127);
        data[i + 1] = clamp255(128 + dirY * 127);
        data[i + 2] = 128;
        data[i + 3] = 255;
      }
    }

    ctx.putImageData(imageData, 0, 0);
    const url = canvas.toDataURL('image/png');
    _mapCache.set(cacheKey, url);
    return url;
  }

  /* ===========================================================
     Specular Map 生成 — 縁の鏡面ハイライト
     =========================================================== */
  function generateSpecularMap(width, height, opts) {
    const { bezelWidth = 28, cornerRadius = 28 } = opts;
    const cacheKey = `spec_${width}x${height}_${bezelWidth}_${cornerRadius}`;
    if (_mapCache.has(cacheKey)) return _mapCache.get(cacheKey);

    const w = Math.max(2, Math.round(width));
    const h = Math.max(2, Math.round(height));
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');

    const bw = Math.min(bezelWidth, Math.min(w, h) / 2 - 1);
    const r = Math.min(cornerRadius, Math.min(w, h) / 2);

    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);

    const grad = ctx.createLinearGradient(0, 0, w * 0.4, h * 0.6);
    grad.addColorStop(0, 'rgba(255,255,255,0.22)');
    grad.addColorStop(0.5, 'rgba(255,255,255,0.04)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');

    ctx.save();
    ctx.beginPath();
    roundedRectPath(ctx, 0, 0, w, h, r);
    ctx.clip();
    ctx.lineWidth = bw * 0.7;
    ctx.strokeStyle = grad;
    ctx.beginPath();
    roundedRectPath(ctx, bw / 2, bw / 2, w - bw, h - bw, Math.max(0, r - bw / 2));
    ctx.stroke();
    ctx.restore();

    const url = canvas.toDataURL('image/png');
    _mapCache.set(cacheKey, url);
    return url;
  }

  function roundedRectPath(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    if (r <= 0.5) {
      ctx.rect(x, y, w, h);
      return;
    }
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
  }

  /* ===========================================================
     SVG フィルターを生成 / 更新
     =========================================================== */
  function buildOrUpdateFilter(id, mapUrl, specUrl, w, h, scale) {
    const defs = getDefs();
    let filter = document.getElementById(id);
    if (!filter) {
      filter = document.createElementNS(SVG_NS, 'filter');
      filter.id = id;
      filter.setAttribute('x', '0%');
      filter.setAttribute('y', '0%');
      filter.setAttribute('width', '100%');
      filter.setAttribute('height', '100%');
      filter.setAttribute('color-interpolation-filters', 'sRGB');

      const feImage = document.createElementNS(SVG_NS, 'feImage');
      feImage.id = `${id}_dispImg`;
      feImage.setAttribute('x', '0'); feImage.setAttribute('y', '0');
      feImage.setAttribute('width', String(w));
      feImage.setAttribute('height', String(h));
      feImage.setAttribute('result', 'dispMap');
      feImage.setAttribute('preserveAspectRatio', 'none');
      filter.appendChild(feImage);

      const feDisp = document.createElementNS(SVG_NS, 'feDisplacementMap');
      feDisp.id = `${id}_disp`;
      feDisp.setAttribute('in', 'SourceGraphic');
      feDisp.setAttribute('in2', 'dispMap');
      feDisp.setAttribute('scale', String(scale));
      feDisp.setAttribute('xChannelSelector', 'R');
      feDisp.setAttribute('yChannelSelector', 'G');
      feDisp.setAttribute('result', 'displaced');
      filter.appendChild(feDisp);

      const feSat = document.createElementNS(SVG_NS, 'feColorMatrix');
      feSat.setAttribute('in', 'displaced');
      feSat.setAttribute('type', 'saturate');
      feSat.setAttribute('values', '1.4');
      feSat.setAttribute('result', 'saturated');
      filter.appendChild(feSat);

      const feSpec = document.createElementNS(SVG_NS, 'feImage');
      feSpec.id = `${id}_specImg`;
      feSpec.setAttribute('x', '0'); feSpec.setAttribute('y', '0');
      feSpec.setAttribute('width', String(w));
      feSpec.setAttribute('height', String(h));
      feSpec.setAttribute('result', 'specularLayer');
      feSpec.setAttribute('preserveAspectRatio', 'none');
      filter.appendChild(feSpec);

      const feFade = document.createElementNS(SVG_NS, 'feComponentTransfer');
      feFade.setAttribute('in', 'specularLayer');
      feFade.setAttribute('result', 'specularFaded');
      const feFunc = document.createElementNS(SVG_NS, 'feFuncA');
      feFunc.setAttribute('type', 'linear');
      feFunc.setAttribute('slope', '0.16');  /* 鏡面合成強度をさらに控えめに */
      feFade.appendChild(feFunc);
      filter.appendChild(feFade);

      const feBlend = document.createElementNS(SVG_NS, 'feBlend');
      feBlend.setAttribute('in', 'specularFaded');
      feBlend.setAttribute('in2', 'saturated');
      feBlend.setAttribute('mode', 'screen');
      filter.appendChild(feBlend);

      defs.appendChild(filter);
    }

    const dispImg = document.getElementById(`${id}_dispImg`);
    const specImg = document.getElementById(`${id}_specImg`);
    const feDisp = document.getElementById(`${id}_disp`);
    dispImg.setAttribute('width', String(w));
    dispImg.setAttribute('height', String(h));
    dispImg.setAttribute('href', mapUrl);
    dispImg.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', mapUrl);
    specImg.setAttribute('width', String(w));
    specImg.setAttribute('height', String(h));
    specImg.setAttribute('href', specUrl);
    specImg.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', specUrl);
    feDisp.setAttribute('scale', String(scale));
  }

  /* ===========================================================
     共通: bezel/scale を opts から計算
     =========================================================== */
  function computeBezelAndScale(w, h, opts, radius) {
    const shortSide = Math.min(w, h);
    const bezel = Math.max(
      opts.minBezel || 8,
      Math.min(opts.maxBezel || 36, shortSide * (opts.bezelRatio || 0.18))
    );
    const scale = (opts.displaceScale != null)
      ? opts.displaceScale
      : Math.min(70, bezel * 1.4);
    return { bezel, scale };
  }

  /* ===========================================================
     要素にリキッドグラスを適用（個別フィルター方式）
     =========================================================== */
  function applyTo(el, userOpts) {
    const opts = Object.assign({
      bezelRatio: 0.18,
      maxBezel: 36,
      minBezel: 14,
      refractiveIndex: 1.5,
      displaceScale: null,
      blur: 2,
      saturate: 180,
      autoTransparent: true,
    }, userOpts || {});

    const id = el.dataset.lgId || ('lg-filter-' + (++_idCounter));
    el.dataset.lgId = id;

    if (opts.autoTransparent) {
      el.style.background = 'rgba(255,255,255,0.04)';
    }

    let lastW = 0, lastH = 0;
    function update() {
      const rect = el.getBoundingClientRect();
      const w = Math.max(8, Math.round(rect.width));
      const h = Math.max(8, Math.round(rect.height));
      if (w === lastW && h === lastH) return;
      lastW = w; lastH = h;

      const cs = getComputedStyle(el);
      const radius = parseFloat(cs.borderTopLeftRadius) || 0;

      const { bezel, scale } = computeBezelAndScale(w, h, opts, radius);
      const mapUrl = generateDisplacementMap(w, h, {
        bezelWidth: bezel,
        cornerRadius: radius,
        refractiveIndex: opts.refractiveIndex,
        displaceFactor: 1.0,
      });
      const specUrl = generateSpecularMap(w, h, {
        bezelWidth: bezel,
        cornerRadius: radius,
      });

      buildOrUpdateFilter(id, mapUrl, specUrl, w, h, scale);
      const bf = `url(#${id}) blur(${opts.blur}px) saturate(${opts.saturate}%)`;
      el.style.backdropFilter = bf;
      el.style.webkitBackdropFilter = bf;
    }

    update();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(update);
      ro.observe(el);
    } else {
      window.addEventListener('resize', update);
    }
  }

  /* ===========================================================
     [拡張] applyShared:
     全要素で 1 つのフィルターを共有する高効率モード
     - 全要素は同じ size であることを前提
     - 132 セルのような大量グリッドに最適
     =========================================================== */
  function applyShared(selector, userOpts) {
    const opts = Object.assign({
      bezelRatio: 0.22,
      maxBezel: 18,
      minBezel: 6,
      refractiveIndex: 1.5,
      displaceScale: null,
      blur: 1.5,
      saturate: 170,
      cornerRadius: null,    // null なら CSS の border-radius 採用
      autoTransparent: false,
      filterId: null,        // null なら自動生成
    }, userOpts || {});

    const els = Array.from(document.querySelectorAll(selector));
    if (els.length === 0) return;

    const sample = els[0];
    const id = opts.filterId || ('lg-shared-' + (++_idCounter));

    let lastW = 0, lastH = 0;
    function update() {
      const rect = sample.getBoundingClientRect();
      const w = Math.max(4, Math.round(rect.width));
      const h = Math.max(4, Math.round(rect.height));
      if (w === lastW && h === lastH) return;
      lastW = w; lastH = h;

      const cs = getComputedStyle(sample);
      const radius = (opts.cornerRadius != null)
        ? opts.cornerRadius
        : (parseFloat(cs.borderTopLeftRadius) || 0);

      const { bezel, scale } = computeBezelAndScale(w, h, opts, radius);
      const mapUrl = generateDisplacementMap(w, h, {
        bezelWidth: bezel,
        cornerRadius: radius,
        refractiveIndex: opts.refractiveIndex,
        displaceFactor: 1.0,
      });
      const specUrl = generateSpecularMap(w, h, {
        bezelWidth: bezel,
        cornerRadius: radius,
      });

      buildOrUpdateFilter(id, mapUrl, specUrl, w, h, scale);

      const bf = `url(#${id}) blur(${opts.blur}px) saturate(${opts.saturate}%)`;
      els.forEach(el => {
        if (opts.autoTransparent) {
          el.style.background = 'rgba(255,255,255,0.04)';
        }
        el.style.backdropFilter = bf;
        el.style.webkitBackdropFilter = bf;
      });
    }

    update();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(update);
      ro.observe(sample);
    } else {
      window.addEventListener('resize', update);
    }
    return id;
  }

  /* ===========================================================
     公開 API
     =========================================================== */
  window.LiquidGlass = {
    apply: applyTo,
    applyAll: function (selector, opts) {
      document.querySelectorAll(selector).forEach(el => applyTo(el, opts));
    },
    applyShared: applyShared,
    /* 内部関数も露出（カスタム用途向け） */
    _generateDisplacementMap: generateDisplacementMap,
    _generateSpecularMap: generateSpecularMap,
    _buildOrUpdateFilter: buildOrUpdateFilter,
  };
})();

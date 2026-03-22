(function () {
  "use strict";

  function prng(seed) {
    let s = (seed ^ 0xdeadbeef) >>> 0;
    return () => {
      s = Math.imul(s ^ (s >>> 15), s | 1);
      s ^= s + Math.imul(s ^ (s >>> 7), s | 61);
      return ((s ^ (s >>> 14)) >>> 0) / 4294967296;
    };
  }

  function init() {
    const W = window.innerWidth, H = window.innerHeight;

    // ── Single canvas, drawn directly every frame ─────────────────────────────
    const cvs = document.createElement('canvas');
    cvs.id = 'galaxy-bg';
    cvs.width = W; cvs.height = H;
    Object.assign(cvs.style, {
      position: 'fixed', top: '0', left: '0',
      width: '100%', height: '100%',
      zIndex: '1', pointerEvents: 'none', display: 'block',
    });
    document.body.insertBefore(cvs, document.body.firstChild);
    const ctx = cvs.getContext('2d');

    // ── Build static star snapshot ────────────────────────────────────────────
    const starCvs = document.createElement('canvas');
    starCvs.width = W; starCvs.height = H;
    const sc = starCvs.getContext('2d');

    sc.fillStyle = '#06021a';
    sc.fillRect(0, 0, W, H);

    const rng = prng(42);
    for (let i = 0; i < 2000; i++) {
      const x = rng() * W, y = rng() * H;
      const r = rng() < 0.93 ? 0.3 + rng() * 0.45 : 0.75 + rng() * 1.3;
      const a = 0.12 + rng() * 0.75;
      const t = rng();
      sc.fillStyle = t < 0.22 ? `rgba(160,195,255,${a})`
                   : t < 0.58 ? `rgba(255,255,255,${a})`
                   : t < 0.80 ? `rgba(255,220,160,${a})`
                   :             `rgba(255,170,110,${a})`;
      sc.beginPath(); sc.arc(x, y, r, 0, Math.PI * 2); sc.fill();
      if (r > 1.0) {
        sc.globalAlpha = a * 0.25; sc.strokeStyle = sc.fillStyle; sc.lineWidth = 0.3;
        sc.beginPath();
        sc.moveTo(x-r*3.5, y); sc.lineTo(x+r*3.5, y);
        sc.moveTo(x, y-r*3.5); sc.lineTo(x, y+r*3.5);
        sc.stroke(); sc.globalAlpha = 1;
      }
    }

    // ── Aurora layer definitions ──────────────────────────────────────────────
    // Each drawn as a smooth vertical gradient rect with wave on X, feathered edges
    // No offscreen canvas, no compositing tricks — direct fillRect with gradients
    // Extra full-screen filler — eliminates black gaps
    const VEILS = [
      // Deep indigo full-screen fill — no black gaps ever
      { cx:0.50, w:1.50, yT:0.00, yB:1.00,
        col:[ [0,[40,10,80]], [0.3,[30,8,65]], [0.65,[20,5,50]], [1,[8,2,20]] ],
        a:0.95, wA:0.000, wS:0.00001, ph:0.0 },
      // Second purple fill shifted left
      { cx:0.30, w:1.20, yT:0.00, yB:1.00,
        col:[ [0,[25,5,60]], [0.5,[18,4,48]], [1,[5,1,18]] ],
        a:0.90, wA:0.000, wS:0.00001, ph:0.0 },
      // Full-screen deep teal-green base
      { cx:0.50, w:1.15, yT:0.00, yB:1.00,
        col:[ [0,[0,180,80]], [0.4,[0,220,100]], [0.75,[0,140,55]], [1,[0,40,15]] ],
        a:0.32, wA:0.030, wS:0.003675, ph:0.0 },

      // Bright emerald primary band
      { cx:0.48, w:1.22, yT:0.00, yB:1.00,
        col:[ [0,[10,255,110]], [0.25,[5,230,80]], [0.60,[0,160,50]], [0.85,[0,90,28]], [1,[0,25,8]] ],
        a:0.45, wA:0.0392, wS:0.00525, ph:1.2 },

      // Royal blue shimmer — left
      { cx:0.28, w:0.88, yT:0.00, yB:1.00,
        col:[ [0,[20,100,255]], [0.35,[15,75,220]], [0.70,[8,45,170]], [1,[2,12,70]] ],
        a:0.38, wA:0.0336, wS:0.005775, ph:2.4 },

      // Arctic violet — right
      { cx:0.72, w:0.84, yT:0.00, yB:1.00,
        col:[ [0,[160,55,255]], [0.30,[130,38,225]], [0.65,[85,20,175]], [1,[30,6,75]] ],
        a:0.35, wA:0.0308, wS:0.004725, ph:3.8 },

      // Rose-gold magenta — far right accent
      { cx:0.85, w:0.61, yT:0.00, yB:1.00,
        col:[ [0,[255,80,190]], [0.30,[215,55,160]], [0.68,[150,30,120]], [1,[50,8,45]] ],
        a:0.28, wA:0.0252, wS:0.0042, ph:5.3 },

      // Gold-white crown — top only
      { cx:0.50, w:1.15, yT:0.00, yB:0.42,
        col:[ [0,[255,235,160]], [0.40,[200,165,65]], [0.80,[120,90,15]], [1,[30,20,0]] ],
        a:0.20, wA:0.0196, wS:0.00315, ph:0.9 },

      // Deep crimson high-altitude — top 60%
      { cx:0.52, w:1.01, yT:0.00, yB:0.60,
        col:[ [0,[200,25,55]], [0.35,[165,15,35]], [0.70,[90,6,16]], [1,[20,2,6]] ],
        a:0.20, wA:0.0224, wS:0.003412, ph:4.6 },

      // Cyan-teal shimmer — left side
      { cx:0.18, w:0.54, yT:0.00, yB:1.00,
        col:[ [0,[60,240,200]], [0.35,[40,195,160]], [0.70,[20,130,100]], [1,[5,40,30]] ],
        a:0.25, wA:0.028, wS:0.004462, ph:2.0 },

      // Cobalt-indigo — centre-left
      { cx:0.38, w:0.68, yT:0.00, yB:1.00,
        col:[ [0,[80,130,255]], [0.40,[55,95,220]], [0.75,[30,55,170]], [1,[8,15,65]] ],
        a:0.22, wA:0.0252, wS:0.003938, ph:6.1 },
    ];

    // Vertical ray clusters — thin bright columns
    const RAYS = [
      { cx:0.22, yT:0.00, yB:1.00, spread:0.18, n:12,
        cT:[75,255,200], cB:[15,130,70], a:0.50, wA:0.0168, wS:0.002625, ph:1.8, seed:77 },
      { cx:0.78, yT:0.00, yB:1.00, spread:0.16, n:10,
        cT:[240,80,220], cB:[110,15,150], a:0.46, wA:0.0154, wS:0.006825, ph:3.2, seed:99 },
      { cx:0.50, yT:0.00, yB:1.00, spread:0.13, n:8,
        cT:[90,170,255], cB:[18,55,175], a:0.38, wA:0.014, wS:0.005775, ph:0.6, seed:55 },
    ];

    RAYS.forEach(r => {
      const rr = prng(r.seed);
      r.offs = Array.from({length: r.n + 1}, () => rr());
    });

    // ── Draw one smooth veil ──────────────────────────────────────────────────
    // Key: draw as a SINGLE tall rect. Feather left/right edges via two
    // transparent-to-colour gradients drawn over the top. Zero horizontal lines.
    function drawVeil(v, t) {
      const yT   = v.yT * H;
      const yH   = (v.yB - v.yT) * H;
      const halfW = v.w * W * 0.5;

      // Wave — smooth slow drift
      const wx = Math.sin(t * v.wS         + v.ph) * W * v.wA
               + Math.sin(t * v.wS * 1.55  + v.ph + 1.4) * W * v.wA * 0.35
               + Math.sin(t * v.wS * 0.62  + v.ph + 2.9) * W * v.wA * 0.18;
      const cx = v.cx * W + wx;

      // Vertical colour gradient
      const vg = ctx.createLinearGradient(0, yT, 0, yT + yH);
      for (const [pos, rgb] of v.col) {
        vg.addColorStop(pos, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${v.a})`);
      }

      // Draw the full rectangle
      ctx.fillStyle = vg;
      ctx.fillRect(cx - halfW, yT, halfW * 2, yH);

      // Feather left edge — draw a transparent→black gradient over the left portion
      const lEdge = ctx.createLinearGradient(cx - halfW, 0, cx - halfW * 0.72, 0);
      lEdge.addColorStop(0, 'rgba(8,2,22,1)');
      lEdge.addColorStop(1, 'rgba(8,2,22,0)');
      ctx.fillStyle = lEdge;
      ctx.fillRect(cx - halfW, yT, halfW * 0.28, yH);

      // Feather right edge
      const rEdge = ctx.createLinearGradient(cx + halfW * 0.72, 0, cx + halfW, 0);
      rEdge.addColorStop(0, 'rgba(8,2,22,0)');
      rEdge.addColorStop(1, 'rgba(8,2,22,1)');
      ctx.fillStyle = rEdge;
      ctx.fillRect(cx + halfW * 0.72, yT, halfW * 0.28, yH);
    }

    // ── Draw ray cluster ─────────────────────────────────────────────────────
    function drawRayCluster(r, t) {
      for (let i = 0; i < r.n; i++) {
        const off   = r.offs[i];
        const xPos  = (r.cx + ((i/(r.n-1)) - 0.5) * r.spread) * W + (off-0.5)*W*0.025;
        const rW    = W * (0.003 + off * 0.007);
        const alpha = r.a * (0.4 + off * 0.6);
        const sway  = Math.sin(t * r.wS + r.ph + i * 0.72) * W * r.wA
                    + Math.sin(t * r.wS * 1.9 + r.ph + i * 1.3) * W * r.wA * 0.28;

        const yT = r.yT * H, yB = r.yB * H;

        // Single tall vertical gradient — smooth, no slices
        const vg = ctx.createLinearGradient(0, yT, 0, yB);
        vg.addColorStop(0,    `rgba(${r.cT.join(',')},0)`);
        vg.addColorStop(0.03, `rgba(${r.cT.join(',')},${(alpha*0.9).toFixed(3)})`);
        vg.addColorStop(0.45, `rgba(${r.cT.join(',')},${alpha.toFixed(3)})`);
        vg.addColorStop(0.75, `rgba(${r.cB.join(',')},${(alpha*0.55).toFixed(3)})`);
        vg.addColorStop(1,    `rgba(${r.cB.join(',')},0)`);

        // Horizontal soft mask for the ray width
        const xC = xPos + sway;
        const hg = ctx.createLinearGradient(xC - rW * 3, 0, xC + rW * 3, 0);
        hg.addColorStop(0,    'rgba(6,2,20,1)');
        hg.addColorStop(0.30, 'rgba(6,2,20,0)');
        hg.addColorStop(0.50, 'rgba(6,2,20,0)');
        hg.addColorStop(0.70, 'rgba(6,2,20,0)');
        hg.addColorStop(1,    'rgba(6,2,20,1)');

        // Draw ray: vertical gradient rect
        ctx.fillStyle = vg;
        ctx.fillRect(xC - rW * 3, yT, rW * 6, yB - yT);

        // Knock out the horizontal edges cleanly
        ctx.fillStyle = hg;
        ctx.fillRect(xC - rW * 3, yT, rW * 6, yB - yT);
      }
    }

    // ── Animation loop ────────────────────────────────────────────────────────
    let elapsed = 0, last = performance.now();

    function frame(ts) {
      const dt = Math.min(ts - last, 50); last = ts;
      elapsed += dt;

      // 1. Deep black-blue base
      ctx.fillStyle = '#06021a';
      ctx.fillRect(0, 0, W, H);

      // 2. Static stars
      ctx.drawImage(starCvs, 0, 0);

      // 3. Aurora veils — drawn in order, each is a simple smooth rect
      for (const v of VEILS) drawVeil(v, elapsed);

      // 4. Ray clusters on top
      for (const r of RAYS) drawRayCluster(r, elapsed);

      // 5. Clean black fade at very bottom
      const fog = ctx.createLinearGradient(0, H * 0.82, 0, H);
      fog.addColorStop(0, 'rgba(4,1,14,0)');
      fog.addColorStop(1, 'rgba(4,1,14,0.85)');
      ctx.fillStyle = fog;
      ctx.fillRect(0, H * 0.82, W, H * 0.18);

      requestAnimationFrame(frame);
    }

    requestAnimationFrame(frame);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
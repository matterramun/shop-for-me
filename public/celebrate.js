// A quick shower to match the occasion, plus a "Thank you!" on a string:
// window.celebrate('holiday' | 'birthday' | 'simple')
(() => {
  const DURATION = 3600; // ms
  const COLORS = ['#e0353b', '#f2b632', '#1f9d63', '#2f7fe0', '#b556d6'];
  const GOLD = '#d9a935';
  let canvas;
  let frame;

  const rand = (min, max) => min + Math.random() * (max - min);
  const pick = (list) => list[Math.floor(Math.random() * list.length)];

  function circle(ctx, x, y, r) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
  }

  function ornament(ctx, s, color) {
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = s * 0.08;
    circle(ctx, 0, -s * 0.7, s * 0.12);
    ctx.stroke();
    ctx.fillStyle = GOLD;
    ctx.fillRect(-s * 0.17, -s * 0.62, s * 0.34, s * 0.18);

    ctx.fillStyle = color;
    circle(ctx, 0, 0, s * 0.5);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255,255,255,.8)';
    ctx.beginPath();
    ctx.moveTo(-s * 0.47, 0);
    ctx.quadraticCurveTo(0, s * 0.26, s * 0.47, 0);
    ctx.stroke();

    ctx.fillStyle = 'rgba(255,255,255,.6)';
    ctx.beginPath();
    ctx.ellipse(-s * 0.2, -s * 0.22, s * 0.09, s * 0.14, 0.7, 0, Math.PI * 2);
    ctx.fill();
  }

  function santaHat(ctx, s) {
    ctx.fillStyle = '#d6262f';
    ctx.beginPath();
    ctx.moveTo(-s * 0.5, s * 0.32);
    ctx.bezierCurveTo(-s * 0.3, -s * 0.4, s * 0.1, -s * 0.75, s * 0.45, -s * 0.45);
    ctx.quadraticCurveTo(s * 0.72, -s * 0.22, s * 0.7, s * 0.1);
    ctx.quadraticCurveTo(s * 0.5, -s * 0.18, s * 0.28, -s * 0.12);
    ctx.lineTo(s * 0.48, s * 0.32);
    ctx.closePath();
    ctx.fill();

    // fluffy brim and pompom, with a soft edge so they show on a white page
    ctx.shadowColor = 'rgba(0,0,0,.3)';
    ctx.shadowBlur = 4;
    ctx.strokeStyle = '#fff';
    ctx.lineCap = 'round';
    ctx.lineWidth = s * 0.26;
    ctx.beginPath();
    ctx.moveTo(-s * 0.52, s * 0.36);
    ctx.lineTo(s * 0.5, s * 0.36);
    ctx.stroke();
    ctx.fillStyle = '#fff';
    circle(ctx, s * 0.7, s * 0.16, s * 0.17);
    ctx.fill();
  }

  function bulb(ctx, s, color, lit) {
    ctx.save();
    ctx.shadowColor = color;
    ctx.shadowBlur = lit ? s : 0;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(-s * 0.2, -s * 0.2);
    ctx.bezierCurveTo(-s * 0.55, s * 0.15, -s * 0.18, s * 0.55, 0, s * 0.68);
    ctx.bezierCurveTo(s * 0.18, s * 0.55, s * 0.55, s * 0.15, s * 0.2, -s * 0.2);
    ctx.closePath();
    ctx.fill();
    if (lit) ctx.fill(); // twice for a stronger glow
    ctx.restore();
    ctx.fillStyle = '#2d6a45';
    ctx.fillRect(-s * 0.18, -s * 0.42, s * 0.36, s * 0.24);
  }

  function balloon(ctx, s, color) {
    ctx.strokeStyle = 'rgba(120,120,120,.8)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, s * 0.6);
    ctx.quadraticCurveTo(s * 0.25, s, 0, s * 1.4);
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(0, 0, s * 0.48, s * 0.6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.55)';
    ctx.beginPath();
    ctx.ellipse(-s * 0.18, -s * 0.25, s * 0.09, s * 0.16, 0.6, 0, Math.PI * 2);
    ctx.fill();
  }

  function confetti(ctx, s, color) {
    ctx.fillStyle = color;
    ctx.fillRect(-s * 0.18, -s * 0.3, s * 0.36, s * 0.6);
  }

  const SHAPES = {
    holiday: ['ornament', 'hat', 'ornament', 'bulb'],
    birthday: ['balloon', 'confetti', 'confetti'],
    simple: ['confetti'],
  };

  // A string of lights that drops in across the top and twinkles.
  function garland(ctx, width, t) {
    const span = width / Math.max(2, Math.round(width / 240));
    const drop = 1 - Math.pow(1 - Math.min(1, t / 450), 3);
    const wireY = (x) => 10 + 30 * Math.sin(Math.PI * ((x % span) / span));
    ctx.save();
    ctx.translate(0, -90 * (1 - drop));
    ctx.strokeStyle = '#2d6a45';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let x = 0; x <= width; x += 6) ctx.lineTo(x, wireY(x));
    ctx.stroke();
    for (let i = 0, x = 20; x < width; i++, x += 42) {
      ctx.save();
      ctx.translate(x, wireY(x) + 11);
      bulb(ctx, 22, COLORS[i % COLORS.length], (Math.floor(t / 200) + i) % 3 !== 0);
      ctx.restore();
    }
    ctx.restore();
  }

  // One more string, hung with a bauble for each letter of the message.
  function thankYou(ctx, width, height, t) {
    const letters = [...'Thank you!'];
    const slot = Math.min(68, (width - 24) / letters.length);
    const r = slot * 0.46;
    const left = (width - slot * letters.length) / 2;
    const top = height * 0.34;
    // drops in with a small bounce
    const p = Math.min(1, t / 800) - 1;
    const drop = 1 + 2.7 * p * p * p + 1.7 * p * p;
    const hooks = letters.map((letter, i) => ({
      letter,
      x: left + slot * (i + 0.5),
      y: top + r * 0.8 * Math.sin((Math.PI * (i + 0.5)) / letters.length),
    }));

    ctx.save();
    ctx.translate(0, -(top + r * 4) * (1 - drop));
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, top - r * 1.4);
    for (const hook of hooks) ctx.lineTo(hook.x, hook.y);
    ctx.lineTo(width, top - r * 1.4);
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `650 ${Math.round(r * 1.3)}px Fraunces, Georgia, serif`;
    hooks.forEach(({ letter, x, y }, i) => {
      if (letter === ' ') return;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.sin(t / 260 + i * 0.7) * 0.09);
      ctx.fillStyle = GOLD;
      ctx.fillRect(-r * 0.22, 0, r * 0.44, r * 0.45);
      ctx.shadowColor = 'rgba(0,0,0,.35)';
      ctx.shadowBlur = 8;
      ctx.fillStyle = ['#d6262f', '#1b8a55', '#2368c4'][i % 3];
      circle(ctx, 0, r * 1.3, r);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#fff';
      ctx.fillText(letter, 0, r * 1.35);
      ctx.restore();
    });
    ctx.restore();
  }

  window.celebrate = (theme = 'simple') => {
    const shapes = SHAPES[theme] ?? SHAPES.simple;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    cancelAnimationFrame(frame);
    canvas?.remove();

    const width = innerWidth;
    const height = innerHeight;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    canvas = document.createElement('canvas');
    canvas.id = 'celebration';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:20';
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    document.body.append(canvas);
    const ctx = canvas.getContext('2d');
    ctx.scale(ratio, ratio);

    const count = Math.round(Math.min(80, Math.max(34, width / 14)));
    const pieces = Array.from({ length: count }, (_, i) => ({
      kind: shapes[i % shapes.length],
      color: pick(COLORS),
      size: rand(24, 46),
      x: rand(0, width),
      y: rand(-height * 0.75, -30),
      speed: rand(height * 0.4, height * 0.7), // px per second
      sway: rand(8, 34),
      phase: rand(0, Math.PI * 2),
      tilt: rand(-0.5, 0.5),
      spin: rand(-1.6, 1.6),
    }));

    let start;
    const draw = (now) => {
      start ??= now;
      const t = now - start;
      if (t >= DURATION) {
        canvas.remove();
        return;
      }
      const s = t / 1000;
      ctx.clearRect(0, 0, width, height);
      ctx.globalAlpha = Math.min(1, (DURATION - t) / 600);
      for (const p of pieces) {
        const fallen = p.y + p.speed * s + height * 0.12 * s * s;
        const y = p.kind === 'balloon' ? height - fallen : fallen; // balloons rise
        if (y < -60 || y > height + 60) continue;
        ctx.save();
        ctx.translate(p.x + Math.sin(s * 3 + p.phase) * p.sway, y);
        ctx.rotate(p.tilt + Math.sin(s * 2 + p.phase) * 0.3 * p.spin);
        if (p.kind === 'hat') santaHat(ctx, p.size);
        else if (p.kind === 'bulb') bulb(ctx, p.size * 0.8, p.color, true);
        else if (p.kind === 'balloon') balloon(ctx, p.size * 1.2, p.color);
        else if (p.kind === 'confetti') confetti(ctx, p.size * 0.7, p.color);
        else ornament(ctx, p.size * 0.85, p.color);
        ctx.restore();
      }
      if (theme === 'holiday') garland(ctx, width, t);
      thankYou(ctx, width, height, t);
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
  };
})();

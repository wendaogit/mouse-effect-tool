/**
 * 鼠标特效引擎（Canvas 2D）
 * ------------------------------------------------------------
 * 在透明全屏画布上绘制跟随光标的粒子 / 拖尾 / 波纹 / 准星。
 * 与窗口穿透无关：只负责“画什么”，坐标由 app.js 喂入。
 */
(function (global) {
  "use strict";

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  /** HSLA 颜色，用于彩虹变色模式 */
  function hueColor(h, a) {
    return "hsla(" + (h % 360) + ", 90%, 62%, " + a + ")";
  }

  /**
   * 单个粒子
   * @param {number} x
   * @param {number} y
   * @param {object} opts spread/lift/decay/size/hue/shape
   */
  function Particle(x, y, opts) {
    this.x = x;
    this.y = y;
    this.vx = (Math.random() - 0.5) * (opts.spread || 2);
    this.vy = (Math.random() - 0.5) * (opts.spread || 2) - (opts.lift || 0);
    this.life = 1;
    this.decay = opts.decay || 0.02 + Math.random() * 0.02;
    this.size = (opts.size || 4) * (0.5 + Math.random());
    this.hue = opts.hue || 0;
    this.shape = opts.shape || "circle";
  }

  Particle.prototype.update = function () {
    this.x += this.vx;
    this.y += this.vy;
    this.vx *= 0.96;
    this.vy *= 0.96;
    this.life -= this.decay;
  };

  Particle.prototype.draw = function (ctx, rainbow) {
    if (this.life <= 0) return;
    var a = clamp(this.life, 0, 1);
    var color = rainbow ? hueColor(this.hue, a) : "rgba(120, 200, 255, " + a + ")";
    ctx.fillStyle = color;
    ctx.beginPath();
    if (this.shape === "square") {
      var s = this.size * a;
      ctx.fillRect(this.x - s / 2, this.y - s / 2, s, s);
    } else if (this.shape === "star") {
      drawStar(ctx, this.x, this.y, 4, this.size * a, this.size * a * 0.45);
      ctx.fill();
    } else {
      ctx.arc(this.x, this.y, this.size * a, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  /** 绘制四角星路径（不自动 fill，由调用方决定） */
  function drawStar(ctx, cx, cy, spikes, outer, inner) {
    var rot = (Math.PI / 2) * 3;
    var step = Math.PI / spikes;
    ctx.moveTo(cx, cy - outer);
    for (var i = 0; i < spikes; i++) {
      ctx.lineTo(cx + Math.cos(rot) * outer, cy + Math.sin(rot) * outer);
      rot += step;
      ctx.lineTo(cx + Math.cos(rot) * inner, cy + Math.sin(rot) * inner);
      rot += step;
    }
    ctx.lineTo(cx, cy - outer);
    ctx.closePath();
  }

  /** 点击波纹圆圈 */
  function Ripple(x, y, hue) {
    this.x = x;
    this.y = y;
    this.r = 4;
    this.max = 70 + Math.random() * 40;
    this.life = 1;
    this.hue = hue || 200;
  }

  Ripple.prototype.update = function () {
    this.r += 2.4;
    this.life -= 0.025;
  };

  Ripple.prototype.draw = function (ctx, rainbow) {
    if (this.life <= 0) return;
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.r, 0, Math.PI * 2);
    ctx.strokeStyle = rainbow
      ? hueColor(this.hue, this.life * 0.85)
      : "rgba(140, 210, 255, " + this.life * 0.85 + ")";
    ctx.lineWidth = 2;
    ctx.stroke();
  };

  /**
   * 特效引擎主类
   * settings:
   *   effect   - spark/neon/smoke/star/bubble
   *   density  - 粒子密度
   *   trailLen - 拖尾采样点数
   *   size     - 整体缩放
   *   rainbow  - 是否彩虹变色
   *   clickFx  - 是否启用点击波纹
   */
  function EffectEngine(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.particles = [];
    this.ripples = [];
    this.trail = [];
    // 初始放在屏幕外，避免启动瞬间在 (0,0) 冒粒子
    this.mouse = { x: -9999, y: -9999, px: -9999, py: -9999 };
    this.hue = 180;
    this.running = true;
    this.settings = {
      effect: "spark",
      density: 40,
      trailLen: 18,
      size: 1.0,
      rainbow: true,
      clickFx: true
    };

    this._onResize = this.resize.bind(this);
    window.addEventListener("resize", this._onResize);
    this.resize();
    this._loop = this.loop.bind(this);
    requestAnimationFrame(this._loop);
  }

  EffectEngine.prototype.resize = function () {
    this.canvas.width = window.innerWidth;
    this.canvas.height = window.innerHeight;
  };

  /** 更新鼠标位置并按移动生成粒子 */
  EffectEngine.prototype.setMouse = function (x, y) {
    this.mouse.px = this.mouse.x;
    this.mouse.py = this.mouse.y;
    this.mouse.x = x;
    this.mouse.y = y;
    this.spawnFromMove();
  };

  /** 在指定位置触发点击波纹 + 粒子爆发 */
  EffectEngine.prototype.clickAt = function (x, y) {
    if (!this.settings.clickFx) return;
    this.ripples.push(new Ripple(x, y, this.hue));
    var burst = Math.floor(this.settings.density * 0.35);
    for (var i = 0; i < burst; i++) {
      this.particles.push(
        new Particle(x, y, {
          size: 5 * this.settings.size,
          spread: 6,
          lift: 1,
          decay: 0.018,
          hue: this.hue + i * 8,
          shape: this.settings.effect === "star" ? "star" : "circle"
        })
      );
    }
  };

  /** 根据当前特效类型与移动速度生成拖尾粒子 */
  EffectEngine.prototype.spawnFromMove = function () {
    var mx = this.mouse.x;
    var my = this.mouse.y;
    if (mx < -1000) return;

    var dx = mx - this.mouse.px;
    var dy = my - this.mouse.py;
    var speed = Math.sqrt(dx * dx + dy * dy);
    // 移动越快生成越多
    var count = Math.max(1, Math.floor((this.settings.density / 40) * (1 + speed * 0.08)));

    this.trail.push({ x: mx, y: my, hue: this.hue });
    if (this.trail.length > this.settings.trailLen) {
      this.trail.shift();
    }

    var effect = this.settings.effect;
    for (var i = 0; i < count; i++) {
      var opts = {
        size: 3.5 * this.settings.size,
        hue: this.hue + Math.random() * 40,
        decay: 0.02 + Math.random() * 0.025
      };

      if (effect === "spark") {
        opts.spread = 2.2;
        opts.lift = 0.4;
      } else if (effect === "smoke") {
        opts.spread = 0.8;
        opts.lift = 1.2;
        opts.size = 7 * this.settings.size;
        opts.decay = 0.012;
      } else if (effect === "star") {
        opts.shape = "star";
        opts.spread = 1.5;
        opts.size = 5 * this.settings.size;
      } else if (effect === "neon") {
        opts.spread = 0.4;
        opts.size = 2.2 * this.settings.size;
        opts.decay = 0.035;
      } else if (effect === "bubble") {
        opts.spread = 1.1;
        opts.lift = -1.5; // 负 lift = 向上漂
        opts.size = 6 * this.settings.size;
        opts.decay = 0.015;
      }

      this.particles.push(new Particle(mx, my, opts));
    }

    this.hue += 2.5;
  };

  EffectEngine.prototype.clearFrame = function () {
    // 必须 clearRect，不能用半透明黑覆盖，否则透明窗口会逐渐发灰
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  };

  /** 绘制路径拖尾；霓虹模式使用双层描边+发光 */
  EffectEngine.prototype.drawTrail = function () {
    var trail = this.trail;
    if (trail.length < 2) return;
    var ctx = this.ctx;
    var rainbow = this.settings.rainbow;

    if (this.settings.effect === "neon") {
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (var pass = 0; pass < 2; pass++) {
        ctx.beginPath();
        for (var i = 0; i < trail.length; i++) {
          var p = trail[i];
          if (i === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        }
        ctx.strokeStyle = rainbow
          ? hueColor(trail[trail.length - 1].hue, pass === 0 ? 0.25 : 0.85)
          : "rgba(100, 200, 255, " + (pass === 0 ? 0.25 : 0.85) + ")";
        ctx.lineWidth = (pass === 0 ? 14 : 3) * this.settings.size;
        ctx.shadowBlur = pass === 0 ? 18 : 0;
        ctx.shadowColor = rainbow ? hueColor(this.hue, 0.8) : "rgba(100, 200, 255, 0.8)";
        ctx.stroke();
      }
      ctx.shadowBlur = 0;
      return;
    }

    ctx.beginPath();
    for (var j = 0; j < trail.length; j++) {
      var t = trail[j];
      if (j === 0) ctx.moveTo(t.x, t.y);
      else ctx.lineTo(t.x, t.y);
    }
    ctx.strokeStyle = rainbow
      ? hueColor(this.hue, 0.35)
      : "rgba(140, 210, 255, 0.35)";
    ctx.lineWidth = 2 * this.settings.size;
    ctx.lineCap = "round";
    ctx.stroke();
  };

  /**
   * 自定义准星光标。
   * 穿透模式下系统光标会被隐藏，因此必须由画布绘制可视指针。
   */
  EffectEngine.prototype.drawCursorGlow = function () {
    if (this.mouse.x < -1000) return;
    var ctx = this.ctx;
    var x = this.mouse.x;
    var y = this.mouse.y;
    var s = this.settings.size;
    var radius = 36 * s;
    var color = this.settings.rainbow ? hueColor(this.hue, 0.95) : "rgba(120, 220, 255, 0.95)";
    var soft = this.settings.rainbow ? hueColor(this.hue, 0.35) : "rgba(80, 200, 255, 0.35)";

    // 外圈光晕
    var g = ctx.createRadialGradient(x, y, 0, x, y, radius);
    g.addColorStop(0, this.settings.rainbow ? hueColor(this.hue, 0.55) : "rgba(80, 200, 255, 0.55)");
    g.addColorStop(0.45, soft);
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();

    // 十字准星
    var arm = 14 * s;
    var gap = 4 * s;
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1.5, 2 * s);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(x - arm, y);
    ctx.lineTo(x - gap, y);
    ctx.moveTo(x + gap, y);
    ctx.lineTo(x + arm, y);
    ctx.moveTo(x, y - arm);
    ctx.lineTo(x, y - gap);
    ctx.moveTo(x, y + gap);
    ctx.lineTo(x, y + arm);
    ctx.stroke();

    ctx.beginPath();
    ctx.strokeStyle = "rgba(255,255,255,0.9)";
    ctx.lineWidth = Math.max(1, 1.2 * s);
    ctx.arc(x, y, 6 * s, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.fillStyle = color;
    ctx.arc(x, y, 2.2 * s, 0, Math.PI * 2);
    ctx.fill();
  };

  /** 主渲染循环 */
  EffectEngine.prototype.loop = function () {
    if (!this.running) return;
    this.clearFrame();
    this.drawTrail();
    this.drawCursorGlow();

    for (var i = this.particles.length - 1; i >= 0; i--) {
      var p = this.particles[i];
      p.update();
      p.draw(this.ctx, this.settings.rainbow);
      if (p.life <= 0) this.particles.splice(i, 1);
    }

    for (var r = this.ripples.length - 1; r >= 0; r--) {
      var ripple = this.ripples[r];
      ripple.update();
      ripple.draw(this.ctx, this.settings.rainbow);
      if (ripple.life <= 0 || ripple.r > ripple.max) this.ripples.splice(r, 1);
    }

    // 限制粒子上限，避免长时间高速移动卡顿
    if (this.particles.length > 600) {
      this.particles.splice(0, this.particles.length - 600);
    }

    requestAnimationFrame(this._loop);
  };

  EffectEngine.prototype.setEffect = function (name) {
    this.settings.effect = name;
    this.trail = [];
  };

  EffectEngine.prototype.destroy = function () {
    this.running = false;
    window.removeEventListener("resize", this._onResize);
  };

  global.EffectEngine = EffectEngine;
})(window);

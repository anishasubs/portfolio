/* The clay Anisha that looks wherever the cursor goes.
   Blends nine head poses along precomputed motion, on a WebGL canvas.
   Usage: Her.mount(canvasElement). Falls back to the <img> behind the canvas. */
(function () {
  'use strict';
  var VS = 'attribute vec2 p;varying vec2 v;void main(){v=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}';
  var FS = [
    'precision highp float;varying vec2 v;',
    'uniform sampler2D A,B,C,D,K,F;uniform vec2 st;uniform vec2 cell;uniform float R,blink;uniform vec2 look;',
    // edge i of 12, dir 0 forward / 1 backward, tiles laid out 4 x 6
    'vec2 fl(float i,float d,vec2 q){float n=i*2.+d;vec2 o=vec2(mod(n,4.),floor(n/4.));',
    ' q=clamp(q,.004,.996);return (texture2D(F,(o+q)/vec2(4.,6.)).rg*255.-128.)/127.*R;}',
    'vec2 t0(vec2 f,vec2 b,float t){return -(1.-t)*t*f+t*t*b;}',
    'vec2 t1(vec2 f,vec2 b,float t){return (1.-t)*(1.-t)*f-t*(1.-t)*b;}',
    'float w(float t){return smoothstep(.2,.8,t);}',
    'vec4 row(sampler2D L,sampler2D M,float e,vec2 q){vec2 f=fl(e,0.,q),b=fl(e,1.,q);',
    ' return mix(texture2D(L,q+t0(f,b,st.x)),texture2D(M,q+t1(f,b,st.x)),w(st.x));}',
    'void main(){',
    ' float e=6.+cell.y*3.+cell.x;',
    ' vec2 f=mix(fl(e,0.,v),fl(e+1.,0.,v),st.x),b=mix(fl(e,1.,v),fl(e+1.,1.,v),st.x);',
    ' vec4 top=row(A,B,cell.y*2.+cell.x,v+t0(f,b,st.y));',
    ' vec4 bot=row(C,D,(cell.y+1.)*2.+cell.x,v+t1(f,b,st.y));',
    ' vec4 c=mix(top,bot,w(st.y));',
    // the blink only ever covers the eyes
    // and is carried along with the head turn, so she can blink at any angle
    ' if(blink>0.){',
    '  vec2 q=v+(look.x<0.?fl(2.,0.,v)*-look.x:fl(3.,1.,v)*look.x)+(look.y<0.?fl(7.,0.,v)*-look.y:fl(10.,1.,v)*look.y);',
    '  vec2 g=(q-vec2(.5,.385))/vec2(.17,.055);float m=1.-smoothstep(.75,1.,length(g));',
    '  c=mix(c,texture2D(K,q),blink*m);}',
    ' gl_FragColor=c;}'
  ].join('\n');

  function load(src) {
    return new Promise(function (ok, no) {
      var i = new Image(); i.onload = function () { ok(i); }; i.onerror = no; i.src = src;
    });
  }

  var held = null;
  // Hold her gaze somewhere for a moment, whatever the cursor is doing
  function glance(x, y, ms) { held = { x: x, y: y, until: performance.now() + ms }; }

  function mount(canvas) {
    var data = window.HER_DATA;
    var opt = { alpha: true, premultipliedAlpha: true, antialias: false };
    var gl2 = data && canvas.getContext('webgl2', opt);
    var gl = gl2 || (data && canvas.getContext('webgl', opt));
    if (!gl) return;
    Promise.all(data.poses.concat(data.blink, data.flow).map(load)).then(function (imgs) {
      var pr = gl.createProgram();
      [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]].forEach(function (s) {
        var o = gl.createShader(s[0]); gl.shaderSource(o, s[1]); gl.compileShader(o);
        if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(o));
        gl.attachShader(pr, o);
      });
      gl.linkProgram(pr);
      if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return;
      gl.useProgram(pr);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      var loc = gl.getAttribLocation(pr, 'p');
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      var u = {}; ['A', 'B', 'C', 'D', 'K', 'F', 'st', 'cell', 'R', 'blink', 'look'].forEach(function (n) { u[n] = gl.getUniformLocation(pr, n); });
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      var tex = imgs.map(function (im, i) {
        var t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, i < 10);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im);
        // mipmaps keep her crisp when she is drawn small, as on phones
        if (gl2 && i < 10) gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl2 && i < 10 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        return t;
      });
      ['A', 'B', 'C', 'D', 'K', 'F'].forEach(function (n, i) { gl.uniform1i(u[n], i); });
      gl.uniform1f(u.R, data.range);
      function bind(unit, t) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); }
      bind(4, tex[9]); bind(5, tex[10]);

      // x, y: where she looks. 0,0 is straight at you, 1 is a drawn pose, and
      // a little past 1 carries the same motion further for a wider turn.
      function draw(x, y, blink) {
        var s = Math.round(canvas.clientWidth * Math.min(2, window.devicePixelRatio || 1)) || 640;
        if (canvas.width !== s) { canvas.width = canvas.height = s; gl.viewport(0, 0, s, s); }
        var cx = x < 0 ? 0 : 1, cy = y < 0 ? 0 : 1;
        bind(0, tex[cy * 3 + cx]); bind(1, tex[cy * 3 + cx + 1]);
        bind(2, tex[cy * 3 + 3 + cx]); bind(3, tex[cy * 3 + 4 + cx]);
        gl.uniform2f(u.st, x + 1 - cx, y + 1 - cy);
        gl.uniform2f(u.cell, cx, cy);
        gl.uniform1f(u.blink, blink);
        gl.uniform2f(u.look, x, y);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }

      var WIDE = 1.3, vx = 0, vy = 0;
      var tx = 0, ty = 0, x = 0, y = 0, last = -1e9, start = performance.now(), nextBlink = start + 2500, prev = start, dirty = true;
      var still = matchMedia('(prefers-reduced-motion: reduce)').matches;
      function aim(e) {
        var r = canvas.getBoundingClientRect();
        // eyes sit about 38% down the picture
        var dx = e.clientX - (r.left + r.width * .5), dy = e.clientY - (r.top + r.height * .385);
        tx = Math.max(-WIDE, Math.min(WIDE, dx / (r.width * .7)));
        ty = Math.max(-1.1, Math.min(1.1, dy / (r.height * .55)));
        last = performance.now();
      }
      // Phones: follow the finger itself, because pointer events stop as soon as the page scrolls.
      // The whole screen maps to her full range, so the edges are as far as she turns.
      function follow(e) {
        var f = e.touches[0]; if (!f) return;
        var r = canvas.getBoundingClientRect(), W = window.innerWidth, H = window.innerHeight;
        var ex = r.left + r.width * .5, ey = Math.max(H * .2, Math.min(H * .8, r.top + r.height * .385));
        tx = Math.max(-WIDE, Math.min(WIDE, (f.clientX - ex) / (W * .4)));
        var dy = f.clientY - ey;
        ty = Math.max(-1.1, Math.min(1.1, dy / ((dy < 0 ? ey : H - ey) * .85)));
        last = performance.now();
      }
      // finger lifted: hold the look a moment, then go back to glancing around
      function lift(e) { if (!e.touches.length) last = performance.now() - 4500; }
      function mouse(e) { if (e.pointerType !== 'touch') aim(e); }
      window.addEventListener('pointermove', mouse, { passive: true });
      window.addEventListener('pointerdown', mouse, { passive: true });
      window.addEventListener('touchstart', follow, { passive: true });
      window.addEventListener('touchmove', follow, { passive: true });
      window.addEventListener('touchend', lift, { passive: true });
      window.addEventListener('touchcancel', lift, { passive: true });
      document.documentElement.addEventListener('mouseleave', function () { tx = ty = 0; });

      function tick(now) {
        requestAnimationFrame(tick);
        if (!canvas.clientWidth || document.hidden) return;
        var dt = Math.min(.05, (now - prev) / 1000); prev = now;
        // With no cursor yet (phones, first load) she glances around by herself
        if (!still && now - last > 6000) {
          var a = (now - start) / 1000;
          tx = Math.sin(a * .7) * .9; ty = Math.sin(a * .43) * .4;
        }
        var gx = tx, gy = ty;
        if (held && now < held.until) { gx = held.x; gy = held.y; }
        // a soft spring: she starts gently, arrives, and settles
        for (var n = 0; n < 2; n++) {
          var h = dt / 2;
          vx += ((gx - x) * 70 - vx * 13) * h; vy += ((gy - y) * 70 - vy * 13) * h;
          x += vx * h; y += vy * h;
        }
        x = Math.max(-WIDE - .05, Math.min(WIDE + .05, x)); y = Math.max(-1.15, Math.min(1.15, y));
        var b = 0;
        if (!still && now > nextBlink) {
          var q = (now - nextBlink) / 190;
          if (q >= 1) nextBlink = now + 2600 + Math.random() * 3200;
          else b = Math.sin(q * Math.PI);
        }
        draw(x, y, b);
        // the whole figure leans a touch into the turn, and breathes
        var breath = still ? 0 : Math.sin((now - start) / 1000 * 1.5) * .004;
        canvas.style.transform = 'perspective(1400px) rotateY(' + (still ? 0 : x * 5).toFixed(2) + 'deg) rotateX(' + (still ? 0 : -y * 2).toFixed(2) + 'deg) scale(' + (1 + breath * .4).toFixed(5) + ',' + (1 + breath).toFixed(5) + ')';
        if (dirty) { dirty = false; canvas.classList.add('ready'); if (canvas.previousElementSibling) canvas.previousElementSibling.style.visibility = 'hidden'; }
      }
      canvas.herDraw = draw;
      requestAnimationFrame(tick);
    }).catch(function () { /* the still picture stays */ });
  }
  window.Her = { mount: mount, glance: glance };
})();

// Turns skin to clear glass: the room bends through it, and her own light and shade
// become shine and soft reflections, so her shape still reads. Runs on the graphics chip.
const HEAD = `#version 300 es
precision highp float;
in vec2 v; out vec4 o;
uniform sampler2D a, b, c, d, e2, f2, g2, h2;
uniform vec2 px; uniform float w; uniform vec3 tint;
float lum(vec3 q) { return dot(q, vec3(.3, .59, .11)); }
// How much a spot is glass. q: its colour, k: the fitted outline, m: [skin, must hide, leave alone, anyone].
float base(vec3 q, vec2 k, vec4 m) { return smoothstep(.22, .46, k.x * lum(q) + k.y) * smoothstep(.04, .2, m.r); }
// Clothes by colour: nothing bare is greener or bluer than the skin round it. n, f: skin colours near and further off.
vec2 cloth(vec3 q, vec4 m, vec4 n, vec4 f) {
  vec4 s = n + f * .15; vec3 r = (q + .02) / (s.rgb / max(s.a, .001) + .02); float l = lum(r);
  float hue = max(r.g, r.b * .92) / max(r.r, .001), pink = smoothstep(1.38, 1.6, r.b / max(r.g, .001)) * smoothstep(.1, .35, m.a - m.r);
  float known = smoothstep(.01, .04, s.a);
  float bright = max(smoothstep(1.16, 1.34, hue), pink) * smoothstep(.2, .4, l), black = smoothstep(.2, .32, l);
  // Black may be hair: only by the outline, and never near her bum (.59 in m.g).
  black = max(black, smoothstep(.02, .3, m.g) * (1. - smoothstep(.62, .68, m.g)));
  float dark = (1. - black) * smoothstep(.3, .55, m.a - m.r);
  return known * vec2(max(bright, dark), smoothstep(.98, 1.08, hue) * max(smoothstep(.2, .32, l), smoothstep(.62, .68, m.g))); // [surely, maybe]
}
// All of it: skin, spots beside it that have its colour, and what must be hidden.
float glass(vec3 q, vec2 k, vec4 m, vec4 n, vec4 f, vec3 behind) {
  if (m.r <= .04 && m.g <= .05 && n.a <= .1) return 0.; // nobody near: what follows would say the same
  vec3 d = q - n.rgb / max(n.a, .02); float l = lum(d);
  float alike = 1. - smoothstep(.06, .11, length(vec2(l * .5, length(d - l) * 1.8)));
  float skin = max(base(q, k, m), smoothstep(.1, .3, n.a) * alike * (1. - smoothstep(.15, .5, m.b)));
  // Where she may be (.11 in m.g): what has the colour of her skin nearby, in any light.
  if (m.g > .05) {
    vec3 far = f.rgb / max(f.a, .005), dq = q / max(lum(q), .02) - far / max(lum(far), .02); float light = lum(q) / max(lum(far), .02);
    float same = (1. - smoothstep(.09, .15, length(dq))) * smoothstep(.3, .45, light) * (1. - smoothstep(1.5, 1.9, light)) * smoothstep(.01, .04, f.a);
    same *= max(smoothstep(.1, .2, length(q - behind)), smoothstep(.12, .15, m.g)); // not the room itself, unless in a box (.16)
    skin = max(skin, smoothstep(.05, .1, m.g) * same);
  }
  // Eyes and lips are not skin-coloured, but go with the face (.16 in m.b).
  float face = smoothstep(.06, .14, m.b) * (1. - smoothstep(.2, .3, m.b)) * smoothstep(.6, .85, m.r);
  skin = max(skin, face);
  vec2 c = cloth(q, m, n, f);
  float worn = c.x * (1. - face), dressed = max(worn, c.y * smoothstep(.75, .95, m.a - m.r));
  // A part that must be hidden (1) is, whatever it looks like. Below that, clothes over it may stay.
  return max(skin * (1. - worn), max(smoothstep(.8, .95, m.g), smoothstep(.2, .6, m.g) * (1. - dressed)));
}
`;
const SHAPE = `#version 300 es
out vec2 v; void main() { v = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.; gl_Position = vec4(v * 2. - 1., 0, 1); }`;
const PASSES = {
  // Snap the small outline to the edges in the picture (a guided filter).
  pack: 'void main() { float i = lum(texture(a, v).rgb), p = texture(b, v).r; o = vec4(i, p, i * p, i * i); }',
  fit: 'void main() { vec4 m = texture(a, v); float k = (m.z - m.x * m.y) / (m.w - m.x * m.x + .001); o = vec4(k, m.y - k * m.x, 0, 0); }',
  blur: `void main() { vec4 s = vec4(0); float n = 0.;
    for (int i = -7; i <= 7; i++) { float x = float(i) * .36, g = exp(-.5 * x * x); s += texture(a, v + px * x * w) * g; n += g; } o = s / n; }`,
  tone: `void main() { vec3 q = texture(a, v).rgb; vec4 m = texture(c, v); float s = base(q, texture(b, v).rg, m); o = vec4(q * s, s); }`,
  crowd: 'void main() { o = vec4(texture(c, v).a); }',
  // What is glass, and how bright she is there.
  skin: `void main() { vec3 q = texture(a, v).rgb; vec4 m = texture(c, v);
    float s = glass(q, texture(b, v).rg, m, texture(d, v), texture(e2, v), texture(f2, v).rgb); o = vec4(s, lum(q) * s, m.g, 0); }`,
  // Her light and shade, 1 = as bright as the skin round it. Where a part is hidden only the
  // broad shape is used (from g2), so no detail of it is left.
  form: `void main() { vec4 n = texture(a, v), r = texture(b, v), f = texture(c, v), i = texture(d, v), g = texture(g2, v);
    float all = f.g / max(f.r, .02), big = g.g / max(g.r, .03); big = all + (big - all) * 1.5;
    float hide = smoothstep(.02, .2, r.b);
    float fine = mix(i.g / max(i.r, .05), big, hide), mid = mix(n.g / max(n.r, .05), big, hide);
    o = vec4(fine / max(all, .04), mid / max(all, .04), smoothstep(.25, .75, r.r), smoothstep(.3, .95, f.r)); }`,
  show: `
  vec3 room(vec2 p) { p = clamp(p, .002, .998); return mix(texture(a, p).rgb, texture(e2, p).rgb, smoothstep(.02, .15, texture(h2, p).r)); }
  void main() { vec3 q = texture(a, v).rgb;
    float s = glass(q, texture(b, v).rg, texture(c, v), texture(f2, v), texture(g2, v), texture(e2, v).rgb);
    vec4 h = texture(d, v);
    float wide = max(fwidth(h.r), .0015), band = h.a + (h.r - 1.) * .55, soft = max(fwidth(band) * 1.5, .004);
    if (s <= 0.) { o = vec4(q, 1); return; } // the rest is only for glass (fwidth must come before this)
    vec4 x1 = texture(d, v + vec2(px.x * 3., 0)), x0 = texture(d, v - vec2(px.x * 3., 0)), y1 = texture(d, v + vec2(0, px.y * 3.)), y0 = texture(d, v - vec2(0, px.y * 3.));
    vec4 gx = (x1 - x0) / (6. * px.x), gy = (y1 - y0) / (6. * px.x);
    vec2 up = vec2(1, px.y / px.x);
    // Bent most at her edges, like a full glass bottle, and a little by her curves.
    vec2 dome = vec2(gx.b * .012 + gx.a * .045, gy.b * .012 + gy.a * .045), curve = vec2(gx.g, gy.g);
    vec2 bend = dome + curve * .03; bend *= min(1., .2 / max(length(bend), .001));
    vec3 r = room(v - bend * up);
    // The room behind the camera, seen in her curves.
    vec2 turn = curve * .16 + dome * 1.5; turn *= min(1., .45 / max(length(turn), .001));
    vec3 back = room(vec2(1. - v.x, v.y) + turn * up);
    // Warm colours of the room (an orange chair, a wooden floor) would look like bare skin through grey glass.
    float l = lum(r); r = mix(r, vec3(l), .3 + .6 * smoothstep(.04, .2, r.r - r.b));
    back = mix(back, vec3(lum(back)), .8 * smoothstep(.04, .2, back.r - back.b));
    r = mix(r, vec3(.84, .91, .92) * (.34 + .72 * l), .4) + .06;
    r = 1. - (1. - r) * (1. - (.22 + .24 * smoothstep(.1, .7, lum(back))) * mix(back, vec3(lum(back)), .3));
    // Shade: folds, under the chest, between the legs.
    r *= 1. - .42 * (1. - smoothstep(.45, .95, h.g));
    r *= 1. - .25 * (1. - smoothstep(.45, .85, h.r));
    // The rim: a thick glass edge, dark outside, bright, then softly dark again.
    float e = h.b, in1 = h.a;
    r *= 1. - .45 * exp(-pow((e - .4) / .22, 2.)) - .3 * smoothstep(.9, 1., e) * (1. - smoothstep(.1, .62, in1));
    r = mix(r, vec3(.96, .97, .98), .72 * exp(-pow((e - .78) / .13, 2.)));
    // Shine: hard-edged where she catches the light, with a few thin streaks beside it.
    float steep = length(curve);
    float lit = smoothstep(-.1, .7, dot(curve / max(steep, .001), vec2(.8, -.6)));
    float shine = smoothstep(1.14, 1.14 + max(.02, wide * 1.5), h.r) * smoothstep(.75, .98, e);
    float line = (1. - smoothstep(.6, 1.7, abs(h.r - 1.05) / wide)) * smoothstep(1.5, 4., steep) + (1. - smoothstep(.6, 1.7, abs(h.r - .76) / wide)) * smoothstep(2.5, 6., steep) * .7;
    // A long window's light down her left side, shaped by her curves.
    float strip = smoothstep(.70, .70 + soft, band) * (1. - smoothstep(.86, .86 + soft, band)) * smoothstep(.3, 1.1, gx.a) * smoothstep(.85, 1., e);
    r = mix(r, vec3(1), strip * .62);
    r = mix(r, vec3(1), max(shine * .96, clamp(line, 0., 1.) * lit * .8 * smoothstep(.8, 1., e)));
    o = vec4(mix(q, r, s), 1); }`,
};

// For the Solid style: `tint` all over her. The outline from the model is smoothed (b), fitted to the edges
// in the picture (d), and never smaller than it was (c).
PASSES.solid = `void main() { vec3 q = texture(a, v).rgb; float even = texture(b, v).g, was = texture(c, v).r; vec2 k = texture(d, v).rg;
  float s = max(smoothstep(.4, .6, k.x * lum(q) + k.y), max(smoothstep(.3, .48, even), smoothstep(.45, .7, was)));
  o = vec4(mix(q, tint, s), 1); }`;

/** null if this graphics chip cannot do it. */
export function createGlass() {
  const gl = new OffscreenCanvas(1, 1).getContext('webgl2', { alpha: false, antialias: false, depth: false, preserveDrawingBuffer: true });
  if (!gl || !(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'))) return null;
  const shader = (type, text) => { const s = gl.createShader(type); gl.shaderSource(s, text); gl.compileShader(s); return s; };
  const vs = shader(gl.VERTEX_SHADER, SHAPE);
  const progs = {};
  for (const [name, body] of Object.entries(PASSES)) {
    const p = gl.createProgram();
    gl.attachShader(p, vs);
    gl.attachShader(p, shader(gl.FRAGMENT_SHADER, HEAD + body));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      if (gl.isContextLost()) return null;
      throw new Error(`Glass shader ${name}: ${gl.getProgramInfoLog(p)}`);
    }
    gl.useProgram(p);
    ['a', 'b', 'c', 'd', 'e2', 'f2', 'g2', 'h2'].forEach((k, i) => gl.uniform1i(gl.getUniformLocation(p, k), i));
    progs[name] = { p, px: gl.getUniformLocation(p, 'px'), w: gl.getUniformLocation(p, 'w'), tint: gl.getUniformLocation(p, 'tint') };
  }
  const texture = () => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    return t;
  };
  const frame = texture();
  const mask = texture();
  const plate = texture();
  let lastRoom = null;
  let size = '';
  let sw = 0;
  let sh = 0;
  const spare = {}; // name -> { t, f, w, h }
  const ROUGH = ['mean', 'fit', 'tone', 'wide', 'crowd', 'near', 'rim', 'broad', 'far', 'rough']; // already soft: half the size is plenty, and four times quicker
  const target = (name) => {
    if (spare[name]) return spare[name];
    const w = ROUGH.includes(name) ? Math.ceil(sw / 2) : sw;
    const h = ROUGH.includes(name) ? Math.ceil(sh / 2) : sh;
    const t = texture();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    const f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    spare[name] = { t, f, w, h };
    return spare[name];
  };
  const pass = (name, from, to, px = [1 / sw, 1 / sh], w = 0) => {
    const out = to && target(to);
    gl.bindFramebuffer(gl.FRAMEBUFFER, out ? out.f : null);
    gl.viewport(0, 0, out ? out.w : gl.canvas.width, out ? out.h : gl.canvas.height);
    gl.useProgram(progs[name].p);
    from.forEach((t, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, typeof t === 'string' ? target(t).t : t); });
    gl.uniform2f(progs[name].px, ...px);
    gl.uniform1f(progs[name].w, w);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  /** `share`: how wide the blur is, as a part of the picture's width. */
  const blur = (from, to, share) => {
    const half = ROUGH.includes(to) ? 'rough' : 'half';
    pass('blur', [from], half, [1 / sw, 0], share * sw);
    pass('blur', [half], to, [0, 1 / sh], share * sw);
  };
  const load = (t, source, n, m = n) => {
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, !n);
    if (n) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, n, m, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  };
  const fit = (W, H) => {
    if (size === `${W}x${H}`) return;
    size = `${W}x${H}`;
    gl.canvas.width = W;
    gl.canvas.height = H;
    const k = Math.min(1, 640 / Math.max(W, H));
    sw = Math.round(W * k);
    sh = Math.round(H * k);
    for (const [name, { t, f }] of Object.entries(spare)) { gl.deleteTexture(t); gl.deleteFramebuffer(f); delete spare[name]; }
  };
  return {
    isContextLost: () => gl.isContextLost(),
    end: () => gl.getExtension('WEBGL_lose_context')?.loseContext(),
    /**
     * Draws `picture` with glass where `where` says: n x n sets of [skin, must
     * hide, leave alone, anyone], bottom row first. `same`: the room is as it was last time.
     * Returns a canvas.
     */
    draw(picture, W, H, room, same, where, n) {
      fit(W, H);
      const unit = Math.min(1, H / W); // sideways clips: measure by the short side
      load(frame, picture);
      load(mask, where, n);
      if (room !== lastRoom || !same) { load(plate, room); lastRoom = room; }
      pass('pack', [frame, mask], 'pack');
      blur('pack', 'mean', 0.007 * unit);
      pass('fit', ['mean'], 'fit');
      blur('fit', 'fit', 0.005 * unit);
      pass('tone', [frame, 'fit', mask], 'tone');
      blur('tone', 'tone', 0.013 * unit);
      blur('tone', 'wide', 0.05 * unit);
      pass('crowd', [frame, 'fit', mask], 'crowd');
      blur('crowd', 'crowd', 0.006 * unit);
      pass('skin', [frame, 'fit', mask, 'tone', 'wide', plate], 'skin');
      blur('skin', 'edge', 0.005 * unit);
      blur('skin', 'near', 0.012 * unit);
      blur('near', 'rim', 0.010 * unit);
      blur('rim', 'broad', 0.022 * unit);
      blur('broad', 'far', 0.07 * unit);
      pass('form', ['near', 'rim', 'far', 'edge', 'edge', 'edge', 'broad'], 'form');
      blur('form', 'form', 0.0025 * unit);
      pass('show', [frame, 'fit', mask, 'form', plate, 'tone', 'wide', 'crowd'], null);
      return gl.canvas;
    },
    /** Draws `picture` with `colour` where `where` (n x m sets of four, the first counts) says. Returns a canvas. */
    fill(picture, W, H, where, n, m, colour) {
      fit(W, H);
      const unit = Math.min(1, H / W);
      load(frame, picture);
      load(mask, where, n, m);
      pass('pack', [frame, mask], 'pack');
      blur('pack', 'mean', 0.007 * unit);
      pass('fit', ['mean'], 'fit');
      blur('fit', 'fit', 0.003 * unit);
      gl.useProgram(progs.solid.p);
      gl.uniform3f(progs.solid.tint, ...colour);
      pass('solid', [frame, 'mean', mask, 'fit'], null);
      return gl.canvas;
    },
  };
}

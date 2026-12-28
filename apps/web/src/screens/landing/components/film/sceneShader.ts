// The living picture: one fragment shader over the landing's own picture files. Nothing in it is a drawing of
// its own except the open night sky; it lights the lamps, moves the leaves, the steam, the dust and the
// stars, closes the eyes and lets snow or morning into the window at the places sceneLayouts names.
// Everything that moves comes back to its start every 12 seconds (TURN), snow aside.

export const sceneVertexShader = `
attribute vec2 corner;
varying vec2 vUv;
void main() {
  vUv = vec2(corner.x * .5 + .5, .5 - corner.y * .5);
  gl_Position = vec4(corner, 0., 1.);
}
`;

export const sceneFragmentShader = `
precision highp float;
varying vec2 vUv;
uniform sampler2D uPicture;
uniform vec2 uCanvas, uSize, uBlink, uPointer;
uniform float uBox, uOverscan, uUnit, uTime, uSnowTime, uFlicker;
uniform vec2 uLampLeft, uLampRight, uMoon, uEarLeft, uEarRight, uMug, uWindowFrom, uWindowTo, uFloor, uSides;
uniform vec2 uHeadLeft, uHeadRight, uLeavesLeft, uLeavesRight, uCenter, uBook;
uniform vec4 uEyes[4];
uniform float uZoom, uSky, uOnLeft, uOnRight, uSound, uScrim, uDim, uCloud, uDawn, uScreen, uSnow, uRise;

const float TURN = .5235987756;

float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float near(vec2 p, vec2 center, float reach) { vec2 d = (p - center) / reach; return exp(-dot(d, d)); }
float glow(vec2 p, vec2 center, float reach) { return exp(-length(p - center) / reach); }

float inWindow(vec2 p) {
  vec2 w = smoothstep(uWindowFrom - 20. * uUnit, uWindowFrom + 8. * uUnit, p)
    * (1. - smoothstep(uWindowTo - 8. * uUnit, uWindowTo + 20. * uUnit, p));
  return w.x * w.y;
}

// 0 far (the window) to 1 near (the floor and the two sides).
float depth(vec2 p) {
  float ground = smoothstep(uFloor.x, uFloor.y, p.y);
  float left = 1. - smoothstep(0., uSides.x, p.x);
  float right = smoothstep(uSides.y, uSize.x, p.x);
  return 1. - (1. - ground * .9) * (1. - left * .75) * (1. - right * .75)
    - .22 * inWindow(p) * (1. - smoothstep(0., .12, uZoom));
}

vec3 openSky(vec2 uv) {
  vec3 c = mix(vec3(.030, .036, .080), vec3(.047, .055, .125), uv.y);
  vec2 q = uv * vec2(uCanvas.x / uCanvas.y, 1.) * 34.;
  vec2 cell = floor(q);
  float n = hash(cell);
  if (n > .86) {
    vec2 star = vec2(hash(cell + 3.), hash(cell + 7.)) * .7 + .15;
    float beat = mod(floor(2. + n * 37.), 5.);
    c += vec3(.75, .80, 1.) * smoothstep(.07, .0, length(fract(q) - star))
      * (.35 + .3 * sin(uTime * TURN * beat + n * 50.));
  }
  return c;
}

vec3 closeEyes(vec3 c, vec2 p) {
  for (int i = 0; i < 4; i++) {
    vec4 eye = uEyes[i];
    float shut = i < 2 ? uBlink.x : uBlink.y;
    vec2 k = (p - eye.xy) / (eye.zw * 1.45);
    float at = 1. - smoothstep(.75, 1.05, length(k));
    if (at > 0. && shut > 0.) {
      vec3 fur = texture2D(uPicture, (p - vec2(0., eye.w * 2.7)) / uSize).rgb;
      c = mix(c, fur, at * smoothstep(.12, -.12, k.y - mix(-1.25, 1.25, shut)));
      float line = abs(k.y - (.05 + .42 * (1. - k.x * k.x)));
      c = mix(c, vec3(.16, .08, .04),
        smoothstep(.2, .08, line) * step(abs(k.x), .92) * smoothstep(.75, 1., shut));
    }
  }
  return c;
}

vec3 outside(vec3 c, vec2 p) {
  float w = inWindow(p);
  float light = dot(c, vec3(.3, .55, .15));
  float moon = length(p - uMoon) / uUnit;
  if (w > .5 && moon > 52. && light > .22) {
    float n = hash(floor(p / (16. * uUnit)));
    c *= 1. + .75 * sin(uTime * TURN * floor(3. + n * 5.) + n * 40.);
  }
  c += vec3(.95, .84, .58) * exp(-max(moon - 30., 0.) / 46.) * .13
    * (1. + .25 * sin(uTime * TURN * 2.)) * step(p.y, uWindowTo.y);
  c *= 1. - .72 * uCloud * (1. - smoothstep(48., 130., moon));
  float top = max(uWindowFrom.y, 0.);
  if (w > 0. && uDawn > 0.) {
    float pane = smoothstep(.075, .135, dot(c, vec3(.1, .3, .6)));
    float y = clamp((p.y - top) / (uWindowTo.y - top), 0., 1.);
    vec3 morning = mix(vec3(.30, .40, .72), vec3(1., .66, .46), pow(y, 1.4));
    c = mix(c, morning * (.8 + .25 * smoothstep(60., 20., moon)), uDawn * w * pane * .92);
  }
  if (w > 0. && uSnow > 0.) {
    for (int i = 0; i < 3; i++) {
      float layer = float(i);
      vec2 q = vec2(
        p.x + sin(uSnowTime * .5 + p.y * .012 / uUnit + layer * 2.) * 9. * uUnit,
        p.y - uSnowTime * (26. + 13. * layer) * uUnit
      ) / ((15. + 7. * layer) * uUnit);
      vec2 cell = floor(q) + layer * 17.;
      vec2 flake = vec2(hash(cell + 3.), hash(cell + 7.)) * .6 + .2;
      c += vec3(.75, .82, 1.) * smoothstep(.13, .0, length(fract(q) - flake))
        * step(.66, hash(cell)) * w * uSnow * .75;
    }
  }
  vec2 sill = vec2((max(uWindowFrom.x, 0.) + uWindowTo.x) * .5, uWindowTo.y + 160. * uUnit);
  return c * (1. + uDawn * vec3(1.5, 1.25, 1.15)
    * exp(-length((p - sill) / (vec2(900., 620.) * uUnit))));
}

vec3 lamps(vec3 c, vec3 picture, vec2 p) {
  float left = 1. - smoothstep(.6, 1.04,
    length((p - uLampLeft - vec2(20., 165.) * uUnit) / (vec2(500., 470.) * uUnit)));
  float right = 1. - smoothstep(.6, 1.04,
    length((p - uLampRight - vec2(-30., 150.) * uUnit) / (vec2(470., 460.) * uUnit)));
  float leftBeat = uFlicker * (.035 * sin(uTime * TURN * 7.) + .025 * sin(uTime * TURN * 11. + 1.));
  float rightBeat = uFlicker * (.03 * sin(uTime * TURN * 5. + 2.) + .025 * sin(uTime * TURN * 13.));
  float light = dot(c, vec3(.3, .55, .15));
  vec3 off = vec3(dot(c, vec3(.3, .5, .2))) * vec3(.17, .22, .40)
    * min(1., .55 + .5 * (1. - light)) + c * .035;
  c = mix(c, off, left * (1. - uOnLeft));
  c = mix(c, off, right * (1. - uOnRight));
  c += vec3(1., .66, .28) * .30 * (
    glow(p, uLampLeft + vec2(6., 14.) * uUnit, 85. * uUnit) * uOnLeft * (1. + leftBeat)
    + glow(p, uLampRight + vec2(-4., 14.) * uUnit, 85. * uUnit) * uOnRight * (1. + rightBeat));
  c *= 1. + (left * uOnLeft * leftBeat + right * uOnRight * rightBeat) * 1.2;
  c += picture * vec3(.42, .72, 1.5) * glow(p, uBook, 95. * uUnit) * 1.15 * uScreen
    + vec3(.25, .42, .95) * glow(p, uBook, 48. * uUnit) * .22 * uScreen;
  return c * (1. + uRise * vec3(.62, .36, .2)
    * exp(-length((p - uLampLeft) / (vec2(1100., 800.) * uUnit))));
}

vec3 dust(vec3 c, vec2 p) {
  for (int i = 0; i < 12; i++) {
    float n = float(i) + 1.;
    bool left = mod(n, 2.) < .5;
    float along = fract(hash(n) + uTime / 12. * floor(1. + hash(n + 9.) * 1.9));
    float aside = 10. + 130. * hash(n + 3.);
    vec2 mote = (left ? uLampLeft : uLampRight)
      + vec2((left ? aside : -aside) + 10. * sin(uTime * TURN * 2. + n), 30. + 165. * along) * uUnit;
    c += vec3(1., .78, .45) * near(p, mote, (1.3 + 1.3 * hash(n + 5.)) * uUnit)
      * .55 * sin(3.1416 * along) * (left ? uOnLeft : uOnRight);
  }
  return c;
}

vec3 steam(vec3 c, vec2 p) {
  float up = (uMug.y - p.y) / (95. * uUnit);
  if (up <= 0. || up >= 1.) return c;
  float x = uMug.x
    + (7. * sin(up * 7. - uTime * TURN * 4.) + 5. * sin(up * 13. - uTime * TURN * 6.)) * uUnit * (.3 + up);
  float thick = exp(-pow((p.x - x) / ((3.5 + 10. * up) * uUnit), 2.)) * sin(3.1416 * up) * .20;
  return c + vec3(1., .9, .75) * thick * (.35 + .65 * uOnRight);
}

vec3 soundRings(vec3 c, vec2 p) {
  if (uSound <= 0.) return c;
  float left = length(p - uEarLeft) / uUnit;
  float right = length(p - uEarRight) / uUnit;
  float offHead = smoothstep(78., 104.,
    length((p - uHeadRight + vec2(0., 14.) * uUnit) / vec2(1.12, 1.)) / uUnit);
  float rings = pow(.5 + .5 * sin(left * .13 - uTime * TURN * 10.), 9.) * exp(-left / 88.)
      * (1. - smoothstep(uEarLeft.x - 40. * uUnit, uEarLeft.x + 70. * uUnit, p.x))
    + pow(.5 + .5 * sin(right * .13 - uTime * TURN * 10.), 9.) * exp(-right / 88.)
      * smoothstep(uEarRight.x - 70. * uUnit, uEarRight.x + 30. * uUnit, p.x);
  return c + vec3(.56, .62, 1.) * rings * offHead * .85 * uSound;
}

void main() {
  if (uSky >= 1.) {
    gl_FragColor = vec4(openSky(vUv), 1.);
    return;
  }
  // The picture covers the box at the canvas's top from its bottom edge, like the first screen's image;
  // what the canvas has below the box mirrors the floor.
  vec2 px = vUv * uCanvas;
  float scale = max(uCanvas.x / uSize.x, uBox / uSize.y) * uOverscan;
  vec2 q = vec2(
    (px.x - uCanvas.x * .5) / scale + uSize.x * .5,
    uSize.y - (uBox - px.y) / scale - (uOverscan - 1.) * .3 * uSize.y / uOverscan
  );
  if (q.y > uSize.y) q.y = 2. * uSize.y - q.y;
  vec2 p = q;
  if (uZoom > 0.) {
    for (int i = 0; i < 4; i++) p = uCenter + (q - uCenter) / (1. + uZoom * (1.9 + 5. * depth(p)));
  }
  p -= uPointer * (depth(p) - .12) * 20. * uUnit;
  // The bears breathe, the leaves sway, and in the cold the right bear shivers.
  float left = near(p, uHeadLeft, 95. * uUnit);
  float right = near(p, uHeadRight, 85. * uUnit);
  p.y += (sin(uTime * TURN * 3.) * 1.5 * left + sin(uTime * TURN * 3. + 1.7) * 1.2 * right) * uUnit;
  p.x += (sin(uTime * TURN) * 1.6 * left + sin(uTime * TURN * 2. + .6) * .9 * right) * uUnit;
  p.x += (near(p, uLeavesLeft, 95. * uUnit) + near(p, uLeavesRight, 95. * uUnit))
    * sin(uTime * TURN * 2. + p.y * .03 / uUnit) * 2.4 * uUnit;
  p.x += sin(uSnowTime * 46.) * .9 * near(p, uHeadRight + vec2(0., 60.) * uUnit, 140. * uUnit)
    * uSnow * uUnit * step(.55, sin(uSnowTime * 1.3));

  vec3 picture = texture2D(uPicture, p / uSize).rgb;
  vec3 c = closeEyes(picture, p);
  c = outside(c, p);
  c = lamps(c, picture, p);
  c = dust(c, p);
  c = steam(c, p);
  c = soundRings(c, p);

  float behindWords = 1. - smoothstep(.12, .62, length((vUv - .5) * vec2(1.25, 1.)));
  c *= 1. - uScrim * (.24 + .46 * behindWords);
  c *= 1. - uDim;
  gl_FragColor = vec4(mix(c, openSky(vUv), uSky), 1.);
}
`;

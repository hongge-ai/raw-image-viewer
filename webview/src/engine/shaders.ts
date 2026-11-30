// A single triangle that covers the whole viewport; every pixel's address comes from gl_FragCoord.
export const FULLSCREEN_VS = `#version 300 es
void main() {
  vec2 corner = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}
`;

// Reads any byte of the file from a one-byte-per-texel texture whose rows are uStride bytes long.
const BYTE_FETCH = `
uniform sampler2D uBytes;
uniform int uStride;
uniform int uByteCount;

int readByte(int offset) {
  offset = clamp(offset, 0, uByteCount - 1);
  return int(floor(texelFetch(uBytes, ivec2(offset % uStride, offset / uStride), 0).r * 255.0 + 0.5));
}
`;

// Turns mono or Bayer samples into a linear RGB image of the same size.
// Modes: 0 grey, 1 each sample in its CFA colour, 2 bilinear, 3 nearest, 4 gradient-corrected (Malvar-He-Cutler).
export const DEMOSAIC_FS = `#version 300 es
precision highp float;
precision highp int;
${BYTE_FETCH}
uniform ivec2 uSize;
uniform int uLineBytes;
uniform int uPacking;
uniform int uBigEndian;
uniform float uValueScale;
uniform vec2 uRange;
uniform vec3 uWb;
uniform int uRSite;
uniform int uBSite;
uniform int uMode;
out vec4 outColor;

float sampleRaw(ivec2 p) {
  p = clamp(p, ivec2(0), uSize - 1);
  float value;
  if (uPacking >= 10) {
    // MIPI stores one high byte per sample, followed by packed low bits.
    int perGroup = uPacking == 12 ? 2 : 4;
    int first = p.x - (p.x % perGroup);
    int base = (first / perGroup) * (uPacking == 10 ? 5 : uPacking == 12 ? 3 : 7);
    int k = p.x - first;
    int trail = base + min(perGroup, uSize.x - first);
    int sharedValue;
    if (uPacking == 10) {
      sharedValue = (readByte(p.y * uLineBytes + trail) >> (2 * k)) & 3;
    } else if (uPacking == 12) {
      sharedValue = (readByte(p.y * uLineBytes + trail) >> (4 * k)) & 15;
    } else {
      int fourth = readByte(p.y * uLineBytes + trail);
      int fifth = readByte(p.y * uLineBytes + trail + 1);
      int sixth = readByte(p.y * uLineBytes + trail + 2);
      sharedValue = k == 0 ? (fourth & 63) : k == 1 ? ((fourth >> 6) | ((fifth & 15) << 2)) : k == 2 ? ((fifth >> 4) | ((sixth & 3) << 4)) : (sixth >> 2);
    }
    int ownByte = readByte(p.y * uLineBytes + base + k);
    value = float((ownByte << (uPacking - 8)) | sharedValue);
  } else if (uPacking == 1) {
    int offset = p.y * uLineBytes + 2 * p.x;
    int first = readByte(offset), second = readByte(offset + 1);
    value = float(uBigEndian == 1 ? (first << 8) | second : first | (second << 8));
  } else {
    value = float(readByte(p.y * uLineBytes + p.x));
  }
  return max((value * uValueScale - uRange.x) / max(uRange.y - uRange.x, 1e-6), 0.0);
}

// 0 = red, 1 = green, 2 = blue
int channel(ivec2 p) {
  int site = ((p.y & 1) << 1) | (p.x & 1);
  return site == uRSite ? 0 : (site == uBSite ? 2 : 1);
}

void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  int ch = channel(p);
  vec3 c;
  if (uMode == 4) {
    // Bilinear plus a correction from the gradient around the pixel, after Malvar, He and Cutler.
    float here = sampleRaw(p);
    float n = sampleRaw(p + ivec2(0, -1)), s = sampleRaw(p + ivec2(0, 1));
    float e = sampleRaw(p + ivec2(1, 0)), w = sampleRaw(p + ivec2(-1, 0));
    float ne = sampleRaw(p + ivec2(1, -1)), nw = sampleRaw(p + ivec2(-1, -1));
    float se = sampleRaw(p + ivec2(1, 1)), sw = sampleRaw(p + ivec2(-1, 1));
    float nn = sampleRaw(p + ivec2(0, -2)), ss = sampleRaw(p + ivec2(0, 2));
    float ee = sampleRaw(p + ivec2(2, 0)), ww = sampleRaw(p + ivec2(-2, 0));
    if (ch == 1) {
      // A green site: red and blue lie on opposite axes.
      bool redAside = channel(p + ivec2(1, 0)) == 0;
      float aside = (4.0 * (w + e) + 5.0 * here - (ww + ee) + 0.5 * (nn + ss) - (ne + nw + se + sw)) / 8.0;
      float above = (4.0 * (n + s) + 5.0 * here - (nn + ss) + 0.5 * (ww + ee) - (ne + nw + se + sw)) / 8.0;
      c = redAside ? vec3(aside, here, above) : vec3(above, here, aside);
    } else {
      // The other colour sits on the diagonals. Each kernel stays exact on any flat colour: the
      // samples of the colour being estimated add up to one and every other colour adds up to zero.
      float diag = ne + nw + se + sw, near = n + s + e + w, far = nn + ss + ee + ww;
      float other = (2.0 * diag - 1.5 * far + 6.0 * here) / 8.0;
      float green = (4.0 * here + 2.0 * near - far) / 8.0;
      c = ch == 0 ? vec3(here, green, other) : vec3(other, green, here);
    }
  } else if (uMode == 3) {
    // Nearest: every missing colour is copied from one neighbouring site.
    float here = sampleRaw(p);
    if (ch == 1) {
      // Left and up already hold one sample of each of the two colours around a green site.
      bool redAside = channel(p + ivec2(1, 0)) == 0;
      float left = sampleRaw(p + ivec2(-1, 0)), up = sampleRaw(p + ivec2(0, -1));
      c = redAside ? vec3(left, here, up) : vec3(up, here, left);
    } else {
      float green = sampleRaw(p + ivec2(0, -1)), other = sampleRaw(p + ivec2(-1, -1));
      c = ch == 0 ? vec3(here, green, other) : vec3(other, green, here);
    }
  } else if (uMode == 2) {
    float here = sampleRaw(p);
    float right = sampleRaw(p + ivec2(1, 0)), left = sampleRaw(p + ivec2(-1, 0));
    float down = sampleRaw(p + ivec2(0, 1)), up = sampleRaw(p + ivec2(0, -1));
    float side = 0.5 * (right + left), vertical = 0.5 * (down + up);
    float diag = 0.25 * (sampleRaw(p + ivec2(1, 1)) + sampleRaw(p + ivec2(-1, -1))
                       + sampleRaw(p + ivec2(1, -1)) + sampleRaw(p + ivec2(-1, 1)));
    if (ch == 0) c = vec3(here, vertical, diag);
    else if (ch == 2) c = vec3(diag, vertical, here);
    else c = channel(p + ivec2(1, 0)) == 0 ? vec3(side, here, vertical) : vec3(vertical, here, side);
    c *= uWb;
  } else if (uMode == 1) {
    float v = sampleRaw(p);
    c = (ch == 0 ? vec3(v, 0.0, 0.0) : ch == 2 ? vec3(0.0, 0.0, v) : vec3(0.0, v, 0.0)) * uWb;
  } else {
    c = vec3(sampleRaw(p));
  }
  outColor = vec4(c, 1.0);
}
`;

// Turns YUV bytes into display-ready RGB. uLayout is 444, 420 or 422; uOrder indexes the byte orders of that layout.
export const YUV_FS = `#version 300 es
precision highp float;
${BYTE_FETCH}
uniform ivec2 uSize;
uniform int uLineBytes;
uniform int uChromaLineBytes;
uniform int uLayout;
uniform int uOrder;
uniform vec2 uLuma;
uniform vec2 uChroma;
uniform vec3 uKv;
uniform vec3 uKu;
out vec4 outColor;

void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  int y, u, v;
  if (uLayout == 444) {
    int base = p.y * uLineBytes + 3 * p.x;
    int first = readByte(base), second = readByte(base + 1), third = readByte(base + 2);
    if (uOrder == 0) { y = first; u = second; v = third; }
    else if (uOrder == 1) { y = first; v = second; u = third; }
    else if (uOrder == 2) { u = first; y = second; v = third; }
    else { v = first; y = second; u = third; }
  } else if (uLayout == 422) {
    // Two neighbouring pixels share one U and one V in a four-byte group.
    int base = p.y * uLineBytes + 4 * (p.x >> 1);
    int a = readByte(base), b = readByte(base + 1), c = readByte(base + 2), d = readByte(base + 3);
    int odd = 2 * (p.x & 1);
    if (uOrder == 8) { y = odd == 0 ? a : c; u = b; v = d; }
    else if (uOrder == 9) { u = a; y = odd == 0 ? b : d; v = c; }
    else if (uOrder == 10) { y = odd == 0 ? a : c; v = b; u = d; }
    else { v = a; y = odd == 0 ? b : d; u = c; }
  } else {
    // Planar or semi-planar: luma first, then chroma at half resolution in both directions.
    y = readByte(p.y * uLineBytes + p.x);
    int row = (p.y >> 1) * uChromaLineBytes + (p.x >> 1);
    int lumaBytes = uLineBytes * uSize.y;
    int chromaBytes = uChromaLineBytes * ((uSize.y + 1) >> 1);
    if (uOrder == 4) { u = readByte(lumaBytes + row); v = readByte(lumaBytes + chromaBytes + row); }
    else if (uOrder == 5) { v = readByte(lumaBytes + row); u = readByte(lumaBytes + chromaBytes + row); }
    else {
      int pair = lumaBytes + (p.y >> 1) * uChromaLineBytes + 2 * (p.x >> 1);
      u = readByte(uOrder == 6 ? pair : pair + 1);
      v = readByte(uOrder == 6 ? pair + 1 : pair);
    }
  }
  // GLSL ES has no implicit int-to-float conversion, so the bytes are converted where they are used.
  float luma = (float(y) / 255.0 - uLuma.x) * uLuma.y;
  vec2 chroma = (vec2(float(u), float(v)) / 255.0 - uChroma.x) * uChroma.y;
  outColor = vec4(clamp(vec3(luma) + uKv * chroma.y + uKu * chroma.x, 0.0, 1.0), 1.0);
}
`;

// Places the image on screen, filtering it down smoothly when zoomed out and keeping pixels crisp
// when zoomed in, then applies the display-only settings.
export const DISPLAY_FS = `#version 300 es
precision highp float;
uniform sampler2D uImage;
uniform sampler2D uLut;
uniform vec2 uImageSize;
uniform vec2 uViewScale;
uniform vec2 uViewOffset;
uniform float uViewportHeight;
uniform float uGain;
uniform float uGamma;
uniform float uLinear;
uniform float uLutIndex;
uniform float uLutCount;
uniform int uClip;
out vec4 outColor;

void main() {
  // gl_FragCoord counts from the bottom; the view is laid out from the top.
  vec2 screen = vec2(gl_FragCoord.x, uViewportHeight - gl_FragCoord.y);
  vec2 imagePos = (screen - uViewOffset) / uViewScale;
  // Sample before branching so the mip level stays well defined along the image edge.
  vec3 c = texture(uImage, clamp(imagePos, vec2(0.0), uImageSize) / uImageSize).rgb * uGain;
  float peak = max(c.r, max(c.g, c.b));
  bool over = uClip == 1 && uLinear > 0.5 && peak >= 1.0;
  bool under = uClip == 1 && uLinear > 0.5 && peak <= 0.0;
  if (uLinear > 0.5) c = pow(max(c, vec3(0.0)), vec3(1.0 / uGamma));
  if (uLutIndex >= 0.0) {
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = texture(uLut, vec2(clamp(l, 0.0, 1.0), (uLutIndex + 0.5) / uLutCount)).rgb;
  }
  if (over) c = vec3(1.0, 0.0, 1.0);
  else if (under) c = vec3(0.1, 0.3, 1.0);
  bool outside = any(lessThan(imagePos, vec2(0.0))) || any(greaterThanEqual(imagePos, uImageSize));
  outColor = outside ? vec4(0.0) : vec4(c, 1.0);
}
`;

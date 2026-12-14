uniform sampler2D uDepth;
uniform vec2 uResolution;
uniform vec2 uClip;
uniform float uFocal;
float distanceToBed(vec2 uv) {
  float z = texture2D(uDepth,uv).r;
  return uClip.x*uClip.y/(uClip.y-z*(uClip.y-uClip.x));
}

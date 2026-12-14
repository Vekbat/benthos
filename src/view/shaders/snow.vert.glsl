attribute vec4 variation;
uniform float uTime;
uniform float uFocal;
uniform float uRange;
varying float vAlpha;
varying float vDepth;
varying float vSize;
void main() {
  vec3 p = position;
  float t = uTime*0.24 + variation.x*35.;
  p.x = mod(p.x+uTime*0.29 + sin(t)*0.48+55.,230.)-55.;
  p.y += cos(t*0.77)*0.72;
  p.z = mod(p.z - uTime*(0.13+variation.w*0.27)+15.,105.)-15.;
  vec4 view = modelViewMatrix*vec4(p,1.);
  gl_Position = projectionMatrix*view;
  vDepth = -view.z;
  float projected = uFocal/max(vDepth,0.3);
  float focus = min(1.,abs(vDepth-uRange)/max(uRange*0.7,14.));
  vSize = clamp((0.034+variation.z*0.085)*projected*(1.6+focus*3.2),1.,11.);
  gl_PointSize = vSize;
  vAlpha = (0.16+variation.y*0.68) * (1. - 0.79*focus)
    * (0.7+0.27*sin(t*2.3)) * smoothstep(0.6,4.,vDepth)
    * (1. - smoothstep(25.,100.,vDepth-uRange));
}

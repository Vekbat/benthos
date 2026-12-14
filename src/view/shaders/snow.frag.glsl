varying float vAlpha;
varying float vDepth;
varying float vSize;
void main() {
  vec2 coord = gl_PointCoord.xy-vec2(0.5);
  float shape = exp(-dot(coord,coord)*18.);
  float fade = smoothstep(0.,0.56,distanceToBed(gl_FragCoord.xy/uResolution)-vDepth);
  gl_FragColor = vec4(vec3(0.61,0.788,0.867),shape*vAlpha*fade*min(1.,vSize/2.));
}

uniform int uLens;
uniform float uHighlight;
uniform sampler2D uBiomass;
uniform sampler2D uTerritory;
vec4 measureBed(vec2 p) {
  float n = float(textureSize(uBiomass,0).x);
  return texture2D(uBiomass, (clamp(p/120.,0.,1.)*(n-1.)+0.5)/n);
}
vec3 heatMap(float c) {
  vec3 col = mix(vec3(0.038,0.092,0.225),vec3(0.198,0.248,0.503),smoothstep(1.,14.,c));
  col = mix(col,vec3(0.468,0.241,0.302),smoothstep(11.,32.,c));
  col = mix(col,vec3(0.914,0.412,0.149),smoothstep(26.,56.,c));
  return mix(col,vec3(1.,0.877,0.488),smoothstep(49.,88.,c));
}
vec3 productivity(vec4 field) {
  // Suspended sulfide, current conversion rate and standing biomass
  // have distinct contributions to this two-pigment false-color map.
  vec3 dark = vec3(0.035,0.105,0.158);
  vec3 sulfur = vec3(0.917,0.692,0.252);
  vec3 mat = vec3(0.214,0.718,0.624);
  vec3 col = mix(dark,mat,field.w*0.74+field.r*0.26);
  return mix(col,sulfur,smoothstep(0.08,0.76,field.b)*0.85);
}
float contour(float c) {
  float spacing = c/10.;
  float edge = abs(fract(spacing+0.5)-0.5);
  float width = max(0.001,fwidth(spacing));
  return (1.-smoothstep(0.14*width,1.05*width,edge))*(1.-smoothstep(0.26,0.82,width));
}

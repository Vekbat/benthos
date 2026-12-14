varying vec2 vUv;
uniform sampler2D uColor;
uniform float uRange;
float dither(vec2 p) {
  return fract(52.982*fract(dot(p,vec2(0.06711056,0.00583715))));
}

void main() {
  vec2 uv = vUv;
  vec3 col = texture2D(uColor,uv).rgb;
  float z = distanceToBed(uv);
  float macro = 1.-smoothstep(28.,62.,uRange);
  // Thin-lens approximation around the ROV target. Reject much closer
  // samples to preserve foreground antennae against distant open water.
  float defocus = max(0.,1.-uRange/z);
  float blur = macro*smoothstep(0.26,0.79,defocus)*min(uResolution.y/365.,3.1);
  if (blur>0.18 && z<uClip.y-0.1) {
    vec2 dir = vec2(0.196,0.981);
    float weight=1.;
    for (int i=0;i<13;i++) {
      float radius = sqrt((float(i)+1.)/13.);
      vec2 point = uv + dir*radius*blur/uResolution;
      float dz = distanceToBed(point)-z;
      float w = smoothstep(-4.,-0.33,dz);
      col += texture2D(uColor,point).rgb*w;
      weight += w;
      dir = mat2(-0.7374,0.6754,-0.6754,-0.7374)*dir;
    }
    col /= weight;
  }
  if (z < uClip.y-0.1) {
    float occlusion = 0.;
    float footprint = z / uFocal;
    vec2 dir = vec2(0.9135,0.4067);
    for(int i=0;i<6;i++) {
      float k = (float(i)+1.)/6.;
      float r = 1.8 + k*k*min(32.,2.3/footprint);
      vec2 offset = dir*r/uResolution;
      float a = z-distanceToBed(uv-offset);
      float b = z-distanceToBed(uv+offset);
      float d = r*footprint*0.69;
      float f = (a / (d+abs(a)) + b / (d+abs(b)));
      occlusion += max(0.,f-0.034)*(1.-smoothstep(4.,9.,min(abs(a),abs(b))));
      dir = mat2(0.362,0.932,-0.932,0.362)*dir;
    }
    col *= 1. - min(occlusion*0.081,0.49)*(1.-0.21*blur);
  }
  vec2 p = uv*2.-1.;
  float luma = dot(col,vec3(0.22,0.69,0.09));
  col *= mix(vec3(0.846,0.927,0.982),vec3(1.048,1.026,0.992),smoothstep(0.062,0.49,luma));
  col *= 1.-0.19*macro*smoothstep(0.08,1.41,dot(p,p));
  col *= 1. - smoothstep(0.16,1.96,dot(p,p))*0.31;
  col += (dither(gl_FragCoord.xy)-0.5)*0.008;
  gl_FragColor = vec4(col,1.);
}

varying vec2 vUv;
uniform sampler2D uStone;
uniform float uTime;
uniform float uRange;
uniform float uAspect;

void main() {
  vec2 uv = vUv;
  float t = uTime*0.006;
  float a = max(0.7,uAspect);
  vec2 p = vec2((uv.x-0.5)*a,uv.y-0.83);
  float streak = p.x + p.y*0.43 + 0.13;
  float cloud = texture2D(uStone,p*vec2(0.22,0.17)+t*0.27).r;
  float shafts = texture2D(uStone,vec2(streak*0.29+t,0.42)).a;
  float ray = exp(-pow(abs(streak)*3.6,2.))*0.63
            + exp(-pow(abs(streak+0.18)*17.,2.))*0.33
            + exp(-pow(abs(streak-0.25)*7.6,2.))*0.41;
  float light = exp(-dot(p,p)*3.4)*(0.46+0.38*cloud)
    + ray*(0.19+0.96*shafts)*smoothstep(0.13,1.04,uv.y);
  vec3 abyss = mix(vec3(0.0118,0.0235,0.047),vec3(0.0274,0.0667,0.1176),uv.y);
  abyss += vec3(0.052,0.157,0.183)*light;
  abyss += vec3(0.014,0.045,0.056)*(1.-smoothstep(24.,120.,uRange));
  gl_FragColor = vec4(abyss,1.);
}

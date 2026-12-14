uniform vec4 uBase[8];
uniform vec4 uMouth[8];
uniform float uGrowth[8];
uniform vec4 uSeam;
uniform float uTime;
uniform float uRange;
uniform sampler2D uShadow;
uniform sampler2D uLiveShadow;
uniform mat4 uSun;
const vec3 keyLight = vec3(-0.697,-0.248,0.673);
const vec3 rimLight = vec3(-0.12,0.92,0.37);
const vec3 copper = vec3(1.0,0.486,0.188);
const vec3 gold = vec3(1.0,0.78,0.44);
const vec3 scaleXYZ = vec3(0.9,1.11,1.0);

float shadow(vec3 p, vec3 normal) {
  vec3 st = (uSun * vec4((p + normal * 0.135)*scaleXYZ, 1.)).xyz * 0.5 + 0.5;
  vec2 stepUV = vec2(0.00047);
  float sum = 0.;
  for(int i = -1; i <= 1; ++i) {
    for(int j = -1; j <= 1; ++j) {
      float d = texture2D(uShadow, st.xy + vec2(float(i),float(j))*stepUV).r;
      sum += smoothstep(-0.00026,0.00006, d - st.z + 0.00023);
    }
  }
  return sum * (1./9.);
}
float animalShadow(vec3 p,vec3 n) {
  vec3 st = (uSun * vec4((p+n*0.072)*scaleXYZ,1.)).xyz*0.5+0.5;
  float sum = 0.;
  for(int i=0;i<6;i++) {
    float a = float(i)*2.4;
    vec2 stepUV = vec2(sin(a),cos(a))*(0.00028+float(i)*0.00014);
    float d = texture2D(uLiveShadow, st.xy+stepUV).r;
    sum += smoothstep(-0.00022,0.00021,d-st.z+0.00021);
  }
  return 1. - sum/6.;
}
float falloff(float d2, float r2) {
  float f = max(0., 1. - d2/(r2*6.));
  return f*f*r2/(r2+d2);
}
float warmLight(vec3 p, vec3 n) {
  float light = 0.;
  for (int i=0; i < 8; i++) {
    if (uBase[i].w<=0.) continue;
    vec3 d = uBase[i].xyz - p;
    vec3 t = uMouth[i].xyz - p;
    float base = falloff(dot(d,d),55.) * (0.35+0.65*max(0.,dot(normalize(d),n)));
    float top = falloff(dot(t,t),18.) * (0.3+0.7*max(0.,dot(normalize(t),n)));
    light += (base+top*0.42)*uBase[i].w;
  }
  vec3 seam = uSeam.xyz-p;
  seam.x -= seam.y*0.64;
  seam.y *= 0.52;
  light += uSeam.w*falloff(dot(seam,seam),46.)*(0.68+0.67*max(0.,dot(normalize(seam),n)));
  return light;
}
float beam(vec3 p) {
  vec2 a = (p.xy - vec2(53.,54.) + p.z*vec2(0.53,0.21)) * vec2(0.016,0.022);
  return exp(-dot(a,a));
}
vec3 water(vec3 col, vec3 p) {
  float d = length(cameraPosition - p*scaleXYZ);
  float depth = max(0.,d - max(0., uRange-26.));
  float m = 1. - exp(-depth*mix(0.014,0.0035,smoothstep(34.,150.,uRange)));
  vec3 haze = mix(vec3(0.023,0.055,0.087),vec3(0.08,0.177,0.217),beam(p));
  return mix(col,haze,m*0.95);
}

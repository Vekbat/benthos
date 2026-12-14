attribute vec4 detail;
attribute vec4 tag;
varying vec4 vTag;
attribute vec4 place; // xyz, heading
attribute vec4 state; // phase, energy fill, individual offset, withdrawal
attribute vec4 genes; // scale, aspect, armor, mouth specialization
attribute vec4 niche; // signal, camouflage, fore and lateral grade beneath the feet
uniform sampler2D uSurface;
uniform float uTime;
varying vec3 vP;
varying vec3 vN;
varying vec3 vLocal;
varying vec4 vDetail;
varying vec4 vState;
varying vec4 vTraits;
varying float vBed;

vec4 surfaceAt(vec2 p) {
  vec2 size = vec2(textureSize(uSurface,0));
  return texture2D(uSurface, (p*(size-1.)/120.+0.5)/size);
}

void main() {
  float part = detail.x;
  vec3 body = position;
  vec3 N = normal;
  float size = genes.x;
  float armor = genes.z;
  float phase = state.x;
  float rest = state.w;
  float t = detail.y;
  float salt = state.z;
  float k = 1.;
  #if defined(STALKER) || defined(MEDUSA)
    vec4 ground = vec4(0.,0.,0.,1.);
  #else
    vec4 ground = surfaceAt(place.xy);
  #endif
  float angle = place.w;
  float z = place.z;
  float contact = 1.;

  #ifdef SHRIMP
    k = 0.199 + 1.815 * pow(size,1.49);
    float curl = max(0.,-body.x)*rest;
    body.x += curl*0.58;
    body.z += curl*0.42;
    body.x *= 0.67+0.53*genes.y;
    body.y *= 0.87+0.47*armor;
    body.z *= 0.92+0.23*armor;
    if (part == 1.) body.z += armor * 0.071;
    if (part == 2.) {
      float stepPhase = phase*2. + detail.z*1.91;
      body.x += sin(stepPhase)*t*0.112;
      body.z += max(0.,cos(stepPhase))*t*0.088;
    }
    if (part == 4.) {
      body.y += t*t*0.18*sin(phase-uTime*0.68+detail.z+t*1.8);
      body.z += t*t*0.1*cos(uTime*1.85+salt*17.+detail.z);
    }
    body.y += pow(max(0.,-body.x),2.)*0.039*sin(phase+uTime*0.52-body.x);
    body.x += max(0.,body.x-0.68)*genes.w*0.6;
    body *= k;
  #endif
  #ifdef CRAB
    k = 0.31 + 0.87 * size;
    body.xy *= 1.-0.31*rest*smoothstep(0.48,1.21,length(body.xy));
    body.y *= 1.15-0.52*genes.y;
    body.z *= 0.73+0.34*armor;
    if (part == 2.) {
      body.x += sin(phase+uTime*1.8+detail.z*1.73)*0.12*t;
      body.z += max(0.,cos(phase+uTime*1.8+detail.z*1.73))*0.12*t;
    }
    if (part == 1.) {
      body.z += 0.063*sin(phase+detail.z)*t;
      body.x *= 0.82+0.34*genes.w;
    }
    body *= k;
  #endif
  #ifdef TUBE
    if (part>0.5) {
      body.z -= max(0.,body.z-3.35)*0.94*rest;
      body.xy *= 1.-0.73*rest;
    }
    float u = max(0.,body.z/5.);
    float height = 0.138+pow(size,1.32)*1.29;
    float r = 0.29+size*1.285;
    float a = phase - u*1.4 + salt*5.;
    float bend = sin(body.z*2.21+salt*8.29);
    if (part == 0.) {
      body.xy *= 1. + 0.041*sin(body.z*13.9+salt*4.5);
      body.z += smoothstep(3.18,3.61,body.z)*0.071*sin(3.*atan(body.y,body.x)+salt*8.);
    }
    body.xy *= r;
    body.x += 0.051*bend*r;
    body.y += 0.038*r*sin(body.z*1.68+salt*4.6);
    body.z *= height*(0.78+0.22*genes.y)*(0.93+0.125*salt);
    float wind = sin(a)*0.24+cos(uTime*0.63+place.x*0.4)*0.12;
    body.x += u*u*height*(0.55+1.17*salt+wind);
    body.y += sin(a-uTime*0.19)*u*u*height*0.24;
    if (part>0.5) {
      body.z += 0.026*sin(phase+1.9*detail.z)*u;
      float reach = smoothstep(3.56,5.09,position.z);
      body.y += sin(phase+uTime*0.19+detail.z)*reach*0.092*r;
      body.x += 0.09*reach*sin(detail.z*0.74+phase-uTime*0.23)*r;
    }
    N.z -= N.x * u * (0.25+0.27*salt);
    contact = 0.48+0.52*smoothstep(0.,0.39,u);
  #endif
  #ifdef STALKER
    float tail = smoothstep(-4.5,7.9,-body.x);
    body.z += tail*tail*2.15*rest;
    body.x += tail*tail*rest*2.37;
    float wave = phase + body.x*0.61;
    body.y += (0.152+tail*1.93)*sin(wave);
    body.z += 0.84*tail*tail*cos(wave-uTime*0.5)+0.2*cos(wave);
    N.x -= 0.75*tail*cos(wave)*N.y;
    if (part == 2.) body.z += 0.13*t*sin(phase);
    if (part == 4.) body.z -= 0.059*sin(uTime*1.38+salt*19.) + 0.09*(genes.w-0.8);
    body.x *= 0.58+0.51*genes.y;
    body *= 0.263+0.953*size;
  #endif
  #ifdef MEDUSA
    float tail = max(0.,-body.z-0.18);
    float pulse = sin(phase+uTime*0.34+body.z*0.48);
    float az = atan(position.y,position.x);
    float dome = smoothstep(0.5,1.84,length(body.xy));
    if (part < 1.5 || part > 3.5) {
      body.z *= 1.-0.126*pulse;
      body.z += dome*0.086*cos(az*12.)*(1.-smoothstep(0.,0.58,body.z));
      body.xy *= 1. + 0.014*sin(az*16.);
    } else {
      body.x += tail*(0.119*sin(tail*1.08+phase+detail.z*0.63)+0.115);
      body.y += tail*(0.093*cos(tail*1.19+phase+detail.z*0.8)+0.264);
    }
    body.xy *= (1.+0.126*pulse)*(1.-0.32*rest);
    body.z += tail*rest*0.63;
    body.z *= 0.76+genes.y*0.59;
    body *= 0.21 + size*0.96;
    float lean = 0.14+0.29*sin(salt*11.43+uTime*0.19)+0.42*smoothstep(11.,19.,place.z);
    mat2 tilt = mat2(cos(lean),-sin(lean),sin(lean),cos(lean));
    body.xz = tilt*body.xz;
    N.xz = tilt*N.xz;
    z += 0.25*sin(phase);
  #endif

  float co = cos(angle), si = sin(angle);
  mat2 rot = mat2(co,si,-si,co);
  body.xy = rot*body.xy;
  N.xy = rot*N.xy;
  #if defined(SHRIMP) || defined(CRAB)
    // The instance carries the support plane shared with the camera.
    vec2 slope = rot*niche.zw;
    vec3 up = normalize(vec3(-slope,1.));
    vec3 across = normalize(cross(up,vec3(rot[0],0.)));
    mat3 frame = mat3(cross(across,up),across,up);
    body.xy = transpose(rot)*body.xy;
    N.xy = transpose(rot)*N.xy;
    body = frame*body;
    N = frame*N;
    float under = surfaceAt(place.xy+body.xy).r;
    float feet = 1.-smoothstep(0.,0.236,position.z);
    body.z += feet*clamp(under-body.z-z,-0.098*k,0.15*k);
    contact = 0.72+0.28*smoothstep(0.,0.34,position.z);
  #endif
  vP = vec3(place.xy,z) + body;
  vTag = tag;
  vN = N;
  vLocal = position;
  vState = state;
  vTraits = vec4(armor,genes.w,niche.xy);
  vDetail = detail;
  vBed = contact * ground.a;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(vP,1.);
}

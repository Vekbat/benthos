uniform highp sampler3D uTurbulence;
uniform vec4 uSource;
uniform vec3 uHalfBox;
uniform float uTime;
uniform float uStrength;
uniform float uScan;
uniform vec2 uDrift;
uniform float uSteam;
uniform float uSeed;
varying vec3 vP;
const vec3 scaleXYZ = vec3(0.9,1.11,1.0);

vec2 field(vec3 p) {
  // Hermite interpolation avoids cubic lattice creases in the slower billows.
  vec3 i = floor(p);
  vec3 f = fract(p);
  return texture(uTurbulence, (i+f*f*(3.-2.*f)+0.5)/64.).rg;
}
// Light arriving from a broad source averages the fine-scale turbulence.
// Keep those octaves for the visible density and near-field scattering.
float billows(vec3 q) {
  float roll = texture(uTurbulence,q*0.089).b;
  float eddy = texture(uTurbulence,q.zxy*0.207+0.212).b;
  return roll*0.478 + eddy*0.18 + field(q).r*0.101;
}

float wisps(vec3 q) {
  float n = billows(q);
  n += field(q.yzx*2.09+2.2).g*0.087 + field(q.zxy*4.36-1.8).r*0.062;
  n += field(q*8.97+0.35).g*0.05 + field(q.zxy*18.4+0.75).r*0.042;
  return n;
}

void main() {
  vec3 origin = cameraPosition/scaleXYZ - uSource.xyz;
  vec3 ray = normalize(vP - cameraPosition/scaleXYZ);
  vec3 a = (-uHalfBox+vec3(0.,0.,uHalfBox.z)-origin)/ray;
  vec3 b = ( uHalfBox+vec3(0.,0.,uHalfBox.z)-origin)/ray;
  vec3 lo = min(a,b), hi = max(a,b);
  float start = max(0.,max(lo.x,max(lo.y,lo.z)));
  float viewZ = -(viewMatrix*vec4(ray*scaleXYZ,0.)).z;
  float end = min(min(hi.x,min(hi.y,hi.z)),distanceToBed(gl_FragCoord.xy/uResolution)/viewZ);
  if (end <= start || uStrength < 0.005) discard;
  // Clip the box interval to a cone along the mean current. Close to the
  // throat this recovers an order of magnitude more sampling density.
  vec2 current = vec2(0.17+0.072*sin(uSeed+uTime*0.068),0.04+0.071*cos(uSeed*0.68+uTime*0.084));
  current = mix(current,uDrift*0.125,smoothstep(0.55,1.9,length(uDrift)));
  vec2 slant = current;
  vec2 ax = origin.xy - origin.z*slant;
  vec2 dir = ray.xy - ray.z*slant;
  float slope = (uSource.w*0.061+0.034)*2.41;
  float offset = 1.25 + uSource.w*1.06 + slope*origin.z;
  float A = dot(dir,dir)-slope*slope*ray.z*ray.z;
  float B = dot(dir,ax)-slope*ray.z*offset;
  float C = dot(ax,ax)-offset*offset;
  float D = B*B-A*C;
  if (A > 0.0001) {
    if (D < 0.) discard;
    start = max(start,(-B-sqrt(D))/A);
    end = min(end,(-B+sqrt(D))/A);
  }
  if (end <= start) discard;
  // Only a moving, distant tape preview uses wider optical integration
  // intervals. Preserve physical path length, shading and pixel coverage.
  float march = max(0.074,(end-start)/74.*(1.+uScan));
  float jitter = fract(52.982*fract(dot(gl_FragCoord.xy,vec2(0.06711056,0.00583715))));
  float t = start + march*(0.3+0.4*jitter);
  vec3 radiance = vec3(0.);
  float trans = 1., columnHeat = 0.;
  float time = uTime * mix(1.74,1.32,uSteam);
  float r = uSource.w;
  float collar = uLens==2 ? max(2.+measureBed(uSource.xy).g*110.,2.+uStrength*74.) : 0.;
  for (int i = 0; i<75; i++) {
    if (t > end || trans < 0.012) break;
    vec3 p = origin+ray*t;
    float h = p.z;
    float crown = h / (2.*uHalfBox.z);
    float width = r*(0.404+0.061*h) + 0.034*h;
    float wave = (h-0.43*time)*0.39+uSeed;
    vec2 drift = h*current*(0.41+1.24*crown) + 0.00185*h*h*vec2(0.92,-0.46)
      + width*vec2(0.28*sin(wave),0.31*cos(wave*0.77));
    vec2 axis = p.xy - drift;
    float radius = length(axis)/width;
    if (radius < 2.12) {
      vec3 q = vec3((p.xy-h*slant)/(0.93+0.014*h),1.14*h/(1.+0.008*h)-time)*0.413 + uSeed;
      vec2 curl = field(q*0.63+time*0.042) - 0.5;
      q.xy += 0.415*curl;
      float n = wisps(q);
      float edge = n - 0.226 - 0.253*radius;
      float core = 1.-smoothstep(0.17,0.8,radius);
      float haze = 0.095*smoothstep(-0.152,0.02,edge);
      float rho = max(core, haze+smoothstep(-0.025,0.074,edge))*smoothstep(0.,1.55,h)
        * (1.-smoothstep(0.20,0.91,crown))*(1.-smoothstep(0.19,0.74,crown)*0.84) * smoothstep(0.,1.14,end-t);
      if (rho > 0.003) {
        vec3 sun = vec3(-0.71,-0.3,0.64);
        float shadow = wisps(q+sun*0.214);
        float facing = dot(normalize(vec3(axis,-0.16*width)),sun);
        float gradient = 4.34*(n-shadow) + facing*0.3;
        float penumbra = billows(q+sun*0.62) + 0.1205 - n - facing*0.14;
        float lit = smoothstep(-0.174,0.46,gradient-0.59*edge) * (1. - 0.84*smoothstep(-0.14,0.16,penumbra));
        float hot = exp(-0.273*h);
        vec3 soot = vec3(0.033,0.048,0.064) + vec3(0.372,0.426,0.451)*lit
          + vec3(0.03,0.052,0.071)*smoothstep(0.08,0.69,crown);
        vec3 vapor = vec3(0.345,0.398,0.448) + vec3(0.32,0.314,0.31)*lit;
        vec3 light = mix(soot,vapor,uSteam) + vec3(0.81,0.37,0.162)*hot*(0.18+lit*0.6+uSteam);
        float temp = 0.;
        if (uLens==2) {
          temp = 2.+(collar-2.)*exp(-h*0.068-radius*0.29)*clamp(0.69+n*0.81,0.6,1.23);
          light = heatMap(temp)*(0.61+0.51*lit);
        } else if (uLens==3) {
          float nutrient = uStrength*exp(-h*0.051-radius*0.34);
          light = mix(vec3(0.076,0.255,0.269),vec3(0.94,0.78,0.334),nutrient)*(0.71+lit*0.6);
        } else if (uLens>3) light *= 0.62;
        float optical = rho * uStrength * march * mix(1.77,0.594,uSteam) / (1.+h*0.06);
        float opacity = 1.-exp(-optical);
        if (uLens==2) columnHeat += trans*opacity*temp;
        radiance += trans*opacity*light;
        trans *= 1.-opacity;
      }
    }
    t += march;
  }
  // At the long overview focal length, let the high plume dissolve
  // into the water column before it reaches the upper film gate.
  if (uLens==2) {
    // Contour the opacity-weighted temperature along the visible ray.
    float c = columnHeat/max(0.0001,1.-trans);
    radiance += vec3(0.23,0.187,0.129)*contour(c)*(1.-trans);
  }
  float veil = 1.-smoothstep(0.84,0.996,gl_FragCoord.y/uResolution.y);
  gl_FragColor = vec4(radiance/max(0.0001,1.-trans),(1.-trans)*veil);
}

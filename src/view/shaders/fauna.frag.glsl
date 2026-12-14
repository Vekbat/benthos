varying vec3 vP;
varying vec3 vN;
varying vec3 vLocal;
varying vec4 vDetail;
varying vec4 vState;
varying vec4 vTraits;
varying float vBed;
uniform sampler2D uStone;
uniform int uLens;
uniform float uHighlight;
varying vec4 vTag;

vec3 pigmentCode(vec3 col, float rim) {
  float luma = dot(col,vec3(0.23,0.66,0.11));
  vec3 tint = vTag.rgb;
  bool marked = vTag.w<0.;
  if (uLens==3) {
    #if defined(STALKER)
      tint = vec3(1.,0.344,0.286);
    #elif defined(CRAB)
      tint = vec3(0.86,0.608,0.929);
    #elif defined(TUBE) || defined(MEDUSA)
      tint = vec3(0.51,0.958,0.826);
    #else
      tint = vec3(1.,0.861,0.546);
    #endif
  }
  if (uLens==2) col = mix(col,vec3(0.55,0.737,0.916)*(0.23+luma),0.84)*0.81;
  if (uLens==3 || uLens==4) col = tint*(0.47+0.79*luma+rim*0.19);
  if (uLens==5) col *= 0.83;
  if (uHighlight>0.) {
    col = marked ? vTag.rgb*(0.78+0.69*luma+0.19*rim) : col*0.37;
  } else if (marked && uLens==4) {
    // Retain the atlas swatch when a tagged specimen enters a dark crack.
    col += tint*(0.31+0.13*rim);
  }
  return col;
}

void main() {
  vec3 N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  // A lens passing through a garden should never expose a cut section of
  // a tube. Fade only the near field into the multisample coverage mask.
  float clearance = smoothstep(1.52,4.24,length(cameraPosition-vP*scaleXYZ));
  if (clearance <= 0.) discard;
  vec3 view = normalize(cameraPosition/scaleXYZ-vP);
  vec3 p = vLocal;
  float u = vDetail.y;
  float part = floor(vDetail.x+0.5);
  float t = vState.x;
  float variation = vState.z;
  float rim = pow(1.-abs(dot(view,N)),2.35);
  float glow = vTraits.z;
  float light = max(0.,dot(keyLight,N));
  float wide = smoothstep(67.,220.,uRange);
  float spec = pow(max(0.,dot(N,normalize(view+keyLight))),19.);
  float armor = vTraits.x;
  float grain = texture2D(uStone, (p.xy+p.z*0.73)*0.275).r - 0.5;
  float pigment = smoothstep(0.08,0.95,vState.y);
  vec3 ivory = vec3(0.931,0.861,0.701);
  vec3 albedo = ivory;
  vec3 emission = vec3(0.);
  float gloss = 0.18;
  float fill = 0.51;
  float alpha = 1.;

  #ifdef SHRIMP
    vec3 shell = mix(vec3(0.886,0.623,0.334),vec3(1.,0.934,0.762),variation*0.84);
    albedo = shell * (0.77+0.26*smoothstep(0.16,0.55,p.z));
    if (part==0.) {
      float scales = smoothstep(0.65,0.91,cos(p.x*38.5));
      albedo *= 1.-0.25*scales*(1.-smoothstep(0.17,0.39,p.x));
      albedo = mix(albedo,vec3(0.59,0.274,0.103),smoothstep(0.45,0.56,p.x)*(1.-smoothstep(0.54,0.71,p.x))*0.55);
    }
    if (part==1.) {
      float band = smoothstep(0.049,0.48,u);
      float veins = smoothstep(0.75,0.99,sin(17.*u+grain*5.+p.y*5.));
      albedo = shell * (0.63+0.44*band-0.08*veins);
      albedo.g -= 0.086*(1.-band);
      albedo.b -= 0.123*(1.-band);
      albedo += vec3(0.1)*smoothstep(0.76,0.97,vDetail.w);
    }
    if (part==2.) albedo = mix(vec3(0.677,0.429,0.23),ivory,smoothstep(0.2,0.76,u));
    if (part==3.) albedo = vec3(0.844,0.592,0.334);
    if (part==4.) albedo = vec3(0.975,0.862,0.637);
    if (part==5.) { albedo = vec3(0.277,0.158,0.094); emission += glow*gold*0.23 + spec*0.18; }
    if (part==6.) albedo = vec3(1.,0.842,0.556);
    albedo *= 0.938+0.15*smoothstep(0.28,0.56,p.z)+0.14*grain;
    float flecks = texture2D(uStone,p.xz*0.72+p.y*0.2).r;
    float chitin = smoothstep(0.62,0.94,flecks);
    albedo *= 0.958 + flecks*0.105 - chitin*0.098;
    emission += rim*vec3(0.091,0.065,0.031)*smoothstep(0.16,0.44,p.z);
    gloss=0.256;
    fill = mix(0.497,0.586,wide);
  #endif
  #ifdef CRAB
    albedo = mix(vec3(0.164,0.225,0.247),vec3(0.613,0.369,0.206),clamp(0.19+0.48*variation+1.8*grain,0.,1.));
    if (part==0.) {
      float ridges = smoothstep(0.62,0.97,cos(p.x*23.2-p.y*p.y*6.));
      albedo *= 0.72 + ridges*0.48 + 0.53*grain;
    }
    if (part==1.) albedo = mix(albedo,ivory*0.85,smoothstep(0.54,0.97,u));
    if (part==2.) albedo = mix(albedo,ivory,0.32*smoothstep(0.24,0.87,sin(15.5*u)));
    if (part==3.) albedo = ivory*0.87;
    gloss = 0.23;
    emission += vec3(0.083,0.066,0.048)*rim;
  #endif
  #ifdef TUBE
    float band = sin(p.z*48.+sin(p.z*9.+variation*5.) + 2.1*grain);
    float ring = 0.073*smoothstep(0.42,0.92,band) - 0.097*smoothstep(0.59,0.98,-band) + 0.036*cos(p.z*11.) + 0.102*grain;
    albedo = mix(vec3(0.683,0.574,0.444),vec3(0.983,0.958,0.874),smoothstep(-0.1,2.2,p.z));
    fill = mix(0.411,0.581,wide);
    float strand = texture2D(uStone,p.xy*0.63+p.z*vec2(0.009,0.022)).r;
    float sheath = 0.88+0.11*strand+0.11*abs(sin(p.z*23.+grain*2.));
    float neck = smoothstep(3.27,3.56,p.z);
    albedo *= (0.97+ring+variation*0.077)*sheath;
    albedo *= 1. - 0.24*neck + 0.087*smoothstep(3.55,3.615,p.z);
    albedo = mix(vec3(0.147,0.163,0.165)*(1.+grain),albedo,smoothstep(-0.13,0.88,p.z+grain*0.61));
    albedo *= 0.90 + 0.13*smoothstep(0.12,0.72,light);
    emission += vec3(0.021,0.034,0.049)*(1.-light)*smoothstep(0.,1.5,p.z);
    gloss = 0.104;
    if (part>0.) {
      float striae = 0.5+0.5*sin(p.z*92.+sin(p.y*28.+p.x*2.)+vDetail.z*7.+grain*2.3);
      float pale = 0.37*variation+0.28*striae+0.31*u;
      albedo = mix(vec3(0.562,0.137,0.153), vec3(0.956,0.427,0.43),pale);
      albedo += vec3(0.24,0.15,0.12)*smoothstep(4.52,5.04,p.z);
      albedo *= 0.81+0.22*smoothstep(3.58,4.05,p.z);
      if (part == 3.) albedo = mix(albedo,vec3(0.983,0.506,0.46),u*0.56);
      fill = 0.474;
      float gill = smoothstep(3.49,4.9,p.z);
      float red = smoothstep(-0.94,0.78,dot(view,rimLight));
      emission += vec3(0.119,0.034,0.027)*gill*(0.32+0.68*red);
      emission += vec3(0.196,0.063,0.061)*rim;
      gloss = 0.065;
    }
  #endif
  #ifdef STALKER
    float flank = 1.-smoothstep(-0.36,0.51,p.z);
    albedo = mix(vec3(0.544,0.431,0.446),vec3(0.937,0.837,0.791),flank);
    albedo += smoothstep(0.986,1.,cos(14.*p.z - 0.06*p.x))*vec3(0.13,0.112,0.076);
    albedo += grain*0.11;
    albedo *= 1.-0.19*smoothstep(2.04,3.08,p.x)*(1.-smoothstep(3.42,4.10,p.x));
    if (part==1. || part==2.) {
      float ray = smoothstep(0.79,0.99,sin(p.x*32.+p.z*4.));
      albedo = vec3(0.522,0.493,0.513)*(1.+0.47*ray);
      alpha = 0.55+0.23*ray+0.14*rim;
    }
    if (part==3.) albedo = vec3(0.224,0.097,0.092);
    if (part==4.) albedo = vec3(0.921,0.762,0.707);
    gloss = 0.25;
    fill = 0.631;
  #endif
  #ifdef MEDUSA
    float az = atan(p.y,p.x);
    float strand = smoothstep(0.904,0.996,sin(16.*az+p.z*0.38+grain*0.53));
    float tissue = smoothstep(0.54,0.81,grain*1.44+0.52);
    float frill = smoothstep(0.87,0.99,sin(48.*az+0.16*sin(17.*p.z)));
    float circuit = smoothstep(0.8,1.,cos(az*8.-p.z*0.67));
    vec3 ice = vec3(0.432,0.708,0.85);
    vec3 col = mix(vec3(0.224,0.427,0.595),vec3(0.744,0.857,0.936),rim);
    if (part == 0.) {
      float margin = 1.-smoothstep(-0.238,0.094,p.z);
      float canals = (strand*0.6 + circuit*0.4)*(1.-smoothstep(1.36,1.59,p.z));
      alpha = 0.111 + 0.234*rim + 0.194*canals + 0.172*margin + 0.039*frill + 0.097*tissue;
      float sheen = pow(max(0.,dot(N,normalize(view+keyLight))),32.);
      float filament = smoothstep(0.958,1.,sin(24.*az+sin(6.*p.z)+0.82*grain));
      col += ice*(0.21*canals+0.053*margin+glow*rim*0.31+0.176*tissue+0.24*sheen);
      col += ice*filament*margin*0.34;
    } else if (part == 1.) {
      col = mix(vec3(0.784,0.492,0.486),ice,0.5+0.31*cos(az*4.));
      alpha = 0.09+0.132*rim + 0.089*circuit;
    } else if (part==4.) {
      col = mix(ice,vec3(0.774,0.621,0.682),u);
      alpha = 0.078+0.089*rim;
    } else {
      col = mix(ice,vec3(0.882,0.929,0.953),0.48+0.41*sin(vDetail.z*52.));
      float highlight = smoothstep(0.68,1.,sin(69.*u+vDetail.z*17.+grain*1.7));
      alpha = (part==3.?0.152:0.263)*(1.-smoothstep(0.33,1.,u))*(0.75+0.39*rim+0.36*highlight);
    }
    col += vec3(0.081,0.145,0.174)*(0.27+light+glow);
    col *= 1.-0.55*vState.w;
    alpha *= 1.+0.63*wide;
    if (uLens==4 || uLens==3 || vTag.w<0.) alpha*=1.43;
    gl_FragColor = vec4(water(pigmentCode(col,rim),vP),clearance*clamp(alpha,0.,0.83));
    return;
  #endif

  albedo = mix(vec3(0.851,0.831,0.792),albedo,0.53+0.47*pigment);
  float occlusion = shadow(vP,N);
  float warm = warmLight(vP,N);
  vec3 color = albedo * (vec3(fill) + vec3(0.524,0.607,0.688)*light*occlusion
    + vec3(0.24,0.11,0.042)*warm + max(0.,dot(rimLight,N))*vec3(0.092,0.134,0.147));
  color += (spec*occlusion + rim*0.45)*gloss*(0.84+armor*0.28);
  color *= (1. + grain*0.187)*(0.87 + 0.14*beam(vP))*(1.08-0.17*vTraits.w);
  color *= 1.-animalShadow(vP,N)*0.265;
  color *= 1.+0.22*wide;
  color = color*vBed + emission;
  color += vec3(0.26,0.63,0.74)*glow*rim*(0.44+0.39*pigment);
  color = mix(color,vec3(0.18,0.219,0.223)*(0.68+light+grain),vState.w*0.61);
  color = pigmentCode(color,rim);
  vec3 over = max(vec3(0.),color-0.64);
  color = min(color,vec3(0.64)) + 0.36*over/(0.36+over);
  gl_FragColor = vec4(water(color,vP),alpha*clearance);
}

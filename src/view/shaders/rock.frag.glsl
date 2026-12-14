varying vec4 vDetail;
varying vec3 vP;
varying vec3 vN;
uniform sampler2D uStone;
uniform sampler2D uExperiments;
uniform bool uEdited;

vec4 grain(vec2 uv) {
  vec4 large = texture2D(uStone,uv*0.043);
  vec4 small = texture2D(uStone,uv*0.182+0.347);
  vec4 dust = texture2D(uStone,uv*0.776-0.142);
  return large*0.42 + small*0.34 + dust*0.24;
}
float sq(float n) {return n*n;}

// Feeder veins wander through the strata, separating into hairline capillaries.
vec3 conduit(float x, float z, float seed, float rough) {
  float t = clamp((z+17.)/16.,0.,1.);
  float a = x + 1.14*sin(z*0.37+seed) + 0.32*sin(z*0.92) + 0.07*sin(z*2.55+seed) + rough*0.68;
  float vein = abs(a);
  float b = abs(a - (z+11.)*(0.87+0.3*sin(seed)) + 0.64*sin(z*0.4));
  float c = abs(a + (z+14.)*(0.49+0.41*cos(seed)) - 0.52*sin(z*0.85+seed));
  float branch = min(b + max(0., -z-11.), c + max(0., -z-14.));
  float width = 0.125 + sq(1.-t)*0.78 + 0.124*sq(0.6+sin(z*0.56+seed));
  float k = min(vein/width, branch/(width*0.45 + 0.037));
  float core = 1.-smoothstep(0.1,1.35,k);
  float flare = exp(-k*0.58) + 0.28*exp(-vein*0.27);
  float glow = 1. - smoothstep(0.51,1.18,t);
  // Diffuse the deepest heat through the porous breccia at the root.
  float root = exp(-vein*0.088)*(1.-smoothstep(0.03,0.42,t));
  return ((gold*0.346 + copper*0.284)*core + copper*flare*0.27) * (0.46+0.54*glow) * (0.85+rough)
    + vec3(0.227,0.109,0.045)*root*(1.+rough);
}

void main() {
  vec3 p = vP;
  vec3 norm = normalize(vN);
  vec3 eye = normalize(cameraPosition/scaleXYZ - p);
  vec3 w = pow(abs(norm),vec3(4.));
  w /= max(0.0001,w.x+w.y+w.z);
  vec4 tx = grain(p.yz), ty = grain(p.zx), tz = grain(p.xy);
  vec4 rock = tx*w.x + ty*w.y + tz*w.z;
  vec3 bump = vec3(0.,tx.gb-0.5)*w.x + vec3(ty.b-0.5,0.,ty.g-0.5)*w.y + vec3(tz.gb-0.5,0.)*w.z;
  float n = rock.r-0.5;
  float m = rock.a-0.5;
  float chip = texture2D(uStone, (p.xy + p.z*vec2(0.66,-0.44))*0.31).r - 0.5;
  float mineral = texture2D(uStone,p.xy*0.052+vec2(0.25,p.z*0.062)).r;
  float pits = smoothstep(0.68,0.835,0.47+chip-m*0.66);
  float brightness = clamp(1. + n*1.92 + m*0.64 + chip*0.54 - pits*0.35,0.33,1.78);
  vec3 albedo = mix(vec3(0.191,0.221,0.228),vec3(0.418,0.361,0.278),smoothstep(0.04,0.36,m+n*0.24));
  float ao = vDetail.x;
  float bumpScale = 1.63;
  float wet = 0.092;
  vec3 emission = vec3(0.);
  float coating = 0.;
  float local = 1.;

  #ifdef FLOOR
    float biomass = measureBed(p.xy).r;
    float colonies = texture2D(uStone,p.xy*0.027).r;
    float edge = smoothstep(0.22,0.52,biomass + m*0.92 + n*0.78 + (colonies-0.5)*0.88);
    coating = edge*smoothstep(0.35,0.82,norm.z)*smoothstep(0.49,0.8,ao) * smoothstep(0.035,0.14,biomass);
    vec3 mat = mix(vec3(0.414,0.321,0.174),vec3(0.668,0.617,0.473),
      smoothstep(0.34,0.78,biomass + n*0.7 + m*1.26));
    albedo = mix(albedo,mat,coating);
    wet = mix(wet,0.074,coating);
    bumpScale *= 1. - 0.48*coating;
    brightness = mix(brightness,0.92+n*0.84+m*0.32+chip*0.42,coating);
    ao *= 1. - 0.25*vDetail.z;
    if (uEdited) {
      vec4 experiment = texture2D(uExperiments,p.xy/120.);
      float flecks = smoothstep(0.25,0.77,mineral+0.67*chip+0.14*m);
      float metal = smoothstep(0.04,0.93,experiment.r);
      albedo = mix(albedo,vec3(0.21,0.61,0.48),metal*(0.22+0.59*flecks));
      emission += vec3(0.12,0.39,0.29)*metal*flecks*flecks;
      albedo += vec3(0.38,0.23,0.11)*experiment.a*(0.42+flecks);
      vec2 flow = 6.*(experiment.gb-0.5);
      float speed = length(flow);
      if (speed>0.61) {
        vec2 axis = flow/speed;
        vec2 st = vec2(dot(axis,p.xy),dot(vec2(-axis.y,axis.x),p.xy));
        float ribbon = abs(fract(st.y*0.45+sin(st.x*0.32+st.y*0.3)*0.06)-0.5);
        float front = fract(st.x*0.163-uTime*0.45+0.36*sin(3.74*floor(st.y*0.45)));
        emission += vec3(0.38,0.69,0.8)*pow(front,3.)*(1.-smoothstep(0.,0.081,ribbon))
          *smoothstep(0.61,1.92,speed);
      }
    }
    float fire = vDetail.y * uSeam.w;
    // Fresh mineral fractures precede the new spire. The ridge seals as
    // the chimney reaches full height.
    for (int i=0;i<8;i++) {
      if (uBase[i].w>0. && uGrowth[i]<1.) {
        vec2 d = p.xy-uBase[i].xy;
        float fault = abs(d.x-d.y*0.58+0.34*sin(d.y*1.63)+m+n);
        fire += 1.84*(1.-smoothstep(0.12,1.03,fault))*(1.-smoothstep(2.,6.,abs(d.y)))
          *uBase[i].w*(1.-uGrowth[i]);
      }
    }
    emission += (copper*0.79*fire + gold*0.39*fire*fire) * (1.+(n+m)*0.51);
  #endif
  #ifdef WALL
    float t = vDetail.x;
    bool lateral = min(abs(p.x),abs(120.-p.x)) < min(abs(p.y),abs(120.-p.y));
    float face = lateral ? (p.x>60. ? 1. : 3.) : (p.y>60. ? 2. : 0.);
    float x = lateral ? p.y : p.x;
    float z = p.z + 0.72*sin(x*0.124) + 0.31*sin(x*0.37+p.z*0.25) + 0.7*n + 0.49*m;
    float wave = z*0.272 + 0.165*sin(z*0.62+x*0.063)+0.224*sin(x*0.086+z*0.18);
    wave += 0.154*(mineral-0.5) + 0.084*sin(x*0.073-z*0.52);
    float layer = fract(wave);
    float joint = smoothstep(0.,0.09,layer)*smoothstep(0.03,0.23,1.-layer);
    float bed = 0.5+0.5*cos(floor(wave)*14.194);
    float rift = abs(sin(x*0.165 + 0.45*sin(z*0.27+x*0.106) + m*0.32 + n*0.26+0.58*sin(z*0.15+x*0.3)));
    float fine = smoothstep(0.023,0.067,rift);
    albedo = mix(vec3(0.212,0.184,0.154),vec3(0.352,0.359,0.352),bed);
    albedo *= (0.43+0.57*joint)*(0.26+0.74*fine)*(0.72+vDetail.w*0.51);
    albedo += vec3(0.23,0.17,0.1)*smoothstep(0.18,0.31,m+n)*smoothstep(0.56,0.86,layer);
    float basal = 1.-smoothstep(0.09,0.32,t+0.07*n+0.048*sin(x*0.44));
    albedo = mix(albedo,vec3(0.276,0.212,0.151)*(0.75+0.25*fine),0.73*basal);
    ao = 0.9 + 0.16*t;
    float geode = 1.-smoothstep(0.01,0.028,abs(fract(0.16*z+sin(x*0.065)*0.29+mineral*0.23)-0.55));
    albedo += vec3(0.16,0.107,0.058)*geode*smoothstep(0.41,0.77,mineral);
    // Project feeder mouths onto the cut faces from the live conduit
    // coordinates. Each branch cools with its source, including new spires.
    for (int i=0;i<8;i++) {
      vec4 v = uBase[i];
      if (v.w<=0.) continue;
      float feed = mod(face,2.)<0.5 ? v.x : v.y;
      float inward = mod(face,2.)<0.5 ? v.y : v.x;
      float depth = (face==1. || face==2.) ? 120.-inward : inward;
      float strength = (1.-smoothstep(41.,85.,depth))*(i==0 ? 1.47 : 1.);
      if (strength>0. && abs(x-feed)<27.) {
        float lean = sin(float(i)*3.8+face*1.7)*p.z*0.47;
        emission += conduit(x-feed+lean,p.z,float(i)*2.14+face,n+m)*v.w*strength*0.56;
      }
    }
    if (face < 1.) {
      emission += conduit(x-36.+p.z*0.29,p.z,0.,n+m)*uSeam.w*0.59;
      float d = abs(x-36. + n*1.7+sin(p.z)*0.56);
      emission += falloff(d*d,6.) * smoothstep(-13.,-4.,p.z) * uSeam.w * (copper+gold*0.25);
    }
    bumpScale = 1.82;
    wet = 0.046;
    local = 0.52;
  #endif
  #ifdef TOWER
    float flux = uBase[int(vDetail.w+0.5)].w;
    float cold = 1.-flux;
    float leach = texture2D(uStone,vec2(p.x*0.095+p.y*0.07,p.z*0.019)).r;
    float sulfide = smoothstep(0.42,0.79,leach*0.8+n+0.55*m+0.14*vDetail.z);
    vec3 weathered = mix(vec3(0.172,0.164,0.154),vec3(0.528,0.507,0.427),sulfide);
    albedo = mix(weathered,vec3(0.215,0.26,0.288),0.31+cold*0.26);
    albedo += cold*vec3(0.066,0.052,0.026)*(0.65+leach+n);
    albedo += vec3(0.12,0.144,0.123)*smoothstep(0.75,0.92,vDetail.z)*sulfide;
    ao *= (0.86+0.22*leach);
    bumpScale = 2.46;
    wet = 0.14;
    float vents = vDetail.y*flux;
    float pores = smoothstep(0.2,0.32,m-n+chip*0.38);
    ao *= 1.-0.46*pores;
    float fissures = smoothstep(0.78,1.07,mineral+chip*0.46);
    emission += copper*fissures*(1.-cold)*(1.-smoothstep(0.08,0.55,vDetail.z))*1.15;
    emission += copper*vents*0.94 + gold*vents*vents*0.61;
    emission += vec3(0.9,0.37,0.11)*(1.-cold)*smoothstep(0.65,0.8,leach+m*0.5)
      * (1.-smoothstep(0.1,0.57,vDetail.z))*0.22;
  #endif
  #ifdef BONE
    albedo = mix(vec3(0.63,0.52,0.38),vec3(0.95,0.9,0.76),mineral);
    brightness = 1.05+n*0.72+m*0.42;
    bumpScale = 0.72;
    emission += vec3(0.146,0.13,0.1)*ao;
  #endif
  #ifdef STONE
    albedo *= 0.95 + 0.24*vDetail.z;
    wet = 0.084;
  #endif

  vec3 N = normalize(norm + bump*bumpScale);
  float vis = shadow(p,norm);
  float key = max(0.,dot(keyLight,N)) * vis;
  float rim = max(0.,dot(rimLight,N));
  float light = beam(p);
  vec3 diffuse = vec3(0.437,0.482,0.523) * (0.75 + 0.25*N.z)
    + vec3(0.73,0.805,0.89)*key*(0.56+0.64*light)
    + vec3(0.21,0.31,0.37)*rim;
  float spec = pow(max(0.,dot(N, normalize(keyLight+eye))),21.) * vis;
  float edgeLight = pow(1. - clamp(dot(N,eye),0.,1.),4.) * (0.2+key+0.72*rim);
  float heat = warmLight(p,N)*local;
  vec3 col = albedo*brightness*(diffuse + heat*vec3(1.32,0.65,0.24))
    + wet*vec3(0.76,0.91,1.)*(spec*(0.76+m) + edgeLight*0.66)
    + vec3(0.22,0.076,0.017)*heat*(0.84+n);
  col *= 1.-coating*0.13;
  col *= ao * (0.79 + 0.32*light);
  col *= 1.-animalShadow(p,norm)*0.44;
  col += emission;
  if (uLens>1 || uHighlight>0.) {
    float luma = dot(col,vec3(0.23,0.66,0.11));
    float relief = clamp(0.46+1.64*luma,0.32,1.31);
    vec4 data = measureBed(p.xy);
    float degrees = 2.+data.g*110.;
    #ifdef TOWER
      degrees = max(degrees*(1.-0.51*vDetail.z),2.+flux*(56.+32.*vDetail.y-23.*vDetail.z));
      data.b = max(0.1,flux*(0.86-0.43*vDetail.z));
    #endif
    #ifdef FLOOR
      degrees = max(degrees,fire*94.);
    #endif
    #ifdef WALL
      col = col*(uLens==2 ? vec3(0.55,0.66,0.92) : vec3(0.54,0.7,0.83));
      if (uLens==2) col += emission*0.68;
    #else
      if (uLens==2) {
        vec3 ir = heatMap(degrees);
        float iso = contour(degrees)*smoothstep(2.05,6.,degrees);
        col = ir*relief + vec3(0.22,0.188,0.133)*iso + emission*0.22;
      } else if (uLens==3) {
        col = productivity(data)*relief + emission*vec3(0.31,0.38,0.26);
      } else if (uLens==5) {
        col = mix(vec3(luma)*vec3(0.62,0.82,1.),col,0.19)*0.56;
      } else if (uLens==4) {
        col = mix(vec3(luma)*vec3(0.61,0.8,0.91),col,0.22)*0.69;
      }
      if (uLens==4 || uHighlight>0.) {
        vec4 region = texture2D(uTerritory,p.xy/120.);
        float strength = uHighlight>0. ? 0.54 : 0.52;
        if (uHighlight>0.) col *= 0.71+region.a*0.29;
        #ifdef TOWER
          region.a *= (1.-smoothstep(0.,0.43,vDetail.z))*0.62;
        #endif
        col = mix(col,region.rgb*(relief+0.08),region.a*strength);
        if (uHighlight>0.) col += region.rgb*region.a*0.154;
      }
    #endif
  }
  // Soft highlight shoulder in display space keeps mineral detail in the whites.
  vec3 over = max(vec3(0.),col-0.63);
  col = min(col,vec3(0.63)) + 0.37*over/(0.37+over);
  gl_FragColor = vec4(water(col,p),1.);
}

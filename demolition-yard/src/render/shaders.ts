/** Shared shader code: piece poses, surface sampling, lighting and haze. */
import { TILE } from './textures';

/** Vertex helpers: pieces read their pose from a texture (3 texels per piece). */
export const POSED = /* glsl */ `
precision highp float; precision highp sampler2D;
uniform sampler2D tPose;
in vec2 info; in vec4 tint;
vec3 qrot(vec4 q, vec3 v){ vec3 t=2.*cross(q.xyz,v); return v+q.w*t+cross(q.xyz,t); }
void pose(out vec4 a, out vec4 q, out vec4 f){ int i=int(info.x+.5)*3; int w=textureSize(tPose,0).x; a=texelFetch(tPose,ivec2(i%w,i/w),0); q=texelFetch(tPose,ivec2((i+1)%w,(i+1)/w),0); f=texelFetch(tPose,ivec2((i+2)%w,(i+2)/w),0); }
`;

export const LIGHT = /* glsl */ `
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DArray; precision highp sampler2DShadow;
uniform sampler2D tSun; uniform mat4 uSunM; uniform vec3 uSunDir, uSunCol, uSunSpan;
uniform sampler2DShadow tSky; uniform vec4 uSkyD[16], uSkyR[16], uSkyU[16], uSkyL[16], uSkyC;
uniform vec3 uBounce, uSkyMean; uniform sampler2D tEnv, tAO; uniform float uEnvRot, uFrame; uniform vec2 uRes;
const float PI=3.14159265;
float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
vec2 vogel(int i,int n,float r){ float a=float(i)*2.39996323+r*6.2831853; return vec2(cos(a),sin(a))*sqrt((float(i)+.5)/float(n)); }

vec3 envSky(vec3 d,float lod){ float el=asin(clamp(d.y,-1.,1.))/(PI*.5); float u=atan(d.x,d.z)/(2.*PI)+uEnvRot; return textureLod(tEnv,vec2(u,max(el,.012)),lod).rgb; }
/** Sky for reflections: photo above, ground colour below the horizon. */
vec3 envAll(vec3 d,float rough){ float lod=rough*5.5; vec3 s=envSky(d,lod); float k=smoothstep(.02+rough*.35,-.06-rough*.35,d.y); return mix(s,uBounce*1.1,k); }

float sunShadow(vec3 P,vec3 N,float noise){
  vec3 p=P+N*.02; vec3 s=(uSunM*vec4(p,1.)).xyz*.5+.5; if(any(lessThan(s.xy,vec2(.002)))||any(greaterThan(s.xy,vec2(.998)))) return 1.;
  vec3 lr=normalize(vec3(uSunM[0][0],uSunM[1][0],uSunM[2][0])),lu=normalize(vec3(uSunM[0][1],uSunM[1][1],uSunM[2][1])); vec2 pl=clamp(vec2(dot(N,lr),dot(N,lu))/max(dot(N,uSunDir),.08),-6.,6.)*uSunSpan.x/uSunSpan.y;
  const float SPREAD=.030; float search=.55/uSunSpan.x, bias=.03/uSunSpan.y; float sum=0.,n=0.;
  for(int i=0;i<BLOCKERS;i++){ vec2 q=vogel(i,BLOCKERS,noise); q*=dot(q,q)*search; float z=texture(tSun,s.xy+q).r; if(z<s.z+dot(pl,q)-bias){ sum+=z; n+=1.; } }
  if(n<.5) return 1.;
  float gap=(s.z-sum/n)*uSunSpan.y; float rad=clamp(gap*SPREAD,.022,.55)/uSunSpan.x; float lit=0.;
  float slope=bias;
  for(int i=0;i<PCF;i++) { vec2 q=vogel(i,PCF,noise)*rad; lit+=step(s.z+dot(pl,q)-slope,texture(tSun,s.xy+q).r); }
  return lit/float(PCF);
}

/** Light arriving from the 16 sky patches, each with its own shadow. Returns irradiance / pi; w = open sky fraction. */
vec4 skyLight(vec3 P,vec3 N,vec3 Ng,float noise,vec3 R,out float spec){
  vec3 q=P+Ng*.09-uSkyC.xyz; vec3 E=vec3(0.); float open=0.,tot=0.,sp=0.,sw=0.; float R0=uSkyC.w; vec2 j=vec2(.95,.4)/256.;
  for(int k=0;k<16;k+=SKYSTEP){ vec3 d=uSkyD[k].xyz; float c=dot(N,d), front=smoothstep(.0,.12,dot(Ng,d)); vec3 l=vec3(dot(q,uSkyR[k].xyz),dot(q,uSkyU[k].xyz),dot(q,d))/R0;
    vec2 uv=l.xy*.5+.5; float z=(1.5-l.z)/3.; float v=1.;
    if(all(greaterThan(uv,vec2(.012)))&&all(lessThan(uv,vec2(.988)))){ vec2 t=vec2(float(k%4),float(k/4)); float sl=clamp(dot(j,vec2(dot(Ng,uSkyR[k].xyz),dot(Ng,uSkyU[k].xyz)))/max(dot(Ng,d),.15)*.667,-.03,.03); v=.5*(texture(tSky,vec3((t+uv+j)*.25,z+sl))+texture(tSky,vec3((t+uv-j)*.25,z-sl))); }
    v*=front; float w=max(c,0.); E+=uSkyL[k].rgb*w*v; open+=v*w; tot+=w; float r=pow(max(dot(R,d),0.),6.)+1e-4; sp+=r*v; sw+=r; }
  spec=sp/sw; return vec4(E*2./16.*float(SKYSTEP), tot>0.?open/tot:0.); }

vec3 brdfEnv(vec3 f0,float r,float nv){ vec4 c0=vec4(-1.,-.0275,-.572,.022),c1=vec4(1.,.0425,1.04,-.04); vec4 a=r*c0+c1; float b=min(a.x*a.x,exp2(-9.28*nv))*a.x+a.y; vec2 ab=vec2(-1.04,1.04)*b+a.zw; return f0*ab.x+ab.y; }

struct Surf { vec3 albedo; float rough; float metal; float cavity; vec3 N; vec3 Ng; };

#ifndef NO_SHADE
vec3 shade(vec3 P,Surf s,vec3 V){
  vec2 sp=gl_FragCoord.xy; float noise=ign(sp+uFrame*5.588238); vec3 N=s.N; float nv=max(dot(N,V),.03);
  float ssao=texture(tAO,sp/uRes).r; float ao=min(ssao,s.cavity);
  float nl=max(dot(N,uSunDir),0.), ngl=dot(s.Ng,uSunDir); float sh=(nl>0.&&ngl>0.)?sunShadow(P,s.Ng,noise)*smoothstep(.0,.07,ngl):0.;
  vec3 R=reflect(-V,N); float skySpec; vec4 sky=skyLight(P,mix(s.Ng,N,.6),s.Ng,noise,R,skySpec);
  // Light bounced off the ground and nearby surfaces, dimmed where the sky is shut out.
  float inside=sky.w; float up=.5-.5*N.y; float near=exp(-max(P.y,0.)*.05);
  vec3 amb=sky.rgb+uBounce*up*(.30+.70*inside)*near+uSkyMean*(.022+.05*up);
  vec3 a=s.albedo*(1.-s.metal); vec3 mb=max(vec3(ao),((ao*(2.0404*a-.3324)-(4.7951*a-.6417))*ao+(2.7552*a+.6903))*ao);
  vec3 c=a*amb*mb;
  vec3 f0=mix(vec3(.04),s.albedo,s.metal); float r=clamp(s.rough,.06,1.);
  float so=clamp(pow(nv+ao,exp2(-16.*r-1.))-1.+ao,0.,1.);
  c+=envAll(R,r)*brdfEnv(f0,r,nv)*so*mix(.10,1.,skySpec);
  if(sh>0.){ vec3 H=normalize(V+uSunDir); float nh=max(dot(N,H),0.),vh=max(dot(V,H),0.),a2=pow(r,4.); float d=nh*nh*(a2-1.)+1.; float D=a2/(PI*d*d); float k=(r+1.)*(r+1.)*.125; float G=1./((nl*(1.-k)+k)*(nv*(1.-k)+k)*4.); vec3 F=f0+(1.-f0)*pow(1.-vh,5.);
    c+=(a/PI*(1.-F)+min(D*G,40.)*F)*uSunCol*nl*sh*mix(1.,s.cavity,.6); }
  return c;
}
#endif

/** Morning haze: thicker near the ground, glowing towards the sun. */
vec3 hazeCol(vec3 d){ float g=max(dot(d,uSunDir),0.); vec3 h=envSky(normalize(vec3(d.x,.34,d.z)),4.); float w=exp(-max(d.y,0.)*7.); return h*mix(vec3(2.05,1.95,1.80),vec3(2.35,2.0,1.60),w)+uSunCol*(.03*pow(g,4.)+.05*pow(g,40.)); }
float hazeAmt(vec3 C,vec3 P){ vec3 v=P-C; float L=length(v); const float B=.0019, H=9.; float k=v.y/H; float t=abs(k)>1e-3?(1.-exp(-k))/k:1.; return 1.-exp(-(B*exp(-max(C.y,0.)/H)*t+.0004)*L); }
vec3 haze(vec3 c,vec3 C,vec3 P){ vec3 d=normalize(P-C); return mix(c,hazeCol(d),hazeAmt(C,P)); }
`;

export const SURFACE = /* glsl */ `
uniform sampler2DArray tAlb, tNrm;
const float TILE[9]=float[9](${TILE.map((v) => v.toFixed(2)).join(',')});
/** Tangent-space detail normal without stored tangents. */
vec3 bump(vec3 N,vec3 P,vec2 uv,vec3 t){ vec3 p1=dFdx(P),p2=dFdy(P); vec2 u1=dFdx(uv),u2=dFdy(uv); vec3 q1=cross(p2,N),q2=cross(N,p1); vec3 T=q1*u1.x+q2*u2.x,B=q1*u1.y+q2*u2.y; float m=max(dot(T,T),dot(B,B)); if(m<1e-20) return N; float i=inversesqrt(m); return normalize(T*i*t.x+B*i*t.y+N*t.z); }
vec3 unpackN(vec4 t,float s){ vec2 n=(t.xy*2.-1.)*s; return vec3(n,sqrt(max(1.-dot(n,n),.05))); }
`;

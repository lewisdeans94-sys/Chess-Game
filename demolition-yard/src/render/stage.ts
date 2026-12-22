/** The renderer: soft light rig, half-resolution contact shading, HDR scene pass and a filmic finish. */
import * as THREE from 'three';
import type { Blueprint } from '../sim/blueprint';
import { POSE } from '../sim/world';
import { LightRig } from './light';
import { buildMeshes } from './mesh';
import { LIGHT, POSED, SURFACE } from './shaders';
import { bakeSurfaces } from './textures';

export interface Quality { name: 'high' | 'medium' | 'low'; tex: number; sun: number; sky: number; msaa: number; pcf: number; blockers: number; skyStep: number; dpr: number; dust: number }
export const QUALITY: Record<Quality['name'], Quality> = {
  high: { name: 'high', tex: 1024, sun: 2048, sky: 256, msaa: 4, pcf: 20, blockers: 12, skyStep: 1, dpr: 1.75, dust: 900 },
  medium: { name: 'medium', tex: 1024, sun: 2048, sky: 256, msaa: 4, pcf: 12, blockers: 8, skyStep: 1, dpr: 1.35, dust: 600 },
  low: { name: 'low', tex: 512, sun: 1024, sky: 192, msaa: 2, pcf: 8, blockers: 6, skyStep: 2, dpr: 1, dust: 350 },
};

type Kind = 'pose' | 'obj' | 'inst';
const VERT = (kind: Kind, depthOnly: boolean) => /* glsl */ `
${kind === 'pose' ? POSED : `precision highp float; ${kind === 'inst' ? 'in vec4 iPos; in vec4 iRot; in vec4 iLook;' : ''} in vec2 info; in vec4 tint; vec3 qrot(vec4 q, vec3 v){ vec3 t=2.*cross(q.xyz,v); return v+q.w*t+cross(q.xyz,t); }`}
${depthOnly ? '' : 'out vec3 vP,vN,vR; out vec2 vUv; out vec4 vT; flat out float vL; flat out vec3 vF;'}
void main(){
  vec3 P,N; float layer=info.y; vec4 T=tint; vec3 F=vec3(-1.,0.,0.); vec3 rest=position;
  ${kind === 'pose' ? `vec4 a,q,f; pose(a,q,f); if(f.x>3.5){ gl_Position=vec4(2.,2.,2.,1.); return; } P=qrot(q,position)+a.xyz; N=qrot(q,normal); F=vec3(a.w,f.x,f.y);`
  : kind === 'inst' ? `if(iPos.w<=0.){ gl_Position=vec4(2.,2.,2.,1.); return; } P=qrot(iRot,position*iPos.w)+iPos.xyz; N=qrot(iRot,normal); layer=iLook.x; T=vec4(iLook.yzw*.5,.5); rest=P;`
  : `P=(modelMatrix*vec4(position,1.)).xyz; N=mat3(modelMatrix)*normal;`}
  ${depthOnly ? '' : `vP=P; vN=N; vR=rest; vUv=uv${kind === 'inst' ? '*iPos.w' : ''}; vT=T; vL=layer; vF=F;`}
  vec4 v=viewMatrix*vec4(P,1.); gl_Position=projectionMatrix*v;
  // Broken-face surfaces sit a hair deeper, so closed joints never flicker through.
  if(layer==1.||layer==3.||layer==5.){ v.xyz*=1.+.03/max(-v.z,.5); vec4 h=projectionMatrix*v; gl_Position.z=h.z/h.w*gl_Position.w; }
}`;

const FRAG = /* glsl */ `
${LIGHT}${SURFACE}
in vec3 vP,vN,vR; in vec2 vUv; in vec4 vT; flat in float vL; flat in vec3 vF; out vec4 o;
uniform float uStress; uniform vec3 uBlastP,uBlastC;
vec3 ramp(float t){ t=clamp(t,0.,1.); vec3 a=vec3(.10,.22,.42),b=vec3(.10,.52,.46),c=vec3(.95,.72,.16),d=vec3(.92,.16,.06); return t<.33?mix(a,b,t*3.):t<.66?mix(b,c,t*3.-1.):mix(c,d,t*3.-2.); }
void main(){
  if(!gl_FrontFacing){ o=vec4(haze(vec3(.012,.011,.010),cameraPosition,vP),1.); return; } // hairline gaps read as dark cracks
  int L=int(vL+.5); vec3 V=normalize(cameraPosition-vP); vec3 N=normalize(vN); vec3 Ng=normalize(cross(dFdx(vP),dFdy(vP))); if(dot(Ng,N)<0.) Ng=-Ng;
  vec2 uv=vUv/TILE[L]; vec4 A=texture(tAlb,vec3(uv,vL)), B=texture(tNrm,vec3(uv,vL)); Surf s;
  float paint=L==6?smoothstep(.90,.74,A.a):1.; s.albedo=A.rgb*A.rgb*mix(vec3(.9),vT.rgb*2.,paint); s.rough=clamp(A.a+(vT.a-.5),.08,1.); s.metal=0.; s.cavity=mix(1.,B.z,.85); s.Ng=N;
  s.N=bump(N,vP,uv,unpackN(B,1.));
  float up=smoothstep(.35,.95,N.y);
  // Weathering that ignores piece borders: broad stains, rain streaks, splashback at the foot of walls.
  float m1=texture(tAlb,vec3(vR.xz*.083+vR.y*.071,8.)).g, m2=texture(tNrm,vec3(vec2(vR.x+vR.z*1.13,vR.y)*.21,1.)).w;
  s.albedo*=mix(.74,1.22,smoothstep(.45,.78,m1));
  if(L==0||L==2){ float st=texture(tAlb,vec3(vec2(vR.x+vR.z,vR.y*.045)*.62,0.)).g; float run=smoothstep(.70,.60,st)*(1.-up); s.albedo*=1.-.30*run; s.albedo=mix(s.albedo,s.albedo*vec3(.62,.57,.50),smoothstep(.75+.5*m2,.0,vR.y)*.6); }
  // Fresh rubble is coated in pale dust.
  if(vF.y>.5&&L!=6){ float d=(.18+.52*up)*smoothstep(.15,.75,m2+.25*up); s.albedo=mix(s.albedo,vec3(.47,.44,.40)*mix(.8,1.1,m1),d*.75); s.rough=mix(s.rough,.95,d); }
  
  if(uStress>0.){ float g=dot(s.albedo,vec3(.3,.5,.2)); vec3 q=vF.x<0.?vec3(.33):ramp(vF.x); s.albedo=mix(s.albedo,q*(.55+1.1*g),uStress*(vF.x<0.?.75:.92)); }
  vec3 col=shade(vP,s,V); vec3 bd=uBlastP-vP; float b2=dot(bd,bd); col+=s.albedo*uBlastC*(max(dot(s.N,bd)/sqrt(b2+.01),0.)*.8+.2)/(1.+b2);
  o=vec4(haze(col,cameraPosition,vP),1.);
}`;

const GROUND = /* glsl */ `
${LIGHT}${SURFACE}
in vec3 vP,vN; out vec4 o; uniform vec3 uBlastP,uBlastC;
float n1(vec2 p){ return texture(tNrm,vec3(p,1.)).w; }
void smp(vec2 p,float l,out vec4 A,out vec4 B){ // two rotated layers, blended by noise, hide the tiling
  mat2 r=mat2(.8,.6,-.6,.8); vec2 a=p/TILE[int(l)], b=r*p/TILE[int(l)]*.83+vec2(.37,.11); float k=smoothstep(.42,.58,texture(tAlb,vec3(p*.031,8.)).g); 
  vec4 A1=texture(tAlb,vec3(a,l)),A2=texture(tAlb,vec3(b,l)),B1=texture(tNrm,vec3(a,l)),B2=texture(tNrm,vec3(b,l)); vec2 q=(B2.xy*2.-1.)*r; B2.xy=q*.5+.5; A=mix(A1,A2,k); B=mix(B1,B2,k); }
void main(){
  vec3 V=normalize(cameraPosition-vP); vec2 p=vP.xz; float dist=length(cameraPosition-vP);
  vec4 D,Dn,C,Cn; smp(p,7.,D,Dn); smp(p,8.,C,Cn);
  float w1=texture(tAlb,vec3(p*.017,0.)).g, w2=texture(tNrm,vec3(p*.11,3.)).w, w3=texture(tNrm,vec3(p*.041+.3,1.)).w;
  // A worn concrete apron under the building, crumbling into gravel at its edges.
  vec2 b=abs(p-vec2(0.,.5))-vec2(13.,10.5); float e=max(b.x,b.y)+(w2-.5)*3.4+(w3-.5)*3.; float pad=smoothstep(.25,-.25,e+(Dn.w-.5)*.9);
  vec4 A=mix(D,C,pad), B=mix(Dn,Cn,pad); vec3 al=A.rgb*A.rgb;
  // Saw-cut joints between the slabs, a little uneven.
  vec2 jp=abs(fract(p/4.6+.5)-.5)*4.6+(w2-.5)*.02; float jt=min(jp.x,jp.y), jl=smoothstep(.022,.008,jt)*pad; al*=1.-.62*jl; al*=1.-.16*smoothstep(.16,.0,jt)*pad;
  float dusty=smoothstep(.45,.75,w3)*pad; al=mix(al,vec3(.40,.36,.31)*(.7+.5*w2),dusty*.55);
  al*=mix(.72,1.18,smoothstep(.5,.75,w1));
  // Tyre tracks across the dirt.
  float tr=0.; for(int i=0;i<3;i++){ float fi=float(i); vec2 q=mat2(cos(.35+fi*.5),-sin(.35+fi*.5),sin(.35+fi*.5),cos(.35+fi*.5))*p; float c=abs(abs(q.x-6.+fi*9.+sin(q.y*.09+fi)*2.2)-1.05); tr=max(tr,smoothstep(.27,.13,c)*(.65+.35*step(.5,fract(q.y*3.2+sign(q.x)*.25)))); }
  tr*=(1.-pad)*smoothstep(.2,.7,w2+.2); al*=1.-.30*tr;
  // Shallow puddles where the ground dips.
  float wet=smoothstep(.70,.84,texture(tNrm,vec3(p*.012+.21,3.)).w*.5+w3*.5+(.5-B.w)*.16+.10*tr); float pool=smoothstep(.62,.92,wet);
  float calm=clamp(1.-dist*.012,.25,1.);
  Surf s; s.albedo=al*mix(1.,.42,wet); s.rough=mix(clamp(A.a,.3,1.),.10,pool*.95); s.rough=mix(s.rough,s.rough*.62,wet*(1.-pool)); s.metal=0.; s.cavity=mix(mix(1.,B.z,.9),1.,pool); s.Ng=normalize(vN);
  vec3 t=unpackN(B,mix(1.15,.04,pool)*calm); s.N=normalize(vec3(t.x,0.,t.y)+s.Ng*t.z);
  // Rough grass and weeds take over away from the working area.
  float R=length(p*vec2(1.,1.08)), gr=smoothstep(.0,.35,(R-31.)/22.+(w3-.55)*2.2+(w2-.5)*1.1); if(gr>0.){
    vec4 G=texture(tNrm,vec3(p*.75,3.)),G2=texture(tNrm,vec3(p*.23+.4,1.)); float bl=G.w*.6+G2.w*.4; vec3 gc=mix(vec3(.066,.070,.034),vec3(.215,.185,.115),smoothstep(.35,.75,w2*.6+bl*.45))*(.55+.9*bl); // Fields and hedge lines further out.
    float fld=fract(sin(dot(floor(p*mat2(.96,.28,-.28,.96)/92.+.5),vec2(12.99,78.23)))*43758.5); float far=smoothstep(70.,130.,R); gc=mix(gc,mix(vec3(.10,.105,.045),vec3(.24,.20,.115),fld)*(.7+.6*w2),far*.8);
    vec2 hp=abs(fract(p*mat2(.96,.28,-.28,.96)/92.+.5)-.5)*92.; float hedge=smoothstep(3.4+2.*w3,1.2,46.-max(hp.x,hp.y)+(w2-.5)*4.); gc=mix(gc,vec3(.030,.034,.018),hedge*far);
    s.albedo=mix(s.albedo,gc,gr); s.rough=mix(s.rough,.95,gr); vec2 gn=(G.xy*2.-1.)*1.3+(G2.xy*2.-1.)*.9; s.N=normalize(mix(s.N,s.Ng+vec3(gn.x,0.,gn.y)*calm,gr)); s.cavity=mix(s.cavity,(.45+.55*bl)*(1.-.8*smoothstep(45.,90.,R)),gr); }
  vec3 col=shade(vP,s,V); vec3 bd=uBlastP-vP; float b2=dot(bd,bd); col+=s.albedo*uBlastC*(max(dot(s.N,bd)/sqrt(b2+.01),0.)*.8+.2)/(1.+b2);
  vec3 hz=haze(col,cameraPosition,vP); o=vec4(mix(hz,hazeCol(normalize(vP-cameraPosition)),smoothstep(60.,520.,length(p)+(texture(tNrm,vec3(p*.0011,1.)).w-.5)*260.)*.93*step(60.,length(p))),1.);
}`;

const SKYF = /* glsl */ `
${LIGHT}
in vec3 vD; out vec4 o;
float h(float p){ return fract(sin(p*127.1)*43758.5453); }
float n(float x,float per){ float i=floor(x),f=fract(x); f=f*f*(3.-2.*f); return mix(h(mod(i,per)),h(mod(i+1.,per)),f); }
float h2(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y); }
float crest(float a,float s){ float r=0.; float per=40.; float x=(a/6.2831853+.5)*per; float w=.5; for(int i=0;i<6;i++){ r+=w*n(x+s*7.3,per); x*=2.; per*=2.; w*=.55; x+=0.; } return r; }
void main(){
  vec3 d=normalize(vD); float el=asin(d.y), a=atan(d.x,d.z);
  // The photo's own trees and pylons stay out of view: sample above them and let haze fill the horizon.
  float e2=max(el,0.)+.34*exp(-max(el,0.)*3.2); vec3 c=envSky(vec3(sin(a)*cos(e2),sin(e2),cos(a)*cos(e2)),1.);
  vec2 cp=d.xz/(d.y+.12); float ci=0.,cw=.5; vec2 q=cp*vec2(.55,1.5)*.5; for(int i=0;i<5;i++){ ci+=cw*vn(q); q=mat2(.8,.6,-.6,.8)*q*2.07+3.1; cw*=.5; }
  float cl=smoothstep(.50,.80,ci)*smoothstep(.04,.30,d.y); float g=max(dot(d,uSunDir),0.); c=mix(c,uSkyMean*1.5+uSunCol*(.035+.10*pow(g,8.)),cl*.42);
  c=mix(c*2.1,hazeCol(d),exp(-max(el,0.)*4.2));
  // Woods far off in the mist, each row paler than the last.
  for(int i=2;i>=0;i--){ float fi=float(i); float x=a*(34.-6.*fi)+fi*37.; float base=.024+.013*fi; float t=0.;
    for(int j=0;j<2;j++){ float id=floor(x+float(j)*.5), f=fract(x+float(j)*.5)*2.-1.; float r=h(id*1.7+fi*9.+float(j)*31.), w=.62+.38*h(id+3.1); float crown=sqrt(max(1.-f*f/(w*w),0.)); t=max(t,base*(.45+.75*r)*crown); }
    vec2 lp=vec2(a,el)*vec2(150.,190.)*(1.-.2*fi); float leaf=(vn(lp)+.6*vn(lp*2.3)+.35*vn(lp*5.1))/1.95-.5; t=max(t,base*.42)+leaf*.017;
    float m=smoothstep(.0016,-.0016,el-t); vec3 tree=mix(vec3(.050,.052,.036),vec3(.085,.065,.035),h(floor(x)))*(.9+leaf); c=mix(c,mix(tree*2.2,hazeCol(d),clamp(.40+.17*fi+.38*exp(-max(el,0.)*70.),0.,.96)),m); }
  o=vec4(c,1.);
}`;

const GLASS = /* glsl */ `
${LIGHT}
in vec3 vP,vN,vR; in vec2 vUv; flat in vec3 vF; out vec4 o; uniform sampler2DArray tAlb,tNrm;
void main(){
  if(mod(vF.y,4.)>1.5) discard; // shattered
  vec3 V=normalize(cameraPosition-vP),N=normalize(vN); if(dot(N,V)<0.) N=-N; float nv=max(dot(N,V),.02);
  float F=.045+.955*pow(1.-nv,5.); F=F*1.7/(1.+.7*F); vec3 R=reflect(-V,N); float noise=ign(gl_FragCoord.xy); float sp; vec4 s=skyLight(vP,N,N,noise,R,sp);
  float dirt=smoothstep(.45,.8,texture(tAlb,vec3(vUv*.45+vR.xz*.13,0.)).g)*.10+.05+.16*smoothstep(.25,.0,fract(vUv.y*.0+.5+vUv.y/2.8));
  vec3 rc=envAll(R,.02)*mix(.35,1.,sp); float g=pow(max(dot(R,uSunDir),0.),900.)*30.; rc+=uSunCol*g*sunShadow(vP,N,noise)*.15;
  vec3 dc=vec3(.34,.32,.29)*(s.rgb+uSkyMean*.1); float a=clamp(F+dirt+.10,0.,1.); vec3 body=vec3(.010,.013,.012);
  vec3 c=(rc*F+dc*dirt+body*.10)/a; o=vec4(haze(c,cameraPosition,vP),a);
}`;

const FS_QUAD = /* glsl */ `out vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }`;

const AO = /* glsl */ `
precision highp float; precision highp sampler2D; in vec2 vUv; out vec4 o; uniform sampler2D tD; uniform mat4 uIP; uniform vec4 uK; uniform float uFrame;
float lin(float z){ return uK.x*uK.y/(uK.y-z*(uK.y-uK.x)); }
vec3 vp(vec2 uv){ float z=lin(texture(tD,uv).r); vec2 n=uv*2.-1.; return vec3(n.x*uIP[0][0],n.y*uIP[1][1],-1.)*z; }
void main(){ float dz=texture(tD,vUv).r; if(dz>=1.){ o=vec4(1.); return; } vec2 px=1./vec2(textureSize(tD,0)); vec3 P=vp(vUv);
  vec3 r=vp(vUv+vec2(px.x,0.))-P,l=P-vp(vUv-vec2(px.x,0.)),u=vp(vUv+vec2(0.,px.y))-P,d=P-vp(vUv-vec2(0.,px.y)); vec3 dx=abs(r.z)<abs(l.z)?r:l,dy=abs(u.z)<abs(d.z)?u:d; vec3 N=normalize(cross(dx,dy));
  float RAD=1.15; float pr=min(RAD*uK.z/-P.z,.16); vec2 asp=vec2(uK.w,1.); float ph=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))*6.2831853; float s=0.;
  const int M=14; for(int i=0;i<M;i++){ float t=(float(i)+.5)/float(M); float a=t*6.2831853*5.+ph; vec2 q=vUv+vec2(cos(a),sin(a))*asp*pr*t*t; vec3 v=vp(q)-P; float vv=dot(v,v); float vn=dot(v,N)/sqrt(vv+1e-5); s+=max(vn-.09-.004*-P.z,0.)*max(1.-vv/(RAD*RAD),0.); }
  float ao=clamp(1.-s/float(M)*2.7,0.,1.); o=vec4(ao,0.,0.,1.); }`;
const BLUR = /* glsl */ `
precision highp float; precision highp sampler2D; in vec2 vUv; out vec4 o; uniform sampler2D tA,tD; uniform vec2 uDir; uniform vec4 uK;
float lin(float z){ return uK.x*uK.y/(uK.y-z*(uK.y-uK.x)); }
void main(){ vec2 px=uDir/vec2(textureSize(tA,0)); float z=lin(texture(tD,vUv).r); float a=lin(texture(tD,vUv+px).r)-z,b=z-lin(texture(tD,vUv-px).r); float g=abs(a)<abs(b)?a:b; float s=0.,w=0.; for(int i=-4;i<=4;i++){ vec2 q=vUv+px*float(i); float k=exp(-abs(lin(texture(tD,q).r)-z-g*float(i))*7./(.12+z*.02))*exp(-float(i*i)*.07); s+=texture(tA,q).r*k; w+=k; } o=vec4(s/w,0.,0.,1.); }`;
const DOWN = /* glsl */ `
precision highp float; precision highp sampler2D; in vec2 vUv; out vec4 o; uniform sampler2D tA; uniform float uFirst;
vec3 t(vec2 d){ vec2 p=d/vec2(textureSize(tA,0)); vec3 c=min(texture(tA,vUv+p).rgb,vec3(40.)); return uFirst>.5?c/(1.+max(c.r,max(c.g,c.b))*.6):c; }
void main(){ vec3 c=t(vec2(0))*.125+(t(vec2(-1,-1))+t(vec2(1,-1))+t(vec2(-1,1))+t(vec2(1,1)))*.125+(t(vec2(-2,0))+t(vec2(2,0))+t(vec2(0,-2))+t(vec2(0,2)))*.0625+(t(vec2(-2,-2))+t(vec2(2,-2))+t(vec2(-2,2))+t(vec2(2,2)))*.03125; o=vec4(c,1.); }`;
const UP = /* glsl */ `
precision highp float; precision highp sampler2D; in vec2 vUv; out vec4 o; uniform sampler2D tA;
void main(){ vec2 p=1.2/vec2(textureSize(tA,0)); vec3 c=vec3(0.); for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++) c+=texture(tA,vUv+p*vec2(x,y)).rgb*float((2-abs(x))*(2-abs(y))); o=vec4(c/16.,1.); }`;
const FINISH = /* glsl */ `
precision highp float; precision highp sampler2D; in vec2 vUv; out vec4 o; uniform sampler2D tA,tB,tDust; uniform float uExp,uTime,uFlash,uDust;
vec3 agx(vec3 v){ const mat3 M=mat3(.842479062253094,.0423282422610123,.0423756549057051,.0784335999999992,.878468636469772,.0784336,.0792237451477643,.0791661274605434,.879142973793104);
  v=max(M*v,1e-10); v=clamp((log2(v)+12.47393)/(4.026069+12.47393),0.,1.); vec3 x2=v*v,x4=x2*x2; return 15.5*x4*x2-40.14*x4*v+31.96*x4-6.868*x2*v+.4298*x2+.1191*v-.00232; }
vec3 agxOut(vec3 v){ const mat3 I=mat3(1.19687900512017,-.0528968517574562,-.0529716355144438,-.0980208811401368,1.15190312990417,-.0980434501171241,-.0990297440797205,-.0989611768448433,1.15107367264116); return I*v; }
float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
void main(){ vec3 c=texture(tA,vUv).rgb, b=texture(tB,vUv).rgb; if(uDust>.5){ vec4 d=texture(tDust,vUv); c=c*(1.-d.a)+d.rgb; } c=mix(c,b/6.,.11); vec2 q=vUv-.5; c*=1.-dot(q,q)*.55; c*=uExp*(1.+uFlash);
  c=agx(c); float l=dot(c,vec3(.2126,.7152,.0722)); c=l+(c-l)*1.28; c=pow(max(c,0.),vec3(1.5)); c*=mix(vec3(1.015,1.,.975),vec3(1.02,1.0,.965),l); c=max(agxOut(c),0.);
  c+=(h(gl_FragCoord.xy+fract(uTime)*61.)-.5)*.016; o=vec4(c,1.); }`;

/** Height of the yard at a point: flat where you work, an earth bank around the edge. */
export function groundHeight(x: number, z: number) {
  const r = Math.hypot(x, z * 1.08), a = Math.atan2(z, x);
  if (r < 34) return 0;
  const n = Math.sin(a * 3 + 1) * 0.5 + Math.sin(a * 7 + r * 0.05) * 0.35 + Math.sin(a * 13 - r * 0.13 + 2) * 0.22 + Math.sin(x * 0.31 + 1) * Math.sin(z * 0.27) * 0.3;
  const k = Math.min(1, (r - 34) / 20), s = k * k * (3 - 2 * k), far = Math.max(0, 1 - Math.max(0, r - 62) / 130);
  return s * (1.9 + n * 1.15) * (0.35 + 0.65 * far);
}
function yardGround() {
  const rs = [0];
  for (let r = 2; r < 34; r += 4) rs.push(r);
  for (let r = 34; r < 80; r += 1.5) rs.push(r);
  for (let r = 80; r < 640; r *= 1.12) rs.push(r);
  const A = 144, p: number[] = [], idx: number[] = [];
  rs.forEach((r, i) => { for (let k = 0; k <= A; k++) { const a = (k / A) * Math.PI * 2, x = Math.cos(a) * r, z = Math.sin(a) * r; p.push(x, groundHeight(x, z), z); if (i && k) { const q = i * (A + 1) + k; idx.push(q, q - A - 1, q - 1, q - 1, q - A - 1, q - A - 2); } } });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const N = g.getAttribute('normal');
  if (N.getY(500) < 0) { for (let i = 0; i < idx.length; i += 3) { const t = idx[i]!; idx[i] = idx[i + 1]!; idx[i + 1] = t; } g.setIndex(idx); g.computeVertexNormals(); }
  return g;
}

export class Stage {
  readonly r: THREE.WebGLRenderer;
  readonly light: LightRig;
  readonly scene = new THREE.Scene();
  readonly depth = new THREE.Scene();
  readonly cam = new THREE.PerspectiveCamera(38, 1, 0.25, 900);
  readonly u: Record<string, THREE.IUniform>;
  /** near, far, focal length, 1/aspect: shared with the dust shader. */
  readonly lens = { value: new THREE.Vector4() };
  dust: { scene: THREE.Scene; mat: THREE.ShaderMaterial; active: () => boolean } | null = null;
  exposure = 2.5;
  flash = 0;
  private poseTex!: THREE.DataTexture;
  private poseData!: Float32Array;
  private struct: THREE.Object3D[] = [];
  private readonly mats = new Map<string, THREE.ShaderMaterial>();
  private hdr!: THREE.WebGLRenderTarget; private half!: THREE.WebGLRenderTarget; private aoA!: THREE.WebGLRenderTarget; private aoB!: THREE.WebGLRenderTarget; private dustRT!: THREE.WebGLRenderTarget;
  private mips: THREE.WebGLRenderTarget[] = [];
  private readonly quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private readonly qs = new THREE.Scene();
  private readonly qc = new THREE.Camera();
  private readonly fx: Record<'ao' | 'blur' | 'down' | 'up' | 'finish', THREE.ShaderMaterial>;
  private time = 0;
  tris = 0;

  constructor(readonly canvas: HTMLCanvasElement, readonly q: Quality) {
    this.r = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', stencil: false, preserveDrawingBuffer: location.hash === '#shot' });
    this.r.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.r.autoClear = false;
    this.r.info.autoReset = false;
    this.light = new LightRig(this.r, q.sun, q.sky);
    const surf = bakeSurfaces(this.r, q.tex);
    this.u = { ...this.light.u, tAlb: { value: surf.albedo }, tNrm: { value: surf.normal }, uStress: { value: 0 }, tPose: { value: null }, uBlastP: { value: new THREE.Vector3() }, uBlastC: { value: new THREE.Color(0, 0, 0) } };
    this.quad.frustumCulled = false;
    this.qs.add(this.quad);
    const fx = (fs: string, uniforms: Record<string, THREE.IUniform>, extra: Partial<THREE.ShaderMaterialParameters> = {}) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: FS_QUAD, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending, ...extra });
    this.fx = {
      ao: fx(AO, { tD: { value: null }, uIP: { value: new THREE.Matrix4() }, uK: { value: new THREE.Vector4() }, uFrame: { value: 0 } }),
      blur: fx(BLUR, { tA: { value: null }, tD: { value: null }, uDir: { value: new THREE.Vector2() }, uK: { value: new THREE.Vector4() } }),
      down: fx(DOWN, { tA: { value: null }, uFirst: { value: 0 } }),
      up: fx(UP, { tA: { value: null } }, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation, transparent: true }),
      finish: fx(FINISH, { tA: { value: null }, tB: { value: null }, uExp: { value: 1 }, uTime: { value: 0 }, uFlash: { value: 0 }, tDust: { value: null }, uDust: { value: 0 } }),
    };
    const sky = new THREE.Mesh(new THREE.SphereGeometry(700, 48, 24), this.shader('out vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.); gl_Position=p.xyww; }', SKYF, { side: THREE.BackSide, depthWrite: false }));
    sky.frustumCulled = false; sky.renderOrder = 5;
    this.scene.add(sky);
    const gg = yardGround();
    const ground = new THREE.Mesh(gg, this.shader('out vec3 vP,vN; void main(){ vP=position; vN=normal; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }', GROUND));
    ground.frustumCulled = false; ground.renderOrder = 4;
    this.scene.add(ground);
    const gd = new THREE.Mesh(gg, this.shader('void main(){ gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }', 'precision highp float; out vec4 o; void main(){ o=vec4(1.); }'));
    gd.frustumCulled = false;
    this.depth.add(gd);
  }

  shader(vs: string, fs: string, extra: Partial<THREE.ShaderMaterialParameters> = {}, uniforms: Record<string, THREE.IUniform> = this.u) {
    return new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: vs, fragmentShader: fs, uniforms, defines: { PCF: this.q.pcf, BLOCKERS: this.q.blockers, SKYSTEP: this.q.skyStep }, blending: THREE.NoBlending, ...extra });
  }
  /** `caster` draws back faces only, so lit surfaces never shadow themselves. */
  material(kind: Kind, depthOnly = false, caster = false) {
    const k = kind + depthOnly + caster;
    let m = this.mats.get(k);
    if (!m) this.mats.set(k, (m = this.shader(VERT(kind, depthOnly), depthOnly ? 'precision highp float; out vec4 o; void main(){ o=vec4(1.); }' : FRAG, { side: caster ? THREE.BackSide : THREE.DoubleSide })));
    return m;
  }

  /** Adds a lit object to the scene, with matching copies for shadows and contact shading. */
  add(g: THREE.BufferGeometry, kind: Kind = 'obj', shadow = true): THREE.Mesh {
    const m = new THREE.Mesh(g, this.material(kind));
    m.frustumCulled = false;
    this.scene.add(m);
    const twin = (s: THREE.Scene) => { const c = new THREE.Mesh(g, this.material(kind, true, s === this.light.casters)); c.frustumCulled = false; c.matrixAutoUpdate = false; c.matrixWorldAutoUpdate = false; c.matrixWorld = m.matrixWorld;  s.add(c); m.userData.twins ??= []; m.userData.twins.push(c); };
    twin(this.depth);
    if (shadow) twin(this.light.casters);
    return m;
  }

  remove(m: THREE.Mesh) { m.removeFromParent(); for (const t of (m.userData.twins ?? []) as THREE.Mesh[]) t.removeFromParent(); m.geometry.dispose(); }

  setStructure(bp: Blueprint) {
    for (const o of this.struct) { o.removeFromParent(); (o as THREE.Mesh).geometry.dispose(); }
    this.struct = [];
    const g = buildMeshes(bp), n = bp.cells.length;
    this.tris = g.tris;
    const W = 768, H = Math.ceil((n * 3) / W);
    this.poseTex?.dispose();
    this.poseData = new Float32Array(W * H * 4);
    this.poseTex = new THREE.DataTexture(this.poseData, W, H, THREE.RGBAFormat, THREE.FloatType);
    this.u.tPose!.value = this.poseTex;
    for (let i = 0; i < n; i++) { this.poseData[i * 12 + 7] = 1; this.poseData[i * 12 + 3] = 0; this.poseData[i * 12 + 9] = (i * 0.61803) % 1; }
    this.poseTex.needsUpdate = true;
    const mk = (geo: THREE.BufferGeometry, mat: THREE.Material, s: THREE.Scene) => { const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; s.add(m); this.struct.push(m); return m; };
    mk(g.solid, this.material('pose'), this.scene);
    mk(g.solid, this.material('pose', true), this.depth);
    mk(g.proxy, this.material('pose', true, true), this.light.casters);
    let gm = this.mats.get('glass');
    if (!gm) this.mats.set('glass', (gm = this.shader(VERT('pose', false), GLASS, { transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.NormalBlending })));
    mk(g.glass, gm, this.scene).renderOrder = 10;
    this.light.frame(Math.max(20, bp.radius + 9, bp.height * 0.62 + 7), bp.height);
  }

  /** Uploads poses, blended between the last two physics steps. */
  setPoses(a: Float32Array, b: Float32Array, flags: Uint8Array, t: number) {
    const d = this.poseData, n = flags.length;
    for (let i = 0; i < n; i++) {
      const o = i * POSE, e = i * 12;
      for (let k = 0; k < 3; k++) d[e + k] = a[o + k]! + (b[o + k]! - a[o + k]!) * t;
      d[e + 3] = b[o + 3]!;
      const s = a[o + 4]! * b[o + 4]! + a[o + 5]! * b[o + 5]! + a[o + 6]! * b[o + 6]! + a[o + 7]! * b[o + 7]! < 0 ? -1 : 1;
      let l = 0;
      for (let k = 4; k < 8; k++) { const v = a[o + k]! * (1 - t) * s + b[o + k]! * t; d[e + k] = v; l += v * v; }
      l = 1 / Math.sqrt(l);
      for (let k = 4; k < 8; k++) d[e + k]! *= l;
      d[e + 8] = flags[i]!;
    }
    this.poseTex.needsUpdate = true;
  }

  resize(w: number, h: number, dpr: number) {
    const W = Math.max(2, Math.round(w * dpr)), Ht = Math.max(2, Math.round(h * dpr));
    this.r.setPixelRatio(1);
    this.r.setSize(W, Ht, false);
    this.cam.aspect = w / h;
    for (const t of [this.hdr, this.half, this.aoA, this.aoB, this.dustRT, ...this.mips]) t?.dispose();
    const type = THREE.HalfFloatType, lin = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter } as const;
    this.hdr = new THREE.WebGLRenderTarget(W, Ht, { type, samples: this.q.msaa, ...lin });
    const hw = Math.ceil(W / 2), hh = Math.ceil(Ht / 2), dt = new THREE.DepthTexture(hw, hh, THREE.UnsignedIntType);
    dt.minFilter = dt.magFilter = THREE.NearestFilter;
    this.half = new THREE.WebGLRenderTarget(hw, hh, { depthTexture: dt, type: THREE.UnsignedByteType });
    this.aoA = new THREE.WebGLRenderTarget(hw, hh, { type: THREE.UnsignedByteType, depthBuffer: false, ...lin });
    this.aoB = this.aoA.clone();
    this.dustRT = new THREE.WebGLRenderTarget(hw, hh, { type, depthBuffer: false, ...lin });
    this.mips = [];
    for (let i = 0, x = hw, y = hh; i < 6 && Math.min(x, y) > 6; i++, x = Math.ceil(x / 2), y = Math.ceil(y / 2)) this.mips.push(new THREE.WebGLRenderTarget(x, y, { type, depthBuffer: false, ...lin }));
    this.u.uRes!.value.set(W, Ht);
  }
  get depthTex() { return this.half.depthTexture; }

  private pass(m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) { this.quad.material = m; this.r.setRenderTarget(to); this.r.render(this.qs, this.qc); }

  render(dt: number) {
    const { r, cam, fx } = this;
    this.time += dt;
    r.info.reset();
    this.u.uFrame!.value = 0;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    this.scene.updateMatrixWorld();
    for (const o of this.scene.children) for (const t of (o.userData.twins ?? []) as THREE.Mesh[]) t.visible = o.visible;
    this.light.update(3);
    r.setRenderTarget(this.half);
    r.clear(true, true, false);
    r.render(this.depth, cam);
    const k = fx.ao.uniforms.uK!.value as THREE.Vector4;
    k.set(cam.near, cam.far, 0.5 / Math.tan((cam.fov * Math.PI) / 360), 1 / cam.aspect);
    fx.ao.uniforms.uIP!.value.copy(cam.projectionMatrixInverse);
    fx.ao.uniforms.tD!.value = this.half.depthTexture;
    this.pass(fx.ao, this.aoA);
    fx.blur.uniforms.tD!.value = this.half.depthTexture;
    fx.blur.uniforms.uK!.value.copy(k);
    for (const [a, b, x, y] of [[this.aoA, this.aoB, 1, 0], [this.aoB, this.aoA, 0, 1]] as const) { fx.blur.uniforms.tA!.value = a.texture; fx.blur.uniforms.uDir!.value.set(x, y); this.pass(fx.blur, b); }
    this.u.tAO!.value = this.aoA.texture;
    r.setRenderTarget(this.hdr);
    r.clear(true, true, false);
    r.render(this.scene, cam);
    const dusty = !!this.dust?.active();
    if (dusty) {
      this.lens.value.copy(k);
      this.dust!.mat.uniforms.tD!.value = this.half.depthTexture;
      r.setRenderTarget(this.dustRT);
      r.setClearColor(0x000000, 0);
      r.clear(true, false, false);
      r.render(this.dust!.scene, cam);
      fx.finish.uniforms.tDust!.value = this.dustRT.texture;
    }
    fx.finish.uniforms.uDust!.value = dusty ? 1 : 0;
    let src: THREE.Texture = this.hdr.texture;
    this.mips.forEach((m, i) => { fx.down.uniforms.tA!.value = src; fx.down.uniforms.uFirst!.value = i === 0 ? 1 : 0; this.pass(fx.down, m); src = m.texture; });
    for (let i = this.mips.length - 1; i > 0; i--) { fx.up.uniforms.tA!.value = this.mips[i]!.texture; this.pass(fx.up, this.mips[i - 1]!); }
    const f = fx.finish.uniforms;
    f.tA!.value = this.hdr.texture; f.tB!.value = this.mips[0]!.texture; f.uExp!.value = this.exposure; f.uTime!.value = this.time; f.uFlash!.value = this.flash;
    this.pass(fx.finish, null);
  }
}

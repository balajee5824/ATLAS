import React, { useEffect, useRef } from 'react';
import { Chip } from './Chip';

interface FooterProps {
  onOpenContact: () => void;
  onOpenDemo: () => void;
  onOpenCookiePrefs?: () => void;
}

/* Official Identia Figma CTA gradient texture (blurred layers) animated by the WebGL shader */
const FOOTER_GLOW_TEX =
  'data:image/png;base64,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';

const VERT =
  'attribute vec2 p;varying vec2 v;void main(){v=p*.5+.5;gl_Position=vec4(p,0.,1.);}';

const FRAG = `precision highp float;
uniform vec2 uRes;uniform float uTime;uniform vec2 uMouse;uniform float uHover;uniform float uVel;uniform float uIntro;
uniform vec3 uO;uniform sampler2D uTex;
varying vec2 v;
vec3 m289(vec3 x){return x-floor(x*(1./289.))*289.;}
vec2 m289(vec2 x){return x-floor(x*(1./289.))*289.;}
vec3 perm(vec3 x){return m289(((x*34.)+1.)*x);}
float sn(vec2 q){const vec4 C=vec4(.211324865405187,.366025403784439,-.577350269189626,.024390243902439);vec2 i=floor(q+dot(q,C.yy));vec2 x0=q-i+dot(i,C.xx);vec2 i1=(x0.x>x0.y)?vec2(1.,0.):vec2(0.,1.);vec4 x12=x0.xyxy+C.xxzz;x12.xy-=i1;i=m289(i);vec3 p=perm(perm(i.y+vec3(0.,i1.y,1.))+i.x+vec3(0.,i1.x,1.));vec3 m=max(.5-vec3(dot(x0,x0),dot(x12.xy,x12.xy),dot(x12.zw,x12.zw)),0.);m=m*m;m=m*m;vec3 x=2.*fract(p*C.www)-1.;vec3 h=abs(x)-.5;vec3 ox=floor(x+.5);vec3 a0=x-ox;m*=1.79284291400159-.85373472095314*(a0*a0+h*h);vec3 g;g.x=a0.x*x0.x+h.x*x0.y;g.yz=a0.yz*x12.xz+h.yz*x12.yw;return 130.*dot(m,g);}
void main(){
  float asp=uRes.x/uRes.y;float t=uTime;
  vec2 q=vec2(v.x,((1.-v.y)-.0877)/1.0754);
  vec2 M=vec2(uMouse.x,((1.-uMouse.y)-.0877)/1.0754);
  vec2 A=vec2(0.,.18+.06*sin(t*.33));
  vec2 md=v-uMouse;md.x*=asp;float infl=uHover*exp(-dot(md,md)*4.);
  q-=(q-M)*infl*(.24+.14*uVel);
  q-=(M-A)*.2*uHover;
  float sweep=.5-.5*cos(t*.7854);
  float reach=1.+1.35*sweep+.75*uHover*smoothstep(.15,.95,uMouse.x);
  q.x=A.x+(q.x-A.x)/reach;
  float s=(1.04+.28*(.5+.5*sin(t*.57)))*mix(.4,1.,uIntro);
  float ang=.17*sin(t*.29);float ca=cos(ang);float sa=sin(ang);
  vec2 d=q-A;d.x*=1.317;d=vec2(ca*d.x-sa*d.y,sa*d.x+ca*d.y);d.x/=1.317;
  q=A+d/s;
  q+=vec2(sn(q*2.+vec2(t*.15,-t*.1)),sn(q*2.+vec2(5.2-t*.12,1.3+t*.13)))*.05;
  vec4 c=texture2D(uTex,clamp(q,0.,1.));
  vec3 rgb=c.rgb/max(c.a,.001);
  float l=dot(rgb,vec3(.299,.587,.114));
  rgb=clamp(mix(vec3(l),rgb,1.3),0.,1.);
  rgb=pow(rgb,vec3(1.15));
  float a=1.-pow(1.-c.a,1.6);
  float k=smoothstep(-.02,.24,q.y)*smoothstep(1.,.8,v.y)*mix(.3,1.,uIntro);
  float b=.5+.5*sin(t*.35);
  vec3 col=mix(rgb,uO,.16*b*smoothstep(.3,.8,a))*a;
  float g=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5;
  gl_FragColor=vec4(col*k+g*.008*a,a*k);
}`;

export const Footer: React.FC<FooterProps> = ({ onOpenContact, onOpenDemo }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const footerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const cv = canvasRef.current;
    const wrap = footerRef.current;
    if (!cv || !wrap) return;

    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

    let cancelled = false;
    let raf = 0;
    let last = 0;
    let time = 0;
    let visible = true;
    let intro = reduce.matches ? 1 : 0;
    let playIntro = false;
    let hover = 0;
    let hoverTarget = 0;
    const mouse = [0.15, 0.7];
    const target = [0.15, 0.7];
    const mouseVel = [0, 0];

    let glState: {
      gl: WebGLRenderingContext;
      u: Record<string, WebGLUniformLocation | null>;
    } | null = null;

    const draw = () => {
      if (!glState) return;
      const { gl, u } = glState;
      const eased = intro < 0.5 ? 4 * intro ** 3 : 1 - (-2 * intro + 2) ** 3 / 2;
      gl.uniform1f(u.uTime, time);
      gl.uniform1f(u.uIntro, eased);
      gl.uniform2f(u.uMouse, mouse[0], mouse[1]);
      gl.uniform1f(u.uHover, hover);
      gl.uniform1f(u.uVel, Math.min(Math.hypot(mouseVel[0], mouseVel[1]) * 0.8, 1));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    const resize = () => {
      if (!glState) return;
      const r = cv.getBoundingClientRect();
      let w = Math.max(1, Math.round(r.width * 0.5));
      let h = Math.max(1, Math.round(r.height * 0.5));
      if (w > 1100) {
        h = Math.round((h * 1100) / w);
        w = 1100;
      }
      if (cv.width !== w || cv.height !== h) {
        cv.width = w;
        cv.height = h;
        glState.gl.viewport(0, 0, w, h);
        glState.gl.uniform2f(glState.u.uRes, w, h);
        draw();
      }
    };

    const frame = (now: number) => {
      raf = 0;
      if (!glState || cancelled) return;
      const dt = last ? Math.min((now - last) / 1000, 0.05) : 0.016;
      last = now;
      if (!reduce.matches) {
        time += dt;
        if (playIntro) intro = Math.min(intro + dt / 3.2, 1);
      }
      for (let i = 0; i < 2; i += 1) {
        mouseVel[i] += ((target[i] - mouse[i]) * 20 - mouseVel[i] * 9) * dt;
        mouse[i] += mouseVel[i] * dt;
      }
      hover += (hoverTarget - hover) * Math.min(dt * 3, 1);
      draw();
      if (visible && !reduce.matches) raf = requestAnimationFrame(frame);
    };

    const start = () => {
      if (!raf && glState && !cancelled) {
        last = 0;
        raf = requestAnimationFrame(frame);
      }
    };

    const stop = () => {
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const r = cv.getBoundingClientRect();
      if (!r.width || !r.height) return;
      target[0] = (e.clientX - r.left) / r.width;
      target[1] = 1 - (e.clientY - r.top) / r.height;
      hoverTarget = 1;
      if (reduce.matches) start();
    };

    const onPointerLeave = () => {
      hoverTarget = 0;
      if (reduce.matches) start();
    };

    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      const gl = cv.getContext('webgl', {
        alpha: true,
        premultipliedAlpha: true,
        antialias: false,
        depth: false,
        stencil: false,
        powerPreference: 'low-power',
      });
      if (!gl) return;

      const compile = (type: number, src: string) => {
        const s = gl.createShader(type);
        if (!s) return null;
        gl.shaderSource(s, src);
        gl.compileShader(s);
        return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null;
      };

      const vs = compile(gl.VERTEX_SHADER, VERT);
      const fs = compile(gl.FRAGMENT_SHADER, FRAG);
      if (!vs || !fs) return;

      const pr = gl.createProgram();
      if (!pr) return;
      gl.attachShader(pr, vs);
      gl.attachShader(pr, fs);
      gl.linkProgram(pr);
      if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return;
      gl.useProgram(pr);

      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(pr, 'p');
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

      const names = ['uRes', 'uTime', 'uMouse', 'uHover', 'uVel', 'uIntro', 'uO', 'uTex'] as const;
      const u: Record<string, WebGLUniformLocation | null> = {};
      names.forEach((n) => {
        u[n] = gl.getUniformLocation(pr, n);
      });
      gl.uniform1i(u.uTex, 0);
      // --swatch--glow-orange (#ea7a3c)
      gl.uniform3fv(u.uO, [234 / 255, 122 / 255, 60 / 255]);

      glState = { gl, u };

      const r0 = wrap.getBoundingClientRect();
      if (r0.top < window.innerHeight * 0.7 && r0.bottom > 0) {
        intro = 1;
        playIntro = true;
      }

      resize();
      draw();
      start();
    };
    img.src = FOOTER_GLOW_TEX;

    let resizeRafId: number | null = null;
    const ro = new ResizeObserver(() => {
      if (resizeRafId !== null) return;
      resizeRafId = window.requestAnimationFrame(() => {
        resizeRafId = null;
        if (cancelled) return;
        resize();
        start();
      });
    });
    ro.observe(cv);

    const visObs = new IntersectionObserver(
      ([entry]) => {
        visible = entry.isIntersecting;
        if (!visible) stop();
        else start();
      },
      { rootMargin: '400px 0px' }
    );
    visObs.observe(wrap);

    const introObs = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        playIntro = true;
        introObs.disconnect();
      },
      { rootMargin: '0px 0px -20% 0px' }
    );
    introObs.observe(wrap);

    if (finePointer) {
      wrap.addEventListener('pointermove', onPointerMove, { passive: true });
      wrap.addEventListener('pointerleave', onPointerLeave);
    }

    return () => {
      cancelled = true;
      if (resizeRafId !== null) window.cancelAnimationFrame(resizeRafId);
      stop();
      ro.disconnect();
      visObs.disconnect();
      introObs.disconnect();
      if (finePointer) {
        wrap.removeEventListener('pointermove', onPointerMove);
        wrap.removeEventListener('pointerleave', onPointerLeave);
      }
    };
  }, []);

  return (
    <footer ref={footerRef} id="footer" className="relative bg-[#f1eeee] text-black pt-16 pb-12 overflow-hidden border-t border-black/10">
      {/* Official WebGL Animated Glow Layer spanning CTA & Footer */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none"
        style={{
          backgroundImage:
            'radial-gradient(ellipse 60% 50% at 14% 44%, rgba(247, 148, 30, 0.30), transparent 72%), radial-gradient(ellipse 55% 48% at 86% 24%, rgba(79, 195, 232, 0.28), transparent 72%), radial-gradient(ellipse 45% 40% at 52% 88%, rgba(122, 193, 67, 0.14), transparent 72%)',
        }}
      >
        <canvas ref={canvasRef} data-testid="footer-glow-canvas" className="w-full h-full block" />
      </div>

      {/* Top CTA Section */}
      <div className="relative z-10 max-w-[1440px] mx-auto px-4 md:px-8">
        <div className="py-12 md:py-20 flex flex-col justify-between min-h-[340px] md:min-h-[420px]">
          {/* Top Chip */}
          <div>
            <Chip variant="right-side" className="text-[#0284C7]">
              One source of truth
            </Chip>
          </div>

          {/* Middle & Bottom Layout */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-end mt-8">
            <div className="lg:col-span-8">
              <h2 className="text-3xl sm:text-4xl md:text-5xl lg:text-[3.75rem] font-normal leading-[1.08] tracking-[-0.025em] text-black max-w-3xl">
                Past, present, and verified enterprise knowledge
              </h2>
            </div>

            <div className="lg:col-span-4 space-y-6 lg:pl-6">
              <p className="text-sm md:text-base text-black/80 font-normal leading-relaxed">
                Discover how 1CH ATLAS unifies company documents, connected apps, AI search, and content governance in one place.
              </p>

              <div className="flex items-center">
                <button
                  type="button"
                  onClick={onOpenDemo}
                  className="btn-merge-right px-6 py-3 bg-[#DFF4FC]/95 text-[#0369A1] text-sm font-medium whitespace-nowrap shrink-0 hover:bg-[#C7EBFA] transition-colors cursor-pointer backdrop-blur-sm"
                >
                  Sign in ↗
                </button>
                <button
                  type="button"
                  onClick={onOpenContact}
                  className="btn-merge-left -ml-1 px-6 py-3 bg-[#F7941E] text-white text-sm font-medium whitespace-nowrap shrink-0 hover:bg-[#DF7E0D] transition-colors cursor-pointer"
                >
                  IT Support
                </button>
              </div>
            </div>
          </div>

          <div className="mt-10 pt-6 border-t border-black/10 flex flex-wrap items-center justify-between gap-4 text-xs text-black/65">
            <span>© {new Date().getFullYear()} 1CloudHub · 1CH ATLAS Internal Knowledge Platform</span>
            <span className="font-mono-identia uppercase tracking-wider text-[11px] text-black/50">
              Internal Portal · 1CloudHub SSO
            </span>
          </div>
        </div>
      </div>
    </footer>
  );
};

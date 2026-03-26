/**
 * GESTURE SPARKS — Silk Ribbon Physics Engine (Smoothed & Debugged)
 * Maximum smoothness: interpolated tracking, tuned physics, clean rendering
 */
"use strict";

// ── CONFIG ────────────────────────────────────────────────────────────────────
const CONFIG = {
  SEGMENTS:     60,       // more nodes = smoother ribbon
  SEGMENT_LEN:  12,       // shorter segments = tighter, more responsive
  RIBBON_WIDTH: 7,

  // Physics — tuned for real silk feel
  DAMPING:      0.982,    // slight velocity retention
  TENSION:      0.52,     // constraint stiffness
  ITERATIONS:   12,       // more iterations = more stable at speed

  // Wind — gentle omnidirectional float
  WIND_STRENGTH: 0.022,
  WIND_SPEED:    0.0012,

  // Head tracking smoothing
  // Lerp factor: 1.0 = instant snap, 0.1 = very laggy
  // 0.35 = feels like silk attached to finger — slight natural lag
  HEAD_LERP:    0.35,

  COLORS: [
    { a: '#00ffe8', b: '#00aacc', glow: '#00ffff' },
    { a: '#aa44ff', b: '#6600cc', glow: '#cc88ff' },
    { a: '#ff44cc', b: '#aa0077', glow: '#ff88ee' },
    { a: '#44aaff', b: '#0055cc', glow: '#88ccff' },
    { a: '#00ffaa', b: '#007755', glow: '#88ffcc' },
  ],

  FINGERTIPS: [4, 8, 12, 16, 20],
};

// ── Noise ─────────────────────────────────────────────────────────────────────
function hash(n) { n = Math.sin(n)*43758.5453123; return n-Math.floor(n); }
function sn(x) {
  const i=Math.floor(x), f=x-i, u=f*f*(3-2*f);
  return hash(i)*(1-u)+hash(i+1)*u;
}
function windX(x,y,t,s){ return (sn(x*0.003+t*0.28+s)-0.5)*2+(sn(y*0.004+t*0.19+s*3)-0.5)*1.2+(sn((x+y)*0.002+t*0.11+s*5)-0.5)*0.8; }
function windY(x,y,t,s){ return (sn(y*0.003+t*0.25+s*2)-0.5)*2+(sn(x*0.004+t*0.16+s*4)-0.5)*1.2+(sn((x-y)*0.002+t*0.09+s*6)-0.5)*0.8; }

// ── STATE ─────────────────────────────────────────────────────────────────────
const state = {
  hands: [], canvas: null, ctx: null,
  W: 0, H: 0, t: 0, running: false,
  fistState:   new Map(),
  shockwaves:  [],
  gravityMode: 'space',
  gravityT:    0,
};

// ── Node ──────────────────────────────────────────────────────────────────────
class Node {
  constructor(x,y){ this.x=x; this.y=y; this.px=x; this.py=y; this.pinned=false; }
}

// ── Shockwave ─────────────────────────────────────────────────────────────────
class Shockwave {
  constructor(x,y,type){
    this.x=x; this.y=y; this.type=type;
    this.r=0;
    this.life = type==='boom'?70:35;
    this.maxLife=this.life;
    this.speed = type==='boom'?42:4.5;
  }
  get progress(){ return 1-this.life/this.maxLife; }
  get alive(){ return this.life>0; }
  update(){ this.r+=this.speed; this.life--; }
  draw(ctx){
    const p=this.progress;
    const a=this.type==='boom'
      ? Math.max(0,(1-p)*(1-p)*0.90)
      : Math.max(0,(1-p)*0.50);
    if(a<0.01) return;

    if(this.type==='boom'){
      for(let ring=0;ring<4;ring++){
        const rr=Math.max(0,this.r-ring*30);
        if(rr<=0) continue;
        const ra=a*(1-ring*0.2);
        const w=(4-ring)*4*(1-p*0.5);
        const g=ctx.createRadialGradient(this.x,this.y,Math.max(0,rr-w*3),this.x,this.y,rr+w*3);
        g.addColorStop(0,'rgba(255,255,255,0)');
        g.addColorStop(0.4,`rgba(180,100,255,${(ra*0.4).toFixed(3)})`);
        g.addColorStop(0.75,`rgba(255,200,255,${(ra*0.85).toFixed(3)})`);
        g.addColorStop(0.9,`rgba(255,255,255,${ra.toFixed(3)})`);
        g.addColorStop(1,'rgba(255,255,255,0)');
        ctx.fillStyle=g;
        ctx.beginPath();
        ctx.arc(this.x,this.y,rr+w*3,0,Math.PI*2);
        ctx.arc(this.x,this.y,Math.max(0,rr-w*3),0,Math.PI*2,true);
        ctx.fill();
      }
      if(p<0.07){
        const fa=(1-p/0.07)*0.5;
        ctx.fillStyle=`rgba(220,180,255,${fa.toFixed(3)})`;
        ctx.fillRect(0,0,ctx.canvas.width,ctx.canvas.height);
      }
    } else {
      const pulse=0.6+0.4*Math.sin(Date.now()*0.015);
      const g=ctx.createRadialGradient(this.x,this.y,Math.max(0,this.r-9),this.x,this.y,this.r+9);
      g.addColorStop(0,'rgba(180,80,255,0)');
      g.addColorStop(0.5,`rgba(220,140,255,${(a*pulse*0.7).toFixed(3)})`);
      g.addColorStop(1,'rgba(255,200,255,0)');
      ctx.fillStyle=g;
      ctx.beginPath();
      ctx.arc(this.x,this.y,this.r+9,0,Math.PI*2);
      ctx.arc(this.x,this.y,Math.max(0,this.r-9),0,Math.PI*2,true);
      ctx.fill();
    }
  }
}

// ── Ribbon ────────────────────────────────────────────────────────────────────
class Ribbon {
  constructor(x,y,ci){
    this.ci   = ci%CONFIG.COLORS.length;
    this.col  = CONFIG.COLORS[this.ci];
    this.nodes= [];
    this.seed = Math.random()*100;
    this.bursting=false; this.burstT=0;

    // ── Key improvement: initialise nodes in a gentle curve, not a pile ──────
    // Nodes spread out slightly upward so ribbon looks natural from frame 1
    for(let i=0;i<CONFIG.SEGMENTS;i++){
      const spread = i * 1.5;
      const nx = x + (Math.random()-0.5)*spread*0.3;
      const ny = y - spread*0.2 + (Math.random()-0.5)*spread*0.2;
      this.nodes.push(new Node(nx,ny));
    }
    this.nodes[0].pinned=true;

    // Smooth head position for interpolation
    this.headX = x; this.headY = y;
  }

  // ── Smooth head update — interpolate toward target ────────────────────────
  // This is the KEY to smooth tracking — removes jitter from MediaPipe
  setHead(tx, ty){
    // Lerp smoothly toward target finger position
    this.headX += (tx - this.headX) * CONFIG.HEAD_LERP;
    this.headY += (ty - this.headY) * CONFIG.HEAD_LERP;
    this.nodes[0].x = this.headX;
    this.nodes[0].y = this.headY;
    // Also update previous so Verlet doesn't see a jump
    this.nodes[0].px = this.headX;
    this.nodes[0].py = this.headY;
  }

  collapseToward(tx,ty,str){
    for(let i=0;i<this.nodes.length;i++){
      const n=this.nodes[i], frac=i/(this.nodes.length-1);
      const pull=str*(0.2+frac*0.8);
      n.px -= (tx - n.x) * pull;
      n.py -= (ty - n.y) * pull;
    }
  }

  triggerCollapse(){
    for(let i=1;i<this.nodes.length;i++){
      const frac=i/(this.nodes.length-1);
      const ang=Math.random()*Math.PI*2;
      const spd=6+frac*18+Math.random()*8;
      this.nodes[i].px=this.nodes[i].x+Math.cos(ang)*spd;
      this.nodes[i].py=this.nodes[i].y+Math.sin(ang)*spd;
    }
    this.bursting=true; this.burstT=0;
  }

  update(W,H,t){
    const N=this.nodes;
    const ws=CONFIG.WIND_STRENGTH;

    for(let i=1;i<N.length;i++){
      const n=N[i];
      let vx=(n.x-n.px)*CONFIG.DAMPING;
      let vy=(n.y-n.py)*CONFIG.DAMPING;

      // Wind — scale by node index so tail flutters more than head
      const windFrac=0.3+0.7*(i/N.length);
      const wx=windX(n.x,n.y,t,this.seed+i*0.1)*ws*W*0.010*windFrac;
      const wy=windY(n.x,n.y,t,this.seed+i*0.15)*ws*W*0.010*windFrac;

      // Gravity
      let gForce=0;
      if(state.gravityMode==='rise'){
        const rT=state.gravityT/120;
        gForce=-1.80*Math.max(0,1-rT*rT*0.55);
      }

      n.px=n.x; n.py=n.y;
      n.x+=vx+wx;
      n.y+=vy+wy+gForce;

      // Boundary
      const m=80;
      if(n.x<-m)n.x=-m; if(n.x>W+m)n.x=W+m;
      if(n.y<-m)n.y=-m; if(n.y>H+m)n.y=H+m;
    }

    // ── Distance constraints ─────────────────────────────────────────────────
    for(let iter=0;iter<CONFIG.ITERATIONS;iter++){
      for(let i=0;i<N.length-1;i++){
        const a=N[i],b=N[i+1];
        const dx=b.x-a.x, dy=b.y-a.y;
        const dist=Math.sqrt(dx*dx+dy*dy)||0.001;
        const diff=(dist-CONFIG.SEGMENT_LEN)/dist*CONFIG.TENSION*0.5;
        const cx=dx*diff, cy=dy*diff;
        if(!a.pinned){a.x+=cx;a.y+=cy;}
        if(!b.pinned){b.x-=cx;b.y-=cy;}
      }
    }
  }

  draw(ctx){
    const N=this.nodes;
    if(N.length<3) return;

    // Build left/right edge arrays for ribbon geometry
    const left=[], right=[];
    for(let i=0;i<N.length;i++){
      const prev=N[Math.max(0,i-1)], next=N[Math.min(N.length-1,i+1)];
      const tx=next.x-prev.x, ty=next.y-prev.y;
      const tl=Math.sqrt(tx*tx+ty*ty)||1;
      const nx=-ty/tl, ny=tx/tl;
      const frac=i/(N.length-1);
      // Taper: full width at head, tapers to sharp point at tail
      const w=CONFIG.RIBBON_WIDTH*(1-frac*0.80)*(Math.sin((1-frac)*Math.PI)*0.4+0.6);
      left.push ({x:N[i].x+nx*w, y:N[i].y+ny*w});
      right.push({x:N[i].x-nx*w, y:N[i].y-ny*w});
    }

    const head=N[0], tail=N[N.length-1];

    // ── 3 glow passes ─────────────────────────────────────────────────────────
    ctx.save();
    ctx.lineJoin='round'; ctx.lineCap='round';
    for(let pass=0;pass<3;pass++){
      const gw=(3-pass)*6, ga=[0.06,0.12,0.20][pass];
      this._drawPath(ctx, N);
      ctx.strokeStyle=this.col.glow;
      ctx.lineWidth=gw; ctx.globalAlpha=ga;
      ctx.stroke();
    }

    // ── Main filled ribbon ─────────────────────────────────────────────────
    this._drawClosedPath(ctx, left, right);
    let grad;
    try{ grad=ctx.createLinearGradient(head.x,head.y,tail.x,tail.y); }
    catch(e){ grad=ctx.createLinearGradient(0,0,0,state.H); }
    grad.addColorStop(0.00, this.col.a+'ff');
    grad.addColorStop(0.20, this.col.a+'dd');
    grad.addColorStop(0.50, this.col.b+'99');
    grad.addColorStop(0.80, this.col.b+'44');
    grad.addColorStop(1.00, this.col.b+'00');

    const bBoost=this.bursting?Math.max(0,1-this.burstT/50)*0.15:0;
    ctx.globalAlpha=0.85+bBoost;
    ctx.fillStyle=grad; ctx.fill();

    // ── Bright spine highlight ─────────────────────────────────────────────
    ctx.beginPath(); ctx.moveTo(N[0].x,N[0].y);
    for(let i=1;i<N.length-1;i++){
      ctx.quadraticCurveTo(N[i].x,N[i].y,(N[i].x+N[i+1].x)*0.5,(N[i].y+N[i+1].y)*0.5);
    }
    ctx.lineTo(N[N.length-1].x,N[N.length-1].y);
    let sg;
    try{ sg=ctx.createLinearGradient(head.x,head.y,tail.x,tail.y); }
    catch(e){ sg=ctx.createLinearGradient(0,0,0,state.H); }
    sg.addColorStop(0.00,'rgba(255,255,255,0.95)');
    sg.addColorStop(0.12,this.col.a+'cc');
    sg.addColorStop(0.45,this.col.a+'55');
    sg.addColorStop(1.00,this.col.b+'00');
    ctx.strokeStyle=sg; ctx.lineWidth=1.8; ctx.globalAlpha=0.92; ctx.stroke();

    if(this.bursting){ this.burstT++; if(this.burstT>60)this.bursting=false; }
    ctx.restore();
  }

  _drawPath(ctx, nodes){
    ctx.beginPath(); ctx.moveTo(nodes[0].x,nodes[0].y);
    for(let i=1;i<nodes.length-1;i++)
      ctx.quadraticCurveTo(nodes[i].x,nodes[i].y,(nodes[i].x+nodes[i+1].x)*0.5,(nodes[i].y+nodes[i+1].y)*0.5);
    ctx.lineTo(nodes[nodes.length-1].x,nodes[nodes.length-1].y);
  }

  _drawClosedPath(ctx,left,right){
    ctx.beginPath(); ctx.moveTo(left[0].x,left[0].y);
    for(let i=1;i<left.length-1;i++)
      ctx.quadraticCurveTo(left[i].x,left[i].y,(left[i].x+left[i+1].x)*0.5,(left[i].y+left[i+1].y)*0.5);
    ctx.lineTo(left[left.length-1].x,left[left.length-1].y);
    ctx.lineTo(right[right.length-1].x,right[right.length-1].y);
    for(let i=right.length-2;i>0;i--)
      ctx.quadraticCurveTo(right[i].x,right[i].y,(right[i].x+right[i-1].x)*0.5,(right[i].y+right[i-1].y)*0.5);
    ctx.lineTo(right[0].x,right[0].y);
    ctx.closePath();
  }
}

// ── Canvas ────────────────────────────────────────────────────────────────────
function initCanvas(){
  state.canvas=document.getElementById('canvas');
  state.ctx=state.canvas.getContext('2d');
  resize(); window.addEventListener('resize',resize);
}
function resize(){
  state.W=state.canvas.width=window.innerWidth;
  state.H=state.canvas.height=window.innerHeight;
}

// ── Coordinate mapping ────────────────────────────────────────────────────────
function toScreen(lm){
  return { x:(1-lm.x)*state.W, y:lm.y*state.H };
}

// ── Fist detection ────────────────────────────────────────────────────────────
function detectFist(lm){
  const wrist=lm[0];
  let closed=0;
  [[4,2],[8,5],[12,9],[16,13],[20,17]].forEach(([tip,mcp])=>{
    const td=Math.hypot(lm[tip].x-wrist.x, lm[tip].y-wrist.y);
    const md=Math.hypot(lm[mcp].x-wrist.x, lm[mcp].y-wrist.y);
    if(td<md*0.82) closed++;
  });
  return closed>=4;
}

// ── Ribbon map ────────────────────────────────────────────────────────────────
const ribbonMap=new Map();

function updateRibbons(){
  const activeKeys=new Set();
  const activeHandIds=new Set();

  for(const hand of state.hands){
    const hid=hand._id;
    activeHandIds.add(hid);
    const isFist=detectFist(hand.landmarks);

    if(!state.fistState.has(hid))
      state.fistState.set(hid,{wasFist:false,chargeT:0,chargeLevel:0,chargeOrigin:null});
    const fs=state.fistState.get(hid);
    const justOpened=fs.wasFist&&!isFist;
    fs.wasFist=isFist;

    const wristPos=toScreen(hand.landmarks[0]);

    // Charge while fist held
    if(isFist){
      fs.chargeT=(fs.chargeT||0)+1;
      fs.chargeLevel=Math.min(1,fs.chargeT/60);
      fs.chargeOrigin=wristPos;
      const interval=Math.max(3,10-Math.floor(fs.chargeLevel*7));
      if(fs.chargeT%interval===0)
        state.shockwaves.push(new Shockwave(wristPos.x,wristPos.y,'charge'));
    }

    // BOOM on open
    if(justOpened){
      const held=fs.chargeT||0;
      const charge=Math.min(1,held/60);
      fs.chargeT=0; fs.chargeLevel=0;

      if(held>8){
        state.shockwaves.push(new Shockwave(wristPos.x,wristPos.y,'boom'));
        setTimeout(()=>state.shockwaves.push(new Shockwave(wristPos.x,wristPos.y,'boom')),75);
        setTimeout(()=>state.shockwaves.push(new Shockwave(wristPos.x,wristPos.y,'boom')),150);

        for(const ribbon of ribbonMap.values()){
          ribbon.triggerCollapse();
          for(let ni=0;ni<ribbon.nodes.length;ni++){
            const frac=ni/(ribbon.nodes.length-1);
            const kick=(15+frac*35)*(0.4+charge*0.6);
            ribbon.nodes[ni].py += kick;
            ribbon.nodes[ni].px -= (Math.random()-0.5)*10;
          }
        }
        state.gravityMode='rise'; state.gravityT=0;
      }
    } else if(!isFist){
      fs.chargeLevel=0;
    }

    for(let fi=0;fi<CONFIG.FINGERTIPS.length;fi++){
      const lm=hand.landmarks[CONFIG.FINGERTIPS[fi]];
      if(!lm) continue;
      const key=hid*10+fi;
      activeKeys.add(key);
      const pos=toScreen(lm);

      if(!ribbonMap.has(key))
        ribbonMap.set(key,new Ribbon(pos.x,pos.y,fi));

      const ribbon=ribbonMap.get(key);
      if(isFist) ribbon.collapseToward(wristPos.x,wristPos.y,0.15);
      else       ribbon.setHead(pos.x,pos.y);
    }
  }

  for(const [key] of ribbonMap)
    if(!activeKeys.has(key)) ribbonMap.delete(key);

  for(const hid of state.fistState.keys())
    if(!activeHandIds.has(hid)) state.fistState.delete(hid);
}

// ── Render loop ───────────────────────────────────────────────────────────────
function renderLoop(){
  if(!state.running) return;
  requestAnimationFrame(renderLoop);

  const{ctx,W,H}=state;
  state.t++;

  if(state.gravityMode==='rise'){
    state.gravityT++;
    if(state.gravityT>120){state.gravityMode='space';state.gravityT=0;}
  }

  ctx.clearRect(0,0,W,H);
  updateRibbons();

  for(const ribbon of ribbonMap.values())
    ribbon.update(W,H,state.t*CONFIG.WIND_SPEED);

  ctx.globalCompositeOperation='lighter';

  // Shockwaves
  for(let i=state.shockwaves.length-1;i>=0;i--){
    const sw=state.shockwaves[i];
    sw.update(); if(!sw.alive){state.shockwaves.splice(i,1);continue;}
    sw.draw(ctx);
  }

  // Charge aura
  for (const fs of state.fistState.values()) {
    if(fs.chargeLevel>0.05&&fs.chargeOrigin){
      const cl=fs.chargeLevel;
      const pulse=0.7+0.3*Math.sin(state.t*0.22);
      const aR=40+cl*130*pulse;
      const ag=ctx.createRadialGradient(fs.chargeOrigin.x,fs.chargeOrigin.y,0,fs.chargeOrigin.x,fs.chargeOrigin.y,aR);
      ag.addColorStop(0,`rgba(255,180,255,${(cl*0.65*pulse).toFixed(3)})`);
      ag.addColorStop(0.4,`rgba(180,80,255,${(cl*0.38*pulse).toFixed(3)})`);
      ag.addColorStop(1,'rgba(100,0,255,0)');
      ctx.fillStyle=ag; ctx.beginPath(); ctx.arc(fs.chargeOrigin.x,fs.chargeOrigin.y,aR,0,Math.PI*2); ctx.fill();
    }
  }

  // Ribbons
  for(const ribbon of ribbonMap.values()) ribbon.draw(ctx);
  ctx.globalCompositeOperation='source-over';
}

// ── MediaPipe ─────────────────────────────────────────────────────────────────
function startMediaPipe(){
  const video=document.getElementById('video');
  const hands=new Hands({locateFile:f=>`https://cdn.jsdelivr.net/npm/@mediapipe/hands/${f}`});

  hands.setOptions({
    maxNumHands:2,
    modelComplexity:1,
    minDetectionConfidence:0.75,
    minTrackingConfidence:0.75,  // higher = more stable tracking, less jitter
  });

  const prevMap=new Map();
  let idCtr=0;
  const handIds=new Map();

  // ── Landmark smoothing buffer ─────────────────────────────────────────────
  // Store last 3 frames of landmarks and average them
  // This kills 90% of MediaPipe jitter at source
  const smoothBuf=new Map(); // handIdx → [frame0, frame1, frame2]
  const SMOOTH_FRAMES=3;

  hands.onResults(results=>{
    const multi=results.multiHandLandmarks||[];
    const handedness = results.multiHandedness || [];
    const newHands=[];

    const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
    const prevEntries=Array.from(prevMap.entries());
    const assignedKeys=new Set();

    const matches=multi.map((lm,idx)=>{
      const label=handedness[idx]?handedness[idx].label:'Unknown';
      let bestKey=null, minDist=0.12;
      for(const [key,prevLms] of prevEntries){
        const d=dist(lm[0],prevLms[0]);
        if(d<minDist){ minDist=d; bestKey=key; }
      }
      if(bestKey && !assignedKeys.has(bestKey)){
        assignedKeys.add(bestKey);
        return {lm, key:bestKey};
      }
      return {lm, label};
    });

    matches.forEach(m=>{
      if(!m.key){
        let k=m.label;
        while(assignedKeys.has(k)) k+='_alt';
        assignedKeys.add(k);
        m.key=k;
      }
      const {lm:rawLandmarks,key}=m;
      if(!handIds.has(key)) handIds.set(key,idCtr++);

      if(!smoothBuf.has(key)) smoothBuf.set(key,[]);
      const buf=smoothBuf.get(key);
      buf.push(rawLandmarks);
      if(buf.length>SMOOTH_FRAMES) buf.shift();

      const landmarks=rawLandmarks.map((_,li)=>({
        x: buf.reduce((s,f)=>s+f[li].x,0)/buf.length,
        y: buf.reduce((s,f)=>s+f[li].y,0)/buf.length,
        z: buf.reduce((s,f)=>s+f[li].z,0)/buf.length,
      }));

      prevMap.set(key,landmarks.map(l=>({...l})));
      newHands.push({landmarks,_id:handIds.get(key)});
    });

    for(const key of handIds.keys()){
      if(!assignedKeys.has(key)){
        prevMap.delete(key);
        handIds.delete(key);
        smoothBuf.delete(key);
      }
    }

    state.hands=newHands;
  });

  const camera=new Camera(video,{
    onFrame:async()=>{await hands.send({image:video});},
    width:640,height:480,facingMode:'user',
  });

  if(window.setLoadingMsg) window.setLoadingMsg('LOADING MEDIAPIPE MODEL…');
  camera.start()
    .then(()=>{
      if(window.setLoadingMsg) window.setLoadingMsg('MODEL LOADED. STARTING…');
      setTimeout(()=>{
        document.getElementById('overlay').classList.add('hidden');
        document.getElementById('overlay-dim').classList.add('hidden');
        state.running=true;
        renderLoop();
      },800);
    })
    .catch(err=>{
      console.error(err);
      document.getElementById('error-msg').textContent='CAMERA ACCESS DENIED OR NOT AVAILABLE.';
      document.getElementById('start-btn').disabled=false;
      document.getElementById('start-btn').textContent='RETRY';
    });
}

// ── Boot ──────────────────────────────────────────────────────────────────────
initCanvas();
document.getElementById('start-btn').addEventListener('click',()=>{
  document.getElementById('start-btn').disabled=true;
  document.getElementById('start-btn').textContent='INITIALIZING…';
  document.getElementById('error-msg').textContent='';
  startMediaPipe();
});
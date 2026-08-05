// ── Well schematic renderer ───────────────────────────────────
const SCH = {
  W: 200, H: 600, PAD_T: 35, PAD_B: 20,
  WELL_CX: 72,
  HW: { riser:26, prevCsg:18, liner:11, oh:20 },
  C: {
    bg:'#151c2c', grid:'#1e2a3a', text:'#c8d6e5', dim:'#4a6070',
    formation:'#4a3728', casing:'#718096', liner:'#2d4a6e',
    mud:'#1a4a7a', spacer:'#7a5a00', lead:'#1a5c3a', tail:'#0e3320',
    riser:'#1a3a5c', toc:'#4ade80', lt:'#fbbf24',
  },
  drag: {active:false, item:null, svgRect:null},
};

function initSchematic() {
  const svg = document.getElementById('well-svg');
  const cvs = document.getElementById('pressure-canvas');
  if (!svg || !cvs) return;
  const cont = document.getElementById('schematic-col');
  const h = cont ? Math.max(500, cont.clientHeight - 10) : 600;
  SCH.H = h;
  svg.setAttribute('viewBox', `0 0 ${SCH.W} ${h}`);
  svg.setAttribute('height', h);
  cvs.height = h;
  svg.addEventListener('mousedown', _dragStart);
  svg.addEventListener('touchstart', _touchStart, {passive:false});
}

function renderSchematic(st, res) {
  if (!res) return;
  _drawWell(st, res);
  _drawChart(st, res);
}

// ── Coordinate helpers ────────────────────────────────────────
function _dY(md, maxMD) {
  return SCH.PAD_T + (md / maxMD) * (SCH.H - SCH.PAD_T - SCH.PAD_B);
}
function _yD(y, maxMD) {
  return ((y - SCH.PAD_T) / (SCH.H - SCH.PAD_T - SCH.PAD_B)) * maxMD;
}

// ── SVG drawing ───────────────────────────────────────────────
function _drawWell(st, res) {
  const svg = document.getElementById('well-svg');
  if (!svg) return;
  while (svg.firstChild) svg.removeChild(svg.firstChild);

  const maxMD = st.liner.shoeMD;
  const Y = md => _dY(md, maxMD);
  const C = SCH.C, HW = SCH.HW, cx = SCH.WELL_CX;

  // background
  _rect(svg, 0, 0, SCH.W, SCH.H, C.bg);

  // depth scale
  _depthScale(svg, maxMD, Y, C);

  // formation (open hole zone)
  for (const hs of (res.openHoleSections||[])) {
    _rect(svg, cx-HW.oh, Y(hs.fromMD), HW.oh*2, Y(hs.toMD)-Y(hs.fromMD), C.formation);
  }

  // annular fluid fill
  _fluidFill(svg, st, maxMD, Y, C, HW, cx);

  // previous casing walls
  const pcShoeY = Y(st.prevCasing.shoeMD);
  _rect(svg, cx-HW.prevCsg,       0, 4, pcShoeY, C.casing);
  _rect(svg, cx+HW.prevCsg-4,     0, 4, pcShoeY, C.casing);
  _line(svg, cx-HW.prevCsg, pcShoeY, cx+HW.prevCsg, pcShoeY, C.casing, 2);
  _text(svg, cx+HW.prevCsg+4, pcShoeY+4, `${st.prevCasing.shoeMD}'`, C.dim, 7, 'start');

  // riser
  if (st.riser.enabled && st.riser.bottomMD>0) {
    const rb=Y(st.riser.bottomMD);
    _rect(svg, cx-HW.riser,     0, 4, rb, C.riser);
    _rect(svg, cx+HW.riser-4,   0, 4, rb, C.riser);
    _text(svg, cx+HW.riser+3, 14, 'Riser', C.dim, 7, 'start');
  }

  // liner walls
  const lTopY = Y(st.liner.hangerMD), lBotY = Y(st.liner.shoeMD);
  _rect(svg, cx-HW.liner,      lTopY, 3, lBotY-lTopY, C.liner);
  _rect(svg, cx+HW.liner-3,    lTopY, 3, lBotY-lTopY, C.liner);
  // liner shoe (triangle)
  _poly(svg, [[cx-HW.liner,lBotY-8],[cx+HW.liner,lBotY-8],[cx,lBotY]], C.liner);

  // float collar
  const fcY = Y(st.liner.floatCollarMD);
  _line(svg, cx-HW.liner+3, fcY, cx+HW.liner-3, fcY, '#ecc94b', 1.5);
  _text(svg, cx-HW.liner-2, fcY+3, 'FC', C.dim, 7, 'end');

  // liner hanger diamonds
  const hY = Y(st.liner.hangerMD);
  _diamond(svg, cx-HW.prevCsg, hY, 5, '#f6ad55');
  _diamond(svg, cx+HW.prevCsg, hY, 5, '#f6ad55');
  _text(svg, cx+HW.prevCsg+4, hY+3, 'LH', C.dim, 7, 'start');

  // landing string (HWDP + DP)
  const hwdpTopMD = Math.max(0, st.liner.hangerMD - st.hwdp.length);
  _rect(svg, cx-3, Y(hwdpTopMD), 6, hY-Y(hwdpTopMD), '#48bb78');   // HWDP
  _rect(svg, cx-2, 0, 4, Y(hwdpTopMD), '#4299e1');                   // DP

  // draggable handles
  _handle(svg, 'toc',      cx+HW.prevCsg+2, Y(st.tocMD),      `TOC ${Math.round(st.tocMD)}'`,      C.toc);
  _handle(svg, 'leadTail', cx+HW.prevCsg+2, Y(st.leadTailMD), `L/T ${Math.round(st.leadTailMD)}'`, C.lt);

  // depth label at shoe
  _text(svg, cx+HW.liner+3, lBotY+3, `${st.liner.shoeMD}'`, C.dim, 7, 'start');
}

function _fluidFill(svg, st, maxMD, Y, C, HW, cx) {
  const prevShoe = st.prevCasing.shoeMD;
  const liner    = st.liner;

  // Draw one depth band with correct outer boundary
  const drawBand = (fromMD, toMD, col) => {
    if (toMD<=fromMD) return;
    // Cased-hole part (inside prev casing)
    const chF=Math.max(fromMD,liner.hangerMD), chT=Math.min(toMD,prevShoe);
    if (chT>chF) {
      const ow=HW.prevCsg-4;
      _rect(svg, cx-ow,      Y(chF), ow-HW.liner,   Y(chT)-Y(chF), col);
      _rect(svg, cx+HW.liner, Y(chF), ow-HW.liner,  Y(chT)-Y(chF), col);
    }
    // Open-hole part
    const ohF=Math.max(fromMD,prevShoe), ohT=Math.min(toMD,liner.shoeMD);
    if (ohT>ohF) {
      _rect(svg, cx-HW.oh,    Y(ohF), HW.oh-HW.liner,  Y(ohT)-Y(ohF), col);
      _rect(svg, cx+HW.liner, Y(ohF), HW.oh-HW.liner,  Y(ohT)-Y(ohF), col);
    }
  };

  drawBand(0,          st.tocMD,      C.mud);
  drawBand(st.tocMD,   st.leadTailMD, C.lead);
  drawBand(st.leadTailMD, liner.shoeMD, C.tail);

  // Shoe track fill (inside liner, below float collar)
  const fcY=Y(liner.floatCollarMD), shY=Y(liner.shoeMD);
  _rect(svg, cx-HW.liner+3, fcY, (HW.liner-3)*2, shY-fcY, C.tail);

  // Mud inside liner above float collar
  _rect(svg, cx-HW.liner+3, Y(liner.hangerMD), (HW.liner-3)*2, fcY-Y(liner.hangerMD), C.mud);
}

function _depthScale(svg, maxMD, Y, C) {
  const step = maxMD<=4000?500:maxMD<=8000?1000:2000;
  for (let d=0; d<=maxMD; d+=step) {
    const y=Y(d);
    _line(svg, 2, y, 8, y, C.grid, 1);
    _text(svg, 10, y+3, String(d), C.dim, 7, 'start');
  }
  _text(svg, 6, SCH.PAD_T-12, 'MD ft', C.dim, 7, 'start');
}

function _handle(svg, item, x, y, label, color) {
  const g = document.createElementNS('http://www.w3.org/2000/svg','g');
  g.setAttribute('data-drag', item);
  g.style.cursor = 'ns-resize';

  const ln = document.createElementNS('http://www.w3.org/2000/svg','line');
  ln.setAttribute('x1','8'); ln.setAttribute('x2', String(x));
  ln.setAttribute('y1', String(y)); ln.setAttribute('y2', String(y));
  ln.setAttribute('stroke', color); ln.setAttribute('stroke-width','1.5');
  ln.setAttribute('stroke-dasharray','5,3');
  g.appendChild(ln);

  const c = document.createElementNS('http://www.w3.org/2000/svg','circle');
  c.setAttribute('cx', String(x)); c.setAttribute('cy', String(y));
  c.setAttribute('r','7'); c.setAttribute('fill', color);
  c.setAttribute('stroke','#151c2c'); c.setAttribute('stroke-width','2');
  g.appendChild(c);

  const t = document.createElementNS('http://www.w3.org/2000/svg','text');
  t.setAttribute('x', String(x+10)); t.setAttribute('y', String(y+3));
  t.setAttribute('font-size','8'); t.setAttribute('fill', color);
  t.setAttribute('font-family','sans-serif');
  t.textContent = label;
  g.appendChild(t);

  svg.appendChild(g);
}

// ── Drag ─────────────────────────────────────────────────────
function _dragStart(e) {
  const h = e.target.closest('[data-drag]'); if (!h) return;
  e.preventDefault();
  const svgRect = e.currentTarget.getBoundingClientRect();
  SCH.drag = {active:true, item:h.getAttribute('data-drag'),
    svgRect, maxMD: window._state ? window._state.liner.shoeMD : 12000};
  document.addEventListener('mousemove', _dragMove);
  document.addEventListener('mouseup',   _dragEnd);
}
function _touchStart(e) {
  const h = e.target.closest('[data-drag]'); if (!h) return;
  e.preventDefault();
  const svgRect = e.currentTarget.getBoundingClientRect();
  SCH.drag = {active:true, item:h.getAttribute('data-drag'),
    svgRect, maxMD: window._state ? window._state.liner.shoeMD : 12000};
  document.addEventListener('touchmove', _touchMove, {passive:false});
  document.addEventListener('touchend',  _touchEnd);
}
function _dragMove(e)  { if(SCH.drag.active) _applyDrag(e.clientY); }
function _touchMove(e) { e.preventDefault(); if(SCH.drag.active) _applyDrag(e.touches[0].clientY); }
function _dragEnd()    { SCH.drag.active=false; document.removeEventListener('mousemove',_dragMove); document.removeEventListener('mouseup',_dragEnd); }
function _touchEnd()   { SCH.drag.active=false; document.removeEventListener('touchmove',_touchMove); document.removeEventListener('touchend',_touchEnd); }

function _applyDrag(clientY) {
  const st = window._state; if (!st) return;
  const y = clientY - SCH.drag.svgRect.top;
  let d = Math.round(_yD(y, SCH.drag.maxMD) / 50) * 50;  // snap 50 ft
  const shoe = st.liner.shoeMD;

  if (SCH.drag.item === 'toc') {
    d = Math.max(0, Math.min(st.leadTailMD - 100, d));
    st.tocMD = d;
    const el = document.getElementById('inp-toc'); if(el) el.value = d;
  } else if (SCH.drag.item === 'leadTail') {
    d = Math.max(st.tocMD + 100, Math.min(shoe - 50, d));
    st.leadTailMD = d;
    const el = document.getElementById('inp-lt'); if(el) el.value = d;
  }
  if (window.recalcAndRender) window.recalcAndRender();
}

// ── Pressure chart ────────────────────────────────────────────
function _drawChart(st, res) {
  const cvs = document.getElementById('pressure-canvas'); if (!cvs) return;
  const ctx = cvs.getContext('2d');
  const W=cvs.width, H=SCH.H;
  cvs.height = H;
  const PL=30, PR=6, PT=SCH.PAD_T, PB=SCH.PAD_B;

  ctx.fillStyle='#111827'; ctx.fillRect(0,0,W,H);

  const MIN_PPG=7, MAX_PPG=22;
  const maxMD = st.liner.shoeMD;
  const xS = ppg => PL + (ppg-MIN_PPG)/(MAX_PPG-MIN_PPG)*(W-PL-PR);
  const yS = md  => PT + (md/maxMD)*(H-PT-PB);

  // Grid verticals
  ctx.strokeStyle='#1e2a3a'; ctx.lineWidth=0.5;
  for (let p=MIN_PPG; p<=MAX_PPG; p+=2) {
    ctx.beginPath(); ctx.moveTo(xS(p),PT); ctx.lineTo(xS(p),H-PB); ctx.stroke();
    ctx.fillStyle='#4a6070'; ctx.font='7px sans-serif'; ctx.textAlign='center';
    ctx.fillText(p, xS(p), PT-4);
  }
  // Axis label
  ctx.fillStyle='#718096'; ctx.textAlign='center'; ctx.font='7px sans-serif';
  ctx.fillText('ppg', W/2, 10);

  // Depth ticks (left)
  const step = maxMD<=4000?500:maxMD<=8000?1000:2000;
  ctx.fillStyle='#4a6070'; ctx.textAlign='right';
  for (let d=0; d<=maxMD; d+=step*2) {
    ctx.fillText(d, PL-2, yS(d)+3);
  }

  // Pore pressure (dashed green)
  _chartDash(ctx, xS, yS, maxMD, st.porePressure, '#22c55e');
  // Frac gradient (dashed red)
  _chartDash(ctx, xS, yS, maxMD, st.fracGradient, '#ef4444');

  // ESD & ECD profiles
  if (res.profiles && res.profiles.length>1) {
    _chartLine(ctx, res.profiles, p=>xS(p.esd), p=>yS(p.md), '#60a5fa', 1.5);
    _chartLine(ctx, res.profiles, p=>xS(p.ecd), p=>yS(p.md), '#fb923c', 2);
  }

  // Legend
  [['#60a5fa','ESD'],['#fb923c','ECD'],['#22c55e','PP'],['#ef4444','FG']].forEach(([c,l],i)=>{
    const lx=PL+2+i*36, ly=H-PB+13;
    ctx.strokeStyle=c; ctx.lineWidth=2;
    ctx.beginPath(); ctx.moveTo(lx,ly); ctx.lineTo(lx+10,ly); ctx.stroke();
    ctx.fillStyle=c; ctx.font='7px sans-serif'; ctx.textAlign='left';
    ctx.fillText(l, lx+12, ly+3);
  });
}

function _chartDash(ctx, xS, yS, maxMD, ppg, color) {
  ctx.strokeStyle=color; ctx.lineWidth=1.5; ctx.setLineDash([5,4]);
  ctx.beginPath(); ctx.moveTo(xS(ppg),yS(0)); ctx.lineTo(xS(ppg),yS(maxMD)); ctx.stroke();
  ctx.setLineDash([]);
}
function _chartLine(ctx, pts, xFn, yFn, color, lw) {
  ctx.strokeStyle=color; ctx.lineWidth=lw; ctx.setLineDash([]);
  ctx.beginPath();
  pts.forEach((p,i)=>{ i===0?ctx.moveTo(xFn(p),yFn(p)):ctx.lineTo(xFn(p),yFn(p)); });
  ctx.stroke();
}

// ── SVG helpers ───────────────────────────────────────────────
function _rect(svg,x,y,w,h,fill) {
  if(w<=0||h<=0) return;
  const e=document.createElementNS('http://www.w3.org/2000/svg','rect');
  e.setAttribute('x',x); e.setAttribute('y',y);
  e.setAttribute('width',w); e.setAttribute('height',h);
  e.setAttribute('fill',fill); svg.appendChild(e);
}
function _line(svg,x1,y1,x2,y2,stroke,sw=1) {
  const e=document.createElementNS('http://www.w3.org/2000/svg','line');
  e.setAttribute('x1',x1); e.setAttribute('y1',y1);
  e.setAttribute('x2',x2); e.setAttribute('y2',y2);
  e.setAttribute('stroke',stroke); e.setAttribute('stroke-width',sw);
  svg.appendChild(e);
}
function _text(svg,x,y,t,fill,sz=9,anchor='middle') {
  const e=document.createElementNS('http://www.w3.org/2000/svg','text');
  e.setAttribute('x',x); e.setAttribute('y',y);
  e.setAttribute('fill',fill); e.setAttribute('font-size',sz);
  e.setAttribute('text-anchor',anchor); e.setAttribute('font-family','sans-serif');
  e.textContent=t; svg.appendChild(e);
}
function _poly(svg,pts,fill) {
  const e=document.createElementNS('http://www.w3.org/2000/svg','polygon');
  e.setAttribute('points',pts.map(p=>p.join(',')).join(' '));
  e.setAttribute('fill',fill); svg.appendChild(e);
}
function _diamond(svg,cx,cy,s,fill) {
  _poly(svg,[[cx,cy-s],[cx+s,cy],[cx,cy+s],[cx-s,cy]],fill);
}

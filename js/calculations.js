// ── Volume helpers ────────────────────────────────────────────
// All diameters in inches, lengths in ft, results in bbl
// Derivation: V(bbl) = π/4 × D²(in²) × L(ft) / 144 / 5.615 = D² × L / 1029.4
function annVol(outerD, innerD, L) {
  return L > 0 ? (outerD*outerD - innerD*innerD) / 1029.4 * L : 0;
}
function pipeVol(id, L) {
  return L > 0 ? id*id / 1029.4 * L : 0;
}

// ── Minimum-curvature survey ──────────────────────────────────
function calcSurveys(surveys) {
  if (!surveys || !surveys.length) return [];
  const s = [...surveys].sort((a,b) => a.md - b.md);
  const out = [{...s[0], tvd:0, north:0, east:0}];
  for (let i=1; i<s.length; i++) {
    const s1=s[i-1], s2=s[i], p=out[i-1];
    const dMD=s2.md-s1.md;
    const I1=s1.inc*Math.PI/180, I2=s2.inc*Math.PI/180;
    const A1=s1.azi*Math.PI/180, A2=s2.azi*Math.PI/180;
    const cosDL = Math.cos(I2-I1) - Math.sin(I1)*Math.sin(I2)*(1-Math.cos(A2-A1));
    const DL = Math.acos(Math.max(-1,Math.min(1,cosDL)));
    const RF = DL<1e-6 ? 1 : (2/DL)*Math.tan(DL/2);
    out.push({
      ...s2,
      tvd:   p.tvd   + dMD/2*(Math.cos(I1)+Math.cos(I2))*RF,
      north: p.north + dMD/2*(Math.sin(I1)*Math.cos(A1)+Math.sin(I2)*Math.cos(A2))*RF,
      east:  p.east  + dMD/2*(Math.sin(I1)*Math.sin(A1)+Math.sin(I2)*Math.sin(A2))*RF,
    });
  }
  return out;
}

function getTVD(md, calced) {
  if (!calced || !calced.length) return md;
  if (md <= calced[0].md) return calced[0].tvd;
  const last = calced[calced.length-1];
  if (md >= last.md) {
    const prev = calced.length>1 ? calced[calced.length-2] : last;
    const rate = last.md===prev.md ? 0 : (last.tvd-prev.tvd)/(last.md-prev.md);
    return last.tvd + rate*(md-last.md);
  }
  for (let i=1; i<calced.length; i++) {
    if (calced[i].md >= md) {
      const t = (md-calced[i-1].md)/(calced[i].md-calced[i-1].md);
      return calced[i-1].tvd + t*(calced[i].tvd-calced[i-1].tvd);
    }
  }
  return md;
}

// ── Cement yield (Class G, water extension) ───────────────────
// SG cement = 3.14  →  abs vol = 94/(3.14×8.34) = 3.59 gal/sk
// w (gal water/sk) = (94 - 3.59×ρ) / (ρ - 8.34)
// yield = (3.59 + w) / 42  bbl/sk
function cementCalc(rho) {
  const r = Math.max(11.0, Math.min(18.5, rho));
  const w = (94 - 3.59*r) / (r - 8.34);
  const wSafe = Math.max(0, w);
  return {
    w_galsk:     wSafe,
    yield_bblsk: (3.59 + wSafe) / 42,
    yield_ft3sk: (3.59 + wSafe) / 7.481,
  };
}

// ── Bingham Plastic friction ──────────────────────────────────
// Ref: Bourgoyne et al. "Applied Drilling Engineering"
// Annular: dP/ft = PV·v/(60000·De²) + YP/(200·De)  [laminar]
// Pipe:    dP/ft = PV·v/(90000·id²) + YP/(225·id)   [laminar]
// Turbulent: Blasius f=0.0791/Re^0.25, dP/ft = f·ρ·v_fps²/(25.8·D)
function annFriction(q_gpm, D2, D1, L, rho, PV, YP) {
  if (L<=0||q_gpm<=0||D2<=D1) return 0;
  const De  = D2-D1;
  const v   = 24.51*q_gpm/(D2*D2-D1*D1); // ft/min
  const vfps = v/60;
  const muApp = Math.max(1, PV + 5*YP*De/Math.max(0.01, 48*v));
  const Re = 928*rho*vfps*De/muApp;
  const dPft = Re<2100
    ? PV*v/(60000*De*De) + YP/(200*De)
    : 0.0791/Math.pow(Re,0.25)*rho*vfps*vfps/(25.8*De);
  return Math.max(0,dPft)*L;
}

function pipeFriction(q_gpm, id, L, rho, PV, YP) {
  if (L<=0||q_gpm<=0||id<=0) return 0;
  const v   = 24.51*q_gpm/(id*id);
  const vfps = v/60;
  const muApp = Math.max(1, PV + 6.66*YP*id/Math.max(0.01, 96*v));
  const Re = 928*rho*vfps*id/muApp;
  const dPft = Re<2100
    ? PV*v/(90000*id*id) + YP/(225*id)
    : 0.0791/Math.pow(Re,0.25)*rho*vfps*vfps/(25.8*id);
  return Math.max(0,dPft)*L;
}

// ── Annular volume across a depth range (open hole + cased hole) ──
function calcAnnVolRange(fromMD, toMD, st) {
  if (toMD<=fromMD) return 0;
  let vol=0;
  // Open-hole sections
  for (const hs of st.holeSections) {
    const f=Math.max(hs.fromMD,fromMD), t=Math.min(hs.toMD,toMD);
    if (t<=f) continue;
    vol += annVol(hs.holeDiam, st.liner.od, t-f) * (1 + hs.excessPct/100);
  }
  // Cased-hole (liner hanger → prev casing shoe)
  const chF=Math.max(fromMD,st.liner.hangerMD), chT=Math.min(toMD,st.prevCasing.shoeMD);
  if (chT>chF) vol += annVol(st.prevCasing.id, st.liner.od, chT-chF);
  return vol;
}

// ── Fluid sections in the annulus (MD + TVD) ─────────────────
function buildAnnulusFluid(st, surveys) {
  const segs = [];
  const push = (fMD,tMD,den) => {
    if (tMD>fMD) segs.push({fromMD:fMD,toMD:tMD,density:den,
      fromTVD:getTVD(fMD,surveys), toTVD:getTVD(tMD,surveys)});
  };
  const toc=st.tocMD, lt=st.leadTailMD, shoe=st.liner.shoeMD;
  const riserBot = st.riser.enabled ? st.riser.bottomMD : 0;
  if (st.riser.enabled && riserBot>0) {
    push(0, riserBot, 8.6);            // seawater in riser
    push(riserBot, toc, st.mud.density);
  } else {
    push(0, toc, st.mud.density);
  }
  push(toc, lt,   st.leadCement.density);
  push(lt,  shoe, st.tailCement.density);
  return segs;
}

// ── Hydrostatic pressure (psi) at a TVD from fluid sections ──
function hydroPsi(tvd, segs) {
  let p=0;
  for (const s of segs) {
    const bot=Math.min(s.toTVD,tvd);
    if (bot>s.fromTVD) p += s.density*0.052*(bot-s.fromTVD);
  }
  return p;
}

// ── Annular geometry sections for friction calculation ────────
function annGeometry(st) {
  const geom=[];
  const riserBot = st.riser.enabled ? st.riser.bottomMD : 0;
  const hwdpTopMD = Math.max(0, st.liner.hangerMD - st.hwdp.length);

  if (st.riser.enabled && riserBot>0)
    geom.push({fromMD:0, toMD:riserBot, d2:st.riser.id, d1:st.dp.od});

  geom.push({fromMD:riserBot, toMD:hwdpTopMD, d2:st.prevCasing.id, d1:st.dp.od});
  geom.push({fromMD:hwdpTopMD, toMD:st.liner.hangerMD, d2:st.prevCasing.id, d1:st.hwdp.od});

  if (st.prevCasing.shoeMD > st.liner.hangerMD)
    geom.push({fromMD:st.liner.hangerMD, toMD:st.prevCasing.shoeMD, d2:st.prevCasing.id, d1:st.liner.od});

  for (const hs of st.holeSections) {
    const f=Math.max(hs.fromMD,st.prevCasing.shoeMD), t=Math.min(hs.toMD,st.liner.shoeMD);
    if (t>f) geom.push({fromMD:f, toMD:t, d2:hs.holeDiam, d1:st.liner.od});
  }
  return geom;
}

function densityAt(md, st) {
  if (md>st.leadTailMD) return st.tailCement.density;
  if (md>st.tocMD)      return st.leadCement.density;
  return st.mud.density;
}
function fluidAt(md, st) {
  if (md>st.leadTailMD) return st.tailCement;
  if (md>st.tocMD)      return st.leadCement;
  return st.mud;
}

function cumAnnFriction(upToMD, geom, q_gpm, st) {
  let f=0;
  for (const g of geom) {
    const f0=Math.max(g.fromMD,0), t0=Math.min(g.toMD,upToMD);
    if (t0<=f0) continue;
    const mid=(f0+t0)/2;
    const fl=fluidAt(mid,st);
    f += annFriction(q_gpm, g.d2, g.d1, t0-f0, densityAt(mid,st), fl.PV, fl.YP);
  }
  return f;
}

// ── ESD / ECD profiles ────────────────────────────────────────
function calcProfiles(st, surveys) {
  const q_gpm = st.pumpRate*42;
  const maxMD = st.liner.shoeMD;
  const segs   = buildAnnulusFluid(st, surveys);
  const geom   = annGeometry(st);
  const STEP   = 250;
  const pts    = [];

  for (let md=0; md<=maxMD; md+=STEP) {
    const tvd = getTVD(md, surveys);
    if (tvd<=0) { pts.push({md,tvd,esd:0,ecd:0}); continue; }
    const hydro = hydroPsi(tvd, segs);
    const fric  = cumAnnFriction(md, geom, q_gpm, st);
    pts.push({ md, tvd,
      esd: hydro/(0.052*tvd),
      ecd: (hydro+fric)/(0.052*tvd) });
  }
  return pts;
}

// ── Master calculation ────────────────────────────────────────
function calcAll(st) {
  const R = {};
  const surveys = calcSurveys(st.surveys);
  R.surveys = surveys;

  // Constrain draggable depths
  const shoeMD     = st.liner.shoeMD;
  const fcMD       = st.liner.floatCollarMD;
  const hangerMD   = st.liner.hangerMD;
  const prevShoeMD = st.prevCasing.shoeMD;
  const tocMD      = Math.max(0,         Math.min(st.tocMD,      shoeMD-200));
  const ltMD       = Math.max(tocMD+50,  Math.min(st.leadTailMD, shoeMD-50));

  const tvdOf = md => getTVD(md, surveys);
  R.key = { shoeMD, fcMD, hangerMD, prevShoeMD, tocMD, ltMD,
    shoeTVD:    tvdOf(shoeMD),   fcTVD:    tvdOf(fcMD),
    hangerTVD:  tvdOf(hangerMD), prevShoeTVD: tvdOf(prevShoeMD),
    tocTVD:     tvdOf(tocMD),    ltTVD:    tvdOf(ltMD) };

  // Shoe track (inside liner, shoe to float collar)
  const shoeTrackLen = Math.max(0, shoeMD-fcMD);
  R.shoeTrackLen = shoeTrackLen;
  R.shoeTrackVol = pipeVol(st.liner.id, shoeTrackLen);

  // Open hole breakdown
  R.openHoleSections = [];
  let totalOH=0;
  for (const hs of st.holeSections) {
    const f=Math.max(hs.fromMD,prevShoeMD), t=Math.min(hs.toMD,shoeMD);
    if (t<=f) continue;
    const base=annVol(hs.holeDiam,st.liner.od,t-f);
    const exc=base*hs.excessPct/100;
    totalOH += base+exc;
    R.openHoleSections.push({fromMD:f,toMD:t,len:t-f,holeDiam:hs.holeDiam,
      excessPct:hs.excessPct,baseVol:base,excessVol:exc,totalVol:base+exc});
  }
  R.openHoleAnnVol = totalOH;

  // Cased-hole annulus (hanger → prev shoe)
  R.casedHoleLen    = Math.max(0, prevShoeMD-hangerMD);
  R.casedHoleAnnVol = annVol(st.prevCasing.id, st.liner.od, R.casedHoleLen);

  // Cement split
  R.tailAnnVol  = calcAnnVolRange(ltMD,   shoeMD, st);
  R.leadAnnVol  = calcAnnVolRange(tocMD,  ltMD,   st);
  R.tailSlurry  = R.tailAnnVol + R.shoeTrackVol;  // tail includes shoe track
  R.leadSlurry  = R.leadAnnVol;
  R.totalSlurry = R.tailSlurry + R.leadSlurry;
  R.totalAnnVol = R.tailAnnVol + R.leadAnnVol;

  // Sacks & mix water
  const tCC = cementCalc(st.tailCement.density);
  const lCC = cementCalc(st.leadCement.density);
  R.tailCC=tCC; R.leadCC=lCC;
  R.tailSacks      = R.tailSlurry / tCC.yield_bblsk;
  R.leadSacks      = R.leadSlurry / lCC.yield_bblsk;
  R.tailMixWater   = R.tailSacks * tCC.w_galsk / 42;   // bbl
  R.leadMixWater   = R.leadSacks * lCC.w_galsk / 42;

  // Spacer
  R.spacerVol = st.spacer.volume;

  // Displacement
  const hwdpTopMD = Math.max(0, hangerMD - st.hwdp.length);
  R.hwdpTopMD = hwdpTopMD;
  R.dpLength  = hwdpTopMD;
  R.insideDPvol        = pipeVol(st.dp.id,    hwdpTopMD);
  R.insideHWDPvol      = pipeVol(st.hwdp.id,  st.hwdp.length);
  R.insideLinerToFC    = pipeVol(st.liner.id,  Math.max(0, fcMD-hangerMD));
  R.displacementVol    = R.insideDPvol + R.insideHWDPvol + R.insideLinerToFC;

  // Riser
  if (st.riser.enabled) {
    const rl = Math.max(0, st.riser.bottomMD - st.riser.topMD);
    R.riserAnnVol = annVol(st.riser.id, st.dp.od, rl);
  }

  // ESD / ECD profiles
  R.profiles = calcProfiles(st, surveys);
  const annSegs = buildAnnulusFluid(st, surveys);
  const q_gpm   = st.pumpRate*42;
  const geom    = annGeometry(st);
  const esdAt   = md => { const tvd=tvdOf(md); if(tvd<=0) return 0; return hydroPsi(tvd,annSegs)/(0.052*tvd); };
  const ecdAt   = md => { const tvd=tvdOf(md); if(tvd<=0) return 0;
    return (hydroPsi(tvd,annSegs)+cumAnnFriction(md,geom,q_gpm,st))/(0.052*tvd); };

  R.esdAtShoe     = esdAt(shoeMD);
  R.ecdAtShoe     = ecdAt(shoeMD);
  R.esdAtPrevShoe = esdAt(prevShoeMD);
  R.ecdAtPrevShoe = ecdAt(prevShoeMD);
  R.esdAtHanger   = esdAt(hangerMD);
  R.ecdAtHanger   = ecdAt(hangerMD);

  // Pump pressure estimate (displacement stage – worst case)
  const shoeTVD   = R.key.shoeTVD;
  const annHydro  = hydroPsi(shoeTVD, annSegs);
  const insHydro  = st.mud.density * 0.052 * shoeTVD;
  const fDP   = pipeFriction(q_gpm, st.dp.id,   hwdpTopMD,       st.mud.density, st.mud.PV, st.mud.YP);
  const fHWDP = pipeFriction(q_gpm, st.hwdp.id, st.hwdp.length,  st.mud.density, st.mud.PV, st.mud.YP);
  const fLnr  = pipeFriction(q_gpm, st.liner.id, Math.max(0,fcMD-hangerMD), st.mud.density, st.mud.PV, st.mud.YP);
  let fAnn=0;
  for (const g of geom) {
    const len=Math.max(0,g.toMD-g.fromMD); if(!len) continue;
    const mid=(g.fromMD+g.toMD)/2, fl=fluidAt(mid,st);
    fAnn += annFriction(q_gpm, g.d2, g.d1, len, densityAt(mid,st), fl.PV, fl.YP);
  }
  R.frictionInside = fDP+fHWDP+fLnr;
  R.frictionAnn    = fAnn;
  R.pumpPressure   = R.frictionInside + fAnn + Math.max(0, annHydro-insHydro);

  // Pump schedule
  R.pumpSchedule = [
    {stage:'Spacer',        vol:R.spacerVol,      density:st.spacer.density,      note:`${R.spacerVol.toFixed(1)} bbl`},
    {stage:'Tail Cement',   vol:R.tailSlurry,     density:st.tailCement.density,  note:`${R.tailSacks.toFixed(0)} sk @ ${st.tailCement.density} ppg`},
    {stage:'Lead Cement',   vol:R.leadSlurry,     density:st.leadCement.density,  note:`${R.leadSacks.toFixed(0)} sk @ ${st.leadCement.density} ppg`},
    {stage:'Displacement',  vol:R.displacementVol,density:st.mud.density,         note:`Bump plug at float collar`},
  ];

  return R;
}

// ── App controller ────────────────────────────────────────────
window._state = defaultState();
let _res = null;

const TABS = ['setup','string','hole','survey','fluids','results'];
let _activeTab = 'setup';

// ── Boot ──────────────────────────────────────────────────────
window.addEventListener('DOMContentLoaded', () => {
  initSchematic();
  renderNav();
  showTab('setup');
  recalcAndRender();
});

window.recalcAndRender = function() {
  _res = calcAll(window._state);
  renderSchematic(window._state, _res);
  if (_activeTab === 'results') renderResults();
  _updateKeyDepthLabels();
};

// ── Navigation ────────────────────────────────────────────────
function renderNav() {
  const nav = document.getElementById('tab-nav');
  if (!nav) return;
  const labels = {setup:'Well Setup', string:'String', hole:'Hole & Survey',
                  fluids:'Fluids & Pump', results:'Results'};
  nav.innerHTML = Object.entries(labels).map(([id,lbl]) =>
    `<button class="tab-btn${id===_activeTab?' active':''}" onclick="showTab('${id}')">${lbl}</button>`
  ).join('');
}

function showTab(id) {
  _activeTab = id;
  renderNav();
  const content = document.getElementById('tab-content');
  if (!content) return;
  const fn = {setup:renderSetup, string:renderString, hole:renderHole,
               fluids:renderFluids, results:renderResults}[id];
  if (fn) { content.innerHTML=''; fn(content); }
}

// ── Helpers ───────────────────────────────────────────────────
function n(v, dp=2) { return (+(v||0)).toFixed(dp); }

function _inp(id, val, label, type='number', step='any', extra='') {
  return `<div class="form-group">
    <label for="${id}">${label}</label>
    <input id="${id}" type="${type}" value="${val}" step="${step}" ${extra} oninput="_sync(this)">
  </div>`;
}
function _sel(id, val, label, opts) {
  const options = opts.map(o=>`<option value="${o.v}"${o.v==val?' selected':''}>${o.l}</option>`).join('');
  return `<div class="form-group">
    <label for="${id}">${label}</label>
    <select id="${id}" onchange="_sync(this)">${options}</select>
  </div>`;
}

// Sync input → state by data-path or id convention
function _sync(el) {
  const id = el.id;
  const v  = el.type==='checkbox' ? el.checked : (el.type==='number'||el.tagName==='SELECT'&&!isNaN(el.value)) ? +el.value : el.value;

  const map = {
    // Setup
    'inp-wellType': s=>s.wellType=el.value,
    'inp-risEnabled': s=>s.riser.enabled=el.checked,
    'inp-risOD':     s=>s.riser.od=v,
    'inp-risID':     s=>s.riser.id=v,
    'inp-risBotMD':  s=>s.riser.bottomMD=v,
    'inp-porePP':    s=>s.porePressure=v,
    'inp-fracGrad':  s=>s.fracGradient=v,
    'inp-pumpRate':  s=>s.pumpRate=v,
    // Prev casing
    'inp-pcSize':    s=>{ const d=CASING_DATA.find(c=>c.od==v); if(d){s.prevCasing.label=d.label;s.prevCasing.od=d.od;s.prevCasing.ppf=d.weights[0].ppf;s.prevCasing.id=d.weights[0].id;} _refreshPcWeights(); },
    'inp-pcPpf':     s=>{ const d=CASING_DATA.find(c=>c.od==s.prevCasing.od); const w=d&&d.weights.find(w=>w.ppf==v); if(w){s.prevCasing.ppf=v;s.prevCasing.id=w.id;} },
    'inp-pcID':      s=>s.prevCasing.id=v,
    'inp-pcShoe':    s=>s.prevCasing.shoeMD=v,
    // Liner/casing
    'inp-lnSize':    s=>{ const d=CASING_DATA.find(c=>c.od==v); if(d){s.liner.label=d.label;s.liner.od=d.od;s.liner.ppf=d.weights[0].ppf;s.liner.id=d.weights[0].id;} _refreshLnWeights(); },
    'inp-lnPpf':     s=>{ const d=CASING_DATA.find(c=>c.od==s.liner.od); const w=d&&d.weights.find(w=>w.ppf==v); if(w){s.liner.ppf=v;s.liner.id=w.id;} },
    'inp-lnID':      s=>s.liner.id=v,
    'inp-lnShoe':    s=>{ s.liner.shoeMD=v; _clampDrags(); },
    'inp-lnHanger':  s=>{ s.liner.hangerMD=v; _clampDrags(); },
    'inp-lnFC':      s=>s.liner.floatCollarMD=v,
    // HWDP / DP
    'inp-hwdpSize':  s=>{ const d=HWDP_DATA.find(h=>h.label===el.value); if(d){s.hwdp.label=d.label;s.hwdp.od=d.od;s.hwdp.id=d.id;} },
    'inp-hwdpOD':    s=>s.hwdp.od=v,
    'inp-hwdpID':    s=>s.hwdp.id=v,
    'inp-hwdpLen':   s=>s.hwdp.length=v,
    'inp-dpSize':    s=>{ const d=DRILLPIPE_DATA.find(h=>h.label===el.value); if(d){s.dp.label=d.label;s.dp.od=d.od;s.dp.id=d.id;} },
    'inp-dpOD':      s=>s.dp.od=v,
    'inp-dpID':      s=>s.dp.id=v,
    // Fluids
    'inp-mudDen':    s=>s.mud.density=v,
    'inp-mudPV':     s=>s.mud.PV=v,
    'inp-mudYP':     s=>s.mud.YP=v,
    'inp-spcDen':    s=>s.spacer.density=v,
    'inp-spcVol':    s=>s.spacer.volume=v,
    'inp-spcPV':     s=>s.spacer.PV=v,
    'inp-spcYP':     s=>s.spacer.YP=v,
    'inp-lcDen':     s=>s.leadCement.density=v,
    'inp-lcPV':      s=>s.leadCement.PV=v,
    'inp-lcYP':      s=>s.leadCement.YP=v,
    'inp-tcDen':     s=>s.tailCement.density=v,
    'inp-tcPV':      s=>s.tailCement.PV=v,
    'inp-tcYP':      s=>s.tailCement.YP=v,
    // Draggable
    'inp-toc':       s=>{ s.tocMD=Math.max(0,Math.min(v,s.leadTailMD-100)); },
    'inp-lt':        s=>{ s.leadTailMD=Math.max(s.tocMD+100,Math.min(v,s.liner.shoeMD-50)); },
  };
  if (map[id]) map[id](window._state);

  // Auto-update derived ID display fields
  _autoFill();
  recalcAndRender();
}

function _autoFill() {
  const st = window._state;
  const pcID = document.getElementById('inp-pcID'); if(pcID) pcID.value = n(st.prevCasing.id,3);
  const lnID = document.getElementById('inp-lnID'); if(lnID) lnID.value = n(st.liner.id,3);
  const tocEl = document.getElementById('inp-toc'); if(tocEl) tocEl.value = Math.round(st.tocMD);
  const ltEl  = document.getElementById('inp-lt');  if(ltEl)  ltEl.value  = Math.round(st.leadTailMD);
}

function _clampDrags() {
  const st = window._state;
  st.tocMD      = Math.min(st.tocMD,      st.liner.shoeMD - 200);
  st.leadTailMD = Math.min(st.leadTailMD, st.liner.shoeMD - 50);
  st.leadTailMD = Math.max(st.leadTailMD, st.tocMD + 100);
}

function _refreshPcWeights() {
  const sel = document.getElementById('inp-pcPpf'); if(!sel) return;
  const st  = window._state;
  const d   = CASING_DATA.find(c=>c.od==st.prevCasing.od); if(!d) return;
  sel.innerHTML = d.weights.map(w=>`<option value="${w.ppf}"${w.ppf==st.prevCasing.ppf?' selected':''}>${w.ppf} ppf</option>`).join('');
}
function _refreshLnWeights() {
  const sel = document.getElementById('inp-lnPpf'); if(!sel) return;
  const st  = window._state;
  const d   = CASING_DATA.find(c=>c.od==st.liner.od); if(!d) return;
  sel.innerHTML = d.weights.map(w=>`<option value="${w.ppf}"${w.ppf==st.liner.ppf?' selected':''}>${w.ppf} ppf</option>`).join('');
}

function _updateKeyDepthLabels() {
  if (!_res) return;
  const k = _res.key;
  const set = (id,v) => { const e=document.getElementById(id); if(e) e.textContent=v; };
  set('lbl-shoeTVD',  `Liner Shoe TVD: ${n(k.shoeTVD,0)} ft`);
  set('lbl-prevTVD',  `Prev Csg Shoe TVD: ${n(k.prevShoeTVD,0)} ft`);
  set('lbl-hangerTVD',`Liner Hanger TVD: ${n(k.hangerTVD,0)} ft`);
}

// ── TAB: Well Setup ───────────────────────────────────────────
function renderSetup(container) {
  const st = window._state;
  const casSizeOpts = CASING_DATA.map(c=>({v:c.od,l:c.label}));
  const pcW = CASING_DATA.find(c=>c.od==st.prevCasing.od)||CASING_DATA[7];

  container.innerHTML = `
  <div class="tab-scroll">
    <section class="card">
      <h3>Well Type</h3>
      <div class="form-row">
        <label class="radio-label">
          <input type="radio" name="wellType" value="liner" ${st.wellType==='liner'?'checked':''} onchange="_sync(this)" id="inp-wellType"> Liner Job
        </label>
        <label class="radio-label">
          <input type="radio" name="wellType" value="casing" ${st.wellType==='casing'?'checked':''} onchange="_sync(this)" id="inp-wellType2"> Casing Job
        </label>
      </div>
    </section>

    <section class="card">
      <h3>Riser <small>(offshore)</small></h3>
      <div class="form-group toggle-row">
        <label>Enable Riser</label>
        <input type="checkbox" id="inp-risEnabled" ${st.riser.enabled?'checked':''} onchange="_sync(this)">
      </div>
      <div class="form-row">
        ${_inp('inp-risOD',   st.riser.od,       'OD (in)')}
        ${_inp('inp-risID',   st.riser.id,       'ID (in)')}
        ${_inp('inp-risBotMD',st.riser.bottomMD, 'Mudline MD (ft)')}
      </div>
    </section>

    <section class="card">
      <h3>Previous Casing</h3>
      <div class="form-row">
        <div class="form-group">
          <label>Size</label>
          <select id="inp-pcSize" onchange="_sync(this)">
            ${CASING_DATA.map(c=>`<option value="${c.od}"${c.od==st.prevCasing.od?' selected':''}>${c.label}</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label>Weight (ppf)</label>
          <select id="inp-pcPpf" onchange="_sync(this)">
            ${pcW.weights.map(w=>`<option value="${w.ppf}"${w.ppf==st.prevCasing.ppf?' selected':''}>${w.ppf} ppf</option>`).join('')}
          </select>
        </div>
        ${_inp('inp-pcID',   n(st.prevCasing.id,3), 'ID (in) — auto')}
        ${_inp('inp-pcShoe', st.prevCasing.shoeMD,  'Shoe Depth MD (ft)')}
      </div>
    </section>

    <section class="card">
      <h3>Safety Window</h3>
      <div class="form-row">
        ${_inp('inp-porePP',   st.porePressure, 'Pore Pressure (ppg)')}
        ${_inp('inp-fracGrad', st.fracGradient, 'Frac Gradient (ppg)')}
      </div>
    </section>

    <div class="tvd-bar">
      <span id="lbl-shoeTVD">—</span>
      <span id="lbl-prevTVD">—</span>
      <span id="lbl-hangerTVD">—</span>
    </div>
  </div>`;
  _updateKeyDepthLabels();
}

// ── TAB: String ───────────────────────────────────────────────
function renderString(container) {
  const st = window._state;
  const lnW = CASING_DATA.find(c=>c.od==st.liner.od)||CASING_DATA[4];

  container.innerHTML = `
  <div class="tab-scroll">
    <section class="card">
      <h3>Liner / Casing</h3>
      <div class="form-row">
        <div class="form-group">
          <label>Size</label>
          <select id="inp-lnSize" onchange="_sync(this)">
            ${CASING_DATA.map(c=>`<option value="${c.od}"${c.od==st.liner.od?' selected':''}>${c.label}</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label>Weight (ppf)</label>
          <select id="inp-lnPpf" onchange="_sync(this)">
            ${lnW.weights.map(w=>`<option value="${w.ppf}"${w.ppf==st.liner.ppf?' selected':''}>${w.ppf} ppf</option>`).join('')}
          </select>
        </div>
        ${_inp('inp-lnID',     n(st.liner.id,3),        'ID (in) — auto')}
      </div>
      <div class="form-row">
        ${_inp('inp-lnShoe',   st.liner.shoeMD,          'Shoe Depth MD (ft)')}
        ${_inp('inp-lnHanger', st.liner.hangerMD,        'Liner Hanger MD (ft)')}
        ${_inp('inp-lnFC',     st.liner.floatCollarMD,   'Float Collar MD (ft)')}
      </div>
      <p class="hint">Float collar is typically 1–2 joints (40–80 ft) above shoe.</p>
    </section>

    <section class="card">
      <h3>Cement Placement Depths <small>(drag handles on schematic)</small></h3>
      <div class="form-row">
        ${_inp('inp-toc', Math.round(st.tocMD),      'Top of Cement MD (ft)')}
        ${_inp('inp-lt',  Math.round(st.leadTailMD), 'Lead/Tail Interface MD (ft)')}
      </div>
      <p class="hint">Tail cement below Lead/Tail depth. Lead cement above up to TOC.</p>
    </section>

    <section class="card">
      <h3>HWDP</h3>
      <div class="form-row">
        <div class="form-group">
          <label>Size</label>
          <select id="inp-hwdpSize" onchange="_sync(this)">
            ${HWDP_DATA.map(h=>`<option value="${h.label}"${h.label==st.hwdp.label?' selected':''}>${h.label}</option>`).join('')}
          </select>
        </div>
        ${_inp('inp-hwdpOD',  st.hwdp.od,     'OD (in)')}
        ${_inp('inp-hwdpID',  st.hwdp.id,     'ID (in)')}
        ${_inp('inp-hwdpLen', st.hwdp.length, 'Length (ft)')}
      </div>
    </section>

    <section class="card">
      <h3>Drill Pipe (landing string above HWDP)</h3>
      <div class="form-row">
        <div class="form-group">
          <label>Size</label>
          <select id="inp-dpSize" onchange="_sync(this)">
            ${DRILLPIPE_DATA.map(h=>`<option value="${h.label}"${h.label==st.dp.label?' selected':''}>${h.label}</option>`).join('')}
          </select>
        </div>
        ${_inp('inp-dpOD', st.dp.od, 'OD (in)')}
        ${_inp('inp-dpID', st.dp.id, 'ID (in)')}
      </div>
      <p class="hint">DP runs from surface to top of HWDP.</p>
    </section>
  </div>`;
}

// ── TAB: Hole & Survey ────────────────────────────────────────
function renderHole(container) {
  const st = window._state;
  const holeRows = st.holeSections.map((hs,i) => `
    <tr>
      <td><input type="number" value="${hs.fromMD}" step="1" oninput="_holeEdit(${hs.id},'fromMD',+this.value)"></td>
      <td><input type="number" value="${hs.toMD}"   step="1" oninput="_holeEdit(${hs.id},'toMD',+this.value)"></td>
      <td><input type="number" value="${hs.holeDiam}" step="0.125" oninput="_holeEdit(${hs.id},'holeDiam',+this.value)"></td>
      <td><input type="number" value="${hs.excessPct}" step="1" oninput="_holeEdit(${hs.id},'excessPct',+this.value)"></td>
      <td><button class="btn-icon" onclick="_holeRemove(${hs.id})">✕</button></td>
    </tr>`).join('');

  const surveyRows = st.surveys.map((sv,i) => `
    <tr>
      <td><input type="number" value="${sv.md}"  step="1"   oninput="_srvEdit(${sv.id},'md',+this.value)"></td>
      <td><input type="number" value="${sv.inc}" step="0.1" oninput="_srvEdit(${sv.id},'inc',+this.value)"></td>
      <td><input type="number" value="${sv.azi}" step="0.1" oninput="_srvEdit(${sv.id},'azi',+this.value)"></td>
      <td>${_res ? n(getTVD(sv.md, _res.surveys),1) : '—'}</td>
      <td><button class="btn-icon" onclick="_srvRemove(${sv.id})">✕</button></td>
    </tr>`).join('');

  container.innerHTML = `
  <div class="tab-scroll">
    <section class="card">
      <h3>Open Hole Sections</h3>
      <table class="data-table">
        <thead><tr><th>From MD (ft)</th><th>To MD (ft)</th><th>Hole OD (in)</th><th>Excess (%)</th><th></th></tr></thead>
        <tbody id="hole-tbody">${holeRows}</tbody>
      </table>
      <button class="btn-add" onclick="_holeAdd()">+ Add Section</button>
    </section>

    <section class="card">
      <h3>Survey (MD / Inc / Azi)</h3>
      <table class="data-table">
        <thead><tr><th>MD (ft)</th><th>Inc (°)</th><th>Azi (°)</th><th>TVD (ft)</th><th></th></tr></thead>
        <tbody id="srv-tbody">${surveyRows}</tbody>
      </table>
      <button class="btn-add" onclick="_srvAdd()">+ Add Station</button>
      <p class="hint">TVD calculated by minimum curvature method.</p>
    </section>
  </div>`;
}

window._holeEdit = (id,field,v) => { const h=window._state.holeSections.find(h=>h.id==id); if(h) h[field]=v; recalcAndRender(); };
window._holeAdd  = () => { const ids=window._state.holeSections.map(h=>h.id); const nid=ids.length?Math.max(...ids)+1:1;
  const last=window._state.holeSections[window._state.holeSections.length-1];
  window._state.holeSections.push({id:nid,fromMD:last?last.toMD:0,toMD:last?last.toMD+500:1000,holeDiam:8.5,excessPct:25});
  showTab('hole'); };
window._holeRemove = (id) => { window._state.holeSections=window._state.holeSections.filter(h=>h.id!=id); showTab('hole'); };

window._srvEdit   = (id,field,v) => { const s=window._state.surveys.find(s=>s.id==id); if(s) s[field]=v; recalcAndRender(); if(_activeTab==='hole') renderHole(document.getElementById('tab-content')); };
window._srvAdd    = () => { const ids=window._state.surveys.map(s=>s.id); const nid=ids.length?Math.max(...ids)+1:1;
  const last=window._state.surveys[window._state.surveys.length-1];
  window._state.surveys.push({id:nid,md:last?last.md+1000:0,inc:last?last.inc:0,azi:last?last.azi:0});
  showTab('hole'); };
window._srvRemove = (id) => { window._state.surveys=window._state.surveys.filter(s=>s.id!=id); showTab('hole'); };

// ── TAB: Fluids & Pump ────────────────────────────────────────
function renderFluids(container) {
  const st = window._state;
  container.innerHTML = `
  <div class="tab-scroll">
    <section class="card">
      <h3>Drilling Mud</h3>
      <div class="form-row">
        ${_inp('inp-mudDen', st.mud.density, 'Density (ppg)')}
        ${_inp('inp-mudPV',  st.mud.PV,      'PV (cP)')}
        ${_inp('inp-mudYP',  st.mud.YP,      'YP (lbf/100ft²)')}
      </div>
    </section>

    <section class="card">
      <h3>Spacer</h3>
      <div class="form-row">
        ${_inp('inp-spcDen', st.spacer.density, 'Density (ppg)')}
        ${_inp('inp-spcVol', st.spacer.volume,  'Volume (bbl)')}
        ${_inp('inp-spcPV',  st.spacer.PV,      'PV (cP)')}
        ${_inp('inp-spcYP',  st.spacer.YP,      'YP (lbf/100ft²)')}
      </div>
    </section>

    <section class="card">
      <h3>Lead Cement <span class="badge badge-lead">Class G</span></h3>
      <div class="form-row">
        ${_inp('inp-lcDen', st.leadCement.density, 'Density (ppg)')}
        ${_inp('inp-lcPV',  st.leadCement.PV,      'PV (cP)')}
        ${_inp('inp-lcYP',  st.leadCement.YP,      'YP (lbf/100ft²)')}
      </div>
      ${st.leadCement.density ? _yieldInfo(st.leadCement.density) : ''}
    </section>

    <section class="card">
      <h3>Tail Cement <span class="badge badge-tail">Class G</span></h3>
      <div class="form-row">
        ${_inp('inp-tcDen', st.tailCement.density, 'Density (ppg)')}
        ${_inp('inp-tcPV',  st.tailCement.PV,      'PV (cP)')}
        ${_inp('inp-tcYP',  st.tailCement.YP,      'YP (lbf/100ft²)')}
      </div>
      ${st.tailCement.density ? _yieldInfo(st.tailCement.density) : ''}
    </section>

    <section class="card">
      <h3>Pump Parameters</h3>
      <div class="form-row">
        ${_inp('inp-pumpRate', st.pumpRate, 'Pump Rate (bbl/min)')}
      </div>
    </section>
  </div>`;
}

function _yieldInfo(rho) {
  const cc = cementCalc(rho);
  return `<p class="hint">Yield: <strong>${n(cc.yield_bblsk,3)} bbl/sk</strong> &nbsp;|&nbsp;
    Mix water: <strong>${n(cc.w_galsk,2)} gal/sk</strong></p>`;
}

// ── TAB: Results ──────────────────────────────────────────────
function renderResults(container) {
  const c = container || document.getElementById('tab-content');
  if (!_res) { if(c) c.innerHTML='<p class="hint">Run a calculation first.</p>'; return; }
  const R  = _res, st = window._state;

  const row = (label,val,unit='') => `<tr><td>${label}</td><td class="val">${val}</td><td class="unit">${unit}</td></tr>`;
  const hdr = label => `<tr class="tbl-hdr"><td colspan="3">${label}</td></tr>`;

  c.innerHTML = `
  <div class="tab-scroll">

    <div class="result-grid">
      <div class="kpi-card kpi-blue">
        <div class="kpi-val">${n(R.totalSlurry,1)}</div>
        <div class="kpi-lbl">Total Slurry (bbl)</div>
      </div>
      <div class="kpi-card kpi-green">
        <div class="kpi-val">${n(R.tailSacks+R.leadSacks,0)}</div>
        <div class="kpi-lbl">Total Sacks</div>
      </div>
      <div class="kpi-card kpi-amber">
        <div class="kpi-val">${n(R.displacementVol,1)}</div>
        <div class="kpi-lbl">Displacement (bbl)</div>
      </div>
      <div class="kpi-card kpi-red">
        <div class="kpi-val">${n(R.pumpPressure,0)}</div>
        <div class="kpi-lbl">Est. Pump Press. (psi)</div>
      </div>
    </div>

    <section class="card">
      <h3>Volume Detail</h3>
      <table class="data-table">
        <thead><tr><th>Item</th><th>Value</th><th>Unit</th></tr></thead>
        <tbody>
          ${hdr('Annulus — Open Hole')}
          ${R.openHoleSections.map(s=>row(
            `${s.fromMD}–${s.toMD} ft (${s.holeDiam}" hole, ${s.excessPct}% excess)`,
            n(s.totalVol,2),'bbl')).join('')}
          ${row('Open hole subtotal', n(R.openHoleAnnVol,2),'bbl')}

          ${hdr('Annulus — Cased Hole (liner overlap)')}
          ${row(`${st.liner.hangerMD}–${st.prevCasing.shoeMD} ft (inside ${st.prevCasing.label})`,n(R.casedHoleAnnVol,2),'bbl')}

          ${hdr('Cement Volumes')}
          ${row('Tail cement annulus', n(R.tailAnnVol,2),'bbl')}
          ${row('Shoe track (inside liner)', n(R.shoeTrackVol,2), `bbl  (${n(R.shoeTrackLen,0)} ft)`)}
          ${row('Tail cement TOTAL slurry', n(R.tailSlurry,2),'bbl')}
          ${row('Lead cement annulus', n(R.leadAnnVol,2),'bbl')}
          ${row('Lead cement TOTAL slurry', n(R.leadSlurry,2),'bbl')}
          ${row('<strong>Total slurry volume</strong>', `<strong>${n(R.totalSlurry,2)}</strong>','bbl')}

          ${hdr('Sacks & Mix Water')}
          ${row(`Tail cement (${st.tailCement.density} ppg)`, n(R.tailSacks,0),'sacks')}
          ${row('Tail mix water', n(R.tailMixWater,2),'bbl')}
          ${row(`Tail yield`, n(R.tailCC.yield_bblsk,3),'bbl/sk')}
          ${row(`Lead cement (${st.leadCement.density} ppg)`, n(R.leadSacks,0),'sacks')}
          ${row('Lead mix water', n(R.leadMixWater,2),'bbl')}
          ${row(`Lead yield`, n(R.leadCC.yield_bblsk,3),'bbl/sk')}
          ${row('<strong>Total sacks</strong>', `<strong>${n(R.tailSacks+R.leadSacks,0)}</strong>`, '')}
          ${row('<strong>Total mix water</strong>', `<strong>${n(R.tailMixWater+R.leadMixWater,2)}</strong>`, 'bbl')}

          ${hdr('Displacement')}
          ${row(`Inside DP (${n(R.dpLength,0)} ft, ID ${st.dp.id}")`, n(R.insideDPvol,2),'bbl')}
          ${row(`Inside HWDP (${st.hwdp.length} ft, ID ${st.hwdp.id}")`, n(R.insideHWDPvol,2),'bbl')}
          ${row(`Inside liner (hanger→FC, ${n(st.liner.floatCollarMD-st.liner.hangerMD,0)} ft)`, n(R.insideLinerToFC,2),'bbl')}
          ${row('<strong>Total displacement</strong>', `<strong>${n(R.displacementVol,2)}</strong>`,'bbl')}
        </tbody>
      </table>
    </section>

    <section class="card">
      <h3>ESD / ECD at Key Depths</h3>
      <table class="data-table">
        <thead><tr><th>Depth</th><th>MD (ft)</th><th>TVD (ft)</th><th>ESD (ppg)</th><th>ECD (ppg)</th><th>vs PP / FG</th></tr></thead>
        <tbody>
          ${_ecdRow('Liner Shoe',    R.key.shoeMD,     R.key.shoeTVD,    R.esdAtShoe,     R.ecdAtShoe,     st)}
          ${_ecdRow('Prev Csg Shoe', R.key.prevShoeMD, R.key.prevShoeTVD,R.esdAtPrevShoe, R.ecdAtPrevShoe, st)}
          ${_ecdRow('Liner Hanger',  R.key.hangerMD,   R.key.hangerTVD,  R.esdAtHanger,   R.ecdAtHanger,   st)}
        </tbody>
      </table>
    </section>

    <section class="card">
      <h3>Pump Schedule</h3>
      <table class="data-table">
        <thead><tr><th>Stage</th><th>Volume (bbl)</th><th>Density (ppg)</th><th>Note</th></tr></thead>
        <tbody>
          ${R.pumpSchedule.map(s=>`<tr>
            <td>${s.stage}</td>
            <td class="val">${n(s.vol,1)}</td>
            <td class="val">${n(s.density,1)}</td>
            <td>${s.note}</td>
          </tr>`).join('')}
        </tbody>
      </table>
    </section>

    <section class="card">
      <h3>Pump Pressure Breakdown <small>(displacement stage)</small></h3>
      <table class="data-table">
        <thead><tr><th>Component</th><th>Pressure (psi)</th></tr></thead>
        <tbody>
          <tr><td>Inside string friction</td><td class="val">${n(R.frictionInside,0)}</td></tr>
          <tr><td>Annular friction</td><td class="val">${n(R.frictionAnn,0)}</td></tr>
          <tr><td>Net hydrostatic differential</td><td class="val">${n(Math.max(0,R.pumpPressure-R.frictionInside-R.frictionAnn),0)}</td></tr>
          <tr class="tbl-hdr"><td><strong>Total estimated pump pressure</strong></td><td class="val"><strong>${n(R.pumpPressure,0)}</strong></td></tr>
        </tbody>
      </table>
    </section>

  </div>`;
}

function _ecdRow(label, md, tvd, esd, ecd, st) {
  const margin = +(st.fracGradient - ecd).toFixed(2);
  const cls = margin < 0 ? 'danger' : margin < 1 ? 'warn' : 'ok';
  const badge = `<span class="badge badge-${cls}">${margin>=0?'+':''}${n(margin,2)} ppg to FG</span>`;
  return `<tr>
    <td>${label}</td>
    <td class="val">${n(md,0)}</td>
    <td class="val">${n(tvd,0)}</td>
    <td class="val">${n(esd,2)}</td>
    <td class="val">${n(ecd,2)}</td>
    <td>${badge}</td>
  </tr>`;
}

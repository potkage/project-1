// App controller — wires up UI, parsing, and Plotly charts

(function () {
  // State
  let parsedHeaders = [];
  let parsedRows = [];
  let trajectoryData = [];

  // DOM refs
  const dropZone    = document.getElementById('dropZone');
  const fileInput   = document.getElementById('fileInput');
  const pasteArea   = document.getElementById('pasteArea');
  const parsePasteBtn = document.getElementById('parsePasteBtn');
  const delimSelect = document.getElementById('delimSelect');
  const colMap      = document.getElementById('colMap');
  const colMD       = document.getElementById('colMD');
  const colINC      = document.getElementById('colINC');
  const colAZI      = document.getElementById('colAZI');
  const drawBtn     = document.getElementById('drawBtn');
  const statusBar   = document.getElementById('statusBar');
  const chartsPanel = document.getElementById('chartsPanel');
  const tablePanel  = document.getElementById('tablePanel');
  const statsBar    = document.getElementById('statsBar');
  const exportBtn   = document.getElementById('exportBtn');

  // ---- Tabs ----
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById('tab-' + btn.dataset.tab).classList.add('active');
    });
  });

  // ---- File Upload ----
  dropZone.addEventListener('click', () => fileInput.click());
  dropZone.addEventListener('dragover', e => { e.preventDefault(); dropZone.classList.add('drag-over'); });
  dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag-over'));
  dropZone.addEventListener('drop', e => {
    e.preventDefault();
    dropZone.classList.remove('drag-over');
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  });
  fileInput.addEventListener('change', e => {
    if (e.target.files[0]) handleFile(e.target.files[0]);
  });

  function handleFile(file) {
    setStatus('Reading ' + file.name + '…', '');
    const ext = file.name.split('.').pop().toLowerCase();
    const reader = new FileReader();

    if (ext === 'xlsx' || ext === 'xls') {
      reader.onload = e => {
        try {
          const result = parseExcelFile(new Uint8Array(e.target.result));
          onParsed(result.headers, result.rows, file.name);
        } catch (err) { setStatus('Error reading Excel: ' + err.message, 'error'); }
      };
      reader.readAsArrayBuffer(file);
    } else {
      reader.onload = e => {
        try {
          const result = parseTextData(e.target.result, 'auto');
          onParsed(result.headers, result.rows, file.name);
        } catch (err) { setStatus('Error reading file: ' + err.message, 'error'); }
      };
      reader.readAsText(file);
    }
  }

  // ---- Paste ----
  parsePasteBtn.addEventListener('click', () => {
    const text = pasteArea.value.trim();
    if (!text) { setStatus('Paste some data first.', 'warn'); return; }
    try {
      const delim = delimSelect.value;
      const result = parseTextData(text, delim === 'auto' ? 'auto' : delim);
      onParsed(result.headers, result.rows, 'pasted data');
    } catch (err) { setStatus('Parse error: ' + err.message, 'error'); }
  });

  // ---- After Parsing ----
  function onParsed(headers, rows, source) {
    if (rows.length === 0) { setStatus('No numeric rows found in ' + source, 'error'); return; }
    parsedHeaders = headers;
    parsedRows = rows;

    const { mdIdx, incIdx, aziIdx } = autoMapColumns(headers);

    // Populate column selectors
    [colMD, colINC, colAZI].forEach(sel => {
      sel.innerHTML = headers.map((h, i) => `<option value="${i}">${h}</option>`).join('');
    });
    colMD.value  = mdIdx  >= 0 ? mdIdx  : 0;
    colINC.value = incIdx >= 0 ? incIdx : 1;
    colAZI.value = aziIdx >= 0 ? aziIdx : 2;

    colMap.classList.remove('hidden');
    setStatus(`Loaded ${rows.length} rows from ${source}. Confirm columns and click Draw.`, 'success');
  }

  // ---- Draw ----
  drawBtn.addEventListener('click', draw);

  function draw() {
    const mdIdx  = parseInt(colMD.value);
    const incIdx = parseInt(colINC.value);
    const aziIdx = parseInt(colAZI.value);

    const surveys = buildSurveys(parsedRows, mdIdx, incIdx, aziIdx);
    if (surveys.length < 2) {
      setStatus('Need at least 2 valid survey stations to draw trajectory.', 'error');
      return;
    }

    trajectoryData = calcMinCurvature(surveys);
    setStatus(`Calculated trajectory for ${trajectoryData.length} stations.`, 'success');

    chartsPanel.classList.remove('hidden');
    tablePanel.classList.remove('hidden');

    renderCharts();
    renderTable();
    renderStats();

    chartsPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // ---- Chart Views ----
  document.querySelectorAll('.view-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.view-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      showView(btn.dataset.view);
    });
  });

  function showView(view) {
    ['3d','tvd-ns','tvd-ew','plan','all'].forEach(v => {
      const el = getViewEl(v);
      if (v === view) {
        el.classList.remove('hidden');
        el.classList.add('active');
      } else {
        el.classList.add('hidden');
        el.classList.remove('active');
      }
    });
    if (view === 'all') renderAllGrid();
  }

  function getViewEl(v) {
    return {
      '3d': document.getElementById('chart3d'),
      'tvd-ns': document.getElementById('chartTvdNs'),
      'tvd-ew': document.getElementById('chartTvdEw'),
      'plan': document.getElementById('chartPlan'),
      'all': document.getElementById('chartAll'),
    }[v];
  }

  // ---- Plotly helpers ----
  const plotLayout = (title, xLabel, yLabel, extraLayout = {}) => ({
    title: { text: title, font: { color: '#e6edf3', size: 14 }, x: 0.02 },
    paper_bgcolor: '#161b22',
    plot_bgcolor: '#0d1117',
    font: { color: '#8b949e', size: 12 },
    xaxis: {
      title: { text: xLabel, standoff: 8 },
      gridcolor: '#21262d', zerolinecolor: '#30363d', color: '#8b949e'
    },
    yaxis: {
      title: { text: yLabel, standoff: 8 },
      gridcolor: '#21262d', zerolinecolor: '#30363d', color: '#8b949e',
      ...((yLabel.toLowerCase().includes('tvd') || yLabel.toLowerCase().includes('depth')) ? { autorange: 'reversed' } : {})
    },
    margin: { l: 60, r: 20, t: 40, b: 60 },
    hovermode: 'closest',
    ...extraLayout
  });

  const plotConfig = { responsive: true, displaylogo: false, modeBarButtonsToRemove: ['select2d', 'lasso2d'] };

  const traceColor = (vals, colorscale) => ({
    color: vals,
    colorscale: colorscale || [
      [0, '#1565c0'], [0.25, '#0288d1'], [0.5, '#4fc3f7'],
      [0.75, '#80cbc4'], [1, '#a5d6a7']
    ],
    showscale: false
  });

  function makeLineTrace(x, y, name, color) {
    return {
      x, y, name,
      mode: 'lines+markers',
      line: { color: color || '#4fc3f7', width: 2.5 },
      marker: { size: 4, color: color || '#4fc3f7' },
      type: 'scatter',
      hovertemplate: `<b>${name}</b><br>x: %{x:.1f}<br>y: %{y:.1f}<extra></extra>`
    };
  }

  function renderCharts() {
    const d = trajectoryData;
    const north = d.map(p => p.north);
    const east  = d.map(p => p.east);
    const tvd   = d.map(p => p.tvd);
    const md    = d.map(p => p.md);

    // 3D trace
    const trace3d = {
      x: east, y: north, z: tvd.map(v => -v),
      mode: 'lines+markers',
      type: 'scatter3d',
      name: 'Wellbore',
      line: { color: md, colorscale: 'Viridis', width: 4 },
      marker: { size: 2, color: md, colorscale: 'Viridis' },
      hovertemplate: 'MD: %{customdata[0]:.1f}<br>N: %{y:.1f}<br>E: %{x:.1f}<br>TVD: %{customdata[1]:.1f}<extra></extra>',
      customdata: d.map(p => [p.md, p.tvd])
    };
    const surface = [{
      x: [Math.min(...east) - 20, Math.max(...east) + 20],
      y: [Math.min(...north) - 20, Math.max(...north) + 20],
      z: [[0, 0], [0, 0]],
      type: 'surface',
      opacity: 0.15,
      colorscale: [[0, '#1565c0'], [1, '#1565c0']],
      showscale: false,
      hoverinfo: 'skip',
      name: 'Surface'
    }];

    Plotly.newPlot('chart3d', [trace3d, ...surface], {
      paper_bgcolor: '#161b22',
      plot_bgcolor: '#0d1117',
      font: { color: '#8b949e', size: 11 },
      scene: {
        xaxis: { title: 'East (m)', gridcolor: '#21262d', color: '#8b949e', backgroundcolor: '#0d1117', showbackground: true },
        yaxis: { title: 'North (m)', gridcolor: '#21262d', color: '#8b949e', backgroundcolor: '#0d1117', showbackground: true },
        zaxis: { title: 'Depth (m)', gridcolor: '#21262d', color: '#8b949e', backgroundcolor: '#0d1117', showbackground: true, autorange: 'reversed' },
        camera: { eye: { x: 1.5, y: 1.5, z: 0.8 } },
        bgcolor: '#0d1117'
      },
      title: { text: '3D Wellbore Trajectory', font: { color: '#e6edf3', size: 14 }, x: 0.02 },
      margin: { l: 0, r: 0, t: 40, b: 0 },
      legend: { font: { color: '#8b949e' } }
    }, plotConfig);

    // TVD vs N/S
    Plotly.newPlot('chartTvdNs',
      [makeLineTrace(north, tvd, 'TVD vs N/S', '#4fc3f7')],
      plotLayout('TVD vs North/South', 'North (m)', 'TVD (m)'),
      plotConfig
    );

    // TVD vs E/W
    Plotly.newPlot('chartTvdEw',
      [makeLineTrace(east, tvd, 'TVD vs E/W', '#81d4fa')],
      plotLayout('TVD vs East/West', 'East (m)', 'TVD (m)'),
      plotConfig
    );

    // Plan view (N vs E)
    Plotly.newPlot('chartPlan',
      [makeLineTrace(east, north, 'Plan View', '#a5d6a7')],
      plotLayout('Plan View (Horizontal)', 'East (m)', 'North (m)'),
      plotConfig
    );
  }

  function renderAllGrid() {
    const container = document.getElementById('chartAll');
    if (container.children.length > 0) return; // already rendered

    container.style.display = 'grid';
    container.style.height = 'auto';

    const subIds = ['sub3d', 'subNS', 'subEW', 'subPlan'];
    const labels = ['3D View', 'TVD vs N/S', 'TVD vs E/W', 'Plan View'];
    subIds.forEach((id, i) => {
      const div = document.createElement('div');
      div.id = id;
      div.className = 'chart-sub';
      div.style.height = '300px';
      container.appendChild(div);
    });

    const d = trajectoryData;
    const north = d.map(p => p.north);
    const east  = d.map(p => p.east);
    const tvd   = d.map(p => p.tvd);
    const md    = d.map(p => p.md);

    Plotly.newPlot('sub3d', [{
      x: east, y: north, z: tvd.map(v => -v),
      mode: 'lines', type: 'scatter3d',
      line: { color: md, colorscale: 'Viridis', width: 3 }
    }], {
      paper_bgcolor: '#161b22', plot_bgcolor: '#0d1117',
      font: { color: '#8b949e', size: 10 },
      scene: {
        xaxis: { title: 'E', gridcolor: '#21262d', color: '#8b949e', backgroundcolor: '#0d1117', showbackground: true },
        yaxis: { title: 'N', gridcolor: '#21262d', color: '#8b949e', backgroundcolor: '#0d1117', showbackground: true },
        zaxis: { title: 'TVD', gridcolor: '#21262d', color: '#8b949e', backgroundcolor: '#0d1117', showbackground: true, autorange: 'reversed' }
      },
      title: { text: '3D', font: { color: '#e6edf3', size: 12 }, x: 0.02 },
      margin: { l: 0, r: 0, t: 30, b: 0 }
    }, plotConfig);

    const subLayout = (title, xl, yl) => ({
      ...plotLayout(title, xl, yl),
      margin: { l: 55, r: 10, t: 30, b: 50 },
      title: { text: title, font: { color: '#e6edf3', size: 12 }, x: 0.02 }
    });

    Plotly.newPlot('subNS', [makeLineTrace(north, tvd, '', '#4fc3f7')], subLayout('TVD vs N/S', 'N (m)', 'TVD (m)'), plotConfig);
    Plotly.newPlot('subEW', [makeLineTrace(east,  tvd, '', '#81d4fa')], subLayout('TVD vs E/W', 'E (m)', 'TVD (m)'), plotConfig);
    Plotly.newPlot('subPlan', [makeLineTrace(east, north, '', '#a5d6a7')], subLayout('Plan View', 'E (m)', 'N (m)'), plotConfig);
  }

  // ---- Stats ----
  function renderStats() {
    const d = trajectoryData;
    const last = d[d.length - 1];
    const maxDLS = Math.max(...d.map(p => p.dls));

    const stats = [
      { label: 'Max MD', value: last.md.toFixed(1), unit: 'm' },
      { label: 'TVD', value: last.tvd.toFixed(1), unit: 'm' },
      { label: 'N/S Departure', value: last.north.toFixed(1), unit: 'm' },
      { label: 'E/W Departure', value: last.east.toFixed(1), unit: 'm' },
      { label: 'Horizontal Departure', value: last.departure.toFixed(1), unit: 'm' },
      { label: 'Closure Azimuth', value: last.closure_azi.toFixed(1), unit: '°' },
      { label: 'Max DLS', value: maxDLS.toFixed(2), unit: '°/30m' },
      { label: 'Final INC', value: last.inc.toFixed(2), unit: '°' },
    ];

    statsBar.innerHTML = stats.map(s => `
      <div class="stat-item">
        <span class="stat-label">${s.label}</span>
        <span class="stat-value">${s.value}</span>
        <span class="stat-unit">${s.unit}</span>
      </div>
    `).join('');
  }

  // ---- Table ----
  function renderTable() {
    const thead = document.querySelector('#surveyTable thead');
    const tbody = document.querySelector('#surveyTable tbody');

    const cols = [
      { key: 'md',          label: 'MD (m)',      calc: false },
      { key: 'inc',         label: 'INC (°)',     calc: false },
      { key: 'azi',         label: 'AZI (°)',     calc: false },
      { key: 'tvd',         label: 'TVD (m)',      calc: true  },
      { key: 'north',       label: 'North (m)',   calc: true  },
      { key: 'east',        label: 'East (m)',    calc: true  },
      { key: 'departure',   label: 'Departure (m)', calc: true },
      { key: 'closure_azi', label: 'Closure AZI (°)', calc: true },
      { key: 'dls',         label: 'DLS (°/30m)', calc: true  },
    ];

    thead.innerHTML = '<tr>' + cols.map(c =>
      `<th>${c.label}</th>`
    ).join('') + '</tr>';

    tbody.innerHTML = trajectoryData.map((row, i) =>
      '<tr>' + cols.map(c =>
        `<td class="${c.calc ? 'col-calc' : ''}">${typeof row[c.key] === 'number' ? row[c.key].toFixed(2) : row[c.key]}</td>`
      ).join('') + '</tr>'
    ).join('');
  }

  // ---- Export CSV ----
  exportBtn.addEventListener('click', () => {
    const cols = ['md','inc','azi','tvd','north','east','departure','closure_azi','dls'];
    const header = 'MD,INC,AZI,TVD,North,East,Departure,Closure_AZI,DLS';
    const rows = trajectoryData.map(r => cols.map(k => r[k].toFixed(4)).join(','));
    const csv = [header, ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'trajectory.csv';
    a.click();
  });

  // ---- Status ----
  function setStatus(msg, type) {
    statusBar.textContent = msg;
    statusBar.className = 'status-bar' + (type ? ' ' + type : '');
  }
})();

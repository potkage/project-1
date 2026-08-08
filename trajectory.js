// Minimum Curvature Method for wellbore trajectory calculation
// Converts MD/INC/AZI survey data to Cartesian coordinates (North, East, TVD)

function toRad(deg) { return deg * Math.PI / 180; }

function calcMinCurvature(surveys) {
  if (!surveys || surveys.length === 0) return [];

  const result = [];
  result.push({
    md: surveys[0].md,
    inc: surveys[0].inc,
    azi: surveys[0].azi,
    north: 0,
    east: 0,
    tvd: 0,
    dls: 0,
    departure: 0,
    closure_azi: 0
  });

  for (let i = 1; i < surveys.length; i++) {
    const prev = result[i - 1];
    const cur = surveys[i];
    const prv = surveys[i - 1];

    const dMD = cur.md - prv.md;
    if (dMD <= 0) {
      result.push({ ...prev, md: cur.md, inc: cur.inc, azi: cur.azi });
      continue;
    }

    const inc1 = toRad(prv.inc);
    const inc2 = toRad(cur.inc);
    const azi1 = toRad(prv.azi);
    const azi2 = toRad(cur.azi);

    // Dogleg angle (radians)
    const cosDL = Math.cos(inc2 - inc1) - Math.sin(inc1) * Math.sin(inc2) * (1 - Math.cos(azi2 - azi1));
    const DL = Math.acos(Math.max(-1, Math.min(1, cosDL)));

    // Ratio factor (RF)
    const RF = DL < 1e-6 ? 1 : (2 / DL) * Math.tan(DL / 2);

    const dNorth = (dMD / 2) * RF * (Math.sin(inc1) * Math.cos(azi1) + Math.sin(inc2) * Math.cos(azi2));
    const dEast  = (dMD / 2) * RF * (Math.sin(inc1) * Math.sin(azi1) + Math.sin(inc2) * Math.sin(azi2));
    const dTVD   = (dMD / 2) * RF * (Math.cos(inc1) + Math.cos(inc2));

    const north = prev.north + dNorth;
    const east  = prev.east  + dEast;
    const tvd   = prev.tvd   + dTVD;

    // Dogleg severity (deg/30m)
    const dls = dMD > 0 ? (DL * 180 / Math.PI) / dMD * 30 : 0;

    // Horizontal departure and closure azimuth
    const departure = Math.sqrt(north * north + east * east);
    const closure_azi = (Math.atan2(east, north) * 180 / Math.PI + 360) % 360;

    result.push({ md: cur.md, inc: cur.inc, azi: cur.azi, north, east, tvd, dls, departure, closure_azi });
  }

  return result;
}

// Parse raw text data into survey rows [{md, inc, azi}]
function parseTextData(text, delimiter) {
  const lines = text.trim().split(/\r?\n/).filter(l => l.trim());
  if (lines.length === 0) return { headers: [], rows: [] };

  const delim = detectDelimiter(text, delimiter);

  const parsed = lines.map(l => l.trim().split(delim).map(c => c.trim()));
  const maxCols = Math.max(...parsed.map(r => r.length));

  // Check if first row is a header
  const firstRow = parsed[0];
  const isHeader = firstRow.some(c => isNaN(parseFloat(c)));

  let headers, dataRows;
  if (isHeader) {
    headers = firstRow;
    dataRows = parsed.slice(1).filter(r => r.length >= 2 && !isNaN(parseFloat(r[0])));
  } else {
    headers = Array.from({ length: maxCols }, (_, i) => `Col${i + 1}`);
    dataRows = parsed.filter(r => !isNaN(parseFloat(r[0])));
  }

  return { headers, rows: dataRows };
}

function detectDelimiter(text, hint) {
  if (hint && hint !== 'auto') return hint;
  const sample = text.slice(0, 2000);
  const counts = {
    '\t': (sample.match(/\t/g) || []).length,
    ',':  (sample.match(/,/g)  || []).length,
    ';':  (sample.match(/;/g)  || []).length,
  };
  const winner = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  if (winner[1] > 0) return winner[0];
  // Fall back to whitespace splitting
  return /\s+/;
}

function autoMapColumns(headers) {
  const mdPat  = /^(md|measured.?depth|depth|dep|m\.?d\.?)$/i;
  const incPat = /^(inc|incl|inclination|dip|angle|i)$/i;
  const aziPat = /^(azi|azimuth|az|dir|direction|bearing|a)$/i;

  let mdIdx = -1, incIdx = -1, aziIdx = -1;

  headers.forEach((h, i) => {
    if (mdPat.test(h)  && mdIdx  === -1) mdIdx  = i;
    if (incPat.test(h) && incIdx === -1) incIdx = i;
    if (aziPat.test(h) && aziIdx === -1) aziIdx = i;
  });

  // Fallback: positional (assume MD, INC, AZI order if ≥3 cols)
  if (mdIdx === -1 && headers.length >= 1) mdIdx  = 0;
  if (incIdx === -1 && headers.length >= 2) incIdx = 1;
  if (aziIdx === -1 && headers.length >= 3) aziIdx = 2;

  return { mdIdx, incIdx, aziIdx };
}

function buildSurveys(rows, mdIdx, incIdx, aziIdx) {
  return rows
    .map(r => ({
      md:  parseFloat(r[mdIdx]),
      inc: parseFloat(r[incIdx]),
      azi: parseFloat(r[aziIdx])
    }))
    .filter(s => !isNaN(s.md) && !isNaN(s.inc) && !isNaN(s.azi))
    .sort((a, b) => a.md - b.md);
}

function parseExcelFile(buffer) {
  const wb = XLSX.read(buffer, { type: 'array' });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const data = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
  const filtered = data.filter(r => r.some(c => c !== ''));
  if (filtered.length === 0) return { headers: [], rows: [] };

  const firstRow = filtered[0].map(c => String(c).trim());
  const isHeader = firstRow.some(c => isNaN(parseFloat(c)));
  if (isHeader) {
    return {
      headers: firstRow,
      rows: filtered.slice(1).map(r => r.map(c => String(c).trim()))
    };
  }
  return {
    headers: firstRow.map((_, i) => `Col${i + 1}`),
    rows: filtered.map(r => r.map(c => String(c).trim()))
  };
}

// API casing data: OD (in), ppf → ID (in)
const CASING_DATA = [
  { label:'4-1/2"',  od:4.500,  weights:[{ppf:9.50,id:4.090},{ppf:10.50,id:4.052},{ppf:11.60,id:4.000},{ppf:13.50,id:3.920}]},
  { label:'5"',      od:5.000,  weights:[{ppf:11.50,id:4.560},{ppf:13.00,id:4.494},{ppf:15.00,id:4.408},{ppf:18.00,id:4.276}]},
  { label:'5-1/2"',  od:5.500,  weights:[{ppf:13.00,id:5.044},{ppf:14.00,id:5.012},{ppf:15.50,id:4.950},{ppf:17.00,id:4.892},{ppf:20.00,id:4.778},{ppf:23.00,id:4.670}]},
  { label:'6-5/8"',  od:6.625,  weights:[{ppf:20.00,id:6.049},{ppf:24.00,id:5.921},{ppf:28.00,id:5.791},{ppf:32.00,id:5.675}]},
  { label:'7"',      od:7.000,  weights:[{ppf:17.00,id:6.538},{ppf:20.00,id:6.456},{ppf:23.00,id:6.366},{ppf:26.00,id:6.276},{ppf:29.00,id:6.184},{ppf:32.00,id:6.094},{ppf:35.00,id:6.004},{ppf:38.00,id:5.920}]},
  { label:'7-5/8"',  od:7.625,  weights:[{ppf:20.00,id:7.125},{ppf:24.00,id:7.025},{ppf:26.40,id:6.969},{ppf:29.70,id:6.875},{ppf:33.70,id:6.765},{ppf:39.00,id:6.625}]},
  { label:'8-5/8"',  od:8.625,  weights:[{ppf:24.00,id:8.097},{ppf:28.00,id:7.969},{ppf:32.00,id:7.825},{ppf:36.00,id:7.725},{ppf:40.00,id:7.625},{ppf:44.00,id:7.511},{ppf:49.00,id:7.386}]},
  { label:'9-5/8"',  od:9.625,  weights:[{ppf:32.30,id:9.001},{ppf:36.00,id:8.921},{ppf:40.00,id:8.835},{ppf:43.50,id:8.755},{ppf:47.00,id:8.681},{ppf:53.50,id:8.535}]},
  { label:'10-3/4"', od:10.750, weights:[{ppf:32.75,id:10.192},{ppf:40.50,id:10.050},{ppf:45.50,id:9.950},{ppf:51.00,id:9.850},{ppf:55.50,id:9.760},{ppf:65.70,id:9.560}]},
  { label:'11-3/4"', od:11.750, weights:[{ppf:42.00,id:11.150},{ppf:47.00,id:11.000},{ppf:54.00,id:10.880},{ppf:60.00,id:10.772},{ppf:65.00,id:10.682}]},
  { label:'13-3/8"', od:13.375, weights:[{ppf:48.00,id:12.715},{ppf:54.50,id:12.615},{ppf:61.00,id:12.515},{ppf:68.00,id:12.415},{ppf:72.00,id:12.347}]},
  { label:'16"',     od:16.000, weights:[{ppf:65.00,id:15.250},{ppf:75.00,id:15.124},{ppf:84.00,id:15.010},{ppf:109.0,id:14.688}]},
  { label:'18-5/8"', od:18.625, weights:[{ppf:87.50,id:17.755}]},
  { label:'20"',     od:20.000, weights:[{ppf:94.00,id:19.124},{ppf:106.5,id:18.936},{ppf:133.0,id:18.376}]},
  { label:'30"',     od:30.000, weights:[{ppf:173.0,id:28.850}]},
];

const DRILLPIPE_DATA = [
  {label:'3-1/2"', od:3.500, id:2.992},
  {label:'4"',     od:4.000, id:3.340},
  {label:'4-1/2"', od:4.500, id:3.826},
  {label:'5"',     od:5.000, id:4.276},
  {label:'5-1/2"', od:5.500, id:4.778},
  {label:'6-5/8"', od:6.625, id:5.965},
];

const HWDP_DATA = [
  {label:'3-1/2"', od:3.500, id:2.063},
  {label:'4"',     od:4.000, id:2.250},
  {label:'4-1/2"', od:4.500, id:2.750},
  {label:'5"',     od:5.000, id:3.000},
  {label:'5-1/2"', od:5.500, id:3.000},
  {label:'6-5/8"', od:6.625, id:3.000},
];

function defaultState() {
  return {
    wellType: 'liner',
    riser: { enabled: false, od: 20.000, id: 18.750, topMD: 0, bottomMD: 500 },
    prevCasing: { label:'9-5/8"', od:9.625, ppf:40.00, id:8.835, shoeMD:11000 },
    liner:      { label:'7"',     od:7.000, ppf:26.00, id:6.276, shoeMD:12000, hangerMD:10700, floatCollarMD:11960 },
    holeSections: [{ id:1, fromMD:11000, toMD:12000, holeDiam:8.5, excessPct:25 }],
    surveys: [
      {id:1, md:0,     inc:0,  azi:0},
      {id:2, md:3000,  inc:0,  azi:0},
      {id:3, md:6000,  inc:30, azi:45},
      {id:4, md:9000,  inc:45, azi:45},
      {id:5, md:12000, inc:45, azi:45},
    ],
    hwdp: { label:'5"',     od:5.000, id:3.000, length:1000 },
    dp:   { label:'5-1/2"', od:5.500, id:4.778 },
    mud:    { density:10.5, PV:20, YP:10 },
    spacer: { density:11.5, volume:30, PV:15, YP:8 },
    leadCement: { density:12.5, PV:60, YP:20 },
    tailCement: { density:14.5, PV:80, YP:30 },
    pumpRate:     6.0,
    fracGradient: 17.0,
    porePressure: 10.5,
    tocMD:      10700,
    leadTailMD: 11600,
  };
}

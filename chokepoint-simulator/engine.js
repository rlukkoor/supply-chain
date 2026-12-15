"use strict";
/* Chokepoint Simulator engine: data model, routing and network assignment.
   Runs in a Web Worker (worker.js) and on the page for single-voyage queries. */
/* =========================================================================
   DATA
   ========================================================================= */
const G = self.G_DATA; // loaded by the page (or the worker) before this script runs
const NN = G.nodes.length, NE = G.edges.length;
const GATE_IDS = G.gates;                  // index -> id
const GI = Object.fromEntries(GATE_IDS.map((g, i) => [g, i]));
const NG = GATE_IDS.length;

const eA = new Int32Array(NE), eB = new Int32Array(NE), eL = new Float64Array(NE), eG = new Int8Array(NE), eF = new Uint8Array(NE);
G.edges.forEach((e, i) => { eA[i] = e[0]; eB[i] = e[1]; eL[i] = e[2]; eG[i] = e[3]; eF[i] = e[4]; });
const off = new Int32Array(NN + 1);
for (let i = 0; i < NE; i++) { off[eA[i] + 1]++; off[eB[i] + 1]++; }
for (let i = 0; i < NN; i++) off[i + 1] += off[i];
const adjE = new Int32Array(2 * NE); { const fill = off.slice(0, NN); for (let i = 0; i < NE; i++) { adjE[fill[eA[i]]++] = i; adjE[fill[eB[i]]++] = i; } }

const PORTS = G.ports; const PORT = Object.fromEntries(PORTS.map(p => [p.id, p]));

// Chokepoints: display meta. `pw` matches IMF PortWatch chokepoint names.
const GATES = {
  suez:      {name:'Suez Canal',          short:'Suez',      at:[32.34,30.45], pw:/suez/i,              cong:true,  delay:3},
  babm:      {name:'Bab el-Mandeb',       short:'Bab el-M.', at:[43.35,12.6],  pw:/mandeb/i,            cong:false,  delay:2},
  hormuz:    {name:'Strait of Hormuz',    short:'Hormuz',    at:[56.45,26.55], pw:/hormuz/i,            cong:false,  delay:2},
  malacca:   {name:'Strait of Malacca',   short:'Malacca',   at:[100.2,3.65],  pw:/malacca/i,           cong:false,  delay:2},
  panama:    {name:'Panama Canal',        short:'Panama',    at:[-79.7,9.1],   pw:/panama/i,            cong:true,  delay:10},
  gibraltar: {name:'Strait of Gibraltar', short:'Gibraltar', at:[-5.6,35.95],  pw:/gibraltar/i,         cong:false,  delay:1},
  dover:     {name:'Dover Strait',        short:'Dover',     at:[1.45,51.0],   pw:/dover/i,             cong:false, delay:1, lab:[-11,4,'end']},
  bosporus:  {name:'Turkish Straits',     short:'Bosporus',  at:[29.05,41.12], pw:/bosporus|bosphorus/i,cong:true,  delay:3},
  danish:    {name:'Danish Straits',      short:'Danish',    at:[11.6,55.45],  pw:/oresund|øresund|danish/i, cong:false, delay:1, lab:[9,-7,'start']},
  taiwan:    {name:'Taiwan Strait',       short:'Taiwan',    at:[119.9,24.6],  pw:/taiwan/i,            cong:false,  delay:1},
  sunda:     {name:'Sunda Strait',        short:'Sunda',     at:[105.8,-5.95], pw:/sunda/i,             cong:false,  delay:1},
  lombok:    {name:'Lombok Strait',       short:'Lombok',    at:[115.75,-8.75],pw:/lombok/i,            cong:false,  delay:1},
  cape:      {name:'Cape of Good Hope',   short:'Cape',      at:[20.0,-35.3],  pw:/good hope/i,         cong:false, delay:2},
  horn:      {name:'Cape Horn & Magellan',short:'Horn',      at:[-67.3,-56.4], pw:/magellan|horn/i,     cong:false, delay:2},
};
const GATE_ORDER = ['suez','babm','hormuz','malacca','panama','gibraltar','bosporus','dover','danish','taiwan','sunda','lombok','cape','horn'];

// Vessel classes. Speeds are service speeds; fuelRef is main-engine burn at that speed (t/day).
// Tolls are indicative per laden transit (USD); `banned` = passages the class cannot use laden.
const CLASSES = {
  ulcv:    {name:'ULCV container, 20,000 TEU',   short:'ULCV',        speed:16,  fuelRef:95, charter:60000, payload:160000, tolls:{suez:850000}, banned:['panama']},
  neo:     {name:'Neopanamax container, 14,000 TEU', short:'Neopanamax', speed:16, fuelRef:72, charter:45000, payload:110000, tolls:{suez:600000, panama:900000}, banned:[]},
  vlcc:    {name:'VLCC crude tanker, 300k dwt',  short:'VLCC',        speed:13,  fuelRef:58, charter:45000, payload:290000, tolls:{}, banned:['suez','panama','sunda','bosporus','danish']},
  suezmax: {name:'Suezmax tanker, 155k dwt',     short:'Suezmax',     speed:13,  fuelRef:45, charter:38000, payload:145000, tolls:{suez:320000}, banned:['panama','danish']},
  aframax: {name:'Aframax / LR2 tanker, 110k dwt',short:'Aframax',    speed:13,  fuelRef:38, charter:35000, payload:100000, tolls:{suez:260000, panama:420000}, banned:[]},
  cape:    {name:'Capesize bulk carrier, 180k dwt',short:'Capesize',  speed:12.5,fuelRef:40, charter:25000, payload:175000, tolls:{suez:300000}, banned:['panama','sunda','danish','bosporus']},
  kamsar:  {name:'Kamsarmax bulk carrier, 82k dwt',short:'Kamsarmax', speed:13,  fuelRef:28, charter:15000, payload:78000,  tolls:{suez:200000, panama:260000}, banned:[]},
  lng:     {name:'LNG carrier, 174,000 m³',      short:'LNG carrier', speed:17,  fuelRef:95, charter:70000, payload:75000,  tolls:{suez:420000, panama:500000}, banned:['bosporus']},
};
const fuelAt = (c, v) => c.fuelRef * Math.pow(v / c.speed, 3);
// Fleet segments: charter markets in which ships substitute for each other.
const SEGMENTS = {container:{name:'Container ships'}, tanker:{name:'Crude tankers'}, bulk:{name:'Bulk carriers'}, lng:{name:'LNG carriers'}};
Object.entries({ulcv:['container','container'], neo:['container','container'], vlcc:['tanker','crude'], suezmax:['tanker','crude'], aframax:['tanker','crude'], cape:['bulk','bulk'], kamsar:['bulk','bulk'], lng:['lng','lng']}).forEach(([k, [sg, cg]]) => { CLASSES[k].seg = sg; CLASSES[k].cargo = cg; });
const IDLE_SHARE = 0.1;   // fuel burn while waiting, share of service burn
const Q0 = 2;             // queue days at 100% of capacity (BPR-style, exponent 4)

// Trade lanes (Mt/yr). basis: S = headline sourced, A = model allocation of a sourced total, E = approximate magnitude.
const BBL = 49.8; // Mt/yr per 1 mb/d of crude
const LANES = [
  {id:'c1', g:'Containers', name:'Far East to North Europe', mt:109.8, cls:'ulcv', o:['CNSHA','CNNGB','CNYTN','KRPUS','VNVUT'], d:['NLRTM','BEANR','DEHAM','GBFXT'], basis:'A', note:'60% of 18.3M TEU Far East to Europe (CTS 2024) at 10 t/TEU'},
  {id:'c2', g:'Containers', name:'Far East to Mediterranean', mt:73.2, cls:'ulcv', o:['CNSHA','CNNGB','CNYTN','KRPUS','VNVUT'], d:['GRPIR','ITGOA','ESVLC','TRAMR'], basis:'A', note:'40% of 18.3M TEU Far East to Europe (CTS 2024)'},
  {id:'c3', g:'Containers', name:'North Europe to Far East', mt:54.9, cls:'ulcv', o:['NLRTM','BEANR','DEHAM','GBFXT'], d:['CNSHA','CNNGB','CNYTN','KRPUS'], basis:'A', note:'Backhaul assumed at 50% of headhaul'},
  {id:'c4', g:'Containers', name:'Mediterranean to Far East', mt:36.6, cls:'ulcv', o:['GRPIR','ITGOA','ESVLC','TRAMR'], d:['CNSHA','CNNGB','CNYTN','KRPUS'], basis:'A', note:'Backhaul assumed at 50% of headhaul'},
  {id:'c5', g:'Containers', name:'Far East to N. America West Coast', mt:132.6, cls:'neo', o:['CNSHA','CNNGB','CNYTN','KRPUS','TWKHH','VNVUT'], d:['USLAX','USOAK','USSEA','CAVAN'], basis:'A', note:'55% of 24.1M TEU Far East to North America (CTS 2024)'},
  {id:'c6', g:'Containers', name:'Far East to N. America East & Gulf', mt:108.5, cls:'neo', o:['CNSHA','CNNGB','CNYTN','KRPUS','TWKHH','VNVUT'], d:['USNYC','USSAV','USHOU'], basis:'A', note:'45% of 24.1M TEU Far East to North America (CTS 2024)'},
  {id:'c7', g:'Containers', name:'N. America West Coast to Far East', mt:44.2, cls:'neo', o:['USLAX','USOAK','USSEA','CAVAN'], d:['CNSHA','CNNGB','CNYTN','KRPUS'], basis:'A', note:'Backhaul at one third of headhaul, per UNCTAD transpacific imbalance'},
  {id:'c8', g:'Containers', name:'N. America East & Gulf to Far East', mt:36.2, cls:'neo', o:['USNYC','USSAV','USHOU'], d:['CNSHA','CNNGB','CNYTN','KRPUS'], basis:'A', note:'Backhaul at one third of headhaul'},
  {id:'o1', g:'Crude & products', name:'Gulf crude to China', mt:5.0*BBL, cls:'vlcc', o:['SARTA','IQUQR','KWMEA'], d:['CNNGB','CNTAO','CNDLC'], basis:'A', note:'Share of 20 mb/d Hormuz flow (EIA 2024); 69% of Hormuz crude goes to China, India, Japan, Korea'},
  {id:'o2', g:'Crude & products', name:'Gulf crude to India', mt:2.0*BBL, cls:'vlcc', o:['SARTA','IQUQR','KWMEA'], d:['INSIK'], basis:'A', note:'Allocation of EIA Hormuz total'},
  {id:'o3', g:'Crude & products', name:'Gulf crude to Japan', mt:1.5*BBL, cls:'vlcc', o:['SARTA','KWMEA'], d:['JPYOK'], basis:'A', note:'Allocation of EIA Hormuz total'},
  {id:'o4', g:'Crude & products', name:'Gulf crude to South Korea', mt:1.5*BBL, cls:'vlcc', o:['SARTA','KWMEA'], d:['KRPUS'], basis:'A', note:'Allocation of EIA Hormuz total'},
  {id:'o5', g:'Crude & products', name:'Gulf crude to Southeast Asia', mt:2.4*BBL, cls:'vlcc', o:['SARTA','IQUQR'], d:['SGSIN','THLCH'], basis:'A', note:'Allocation of EIA Hormuz total'},
  {id:'o6', g:'Crude & products', name:'Gulf crude to Europe', mt:0.6*BBL, cls:'suezmax', o:['SARTA','IQUQR'], d:['NLRTM','ITGOA'], basis:'A', note:'Allocation of EIA Hormuz total'},
  {id:'o7', g:'Crude & products', name:'Gulf crude to United States', mt:0.5*BBL, cls:'vlcc', o:['SARTA'], d:['USHOU'], basis:'S', note:'About 0.5 mb/d of US crude imports transit Hormuz (EIA, 2023)'},
  {id:'o8', g:'Crude & products', name:'Gulf refined products', mt:5.5*BBL, cls:'aframax', o:['AEJEA','KWMEA','SARTA'], d:['SGSIN','JPYOK','PKKHI','KEMBA','NLRTM','BDCGP'], basis:'A', note:'Remainder of EIA Hormuz total, split evenly'},
  {id:'o9', g:'Gas', name:'Qatar LNG', mt:77, cls:'lng', o:['QARLF'], d:['JPYOK','KRPUS','CNNGB','INNSA','BEANR','PKKHI','TWKHH'], basis:'E', note:'Qatar exports roughly 77 Mt/yr; destination split even'},
  {id:'o10',g:'Crude & products', name:'US Gulf crude to Europe', mt:1.8*BBL, cls:'aframax', o:['USCRP','USHOU'], d:['NLRTM','ITGOA','ESVLC'], basis:'E', note:'Approximate share of US crude exports'},
  {id:'o11',g:'Crude & products', name:'US Gulf crude to Asia', mt:1.6*BBL, cls:'vlcc', o:['USCRP'], d:['KRPUS','CNNGB','INSIK'], basis:'E', note:'Approximate share of US crude exports'},
  {id:'o12',g:'Crude & products', name:'West Africa crude to China & India', mt:1.5*BBL, cls:'vlcc', o:['NGBON','AOLAD'], d:['CNNGB','INSIK'], basis:'E', note:'Approximate'},
  {id:'o13',g:'Crude & products', name:'West Africa crude to Europe', mt:0.8*BBL, cls:'suezmax', o:['NGBON'], d:['NLRTM','ESVLC'], basis:'E', note:'Approximate'},
  {id:'o14',g:'Crude & products', name:'Brazil crude to China', mt:0.9*BBL, cls:'vlcc', o:['BRSSZ'], d:['CNNGB','CNTAO'], basis:'E', note:'Approximate'},
  {id:'o15',g:'Crude & products', name:'Baltic crude to India', mt:0.9*BBL, cls:'aframax', o:['RUPRI'], d:['INSIK'], basis:'E', note:'Approximate'},
  {id:'o16',g:'Crude & products', name:'Russian Black Sea crude to Mediterranean & Europe', mt:16.7, cls:'suezmax', o:['RUNVS'], d:['ITGOA','GRPIR','NLRTM'], basis:'E', note:'Approximate; Russian barrels from Novorossiysk, incl. the Russian share of CPC (about 7.5 of 70.5 Mt in 2025)'},
  {id:'o22',g:'Crude & products', name:'Kazakh crude to Mediterranean & Europe', mt:63, cls:'suezmax', o:['KZTEN'], d:['ITGOA','GRPIR','NLRTM'], basis:'S', note:'About 63 Mt of Kazakh crude through the CPC pipeline in 2025 (Astana Times), loaded at Novorossiysk; about 1.2 Mt crossed the Caspian to the BTC pipeline instead'},
  {id:'o17',g:'Crude & products', name:'Black Sea crude to India & China', mt:0.8*BBL, cls:'suezmax', o:['RUNVS'], d:['INSIK','CNNGB'], basis:'E', note:'Approximate'},
  {id:'o18',g:'Gas', name:'US LNG to Europe', mt:50, cls:'lng', o:['USSAB'], d:['NLRTM','BEANR','FRLEH'], basis:'E', note:'Approximate'},
  {id:'o19',g:'Gas', name:'US LNG to Asia', mt:25, cls:'lng', o:['USSAB'], d:['JPYOK','KRPUS','CNNGB'], basis:'E', note:'Approximate'},
  {id:'b1', g:'Dry bulk', name:'Australian iron ore to China', mt:750, cls:'cape', o:['AUPHE'], d:['CNTAO','CNTSN','CNNGB','CNDLC'], basis:'E', note:'Approximate'},
  {id:'b2', g:'Dry bulk', name:'Australian iron ore to Japan & Korea', mt:90, cls:'cape', o:['AUPHE'], d:['JPYOK','KRPUS'], basis:'E', note:'Approximate'},
  {id:'b3', g:'Dry bulk', name:'Brazilian iron ore to China', mt:250, cls:'cape', o:['BRTUB'], d:['CNTAO','CNNGB'], basis:'E', note:'Approximate'},
  {id:'b4', g:'Dry bulk', name:'Brazilian iron ore to Europe', mt:30, cls:'cape', o:['BRTUB'], d:['NLRTM'], basis:'E', note:'Approximate'},
  {id:'b5', g:'Dry bulk', name:'Indonesian coal to China', mt:220, cls:'kamsar', o:['IDSRI'], d:['CNYTN','CNNGB','CNTSN'], basis:'E', note:'Approximate'},
  {id:'b6', g:'Dry bulk', name:'Indonesian coal to India', mt:110, cls:'kamsar', o:['IDSRI'], d:['INSIK','INMAA'], basis:'E', note:'Approximate'},
  {id:'b7', g:'Dry bulk', name:'Australian coal to Northeast Asia', mt:160, cls:'kamsar', o:['AUNTL'], d:['JPYOK','KRPUS','TWKHH','CNNGB'], basis:'E', note:'Approximate'},
  {id:'b8', g:'Dry bulk', name:'South African coal to India', mt:50, cls:'kamsar', o:['ZARCB'], d:['INSIK','INMAA'], basis:'E', note:'Approximate'},
  {id:'b9', g:'Dry bulk', name:'Brazilian soybeans to China', mt:75, cls:'kamsar', o:['BRSSZ','BRPNG'], d:['CNTAO','CNTSN','CNYTN'], basis:'E', note:'Approximate'},
  {id:'b10',g:'Dry bulk', name:'US Gulf grain to East Asia', mt:40, cls:'kamsar', o:['USMSY'], d:['CNTAO','JPYOK','KRPUS'], basis:'E', note:'Approximate; Panama-dependent'},
  {id:'b11',g:'Dry bulk', name:'Black Sea grain to Egypt & Red Sea', mt:30, cls:'kamsar', o:['RUNVS','ROCND'], d:['EGPSD','SAJED'], basis:'E', note:'Approximate'},
  {id:'b12',g:'Dry bulk', name:'Argentine grain to Asia', mt:30, cls:'kamsar', o:['ARBUE'], d:['CNYTN','INNSA','VNVUT'], basis:'E', note:'Approximate'},
  {id:'b13',g:'Dry bulk', name:'Chile & Peru copper concentrate to China', mt:15, cls:'kamsar', o:['CLSAI','PECLL'], d:['CNTAO'], basis:'E', note:'Approximate'},
];
LANES.push({id:'o21', g:'Crude & products', name:'Azerbaijani crude via BTC to Mediterranean Europe', mt:0.55 * BBL, cls:'aframax', o:['AZSGC'], d:['ITGOA','GRPIR','ESVLC'], basis:'E', note:'About 0.5 to 0.6 mb/d through the BTC pipeline in 2025 (517,000 b/d in July 2025, report.az), then by tanker from Ceyhan'});
LANES.push({id:'o20', g:'Crude & products', name:'Alaska North Slope crude to US West Coast', mt:0.463 * BBL, cls:'suezmax', o:['USPRB'], d:['USSEA','USOAK','USLAX'], basis:'S', note:'463,000 b/d through the Trans-Alaska Pipeline in 2025 (Alyeska), then by tanker from Valdez'});
const CRUDE_LANES = new Set(['o22','o21','o20','o1','o2','o3','o4','o5','o6','o7','o10','o11','o12','o13','o14','o15','o16','o17']);
LANES.forEach(l => { l.cargo = l.g === 'Containers' ? 'container' : CRUDE_LANES.has(l.id) ? 'crude' : l.g === 'Gas' ? 'lng' : l.g === 'Dry bulk' ? 'bulk' : 'products'; });
for (const id of ['o1','o3','o5']) LANES.find(l => l.id === id).o.push('AERUW'); // UAE crude loads at Ruwais
PORT.KZTEN.noSea = true; // Tengiz is inland: its crude leaves by the CPC pipeline or by rail and Caspian tanker
PORT.AZSGC.noSea = true; // Sangachal sits on the Caspian: Azerbaijani crude reaches open sea only through the BTC pipeline
PORT.USPRB.noSea = true; // Prudhoe Bay has no tanker berth: North Slope crude leaves by pipeline
const ODS = [];
for (const L of LANES) { const pairs = []; for (const o of L.o) for (const d of L.d) if (o !== d) pairs.push([o, d]);
  for (const [o, d] of pairs) ODS.push({lane:L, o, d, cls:L.cls, mt:L.mt / pairs.length}); }

// Bypasses: spare pipeline and rail capacity that lets cargo skip a sea passage. cap = Mt/yr free to divert, tariff = USD/t.
const BYPASSES = [
  {id:'eastwest', name:'Saudi East-West pipeline', short:'East-West pipeline', mode:'pipeline', cargo:'crude', from:['SARTA'], to:['SAYNB'], cap:3.0 * BBL, tariff:11, days:3, originOnly:true, geo:[['SARTA','SAYNB']], note:'5 mb/d nominal and 7 mb/d emergency ceiling; 3 mb/d assumed free to divert'},
  {id:'adcop', name:'Habshan to Fujairah pipeline', short:'Habshan pipeline', mode:'pipeline', cargo:'crude', from:['AERUW'], to:['AEFJR'], cap:0.8 * BBL, tariff:11, days:2, originOnly:true, geo:[['AERUW','AEFJR']], path:[[52.73,24.12],[53.65,23.78],[54.4,23.85],[55.1,24.0],[55.75,24.35],[56.05,24.75],[56.2,25.0],[56.36,25.18]], note:'Runs overland from Habshan, past Al Ain, through the Hajar mountains to Fujairah. 1.8 mb/d capacity, much of it used day to day; 0.8 mb/d assumed spare'},
  {id:'sumed', name:'SUMED pipeline', short:'SUMED', mode:'pipeline', cargo:'crude', from:['EGAIS'], to:['EGSKT'], cap:2.0 * BBL, tariff:10, days:3, geo:[['EGAIS','EGSKT']], note:'2.5 mb/d from the Red Sea to the Mediterranean; 2 mb/d assumed spare'},
  {id:'landbridge', name:'US intermodal land bridge', short:'US land bridge', mode:'rail', cargo:'container', from:['USLAX','USOAK','USSEA'], to:['USNYC','USSAV','USHOU'], cap:15, tariff:90, days:7, destOnly:true, bidir:true, geo:[['USLAX','USNYC'],['USLAX','USSAV'],['USLAX','USHOU']], note:'Estimate: about 1.5M TEU of spare double-stack rail capacity coast to coast'},
  {id:'btc', name:'Baku-Tbilisi-Ceyhan pipeline', short:'BTC pipeline', mode:'pipeline', cargo:'crude', from:['AZSGC'], to:['TRCEY'], cap:1.0 * BBL, tariff:22, days:10, always:true, geo:[['AZSGC','TRCEY']], path:[[49.47,40.18],[44.8,41.6],[42.7,41.1],[41.3,39.9],[39.5,39.75],[37.0,39.75],[35.5,38.7],[36.9,37.6],[35.9,36.86]], note:'1,768 km from Sangachal near Baku through Tbilisi to Ceyhan on the Turkish Mediterranean. Built for 1.2 mb/d; about 1 mb/d usable with roughly 0.6 mb/d flowing. The main outlet for Azerbaijani crude, also fed by Kazakh crude shipped across the Caspian, and a way around the Bosporus, so it stays on even with bypasses switched off. Tariff and transit time approximate'},
  {id:'cpc', name:'Caspian Pipeline Consortium (CPC) pipeline', short:'CPC pipeline', mode:'pipeline', cargo:'crude', from:['KZTEN'], to:['RUNVS'], cap:1.5 * BBL, tariff:38, days:12, originOnly:true, always:true, geo:[['KZTEN','RUNVS']], path:[[53.38,46.15],[53.75,46.6],[53.3,47.15],[51.9,47.15],[50.3,47.35],[48.9,47.1],[47.8,46.6],[46.5,46.1],[45.0,45.8],[42.6,45.4],[40.5,45.4],[38.6,44.95],[37.85,44.78],[37.78,44.74]], note:'1,511 km from Tengiz in Kazakhstan to Novorossiysk on the Black Sea. Carried 70.5 Mt in 2025, 63 Mt of it Kazakh. The main outlet for Kazakh crude, so it stays on even with bypasses switched off; its tankers then pass the Bosporus. Tariff and transit time approximate'},
  {id:'caspian', feeds:'btc', name:'Caspian route (Aktau tankers to Baku)', short:'Caspian tankers', mode:'rail and Caspian tanker', cargo:'crude', from:['KZTEN'], to:['AZSGC'], cap:7, tariff:75, days:5, originOnly:true, geo:[['KZTEN','AZSGC']], path:[[53.38,46.15],[53.4,45.3],[52.3,44.4],[51.25,43.68],[51.17,43.65],[50.9,42.6],[50.65,41.2],[50.55,40.55],[50.1,40.15],[49.47,40.18]], note:'Kazakh crude moved to Aktau and shipped by small Caspian tankers to Sangachal, where it joins the BTC pipeline. 1.2 Mt in 2025; Kazakhstan aims for 7 Mt a year, used here as the ceiling. Ocean tankers cannot enter the Caspian, so this is its own link rather than part of the sea network. Tariff and transit time approximate'},
  {id:'taps', name:'Trans-Alaska Pipeline', short:'Trans-Alaska Pipeline', mode:'pipeline', cargo:'crude', from:['USPRB'], to:['USVDZ'], cap:1.0 * BBL, tariff:40, days:9, originOnly:true, always:true, geo:[['USPRB','USVDZ']], note:'800 miles, Prudhoe Bay to Valdez. Carried 463,000 b/d in 2025 against a 2.1 mb/d peak in 1988; about 1 mb/d assumed usable today. The only outlet for North Slope crude, so it stays on even with bypasses switched off. Tariff and transit time approximate'},
  {id:'cnrail', name:'China Europe rail', short:'China Europe rail', mode:'rail', cargo:'container', from:['CNSHA','CNNGB','CNYTN','CNTAO','CNTSN'], to:['DEHAM','NLRTM','BEANR','PLGDN'], cap:5, tariff:200, days:18, originOnly:true, destOnly:true, bidir:true, geo:[['CNTSN','PLGDN'],['PLGDN','DEHAM']], note:'About 2.1M TEU in 2024 (1.23M TEU Jan to Jul); 0.5M TEU assumed spare'},
];
BYPASSES.forEach((b, i) => b.idx = i); const BP = Object.fromEntries(BYPASSES.map(b => [b.id, b])); const NB = BYPASSES.length;

// Comtrade partner (M49) -> nearest modelled port; land blocs excluded from seaborne exposure.
const PARTNER_PORT = {156:'CNSHA',344:'HKHKG',490:'TWKHH',410:'KRPUS',392:'JPYOK',702:'SGSIN',458:'MYPKG',764:'THLCH',704:'VNVUT',608:'PHMNL',360:'IDTPP',116:'THLCH',104:'BDCGP',
 699:'INNSA',144:'LKCMB',50:'BDCGP',586:'PKKHI',784:'AEJEA',682:'SARTA',634:'QARLF',414:'KWMEA',368:'IQUQR',512:'OMSLL',48:'SARTA',376:'EGPSD',400:'SAJED',818:'EGPSD',262:'DJJIB',
 404:'KEMBA',834:'KEMBA',710:'ZADUR',508:'ZADUR',566:'NGLOS',288:'NGLOS',384:'NGLOS',24:'AOLAD',504:'MATNG',12:'ESVLC',788:'ITGOA',434:'GRPIR',
 528:'NLRTM',56:'BEANR',276:'DEHAM',826:'GBFXT',372:'GBFXT',251:'FRLEH',724:'ESVLC',620:'ESALG',381:'ITGOA',300:'GRPIR',792:'TRAMR',642:'ROCND',100:'ROCND',804:'ROCND',
 643:'RUNVS',398:'RUNVS',616:'PLGDN',208:'DEHAM',752:'PLGDN',246:'RUPRI',579:'NLRTM',757:'NLRTM',40:'DEHAM',203:'DEHAM',348:'DEHAM',
 842:'USLAX',124:'CAVAN',484:'MXZLO',591:'PAONX',170:'COCTG',862:'COCTG',218:'PECLL',604:'PECLL',152:'CLSAI',76:'BRSSZ',32:'ARBUE',858:'ARBUE',
 36:'AUSYD',554:'NZAKL'};
const BLOCS = [[842,124,484],[528,56,276,826,372,251,724,620,381,300,642,100,616,208,752,246,579,757,40,203,348,705,191,703,442,440,428,233,196,470,804,792],[156,344,446],[76,32,858,600,68,152],[710,72,516,426,748,508]];
const blocOf = m => BLOCS.findIndex(b => b.includes(+m));

/* =========================================================================
   STATE
   ========================================================================= */
const S = {
  bunker: 600, co2f: 3.114, arctic: false, congestion: true, headroom: 30, panamaHeadroom: 10,
  fleet: true, bypass: true, bpScale: 100, slack: {container:15, tanker:12, bulk:10, lng:20}, load: {container:100, tanker:100, bulk:100, lng:100},
  depth: {container:40, tanker:20, bulk:30, lng:50}, capAdd: {}, gateAdd: {}, drought: {},
  gates: Object.fromEntries(GATE_ORDER.map(g => [g, {status:'open', delay:GATES[g].delay, surcharge:0}])),
  route: {o:'CNSHA', d:'NLRTM', cls:'ulcv', speed:16, objective:'cost', via:'auto'},
  pacific: false, tab:'voyage', expo:{cc:'DE', mode:'model'},
};
// Share of each ship's capacity that is filled. Every per-tonne figure, voyage count and ship count uses the effective payload.
for (const k in CLASSES) CLASSES[k].payloadFull = CLASSES[k].payload;
function applyLoad() { for (const k in CLASSES) { const c = CLASSES[k], l = S.load && S.load[c.seg]; c.payload = c.payloadFull * Math.max(10, Math.min(100, l || 100)) / 100; } }
applyLoad();
function scenarioKey() { return GATE_ORDER.map(g => { const s = S.gates[g]; return s.status[0] + (s.status === 'delayed' ? s.delay : '') + (s.surcharge ? '$' + s.surcharge : ''); }).join('|') + `|${S.bunker}|${S.arctic}|${S.congestion}|${S.headroom}|${S.panamaHeadroom}|${S.fleet}|${S.bypass}|${S.bpScale}|${JSON.stringify(S.slack)}|${JSON.stringify(S.load)}|${JSON.stringify(S.depth)}|${JSON.stringify(S.capAdd || {})}`; }
const OPEN_SCEN = {gates: Object.fromEntries(GATE_ORDER.map(g => [g, {status:'open', delay:0, surcharge:0}]))};
const curScen = () => ({gates: S.gates});

/* =========================================================================
   ROUTING ENGINE
   ========================================================================= */
class Heap { constructor(n){ this.k = new Float64Array(n); this.v = new Int32Array(n); this.n = 0; }
  push(v, k){ let i = this.n++; const K = this.k, V = this.v; while (i > 0) { const p = (i - 1) >> 1; if (K[p] <= k) break; K[i] = K[p]; V[i] = V[p]; i = p; } K[i] = k; V[i] = v; }
  pop(){ const K = this.k, V = this.v; const top = V[0]; this.topK = K[0]; const k = K[--this.n], v = V[this.n]; let i = 0;
    for (;;) { let c = 2 * i + 1; if (c >= this.n) break; if (c + 1 < this.n && K[c + 1] < K[c]) c++; if (K[c] >= k) break; K[i] = K[c]; V[i] = V[c]; i = c; }
    K[i] = k; V[i] = v; return top; } }
const HEAP = new Heap(2 * NE + NN + 16);

// Build the cost model for one vessel class under a scenario and gate delay vector (days).
// `mult` scales the charter rate (fleet tightness in that ship segment).
function costModel(clsId, scen, gateDelay, objective = 'cost', speed = null, mult = 1) {
  const c = CLASSES[clsId]; const v = speed || c.speed; const charter = c.charter * mult;
  const inv = objective === 'delivered' ? (S.route.invPerTDay || 0) * c.payload : 0;   // cargo carrying cost per ship-day
  const fuelDay = fuelAt(c, v), dayCost = charter + fuelDay * S.bunker + inv, idleCost = charter + IDLE_SHARE * c.fuelRef * S.bunker + inv;
  const perNm = objective === 'distance' ? 1 : objective === 'time' ? 1 / (24 * v) : dayCost / (24 * v);
  const gateW = new Float64Array(NG), blocked = new Uint8Array(NG), extraDays = new Float64Array(NG), fixed = new Float64Array(NG);
  for (let i = 0; i < NG; i++) {
    const id = GATE_IDS[i], st = scen.gates[id];
    if (!st) { blocked[i] = 1; continue; }
    if (st.status === 'closed' || c.banned.includes(id)) { blocked[i] = 1; continue; }
    const d = gateDelay ? gateDelay[i] : 0; extraDays[i] = d;
    fixed[i] = (c.tolls[id] || 0) + (st.surcharge || 0);
    gateW[i] = objective === 'distance' ? 0.01 : objective === 'time' ? d : fixed[i] + d * idleCost;
  }
  return {clsId, c, v, charter, mult, objective, fuelDay, dayCost, idleCost, perNm, gateW, blocked, extraDays, fixed};
}
const GBUF = {dist:new Float64Array(NN), prevE:new Int32Array(NN), done:new Uint8Array(NN)};
function dijkstra(src, M, targets, buf) {
  const dist = buf ? buf.dist.fill(Infinity) : new Float64Array(NN).fill(Infinity), prevE = buf ? buf.prevE.fill(-1) : new Int32Array(NN).fill(-1), done = buf ? buf.done.fill(0) : new Uint8Array(NN);
  dist[src] = 0; HEAP.n = 0; HEAP.push(src, 0);
  let remaining = targets ? targets.size : -1;
  while (HEAP.n) {
    const u = HEAP.pop(), du = HEAP.topK; if (done[u]) continue; done[u] = 1;
    if (targets && targets.has(u) && --remaining <= 0) break;
    for (let j = off[u], J = off[u + 1]; j < J; j++) {
      const e = adjE[j];
      if ((eF[e] & 1) && !S.arctic) continue;
      const g = eG[e]; let w = eL[e] * M.perNm;
      if (g >= 0) { if (M.blocked[g]) continue; w += M.gateW[g]; }
      const v = eA[e] === u ? eB[e] : eA[e], nd = du + w;
      if (nd < dist[v]) { dist[v] = nd; prevE[v] = e; HEAP.push(v, nd); }
    }
  }
  return {dist, prevE, src};
}
function pathTo(R, t) {
  if (!isFinite(R.dist[t])) return null;
  const es = []; let x = t; while (x !== R.src) { const e = R.prevE[x]; es.push(e); x = eA[e] === x ? eB[e] : eA[e]; }
  return es.reverse();
}
function pathInfo(path) { let nm = 0; const gates = []; for (const e of path) { nm += eL[e]; if (eG[e] >= 0) gates.push(GATE_IDS[eG[e]]); } return {nm, gates}; }
function voyage(path, o, d, M) {
  const {nm: seaNm, gates} = pathInfo(path);
  const nm = seaNm + PORT[o].snapNm + PORT[d].snapNm;
  const seaDays = nm / (24 * M.v);
  let delayDays = 0, tolls = 0, sur = 0;
  for (const g of gates) { const i = GI[g]; delayDays += M.extraDays[i]; tolls += (M.c.tolls[g] || 0); sur += M.fixed[i] - (M.c.tolls[g] || 0); }
  const fuelT = seaDays * M.fuelDay + delayDays * IDLE_SHARE * M.c.fuelRef;
  const fuelCost = fuelT * S.bunker, charterCost = (seaDays + delayDays) * M.charter;
  const total = fuelCost + charterCost + tolls + sur;
  return {nm, seaDays, delayDays, days: seaDays + delayDays, shipDays: seaDays + delayDays, fuelT, fuelCost, charterCost, tolls, sur, bpCost: 0, total, co2: fuelT * S.co2f, gates, perT: total / M.c.payload, bypass: null};
}
// A route is a sequence of steps: sea legs (each with its own ship class) and pipeline or rail legs.
// Costs are expressed per shipment of the first ship's payload, so legs on smaller ships count several trips.
function voyageRoute(route, models, cls0) {
  const P0 = CLASSES[cls0].payload;
  const m = {nm:0, seaDays:0, delayDays:0, fuelT:0, fuelCost:0, charterCost:0, tolls:0, sur:0, co2:0, gates:[], bpCost:0, bpDays:0, shipDays:0, legs:[]};
  for (const st of route.steps) {
    if (st.type === 'sea') { const M = models[st.cls]; const v = voyage(st.path, st.o, st.d, M); const f = P0 / M.c.payload;
      m.nm += v.nm; m.seaDays += v.seaDays; m.delayDays += v.delayDays; m.shipDays += v.shipDays * f;
      for (const k of ['fuelT', 'fuelCost', 'charterCost', 'tolls', 'sur', 'co2']) m[k] += v[k] * f;
      m.gates.push(...v.gates); m.legs.push({type:'sea', o:st.o, d:st.d, cls:st.cls, nm:v.nm, days:v.days, cost:v.total * f, trips:f, gates:v.gates}); }
    else { const b = BP[st.bp]; m.bpCost += b.tariff * P0; m.bpDays += b.days; m.legs.push({type:'bp', bp:st.bp, o:st.e, d:st.x, days:b.days, cost:b.tariff * P0}); }
  }
  m.days = m.seaDays + m.delayDays + m.bpDays; m.total = m.fuelCost + m.charterCost + m.tolls + m.sur + m.bpCost; m.perT = m.total / P0;
  m.bypasses = route.bps; m.bypass = route.bps[0] || null; m.multi = route.steps.length > 1;
  return m;
}
const routeKey = (r, m) => r.steps.map(s => s.type === 'sea' ? s.cls : s.bp).join('/') + '|' + m.gates.join('>') + '#' + Math.round(m.nm);

/* ---------- Bypasses: pipelines and rail that let cargo skip a sea passage ---------- */
const BP_PENALTY = 120; // USD/t scarcity premium at 100% of bypass capacity (route choice only)
function bpDirs(b) { const d = [{ents:b.from, exs:b.to, eo:!!b.originOnly, xd:!!b.destOnly}]; if (b.bidir) d.push({ents:b.to, exs:b.from, eo:!!b.destOnly, xd:!!b.originOnly}); return d; }
const bpCap = b => (b.cap + ((S.capAdd && S.capAdd[b.id]) || 0)) * S.bpScale / 100;
const bpOn = b => S.bypass || !!b.always;
function bpUnit(b, load) { return b.tariff + BP_PENALTY * Math.pow(Math.max(0, load) / Math.max(bpCap(b), 1e-6), 6); }
const isPureBp = (b, o, d) => bpDirs(b).some(dir => dir.ents.includes(o) && dir.exs.includes(d));
const BP_ENTRY_NODES = new Set(BYPASSES.flatMap(b => [...b.from, ...b.to]).map(id => PORT[id].node));
// Ships that can take over cargo at a transfer point (same cargo family, so the same charter market).
const FAMILY = {crude:['vlcc', 'suezmax', 'aframax'], container:['ulcv', 'neo']};
// Best multimodal route for one OD: sea only, or up to two pipeline / rail legs joined by sea legs.
// ctx = {models, R (Dijkstra from origin on od.cls), getX(port, cls), seaCache}. `only` forces one named line into the route.
function bestForOD(od, ctx, bpLoad, block, only = null) {
  const M0 = ctx.models[od.cls], obj = M0.objective, dn = PORT[od.d].node;
  const per = (M, v) => obj === 'cost' || obj === 'delivered' ? v / M.c.payload : v;
  const oSea = !PORT[od.o].noSea, dSea = !PORT[od.d].noSea;
  let best = {cost: Infinity, plan: null};
  const consider = (cost, plan) => { if (cost < best.cost - 1e-9) best = {cost, plan}; };
  if (!only && oSea && dSea) { const v = per(M0, ctx.R.dist[dn]); if (isFinite(v)) consider(v, [{t:'sea0', to:od.d}]); }
  const useBp = !!only || obj !== 'distance';
  if (useBp) {
    const fam = (FAMILY[od.lane.cargo] || [od.cls]).filter(k => ctx.models[k]);
    const elig = BYPASSES.filter(b => b.id === only || (bpOn(b) && b.cargo === od.lane.cargo && !(block && block.has('bp:' + b.id)) && !(bpLoad && !b.always && bpLoad[b.idx] >= bpCap(b) * 1.5)));   // an always-on line is some cargo's only outlet, so it is never dropped mid-solve
    const bpT = b => obj === 'time' ? b.days : obj === 'distance' ? 0 : (b.id === only ? b.tariff : bpUnit(b, bpLoad ? bpLoad[b.idx] : 0)) + (obj === 'delivered' ? b.days * (S.route.invPerTDay || 0) : 0);
    const famKey = fam.join(',');
    const pref = ctx.prefer && fam.includes(ctx.prefer) ? ctx.prefer : null;   // voyage planner: stay on the chosen ship where it can sail
    const seaFrom = (port, toNode) => { if (PORT[port].noSea) return {v: Infinity}; const key = famKey + (pref || '') + port + '>' + toNode; let r = ctx.seaCache.get(key); if (r) return r;
      r = {v: Infinity, k: null};
      if (pref) { const v = per(ctx.models[pref], ctx.getX(port, pref).dist[toNode]); if (isFinite(v)) r = {v, k: pref}; }
      if (!r.k) for (const k of fam) { const v = per(ctx.models[k], ctx.getX(port, k).dist[toNode]); if (v < r.v) r = {v, k}; }
      ctx.seaCache.set(key, r); return r; };
    const seaO = node => oSea ? per(M0, ctx.R.dist[node]) : Infinity;
    for (const b1 of elig) for (const d1 of bpDirs(b1)) for (const e1 of d1.ents) {
      if (d1.eo && e1 !== od.o) continue;
      const c1 = e1 === od.o ? 0 : PORT[e1].noSea ? Infinity : seaO(PORT[e1].node);   // a terminal with no berth is reached only overland if (!isFinite(c1)) continue;
      for (const x1 of d1.exs) {
        if ((d1.xd && x1 !== od.d) || x1 === e1) continue;
        const base1 = c1 + bpT(b1);
        if (!only || b1.id === only) { const end = x1 === od.d ? {v:0} : dSea ? seaFrom(x1, dn) : {v:Infinity};
          if (isFinite(end.v)) consider(base1 + end.v, [{t:'sea0', to:e1}, {t:'bp', b:b1, e:e1, x:x1}, {t:'sea', from:x1, to:od.d, k:end.k}]); }
        if (d1.xd || x1 === od.d) continue;
        for (const b2 of elig) { if (b2 === b1 || (only && b1.id !== only && b2.id !== only)) continue;
          for (const d2 of bpDirs(b2)) { if (d2.eo) continue;
            for (const e2 of d2.ents) { const mid = e2 === x1 ? {v:0} : PORT[e2].noSea ? {v:Infinity} : seaFrom(x1, PORT[e2].node); if (!isFinite(mid.v)) continue;
              for (const x2 of d2.exs) { if ((d2.xd && x2 !== od.d) || x2 === e2) continue;
                const end = x2 === od.d ? {v:0} : dSea ? seaFrom(x2, dn) : {v:Infinity}; if (!isFinite(end.v)) continue;
                consider(base1 + mid.v + bpT(b2) + end.v, [{t:'sea0', to:e1}, {t:'bp', b:b1, e:e1, x:x1}, {t:'sea', from:x1, to:e2, k:mid.k}, {t:'bp', b:b2, e:e2, x:x2}, {t:'sea', from:x2, to:od.d, k:end.k}]); } } } }
      }
    }
  }
  if (!best.plan) return null;
  const steps = [], bps = [];
  for (const p of best.plan) {
    if (p.t === 'sea0') { if (p.to !== od.o) steps.push({type:'sea', o:od.o, d:p.to, cls:od.cls, path:pathTo(ctx.R, PORT[p.to].node)}); }
    else if (p.t === 'bp') { steps.push({type:'bp', bp:p.b.id, e:p.e, x:p.x}); bps.push(p.b.id); }
    else if (p.from !== p.to && p.k) steps.push({type:'sea', o:p.from, d:p.to, cls:p.k, path:pathTo(ctx.getX(p.from, p.k), PORT[p.to].node)});
  }
  return {steps, bps, legs: steps.filter(s => s.type === 'sea')};
}

/* ---------- Fleet: charter rates respond to how many ships the network needs ---------- */
const SEG_IDS = Object.keys(SEGMENTS);
const zeroSeg = () => Object.fromEntries(SEG_IDS.map(s => [s, 0]));
const oneSeg = () => Object.fromEntries(SEG_IDS.map(s => [s, 1]));
const FLEET_BETA = 0.8, FLEET_UMAX = 0.98, FLEET_MCAP = 3;
// Share of each charter market's ship demand that sits on the modeled lanes. The rest of the market (other trades, ships that
// can speed up or delay scrapping) shares the spare ships, so a shock to the modeled lanes is diluted.
const mktShare = s => Math.max(0.05, Math.min(1, ((S.depth && S.depth[s]) || 100) / 100));
const fleetAvail = (s, B) => B * (1 + S.slack[s] / 100 / mktShare(s));   // ships the modeled lanes can use before charter rates hit the cap
function fleetMult(sd, base) {
  const out = oneSeg(); if (!base) return out;
  for (const s of SEG_IDS) { const B = base[s]; if (!B) continue; const sl = Math.max(S.slack[s], 0.5) / 100, c = mktShare(s);
    const u = (sd[s] + B * (1 / c - 1)) / (B / c * (1 + sl)), u0 = 1 / (1 + sl);
    if (u > u0) out[s] = Math.min(FLEET_MCAP, Math.pow((1 - u0) / Math.max(1 - u, 1 - FLEET_UMAX), FLEET_BETA)); }
  return out;
}

/* ---------- Network assignment (multi-commodity, MSA with congestion, fleet and bypass feedback) ---------- */
const GROUPS = (() => { const m = new Map(); ODS.forEach((od, i) => { const k = od.o + '|' + od.cls; if (!m.has(k)) m.set(k, {o:od.o, cls:od.cls, ods:[]}); m.get(k).ods.push(i); }); return [...m.values()]; })();
function userDelayVec(scen) { const v = new Float64Array(NG); for (const g of GATE_ORDER) { const s = scen.gates[g]; if (s && s.status === 'delayed') v[GI[g]] = +s.delay || 0; } return v; }
function capacityVec(baseX) {
  const cap = new Float64Array(NG).fill(Infinity);
  for (const g of GATE_ORDER) { if (!GATES[g].cong) continue; const i = GI[g]; const h = ((g === 'panama' ? S.panamaHeadroom : S.headroom) + ((S.gateAdd && S.gateAdd[g]) || 0)) / 100;
    cap[i] = Math.max(baseX[i], 1) * (1 + h); }
  return cap;
}
function assign(scen, {congestion = false, cap = null, fleetBase = null, iters = 10} = {}) {
  const ud = userDelayVec(scen);
  const useFleet = S.fleet && !!fleetBase;
  const K = ((congestion && cap) || useFleet || S.bypass) ? iters : 1;
  let x = new Float64Array(NG), z = new Float64Array(NB), sd = zeroSeg();
  const routes = ODS.map(() => new Map());
  const delayOf = xv => { const dv = Float64Array.from(ud); if (congestion && cap) for (let i = 0; i < NG; i++) if (isFinite(cap[i])) dv[i] += Q0 * Math.pow(xv[i] / cap[i], 4); return dv; };
  const modelsFor = (dv, mult) => { const ms = {}; for (const c in CLASSES) ms[c] = costModel(c, scen, dv, 'cost', null, mult[CLASSES[c].seg]); return ms; };
  for (let k = 1; k <= K; k++) {
    const dv = delayOf(x), mult = useFleet ? fleetMult(sd, fleetBase) : oneSeg();
    const models = modelsFor(dv, mult);
    const y = new Float64Array(NG), yz = new Float64Array(NB), ysd = zeroSeg();
    const xCache = {}, iterSea = new Map();
    const iterGetX = (p, k) => { const kk = k + '|' + p; return xCache[kk] || (xCache[kk] = dijkstra(PORT[p].node, models[k], null)); };
    for (const grp of GROUPS) {
      const M = models[grp.cls];
      const tg = new Set(grp.ods.map(i => PORT[ODS[i].d].node)); for (const n of BP_ENTRY_NODES) tg.add(n);
      const ctx = {models, R: dijkstra(PORT[grp.o].node, M, tg, GBUF), getX: iterGetX, seaCache: iterSea};
      for (const i of grp.ods) {
        const od = ODS[i]; const r = bestForOD(od, ctx, z, null);
        let key = 'none';
        if (r) { const m = voyageRoute(r, models, od.cls); key = routeKey(r, m); r.m = m;
          const voy = od.mt * 1e6 / CLASSES[od.cls].payload, trans = voy * 2 / 365;
          for (const g of m.gates) y[GI[g]] += trans;
          for (const id of r.bps) yz[BP[id].idx] += od.mt;
          ysd[CLASSES[od.cls].seg] += voy * 2 * m.shipDays / 365; }
        const mm = routes[i]; for (const rr of mm.values()) rr.w *= (1 - 1 / k);
        if (!mm.has(key)) mm.set(key, {w:0, route:r}); mm.get(key).w += 1 / k;
      }
    }
    if (k === 1) { x = y; z = yz; sd = ysd; }
    else { for (let i = 0; i < NG; i++) x[i] += (y[i] - x[i]) / k; for (let i = 0; i < NB; i++) z[i] += (yz[i] - z[i]) / k; for (const s of SEG_IDS) sd[s] += (ysd[s] - sd[s]) / k; }
  }
  const delay = delayOf(x), mult = useFleet ? fleetMult(sd, fleetBase) : oneSeg();
  const models = modelsFor(delay, mult);
  // Hard capacity on bypasses: scale back an over-full bypass and send the excess to each flow's next best option.
  for (let pass = 0; pass < 3; pass++) {
    const load = new Float64Array(NB); ODS.forEach((od, i) => { for (const r of routes[i].values()) if (r.route) for (const id of r.route.bps) load[BP[id].idx] += r.w * od.mt; });
    let changed = false;
    for (const b of BYPASSES) { const cb = bpCap(b); if (load[b.idx] <= cb * 1.001) continue; const f = cb / load[b.idx]; changed = true;
      ODS.forEach((od, i) => { const mm = routes[i];
        for (const r of [...mm.values()]) { if (!r.route || !r.route.bps.includes(b.id)) continue; const moved = r.w * (1 - f); r.w *= f;
          const M = models[od.cls], tg = new Set([PORT[od.d].node, ...BP_ENTRY_NODES]), xc = {};
          const ctx = {models, R: dijkstra(PORT[od.o].node, M, tg), getX: (p, k) => xc[k + p] || (xc[k + p] = dijkstra(PORT[p].node, models[k], null)), seaCache: new Map()};
          const full = new Set(BYPASSES.filter(bb => load[bb.idx] >= bpCap(bb) * 0.999).map(bb => 'bp:' + bb.id)); full.add('bp:' + b.id);
          const fb = bestForOD(od, ctx, null, full);
          const k2 = fb ? routeKey(fb, voyageRoute(fb, models, od.cls)) : 'none';
          if (!mm.has(k2)) mm.set(k2, {w:0, route:fb}); mm.get(k2).w += moved; } });
      load[b.idx] = cb; }
    if (!changed) break;
  }
  const edgeVol = new Float64Array(NE), gateMt = new Float64Array(NG), bpMt = new Float64Array(NB), ships = zeroSeg(), segMt = zeroSeg();
  const res = ODS.map((od, i) => {
    const rs = []; let stranded = 0;
    for (const r of routes[i].values()) { if (r.w < 1e-4) continue; if (!r.route) { stranded += r.w; continue; }
      const m = voyageRoute(r.route, models, od.cls); rs.push({w:r.w, route:r.route, m});
      for (const l of r.route.legs) for (const e of l.path) edgeVol[e] += r.w * od.mt;
      for (const g of m.gates) gateMt[GI[g]] += r.w * od.mt;
      for (const id of r.route.bps) bpMt[BP[id].idx] += r.w * od.mt;
      const seg = CLASSES[od.cls].seg; ships[seg] += r.w * (od.mt * 1e6 / CLASSES[od.cls].payload) * 2 * m.shipDays / 365; segMt[seg] += r.w * od.mt; }
    return {rs, stranded};
  });
  // Fleet shortfall: cargo the segment's fleet cannot lift when demand exceeds fleet size.
  const shortfall = zeroSeg();
  if (useFleet) for (const s of SEG_IDS) { const F = fleetAvail(s, fleetBase[s]); if (ships[s] > F && ships[s] > 0) shortfall[s] = segMt[s] * (1 - F / ships[s]); }
  return {res, x, delay, edgeVol, gateMt, bpMt, models, ships, segMt, mult, shortfall};
}
function summarize(A, B) { // A: baseline, B: scenario. Totals over routable OD pairs + stranded volume.
  const T = {tmA:0, tmB:0, vdA:0, vdB:0, costA:0, costB:0, co2A:0, co2B:0, stranded:0, mt:0, rerouted:0, short:0};
  const agg = (r) => { let nm = 0, days = 0, sdays = 0, total = 0, co2 = 0, w = 0; for (const x of r.rs) { nm += x.w * x.m.nm; days += x.w * x.m.days; sdays += x.w * x.m.shipDays; total += x.w * x.m.total; co2 += x.w * x.m.co2; w += x.w; } return w ? {nm:nm / w, days:days / w, shipDays:sdays / w, total:total / w, co2:co2 / w, w} : null; };
  const sig = r => r.rs.map(x => x.m.gates.join('>') + '+' + x.m.bypasses.join('+')).sort().join('|');
  const perOD = ODS.map((od, i) => {
    const a = agg(A.res[i]), b = agg(B.res[i]); const voy = od.mt * 1e6 / CLASSES[od.cls].payload;
    T.mt += od.mt; const strandedW = B.res[i].stranded; T.stranded += strandedW * od.mt; if (a && strandedW) T.strandFreight = (T.strandFreight || 0) + strandedW * voy * 2 * a.total;
    if (a && b) { const f = b.w;
      T.tmA += f * od.mt * 1e6 * a.nm; T.tmB += f * od.mt * 1e6 * b.nm;
      T.vdA += f * voy * 2 * a.shipDays; T.vdB += f * voy * 2 * b.shipDays;
      T.costA += f * voy * 2 * a.total; T.costB += f * voy * 2 * b.total;
      T.co2A += f * voy * 2 * a.co2; T.co2B += f * voy * 2 * b.co2;
      if (sig(A.res[i]) !== sig(B.res[i])) T.rerouted += od.mt * f;
    }
    return {od, a, b, strandedW, voy};
  });
  for (const s of SEG_IDS) T.short += B.shortfall[s] || 0;
  return {T, perOD};
}


function bestRoute(o, d, cls, scen, delay, objective, speed, block = new Set(), mult = 1, bpLoad = null, only = null) {
  const fam = [...new Set([cls, ...(FAMILY[CLASSES[cls].cargo] || [])])];
  const mk = (k, obj) => { const M = costModel(k, scen, delay, obj, k === cls ? speed : null, mult); for (const g of block) if (GI[g] !== undefined) M.blocked[GI[g]] = 1; return M; };
  const models = {}; for (const k of fam) models[k] = mk(k, objective);
  const od = {o, d, cls, lane: {cargo: CLASSES[cls].cargo}};
  const tg = new Set([PORT[d].node, ...BP_ENTRY_NODES]), xc = {};
  const ctx = {models, R: dijkstra(PORT[o].node, models[cls], tg), getX: (p, k) => xc[k + p] || (xc[k + p] = dijkstra(PORT[p].node, models[k], null)), seaCache: new Map(), prefer: cls};
  const r = o === d ? null : bestForOD(od, ctx, bpLoad, block, only);
  if (!r) return {route:null, M:models[cls]};
  let mc = models; if (objective !== 'cost') { mc = {}; for (const k of fam) mc[k] = mk(k, 'cost'); }
  const m = voyageRoute(r, mc, cls); return {route:r, m, M:mc[cls], key:routeKey(r, m)};
}
// Sea legs for sea-air: ship from Shanghai (or Rotterdam on the way back) to an air hub port, then fly on.
const SEAAIR_LEGS = {out:{from:'CNSHA', cls:'ulcv'}, back:{from:'NLRTM', cls:'ulcv'}}, SEAAIR_HUBS = ['AEJEA', 'LKCMB', 'SGSIN'];
function hubLegs(scen, delay, mult, bpMt) {
  const out = {};
  for (const [dir, L] of Object.entries(SEAAIR_LEGS)) { out[dir] = {}; const pay = CLASSES[L.cls].payload, m = mult[CLASSES[L.cls].seg] || 1;
    for (const h of SEAAIR_HUBS) { const r = bestRoute(L.from, h, L.cls, scen, delay, 'cost', null, new Set(), m, bpMt);
      out[dir][h] = r.route ? {perT:r.m.total / pay, days:r.m.days} : null; } }
  return out;
}
/* =========================================================================
   ENGINE SERVICE (network solves, run in the worker; the page falls back to it if workers are unavailable)
   ========================================================================= */
const ECACHE = {baseKey:null, CAP:null, BASE:null, net:new Map()};
const baseSig = () => `${S.bunker}|${S.arctic}|${S.headroom}|${S.panamaHeadroom}|${S.congestion}|${S.bypass}|${S.bpScale}|${JSON.stringify(S.load)}|${JSON.stringify(S.gateAdd || {})}`;
function engineEnsureBase() {
  const bk = baseSig(); if (bk === ECACHE.baseKey) return;
  const raw = assign(OPEN_SCEN, {iters:4});
  ECACHE.CAP = capacityVec(raw.x);
  ECACHE.BASE = S.congestion ? assign(OPEN_SCEN, {congestion:true, cap:ECACHE.CAP}) : raw;
  ECACHE.BASE.hubs = hubLegs(OPEN_SCEN, ECACHE.BASE.delay, ECACHE.BASE.mult, ECACHE.BASE.bpMt);
  ECACHE.baseKey = bk; ECACHE.net.clear();
}
function engineScenario() {
  const k = scenarioKey(); let n = ECACHE.net.get(k);
  if (n) { ECACHE.net.delete(k); ECACHE.net.set(k, n); return n; }
  n = assign({gates:S.gates}, {congestion:S.congestion, cap:ECACHE.CAP, fleetBase:ECACHE.BASE.ships});
  n.hubs = hubLegs({gates:S.gates}, n.delay, n.mult, n.bpMt);
  ECACHE.net.set(k, n); if (ECACHE.net.size > 24) ECACHE.net.delete(ECACHE.net.keys().next().value);
  return n;
}
function packAssign(A) {
  return {res: A.res.map(r => ({rs: r.rs.map(x => ({w:x.w, m:x.m})), stranded:r.stranded})), x:A.x, delay:A.delay, edgeVol:A.edgeVol, gateMt:A.gateMt, bpMt:A.bpMt,
    ships:A.ships, segMt:A.segMt, mult:A.mult, shortfall:A.shortfall, hubs:A.hubs};
}
function engineClosure(ids, iters) {
  const scen = {gates: Object.fromEntries(GATE_ORDER.map(k => [k, {status: ids.includes(k) ? 'closed' : 'open', delay:0, surcharge:0}]))};
  const A = assign(scen, {congestion:S.congestion, cap:ECACHE.CAP, fleetBase:ECACHE.BASE.ships, iters}); const s = summarize(ECACHE.BASE, A).T;
  return {ids, cost:s.costB - s.costA, ships:(s.vdB - s.vdA) / 365, stranded:s.stranded, short:s.short, tm: s.tmA ? (s.tmB / s.tmA - 1) * 100 : 0};
}
/* =========================================================================
   CAPACITY INVESTMENT: which projects buy the most resilience for the money
   Each project changes the model (more bypass capacity, canal capacity, spare ships). For every disruption
   scenario the network is re-solved with and without it; the expected annual benefit is the probability-weighted
   saving in shipping cost plus the value of cargo it keeps moving.
   ========================================================================= */
const PROJECTS = [
  {id:'ew', name:'Saudi East-West pipeline, +2 mb/d', kind:'bypass', bp:'eastwest', add:2 * BBL, capex:4.0, note:'Converting gas lines and adding pumps; Aramco raised the line to 7 mb/d this way. Cost approximate'},
  {id:'adcop', name:'Habshan to Fujairah pipeline, +1 mb/d', kind:'bypass', bp:'adcop', add:1 * BBL, capex:3.0, note:'A second line alongside ADCOP. Cost approximate'},
  {id:'sumed', name:'SUMED pipeline, +1 mb/d', kind:'bypass', bp:'sumed', add:1 * BBL, capex:1.5, note:'Extra pumping and a parallel line. Cost approximate'},
  {id:'caspian', name:'Caspian route, +8 Mt/yr', kind:'bypass', bp:'caspian', add:8, capex:0.8, note:'More Caspian tankers and terminal capacity at Aktau and Baku. Cost approximate'},
  {id:'btc', name:'BTC pipeline, +0.4 mb/d', kind:'bypass', bp:'btc', add:0.4 * BBL, capex:1.0, note:'Drag reducer and extra pump stations. Cost approximate'},
  {id:'cnrail', name:'China Europe rail, +5 Mt/yr', kind:'bypass', bp:'cnrail', add:5, capex:3.0, note:'Double tracking and border terminals. Cost approximate'},
  {id:'landbridge', name:'US land bridge, +10 Mt/yr', kind:'bypass', bp:'landbridge', add:10, capex:2.0, note:'Intermodal terminals and double-stack clearance. Cost approximate'},
  {id:'suezcap', name:'Suez Canal, +30% capacity', kind:'gate', gate:'suez', add:30, capex:8.2, note:'Like the 2015 New Suez Canal parallel channel, which cost about $8.2B'},
  {id:'rioindio', name:'Panama Canal, Rio Indio reservoir', kind:'gate', gate:'panama', add:20, drought:0.65, capex:1.6, note:'A new reservoir to keep locks running in dry years. Cuts drought delays by about two thirds and adds 20% headroom. About $1.6B (ACP)'},
  {id:'tankers', name:'Tanker fleet, +5% ships', kind:'fleet', seg:'tanker', add:5, unit:0.1, note:'New crude tankers at about $100M per vessel equivalent'},
  {id:'boxships', name:'Container fleet, +5% ships', kind:'fleet', seg:'container', add:5, unit:0.15, note:'New large container ships at about $150M per vessel equivalent'},
];
const projCapex = (p, baseShips) => p.kind === 'fleet' ? (baseShips ? baseShips[p.seg] / mktShare(p.seg) * p.add / 100 * p.unit : 0) : p.capex;   // $B: new ships = whole market x share added
function applyProjects(ids) {
  S.capAdd = {}; S.gateAdd = {}; S.drought = {}; S.slack = {...S.slack};
  for (const id of ids) { const p = PROJECTS.find(x => x.id === id); if (!p) continue;
    if (p.kind === 'bypass') S.capAdd[p.bp] = (S.capAdd[p.bp] || 0) + p.add;
    else if (p.kind === 'gate') { S.gateAdd[p.gate] = (S.gateAdd[p.gate] || 0) + p.add; if (p.drought) S.drought[p.gate] = p.drought; }
    else if (p.kind === 'fleet') S.slack[p.seg] = (S.slack[p.seg] || 0) + p.add; }
}
function scenLoss(sc, iters, lambda, fleet0) {
  const gates = Object.fromEntries(GATE_ORDER.map(k => { const g = sc.gates[k]; if (!g) return [k, {status:'open', delay:0, surcharge:0}];
    const cut = g.status === 'delayed' && S.drought && S.drought[k] ? 1 - S.drought[k] : 1; return [k, {status:g.status, delay:(g.delay || 0) * cut, surcharge:g.surcharge || 0}]; }));
  const A = sc.id === 'normal' ? ECACHE.BASE : assign({gates}, {congestion:S.congestion, cap:ECACHE.CAP, fleetBase:fleet0 || ECACHE.BASE.ships, iters});
  const T = summarize(ECACHE.BASE, A).T;
  return {cost:T.costB, stranded:T.stranded, short:T.short, loss:T.costB + (T.strandFreight || 0) + lambda * (T.stranded + T.short) * 1e6, bp:Array.from(A.bpMt)};
}
// msg: {type:'invest', settings, scenarios:[{id, gates, w}], projects:[id], lambda, iters, budget, crf}
function engineInvest(msg, post) {
  if (!msg.settings) msg.settings = {slack:{...S.slack}, depth:{...S.depth}, load:{...S.load}};   // every run starts from the same settings
  const scs = [{id:'normal', gates:{}, w:Math.max(0, 1 - msg.scenarios.reduce((a, s) => a + s.w, 0))}, ...msg.scenarios];
  // The fleet that exists is the one sized for today's network; a project does not shrink it.
  engineApply(msg.settings); applyProjects([]); engineEnsureBase(); const fleet0 = {...ECACHE.BASE.ships}, baseShips = fleet0;
  let done = 0; const total = (msg.projects.length + 2) * scs.length;
  const tick = () => post({type:'progress', id:msg.id, i:++done, n:Math.max(total, done + 1)});
  // only scenarios where a project can matter are re-solved: a bypass only helps where it ran full or cargo was stranded
  const relevant = (ids, base, k) => { if (!base) return true; for (const id of ids) { const p = PROJECTS.find(x => x.id === id);
      if (p.kind !== 'bypass') return true; const b = BP[p.bp], cap = (b.cap) * S.bpScale / 100;
      if (base[k].bp[b.idx] >= cap * 0.9 || base[k].stranded > 0.5 || base[k].short > 0.5) return true; } return false; };
  const run = (ids, base) => { engineApply(msg.settings); applyProjects(ids); engineEnsureBase(); const out = [];
    scs.forEach((sc, k) => { out.push(relevant(ids, base, k) ? scenLoss(sc, msg.iters, msg.lambda, fleet0) : base[k]); tick(); }); return out; };
  const base0 = run([]);
  const ann = (L) => L.reduce((a, x, k) => a + scs[k].w * x.loss, 0);
  const A0 = ann(base0);
  const proj = msg.projects.map(id => { const p = PROJECTS.find(x => x.id === id), L = run([id], base0);
    const capex = projCapex(p, baseShips), yearly = capex * 1e9 * msg.crf, benefit = A0 - ann(L);
    return {id, capex, yearly, benefit, net:benefit - yearly, by:scs.map((sc, k) => ({id:sc.id, d:(base0[k].loss - L[k].loss) * sc.w, strand:base0[k].stranded - L[k].stranded}))}; });
  // Best portfolio within the budget on stand-alone values (exact search over all combinations), then re-solve it as a set.
  let best = {ids:[], net:0}; const n = proj.length;
  for (let m = 1; m < (1 << n); m++) { let cap = 0, net = 0; const ids = []; for (let j = 0; j < n; j++) if (m & (1 << j)) { cap += proj[j].capex; net += proj[j].net; ids.push(proj[j].id); }
    if (cap <= msg.budget + 1e-9 && net > best.net) best = {ids, net}; }
  const pf = {ids:best.ids, capex:best.ids.reduce((a, id) => a + proj.find(x => x.id === id).capex, 0)};
  pf.yearly = pf.capex * 1e9 * msg.crf;
  if (pf.ids.length) { const L = run(pf.ids, base0); pf.benefit = A0 - ann(L); pf.by = scs.map((sc, k) => ({id:sc.id, d:(base0[k].loss - L[k].loss) * sc.w}));
    // marginal value of each chosen project inside the set: overlaps (two pipelines curing the same closure) show up here
    pf.marginal = {}; if (pf.ids.length > 1 && pf.ids.length <= 5) for (const id of pf.ids) { const Lm = run(pf.ids.filter(x => x !== id), base0); pf.marginal[id] = ann(Lm) - ann(L); } }
  else { pf.benefit = 0; pf.by = []; }
  pf.net = pf.benefit - pf.yearly;
  post({type:'result', id:msg.id, out:{scs:scs.map(s => ({id:s.id, w:s.w})), base:base0.map(x => ({loss:x.loss, stranded:x.stranded, short:x.short})), A0, proj, pf, baseShips}});
}

function engineApply(st) { if (!st) return; const {gates, ...rest} = st; Object.assign(S, rest); if (!rest.capAdd) S.capAdd = {}; if (!rest.gateAdd) S.gateAdd = {}; if (!rest.drought) S.drought = {}; if (gates) S.gates = gates; applyLoad(); }
// msg: {type:'run', settings, baseKey} | {type:'closure', settings, ids, iters} | {type:'batch', settings, list, iters}
function handleEngine(msg, post) {
  try {
    engineApply(msg.settings); engineEnsureBase();
    if (msg.type === 'run') { const net = engineScenario();
      post({type:'result', id:msg.id, baseKey:ECACHE.baseKey, base: msg.baseKey === ECACHE.baseKey ? null : packAssign(ECACHE.BASE), net:packAssign(net)}); }
    else if (msg.type === 'closure') post({type:'result', id:msg.id, out:engineClosure(msg.ids, msg.iters)});
    else if (msg.type === 'invest') engineInvest(msg, post);
    else if (msg.type === 'batch') { const out = [];
      msg.list.forEach((ids, i) => { out.push(engineClosure(ids, msg.iters)); post({type:'progress', id:msg.id, i:i + 1, n:msg.list.length}); });
      post({type:'result', id:msg.id, out}); }
  } catch (e) { post({type:'error', id:msg.id, error:String((e && e.stack) || e)}); }
}

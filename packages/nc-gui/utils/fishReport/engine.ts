/* eslint-disable */
// @ts-nocheck
// Fish report engine, ported from nmp-data-handoff/mockups/fish_report_generator.html.
// It computes every number from the rows served by the v_fish_report_* views and renders into the
// fish-report page (see pages/index/[typeOrId]/[baseId]/fish-report.vue).
import { T975, Z975 } from './t975'

export function mountFishReport(DATA) {
// ================= data =================
const SITES = DATA.sites
const TX = DATA.tx.map((t, i) => ({ i, id: t.id, year: t.year, site: t.site, date: t.date }))
const OBS = DATA.obs
const CORAL = DATA.coral
const SPL = DATA.species, SP = new Map(SPL.map(e=>[e.s,e]));
const DICT_FAMS = new Set(SPL.map(e=>e.f));
const FAM_HE = DATA.famHe, FAM_GROUP = DATA.famGroup, HE_UNID = DATA.heUnid;
const YEARS = [...new Set(TX.map(t=>t.year))].sort((a,b)=>a-b);
const GROUP_ORDER = ['Benthic','Bentho-pelagic','Pelagic','Others'];
const DIETS = [['PK','Planktivores (PK)'],['IM','Mobile-invertebrate feeders (IM)'],['HD','Herbivores / detritivores (HD)'],
               ['OM','Omnivores (OM)'],['IS','Sessile-invertebrate feeders (IS)'],['FC','Piscivores (FC)']];
const DIET_COLOR = {PK:'var(--s1)',IM:'var(--s2)',HD:'var(--s3)',OM:'var(--s4)',IS:'var(--s5)',FC:'var(--s6)'};
const sum = a=>a.reduce((x,y)=>x+y,0);
const avg = a=>a.length?sum(a)/a.length:null;
function modeOf(a){const c=new Map();a.forEach(v=>c.set(v,(c.get(v)||0)+1));let b=null,k=-1;c.forEach((n,v)=>{if(n>k){k=n;b=v;}});return b;}

// the usual belt areas of each year: transient part and cryptic part
const STD = {};
YEARS.forEach(y=>{const rs=OBS.filter(o=>TX[o.tx].year===y);
  STD[y]={T:modeOf(rs.filter(o=>o.tc0==='T').map(o=>o.area)), C:modeOf(rs.filter(o=>o.tc0==='C').map(o=>o.area))};});

// every row resolved once: which species-list entry it is, its family, and which belt part it was counted in
OBS.forEach(o=>{
  const t=TX[o.tx]; o.year=t.year; o.site=t.site; o.dens=o.n/o.area;
  o.tc = o.tc0 || (o.area===STD[t.year].C ? 'C' : (o.area===STD[t.year].T ? 'T' : ''));
  const e=SP.get(o.sp);
  if(e){ o.key=e.s; o.family=e.f; o.entry=e; o.kind='entry'; }
  else if(o.he===HE_UNID || /^unidentified/i.test(o.fam)){ o.key='Unidentified juveniles'; o.family='Unidentified juveniles'; o.entry=null; o.kind='unid'; }
  else if(o.fam && o.fam!=='Other' && DICT_FAMS.has(o.fam)){ o.key='Other '+o.fam+' family (unidentified species)'; o.family=o.fam; o.entry=SP.get(o.key)||null; o.kind='famgroup'; }
  else { o.key='Other'; o.family='Other'; o.entry=null; o.kind='other'; }
});
const OBS_BY_TX = TX.map(()=>[]); OBS.forEach(o=>OBS_BY_TX[o.tx].push(o));
function hebrewOf(key){ const e=SP.get(key); if(e) return e.he; return key==='Unidentified juveniles'?HE_UNID:''; }
function trait(o,k){ const v=o.entry?(o.entry[k]||''):''; return (v && v!=='NA') ? v : null; }

// family colours follow the family, never its rank on screen: the 7 most abundant families over ALL belt data
const FAM_COLOR = (()=>{ const tot=new Map(); OBS.forEach(o=>tot.set(o.family,(tot.get(o.family)||0)+o.dens));
  const top=[...tot.entries()].filter(([f])=>f!=='Other'&&f!=='Unidentified juveniles').sort((a,b)=>b[1]-a[1]).slice(0,7);
  const m={}; top.forEach(([f],i)=>m[f]='var(--s'+(i+1)+')'); return m; })();

// ================= statistics =================
function lgamma(x){ const c=[0.99999999999980993,676.5203681218851,-1259.1392167224028,771.32342877765313,-176.61503916999185,
  12.507343278686905,-0.13857109526572012,9.9843695780195716e-6,1.5056327351493116e-7];
  if(x<0.5) return Math.log(Math.PI/Math.abs(Math.sin(Math.PI*x)))-lgamma(1-x);
  x-=1; let a=c[0]; const t=x+7.5; for(let i=1;i<9;i++) a+=c[i]/(x+i);
  return 0.5*Math.log(2*Math.PI)+(x+0.5)*Math.log(t)-t+Math.log(a); }
// t(0.975, df): the same table fish/report_metrics.py uses, baked in at build time, with its
// Cornish-Fisher tail beyond df 200. Integrating for it here instead left the eighth digit of every
// confidence interval out of step with the reference - _verify_fish_report_parity.py caught that.
function tq975(df){
  if (df < 1) return NaN;
  if (df <= T975.length) return T975[Math.floor(df) - 1];
  const z = Z975, g1 = (Math.pow(z,3) + z)/4,
        g2 = (5*Math.pow(z,5) + 16*Math.pow(z,3) + 3*z)/96,
        g3 = (3*Math.pow(z,7) + 19*Math.pow(z,5) + 17*Math.pow(z,3) - 15*z)/384;
  return z + g1/df + g2/(df*df) + g3/(df*df*df);
}
// mean and 95% confidence interval of the mean: t(0.975, n-1) x sd / sqrt(n)
function mci(v){ const n=v.length; if(!n) return {mean:null,ci:null,n:0};
  const m=sum(v)/n; if(n<2) return {mean:m,ci:null,n};
  const sd=Math.sqrt(v.reduce((a,b)=>a+(b-m)*(b-m),0)/(n-1)); return {mean:m,ci:tq975(n-1)*sd/Math.sqrt(n),n}; }
const lnC=(n,k)=>lgamma(n+1)-lgamma(k+1)-lgamma(n-k+1);

// ================= options =================
const DEFAULTS = {year:YEARS[YEARS.length-1], sites:SITES.slice(), prev:true, unit:100, thr:0.01,
  athero:'include', nofam:'keep', rich:'entries_unid', top:'species_genus', juv:'counts', eilat:'pooled', coral:'drop', unknown:'drop'};
let state = null;
function resetState(){ state = JSON.parse(JSON.stringify(DEFAULTS)); state.sites = new Set(DEFAULTS.sites); }
resetState();
const CHOICES = [
 {k:'athero', label:'Atherinidae (silverside) schools', opts:[['include','Include them'],['exclude','Leave them out of every number']],
  why:'Atherinidae form very large schools; one school can move a site mean a long way. Include them, or leave them out of every number.'},
 {k:'nofam', label:'Rows with no family recorded (mostly unidentified juveniles)', opts:[['keep','Keep them'],['drop','Leave them out']],
  why:'Mostly unidentified juveniles. They count as fish in the density, and this choice decides whether they also count in the number of fish observed and the family table.'},
 {k:'rich', label:'Species richness and effective number of species count', opts:[
   ['entries_unid','Every species-list entry (species, genus sp., family groups), plus unidentified fish as "Other" and "Unidentified juveniles"'],
   ['entries','Every species-list entry, without the unidentified fish'],['species','Only fish identified to species']],
  why:'Decides which rows count as an entry when counting species richness and the effective number of species.'},
 {k:'top', label:'The most-common-species table lists', opts:[['species_genus','Fish identified to species or genus (sp.)'],['all','Every entry, including family groups and unidentified fish']],
  why:'The table can list only fish identified to species or genus, or every entry.'},
 {k:'juv', label:'Juvenile share of each transect is based on', opts:[['counts','The number of fish'],['density','Fish density (fish per m²)']],
  why:'Rows with no adult / juvenile code are left out of the juvenile share either way.'},
 {k:'eilat', label:'The "Eilat" column is', opts:[['pooled','All transects of the chosen sites together'],['sites','The average of the site values, ± the average of the site CIs']],
  why:'Pooling uses every transect of the chosen sites together; the other option averages the site values and their intervals.'},
 {k:'coral', label:'A transect with no coral count recorded', opts:[['drop','Leave it out of the coral numbers'],['zero','Count it as zero corals and 0% inhabited']],
  why:'A transect with no coral count recorded can be left out of the coral numbers or counted as zero corals and 0% inhabited.'},
 {k:'unknown', label:'Fish with no diet / habitat / schooling in the species list', opts:[['drop','Leave them out of the percentages'],['show','Show them as "Not in the species list"']],
  why:'Family groups and unidentified fish carry no diet, habitat or schooling in the species list.'}
];

// ================= the computation =================
function keep(o){ if(state.athero==='exclude' && o.family==='Atherinidae') return false;
  if(state.nofam==='drop' && !o.fam) return false; return true; }
function inRich(o){ if(state.rich==='species') return o.lvl==='species'; if(state.rich==='entries') return o.kind==='entry'||o.kind==='famgroup'; return true; }
function inTop(o){ return state.top==='all' || o.lvl==='species' || o.lvl==='genus'; }
function eilatOf(perSite, pooled){
  if(state.eilat==='pooled') return mci(pooled);
  const ok=perSite.filter(p=>p && p.n>0); if(!ok.length) return {mean:null,ci:null,n:0};
  const cis=ok.filter(p=>p.ci!=null); return {mean:avg(ok.map(p=>p.mean)), ci:cis.length?avg(cis.map(p=>p.ci)):null, n:ok.length}; }

function compute(year){
  const sites=SITES.filter(s=>state.sites.has(s));
  const txs=TX.filter(t=>t.year===year && state.sites.has(t.site));
  if(!txs.length) return null;
  const bySite={}; sites.forEach(s=>bySite[s]=txs.filter(t=>t.site===s));
  const std=STD[year], T={};
  txs.forEach(t=>{ const all=OBS_BY_TX[t.i], rs=all.filter(keep);
    const oT=all.find(o=>o.tc==='T'), oC=all.find(o=>o.tc==='C');
    let dens=0,fish=0,J=0,A=0,Jd=0,Ad=0;
    rs.forEach(o=>{dens+=o.dens; fish+=o.n; if(o.aj==='J'){J+=o.n;Jd+=o.dens;} else if(o.aj==='A'){A+=o.n;Ad+=o.dens;}});
    const juv = state.juv==='density' ? (Jd+Ad>0?100*Jd/(Jd+Ad):null) : (J+A>0?100*J/(J+A):null);
    T[t.i]={t, rs, aT:oT?oT.area:std.T, aC:oC?oC.area:std.C, hasT:!!oT, hasC:!!oC, dens, fish, juv}; });
  // corals: one value per transect, duplicate rows summed
  const CT={};
  CORAL.filter(c=>c.year===year && state.sites.has(c.site)).forEach(c=>{
    const x=CT[c.id]||(CT[c.id]={id:c.id,site:c.site,W:0,O:0,area:c.area,missing:false,rows:{W:0,O:0}});
    x.rows[c.kind]++; if(c.n==null) x.missing=true; else x[c.kind]+=c.n; });
  const coralOf=s=>Object.values(CT).filter(x=>x.site===s).map(x=>{
    if(x.missing) return state.coral==='drop' ? null : {dens:0, inh:0, count:0};
    const tot=x.W+x.O; return {dens:tot/x.area, inh:tot>0?100*x.W/tot:null, count:tot}; }).filter(Boolean);

  const R={year, sites, std, T, CT, bySite};
  // ---- 1. sample size
  const S={}, P={dens:[],juv:[],cd:[],inh:[]};
  sites.forEach(s=>{ const ts=bySite[s].map(t=>T[t.i]), cs=coralOf(s);
    const d=ts.map(x=>x.dens), j=ts.map(x=>x.juv).filter(v=>v!=null), cd=cs.map(c=>c.dens), ih=cs.map(c=>c.inh).filter(v=>v!=null);
    P.dens.push(...d); P.juv.push(...j); P.cd.push(...cd); P.inh.push(...ih);
    S[s]={n:ts.length, m2T:sum(ts.map(x=>x.aT)), m2C:sum(ts.map(x=>x.aC)), fish:sum(ts.map(x=>x.fish)),
          corals:sum(cs.map(c=>c.count)), coralTx:cs.length, dens:mci(d), juv:mci(j), coralDens:mci(cd), inhab:mci(ih)}; });
  const ps=k=>sites.map(s=>S[s][k]);
  S.Eilat={n:sum(ps('n')), m2T:sum(ps('m2T')), m2C:sum(ps('m2C')), fish:sum(ps('fish')), corals:sum(ps('corals')), coralTx:sum(ps('coralTx')),
    dens:eilatOf(ps('dens'),P.dens), juv:eilatOf(ps('juv'),P.juv), coralDens:eilatOf(ps('coralDens'),P.cd), inhab:eilatOf(ps('inhab'),P.inh)};
  R.sample=S;
  // ---- 2. families (values per m², shown per the chosen unit)
  const famNames=new Set(); txs.forEach(t=>T[t.i].rs.forEach(o=>famNames.add(o.family)));
  R.families=[...famNames].map(f=>{ const stats={}, totals={}, pooled=[];
    sites.forEach(s=>{ const vals=bySite[s].map(t=>T[t.i].rs.reduce((a,o)=>o.family===f?a+o.dens:a,0));
      pooled.push(...vals); stats[s]=mci(vals);
      totals[s]=bySite[s].reduce((a,t)=>a+T[t.i].rs.reduce((b,o)=>o.family===f?b+o.n:b,0),0); });
    totals.Eilat=sum(sites.map(s=>totals[s])); stats.Eilat=eilatOf(sites.map(s=>stats[s]),pooled);
    const g=FAM_GROUP[f]; return {family:f, he:FAM_HE[f]||'', group:g?g[0]:'Others', groupSource:g?g[1]:'not in the species list', stats, totals}; })
   .sort((a,b)=>GROUP_ORDER.indexOf(a.group)-GROUP_ORDER.indexOf(b.group) || (a.family==='Other')-(b.family==='Other')
        || (a.family==='Unidentified juveniles')-(b.family==='Unidentified juveniles') || a.family.localeCompare(b.family));
  // ---- 3. most common species
  const taxa=new Map(); txs.forEach(t=>T[t.i].rs.forEach(o=>{ if(inTop(o) && !taxa.has(o.key)) taxa.set(o.key,o); }));
  const allTop=[...taxa.entries()].map(([k,o])=>{ const stats={}, pooled=[];
    sites.forEach(s=>{ const vals=bySite[s].map(t=>T[t.i].rs.reduce((a,x)=>x.key===k?a+x.dens:a,0)); pooled.push(...vals); stats[s]=mci(vals); });
    stats.Eilat=eilatOf(sites.map(s=>stats[s]),pooled);
    return {key:k, family:o.family, he:hebrewOf(k), stats}; });
  R.top=allTop.filter(x=>x.stats.Eilat.mean!=null && x.stats.Eilat.mean>=state.thr-1e-12).sort((a,b)=>b.stats.Eilat.mean-a.stats.Eilat.mean);
  // ---- 7. richness and effective number of species (exp of Shannon H', per transect)
  const D={}, allKeys=new Set(), poolEff=[], poolTxRich=[];
  sites.forEach(s=>{ const keys=new Set(), eff=[], txr=[];
    bySite[s].forEach(t=>{ const ab=new Map(); T[t.i].rs.filter(inRich).forEach(o=>{ keys.add(o.key); ab.set(o.key,(ab.get(o.key)||0)+o.n); });
      const tot=sum([...ab.values()]); if(tot>0){ let h=0; ab.forEach(v=>{ if(v>0){ const p=v/tot; h-=p*Math.log(p); } }); eff.push(Math.exp(h)); txr.push(ab.size); } });
    keys.forEach(k=>allKeys.add(k)); poolEff.push(...eff); poolTxRich.push(...txr);
    D[s]={richness:keys.size, eff:mci(eff), txRich:mci(txr)}; });
  D.Eilat={richness:allKeys.size, eff:eilatOf(sites.map(s=>D[s].eff),poolEff), txRich:eilatOf(sites.map(s=>D[s].txRich),poolTxRich)};
  R.diversity=D;
  // ---- 6. trait composition: share of individuals
  const cols=[...sites,'Eilat'];
  R.comp={};
  [['diet','Diet'],['hab','Habitat'],['sch','Schooling']].forEach(([k])=>{ const out={};
    const countIn=list=>{ const c=new Map(); list.forEach(t=>T[t.i].rs.forEach(o=>{ const v=trait(o,k)||'__none'; c.set(v,(c.get(v)||0)+o.n); })); return c; };
    const share=c=>{ const tot=sum([...c.entries()].filter(([v])=>state.unknown==='show'||v!=='__none').map(([,n])=>n)); const r={};
      c.forEach((n,v)=>{ if(state.unknown==='show'||v!=='__none') r[v]=tot>0?100*n/tot:0; }); return r; };
    sites.forEach(s=>out[s]=share(countIn(bySite[s])));
    if(state.eilat==='pooled') out.Eilat=share(countIn(txs));
    else { const cats=new Set(); sites.forEach(s=>Object.keys(out[s]).forEach(v=>cats.add(v))); out.Eilat={};
      cats.forEach(v=>out.Eilat[v]=avg(sites.map(s=>out[s][v]||0))); }
    R.comp[k]=out; });
  // ---- 8. dominant category / family / species by mean density
  R.dominant={};
  cols.forEach(c=>{ const ts=c==='Eilat'?txs:bySite[c]; const n=ts.length; const best=fn=>{ const m=new Map();
      ts.forEach(t=>T[t.i].rs.forEach(o=>{ const v=fn(o); if(v!=null) m.set(v,(m.get(v)||0)+o.dens/n); }));
      let b=null,bv=-1; m.forEach((v,k)=>{ if(v>bv){bv=v;b=k;} }); return b?{name:b,dens:bv}:null; };
    R.dominant[c]={diet:best(o=>trait(o,'diet')), hab:best(o=>trait(o,'hab')), sch:best(o=>trait(o,'sch')),
      family:best(o=>(o.family==='Other'||o.family==='Unidentified juveniles')?null:o.family),
      species:best(o=>(o.lvl==='species'||o.lvl==='genus')?o.key:null)}; });
  // ---- 9. rarefaction, coverage, Renyi (fish pooled per site, same taxa as richness)
  R.rare={};
  cols.forEach(c=>{ const ts=c==='Eilat'?txs:bySite[c]; const ab=new Map(), inc=new Map();
    ts.forEach(t=>{ const seen=new Set(); T[t.i].rs.filter(inRich).forEach(o=>{ ab.set(o.key,(ab.get(o.key)||0)+o.n); seen.add(o.key); });
      seen.forEach(k=>inc.set(k,(inc.get(k)||0)+1)); });
    const counts=[...ab.values()].filter(v=>v>0), N=sum(counts), S0=counts.length, TT=ts.length;
    const f1=counts.filter(v=>v===1).length, f2=counts.filter(v=>v===2).length;
    const A = f1===0 ? 0 : (f2>0 ? (N-1)*f1/((N-1)*f1+2*f2) : (N-1)*(f1-1)/((N-1)*(f1-1)+2));
    const coverage = N>0 ? 1-f1/N*A : null;
    const indAt=m=>sum(counts.map(Ni=>N-Ni>=m ? 1-Math.exp(lnC(N-Ni,m)-lnC(N,m)) : 1));
    const grid=[...new Set(Array.from({length:41},(_,i)=>Math.max(1,Math.round(N*i/40))))].filter(m=>m>=1&&m<=N);
    const incs=[...inc.values()];
    const sampAt=t=>sum(incs.map(Q=>TT-Q>=t ? 1-Math.exp(lnC(TT-Q,t)-lnC(TT,t)) : 1));
    const p=counts.map(v=>v/N);
    const renyi=[0,0.25,0.5,1,2,4,8,16,32,64,Infinity].map(a=> N===0?null : a===0?Math.log(S0) : a===1?-sum(p.map(x=>x*Math.log(x)))
      : a===Infinity?-Math.log(Math.max(...p)) : Math.log(sum(p.map(x=>Math.pow(x,a))))/(1-a));
    R.rare[c]={N, S:S0, f1, f2, coverage, T:TT, ind:grid.map(m=>[m,indAt(m)]), samp:Array.from({length:TT},(_,i)=>[i+1,sampAt(i+1)]), renyi, indAt, sampAt}; });
  const minN=Math.min(...sites.map(s=>R.rare[s].N).filter(v=>v>0)), minT=Math.min(...sites.map(s=>R.rare[s].T).filter(v=>v>0));
  R.rareCommon={minN, minT}; cols.forEach(c=>{ R.rare[c].atMinN=R.rare[c].N>=minN?R.rare[c].indAt(minN):null; R.rare[c].atMinT=R.rare[c].T>=minT?R.rare[c].sampAt(minT):null; });
  return R;
}

// ================= formatting =================
const $ = id => document.getElementById(id);
function esc(s){ return String(s===null||s===undefined?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])); }
function fx(v,d){ return (v===null||v===undefined||!isFinite(v)) ? '' : Number(v).toFixed(d); }
function pm(m,d){ if(!m||m.mean==null) return ''; return fx(m.mean,d)+(m.ci!=null?' ± '+fx(m.ci,d):''); }
function big(v){ return (v===null||v===undefined)?'':Math.round(v).toLocaleString('en-US'); }
function heSpan(s){ return s?'<span dir="rtl">'+esc(s)+'</span>':''; }
function decimalsOf(s){ const i=String(s).indexOf('.'); return i<0?0:String(s).length-i-1; }
const allSites = () => state.sites.size === SITES.length;
const prevYear = y => YEARS.filter(x=>x<y).pop();

// ================= tables =================
const TABLES = {};            // id -> {name, head, rows}, for the Export CSV buttons
function gridTable(id, name, head, rows, opt){
  opt = opt || {};
  TABLES[id] = {name: name,
    head: head.map(h=>h.label),
    rows: rows.map(r => r.group ? [r.group] : r.cells.map(c => (c && typeof c==='object')
      ? (c.csv!=null ? c.csv : (c.v==null?'':c.v)) : (c==null?'':c)))};
  let h = '';
  if (opt.groups) h += '<tr class="gh">'+opt.groups.map(g=>'<th colspan="'+g[1]+'">'+esc(g[0])+'</th>').join('')+'</tr>';
  h += '<tr>'+head.map(c=>'<th class="'+(c.cls||'')+'">'+esc(c.label)+'</th>').join('')+'</tr>';
  const body = rows.map(r=>{
    if (r.group) return '<tr class="grp"><td colspan="'+head.length+'">'+esc(r.group)+'</td></tr>';
    return '<tr>'+r.cells.map((c,i)=>{
      const cell = (c && typeof c==='object') ? c : {v:c};
      const cls = [(head[i]||{}).cls||'', cell.cls||''].filter(Boolean).join(' ');
      const tip = cell.tip ? ' title="'+esc(cell.tip)+'"' : '';
      return '<td class="'+cls+'"'+tip+'>'+(cell.html!=null?cell.html:esc(cell.v==null?'':cell.v))+'</td>';
    }).join('')+'</tr>';
  }).join('');
  return '<div class="tscroll"><table class="rt"><thead>'+h+'</thead><tbody>'+body+'</tbody></table></div>';
}

function cell(value, d){
  const isObj = value && typeof value === 'object';
  const mean = isObj ? value.mean : value;
  const txt = isObj ? pm(value,d) : (mean==null?'':(d==null?big(mean):fx(mean,d)));
  return {v:txt, csv:txt};
}

// ================= charts =================
const PAL = ['var(--s1)','var(--s2)','var(--s3)','var(--s4)','var(--s5)','var(--s6)','var(--s7)','var(--s8)'];
function niceMax(v){ if(!(v>0)) return 1; const e=Math.pow(10,Math.floor(Math.log10(v))), f=v/e;
  const m = f<=1?1:f<=2?2:f<=2.5?2.5:f<=5?5:10; return m*e; }
function axisTicks(max,n){ const out=[]; for(let i=0;i<=n;i++) out.push(max*i/n); return out; }
function yAxis(max,n,L,W,Tp,plotH,fmt){
  return axisTicks(max,n).map(v=>{ const y=Tp+plotH-plotH*v/max;
    return '<line class="gl" x1="'+L+'" x2="'+(W-8)+'" y1="'+y.toFixed(1)+'" y2="'+y.toFixed(1)+'"/>'+
      '<text x="'+(L-6)+'" y="'+(y+3.5).toFixed(1)+'" text-anchor="end" font-size="10">'+esc(fmt(v))+'</text>'; }).join('');
}
function xLabels(cats,L,plotW,Tp,plotH){
  const bw=plotW/cats.length;
  return cats.map((c,i)=>'<text x="'+(L+bw*(i+0.5)).toFixed(1)+'" y="'+(Tp+plotH+14)+
    '" text-anchor="middle" font-size="10">'+esc(c)+'</text>').join('');
}
function legend(items){ return '<div class="legend">'+items.map(s=>
  '<span><i style="background:'+s.color+'"></i>'+esc(s.name)+'</span>').join('')+'</div>'; }
const frame = (W,H,inner) => '<svg viewBox="0 0 '+W+' '+H+'" width="100%" style="height:auto;display:block">'+inner+'</svg>';

function svgStacked(cats, series, o){
  o = o || {}; const W=o.w||680, H=o.h||250, L=48, Tp=10, B=28, plotW=W-L-10, plotH=H-Tp-B;
  const totals = cats.map((_,i)=>series.reduce((a,s)=>a+(s.values[i]||0),0));
  const max = o.pct ? 100 : niceMax(Math.max.apply(null, totals.concat([0.000001])));
  const bw = plotW/cats.length, w = bw*0.62;
  let bars = '';
  cats.forEach((c,i)=>{ let acc = 0;
    series.forEach(s=>{ const v = s.values[i]||0; if (v <= 0) return;
      const y = Tp+plotH-plotH*(acc+v)/max, h = plotH*v/max;
      bars += '<rect x="'+(L+bw*i+(bw-w)/2).toFixed(1)+'" y="'+y.toFixed(1)+'" width="'+w.toFixed(1)+
        '" height="'+Math.max(h,0.5).toFixed(1)+'" fill="'+s.color+'" data-t="'+
        esc(c+'\n'+s.name+': '+(o.fmt?o.fmt(v):fx(v,2))+(o.pct?' %':''))+'"/>';
      acc += v; }); });
  return '<div class="chart">'+legend(series)+frame(W,H,
    yAxis(max,4,L,W,Tp,plotH,v=>o.pct?fx(v,0):(max<2?fx(v,1):big(v)))+bars+
    '<line class="ax" x1="'+L+'" x2="'+(W-8)+'" y1="'+(Tp+plotH)+'" y2="'+(Tp+plotH)+'"/>'+
    xLabels(cats,L,plotW,Tp,plotH))+'</div>';
}

function svgBarsCI(cats, series, o){        // series: [{name, color, values:[{mean,ci,n}]}]
  o = o || {}; const W=o.w||680, H=o.h||250, L=48, Tp=10, B=28, plotW=W-L-10, plotH=H-Tp-B;
  let hi = 0;
  series.forEach(s=>s.values.forEach(v=>{ if (v && v.mean!=null) hi = Math.max(hi, v.mean+(v.ci||0)); }));
  const max = niceMax(hi||1), bw = plotW/cats.length, k = series.length, w = bw*0.68/k;
  const d = o.d==null ? 2 : o.d;
  let bars = '';
  cats.forEach((c,i)=>series.forEach((s,j)=>{ const v = s.values[i]; if (!v || v.mean==null) return;
    const x = L+bw*i+(bw-w*k)/2+w*j, y = Tp+plotH-plotH*v.mean/max, h = plotH*v.mean/max;
    bars += '<rect x="'+x.toFixed(1)+'" y="'+y.toFixed(1)+'" width="'+w.toFixed(1)+'" height="'+
      Math.max(h,0.5).toFixed(1)+'" fill="'+s.color+'" data-t="'+
      esc(c+'\n'+s.name+': '+pm(v,d)+(o.unit?' '+o.unit:'')+(v.n?'\n'+v.n+' transects':''))+'"/>';
    if (v.ci != null){
      const cx = x+w/2, y1 = Tp+plotH-plotH*(v.mean+v.ci)/max, y2 = Tp+plotH-plotH*Math.max(v.mean-v.ci,0)/max;
      bars += '<line x1="'+cx.toFixed(1)+'" x2="'+cx.toFixed(1)+'" y1="'+y1.toFixed(1)+'" y2="'+y2.toFixed(1)+
              '" stroke="#334155" stroke-width="1"/><line x1="'+(cx-3).toFixed(1)+'" x2="'+(cx+3).toFixed(1)+
              '" y1="'+y1.toFixed(1)+'" y2="'+y1.toFixed(1)+'" stroke="#334155" stroke-width="1"/>'; }
  }));
  return '<div class="chart">'+(series.length>1?legend(series):'')+frame(W,H,
    yAxis(max,4,L,W,Tp,plotH,v=>max<2?fx(v,1):(max<20?fx(v,1):big(v)))+bars+
    '<line class="ax" x1="'+L+'" x2="'+(W-8)+'" y1="'+(Tp+plotH)+'" y2="'+(Tp+plotH)+'"/>'+
    xLabels(cats,L,plotW,Tp,plotH))+'</div>';
}

function svgLines(series, o){               // series: [{name, color, pts:[[x,y]]}]
  o = o || {}; const W=o.w||680, H=o.h||250, L=48, Tp=10, B=32, plotW=W-L-10, plotH=H-Tp-B;
  let xmax = 0, ymax = 0;
  series.forEach(s=>s.pts.forEach(p=>{ xmax=Math.max(xmax,p[0]); ymax=Math.max(ymax,p[1]); }));
  const X = o.xmax || niceMax(xmax||1), Y = niceMax(ymax||1);
  const px = x => L+plotW*x/X, py = y => Tp+plotH-plotH*y/Y;
  const paths = series.map(s=>{
    if (!s.pts.length) return '';
    const last = s.pts[s.pts.length-1];
    return '<path fill="none" stroke="'+s.color+'" stroke-width="1.8" d="'+
      s.pts.map((p,i)=>(i?'L':'M')+px(p[0]).toFixed(1)+' '+py(p[1]).toFixed(1)).join(' ')+'"/>'+
      '<circle r="2.5" fill="'+s.color+'" cx="'+px(last[0]).toFixed(1)+'" cy="'+py(last[1]).toFixed(1)+
      '" data-t="'+esc(s.name+'\n'+fx(last[1],1)+' at '+big(last[0]))+'"/>'; }).join('');
  const xt = (o.xticks || axisTicks(X,4).map(v=>[v, X>=10?big(v):fx(v,1)]))
    .map(t=>'<text x="'+px(t[0]).toFixed(1)+'" y="'+(Tp+plotH+14)+'" text-anchor="middle" font-size="10">'+esc(t[1])+'</text>').join('');
  return '<div class="chart">'+legend(series)+frame(W,H,
    yAxis(Y,4,L,W,Tp,plotH,v=>Y>=10?big(v):fx(v,1))+paths+
    '<line class="ax" x1="'+L+'" x2="'+(W-8)+'" y1="'+(Tp+plotH)+'" y2="'+(Tp+plotH)+'"/>'+xt+
    (o.xlabel?'<text x="'+(L+plotW/2)+'" y="'+(H-3)+'" text-anchor="middle" font-size="10">'+esc(o.xlabel)+'</text>':''))+'</div>';
}
const siteColor = {}; SITES.forEach((s,i)=>siteColor[s]='var(--s'+(i+1)+')');

// ================= the sections =================
function sectionSample(R, P){
  const cols = R.sites.concat(['Eilat']);
  const extra = P ? ['Eilat '+P.year] : [];
  const head = [{label:'', cls:'lbl'}].concat(cols.concat(extra).map(c=>({label:c, cls:'num'})));
  const S = R.sample;
  const row = (label, get, d, note) => ({cells:
    [{v:label, cls:'lbl', tip:note}].concat(
      cols.map((c,i)=>cell(get(S[c]), d)),
      P ? [cell(get(P.sample.Eilat), d)] : [])});
  const rows = [
    row('Number of transects', s=>s.n, null),
    row('Total m² surveyed for transient species', s=>s.m2T, null, 'the transect areas actually recorded, summed'),
    row('Total m² surveyed for cryptic species', s=>s.m2C, null, 'the cryptic strip of that year, summed over the transects'),
    row('Number of fish observed', s=>s.fish, null),
    row('Average fish density per m²', s=>s.dens, 1, 'mean over transects of (fish counted / area), with the 95% confidence interval of the mean'),
    row('Percentage of juveniles', s=>s.juv, 0, 'mean over transects of the juvenile share of that transect'),
    row('Average coral density per m²', s=>s.coralDens, 1),
    row('Average percentage of corals inhabited by fish', s=>s.inhab, 1),
    row('Coral colonies counted', s=>s.corals, null),
    row('Transects with a coral count', s=>s.coralTx, null),
  ];
  return {id:'s-sample', title:'1. Sample size and results', table:'t-sample',
    sub:'Transects, areas surveyed, fish and coral counts, with the mean per transect and its 95% confidence interval.',
    html: gridTable('t-sample','sample size and results '+R.year, head, rows)};
}

function sectionFamilies(R){
  const u = state.unit, cols = R.sites.concat(['Eilat']);
  const unit = u===100 ? 'per 100 m²' : 'per m²';
  const head = [{label:'Family', cls:'lbl'},{label:'Hebrew'},{label:'Habitat group'}]
    .concat(cols.map(c=>({label:c, cls:'num'})), cols.map(c=>({label:c, cls:'num'})));
  const groups = [['',3],['Number of fish observed', cols.length],['Mean fish '+unit+' ± 95% CI', cols.length]];
  const d = u===100 ? 1 : 3;
  const famCells = f => [{v:f.family, cls:'lbl', tip:'habitat group from the '+f.groupSource},
      {html:heSpan(f.he), csv:f.he}, {v:f.group}]
    .concat(cols.map(c=>({v:big(f.totals[c]), csv:f.totals[c]})),
            cols.map(c=>{ const m=f.stats[c];
              return {v: (m && m.mean!=null) ? pm({mean:m.mean*u, ci:m.ci==null?null:m.ci*u}, d) : '',
                      csv: (m && m.mean!=null) ? fx(m.mean*u, d) : ''}; }));
  const rows = [];
  GROUP_ORDER.forEach(g=>{
    const fams = R.families.filter(f=>f.group===g);
    if (!fams.length) return;
    rows.push({group:g});
    fams.forEach(f=>rows.push({cells: famCells(f)}));
  });
  const shown = R.families.filter(f=>f.stats.Eilat.mean!=null && f.stats.Eilat.mean*100 >= 1)
    .sort((a,b)=>b.stats.Eilat.mean-a.stats.Eilat.mean);
  const series = shown.map((f,i)=>({name:f.family, color:FAM_COLOR[f.family]||PAL_OTHER(i),
    values:R.sites.map(s=>(f.stats[s].mean||0)*100)}));
  return {id:'s-families', title:'2. Families', table:'t-families',
    sub:'The figure leaves out families below 1 fish per 100 m².',
    html: gridTable('t-families','families '+R.year, head, rows, {groups:groups}) +
      '<div class="fig">'+svgStacked(R.sites, series, {w:1200, h:300, fmt:v=>fx(v,1)+' per 100 m²'})+'</div>'};
}
function PAL_OTHER(i){ return ['var(--other)','var(--prev)','#9aa0a6','#b0b7c3'][i%4]; }

function sectionTop(R){
  const u = state.unit, cols = R.sites.concat(['Eilat']);
  const head = [{label:'Species or entry', cls:'lbl'},{label:'Family'},{label:'Hebrew'}]
    .concat(cols.map(c=>({label:c, cls:'num'})));
  const d = u===100 ? 1 : 3;
  const rows = R.top.map(t=>({cells:
    [{v:t.key, cls:'lbl'},{v:t.family},{html:heSpan(t.he), csv:t.he}]
    .concat(cols.map(c=>{ const m=t.stats[c];
      return {v: m&&m.mean!=null ? pm({mean:m.mean*u, ci:m.ci==null?null:m.ci*u}, d) : '',
              csv: m&&m.mean!=null ? fx(m.mean*u, d) : ''}; }))}));
  return {id:'s-top', title:'3. The most common species', table:'t-top',
    sub:'Mean density per '+(u===100?'100 m²':'m²')+
        ' ± 95% CI, for every entry whose Eilat mean is at least '+fx(state.thr*u, u===100?2:3)+
        ' per '+(u===100?'100 m²':'m²')+'. '+R.top.length+' entries.',
    html: gridTable('t-top','most common species '+R.year, head, rows)};
}

function sectionJuveniles(R){
  const juv = R.sites.map(s=>R.sample[s].juv.mean);
  const series = [{name:'Juveniles', color:'var(--s4)', values:juv.map(v=>v==null?0:v)},
                  {name:'Adults', color:'var(--s1)', values:juv.map(v=>v==null?0:100-v)}];
  const rowsWithout = R.sites.reduce((a,s)=>a+R.bySite[s].filter(t=>R.T[t.i].juv==null).length, 0);
  return {id:'s-juv', title:'4. Juveniles and adults',
    sub:'The share of each transect, averaged over the transects of the site'+
        (rowsWithout?'. '+rowsWithout+' transect(s) carry no adult / juvenile coding and are left out':''),
    html: svgStacked(R.sites, series, {w:1200, h:270, pct:true, fmt:v=>fx(v,0)})};
}

function sectionCorals(R){
  const dens = [{name:'Coral density per m²', color:'var(--s3)', values:R.sites.map(s=>R.sample[s].coralDens)}];
  const inh  = [{name:'Corals inhabited by fish (%)', color:'var(--s2)', values:R.sites.map(s=>R.sample[s].inhab)}];
  return {id:'s-coral', title:'5. Corals on the transects',
    sub:'Colony counts recorded on the same belt transects.',
    html:'<div class="grid-figs">'+
      '<div><div class="text-xs font-medium text-slate-500">Coral density per m²</div>'+svgBarsCI(R.sites, dens, {w:560, h:260, d:2})+'</div>'+
      '<div><div class="text-xs font-medium text-slate-500">Percentage of colonies with fish</div>'+svgBarsCI(R.sites, inh, {w:560, h:260, d:1, unit:'%'})+'</div></div>'};
}

function sectionTraits(R){
  const chart = (key, title, order, colorOf) => {
    const cats = new Set(); R.sites.forEach(s=>Object.keys(R.comp[key][s]).forEach(v=>cats.add(v)));
    let list = order ? order.filter(o=>cats.has(o[0])) : [...cats].sort().map(v=>[v,v]);
    [...cats].forEach(v=>{ if(!list.some(l=>l[0]===v)) list.push([v, v==='__none'?'Not in the species list':v]); });
    const series = list.map((l,i)=>({name:l[1], color:(colorOf&&colorOf[l[0]])||PAL[i%PAL.length],
      values:R.sites.map(s=>R.comp[key][s][l[0]]||0)}));
    return '<div><div class="text-xs font-medium text-slate-500">'+esc(title)+'</div>'+
      svgStacked(R.sites, series, {w:560, h:280, pct:true, fmt:v=>fx(v,1)})+'</div>';
  };
  return {id:'s-traits', title:'6. Diet, habitat and schooling',
    sub:'The share of the individuals counted, by what the species list says about each species.',
    html:'<div class="grid-figs">'+chart('diet','Diet', DIETS, DIET_COLOR)+chart('hab','Habitat')+chart('sch','Schooling')+'</div>'};
}

function sectionDiversity(R, P){
  const rich = [{name:String(R.year), color:'var(--s1)', values:R.sites.map(s=>({mean:R.diversity[s].richness, ci:null}))}];
  const eff  = [{name:String(R.year), color:'var(--s1)', values:R.sites.map(s=>R.diversity[s].eff)}];
  if (P){
    rich.push({name:String(P.year), color:'var(--prev)', values:R.sites.map(s=>P.diversity[s]?{mean:P.diversity[s].richness, ci:null}:null)});
    eff.push({name:String(P.year), color:'var(--prev)', values:R.sites.map(s=>P.diversity[s]?P.diversity[s].eff:null)});
  }
  return {id:'s-div', title:'7. Species richness and diversity',
    sub:'Richness is every entry seen at the site; the effective number of species is exp(H′), '+
        'the Shannon diversity of a transect expressed as a number of equally common species (Jost 2006), averaged over transects.',
    html:'<div class="grid-figs">'+
      '<div><div class="text-xs font-medium text-slate-500">Species richness at the site</div>'+svgBarsCI(R.sites, rich, {w:560, h:260, d:0})+'</div>'+
      '<div><div class="text-xs font-medium text-slate-500">Effective number of species per transect</div>'+svgBarsCI(R.sites, eff, {w:560, h:260, d:1})+'</div></div>'};
}

function sectionCharacter(R){
  const cols = R.sites.concat(['Eilat']);
  const head = [{label:'', cls:'lbl'}].concat(cols.map(c=>({label:c, cls:'num'})));
  const dom = (c,k)=>{ const d=R.dominant[c][k]; return d ? {v:d.name, csv:d.name, tip:fx(d.dens*100,1)+' per 100 m²'} : {v:''}; };
  const rows = [
    {cells:[{v:'Dominant diet', cls:'lbl'}].concat(cols.map(c=>dom(c,'diet')))},
    {cells:[{v:'Dominant habitat', cls:'lbl'}].concat(cols.map(c=>dom(c,'hab')))},
    {cells:[{v:'Dominant schooling', cls:'lbl'}].concat(cols.map(c=>dom(c,'sch')))},
    {cells:[{v:'Dominant family', cls:'lbl'}].concat(cols.map(c=>dom(c,'family')))},
    {cells:[{v:'Dominant species', cls:'lbl'}].concat(cols.map(c=>dom(c,'species')))},
    {cells:[{v:'Species richness', cls:'lbl'}].concat(cols.map((c,i)=>cell(R.diversity[c].richness, null)))},
    {cells:[{v:'Effective number of species', cls:'lbl'}].concat(cols.map((c,i)=>cell(R.diversity[c].eff, 2)))},
    {cells:[{v:'Fish density per m²', cls:'lbl'}].concat(cols.map((c,i)=>cell(R.sample[c].dens, 1)))},
  ];
  return {id:'s-character', title:'8. What characterises each site', table:'t-character',
    sub:'"Dominant" is the category with the highest mean density at that site.',
    html: gridTable('t-character','site characterisation '+R.year, head, rows)};
}

function sectionRare(R){
  const cols = R.sites;
  const ind = cols.map(s=>({name:s, color:siteColor[s], pts:R.rare[s].ind}));
  const samp = cols.map(s=>({name:s, color:siteColor[s], pts:R.rare[s].samp}));
  const A = [0,0.25,0.5,1,2,4,8,16,32,64,Infinity];
  const renyi = cols.map(s=>({name:s, color:siteColor[s],
    pts:R.rare[s].renyi.map((v,i)=>v==null?null:[i,v]).filter(Boolean)}));
  const head = [{label:'Site', cls:'lbl'},{label:'Fish counted', cls:'num'},{label:'Entries seen', cls:'num'},
    {label:'Seen once', cls:'num'},{label:'Seen twice', cls:'num'},{label:'Sample coverage', cls:'num'},
    {label:'Entries at '+big(R.rareCommon.minN)+' fish', cls:'num'},{label:'Entries at '+R.rareCommon.minT+' transects', cls:'num'}];
  const rows = cols.concat(['Eilat']).map(s=>{ const r=R.rare[s];
    return {cells:[{v:s, cls:'lbl'},{v:big(r.N)},{v:r.S},{v:r.f1},{v:r.f2},
      {v:r.coverage==null?'':fx(r.coverage,4), tip:'Chao and Jost 2012: the chance that the next fish belongs to an entry already seen'},
      {v:r.atMinN==null?'':fx(r.atMinN,1)},{v:r.atMinT==null?'':fx(r.atMinT,1)}]}; });
  return {id:'s-rare', title:'9. Rarefaction and sample coverage', table:'t-rare',
    sub:'Interpolation curves only; iNEXT extrapolation is not reproduced here.',
    html:'<div class="grid-figs">'+
      '<div><div class="text-xs font-medium text-slate-500">Entries against fish counted</div>'+svgLines(ind,{w:560, h:260, xlabel:'individuals'})+'</div>'+
      '<div><div class="text-xs font-medium text-slate-500">Entries against transects sampled</div>'+svgLines(samp,{w:560, h:260, xlabel:'transects'})+'</div>'+
      '<div><div class="text-xs font-medium text-slate-500">Rényi profiles</div>'+
        svgLines(renyi,{w:560, h:260, xlabel:'alpha', xmax:10, xticks:A.map((a,i)=>[i, a===Infinity?'inf':String(a)])})+'</div>'+
      '</div><div class="fig">'+gridTable('t-rare','rarefaction and coverage '+R.year, head, rows)+'</div>'};
}

function dataNotes(R){
  const txs = TX.filter(t=>t.year===R.year && state.sites.has(t.site));
  const rows = [];
  txs.forEach(t=>OBS_BY_TX[t.i].forEach(o=>rows.push(o)));
  const kept = rows.filter(keep);
  const n = a => big(a.reduce((x,o)=>x+o.n,0));
  const notes = [];
  const noEntry = kept.filter(o=>o.kind!=='entry');
  if (noEntry.length) notes.push(noEntry.length+' rows ('+n(noEntry)+' fish) are not a species-list entry: '+
    'family groups, "Other" and unidentified juveniles. They count as fish, and the "Species richness and diversity" choice decides whether they count as entries.');
  const noAJ = kept.filter(o=>o.aj!=='A'&&o.aj!=='J');
  if (noAJ.length) notes.push(noAJ.length+' rows ('+n(noAJ)+' fish) carry no adult or juvenile code and are left out of the juvenile share.');
  const noC = txs.filter(t=>!R.T[t.i].hasC);
  if (noC.length) notes.push(noC.length+' transect(s) have no cryptic pass recorded: '+noC.map(t=>t.id).join(', ')+
    '. The cryptic area of the year ('+R.std.C+' m²) is assumed for the area totals.');
  const noCoral = txs.filter(t=>!R.CT[t.id]);
  if (noCoral.length) notes.push(noCoral.length+' transect(s) have no coral count: '+noCoral.map(t=>t.id).join(', ')+'.');
  // a transect should carry exactly one "corals with fish" row and one "corals without fish" row.
  // Where one is missing the transect scores 100 or 0 per cent inhabited, which is what makes this
  // worth saying out loud rather than leaving inside a site mean.
  const odd = txs.filter(t=>R.CT[t.id] && (R.CT[t.id].rows.W !== 1 || R.CT[t.id].rows.O !== 1));
  if (odd.length) notes.push(odd.length+' transect(s) do not carry exactly one "corals with fish" row and one '+
    '"corals without fish" row: '+odd.map(t=>t.id+' ('+R.CT[t.id].rows.W+' with, '+R.CT[t.id].rows.O+' without)').join(', ')+
    '. Where a category is missing the transect comes out at 100% or 0% inhabited; where there are two, the counts are added. '+
    'In each case the neighbouring transect has the opposite irregularity, so this looks like a numbering question.');
  ['diet','hab','sch'].forEach(k=>{ const miss = kept.filter(o=>!trait(o,k));
    if (miss.length) notes.push(miss.length+' rows ('+n(miss)+' fish) have no '+
      ({diet:'diet', hab:'habitat', sch:'schooling'})[k]+' in the species list.'); });
  const schools = kept.filter(o=>o.family==='Atherinidae'||o.family==='Caesionidae');
  if (schools.length) notes.push(schools.length+' pelagic school rows ('+n(schools)+' fish, Atherinidae and Caesionidae). '+
    'One school moves a site mean a long way - the first analysis choice decides whether they are counted.');
  const tx1 = txs.length, obs1 = kept.length;
  notes.unshift(tx1+' transects, '+obs1+' observation rows, '+n(kept)+' fish, '+
    R.sites.length+' sites, dates '+[...new Set(txs.map(t=>t.date))].sort().join(', ')+'.');
  return notes;
}

function sectionNotes(R){
  const notes = dataNotes(R);
  const choices = CHOICES.map(c=>{ const cur=c.opts.find(o=>o[0]===state[c.k]);
    return '<li><b>'+esc(c.label)+':</b> '+esc(cur?cur[1]:state[c.k])+'<div class="why">'+esc(c.why)+'</div></li>'; }).join('');
  const outOfScope = ['PERMANOVA and pairwise Adonis','NMDS ordination','SIMPER','Kruskal-Wallis and Dunn post-hoc tests',
    'Chi-squared tests of independence','iNEXT extrapolation beyond the observed sample','envfit of environmental variables']
    .map(s=>'<li>'+esc(s)+'</li>').join('');
  return {id:'s-notes', title:'10. Definitions and data notes',
    sub:'Everything this page assumes, in one place.',
    html:
      '<h3 class="font-semibold text-sm mt-1">How each number is made</h3>'+
      '<ul class="mt-1 text-sm text-slate-600 list-disc list-inside space-y-1">'+
      '<li>A transect is one belt: transient fish over '+R.std.T+' m², cryptic fish over '+R.std.C+' m² in '+R.year+'.</li>'+
      '<li><span class="formula">density of a transect = sum over its rows of count / area</span>, so a transient row is divided by '+R.std.T+' and a cryptic row by '+R.std.C+'.</li>'+
      '<li><span class="formula">site value = mean over the transects of the site</span>, and the interval is <span class="formula">t(0.975, n-1) × sd / √n</span>, the 95% confidence interval of the mean.</li>'+
      '<li>Species richness counts the distinct entries seen at the site; the effective number of species is exp(H′) per transect, averaged.</li>'+
      '<li>Sample coverage follows Chao and Jost 2012; the rarefaction curves are interpolation only.</li>'+
      '<li>Nothing on this page is typed in: every number is computed from the observation rows in the database.</li></ul>'+
      '<h3 class="font-semibold text-sm mt-3">The analysis choices in force</h3>'+
      '<ul class="mt-1 text-sm text-slate-600 list-disc list-inside space-y-1">'+choices+'</ul>'+
      '<h3 class="font-semibold text-sm mt-3">What the data says about '+R.year+'</h3>'+
      '<ul class="mt-1 text-sm text-slate-600 list-disc list-inside space-y-1">'+notes.map(t=>'<li>'+esc(t)+'</li>').join('')+'</ul>'+
      '<h3 class="font-semibold text-sm mt-3">Not on this page - these belong in R</h3>'+
      '<ul class="mt-1 text-sm text-slate-600 list-disc list-inside space-y-1">'+outOfScope+'</ul>'};
}

// ================= controls =================
function buildControls(){
  $('c-year').innerHTML = YEARS.map(y=>'<option value="'+y+'">'+y+'</option>').join('');
  $('c-sites').innerHTML = SITES.map(s=>'<label class="chip"><input type="checkbox" value="'+esc(s)+'">'+esc(s)+'</label>').join('');
  $('choices-list').innerHTML = CHOICES.map(c=>
    '<div class="opt"><div class="text-xs font-medium text-slate-600">'+esc(c.label)+'</div>'+
    '<div class="flex flex-wrap gap-1.5 mt-1">'+c.opts.map(o=>
      '<label class="chip"><input type="radio" name="ch-'+c.k+'" value="'+esc(o[0])+'">'+esc(o[1])+'</label>').join('')+
    '</div><div class="why">'+esc(c.why)+'</div></div>').join('');

  document.querySelectorAll('#c-sites input').forEach(i=>i.onchange=()=>{
    const on = [...document.querySelectorAll('#c-sites input:checked')].map(x=>x.value);
    if (!on.length){ i.checked = true; on.push(i.value); }     // never leave the page with nothing to show
    state.sites = new Set(on); render(); });
  document.querySelectorAll('#choices-list input').forEach(i=>i.onchange=()=>{ state[i.name.slice(3)] = i.value; render(); });
  document.querySelectorAll('input[name="c-unit"]').forEach(i=>i.onchange=()=>{ state.unit = +i.value; render(); });
  $('c-year').onchange = ()=>{ state.year = +$('c-year').value; render(); };
  $('c-prev').onchange = ()=>{ state.prev = $('c-prev').checked; render(); };
  $('c-thr').onchange = ()=>{ const v = parseFloat($('c-thr').value);
    state.thr = (isFinite(v) && v >= 0) ? v/state.unit : 0; render(); };
  // the year you are looking at is not a "default" to be taken away from you - everything else goes back
  $('c-reset').onclick = ()=>{ const y = state.year; resetState(); state.year = y; render(); };
  $('c-print').onclick = ()=>window.print();
}
function syncControls(){
  $('c-year').value = String(state.year);
  document.querySelectorAll('#c-sites input').forEach(i=>i.checked = state.sites.has(i.value));
  $('c-prev').checked = !!state.prev;
  document.querySelectorAll('input[name="c-unit"]').forEach(i=>i.checked = (+i.value === state.unit));
  $('c-thr').value = String(+(state.thr*state.unit).toFixed(4));
  $('c-thr-unit').textContent = state.unit===100 ? 'per 100 m²' : 'per m²';
  document.querySelectorAll('#choices-list input').forEach(i=>i.checked = (state[i.name.slice(3)] === i.value));
  const changed = CHOICES.filter(c=>state[c.k] !== DEFAULTS[c.k]).length;
  $('choices-state').textContent = changed ? '(' + changed + ' changed from the default)' : '(all at their defaults)';
}

// ================= render =================
function render(){
  syncControls();
  const R = compute(state.year), box = $('sections');
  if (!R){
    box.innerHTML = '<section class="card"><p class="text-sm text-slate-500">No belt transects for '+
      state.year+' at the sites chosen.</p></section>';
    $('c-nav').innerHTML = ''; return;
  }
  const py = prevYear(state.year);
  const P = (state.prev && py) ? compute(py) : null;
  const secs = [sectionSample(R,P), sectionFamilies(R), sectionTop(R), sectionJuveniles(R), sectionCorals(R),
                sectionTraits(R), sectionDiversity(R,P), sectionCharacter(R), sectionRare(R), sectionNotes(R)];
  box.innerHTML = secs.map(s=>'<section class="card" id="'+s.id+'">'+
    '<div class="flex items-baseline gap-3 flex-wrap"><h2>'+esc(s.title)+'</h2>'+
    (s.table ? '<button class="ml-auto no-print px-2 py-1 text-xs bg-slate-100 border border-slate-300 rounded" data-csv="'+
               s.table+'">Export CSV</button>' : '')+'</div>'+
    (s.sub ? '<p class="sub">'+s.sub+'</p>' : '')+s.html+'</section>').join('');
  $('c-nav').innerHTML = secs.map(s=>'<a class="underline" href="#'+s.id+'">'+esc(s.title)+'</a>').join('');
  document.querySelectorAll('[data-csv]').forEach(b=>b.onclick=()=>exportCSV(b.dataset.csv));
  $('print-summary').textContent = 'Belt transects, '+state.year+', '+R.sites.join(', ')+'. '+
    R.sample.Eilat.n+' transects, '+big(R.sample.Eilat.fish)+' fish.';
}

function exportCSV(id){
  const t = TABLES[id]; if (!t) return;
  const q = v => { v = (v===null||v===undefined) ? '' : String(v);
                   return /[",\n]/.test(v) ? '"'+v.replace(/"/g,'""')+'"' : v; };
  const csv = [t.head.map(q).join(',')].concat(t.rows.map(r=>r.map(q).join(','))).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿'+csv], {type:'text/csv;charset=utf-8'}));
  a.download = ('fish_'+t.name).replace(/[^a-z0-9]+/gi,'_').replace(/^_+|_+$/g,'')+'.csv';
  a.click();
}

// one tooltip for every chart
const onTipMove = e=>{
  const tip = $('tip');
  const el = (e.target && e.target.closest) ? e.target.closest('[data-t]') : null;
  if (!el){ tip.style.display = 'none'; return; }
  tip.textContent = el.getAttribute('data-t');
  tip.style.display = 'block';
  tip.style.left = Math.min(e.clientX+14, window.innerWidth-tip.offsetWidth-8)+'px';
  tip.style.top = Math.max(8, e.clientY-tip.offsetHeight-14)+'px';
};
document.addEventListener('mousemove', onTipMove);

buildControls();
render();
return () => { document.removeEventListener('mousemove', onTipMove); };
}

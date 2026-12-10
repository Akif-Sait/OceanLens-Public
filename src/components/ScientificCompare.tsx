import { useEffect, useState } from 'react';
import { AlertTriangle, Download, Loader2 } from 'lucide-react';
import { scientificApi, type ObservationSummary, type ProfileComparison, type ProfileSeries, type ScientificDataset } from '../services/scientificApi';

export function ScientificCompare({ initialObservationId }: { initialObservationId?: string }) {
  const [dataset, setDataset] = useState<ScientificDataset | null>(null);
  const [observations, setObservations] = useState<ObservationSummary[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [comparison, setComparison] = useState<ProfileComparison | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadingObservations, setLoadingObservations] = useState(true);
  const [loadingComparison, setLoadingComparison] = useState(false);
  useEffect(() => { scientificApi.datasets().then(([value]) => setDataset(value)).catch((reason) => setError(reason.message)); }, []);
  useEffect(() => {
    if (!dataset) return;
    setLoadingObservations(true);
    setError(null);
    scientificApi.observations(dataset.id).then((items) => {
      setObservations(items);
      setSelectedId(items.some((item) => item.id === initialObservationId) ? initialObservationId! : items[0]?.id ?? '');
    }).catch((reason) => setError(reason.message)).finally(() => setLoadingObservations(false));
  }, [dataset, initialObservationId]);
  useEffect(() => {
    if (!dataset || !selectedId) { setComparison(null); return; }
    setLoadingComparison(true);
    setComparison(null);
    setError(null);
    scientificApi.comparison(dataset.id, selectedId).then(setComparison).catch((reason) => setError(reason.message)).finally(() => setLoadingComparison(false));
  }, [dataset, selectedId]);

  const exportComparison = () => {
    if (!comparison) return;
    const blob = new Blob([JSON.stringify(comparison, null, 2)], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `${comparison.observation.id}-comparison.json`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  return <main className="absolute inset-x-0 top-[68px] bottom-0 z-10 flex flex-col overflow-hidden border-t border-[#24394a] bg-[#07121e] text-[#e9f1f7]">
    <div className="flex min-h-0 flex-1">
      <aside className="flex w-[300px] shrink-0 flex-col border-r border-[#24394a] bg-[#0d1d2b] p-4">
        <div className="flex items-end justify-between"><div><h1 className="text-lg font-semibold">Observation profiles</h1><p className="mt-1 text-xs text-[#9db1c2]">Real casts nearest the analysis time.</p></div><span className="font-mono text-xs text-[#f4b860]">{observations.length}</span></div>
        <div className="mt-4 min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">{loadingObservations ? <div className="flex items-center justify-center py-12 text-xs text-[#8da4b4]"><Loader2 className="mr-2 animate-spin" size={15}/>Loading OSMC profiles…</div> : observations.length === 0 ? <div className="rounded-xl border border-dashed border-[#40576a] px-4 py-10 text-center text-xs leading-5 text-[#8da4b4]">No depth profiles overlap this dataset and timestamp. Nothing synthetic has been substituted.</div> : observations.map((item) => <button key={item.id} onClick={() => setSelectedId(item.id)} className={`w-full rounded-lg border p-3 text-left transition ${selectedId === item.id ? 'border-[#36d9cc] bg-[#133241] shadow-[inset_3px_0_0_#36d9cc]' : 'border-[#24394a] bg-[#0a1723] hover:border-[#3d5d71]'}`}><div className="truncate font-mono text-xs text-[#f4b860]">● {item.id.replace(/^osmc-/, '').replace(/-\d{8}T\d{4}$/, '')}</div><div className="mt-1 text-[11px] text-[#9db1c2]">{item.latitude.toFixed(2)}°, {item.longitude.toFixed(2)}° · {item.max_depth_m.toFixed(0)} m</div><div className="mt-2 flex justify-between text-[9px] uppercase tracking-[0.08em] text-[#6f8799]"><span>{item.platform_type}</span><span>{new Date(item.observed_at).toLocaleDateString()}</span></div></button>)}</div>
      </aside>
      <section className="min-w-0 flex-1 overflow-y-auto p-5">
        <div className="flex items-start justify-between"><div><h2 className="text-2xl font-semibold">Check the model against the ocean</h2><p className="mt-1 text-xs text-[#9db1c2]">Values are collocated and residuals are calculated by the API.</p></div><button onClick={exportComparison} disabled={!comparison} className="flex items-center gap-2 rounded-lg bg-[#36d9cc] px-4 py-2 text-xs font-semibold text-[#041116] disabled:opacity-40"><Download size={15}/>Export evidence</button></div>
        {error ? <div className="mt-10 rounded-xl border border-red-400/25 bg-red-400/5 p-5 text-sm text-red-200">Comparison unavailable: {error}</div> : loadingComparison ? <div className="mt-24 flex justify-center text-[#9db1c2]"><Loader2 className="mr-2 animate-spin"/>Collocating profile…</div> : comparison ? <><div className="mt-5 rounded-lg border border-[#365267] bg-[#0b1c29] px-3 py-2 text-[11px] leading-5 text-[#91a9b8]">Amber is the complete, unsmoothed measured cast. Turquoise markers are evaluated only at the <b className="text-[#d8e7ee]">{comparison.model_temperature.depth_m.length} downloaded Copernicus depth level{comparison.model_temperature.depth_m.length === 1 ? '' : 's'}</b>; they are intentionally not joined because missing model depths are not invented. Salinity can contain genuine subsurface maxima, minima, and water-mass intrusions.</div><DepthEvidence comparison={comparison}/><div className="mt-4 grid grid-cols-2 gap-4"><ProfileChart title="Potential temperature" observed={comparison.observed_temperature} model={comparison.model_temperature}/><ProfileChart title="Practical salinity" observed={comparison.observed_salinity} model={comparison.model_salinity}/></div><div className="mt-4 grid grid-cols-2 gap-4"><ResidualChart title="Temperature residual" series={comparison.temperature_residual}/><ResidualChart title="Salinity residual" series={comparison.salinity_residual}/></div></> : !loadingObservations && <div className="mt-24 text-center text-sm text-[#839baa]">Select an available profile to begin.</div>}
      </section>
      <aside className="w-[300px] shrink-0 overflow-y-auto border-l border-[#24394a] bg-[#0b1926] p-4"><h3 className="text-sm font-semibold">Match and quality</h3>{comparison && <><dl className="mt-4 space-y-3 text-xs"><Detail label="Profile" value={comparison.observation.id}/><Detail label="Observation time" value={new Date(comparison.observation.observed_at).toISOString()}/><Detail label="Model time" value={new Date(comparison.model_time).toISOString()}/><Detail label="Time offset" value={`${comparison.time_offset_hours.toFixed(1)} h`}/><Detail label="Nearest grid node" value={`${comparison.distance_km.toFixed(2)} km`}/><Detail label="Valid model levels" value={`${comparison.accepted_samples}`}/><Detail label="Unavailable model levels" value={`${comparison.rejected_samples}`}/><Detail label="QC" value={comparison.observation.qc_status}/><Detail label="Source" value={comparison.observation.source_name}/></dl>{comparison.observation.source_url && <a href={comparison.observation.source_url} target="_blank" rel="noreferrer" className="mt-4 block rounded-lg border border-[#31566d] px-3 py-2 text-center text-[10px] text-[#75e6dd] hover:border-[#53dcd2]">Open authoritative record ↗</a>}<div className="mt-5 flex gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-[11px] leading-5 text-amber-100"><AlertTriangle size={16} className="shrink-0 text-amber-400"/>{comparison.independence_status}</div></>}</aside>
    </div>
  </main>;
}

function DepthEvidence({ comparison }: { comparison: ProfileComparison }) {
  const targets = [0, 250, 1_000, 2_000];
  const tolerances = [10, 75, 150, 250];
  return <div className="mt-4 grid grid-cols-4 gap-3">{targets.map((target, targetIndex) => {
    const candidates = comparison.temperature_residual.depth_m.map((depth, index) => ({ depth, index, distance: Math.abs(depth - target) }));
    const match = candidates.sort((left, right) => left.distance - right.distance)[0];
    const supported = Boolean(match && match.distance <= tolerances[targetIndex]);
    const temperatureError = supported ? comparison.temperature_residual.values[match.index] : null;
    const salinityError = supported ? comparison.salinity_residual.values[match.index] : null;
    return <div key={target} className={`rounded-xl border p-3 ${supported ? 'border-[#2f596b] bg-[#0b1d2a]' : 'border-[#263846] bg-[#091620]'}`}>
      <div className="flex items-center justify-between"><span className="text-xs font-semibold">{target === 0 ? 'Surface' : `${target} m`}</span><span className={`text-[9px] uppercase tracking-[0.1em] ${supported ? 'text-emerald-300' : 'text-[#667d8d]'}`}>{supported ? 'evaluated' : 'not loaded'}</span></div>
      {supported ? <><div className="mt-2 font-mono text-[10px] text-[#91a9b8]">source {match.depth.toFixed(1)} m</div><div className="mt-2 grid grid-cols-2 gap-2 text-[10px]"><span><b className="block text-[#dce8ef]">{temperatureError === null ? '—' : `${Math.abs(temperatureError).toFixed(2)} °C`}</b>temp |error|</span><span><b className="block text-[#dce8ef]">{salinityError === null ? '—' : `${Math.abs(salinityError).toFixed(2)}`}</b>salinity |error|</span></div></> : <p className="mt-2 text-[10px] leading-4 text-[#6f8595]">No downloaded model layer. No accuracy number is fabricated.</p>}
    </div>;
  })}</div>;
}

function ProfileChart({ title, observed, model }: { title: string; observed: ProfileSeries; model: ProfileSeries }) {
  const width = 520, height = 420, left = 54, right = 20, top = 42, bottom = 54;
  const values = [...observed.values, ...model.values].filter((value): value is number => value !== null);
  const dataMin = Math.min(...values), dataMax = Math.max(...values);
  const isSalinity = observed.quantity.toLowerCase().includes('salinity');
  const minimumSpan = isSalinity ? 2 : 5;
  const center = (dataMin + dataMax) / 2;
  const span = Math.max(minimumSpan, (dataMax - dataMin) * 1.18);
  const domainMin = isSalinity ? Math.max(0, center - span / 2) : center - span / 2;
  const domainMax = isSalinity ? Math.min(45, center + span / 2) : center + span / 2;
  const maxDepth = Math.max(...observed.depth_m, ...model.depth_m);
  const x = (value: number) => left + (value - domainMin) / Math.max(0.001, domainMax - domainMin) * (width - left - right);
  const y = (depth: number) => top + depth / maxDepth * (height - top - bottom);
  const observedLine = observed.values.map((value, index) => value === null ? null : `${x(value)},${y(observed.depth_m[index])}`).filter(Boolean).join(' ');
  const ticks = [0, .25, .5, .75, 1];
  const decimals = isSalinity ? 2 : 1;
  return <div className="rounded-xl border border-[#24394a] bg-[#0b1926] p-3"><h3 className="text-center text-sm font-semibold">{title} · {observed.units}</h3><svg viewBox={`0 0 ${width} ${height}`} className="mt-2 w-full"><g stroke="#20384a" strokeWidth="1">{ticks.map((tick) => <g key={`grid-${tick}`}><line x1={left} x2={width-right} y1={y(maxDepth*tick)} y2={y(maxDepth*tick)}/><line x1={x(domainMin+(domainMax-domainMin)*tick)} x2={x(domainMin+(domainMax-domainMin)*tick)} y1={top} y2={height-bottom}/></g>)}</g><line x1={left} y1={top} x2={left} y2={height-bottom} stroke="#7890a2"/><line x1={left} y1={height-bottom} x2={width-right} y2={height-bottom} stroke="#7890a2"/><polyline points={observedLine} fill="none" stroke="#f4b860" strokeOpacity="0.72" strokeWidth="1.4" strokeLinejoin="round"/>{observed.values.map((value, index) => value === null ? null : <circle key={`observed-${index}`} cx={x(value)} cy={y(observed.depth_m[index])} r="1.8" fill="#ffc064"/>)}{model.values.map((value, index) => value === null ? null : <g key={`model-${index}`}><line x1={x(value)-7} x2={x(value)+7} y1={y(model.depth_m[index])} y2={y(model.depth_m[index])} stroke="#36d9cc" strokeWidth="3"/><circle cx={x(value)} cy={y(model.depth_m[index])} r="5" fill="#07121e" stroke="#36d9cc" strokeWidth="3"/></g>)}{ticks.map((tick) => <text key={`depth-${tick}`} x={left-8} y={y(maxDepth*tick)+4} textAnchor="end" fill="#9db1c2" fontSize="11">{Math.round(maxDepth*tick)}</text>)}{ticks.map((tick) => <text key={`value-${tick}`} x={x(domainMin+(domainMax-domainMin)*tick)} y={height-bottom+18} textAnchor="middle" fill="#9db1c2" fontSize="10">{(domainMin+(domainMax-domainMin)*tick).toFixed(decimals)}</text>)}<text x="15" y={height/2} transform={`rotate(-90 15 ${height/2})`} fill="#9db1c2" fontSize="11">Depth · m</text><text x={(left+width-right)/2} y={height-8} textAnchor="middle" fill="#9db1c2" fontSize="10">{observed.quantity}</text></svg><div className="flex justify-center gap-5 text-[10px]"><span className="text-[#36d9cc]">○ Model samples (not interpolated)</span><span className="text-[#f4b860]">━ Measured cast</span></div></div>;
}

function ResidualChart({ title, series }: { title: string; series: ProfileSeries }) {
  const values = series.values.filter((value): value is number => value !== null);
  const magnitude = Math.max(0.1, ...values.map(Math.abs));
  const maxDepth = Math.max(1, ...series.depth_m);
  const x = (depth: number) => 54 + depth / maxDepth * 446;
  const y = (value: number) => 76 - value / magnitude * 48;
  const bias = values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
  const rmse = Math.sqrt(values.reduce((sum, value) => sum + value * value, 0) / Math.max(1, values.length));
  return <div className="rounded-xl border border-[#24394a] bg-[#0b1926] p-4"><div className="flex items-start justify-between"><div><h3 className="text-sm font-semibold">{title}</h3><p className="text-[11px] text-[#9db1c2]">Model − observation · {series.units}</p></div><div className="text-right font-mono text-[10px] text-[#8da4b4]">bias {bias.toFixed(3)}<br/>RMSE {rmse.toFixed(3)}</div></div><svg viewBox="0 0 540 145" className="mt-2 w-full"><line x1="54" x2="500" y1="76" y2="76" stroke="#8fa6b6" strokeDasharray="6 5"/>{series.values.map((value, index) => value === null ? null : <g key={index}><line x1={x(series.depth_m[index])} x2={x(series.depth_m[index])} y1="76" y2={y(value)} stroke="#36d9cc" strokeOpacity="0.5" strokeWidth="2"/><circle cx={x(series.depth_m[index])} cy={y(value)} r="5" fill="#07121e" stroke="#36d9cc" strokeWidth="3"/></g>)}<text x="54" y="134" fill="#9db1c2" fontSize="10">0 m</text><text x="500" y="134" textAnchor="end" fill="#9db1c2" fontSize="10">{Math.round(maxDepth)} m</text><text x="277" y="134" textAnchor="middle" fill="#9db1c2" fontSize="10">depth</text><text x="48" y="32" textAnchor="end" fill="#9db1c2" fontSize="10">+{magnitude.toFixed(2)}</text><text x="48" y="80" textAnchor="end" fill="#9db1c2" fontSize="10">0</text><text x="48" y="128" textAnchor="end" fill="#9db1c2" fontSize="10">−{magnitude.toFixed(2)}</text></svg></div>;
}
function Detail({ label, value }: { label: string; value: string }) { return <div><dt className="text-[#71889a]">{label}</dt><dd className="mt-1 break-words font-mono text-[#d4e0e8]">{value}</dd></div> }

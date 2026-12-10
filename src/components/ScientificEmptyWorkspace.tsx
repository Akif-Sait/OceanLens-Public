import { useEffect, useState } from 'react';
import { Activity, AlertTriangle, CheckCircle2, Cpu, Database, FlaskConical, RadioTower, ShieldCheck, Waves } from 'lucide-react';
import { scientificApi, type InstrumentCatalog, type ModelRunManifest, type ScientificDataset, type ScientificHealth } from '../services/scientificApi';

export function ScientificEmptyWorkspace({ mode }: { mode: 'model-lab' | 'data' }) {
  const isData = mode === 'data';
  const [datasets, setDatasets] = useState<ScientificDataset[]>([]);
  const [instruments, setInstruments] = useState<InstrumentCatalog | null>(null);
  const [health, setHealth] = useState<ScientificHealth | null>(null);
  const [modelRun, setModelRun] = useState<ModelRunManifest | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [warning, setWarning] = useState('');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    setWarning('');
    const load = async () => {
      if (isData) {
        const [healthResult, datasetsResult, instrumentsResult] = await Promise.allSettled([scientificApi.health(), scientificApi.datasets(), scientificApi.instruments()]);
        if (cancelled) return;
        if (datasetsResult.status === 'rejected') throw datasetsResult.reason;
        setDatasets(datasetsResult.value);
        if (healthResult.status === 'fulfilled') setHealth(healthResult.value);
        if (instrumentsResult.status === 'fulfilled') setInstruments(instrumentsResult.value);
        else {
          setInstruments(null);
          setWarning('Observing-network metadata is temporarily unavailable. Dataset provenance remains available.');
        }
      } else {
        const [healthResult, modelResult] = await Promise.allSettled([scientificApi.health(), scientificApi.latestModelRun()]);
        if (cancelled) return;
        if (modelResult.status === 'rejected') throw modelResult.reason;
        setModelRun(modelResult.value);
        if (healthResult.status === 'fulfilled') setHealth(healthResult.value);
        else setWarning('Compute health is unavailable; the saved experiment manifest is still shown.');
      }
    };
    load().catch((reason) => { if (!cancelled) setError(reason instanceof Error ? reason.message : String(reason)); }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [isData, revision]);

  return <main className="absolute inset-x-0 top-[68px] bottom-0 z-10 overflow-y-auto border-t border-[#24394a] bg-[radial-gradient(circle_at_70%_0%,#0c3242_0%,#07121e_42%)] p-7 text-[#e9f1f7]">
    <div className="mx-auto max-w-6xl">
      <div className="flex items-center gap-3">{isData ? <Database className="text-[#36d9cc]"/> : <FlaskConical className="text-[#b8a1ff]"/>}<div><h1 className="text-2xl font-semibold">{isData ? 'Scientific data catalog' : 'Model Lab'}</h1><p className="mt-1 text-sm text-[#9db1c2]">{isData ? 'Operational sources, observing coverage, provenance, and verification assets.' : 'Measured GPU experiments with explicit scientific boundaries.'}</p></div></div>
      {warning && !loading && !error && <div className="mt-5 rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-xs text-amber-100">{warning}</div>}
      {loading ? <LoadingPanel label={isData ? 'Loading catalog and network metadata' : 'Loading experiment manifest'}/> : error ? <ErrorPanel message={error} onRetry={() => setRevision((value) => value + 1)}/> : isData ? <DataCatalog datasets={datasets} instruments={instruments}/> : <ModelLab modelRun={modelRun} health={health}/>}
    </div>
  </main>;
}

function DataCatalog({ datasets, instruments }: { datasets: ScientificDataset[]; instruments: InstrumentCatalog | null }) {
  const operational = datasets.find((dataset) => dataset.origin_kind !== 'synthetic');
  const fixture = datasets.find((dataset) => dataset.origin_kind === 'synthetic');
  return <>
    <div className="mt-7 grid gap-3 sm:grid-cols-3"><Metric label="Mappable platforms" value={instruments?.total.toLocaleString() ?? '—'} detail="official network metadata"/><Metric label="Operational grid" value="481 × 481" detail="Copernicus GLO12 subset"/><Metric label="Analysis depths" value="0.49 / 266 m" detail="current prototype scope"/></div>
    <div className="mt-5 grid gap-4 lg:grid-cols-2">
      <article className="rounded-2xl border border-[#36d9cc]/40 bg-[#0d1d2b]/90 p-5 shadow-[0_20px_60px_rgb(0_0_0_/_24%)]"><div className="flex items-start justify-between gap-4"><div className="flex items-center gap-3"><Waves className="shrink-0 text-[#36d9cc]"/><div><h2 className="font-semibold">Indian Ocean operational analysis</h2><p className="mt-1 text-[11px] text-[#7792a5]">Surface + 266 m · GLOBAL_ANALYSISFORECAST_PHY_001_024</p></div></div><StatusBadge label="SOURCE SNAPSHOT"/></div><p className="mt-4 text-xs leading-5 text-[#a7bbc9]">Temperature, salinity, and eastward/northward currents with native source-grid wet masks. Coast clipping never fills a land or below-seafloor NaN cell.</p><dl className="mt-4 grid grid-cols-2 gap-4 text-xs"><Info label="Source" value={operational?.source_name ?? 'Copernicus Marine'}/><Info label="Valid times" value={String(operational?.times.length ?? 0)}/><Info label="Longitude" value={operational ? `${operational.longitude_range[0]}–${operational.longitude_range[1]}°` : '—'}/><Info label="Latitude" value={operational ? `${operational.latitude_range[0]}–${operational.latitude_range[1]}°` : '—'}/></dl></article>
      <article className="rounded-2xl border border-[#4da3ff]/35 bg-[#0d1d2b]/90 p-5"><div className="flex items-start justify-between gap-4"><div className="flex items-center gap-3"><RadioTower className="text-[#4da3ff]"/><div><h2 className="font-semibold">Global observing network</h2><p className="mt-1 text-[11px] text-[#7792a5]">NDBC + OceanOPS / NOAA OSMC ERDDAP</p></div></div><StatusBadge label="FEDERATED"/></div><div className="mt-4 grid grid-cols-2 gap-2">{instruments?.sources.map((source) => <div key={source.id} className="rounded-lg border border-[#294357] bg-[#071723] p-3"><div className="text-xs font-medium">{source.label}</div><div className="mt-2 flex items-center justify-between font-mono text-[10px]"><span className="text-[#8ca4b4]">{source.count.toLocaleString()} platforms</span><span className={source.status === 'live' ? 'text-emerald-400' : 'text-amber-300'}>{source.status}</span></div></div>)}</div><p className="mt-4 flex items-start gap-2 text-[11px] leading-5 text-[#91a9b8]"><ShieldCheck size={14} className="mt-0.5 shrink-0 text-emerald-400"/>Only records with published coordinates are rendered. Missing locations are never fabricated.</p></article>
      <article className="rounded-2xl border border-[#3b5061] bg-[#0d1d2b]/75 p-5"><div className="flex items-start justify-between"><div><h2 className="font-semibold">{fixture?.title ?? 'Analytical verification fixture'}</h2><p className="mt-1 text-[11px] text-[#7792a5]">Known-answer software test asset</p></div><span className="rounded border border-amber-500/40 px-2 py-1 text-[10px] text-amber-300">SYNTHETIC</span></div><p className="mt-4 text-xs leading-5 text-[#9db1c2]">Retained for interpolation, rendering, API, and solver regression tests. It never silently replaces an unavailable real source.</p></article>
      <article className="rounded-2xl border border-[#3b5061] bg-[#0d1d2b]/75 p-5"><h2 className="font-semibold">Connected platform families</h2><div className="mt-4 flex flex-wrap gap-2">{Object.entries(instruments?.by_type ?? {}).sort((a, b) => b[1] - a[1]).map(([type, count]) => <span key={type} className="rounded-lg border border-[#294357] bg-[#071723] px-2.5 py-2 text-[10px] text-[#a9bdca]">{type.replaceAll('_', ' ')} <b className="ml-1 font-mono text-white">{count}</b></span>)}</div></article>
    </div>
  </>;
}

function ModelLab({ modelRun, health }: { modelRun: ModelRunManifest | null; health: ScientificHealth | null }) {
  if (!modelRun) return <section className="mt-16 rounded-2xl border border-dashed border-[#40576a] bg-[#0b1926] px-8 py-16 text-center"><FlaskConical className="mx-auto text-[#71899b]" size={36}/><h2 className="mt-5 text-lg font-semibold">No experiment manifest</h2><p className="mt-2 text-sm text-[#9db1c2]">The API responded without a recorded run.</p></section>;
  const finalEpoch = modelRun.history.at(-1);
  return <>
    <div className="mt-7 rounded-2xl border border-[#927cff]/35 bg-[linear-gradient(120deg,#101c32,#0a2832)] p-6 shadow-[0_24px_80px_rgb(0_0_0_/_30%)]"><div className="flex flex-wrap items-start justify-between gap-5"><div><div className="flex items-center gap-2 text-[10px] uppercase tracking-[0.18em] text-[#a995ff]"><CheckCircle2 size={14}/>latest recorded run</div><h2 className="mt-2 text-xl font-semibold">{modelRun.model}</h2><p className="mt-2 max-w-2xl text-xs leading-5 text-[#9eb5c4]">One-day residual prediction for temperature, salinity, and horizontal current at two depths. This short run checks the data and compute pipeline; it does not establish forecast skill.</p></div><div className="rounded-xl border border-[#3a596b] bg-[#071521]/80 px-4 py-3"><div className="flex items-center gap-2 text-xs text-[#dceaf1]"><Cpu size={15} className="text-[#36d9cc]"/>{health?.compute.cuda ? 'CUDA available' : modelRun.resolved_device}</div><div className="mt-1 max-w-56 truncate font-mono text-[9px] text-[#7893a4]">{modelRun.gpu_name ?? 'CPU'}</div></div></div></div>
    <div className="mt-5 grid gap-3 sm:grid-cols-4"><Metric label="Training patches" value={modelRun.samples.train_patches.toLocaleString()} detail="chronological train split"/><Metric label="Held-out patches" value={modelRun.samples.validation_patches.toLocaleString()} detail="future timestamps only"/><Metric label="Validation loss" value={finalEpoch?.validation_loss.toFixed(5) ?? '—'} detail="normalized composite"/><Metric label="Epochs" value={String(modelRun.config.epochs)} detail={`${modelRun.config.patch_size}² patches · width ${modelRun.config.width}`}/></div>
    <div className="mt-5 grid gap-4 lg:grid-cols-[1.25fr_.75fr]"><article className="rounded-2xl border border-[#2c4558] bg-[#0c1b29]/90 p-5"><div className="flex items-center gap-2"><Activity size={16} className="text-[#36d9cc]"/><h3 className="font-semibold">Loss trace</h3></div><div className="mt-5 space-y-4">{modelRun.history.map((epoch) => <div key={epoch.epoch}><div className="mb-2 flex justify-between text-[10px]"><span className="text-[#90a8b8]">Epoch {epoch.epoch}</span><span className="font-mono text-[#d9e6ed]">train {epoch.train_loss.toFixed(5)} · validation {epoch.validation_loss.toFixed(5)}</span></div><div className="h-2 overflow-hidden rounded bg-[#152a39]"><div className="h-full rounded bg-[linear-gradient(90deg,#785eff,#36d9cc)]" style={{ width: `${Math.min(100, 42 / epoch.validation_loss)}%` }}/></div></div>)}</div><div className="mt-6 grid gap-2 sm:grid-cols-2">{modelRun.metadata.channel_names.map((channel) => <div key={channel} className="rounded-md border border-[#263f52] bg-[#071521] px-2.5 py-2 font-mono text-[9px] text-[#9fb6c4]">{channel}</div>)}</div></article><article className="rounded-2xl border border-amber-500/25 bg-[#201b12]/65 p-5"><div className="flex items-center gap-2 text-amber-200"><AlertTriangle size={16}/><h3 className="font-semibold">Scientific boundary</h3></div><ul className="mt-4 space-y-3">{modelRun.limitations.map((limitation) => <li key={limitation} className="text-[11px] leading-5 text-[#c5bda9]">{limitation}</li>)}</ul><div className="mt-5 border-t border-amber-500/15 pt-4"><Info label="Data SHA-256" value={`${modelRun.data_sha256.slice(0, 18)}…`}/><div className="mt-3"><Info label="Source" value={modelRun.metadata.source}/></div></div></article></div>
  </>;
}

function Metric({ label, value, detail }: { label: string; value: string; detail: string }) { return <div className="rounded-xl border border-[#2a4355] bg-[#0b1a27]/90 p-4"><div className="text-[10px] uppercase tracking-[0.12em] text-[#718b9d]">{label}</div><div className="mt-2 font-mono text-xl font-semibold text-white">{value}</div><div className="mt-1 text-[10px] text-[#7891a2]">{detail}</div></div> }
function Info({ label, value }: { label: string; value: string }) { return <div><dt className="text-[10px] text-[#71899a]">{label}</dt><dd className="mt-1 break-words font-mono text-[10px] text-[#d4e0e8]">{value}</dd></div> }
function StatusBadge({ label }: { label: string }) { return <span className="shrink-0 rounded border border-emerald-500/35 bg-emerald-500/10 px-2 py-1 text-[9px] font-semibold tracking-[0.08em] text-emerald-300">{label}</span> }
function LoadingPanel({ label }: { label: string }) { return <section className="mt-16 rounded-2xl border border-dashed border-[#40576a] bg-[#0b1926] px-8 py-16 text-center"><Activity className="mx-auto animate-pulse text-[#71899b]" size={36}/><h2 className="mt-5 text-lg font-semibold">{label}</h2><p className="mt-2 text-sm text-[#9db1c2]">Reading the local scientific API.</p></section> }
function ErrorPanel({ message, onRetry }: { message: string; onRetry: () => void }) { return <section className="mt-16 rounded-2xl border border-red-400/30 bg-[#1b1118] px-8 py-12 text-center"><AlertTriangle className="mx-auto text-red-300" size={34}/><h2 className="mt-4 text-lg font-semibold">Scientific API request failed</h2><p className="mx-auto mt-2 max-w-xl break-words text-sm text-[#c6aeb7]">{message}</p><button onClick={onRetry} className="mt-5 rounded-lg border border-red-300/40 px-4 py-2 text-xs text-red-100 hover:bg-red-300/10">Retry request</button></section> }

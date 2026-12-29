import { useEffect, useMemo, useState } from 'react';
import { api, fmtCOP, fmtPct } from '../api';
import LineChart from '../components/LineChart';
import ErrorAlert from '../components/ErrorAlert';

interface Kpis {
  periodo: string;
  actual: Record<string, string>;
  anterior: Record<string, string>;
  variacion: Record<string, number>;
}
interface SerieRow { bucket: string; polizas: string; prima_neta: string; recaudo: string; comision: string }
interface Aseg {
  aseguradora_id: number; aseguradora: string; polizas: string; clientes: string;
  prima_neta: string; recaudo: string; comision: string;
  share_prima_pct: number; siniestros: string; tasa_siniestro_pct: number;
  prima_promedio: number; comision_rate_pct: number;
  prima_anterior: number | null; variacion_prima_pct: number | null;
}
interface Asesor { asesor_id: string; nombre: string; polizas: string; prima_neta: string; recaudo: string; comision: string }
interface Rango { ramo_id: number; ramo: string; polizas: string; prima_neta: string; recaudo: string }
interface MetaCumplimiento {
  meta_id: string; periodo: string; alcance: string; tipo_base: string;
  monto_objetivo: string; real: string; cumplimiento_pct: number;
  semaforo: 'verde' | 'amarillo' | 'naranja' | 'rojo'; brecha: number;
  aseguradora_nombre: string | null; ramo_nombre: string | null; asesor_nombre: string | null;
}
interface Opcion { id: string | number; nombre: string }

interface Drill {
  tipo: 'aseguradora' | 'asesor';
  id: string;
  nombre: string;
}

const PERIODOS = [
  { v: 'semana', l: 'Esta semana' },
  { v: 'mes', l: 'Este mes' },
  { v: 'trimestre', l: 'Este trimestre' },
  { v: 'ano', l: 'Este año' },
];
const GRANULARIDADES = [
  { v: 'dia', l: 'Día' }, { v: 'semana', l: 'Semana' }, { v: 'mes', l: 'Mes' },
];

function Delta({ value }: { value: number }) {
  const up = value >= 0;
  return (
    <span className={`delta ${up ? 'delta-up' : 'delta-down'}`}>
      {up ? '▲' : '▼'} {Math.abs(value).toLocaleString('es-CO')}%
    </span>
  );
}

export default function Dashboard() {
  const [periodo, setPeriodo] = useState('mes');
  const [granularidad, setGranularidad] = useState('mes');
  const [asesorId, setAsesorId] = useState('');
  const [asegId, setAsegId] = useState('');
  const [ramoId, setRamoId] = useState('');

  const [kpis, setKpis] = useState<Kpis | null>(null);
  const [serie, setSerie] = useState<SerieRow[]>([]);
  const [aseguradoras, setAseguradoras] = useState<Aseg[]>([]);
  const [asesores, setAsesores] = useState<Asesor[]>([]);
  const [catalogos, setCatalogos] = useState<{ asesores: Opcion[]; aseguradoras: Opcion[]; ramos: Opcion[] }>({ asesores: [], aseguradoras: [], ramos: [] });
  const [error, setError] = useState('');
  const [drill, setDrill] = useState<Drill | null>(null);
  const [drillData, setDrillData] = useState<DrillData | null>(null);

  // Filtros dimensionales (asesor/aseguradora/ramo) — aplican a todo.
  // El rango de fechas se calcula aparte porque /kpis ya deriva el periodo
  // server-side y necesita ver el periodo ANTERIOR para la variación.
  const dims = useMemo(() => {
    const p = new URLSearchParams();
    if (asesorId) p.set('asesor_id', asesorId);
    if (asegId) p.set('aseguradora_id', asegId);
    if (ramoId) p.set('ramo_id', ramoId);
    return p.toString();
  }, [asesorId, asegId, ramoId]);

  // Rango [desde, hasta] equivalente al "periodo" de KPIs (semana inicia lunes)
  const rango = useMemo(() => {
    const hoy = new Date();
    let desde: Date;
    if (periodo === 'semana') {
      desde = new Date(hoy);
      desde.setDate(hoy.getDate() - ((hoy.getDay() + 6) % 7));
    } else if (periodo === 'trimestre') {
      desde = new Date(hoy.getFullYear(), Math.floor(hoy.getMonth() / 3) * 3, 1);
    } else if (periodo === 'ano') {
      desde = new Date(hoy.getFullYear(), 0, 1);
    } else {
      desde = new Date(hoy.getFullYear(), hoy.getMonth(), 1);
    }
    const iso = (d: Date) => d.toISOString().slice(0, 10);
    return { desde: iso(desde), hasta: iso(hoy) };
  }, [periodo]);

  // dims para KPIs; dims+rango para serie y tablas
  const filtros = dims ? `&${dims}` : '';
  const filtrosRango = `desde=${rango.desde}&hasta=${rango.hasta}${dims ? `&${dims}` : ''}`;

  useEffect(() => {
    Promise.all([
      api<Opcion[]>('/produccion/catalogos/asesores'),
      api<Opcion[]>('/produccion/catalogos/aseguradoras'),
      api<Opcion[]>('/produccion/catalogos/ramos'),
    ]).then(([a, s, r]) => setCatalogos({ asesores: a, aseguradoras: s, ramos: r }))
      .catch(() => {});
  }, []);

  useEffect(() => {
    setError('');
    Promise.all([
      api<Kpis>(`/produccion/kpis?periodo=${periodo}${filtros}`),
      api<{ granularidad: string; data: SerieRow[] }>(`/produccion/serie?granularidad=${granularidad}&${filtrosRango}`),
      api<Aseg[]>(`/produccion/comparativo/aseguradoras?${filtrosRango}`),
      api<Asesor[]>(`/produccion/por-asesor?${filtrosRango}`),
    ]).then(([k, s, a, ase]) => {
      setKpis(k); setSerie(s.data); setAseguradoras(a); setAsesores(ase);
    }).catch((e) => setError(e.message));
  }, [periodo, granularidad, filtros, filtrosRango]);

  // Drill-down: al hacer click en una aseguradora o asesor se carga su detalle
  useEffect(() => {
    if (!drill) { setDrillData(null); return; }
    const param = drill.tipo === 'aseguradora' ? 'aseguradora_id' : 'asesor_id';
    const q = `?${param}=${drill.id}&dias=365`;
    const qb = `?${param}=${drill.id}`;
    const ahora = new Date();
    const periodoActual = `${ahora.getFullYear()}-${String(ahora.getMonth() + 1).padStart(2, '0')}`;
    const metasPromise = drill.tipo === 'asesor'
      ? api<MetaCumplimiento[]>(`/metas/cumplimiento?abiertas=true&periodo=${periodoActual}&asesor_id=${drill.id}`)
      : Promise.resolve([] as MetaCumplimiento[]);
    Promise.all([
      api<{ data: SerieRow[] }>(`/produccion/serie?granularidad=mes${q}`),
      api<Asesor[]>(`/produccion/por-asesor${qb}`),
      api<Rango[]>(`/produccion/por-ramos${qb}`),
      api<Aseg[]>(`/produccion/comparativo/aseguradoras${qb}`),
      metasPromise,
    ]).then(([s, ase, ram, asg, metas]) => {
      setDrillData({ serie: s.data, asesores: ase, ramos: ram, aseguradoras: asg, metas });
    }).catch((e) => setError(e.message));
  }, [drill]);

  const totAsesorPrima = asesores.reduce((a, s) => a + Number(s.prima_neta), 0) || 1;
  const k = kpis?.actual ?? {};
  const v = kpis?.variacion ?? {};

  const exportarAsesores = () => {
    const filas = [
      ['Asesor', 'Polizas', 'Prima neta', 'Recaudo', 'Comision'],
      ...asesores.map((asesor) => [
        asesor.nombre ?? 'Sin asignar', asesor.polizas,
        asesor.prima_neta, asesor.recaudo, asesor.comision,
      ]),
    ];
    const csv = filas.map((fila) => fila.map((valor) => `"${String(valor).replace(/"/g, '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `ranking-asesores-${periodo}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const exportarAseguradoras = () => {
    const filas = [
      ['Aseguradora', 'Polizas', 'Clientes', 'Prima neta', 'Prima promedio', 'Recaudo', 'Comision', 'Comision %', 'Share %', 'Siniestralidad %', 'Variacion prima %'],
      ...aseguradoras.map((a) => [
        a.aseguradora, a.polizas, a.clientes ?? '0', a.prima_neta, a.prima_promedio,
        a.recaudo, a.comision, a.comision_rate_pct, a.share_prima_pct,
        a.tasa_siniestro_pct, a.variacion_prima_pct ?? '',
      ]),
    ];
    const csv = filas.map((fila) => fila.map((valor) => `"${String(valor).replace(/"/g, '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `aseguradoras-${periodo}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const kpiCards = [
    { label: 'Pólizas', valor: k.polizas ?? '0', delta: v.polizas, money: false },
    { label: 'Prima neta', valor: fmtCOP(k.prima_neta), delta: v.prima_neta, money: true },
    { label: 'Recaudo', valor: fmtCOP(k.recaudo), delta: v.recaudo, money: true },
    { label: 'Comisión', valor: fmtCOP(k.comision), delta: v.comision, money: true },
    { label: 'Clientes', valor: k.clientes ?? '0', delta: v.clientes, money: false },
    { label: 'Ticket promedio', valor: fmtCOP(k.ticket_promedio), delta: null, money: true },
  ];

  return (
    <div>
      <div className="page-head">
        <h1>Dashboard de Producción</h1>
        <div className="page-actions">
          <button className="btn-ghost" onClick={exportarAsesores} disabled={asesores.length === 0}>Exportar ranking CSV</button>
          <button className="btn-ghost" onClick={exportarAseguradoras} disabled={aseguradoras.length === 0}>Exportar aseguradoras CSV</button>
        </div>
      </div>

      {/* Filtros: grupo "Tiempo" afecta a todo el dashboard;
          grupo "Dimensión" filtra por asesor/aseguradora/ramo */}
      <div className="filters filters-row">
        <div className="filter-group">
          <span className="filter-label">Periodo (KPIs, gráfica y tablas)</span>
          <select value={periodo} onChange={(e) => setPeriodo(e.target.value)}>
            {PERIODOS.map((p) => <option key={p.v} value={p.v}>{p.l}</option>)}
          </select>
        </div>
        <div className="filter-group">
          <span className="filter-label">Agrupar gráfica por</span>
          <select value={granularidad} onChange={(e) => setGranularidad(e.target.value)}>
            {GRANULARIDADES.map((g) => <option key={g.v} value={g.v}>{g.l}</option>)}
          </select>
        </div>
        <div className="filter-group">
          <span className="filter-label">Asesor</span>
          <select value={asesorId} onChange={(e) => setAsesorId(e.target.value)}>
            <option value="">Todos</option>
            {catalogos.asesores.map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
          </select>
        </div>
        <div className="filter-group">
          <span className="filter-label">Aseguradora</span>
          <select value={asegId} onChange={(e) => setAsegId(e.target.value)}>
            <option value="">Todas</option>
            {catalogos.aseguradoras.map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
          </select>
        </div>
        <div className="filter-group">
          <span className="filter-label">Ramo</span>
          <select value={ramoId} onChange={(e) => setRamoId(e.target.value)}>
            <option value="">Todos</option>
            {catalogos.ramos.map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}
          </select>
        </div>
      </div>

      {error && <ErrorAlert message={error} />}

      {/* KPIs con variación */}
      <div className="cards">
        {kpiCards.map((c) => (
          <div key={c.label} className="card kpi-card">
            <span className="card-label">{c.label}</span>
            <strong>{c.valor}</strong>
            {c.delta !== null && c.delta !== undefined && (
              <div className="kpi-delta"><Delta value={c.delta} /> <span className="muted small">vs periodo anterior</span></div>
            )}
          </div>
        ))}
      </div>

      {/* Gráfico de líneas: prima neta / recaudo / comisión */}
      <section className="panel">
        <h2>Producción por {granularidad === 'dia' ? 'día' : granularidad === 'semana' ? 'semana' : 'mes'}</h2>
        {serie.length > 0 ? (
          <LineChart
            labels={serie.map((s) =>
              granularidad === 'mes'
                ? new Date(s.bucket).toLocaleDateString('es-CO', { month: 'short', year: '2-digit' })
                : new Date(s.bucket).toLocaleDateString('es-CO', { day: '2-digit', month: 'short' }))}
            data={serie.map((s) => ({ prima_neta: Number(s.prima_neta), recaudo: Number(s.recaudo), comision: Number(s.comision) }))}
            series={[
              { key: 'prima_neta', label: 'Prima neta', color: '#c9a227', format: fmtCOP },
              { key: 'recaudo', label: 'Recaudo', color: '#3b82f6', format: fmtCOP },
              { key: 'comision', label: 'Comisión', color: '#22c55e', format: fmtCOP },
            ]}
            height={260}
          />
        ) : <p className="muted">Sin datos en el rango.</p>}
      </section>

      <div className="grid-2">
        {/* Tablero de aseguradoras */}
        <section className="panel">
          <h2>Tablero de aseguradoras</h2>
          <table className="table">
            <thead><tr>
              <th>Aseguradora</th><th>Pólizas</th><th>Prima neta</th><th>Δ vs ant.</th>
              <th>Ticket prom.</th><th>Comisión</th><th>Share</th><th>Siniestr.</th>
            </tr></thead>
            <tbody>
              {aseguradoras.map((a) => (
                <tr key={a.aseguradora_id} className="clickable"
                    onClick={() => setDrill({ tipo: 'aseguradora', id: String(a.aseguradora_id), nombre: a.aseguradora })}>
                  <td>{a.aseguradora}</td>
                  <td>{a.polizas}</td>
                  <td>{fmtCOP(a.prima_neta)}</td>
                  <td>{a.variacion_prima_pct === null ? <span className="muted small">—</span> : <Delta value={a.variacion_prima_pct} />}</td>
                  <td>{fmtCOP(a.prima_promedio)}</td>
                  <td>{fmtCOP(a.comision)} <span className="muted small">({fmtPct(a.comision_rate_pct)})</span></td>
                  <td>
                    <div className="share-cell">
                      <div className="bar-track"><div className="bar-fill" style={{ width: `${a.share_prima_pct}%` }} /></div>
                      <span className="small">{fmtPct(a.share_prima_pct)}</span>
                    </div>
                  </td>
                  <td>{fmtPct(a.tasa_siniestro_pct)}</td>
                </tr>
              ))}
              {aseguradoras.length === 0 && <tr><td colSpan={8} className="muted">Sin datos.</td></tr>}
            </tbody>
          </table>
        </section>

        {/* Por asesor */}
        <section className="panel">
          <h2>Producción por asesor</h2>
          {(() => {
            const maxA = Math.max(...asesores.map((a) => Number(a.prima_neta)), 1);
            return asesores.map((a) => (
              <div key={a.asesor_id ?? a.nombre}
                   className={`bar-row clickable ${drill?.tipo === 'asesor' && drill.id === a.asesor_id ? 'drill-active' : ''}`}
                   onClick={() => a.asesor_id && setDrill({ tipo: 'asesor', id: a.asesor_id, nombre: a.nombre ?? 'Sin asignar' })}>
                <span className="bar-label">{a.nombre ?? 'Sin asignar'}</span>
                <div className="bar-track">
                  <div className="bar-fill" style={{ width: `${(Number(a.prima_neta) / maxA) * 100}%` }} />
                </div>
                <span className="bar-value">{fmtCOP(a.prima_neta)} <em className="legend-pct">{fmtPct((Number(a.prima_neta) / totAsesorPrima) * 100)}</em></span>
              </div>
            ));
          })()}
          {asesores.length === 0 && <p className="muted">Sin datos todavía.</p>}
        </section>
      </div>

      {/* Drill-down dinámico */}
      {drill && (
        <section className="panel drilldown">
          <div className="page-head">
            <h2>Detalle: {drill.nombre}</h2>
            <button className="btn-ghost" onClick={() => setDrill(null)}>✕ Cerrar</button>
          </div>
          {!drillData ? <p className="muted">Cargando detalle…</p> : (
            <DrillContent drill={drill} data={drillData} />
          )}
        </section>
      )}
    </div>
  );
}

function DrillContent({ drill, data }: { drill: Drill; data: DrillData }) {
  const totPolizas = data.serie.reduce((a, s) => a + Number(s.polizas), 0);
  const totPrima = data.serie.reduce((a, s) => a + Number(s.prima_neta), 0);
  const totRecaudo = data.serie.reduce((a, s) => a + Number(s.recaudo), 0);
  const totComision = data.serie.reduce((a, s) => a + Number(s.comision), 0);
  const maxR = Math.max(...data.ramos.map((r) => Number(r.prima_neta)), 1);

  return (
    <div>
      <div className="cards cards-sm">
        <div className="card"><span className="card-label">Pólizas (12m)</span><strong>{totPolizas}</strong></div>
        <div className="card"><span className="card-label">Prima neta</span><strong>{fmtCOP(totPrima)}</strong></div>
        <div className="card"><span className="card-label">Recaudo</span><strong>{fmtCOP(totRecaudo)}</strong></div>
        <div className="card"><span className="card-label">Comisión</span><strong>{fmtCOP(totComision)}</strong></div>
      </div>

      <div className="grid-2">
        <div>
          <h2>Prima neta y recaudo mensual</h2>
          <LineChart
            labels={data.serie.map((s) => new Date(s.bucket).toLocaleDateString('es-CO', { month: 'short' }))}
            data={data.serie.map((s) => ({ prima_neta: Number(s.prima_neta), recaudo: Number(s.recaudo) }))}
            series={[
              { key: 'prima_neta', label: 'Prima neta', color: '#c9a227', format: fmtCOP },
              { key: 'recaudo', label: 'Recaudo', color: '#3b82f6', format: fmtCOP },
            ]}
            height={180}
          />
        </div>
        <div>
          <h2>Por ramo</h2>
          {data.ramos.map((r) => (
            <div key={r.ramo_id} className="bar-row">
              <span className="bar-label">{r.ramo}</span>
              <div className="bar-track"><div className="bar-fill" style={{ width: `${(Number(r.prima_neta) / maxR) * 100}%` }} /></div>
              <span className="bar-value">{fmtCOP(r.prima_neta)} <em className="legend-pct">{totPrima > 0 ? fmtPct((Number(r.prima_neta) / totPrima) * 100) : '0%'}</em></span>
            </div>
          ))}
          {data.ramos.length === 0 && <p className="muted">Sin datos por ramo.</p>}
        </div>
      </div>

      {drill.tipo === 'aseguradora' ? (
        <div>
          <h2>Quién vendió ({drill.nombre})</h2>
          <table className="table">
            <thead><tr><th>Asesor</th><th>Pólizas</th><th>Prima neta</th><th>Share</th><th>Recaudo</th><th>Comisión</th></tr></thead>
            <tbody>
              {(() => {
                const totA = data.asesores.reduce((a, s) => a + Number(s.prima_neta), 0) || 1;
                return data.asesores.map((a) => (
                  <tr key={a.asesor_id ?? a.nombre}>
                    <td>{a.nombre ?? 'Sin asignar'}</td><td>{a.polizas}</td>
                    <td>{fmtCOP(a.prima_neta)}</td>
                    <td>{fmtPct((Number(a.prima_neta) / totA) * 100)}</td>
                    <td>{fmtCOP(a.recaudo)}</td><td>{fmtCOP(a.comision)}</td>
                  </tr>
                ));
              })()}
              {data.asesores.length === 0 && <tr><td colSpan={5} className="muted">Sin ventas registradas.</td></tr>}
            </tbody>
          </table>
        </div>
      ) : (
        <div>
          <h2>Metas activas ({drill.nombre})</h2>
          {data.metas.length > 0 ? (
            <div className="grid-2">
              {data.metas.map((meta) => {
                const descripcion = [meta.asesor_nombre, meta.aseguradora_nombre, meta.ramo_nombre].filter(Boolean).join(' · ') || 'Meta global';
                const color = `var(--semaforo-${meta.semaforo})`;
                return (
                  <div className="panel meta-card" key={meta.meta_id}>
                    <div className="meta-head">
                      <strong>{descripcion} · {meta.tipo_base}</strong>
                      <span className="badge" style={{ background: color }}>{meta.semaforo.toUpperCase()}</span>
                    </div>
                    <div className="meta-bar">
                      <div className="bar-track"><div className="bar-fill" style={{ width: `${Math.min(meta.cumplimiento_pct, 100)}%`, background: color }} /></div>
                      <span>{fmtPct(meta.cumplimiento_pct)}</span>
                    </div>
                    <div className="meta-foot muted">Real: {fmtCOP(meta.real)} / Meta: {fmtCOP(meta.monto_objetivo)} · Brecha: {fmtCOP(meta.brecha)}</div>
                  </div>
                );
              })}
            </div>
          ) : <p className="muted">No tiene metas activas para este mes.</p>}

          <h2>Aseguradoras que vendió ({drill.nombre})</h2>
          <table className="table">
            <thead><tr><th>Aseguradora</th><th>Pólizas</th><th>Prima neta</th><th>Share</th><th>Siniestralidad</th></tr></thead>
            <tbody>
              {data.aseguradoras.map((a) => (
                <tr key={a.aseguradora_id}>
                  <td>{a.aseguradora}</td><td>{a.polizas}</td>
                  <td>{fmtCOP(a.prima_neta)}</td><td>{fmtPct(a.share_prima_pct)}</td><td>{fmtPct(a.tasa_siniestro_pct)}</td>
                </tr>
              ))}
              {data.aseguradoras.length === 0 && <tr><td colSpan={5} className="muted">Sin datos.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// Tipo del estado del drill-down
type DrillData = { serie: SerieRow[]; asesores: Asesor[]; ramos: Rango[]; aseguradoras: Aseg[]; metas: MetaCumplimiento[] };

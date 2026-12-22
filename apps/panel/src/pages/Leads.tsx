import { useEffect, useState } from 'react';
import { api, fmtFecha, fmtPct } from '../api';
import LineChart from '../components/LineChart';
import ErrorAlert from '../components/ErrorAlert';

interface Lead {
  id: string; origen: string; canal: string; nombre: string | null; email: string | null;
  telefono: string | null; tipo_doc: string | null; numero_doc: string | null;
  notas: string | null; utm: Record<string, unknown> | null;
  estado: string; asesor_nombre: string | null; creado_en: string;
}
interface Resumen {
  total: string; nuevos: string; enviados: string; convertidos: string;
  descartados: string; del_mes: string; tasa_conversion_pct: string | null; asesores_activos: string;
}
interface PorAsesor { asesor_id: string; nombre: string; leads: string; convertidos: string; tasa_conversion_pct: string | null }
interface PorOrigen { origen: string; canal: string; leads: string; convertidos: string; tasa_conversion_pct: string | null }
interface Semana { semana: string; leads: string; convertidos: string }
interface LeadsPage { items: Lead[]; total: number; page: number; page_size: number; total_pages: number }

const ESTADO_COLOR: Record<string, string> = {
  nuevo: '#94a3b8', enviado_softseguros: '#3b82f6', convertido: '#22c55e', descartado: '#ef4444',
};

export default function Leads() {
  const [items, setItems] = useState<Lead[]>([]);
  const [resumen, setResumen] = useState<Resumen | null>(null);
  const [porAsesor, setPorAsesor] = useState<PorAsesor[]>([]);
  const [porOrigen, setPorOrigen] = useState<PorOrigen[]>([]);
  const [serie, setSerie] = useState<Semana[]>([]);
  const [busqueda, setBusqueda] = useState('');
  const [termino, setTermino] = useState('');
  const [fechaDesde, setFechaDesde] = useState('');
  const [fechaHasta, setFechaHasta] = useState('');
  const [pagina, setPagina] = useState(1);
  const [totalPaginas, setTotalPaginas] = useState(1);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState('');

  // Stats una sola vez (no dependen de la búsqueda)
  useEffect(() => {
    Promise.all([
      api<Resumen>('/public/stats/resumen'),
      api<PorAsesor[]>('/public/stats/por-asesor'),
      api<PorOrigen[]>('/public/stats/por-origen'),
      api<Semana[]>('/public/stats/serie'),
    ]).then(([r, a, o, s]) => {
      setResumen(r); setPorAsesor(a); setPorOrigen(o); setSerie(s);
    }).catch((e) => setError(e.message));
  }, []);

  // Debounce: espera 350ms tras la última tecla antes de consultar al API
  useEffect(() => {
    const t = setTimeout(() => setTermino(busqueda.trim()), 350);
    return () => clearTimeout(t);
  }, [busqueda]);

  // La búsqueda corre en el servidor (strpos, case-insensitive) — escala
  // aunque la tabla supere el LIMIT 200 del listado.
  useEffect(() => {
    setPagina(1);
  }, [termino, fechaDesde, fechaHasta]);

  useEffect(() => {
    const params = new URLSearchParams({ page: String(pagina), page_size: '25' });
    if (termino) params.set('q', termino);
    if (fechaDesde) params.set('fecha_desde', fechaDesde);
    if (fechaHasta) params.set('fecha_hasta', fechaHasta);
    api<LeadsPage>(`/public?${params.toString()}`).then((r) => {
      setItems(r.items); setTotal(r.total); setTotalPaginas(r.total_pages);
    }).catch((e) => setError(e.message));
  }, [termino, fechaDesde, fechaHasta, pagina]);

  if (error) return <ErrorAlert message={error} />;

  const totalNum = Number(resumen?.total ?? 0);
  const maxLeads = Math.max(...porAsesor.map((a) => Number(a.leads)), 1);

  return (
    <div>
      <h1>Leads y Trazabilidad</h1>

      {/* KPIs */}
      <div className="cards">
        <div className="card"><span className="card-label">Total leads</span><strong>{resumen?.total ?? '—'}</strong></div>
        <div className="card"><span className="card-label">Este mes</span><strong>{resumen?.del_mes ?? '—'}</strong></div>
        <div className="card"><span className="card-label">Convertidos</span><strong style={{ color: '#22c55e' }}>{resumen?.convertidos ?? '—'}</strong></div>
        <div className="card"><span className="card-label">Tasa de conversión</span><strong>{fmtPct(resumen?.tasa_conversion_pct)}</strong></div>
        <div className="card"><span className="card-label">Asesores activos</span><strong>{resumen?.asesores_activos ?? '—'}</strong></div>
      </div>

      {/* Funnel de estados */}
      <section className="panel">
        <h2>Funnel de conversión</h2>
        <div className="funnel">
          {(['nuevo', 'enviado_softseguros', 'convertido', 'descartado'] as const).map((e) => {
            const n = Number((resumen as Record<string, string> | null)?.[e === 'enviado_softseguros' ? 'enviados' : e === 'convertido' ? 'convertidos' : e === 'descartado' ? 'descartados' : 'nuevos'] ?? 0);
            const pct = totalNum > 0 ? (n / totalNum) * 100 : 0;
            return (
              <div key={e} className="funnel-row">
                <span className="funnel-label">{e.replace(/_/g, ' ')}</span>
                <div className="bar-track">
                  <div className="bar-fill" style={{ width: `${Math.max(pct, 2)}%`, background: ESTADO_COLOR[e] }} />
                </div>
                <span className="funnel-value">{n} ({fmtPct(pct)})</span>
              </div>
            );
          })}
        </div>
      </section>

      <div className="grid-2">
        {/* Serie semanal */}
        <section className="panel">
          <h2>Leads y conversión por semana (12 sem)</h2>
          <LineChart
            labels={serie.map((s) => new Date(s.semana).toLocaleDateString('es-CO', { day: '2-digit', month: '2-digit' }))}
            data={serie.map((s) => {
              const l = Number(s.leads), cv = Number(s.convertidos);
              return { leads: l, tasa_conv: l > 0 ? Math.round((cv / l) * 1000) / 10 : 0 };
            })}
            series={[
              { key: 'leads', label: 'Leads', color: '#3b82f6' },
              { key: 'tasa_conv', label: 'Tasa conversión', color: '#22c55e', format: (n) => fmtPct(n) },
            ]}
            height={180}
            showShare={false}
            perSeries
          />
        </section>

        {/* Por origen/canal */}
        <section className="panel">
          <h2>Por origen y canal</h2>
          <table className="table">
            <thead><tr><th>Origen</th><th>Canal</th><th>Leads</th><th>Conv.</th><th>Tasa</th></tr></thead>
            <tbody>
              {porOrigen.map((o, i) => (
                <tr key={i}>
                  <td>{o.origen}</td><td>{o.canal}</td><td>{o.leads}</td><td>{o.convertidos}</td>
                  <td><span className="badge" style={{ background: Number(o.tasa_conversion_pct) >= 30 ? '#22c55e' : Number(o.tasa_conversion_pct) >= 15 ? '#eab308' : '#f97316' }}>{fmtPct(o.tasa_conversion_pct)}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>

      {/* Por asesor */}
      <section className="panel">
        <h2>Conversión por asesor</h2>
        {porAsesor.map((a) => (
          <div key={a.asesor_id} className="bar-row">
            <span className="bar-label">{a.nombre}</span>
            <div className="bar-track">
              <div className="bar-fill" style={{ width: `${(Number(a.leads) / maxLeads) * 100}%` }} />
            </div>
            <span className="bar-value">{a.leads} leads · {fmtPct(a.tasa_conversion_pct)} conv.</span>
          </div>
        ))}
      </section>

      {/* Lista detallada desplegable */}
      <section className="panel">
        <div className="lead-toolbar">
          <h2>Detalle de leads</h2>
          <div className="lead-search-controls">
            <input
              type="search"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar nombre, correo, documento, asesor, estado…"
              aria-label="Buscar leads"
            />
            <input type="date" value={fechaDesde} onChange={(e) => setFechaDesde(e.target.value)} aria-label="Fecha desde" />
            <input type="date" value={fechaHasta} onChange={(e) => setFechaHasta(e.target.value)} aria-label="Fecha hasta" />
          </div>
        </div>
        <div className="lead-list">
          {items.map((l) => (
            <details className="lead-row" key={l.id}>
              <summary>
                <span>{fmtFecha(l.creado_en)}</span>
                <span>{l.origen}</span>
                <span>{l.canal}</span>
                <span>{l.nombre ?? '—'}</span>
                <span>{l.email ?? '—'}</span>
                <span>{l.asesor_nombre ?? '—'}</span>
                <span><span className="badge" style={{ background: ESTADO_COLOR[l.estado] ?? '#64748b' }}>{l.estado.replace(/_/g, ' ')}</span></span>
              </summary>
              <div className="lead-detail-grid">
                <div><span className="card-label">Teléfono</span><strong>{l.telefono ?? '—'}</strong></div>
                <div><span className="card-label">Documento</span><strong>{l.tipo_doc && l.numero_doc ? `${l.tipo_doc} ${l.numero_doc}` : '—'}</strong></div>
                <div><span className="card-label">Notas</span><strong>{l.notas ?? '—'}</strong></div>
                <div><span className="card-label">UTM / atribución</span><strong>{l.utm ? JSON.stringify(l.utm) : '—'}</strong></div>
              </div>
            </details>
          ))}
          {items.length === 0 && <p className="muted">{termino || fechaDesde || fechaHasta ? 'No hay leads que coincidan con los filtros.' : 'Sin leads todavía.'}</p>}
        </div>
        <div className="lead-pagination">
          <span className="muted small">{total} resultados</span>
          <div>
            <button className="btn-ghost btn-sm" disabled={pagina <= 1} onClick={() => setPagina((p) => p - 1)}>Anterior</button>
            <span>Página {pagina} de {Math.max(totalPaginas, 1)}</span>
            <button className="btn-ghost btn-sm" disabled={pagina >= totalPaginas} onClick={() => setPagina((p) => p + 1)}>Siguiente</button>
          </div>
        </div>
      </section>
    </div>
  );
}

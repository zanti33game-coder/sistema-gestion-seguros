import { FormEvent, useEffect, useState } from 'react';
import { api, fmtFecha } from '../api';
import ErrorAlert from '../components/ErrorAlert';

interface Incidencia {
  id: string; categoria: string; titulo: string; descripcion: string;
  causa_raiz: string | null; solucion: string | null; estado: string;
  severidad: string; reportada_por_nombre: string | null; creado_en: string;
  tiempo_resolucion_min: number | null;
}

const CATEGORIAS = ['error_direccion', 'validacion_documento', 'sincronizacion', 'pago_rechazado', 'poliza_anulada', 'otro'];
const ESTADOS = ['abierta', 'en_proceso', 'resuelta', 'cerrada'];

export default function Bitacora() {
  const [items, setItems] = useState<Incidencia[]>([]);
  const [filtro, setFiltro] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ categoria: 'otro', titulo: '', descripcion: '', causa_raiz: '', solucion: '', severidad: 'media' });

  const load = () => {
    const q = filtro ? `?estado=${filtro}` : '';
    api<Incidencia[]>(`/incidencias${q}`).then(setItems).catch((e) => setError(e.message));
  };
  useEffect(() => { load(); }, [filtro]);

  const crear = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api('/incidencias', { method: 'POST', body: JSON.stringify(form) });
      setShowForm(false); setForm({ categoria: 'otro', titulo: '', descripcion: '', causa_raiz: '', solucion: '', severidad: 'media' });
      load();
    } catch (err) { setError(err instanceof Error ? err.message : 'error'); }
  };

  const cambiarEstado = async (id: string, estado: string) => {
    await api(`/incidencias/${id}`, { method: 'PATCH', body: JSON.stringify({ estado }) });
    load();
  };

  return (
    <div>
      <div className="page-head">
        <h1>Bitácora de Incidencias</h1>
        <button className="btn-primary" onClick={() => setShowForm(!showForm)}>+ Registrar</button>
      </div>
      {error && <ErrorAlert message={error} />}

      <div className="filters">
        <select value={filtro} onChange={(e) => setFiltro(e.target.value)}>
          <option value="">Todos los estados</option>
          {ESTADOS.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>

      {showForm && (
        <form className="panel form-grid" onSubmit={crear}>
          <label>Categoría
            <select value={form.categoria} onChange={(e) => setForm({ ...form, categoria: e.target.value })}>
              {CATEGORIAS.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <label>Título<input required value={form.titulo} onChange={(e) => setForm({ ...form, titulo: e.target.value })} /></label>
          <label className="full">Descripción<textarea required rows={3} value={form.descripcion} onChange={(e) => setForm({ ...form, descripcion: e.target.value })} /></label>
          <label className="full">Causa raíz<input value={form.causa_raiz} onChange={(e) => setForm({ ...form, causa_raiz: e.target.value })} /></label>
          <label className="full">Solución<textarea rows={2} value={form.solucion} onChange={(e) => setForm({ ...form, solucion: e.target.value })} /></label>
          <button className="btn-primary">Guardar incidencia</button>
        </form>
      )}

      <div className="panel">
        <table className="table">
          <thead>
            <tr><th>Fecha</th><th>Categoría</th><th>Título</th><th>Severidad</th><th>Estado</th><th>Por</th><th></th></tr>
          </thead>
          <tbody>
            {items.map((i) => (
              <tr key={i.id}>
                <td>{fmtFecha(i.creado_en)}</td>
                <td>{i.categoria}</td>
                <td>{i.titulo}<div className="muted small">{i.descripcion.slice(0, 80)}…</div></td>
                <td><span className={`badge sev-${i.severidad}`}>{i.severidad}</span></td>
                <td>{i.estado}</td>
                <td>{i.reportada_por_nombre ?? '—'}</td>
                <td>
                  {i.estado !== 'resuelta' && i.estado !== 'cerrada' && (
                    <button className="btn-ghost" onClick={() => cambiarEstado(i.id, 'resuelta')}>Resolver</button>
                  )}
                </td>
              </tr>
            ))}
            {items.length === 0 && <tr><td colSpan={7} className="muted">Sin incidencias registradas.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

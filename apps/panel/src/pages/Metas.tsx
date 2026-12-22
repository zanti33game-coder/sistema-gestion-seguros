import { FormEvent, useEffect, useState } from 'react';
import { api, fmtCOP, fmtPct } from '../api';
import ErrorAlert from '../components/ErrorAlert';

interface Cumplimiento {
  meta_id: string; periodo: string; alcance: string; tipo_base: string;
  monto_objetivo: string; real: string; cumplimiento_pct: number;
  semaforo: 'verde' | 'amarillo' | 'naranja' | 'rojo';
  brecha: number; prioridad: number; cerrada: boolean; cerrada_en: string | null;
  tipo_periodo: string; aseguradora_id: number | null; ramo_id: number | null; asesor_id: string | null;
  umbral_verde: number; umbral_amarillo: number; umbral_naranja: number;
  aseguradora_nombre: string | null; ramo_nombre: string | null; asesor_nombre: string | null;
}
interface Opcion { id: number | string; nombre: string }

const SEMAFORO_COLOR = {
  verde: 'var(--semaforo-verde)', amarillo: 'var(--semaforo-amarillo)',
  naranja: 'var(--semaforo-naranja)', rojo: 'var(--semaforo-rojo)',
} as const;
const ALCANCE_LABEL: Record<string, string> = {
  global: 'Global', ramo: 'Ramo', aseguradora: 'Aseguradora',
  asesor: 'Asesor', aseguradora_ramo: 'Aseguradora + Ramo',
  asesor_aseguradora: 'Asesor + Aseguradora', asesor_ramo: 'Asesor + Ramo',
  asesor_aseguradora_ramo: 'Asesor + Aseguradora + Ramo',
};

function etiqueta(m: Cumplimiento) {
  const partes: string[] = [];
  if (m.aseguradora_nombre) partes.push(m.aseguradora_nombre);
  if (m.ramo_nombre) partes.push(m.ramo_nombre);
  if (m.asesor_nombre) partes.push(m.asesor_nombre);
  return partes.length ? partes.join(' · ') : ALCANCE_LABEL[m.alcance] ?? m.alcance;
}

export default function Metas() {
  const [data, setData] = useState<Cumplimiento[]>([]);
  const [catalogos, setCatalogos] = useState<{ aseguradoras: Opcion[]; ramos: Opcion[]; asesores: Opcion[] }>({ aseguradoras: [], ramos: [], asesores: [] });
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [filtroPeriodo, setFiltroPeriodo] = useState('');
  const [form, setForm] = useState({
    periodo: '', monto_objetivo: '', tipo_base: 'prima_neta', alcance: 'global',
    aseguradora_id: '', ramo_id: '', asesor_id: '',
    umbral_verde: 90, umbral_amarillo: 70, umbral_naranja: 50,
  });

  const load = () => api<Cumplimiento[]>('/metas/cumplimiento')
    .then(setData).catch((e) => setError(e.message));

  useEffect(() => {
    load();
    Promise.all([
      api<Opcion[]>('/produccion/catalogos/aseguradoras'),
      api<Opcion[]>('/produccion/catalogos/ramos'),
      api<Opcion[]>('/produccion/catalogos/asesores'),
    ]).then(([aseguradoras, ramos, asesores]) => setCatalogos({ aseguradoras, ramos, asesores }))
      .catch(() => {});
  }, []);

  const crear = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        periodo: form.periodo,
        monto_objetivo: Number(form.monto_objetivo),
        tipo_base: form.tipo_base,
        alcance: form.alcance,
        aseguradora_id: form.aseguradora_id ? Number(form.aseguradora_id) : undefined,
        ramo_id: form.ramo_id ? Number(form.ramo_id) : undefined,
        asesor_id: form.asesor_id || undefined,
        umbral_verde: form.umbral_verde,
        umbral_amarillo: form.umbral_amarillo,
        umbral_naranja: form.umbral_naranja,
      };
      await api(editingId ? `/metas/${editingId}` : '/metas', {
        method: editingId ? 'PATCH' : 'POST',
        body: JSON.stringify(payload),
      });
      setShowForm(false); setEditingId(null); load();
    } catch (err) { setError(err instanceof Error ? err.message : 'error'); }
  };

  const toggleCierre = async (m: Cumplimiento) => {
    await api(`/metas/${m.meta_id}/${m.cerrada ? 'abrir' : 'cerrar'}`, { method: 'POST' });
    load();
  };

  const llenarFormulario = (m: Cumplimiento, duplicar = false) => {
    setForm({
      periodo: duplicar ? '' : m.periodo,
      monto_objetivo: String(m.monto_objetivo),
      tipo_base: m.tipo_base,
      alcance: m.alcance,
      aseguradora_id: m.aseguradora_id ? String(m.aseguradora_id) : '',
      ramo_id: m.ramo_id ? String(m.ramo_id) : '',
      asesor_id: m.asesor_id ?? '',
      umbral_verde: Number(m.umbral_verde),
      umbral_amarillo: Number(m.umbral_amarillo),
      umbral_naranja: Number(m.umbral_naranja),
    });
    setEditingId(duplicar ? null : m.meta_id);
    setShowForm(true);
  };

  const filtradas = filtroPeriodo ? data.filter((m) => m.periodo === filtroPeriodo) : data;
  const periodos = [...new Set(data.map((m) => m.periodo))].sort().reverse();

  return (
    <div>
      <div className="page-head">
        <h1>Metas y Semáforos</h1>
        <button className="btn-primary" onClick={() => {
          setEditingId(null);
          setForm({ periodo: '', monto_objetivo: '', tipo_base: 'prima_neta', alcance: 'global', aseguradora_id: '', ramo_id: '', asesor_id: '', umbral_verde: 90, umbral_amarillo: 70, umbral_naranja: 50 });
          setShowForm(!showForm);
        }}>+ Nueva meta</button>
      </div>
      {error && <ErrorAlert message={error} />}

      <div className="filters">
        <select value={filtroPeriodo} onChange={(e) => setFiltroPeriodo(e.target.value)}>
          <option value="">Todos los periodos</option>
          {periodos.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
      </div>

      {showForm && (
        <form className="panel form-grid" onSubmit={crear}>
          <label>Periodo<input required placeholder="2026-12" value={form.periodo} onChange={(e) => setForm({ ...form, periodo: e.target.value })} /></label>
          <label>Monto objetivo<input required type="number" value={form.monto_objetivo} onChange={(e) => setForm({ ...form, monto_objetivo: e.target.value })} /></label>
          <label>Base
            <select value={form.tipo_base} onChange={(e) => setForm({ ...form, tipo_base: e.target.value })}>
              <option value="prima_neta">Prima neta</option>
              <option value="recaudo">Recaudo</option>
              <option value="comision">Comisión</option>
            </select>
          </label>
          <label>Alcance
            <select value={form.alcance} onChange={(e) => setForm({ ...form, alcance: e.target.value })}>
              <option value="global">Global</option>
              <option value="aseguradora">Aseguradora</option>
              <option value="ramo">Ramo</option>
              <option value="aseguradora_ramo">Aseguradora + Ramo</option>
              <option value="asesor">Asesor</option>
              <option value="asesor_aseguradora">Asesor + Aseguradora</option>
              <option value="asesor_ramo">Asesor + Ramo</option>
              <option value="asesor_aseguradora_ramo">Asesor + Aseguradora + Ramo</option>
            </select>
          </label>
          {(form.alcance === 'aseguradora' || form.alcance === 'aseguradora_ramo' || form.alcance === 'asesor_aseguradora' || form.alcance === 'asesor_aseguradora_ramo') && (
            <label>Aseguradora
              <select required={form.alcance.includes('aseguradora')} value={form.aseguradora_id} onChange={(e) => setForm({ ...form, aseguradora_id: e.target.value })}>
                <option value="">Seleccionar…</option>
                {catalogos.aseguradoras.map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
              </select>
            </label>
          )}
          {(form.alcance === 'ramo' || form.alcance === 'aseguradora_ramo' || form.alcance === 'asesor_ramo' || form.alcance === 'asesor_aseguradora_ramo') && (
            <label>Ramo
              <select required={form.alcance.includes('ramo')} value={form.ramo_id} onChange={(e) => setForm({ ...form, ramo_id: e.target.value })}>
                <option value="">Seleccionar…</option>
                {catalogos.ramos.map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}
              </select>
            </label>
          )}
          {(form.alcance === 'asesor' || form.alcance === 'asesor_aseguradora' || form.alcance === 'asesor_ramo' || form.alcance === 'asesor_aseguradora_ramo') && (
            <label>Asesor
              <select required value={form.asesor_id} onChange={(e) => setForm({ ...form, asesor_id: e.target.value })}>
                <option value="">Seleccionar…</option>
                {catalogos.asesores.map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
              </select>
            </label>
          )}
          <label>Umbral verde %<input type="number" value={form.umbral_verde} onChange={(e) => setForm({ ...form, umbral_verde: Number(e.target.value) })} /></label>
          <label>Umbral amarillo %<input type="number" value={form.umbral_amarillo} onChange={(e) => setForm({ ...form, umbral_amarillo: Number(e.target.value) })} /></label>
          <label>Umbral naranja %<input type="number" value={form.umbral_naranja} onChange={(e) => setForm({ ...form, umbral_naranja: Number(e.target.value) })} /></label>
          <button className="btn-primary">{editingId ? 'Actualizar meta' : 'Guardar meta'}</button>
        </form>
      )}

      <div className="grid-2">
        {filtradas.map((m) => (
          <div key={m.meta_id} className={`panel meta-card ${m.cerrada ? 'meta-cerrada' : ''}`}>
            <div className="meta-head">
              <strong>{m.periodo} · {etiqueta(m)} · {m.tipo_base}</strong>
              <div className="meta-badges">
                <span className="badge" style={{ background: SEMAFORO_COLOR[m.semaforo] }}>{m.semaforo.toUpperCase()}</span>
                {m.cerrada && <span className="badge badge-cerrada">CERRADA</span>}
              </div>
            </div>
            <div className="meta-bar">
              <div className="bar-track">
                <div className="bar-fill" style={{
                  width: `${Math.min(m.cumplimiento_pct, 100)}%`,
                  background: SEMAFORO_COLOR[m.semaforo],
                }} />
              </div>
              <span>{fmtPct(m.cumplimiento_pct)}</span>
            </div>
            <div className="meta-foot muted">
              Real: {fmtCOP(m.real)} / Meta: {fmtCOP(m.monto_objetivo)} · Brecha: {fmtCOP(m.brecha)}
            </div>
            <div className="meta-actions">
              <button className="btn-ghost btn-sm" onClick={() => llenarFormulario(m)}>Editar</button>
              <button className="btn-ghost btn-sm" onClick={() => llenarFormulario(m, true)}>Duplicar</button>
              <button className="btn-ghost btn-sm" onClick={() => toggleCierre(m)}>
                {m.cerrada ? 'Reabrir' : 'Cerrar meta'}
              </button>
            </div>
          </div>
        ))}
        {filtradas.length === 0 && <p className="muted">No hay metas para el periodo seleccionado.</p>}
      </div>
    </div>
  );
}

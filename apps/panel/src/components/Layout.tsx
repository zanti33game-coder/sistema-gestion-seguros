import { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { getToken, setToken, api } from '../api';

interface Me { nombre: string; email: string; rol: string }
interface SyncStatus {
  id: number; job: string; estado: 'running' | 'success' | 'failed';
  iniciado_en: string; terminado_en: string | null; registros_error: number;
}

export default function Layout() {
  const navigate = useNavigate();
  const [menuAbierto, setMenuAbierto] = useState(false);
  const [sincronizando, setSincronizando] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus[]>([]);
  // El endpoint /admin/sync/status exige gerencia/admin — no llamarlo para asesores
  const puedeSync = (() => {
    try {
      const t = getToken();
      return t ? ['gerencia', 'admin'].includes((JSON.parse(atob(t.split('.')[1])) as Me).rol ?? '') : false;
    } catch { return false; }
  })();
  const [theme, setTheme] = useState<'dark' | 'light'>(() =>
    (localStorage.getItem('sgs_theme') as 'dark' | 'light') || 'dark');

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('sgs_theme', theme);
  }, [theme]);

  useEffect(() => {
    if (!puedeSync) return;
    api<SyncStatus[]>('/admin/sync/status')
      .then(setSyncStatus)
      .catch(() => setSyncStatus([]));
  }, [puedeSync]);

  const logout = async () => {
    setToken(null);
    navigate('/login');
  };

  // Perfil desde el JWT (sin llamada extra): nombre + rol para mostrar/ocultar sync
  let nombre = 'Usuario';
  let rol = '';
  try {
    const token = getToken();
    if (token) {
      const payload = JSON.parse(atob(token.split('.')[1])) as Me;
      nombre = payload.nombre ?? payload.email;
      rol = payload.rol ?? '';
    }
  } catch { /* token malformado */ }

  // Full sync ETL (Softseguros → Postgres) y recarga toda la vista.
  // Solo gerencia/admin — el API lo valida también del lado del servidor.
  const sincronizar = async () => {
    setSincronizando(true);
    try {
      await api('/admin/sync', { method: 'POST', body: JSON.stringify({ job: 'full' }) });
      const estado = await api<SyncStatus[]>('/admin/sync/status');
      setSyncStatus(estado);
      window.location.reload();
    } catch (e) {
      alert(`No se pudo sincronizar: ${(e as Error).message}`);
      setSincronizando(false);
    }
  };

  return (
    <div className="layout">
      <button
        className="menu-toggle"
        onClick={() => setMenuAbierto((v) => !v)}
        aria-label={menuAbierto ? 'Cerrar menú' : 'Abrir menú'}
        aria-expanded={menuAbierto}
      >
        ☰
      </button>
      {menuAbierto && <div className="sidebar-backdrop" onClick={() => setMenuAbierto(false)} />}
      <aside className={`sidebar${menuAbierto ? ' open' : ''}`}>
        <div className="brand">SGS<span>Seguros</span></div>
        <nav>
          <NavLink to="/" end onClick={() => setMenuAbierto(false)}>Dashboard</NavLink>
          <NavLink to="/metas" onClick={() => setMenuAbierto(false)}>Metas</NavLink>
          <NavLink to="/bitacora" onClick={() => setMenuAbierto(false)}>Bitácora</NavLink>
          <NavLink to="/leads" onClick={() => setMenuAbierto(false)}>Leads</NavLink>
        </nav>
        <div className="sidebar-footer">
          <div className="user">{nombre}</div>
          {(rol === 'gerencia' || rol === 'admin') && (
            <>
              {syncStatus[0] && (
                <div className="sync-status" title={syncStatus[0].job}>
                  <span className={`sync-dot sync-${syncStatus[0].estado}`} />
                  <span>{syncStatus[0].estado === 'running' ? 'Sincronizando' : syncStatus[0].estado === 'success' ? 'Datos actualizados' : 'Error de sincronización'}</span>
                  <small>{new Date(syncStatus[0].terminado_en ?? syncStatus[0].iniciado_en).toLocaleString('es-CO')}</small>
                </div>
              )}
              <button className="btn-sync" onClick={sincronizar} disabled={sincronizando}>
                {sincronizando ? '⟳ Sincronizando…' : '⟳ Actualizar datos'}
              </button>
            </>
          )}
          <div className="sidebar-actions">
            <button
              className="btn-ghost"
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              title={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
            >
              {theme === 'dark' ? '☀️ Claro' : '🌙 Oscuro'}
            </button>
            <button className="btn-ghost" onClick={logout}>Salir</button>
          </div>
        </div>
      </aside>
      <main className="content">
        <Outlet />
      </main>
    </div>
  );
}

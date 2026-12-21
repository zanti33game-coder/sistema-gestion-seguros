import { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { getToken, setToken } from '../api';

interface Me { nombre: string; email: string; rol: string }

export default function Layout() {
  const navigate = useNavigate();
  const [theme, setTheme] = useState<'dark' | 'light'>(() =>
    (localStorage.getItem('sgs_theme') as 'dark' | 'light') || 'dark');

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('sgs_theme', theme);
  }, [theme]);

  const logout = async () => {
    setToken(null);
    navigate('/login');
  };

  // Perfil se puede cachear; por ahora se muestra el email del token decodificado
  let nombre = 'Usuario';
  try {
    const token = getToken();
    if (token) {
      const payload = JSON.parse(atob(token.split('.')[1])) as Me;
      nombre = payload.nombre ?? payload.email;
    }
  } catch { /* token malformado */ }

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">SGS<span>Seguros</span></div>
        <nav>
          <NavLink to="/" end>Dashboard</NavLink>
          <NavLink to="/metas">Metas</NavLink>
          <NavLink to="/bitacora">Bitácora</NavLink>
          <NavLink to="/leads">Leads</NavLink>
        </nav>
        <div className="sidebar-footer">
          <div className="user">{nombre}</div>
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

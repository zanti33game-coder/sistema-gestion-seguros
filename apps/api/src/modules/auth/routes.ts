import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { query } from '../../db/pool.js';
import { rateLimit, signToken } from '../../middleware/auth.js';

export const authRouter = Router();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

authRouter.post('/login', rateLimit({ windowMs: 60_000, max: 10, key: (r) => r.body?.email ?? r.ip ?? '' }), async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'datos_invalidos' });

  const { rows } = await query<{
    id: string; nombre: string; email: string; password_hash: string;
    rol: 'asesor' | 'gerencia' | 'admin'; asesor_id: string | null; activo: boolean;
  }>(
    'SELECT id, nombre, email, password_hash, rol, asesor_id, activo FROM usuarios WHERE email = $1',
    [parsed.data.email],
  );
  const user = rows[0];
  if (!user || !user.activo) return res.status(401).json({ error: 'credenciales_invalidas' });

  const ok = await bcrypt.compare(parsed.data.password, user.password_hash);
  if (!ok) return res.status(401).json({ error: 'credenciales_invalidas' });

  await query('UPDATE usuarios SET ultimo_login = now() WHERE id = $1', [user.id]);

  const token = signToken({ id: user.id, email: user.email, rol: user.rol, asesor_id: user.asesor_id });
  res.json({
    token,
    user: { id: user.id, nombre: user.nombre, email: user.email, rol: user.rol, asesor_id: user.asesor_id },
  });
});

authRouter.get('/me', async (req, res) => {
  // El middleware requireAuth ya pobló req.user; devolvemos perfil fresco
  if (!req.user) return res.status(401).json({ error: 'no_autenticado' });
  const { rows } = await query(
    'SELECT id, nombre, email, rol, asesor_id, activo FROM usuarios WHERE id = $1',
    [req.user.id],
  );
  res.json(rows[0] ?? null);
});

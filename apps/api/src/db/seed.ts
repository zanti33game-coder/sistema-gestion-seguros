import bcrypt from 'bcryptjs';
import { pool } from './pool.js';

const admins = [
  { nombre: 'Gerencia Admin', email: 'gerencia@seguros.local', rol: 'gerencia', password: 'admin123' },
  { nombre: 'Asesor Demo', email: 'asesor@seguros.local', rol: 'asesor', password: 'asesor123' },
];

async function seed() {
  for (const u of admins) {
    const hash = await bcrypt.hash(u.password, 10);
    await pool.query(
      `INSERT INTO usuarios (nombre, email, password_hash, rol)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (email) DO NOTHING`,
      [u.nombre, u.email, hash, u.rol],
    );
    console.log(`[seed] usuario ${u.email} (${u.rol})`);
  }
  console.log('[seed] listo');
  await pool.end();
}

seed().catch(async (err) => {
  console.error('[seed] error:', err);
  await pool.end();
  process.exit(1);
});

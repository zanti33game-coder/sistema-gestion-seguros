import { pool, withTransaction } from './pool.js';

/**
 * Seed de simulación REALISTA para demo del cliente.
 * Limpia las tablas transaccionales y carga un dataset coherente:
 * clientes colombianos, pólizas por aseguradora/ramo, pagos con comisión,
 * leads con UTM y link_token, metas por ramo, incidencias resueltas,
 * tickets web y datos Siigo de ejemplo.
 *
 * Uso: npm run db:seed:demo  (o tsx src/db/seed-demo.ts)
 */

// ── Helpers ──────────────────────────────────────────────────
const rnd = <T,>(arr: T[]) => arr[Math.floor(Math.random() * arr.length)];
const ri = (min: number, max: number) => Math.floor(Math.random() * (max - min + 1)) + min;
const rf = (min: number, max: number) => Math.round((Math.random() * (max - min) + min) * 100) / 100;
const pick = <T,>(arr: T[], n: number) => [...arr].sort(() => Math.random() - 0.5).slice(0, n);

const NOMBRES = ['Carlos','Ana','Luis','María','Jorge','Laura','Diego','Carolina','Andrés','Valentina','Juan','Paola','Óscar','Daniela','Felipe','Marcela','Santiago','Juliana','Ricardo','Gabriela','Mauricio','Catalina','Esteban','Natalia','Iván','Alejandra','Camilo','Diana','Sebastián','Paola'];
const APELLIDOS = ['García','Rodríguez','Martínez','López','González','Hernández','Pérez','Sánchez','Ramírez','Torres','Gómez','Díaz','Vásquez','Castro','Ruiz','Álvarez','Romero','Suárez','Rojas','Moreno','Muñoz','Ortiz','Gutiérrez','Chávez','Medina'];
const CIUDADES = ['Bogotá','Medellín','Cali','Barranquilla','Cartagena','Bucaramanga','Pereira','Manizales','Cúcuta','Santa Marta'];
const ASEGURADORAS = ['SURA','HDI Seguros','Seguros Colmena','AXA Colpatria','Seguros Bolívar','Positiva','Mundial','Seguros del Estado','SBS','Suratep'];
const RAMOS = ['Autos','Vida','Salud','Hogar','ARL','Mascotas','Viajes','Exequias','Responsabilidad Civil','Cumplimiento'];
const SUBRAMOS: Record<string, string[]> = {
  Autos: ['Todo Riesgo','Todo Riesgo+','SOAT','Pérdida Total'],
  Vida: ['Vida individual','Vida grupo','Vida Deudores'],
  Salud: ['Medicina Prepagada','Poliza familiar'],
  Hogar: ['Hogar básico','Hogar completo'],
  ARL: ['ARL 4 clases'],
};
const CANALES = ['link_asesor','web_directa','referido','oficina'];
const TIPOS_PAGO = ['oficina','aseguradora','link_web'];
const MEDIOS = ['PSE','Tarjeta crédito','Tarjeta débito','Efectivo oficina','Transferencia'];

async function main() {
  console.log('[seed-demo] iniciando…');

  await withTransaction(async (c) => {
    // ── Limpieza de datos transaccionales ──
    // NOTA: 'asesores' no va en TRUNCATE porque usuarios.asesor_id la referencia
    // y truncarla en cascada borraría los usuarios de login.
    await c.query(`TRUNCATE pagos, siniestros, poliza_historial, polizas, negocios, leads,
                    eventos_web, links_pago, web_tickets, incidencias, base_conocimiento,
                    siigo_facturas, siigo_vouchers, siigo_terceros, metas,
                    clientes, catalogos RESTART IDENTITY CASCADE`);
    await c.query('UPDATE usuarios SET asesor_id = NULL');
    await c.query('DELETE FROM asesores');
    console.log('[seed-demo] tablas limpiadas');

    // ── Catálogos: aseguradoras y ramos ──
    const catIds = new Map<string, number>();
    for (const [i, nombre] of ASEGURADORAS.entries()) {
      const r = await c.query<{ id: number }>(
        `INSERT INTO catalogos (tipo, origen, externo_id, nombre) VALUES ('aseguradora','softseguros',$1,$2) RETURNING id`,
        [String(i + 1), nombre]);
      catIds.set(`asm:${nombre}`, r.rows[0].id);
    }
    const ramoIds = new Map<string, number>();
    for (const [i, nombre] of RAMOS.entries()) {
      const r = await c.query<{ id: number }>(
        `INSERT INTO catalogos (tipo, origen, externo_id, nombre) VALUES ('ramo','softseguros',$1,$2) RETURNING id`,
        [String(10 + i), nombre]);
      ramoIds.set(nombre, r.rows[0].id);
    }
    for (const [ramo, subs] of Object.entries(SUBRAMOS)) {
      const padre = ramoIds.get(ramo);
      for (const [j, sub] of subs.entries()) {
        await c.query(
          `INSERT INTO catalogos (tipo, origen, externo_id, nombre, padre_id)
           VALUES ('subramo','softseguros',$1,$2,$3)`,
          [`${10 + RAMOS.indexOf(ramo)}.${j + 1}`, sub, padre]);
      }
    }
    console.log('[seed-demo] catálogos listos');

    // ── Asesores ──
    const asesorNames = ['Laura Gómez','Carlos Pérez','Ana Martínez','Jorge Díaz','Marcela Rojas'];
    const asesorIds: string[] = [];
    for (const [i, nombre] of asesorNames.entries()) {
      const r = await c.query<{ id: string }>(
        `INSERT INTO asesores (nombre, email, softseguros_id) VALUES ($1,$2,$3) RETURNING id`,
        [nombre, nombre.toLowerCase().replace(/\s/g, '.') + '@conrs.com.co', 100 + i]);
      asesorIds.push(r.rows[0].id);
    }
    // Vincular usuarios demo a asesores
    await c.query(`UPDATE usuarios SET asesor_id = $1 WHERE email = 'asesor@seguros.local'`, [asesorIds[0]]);
    console.log('[seed-demo] asesores listos');

    // ── Links de pago por asesor ──
    const linkTokens = new Map<string, string>();
    for (const [i, aid] of asesorIds.entries()) {
      const token = `lnk_${aid.slice(0, 8)}_${i}`;
      linkTokens.set(aid, token);
      await c.query(
        `INSERT INTO links_pago (token, asesor_id, campaña, url_destino) VALUES ($1,$2,$3,'https://conrs.com.co/cotizar')`,
        [token, aid, `Campaña ${ASEGURADORAS[i % ASEGURADORAS.length]} ${RAMOS[i % RAMOS.length]}`]);
    }

    // ── Clientes (~30) ──
    const clienteIds: { id: string; doc: string; nombre: string; email: string; asesor_idx: number }[] = [];
    for (let i = 0; i < 30; i++) {
      const nom = rnd(NOMBRES), ape = `${rnd(APELLIDOS)} ${rnd(APELLIDOS)}`;
      const doc = String(ri(1000000000, 1999999999));
      const email = `${nom.toLowerCase()}.${ape.split(' ')[0].toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')}@gmail.com`;
      const ciudad = rnd(CIUDADES);
      const r = await c.query<{ id: string }>(
        `INSERT INTO clientes (tipo_doc, numero_doc, nombres, apellidos, email, telefono,
                               direccion, softseguros_id, raw_softseguros)
         VALUES ('CC',$1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [doc, nom, ape, email, `3${ri(10, 99)}${ri(1000000, 9999999)}`,
         { ciudad, direccion: `Calle ${ri(1, 200)} # ${ri(1, 99)}-${ri(1, 50)}`, barrio: rnd(['Chapinero','La Soledad','La Ceiba','El Poblado','Centro']) },
         9000 + i, { demo: true }]);
      clienteIds.push({ id: r.rows[0].id, doc, nombre: `${nom} ${ape}`, email, asesor_idx: ri(0, asesorIds.length - 1) });
    }
    console.log('[seed-demo] clientes listos');

    // ── Leads (~25, algunos convertidos) ──
    const estadosLead = ['nuevo','enviado_softseguros','convertido','convertido','descartado','convertido'];
    for (let i = 0; i < 25; i++) {
      const cl = rnd(clienteIds);
      const origen = rnd(['formulario','link_pago','cotizador']);
      const aid = asesorIds[cl.asesor_idx];
      const token = linkTokens.get(aid);
      await c.query(
        `INSERT INTO leads (origen, asesor_id, canal, nombre, email, telefono, tipo_doc, numero_doc,
                            utm, estado, cliente_id, creado_en)
         VALUES ($1,$2,$3,$4,$5,$6,'CC',$7,$8,$9,$10, now() - ($11 || ' days')::interval)`,
        [origen, aid, origen === 'link_pago' ? 'link_asesor' : 'web_directa',
         cl.nombre, cl.email, '3001234567', cl.doc,
         { source: rnd(['google','facebook','instagram','whatsapp','direct']), medium: 'cpc', campaign: rnd(['vida_2026','autos_q4','salud_empresas']), term: rnd(['seguro de vida','todo riesgo','medicina prepagada']), content: null, link_token: origen === 'link_pago' ? token : null },
         rnd(estadosLead), cl.id, ri(0, 60)]);
    }
    // Eventos web (~150)
    for (let i = 0; i < 150; i++) {
      const aid = rnd(asesorIds);
      await c.query(
        `INSERT INTO eventos_web (tipo, sesion_id, visitante_hash, url, asesor_id, link_token, payload, creado_en)
         VALUES ($1,$2,$3,$4,$5,$6,$7, now() - ($8 || ' hours')::interval)`,
        [rnd(['pageview','pageview','pageview','click_link','form_start','payment_view']),
         `ses_${ri(10000, 99999)}`, `vh_${ri(1000, 9999)}`,
         rnd(['/','/vida','/salud','/autos','/cotizar','/mascotas']),
         aid, linkTokens.get(aid),
         { ref: rnd(['google','fb','ig']) }, ri(0, 720)]);
    }
    console.log('[seed-demo] leads y eventos listos');

    // ── Negocios + Pólizas + Pagos (~45 pólizas) ──
    const estadosPoliza = ['vigente','vigente','vigente','vigente','emitida','renovada','anulada'];
    for (let i = 0; i < 45; i++) {
      const cl = rnd(clienteIds);
      const ramo = rnd(RAMOS);
      const asm = rnd(ASEGURADORAS);
      const tipo = ramo === 'ARL' || ramo === 'Cumplimiento' ? 'colectiva' : (Math.random() < 0.85 ? 'individual' : 'colectiva');
      const estado = rnd(estadosPoliza);
      const fechaEmision = new Date();
      fechaEmision.setMonth(fechaEmision.getMonth() - ri(0, 11));
      fechaEmision.setDate(ri(1, 28));
      const primaNeta = rf(400000, 8500000);
      const primaTotal = Math.round(primaNeta * rf(1.25, 1.38));
      const asesor = asesorIds[cl.asesor_idx];
      const canal = rnd(CANALES);

      const neg = await c.query<{ id: string }>(
        `INSERT INTO negocios (cliente_id, asesor_id, etapa, estado, canal, utm,
                               valor_estimado, fecha_apertura, fecha_cierre)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [cl.id, asesor, rnd(['ganado','ganado','en_negociacion','perdido']), estado === 'anulada' ? 'perdido' : 'ganado',
         canal, { source: 'web', link_token: canal === 'link_asesor' ? linkTokens.get(asesor) : null },
         primaTotal, fechaEmision.toISOString().slice(0, 10),
         estado === 'anulada' ? null : new Date(fechaEmision.getTime() + ri(5, 30) * 86400000).toISOString().slice(0, 10)]);

      const pol = await c.query<{ id: string }>(
        `INSERT INTO polizas (cliente_id, negocio_id, aseguradora_id, ramo_id, tipo, estado,
                              numero_poliza, prima_neta, prima_total, fecha_emision,
                              fecha_vencimiento, fecha_carga, raw_softseguros)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
        [cl.id, neg.rows[0].id, catIds.get(`asm:${asm}`), ramoIds.get(ramo), tipo, estado,
         `POL-${String(100000 + i)}`, primaNeta, primaTotal,
         fechaEmision.toISOString().slice(0, 10),
         new Date(fechaEmision.getTime() + 365 * 86400000).toISOString().slice(0, 10),
         new Date(fechaEmision.getTime() + 30 * 86400000).toISOString().slice(0, 10),
         { demo: true, aseguradora: asm, ramo }]);

      // 1-3 pagos por póliza (cuotas)
      const cuotas = ri(1, 3);
      for (let q = 0; q < cuotas; q++) {
        const valorCuota = Math.round(primaTotal / cuotas);
        const fechaPago = new Date(fechaEmision.getTime() + q * 30 * 86400000 + ri(0, 10) * 86400000);
        await c.query(
          `INSERT INTO pagos (poliza_id, cliente_id, tipo, valor, fecha_pago, medio_pago,
                              comision, retencion, estado, numero_recibo)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
          [pol.rows[0].id, cl.id, rnd(TIPOS_PAGO), valorCuota,
           fechaPago.toISOString().slice(0, 10), rnd(MEDIOS),
           Math.round(valorCuota * rf(0.08, 0.15)), Math.round(valorCuota * rf(0.02, 0.04)),
           'aplicado', `REC-${ri(50000, 99999)}`]);
      }

      // 20% de pólizas con siniestro
      if (Math.random() < 0.2) {
        await c.query(
          `INSERT INTO siniestros (poliza_id, cliente_id, tipo_siniestro, estado,
                                   fecha_aviso, valor_reclamado, valor_pagado)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [pol.rows[0].id, cl.id, rnd(['Accidente de tránsito','Enfermedad','Robo','Incendio','Muerte']),
           rnd(['en_revision','aprobado','pagado','rechazado']),
           new Date(fechaEmision.getTime() + ri(30, 300) * 86400000).toISOString().slice(0, 10),
           rf(500000, 5000000), Math.random() < 0.5 ? rf(300000, 4000000) : null]);
      }
    }
    console.log('[seed-demo] negocios/pólizas/pagos/siniestros listos');

    // ── Metas: global + por ramo prioritario, 3 meses ──
    const hoy = new Date();
    const periodos = [0, 1, 2].map((m) => {
      const d = new Date(hoy.getFullYear(), hoy.getMonth() - m, 1);
      return d.toISOString().slice(0, 7);
    });
    const mesesNombres = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
    void mesesNombres;
    for (const per of periodos) {
      await c.query(
        `INSERT INTO metas (periodo, tipo_base, alcance, monto_objetivo, umbral_verde, umbral_amarillo, prioridad)
         VALUES ($1,'prima_neta','global',85000000,90,70,1)`, [per]);
      for (const ramo of ['Autos','Vida','Salud']) {
        await c.query(
          `INSERT INTO metas (periodo, tipo_base, alcance, ramo_id, monto_objetivo, umbral_verde, umbral_amarillo, prioridad)
           VALUES ($1,'prima_neta','ramo',$2,$3,85,60,1)`,
          [per, ramoIds.get(ramo), ramo === 'Autos' ? 35000000 : ramo === 'Vida' ? 30000000 : 20000000]);
      }
      await c.query(
        `INSERT INTO metas (periodo, tipo_base, alcance, aseguradora_id, monto_objetivo, umbral_verde, umbral_amarillo, prioridad)
         VALUES ($1,'prima_neta','aseguradora',$2,25000000,90,70,2)`,
        [per, catIds.get('asm:SURA')]);
      // Metas combinadas aseguradora+ramo (ej. SURA autos, SURA vida)
      for (const [asmNombre, ramoNombre, monto] of [
        ['SURA', 'Autos', 12000000], ['SURA', 'Vida', 8000000],
        ['HDI Seguros', 'Autos', 9000000], ['AXA Colpatria', 'Salud', 6000000],
      ] as const) {
        await c.query(
          `INSERT INTO metas (periodo, tipo_base, alcance, aseguradora_id, ramo_id,
                              monto_objetivo, umbral_verde, umbral_amarillo, umbral_naranja, prioridad)
           VALUES ($1,'prima_neta','aseguradora_ramo',$2,$3,$4,90,70,50,1)`,
          [per, catIds.get(`asm:${asmNombre}`), ramoIds.get(ramoNombre), monto]);
      }
    }
    console.log('[seed-demo] metas listas');

    // ── Incidencias (~12) con causa raíz y solución ──
    const incidencias = [
      ['error_direccion','Dirección de inmueble rechazada por AXA Colpatria','La dirección registrada no incluía barrio ni código postal válido según validación de la aseguradora.','Falta de campos obligatorios en el formulario de la web pública.','Se agregaron campos barrio y código postal al formulario; se reenvió la solicitud y fue aprobada. Se actualizó la base de conocimiento BK-001.','resuelta',45],
      ['validacion_documento','Cédula de ciudadanía rechazada por HDI','El número de documento presentaba un dígito de verificación inválido según algoritmo de la DIAN.','Error de digitación del cliente al digitar su documento en el cotizador.','Se implementó validación de dígito de verificación en frontend antes de enviar a Softseguros.','resuelta',120],
      ['sincronizacion','Póliza no aparece en tablero BI','El ETL de pólizas falló por timeout en la página 7 del endpoint paginado.','Rate limit de Softseguros durante la carga histórica nocturna.','Se aumentó SOFTSEGUROS_RATE_LIMIT_MS a 800ms y se agregó reintento con backoff. Verificado en sync_log id 34.','resuelta',90],
      ['pago_rechazado','Recaudo PSE rechazado por fondos insuficientes','El pago del cliente fue rechazado por el medio de pago PSE.','El cliente no tenía saldo suficiente en la cuenta origen.','Se contactó al cliente, se generó nuevo link de pago y se aplicó al día siguiente. Comisión no aplica por recaudo fallido.','cerrada',2880],
      ['error_direccion','Coordenadas GPS incorrectas en riesgo locativo','La geolocalización capturada por el navegador móvil tenía precisión de ±500m.','Permiso de ubicación impreciso en el dispositivo del cliente.','Se solicitó al cliente capturar desde desktop con pin manual. Póliza emitida correctamente.','resuelta',60],
      ['validacion_documento','NIT de empresa con dígito de verificación errado','El NIT registrado en Softseguros no coincidía con el validado por la DIAN en Siigo.','Diferencia entre el NIT operativo y el fiscal del cliente empresa.','Se homologó el NIT fiscal en ambos sistemas; se documentó como caso especial para PYME.','en_proceso',null],
      ['poliza_anulada','Anulación solicitada por cliente (duplicidad)','El cliente contrató la misma póliza dos veces por error en el formulario.','Falta de validación de pólizas existentes antes de emitir.','Se gestionó anulación en Softseguros con devolución de prima. Se agregó alerta de duplicidad por documento+ramo.','resuelta',1440],
      ['sincronizacion','Factura Siigo no aparece como validada DIAN','La factura electrónica quedó en estado pendiente más de 48h.','Cuota técnica de facturación electrónica de Siigo excedida en fecha de cierre.','Se reintentó la validación manualmente desde el panel Siigo; CUFE generado correctamente.','resuelta',180],
      ['pago_rechazado','Pago de cuota en oficina no registrado en Softseguros','El recibo físico de caja no fue digitalizado en el sistema.','Falta de digitación oportuna por parte de caja.','Se digitó el pago con soporte escaneado; se actualizó cartera y comisión del asesor.','en_proceso',null],
      ['otro','Cliente no recibe correo de confirmación de póliza','El correo del cliente rebotó por buzón lleno.','Problema del lado del cliente, no de la plataforma.','Se contactó por teléfono y se validó dirección de correo correcta.','cerrada',4320],
      ['error_direccion','Barrio no reconocido en catálogo de aseguradora','El barrio del cliente no existía en el catálogo geográfico de la aseguradora.','Barrios nuevos o informales no cargados en el catálogo.','Se usó dirección alternativa con punto de referencia; aseguradora aceptó excepción manual.','resuelta',240],
      ['validacion_documento','Documento de identidad de menor de edad','El tomador era menor de edad y la póliza debía emitirse a nombre del acudiente.','Error de perfilamiento del cotizador que no detectó mayoría de edad.','Se corrigió el perfil a nombre del padre/acudiente; se documentó validación de edad en cotizador.','resuelta',300],
    ];
    for (const [cat, titulo, desc, causa, solucion, estado, tiempo] of incidencias) {
      const resuelta = estado === 'resuelta' || estado === 'cerrada';
      await c.query(
        `INSERT INTO incidencias (categoria, titulo, descripcion, causa_raiz, solucion, estado,
                                  severidad, tiempo_resolucion_min, origen, etiquetas, resuelta_en, creado_en)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'panel',$9,$10, now() - ($11 || ' days')::interval)`,
        [cat, titulo, desc, causa, solucion, estado, cat === 'pago_rechazado' ? 'alta' : 'media',
         tiempo, ['demo','prioridad'], resuelta ? new Date() : null, ri(1, 45)]);
    }
    console.log('[seed-demo] incidencias listas');

    // ── Tickets web ──
    const tickets = [
      ['Laura Gómez','laura.gomez@gmail.com','3001234567','No me llega el link de pago','Hola, solicité el link de pago de mi póliza de autos hace 2 horas y no me ha llegado al correo. ¿Me pueden ayudar?'],
      ['Carlos Pérez','carlos.perez@hotmail.com','3109876543','Error en mi dirección','Mi dirección aparece mal en la póliza, dice Calle 45 pero vivo en Calle 50. Necesito corregirlo urgente.'],
      ['Ana Martínez','ana.martinez@gmail.com','3155551234','Consulta sobre cobertura','Quiero saber si mi póliza de salud cubre cirugías estéticas o solo las reconstructivas.'],
      ['Jorge Díaz','jorge.diaz@yahoo.com','3188887777','No puedo pagar mi cuota','Se me venció la cuota este mes y quiero saber si puedo pagarla en efectivo en oficina o solo por PSE.'],
      ['Marcela Rojas','marcela.rojas@gmail.com','3212345678','Cambio de titular','Necesito cambiar el tomador de la póliza de vida porque vendí el vehículo.'],
    ];
    for (const [nom, email, tel, asunto, msg] of tickets) {
      await c.query(
        `INSERT INTO web_tickets (nombre, email, telefono, asunto, mensaje, estado, payload)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [nom, email, tel, asunto, msg, rnd(['nuevo','en_proceso','resuelto']), { fuente: 'boton_ayuda_web' }]);
    }
    console.log('[seed-demo] tickets listos');

    // ── Siigo: terceros + facturas para ~10 clientes ──
    const clientesSiigo = pick(clienteIds, 10);
    for (const [i, cl] of clientesSiigo.entries()) {
      const t = await c.query<{ id: string }>(
        `INSERT INTO siigo_terceros (siigo_id, tipo_doc, numero_doc, tipo_persona, regimen, cliente_id, raw)
         VALUES ($1,'CC',$2,'natural','común',$3,$4) RETURNING id`,
        [`SIIGO-${9000 + i}`, cl.doc, cl.id, { demo: true }]);
      void t;
      for (let f = 0; f < ri(1, 3); f++) {
        const fecha = new Date(); fecha.setMonth(fecha.getMonth() - ri(0, 6));
        const subtotal = rf(300000, 2000000);
        const imp = Math.round(subtotal * 0.19);
        await c.query(
          `INSERT INTO siigo_facturas (siigo_id, numero, cliente_id, fecha, subtotal, impuestos, total,
                                       estado_dian, cufe, raw)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
          [`FAC-${ri(100000, 999999)}`, `FEV-${String(1000 + i)}-${f}`, cl.id,
           fecha.toISOString().slice(0, 10), subtotal, imp, subtotal + imp,
           rnd(['validada','validada','validada','pendiente']),
           `CUFE-${ri(100000000000, 999999999999)}`, { demo: true }]);
      }
    }
    console.log('[seed-demo] datos Siigo listos');

    // ── Base de conocimiento (3 artículos desde incidencias resueltas) ──
    const bk = await c.query<{ id: string }>(
      `SELECT id FROM incidencias WHERE categoria = 'error_direccion' AND estado = 'resuelta' LIMIT 1`);
    if (bk.rows[0]) {
      await c.query(
        `INSERT INTO base_conocimiento (incidencia_id, titulo, contenido, categoria, tags, pasos_solucion, publicado)
         VALUES ($1,'Cómo corregir dirección de inmueble rechazada por aseguradora',
          'Cuando una aseguradora rechaza la dirección por falta de campos, siga estos pasos...',
          'error_direccion','{direccion,formulario,web}',
          $2, TRUE)`,
        [bk.rows[0].id, JSON.stringify([
          { paso: 1, detalle: 'Verificar que el formulario incluya barrio y código postal' },
          { paso: 2, detalle: 'Validar la dirección en el catálogo geográfico de la aseguradora' },
          { paso: 3, detalle: 'Reenviar la solicitud desde Softseguros con la dirección corregida' },
        ])]);
    }
    console.log('[seed-demo] base de conocimiento lista');
  });

  console.log('[seed-demo] ¡completado!');
  await pool.end();
}

main().catch(async (err) => {
  console.error('[seed-demo] error:', err);
  await pool.end();
  process.exit(1);
});

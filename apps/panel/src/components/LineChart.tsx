interface SerieDef {
  key: string;
  label: string;
  color: string;
  /** formato del valor mostrado (default: número) */
  format?: (n: number) => string;
}

interface Props {
  /** etiquetas del eje X (una por punto) */
  labels: string[];
  /** una fila por punto: { prima_neta: 123, recaudo: 45, ... } */
  data: Record<string, number | string>[];
  series: SerieDef[];
  height?: number;
  /** mostrar % de participación de cada serie en la leyenda */
  showShare?: boolean;
  /** normalizar cada serie contra su propio máximo (para métricas de escalas distintas, ej. cantidad vs %) */
  perSeries?: boolean;
}

const W = 800;
const PAD = { top: 16, right: 16, bottom: 34, left: 60 };

/**
 * Gráfico de líneas SVG sin dependencias.
 * Cada serie se normaliza contra el máximo global (comparación honesta
 * de magnitud entre métricas distintas).
 */
export default function LineChart({ labels, data, series, height = 240, showShare = true, perSeries = false }: Props) {
  const innerW = W - PAD.left - PAD.right;
  const innerH = height - PAD.top - PAD.bottom;

  const valores = series.map((s) => data.map((d) => Number(d[s.key] ?? 0)));
  const maxGlobal = Math.max(...valores.flat(), 1);
  const maxPorSerie = perSeries ? valores.map((vs) => Math.max(...vs, 1)) : null;

  const x = (i: number) => PAD.left + (data.length <= 1 ? innerW / 2 : (i / (data.length - 1)) * innerW);
  const y = (si: number, v: number) => {
    const max = maxPorSerie ? maxPorSerie[si] : maxGlobal;
    return PAD.top + innerH - (v / max) * innerH;
  };

  // % de participación de cada serie sobre la suma de todas
  const totales = series.map((_, si) => valores[si].reduce((a, b) => a + b, 0));
  const granTotal = totales.reduce((a, b) => a + b, 0) || 1;

  const fmt = (si: number, v: number) => series[si].format ? series[si].format!(v) : v.toLocaleString('es-CO');

  return (
    <div className="line-chart">
      <svg viewBox={`0 0 ${W} ${height}`} className="line-chart-svg" preserveAspectRatio="none">
        {/* grid horizontal */}
        {[0, 0.25, 0.5, 0.75, 1].map((f) => (
          <line key={f} x1={PAD.left} x2={W - PAD.right}
            y1={PAD.top + innerH * (1 - f)} y2={PAD.top + innerH * (1 - f)}
            stroke="var(--border)" strokeWidth="1" strokeDasharray="3 4" />
        ))}
        {/* líneas */}
        {series.map((s, si) => {
          const pts = valores[si].map((v, i) => `${x(i)},${y(si, v)}`).join(' ');
          const area = `${PAD.left},${PAD.top + innerH} ${pts} ${W - PAD.right},${PAD.top + innerH}`;
          return (
            <g key={s.key}>
              <polygon points={area} fill={s.color} opacity="0.08" />
              <polyline points={pts} fill="none" stroke={s.color} strokeWidth="2.5"
                strokeLinejoin="round" strokeLinecap="round" />
              {valores[si].map((v, i) => (
                <circle key={i} cx={x(i)} cy={y(si, v)} r="3" fill={s.color}>
                  <title>{`${labels[i]} — ${s.label}: ${fmt(si, v)}`}</title>
                </circle>
              ))}
            </g>
          );
        })}
        {/* etiquetas eje X (muestreo si hay muchas) */}
        {labels.map((l, i) => {
          const paso = Math.ceil(labels.length / 12);
          if (i % paso !== 0 && i !== labels.length - 1) return null;
          return (
            <text key={i} x={x(i)} y={height - 10} textAnchor="middle"
              fontSize="10" fill="var(--muted)">{l}</text>
          );
        })}
      </svg>

      {/* leyenda con % de participación */}
      <div className="line-legend">
        {series.map((s, si) => (
          <span key={s.key} className="legend-item">
            <i style={{ background: s.color }} />
            {s.label}
            <strong>{fmt(si, totales[si])}</strong>
            {showShare && <em className="legend-pct">{((totales[si] / granTotal) * 100).toFixed(1)}%</em>}
          </span>
        ))}
      </div>
    </div>
  );
}

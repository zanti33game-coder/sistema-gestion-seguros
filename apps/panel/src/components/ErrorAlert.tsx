interface Props {
  message: string;
  /** Texto corto visible sin desplegar; por defecto los primeros ~80 chars */
  summary?: string;
}

/**
 * Error compacto y desplegable: el resumen siempre visible, la descripción
 * técnica completa solo al hacer clic. Evita que mensajes largos rompan
 * el layout en móvil.
 */
export default function ErrorAlert({ message, summary }: Props) {
  const corto = summary ?? (message.length > 90 ? `${message.slice(0, 90)}…` : message);
  const esLargo = message.length > 90;
  if (!esLargo) {
    return <div className="alert alert-error">{message}</div>;
  }
  return (
    <details className="alert alert-error alert-collapsible">
      <summary>{corto}</summary>
      <p className="alert-detail">{message}</p>
    </details>
  );
}

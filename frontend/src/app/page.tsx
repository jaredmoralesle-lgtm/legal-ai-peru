"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8001";
const TOKEN_KEY = "legal_ai_peru_token";

interface Usuario {
  id: string;
  nombre: string;
  correo: string;
  fecha_registro?: string;
}

interface PaginaDoc {
  pagina?: number;
  numero?: number;
  texto?: string;
  contenido?: string;
}

interface Documento {
  id: string;
  nombre: string;
  tipo: string;
  paginas?: number | PaginaDoc[];
  texto?: string;
  contenido_paginas?: PaginaDoc[];
  fecha_subida?: string;
}

interface Expediente {
  id: string;
  titulo: string;
  numero?: string;
  materia?: string;
  documentos: Documento[];
}

interface RespuestaVivo {
  id: string;
  pregunta: string;
  respuesta: string;
  hora: string;
}

interface AudioAudiencia {
  id: string;
  nombre: string;
  hora: string;
  url: string | null;
  blob: Blob | null;
  duracion: number;
}

interface AudioGuardado {
  id: string;
  nombre: string;
  archivoNombre: string;
  url: string;
  blob: Blob;
  hora: string;
  analisis?: string;
}

type Pestana =
  | "leer"
  | "resumen"
  | "analisis"
  | "integral"
  | "audiencia"
  | "transcripcion"
  | "audiencia_vivo"
  | "analisis_audio";

const DOC_COLORS = [
  { dot: "bg-amber-400", pill: "border-amber-500/40 bg-amber-500/10 text-amber-300" },
  { dot: "bg-emerald-400", pill: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300" },
  { dot: "bg-sky-400", pill: "border-sky-500/40 bg-sky-500/10 text-sky-300" },
  { dot: "bg-violet-400", pill: "border-violet-500/40 bg-violet-500/10 text-violet-300" },
  { dot: "bg-rose-400", pill: "border-rose-500/40 bg-rose-500/10 text-rose-300" },
  { dot: "bg-cyan-400", pill: "border-cyan-500/40 bg-cyan-500/10 text-cyan-300" },
];

const ETIQUETAS_AUDIO = ["Juez", "Fiscal", "Defensa", "Demandante", "Demandado", "Testigo"];

function getDocColor(index: number) {
  return DOC_COLORS[index % DOC_COLORS.length];
}

function esImagen(nombre: string) {
  return /\.(jpg|jpeg|png|webp)$/i.test(nombre);
}

function esPdf(nombre: string) {
  return /\.pdf$/i.test(nombre);
}

function formatearDuracion(seg: number) {
  const m = Math.floor(seg / 60);
  const s = seg % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function contarPaginas(doc: Documento): number {
  if (typeof doc.paginas === "number") return doc.paginas;
  if (Array.isArray(doc.paginas)) return doc.paginas.length;
  if (Array.isArray(doc.contenido_paginas)) return doc.contenido_paginas.length;
  return 0;
}

function obtenerTextoDoc(doc: Documento): string {
  if (typeof doc.texto === "string" && doc.texto.trim()) {
    return doc.texto;
  }
  const lista = Array.isArray(doc.paginas)
    ? doc.paginas
    : Array.isArray(doc.contenido_paginas)
    ? doc.contenido_paginas
    : [];

  if (lista.length > 0) {
    return lista
      .map((p, idx) => {
        const num = p.pagina ?? p.numero ?? idx + 1;
        const body = (p.texto ?? p.contenido ?? "").trim();
        return lista.length > 1 ? `--- Página ${num} ---\n${body}` : body;
      })
      .filter((t) => t.length > 0)
      .join("\n\n");
  }
  return "";
}

function renderTextoConCitas(texto: string, documentos: Documento[]) {
  const regex = /(\[[^\]]+\])/g;
  const partes = texto.split(regex);

  return partes.map((parte, idx) => {
    if (parte.startsWith("[") && parte.endsWith("]")) {
      const contenido = parte.slice(1, -1);
      const docIdx = documentos.findIndex((d) =>
        contenido.toLowerCase().includes(d.nombre.toLowerCase().replace(/\.[^.]+$/, ""))
      );
      const color =
        docIdx >= 0
          ? getDocColor(docIdx).pill
          : "border-amber-500/40 bg-amber-500/10 text-amber-300";
      return (
        <span
          key={idx}
          className={`inline-block mx-0.5 px-2 py-0.5 rounded-full text-[11px] font-medium border align-middle ${color}`}
        >
          {contenido}
        </span>
      );
    }

    const boldParts = parte.split(/(\*\*[^*]+\*\*)/g);
    return (
      <React.Fragment key={idx}>
        {boldParts.map((bp, bIdx) => {
          if (bp.startsWith("**") && bp.endsWith("**")) {
            const label = bp.slice(2, -2);
            if (/hecho documentado/i.test(label)) {
              return (
                <span
                  key={bIdx}
                  className="inline-block px-2 py-0.5 mr-1 rounded bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs font-semibold"
                >
                  {label}
                </span>
              );
            }
            if (/inferencia/i.test(label)) {
              return (
                <span
                  key={bIdx}
                  className="inline-block px-2 py-0.5 mr-1 rounded bg-sky-500/15 border border-sky-500/40 text-sky-300 text-xs font-semibold"
                >
                  {label}
                </span>
              );
            }
            if (/(pendiente|riesgo|contradicci[oó]n|alerta|no verificado)/i.test(label)) {
              return (
                <span
                  key={bIdx}
                  className="inline-block px-2 py-0.5 mr-1 rounded bg-rose-500/15 border border-rose-500/40 text-rose-300 text-xs font-semibold"
                >
                  {label}
                </span>
              );
            }
            return (
              <strong key={bIdx} className="font-semibold text-stone-100">
                {label}
              </strong>
            );
          }
          return <React.Fragment key={bIdx}>{bp}</React.Fragment>;
        })}
      </React.Fragment>
    );
  });
}

function VisorAnalisisEstructurado({
  texto,
  documentos,
  titulo,
  cargando,
  onRegenerar,
}: {
  texto: string;
  documentos: Documento[];
  titulo: string;
  cargando: boolean;
  onRegenerar: () => void;
}) {
  const [copiado, setCopiado] = useState(false);

  const secciones = useMemo(() => {
    if (!texto) return [];
    const lineas = texto.split("\n");
    const bloques: { titulo: string; cuerpo: string[] }[] = [];
    let actual: { titulo: string; cuerpo: string[] } | null = null;

    for (const lineaRaw of lineas) {
      const linea = lineaRaw.trim();
      if (!linea) continue;
      if (/^#{1,3}\s+/.test(linea)) {
        if (actual) bloques.push(actual);
        actual = { titulo: linea.replace(/^#{1,3}\s+/, "").replace(/\*\*/g, ""), cuerpo: [] };
      } else {
        if (!actual) {
          actual = { titulo: "", cuerpo: [] };
        }
        actual.cuerpo.push(linea);
      }
    }
    if (actual) bloques.push(actual);
    return bloques;
  }, [texto]);

  const copiar = async () => {
    await navigator.clipboard.writeText(texto);
    setCopiado(true);
    setTimeout(() => setCopiado(false), 1800);
  };

  if (cargando) {
    return (
      <div className="max-w-4xl mx-auto py-16 text-center">
        <div className="inline-block h-8 w-8 rounded-full border-2 border-amber-500 border-t-transparent animate-spin mb-4" />
        <p className="text-stone-300 text-sm">Analizando con Gemini...</p>
      </div>
    );
  }

  if (!texto) {
    return (
      <div className="max-w-3xl mx-auto py-16 text-center">
        <p className="text-stone-400 text-sm mb-4">
          Aún no se ha generado <span className="text-amber-400 font-medium">{titulo}</span>.
        </p>
        <button
          onClick={onRegenerar}
          className="px-5 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-stone-950 font-semibold text-sm transition"
        >
          Generar {titulo}
        </button>
      </div>
    );
  }

  let contador = 0;

  return (
    <div className="max-w-4xl mx-auto space-y-5 pb-12">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-serif font-semibold text-amber-400">{titulo}</h2>
        <div className="flex items-center gap-2">
          <button
            onClick={copiar}
            className="px-3 py-1.5 rounded-lg border border-stone-700 bg-stone-900 hover:bg-stone-800 text-stone-200 text-xs transition"
          >
            {copiado ? "Copiado" : "Copiar"}
          </button>
          <button
            onClick={onRegenerar}
            className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-stone-950 font-semibold text-xs transition"
          >
            Regenerar
          </button>
        </div>
      </div>

      {secciones.map((sec, idx) => {
        if (sec.titulo && sec.cuerpo.length === 0) {
          return (
            <div
              key={idx}
              className="rounded-xl border border-amber-500/30 bg-stone-900/70 px-5 py-3"
            >
              <h3 className="text-sm font-semibold tracking-wide uppercase text-amber-400">
                {sec.titulo}
              </h3>
            </div>
          );
        }

        contador += 1;
        const numero = contador;

        return (
          <div
            key={idx}
            className="rounded-2xl border border-stone-800 bg-stone-900/90 p-5 shadow-lg"
          >
            {sec.titulo && (
              <div className="flex items-center gap-3 mb-3">
                <span className="h-7 w-7 rounded-full bg-amber-500/20 border border-amber-500/50 text-amber-400 text-xs font-bold flex items-center justify-center shrink-0">
                  {numero}
                </span>
                <h3 className="text-base font-semibold text-stone-100">{sec.titulo}</h3>
              </div>
            )}
            <div className="space-y-2.5 text-sm leading-relaxed text-stone-300">
              {sec.cuerpo.map((linea, lIdx) => {
                const esBullet = /^[-*•]\s+/.test(linea);
                const textoLimpio = linea.replace(/^[-*•]\s+/, "");
                return esBullet ? (
                  <div key={lIdx} className="flex items-start gap-2.5 pl-1">
                    <span className="mt-2 h-1.5 w-1.5 rounded-full bg-amber-400 shrink-0" />
                    <p className="flex-1">{renderTextoConCitas(textoLimpio, documentos)}</p>
                  </div>
                ) : (
                  <p key={lIdx}>{renderTextoConCitas(textoLimpio, documentos)}</p>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default function Home() {
  // Autenticación
  const [verificandoSesion, setVerificandoSesion] = useState(true);
  const [token, setToken] = useState<string | null>(null);
  const [usuario, setUsuario] = useState<Usuario | null>(null);
  const [modoAuth, setModoAuth] = useState<"login" | "registro">("login");
  const [authNombre, setAuthNombre] = useState("");
  const [authCorreo, setAuthCorreo] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authCargando, setAuthCargando] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Aplicación
  const [expedientes, setExpedientes] = useState<Expediente[]>([]);
  const [expedienteActivoId, setExpedienteActivoId] = useState<string | null>(null);
  const [docActivoId, setDocActivoId] = useState<string | null>(null);
  const [pestana, setPestana] = useState<Pestana>("leer");

  const [mostrarNuevoExp, setMostrarNuevoExp] = useState(false);
  const [nuevoTitulo, setNuevoTitulo] = useState("");
  const [nuevoNumero, setNuevoNumero] = useState("");
  const [nuevaMateria, setNuevaMateria] = useState("Civil");

  const [subiendo, setSubiendo] = useState(false);
  const [analisisCache, setAnalisisCache] = useState<Record<string, string>>({});
  const [cargandoAnalisis, setCargandoAnalisis] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Estados de Transcripción
  const [escuchando, setEscuchando] = useState(false);
  const [silenciado, setSilenciado] = useState(false);
  const [transcripcion, setTranscripcion] = useState("");
  const [preguntaRapida, setPreguntaRapida] = useState("");
  const [consultandoVivo, setConsultandoVivo] = useState(false);
  const [historialVivo, setHistorialVivo] = useState<RespuestaVivo[]>([]);
  const recognitionRef = useRef<any>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Estados de Audiencia en tiempo real (grabación)
  const [audiosAudiencia, setAudiosAudiencia] = useState<AudioAudiencia[]>([
    {
      id: "audio-inicial-1",
      nombre: "Juez",
      hora: "",
      url: null,
      blob: null,
      duracion: 0,
    },
  ]);
  const [grabandoId, setGrabandoId] = useState<string | null>(null);
  const [segundosGrabacion, setSegundosGrabacion] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<any>(null);

  // Estados de Audios guardados / subidos (panel izquierdo) y análisis IA de audio
  const [audiosGuardados, setAudiosGuardados] = useState<AudioGuardado[]>([]);
  const [audioSeleccionadoId, setAudioSeleccionadoId] = useState<string | null>(null);
  const [analizandoAudio, setAnalizandoAudio] = useState(false);
  const audioUploadRef = useRef<HTMLInputElement | null>(null);

  const authHeaders = (t?: string | null): HeadersInit => {
    const activo = t ?? token;
    return activo ? { Authorization: `Bearer ${activo}` } : {};
  };

  const expedienteActivo = useMemo(
    () => expedientes.find((e) => e.id === expedienteActivoId) || null,
    [expedientes, expedienteActivoId]
  );

  const docActivo = useMemo(() => {
    if (!expedienteActivo) return null;
    return (
      expedienteActivo.documentos.find((d) => d.id === docActivoId) ||
      expedienteActivo.documentos[0] ||
      null
    );
  }, [expedienteActivo, docActivoId]);

  const audioSeleccionado = useMemo(
    () => audiosGuardados.find((a) => a.id === audioSeleccionadoId) || null,
    [audiosGuardados, audioSeleccionadoId]
  );

  const cargarExpedientes = async (seleccionarId?: string, tok?: string | null) => {
    const t = tok ?? token;
    if (!t) return;
    try {
      const res = await fetch(`${API_URL}/expedientes`, {
        headers: authHeaders(t),
      });
      if (res.status === 401) {
        cerrarSesionLocal();
        return;
      }
      if (!res.ok) throw new Error("No se pudo conectar con el servidor.");
      const raw = await res.json();
      const data: Expediente[] = Array.isArray(raw) ? raw : [];
      setExpedientes(data);
      const idObjetivo =
        seleccionarId !== undefined
          ? seleccionarId
          : expedienteActivoId && data.some((e) => e.id === expedienteActivoId)
          ? expedienteActivoId
          : data[0]?.id || null;
      setExpedienteActivoId(idObjetivo);
      const exp = data.find((e) => e.id === idObjetivo);
      if (exp && Array.isArray(exp.documentos) && exp.documentos.length > 0 && !docActivoId) {
        setDocActivoId(exp.documentos[0].id);
      }
      setErrorMsg(null);
    } catch (err: any) {
      setErrorMsg(err.message || "Error al cargar expedientes.");
    }
  };

  const cerrarSesionLocal = () => {
    localStorage.removeItem(TOKEN_KEY);
    setToken(null);
    setUsuario(null);
    setExpedientes([]);
    setExpedienteActivoId(null);
    setDocActivoId(null);
    setAnalisisCache({});
    setHistorialVivo([]);
    setTranscripcion("");
    setErrorMsg(null);
  };

  useEffect(() => {
    const guardado = localStorage.getItem(TOKEN_KEY);
    if (!guardado) {
      setVerificandoSesion(false);
      return;
    }
    fetch(`${API_URL}/auth/yo`, { headers: authHeaders(guardado) })
      .then((res) => {
        if (!res.ok) throw new Error("Sesión expirada");
        return res.json();
      })
      .then((data) => {
        setToken(guardado);
        setUsuario(data.usuario);
        return cargarExpedientes(undefined, guardado);
      })
      .catch(() => {
        localStorage.removeItem(TOKEN_KEY);
      })
      .finally(() => setVerificandoSesion(false));

    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {}
      }
      if (timerRef.current) clearInterval(timerRef.current);
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((tr) => tr.stop());
      }
    };
  }, []);

  const enviarAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthCargando(true);
    setAuthError(null);
    try {
      const endpoint = modoAuth === "registro" ? "/auth/registro" : "/auth/login";
      const payload =
        modoAuth === "registro"
          ? { nombre: authNombre, correo: authCorreo, password: authPassword }
          : { correo: authCorreo, password: authPassword };

      const res = await fetch(`${API_URL}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || "No se pudo completar la operación.");
      }

      localStorage.setItem(TOKEN_KEY, data.token);
      setToken(data.token);
      setUsuario(data.usuario);
      setAuthNombre("");
      setAuthCorreo("");
      setAuthPassword("");
      setPestana("leer");
      await cargarExpedientes(undefined, data.token);
    } catch (err: any) {
      setAuthError(err.message || "Error de autenticación.");
    } finally {
      setAuthCargando(false);
    }
  };

  const cerrarSesion = async () => {
    if (token) {
      try {
        await fetch(`${API_URL}/auth/logout`, {
          method: "POST",
          headers: authHeaders(token),
        });
      } catch {}
    }
    cerrarSesionLocal();
  };

  const crearExpediente = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nuevoTitulo.trim() || !token) return;
    try {
      const res = await fetch(`${API_URL}/expedientes`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({
          titulo: nuevoTitulo.trim(),
          numero: nuevoNumero.trim(),
          materia: nuevaMateria.trim() || "Civil",
        }),
      });
      if (!res.ok) throw new Error("Error al crear el expediente.");
      const creado: Expediente = await res.json();
      setNuevoTitulo("");
      setNuevoNumero("");
      setMostrarNuevoExp(false);
      setDocActivoId(null);
      setPestana("leer");
      await cargarExpedientes(creado.id);
    } catch (err: any) {
      setErrorMsg(err.message);
    }
  };

  const eliminarExpediente = async (expId: string, titulo: string) => {
    const ok = window.confirm(`¿Eliminar el expediente "${titulo}" y todos sus documentos?`);
    if (!ok) return;
    try {
      const res = await fetch(`${API_URL}/expedientes/${expId}`, {
        method: "DELETE",
        headers: authHeaders(),
      });
      if (!res.ok) {
        const txt = await res.text();
        throw new Error(txt || "No se pudo eliminar el expediente.");
      }
      if (expedienteActivoId === expId) {
        setExpedienteActivoId(null);
        setDocActivoId(null);
        setPestana("leer");
      }
      await cargarExpedientes();
    } catch (err: any) {
      setErrorMsg(err.message || "Error al eliminar el expediente.");
    }
  };

  const subirDocumentos = async (files: FileList | null) => {
    if (!files || files.length === 0 || !expedienteActivo) return;
    setSubiendo(true);
    setErrorMsg(null);
    try {
      const formData = new FormData();
      for (const file of Array.from(files)) {
        formData.append("archivos", file);
      }
      const res = await fetch(`${API_URL}/expedientes/${expedienteActivo.id}/documentos`, {
        method: "POST",
        headers: authHeaders(),
        body: formData,
      });
      if (!res.ok) {
        const txt = await res.text();
        throw new Error(`Error al subir documentos: ${txt}`);
      }
      await cargarExpedientes(expedienteActivo.id);
      setPestana("leer");
    } catch (err: any) {
      setErrorMsg(err.message || "Error al subir documentos.");
    } finally {
      setSubiendo(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const eliminarDocumento = async (expId: string, docId: string, nombre: string) => {
    const ok = window.confirm(`¿Eliminar "${nombre}" de este expediente?`);
    if (!ok) return;
    try {
      const res = await fetch(`${API_URL}/expedientes/${expId}/documentos/${docId}`, {
        method: "DELETE",
        headers: authHeaders(),
      });
      if (!res.ok) throw new Error("No se pudo eliminar el documento.");
      if (docActivoId === docId) setDocActivoId(null);
      await cargarExpedientes(expId);
    } catch (err: any) {
      setErrorMsg(err.message);
    }
  };

  const ejecutarAnalisis = async (
    tipo: "resumen" | "analisis" | "integral" | "audiencia",
    forzar = false
  ) => {
    if (!expedienteActivo || expedienteActivo.documentos.length === 0) return;
    const key = `${expedienteActivo.id}:${tipo}`;
    if (!forzar && analisisCache[key]) return;

    setCargandoAnalisis(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`${API_URL}/expedientes/${expedienteActivo.id}/analizar`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({ tipo }),
      });
      if (!res.ok) {
        const txt = await res.text();
        throw new Error(txt || "Error al analizar.");
      }
      const data = await res.json();
      setAnalisisCache((prev) => ({ ...prev, [key]: data.resultado || data.analisis || "" }));
    } catch (err: any) {
      setErrorMsg(err.message || "Error al generar análisis.");
    } finally {
      setCargandoAnalisis(false);
    }
  };

  const cambiarPestana = (nueva: Pestana) => {
    setPestana(nueva);
    if (
      nueva === "resumen" ||
      nueva === "analisis" ||
      nueva === "integral" ||
      nueva === "audiencia"
    ) {
      ejecutarAnalisis(nueva);
    }
  };

  // --- Funciones de Transcripción ---
  const iniciarMicrofono = () => {
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setErrorMsg(
        "Tu navegador no soporta reconocimiento de voz. Usa Google Chrome o Microsoft Edge."
      );
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = "es-PE";
    recognition.continuous = true;
    recognition.interimResults = true;

    recognition.onresult = (event: any) => {
      if (silenciado) return;
      let textoFinal = "";
      for (let i = 0; i < event.results.length; i++) {
        textoFinal += event.results[i][0].transcript + " ";
      }
      setTranscripcion(textoFinal.trim());
    };

    recognition.onerror = (event: any) => {
      console.warn("SpeechRecognition error:", event.error);
      if (event.error === "not-allowed") {
        setErrorMsg("Permite el acceso al micrófono en tu navegador.");
        setEscuchando(false);
      }
    };

    recognition.onend = () => {
      if (escuchando) {
        try {
          recognition.start();
        } catch {}
      }
    };

    recognitionRef.current = recognition;
    recognition.start();
    setEscuchando(true);
    setSilenciado(false);
    setErrorMsg(null);
  };

  const detenerMicrofono = () => {
    setEscuchando(false);
    setSilenciado(false);
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {}
      recognitionRef.current = null;
    }
  };

  const alternarSilencio = () => {
    setSilenciado((prev) => !prev);
  };

  const consultarAsesorVivo = async (textoConsulta: string) => {
    const pregunta = textoConsulta.trim();
    if (!pregunta || !expedienteActivo) return;
    setConsultandoVivo(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`${API_URL}/expedientes/${expedienteActivo.id}/asesor-vivo`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({ pregunta }),
      });
      if (!res.ok) {
        const txt = await res.text();
        throw new Error(txt || "No se pudo consultar al asesor.");
      }
      const data = await res.json();
      const ahora = new Date();
      const hora = ahora.toLocaleTimeString("es-PE", {
        hour: "numeric",
        minute: "2-digit",
        second: "2-digit",
      });
      setHistorialVivo((prev) => [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          pregunta,
          respuesta: data.respuesta || data.sugerencia || "",
          hora,
        },
        ...prev,
      ]);
      setPreguntaRapida("");
    } catch (err: any) {
      setErrorMsg(err.message || "Error al consultar asesor.");
    } finally {
      setConsultandoVivo(false);
    }
  };

  const eliminarPreguntaVivo = (id: string) => {
    setHistorialVivo((prev) => prev.filter((item) => item.id !== id));
  };

  const limpiarHistorialVivo = () => {
    const ok = window.confirm("¿Eliminar todas las preguntas del historial?");
    if (ok) setHistorialVivo([]);
  };

  // --- Funciones de Audiencia en tiempo real (grabación) ---
  const agregarNuevoAudio = () => {
    const nuevo: AudioAudiencia = {
      id: `audio-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      nombre: `Audio ${audiosAudiencia.length + 1}`,
      hora: "",
      url: null,
      blob: null,
      duracion: 0,
    };
    setAudiosAudiencia((prev) => [...prev, nuevo]);
  };

  const renombrarAudio = (id: string, nombre: string) => {
    setAudiosAudiencia((prev) =>
      prev.map((a) => (a.id === id ? { ...a, nombre } : a))
    );
  };

  const eliminarAudio = (id: string) => {
    if (grabandoId === id) {
      detenerGrabacionAudio();
    }
    setAudiosAudiencia((prev) => {
      const target = prev.find((a) => a.id === id);
      if (target?.url) URL.revokeObjectURL(target.url);
      return prev.filter((a) => a.id !== id);
    });
  };

  const iniciarGrabacionAudio = async (id: string) => {
    if (grabandoId && grabandoId !== id) {
      detenerGrabacionAudio();
    }
    setErrorMsg(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          audioChunksRef.current.push(e.data);
        }
      };

      const inicioMs = Date.now();
      recorder.onstop = () => {
        const blob = new Blob(audioChunksRef.current, { type: "audio/webm" });
        const url = URL.createObjectURL(blob);
        const dur = Math.max(1, Math.round((Date.now() - inicioMs) / 1000));
        const hora = new Date().toLocaleTimeString("es-PE", {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        });

        setAudiosAudiencia((prev) =>
          prev.map((a) => {
            if (a.id !== id) return a;
            if (a.url) URL.revokeObjectURL(a.url);
            return { ...a, url, blob, duracion: dur, hora };
          })
        );

        if (mediaStreamRef.current) {
          mediaStreamRef.current.getTracks().forEach((tr) => tr.stop());
          mediaStreamRef.current = null;
        }
        if (timerRef.current) {
          clearInterval(timerRef.current);
          timerRef.current = null;
        }
        setGrabandoId(null);
        setSegundosGrabacion(0);
      };

      recorder.start();
      setGrabandoId(id);
      setSegundosGrabacion(0);
      timerRef.current = setInterval(() => {
        setSegundosGrabacion((s) => s + 1);
      }, 1000);
    } catch {
      setErrorMsg("Permite el acceso al micrófono en tu navegador para grabar audio.");
    }
  };

  const detenerGrabacionAudio = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
    }
  };

  // --- Funciones de Biblioteca de Audios (izquierda) y Análisis con IA ---
  const descargarYGuardarAudio = (audio: AudioAudiencia) => {
    if (!audio.blob) return;
    const limpio = audio.nombre.trim().replace(/[^a-zA-Z0-9áéíóúÁÉÍÓÚñÑ_-]+/g, "_") || "audio";
    const archivoNombre = `${limpio}.webm`;

    // 1. Descargar a la PC
    const downloadUrl = URL.createObjectURL(audio.blob);
    const a = document.createElement("a");
    a.href = downloadUrl;
    a.download = archivoNombre;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);

    // 2. Guardar en el panel izquierdo "Audios"
    const nuevoGuardado: AudioGuardado = {
      id: `guardado-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      nombre: audio.nombre.trim() || "Audio",
      archivoNombre,
      url: URL.createObjectURL(audio.blob),
      blob: audio.blob,
      hora:
        audio.hora ||
        new Date().toLocaleTimeString("es-PE", {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        }),
    };
    setAudiosGuardados((prev) => [nuevoGuardado, ...prev]);
    setAudioSeleccionadoId(nuevoGuardado.id);
  };

  const subirArchivosAudio = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const nuevos: AudioGuardado[] = Array.from(files).map((file) => ({
      id: `subido-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      nombre: file.name.replace(/\.[^.]+$/, ""),
      archivoNombre: file.name,
      url: URL.createObjectURL(file),
      blob: file,
      hora: new Date().toLocaleTimeString("es-PE", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      }),
    }));
    setAudiosGuardados((prev) => [...nuevos, ...prev]);
    if (nuevos[0]) setAudioSeleccionadoId(nuevos[0].id);
    if (audioUploadRef.current) audioUploadRef.current.value = "";
  };

  const eliminarAudioGuardado = (id: string) => {
    setAudiosGuardados((prev) => {
      const target = prev.find((x) => x.id === id);
      if (target) URL.revokeObjectURL(target.url);
      return prev.filter((x) => x.id !== id);
    });
    if (audioSeleccionadoId === id) {
      setAudioSeleccionadoId(null);
      if (pestana === "analisis_audio") setPestana("audiencia_vivo");
    }
  };

  const analizarAudioConIA = async (item: AudioGuardado) => {
    if (!expedienteActivo) {
      setErrorMsg("Selecciona o crea un expediente primero para cruzar el audio.");
      return;
    }
    setAudioSeleccionadoId(item.id);
    setPestana("analisis_audio");
    setAnalizandoAudio(true);
    setErrorMsg(null);
    try {
      const formData = new FormData();
      formData.append("audio", item.blob, item.archivoNombre);
      formData.append("hablante", item.nombre || "Interviniente");

      const res = await fetch(`${API_URL}/expedientes/${expedienteActivo.id}/analizar-audio`, {
        method: "POST",
        headers: authHeaders(),
        body: formData,
      });
      if (!res.ok) {
        const txt = await res.text();
        throw new Error(txt || "No se pudo analizar el audio.");
      }
      const data = await res.json();
      setAudiosGuardados((prev) =>
        prev.map((a) => (a.id === item.id ? { ...a, analisis: data.resultado || "" } : a))
      );
    } catch (err: any) {
      setErrorMsg(err.message || "Error al analizar el audio con Gemini.");
    } finally {
      setAnalizandoAudio(false);
    }
  };

  const analizarDesdeGrabacion = (audio: AudioAudiencia) => {
    if (!audio.blob) return;
    const limpio = audio.nombre.trim().replace(/[^a-zA-Z0-9áéíóúÁÉÍÓÚñÑ_-]+/g, "_") || "audio";
    const tempItem: AudioGuardado = {
      id: `guardado-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      nombre: audio.nombre.trim() || "Audio",
      archivoNombre: `${limpio}.webm`,
      url: URL.createObjectURL(audio.blob),
      blob: audio.blob,
      hora:
        audio.hora ||
        new Date().toLocaleTimeString("es-PE", {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        }),
    };
    setAudiosGuardados((prev) => [tempItem, ...prev]);
    analizarAudioConIA(tempItem);
  };

  if (verificandoSesion) {
    return (
      <div className="min-h-screen bg-stone-950 text-stone-300 flex items-center justify-center">
        <div className="text-center space-y-3">
          <div className="inline-block h-8 w-8 rounded-full border-2 border-amber-500 border-t-transparent animate-spin" />
          <p className="text-xs">Cargando LEGAL AI PERÚ...</p>
        </div>
      </div>
    );
  }

  if (!usuario || !token) {
    return (
      <div className="min-h-screen bg-stone-950 text-stone-100 flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl border border-stone-800 bg-stone-900/90 p-7 shadow-2xl space-y-6">
          <div className="flex flex-col items-center text-center gap-2">
            <div className="h-14 w-14 rounded-2xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center font-serif font-bold text-xl text-amber-400 tracking-wider">
              JCM
            </div>
            <h1 className="text-xl font-serif font-bold tracking-wide text-stone-100">
              LEGAL AI PERÚ
            </h1>
            <p className="text-xs text-stone-400">
              Cada cuenta mantiene sus expedientes y documentos privados.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-stone-950 border border-stone-800">
            <button
              type="button"
              onClick={() => {
                setModoAuth("login");
                setAuthError(null);
              }}
              className={`py-2 rounded-lg text-xs font-semibold transition ${
                modoAuth === "login"
                  ? "bg-amber-500 text-stone-950"
                  : "text-stone-400 hover:text-stone-100"
              }`}
            >
              Iniciar sesión
            </button>
            <button
              type="button"
              onClick={() => {
                setModoAuth("registro");
                setAuthError(null);
              }}
              className={`py-2 rounded-lg text-xs font-semibold transition ${
                modoAuth === "registro"
                  ? "bg-amber-500 text-stone-950"
                  : "text-stone-400 hover:text-stone-100"
              }`}
            >
              Crear cuenta
            </button>
          </div>

          {authError && (
            <div className="px-3.5 py-2.5 rounded-xl border border-red-500/40 bg-red-500/10 text-red-300 text-xs">
              {authError}
            </div>
          )}

          <form onSubmit={enviarAuth} className="space-y-4">
            {modoAuth === "registro" && (
              <div className="space-y-1.5">
                <label className="text-xs text-stone-300">Nombre completo</label>
                <input
                  type="text"
                  required
                  value={authNombre}
                  onChange={(e) => setAuthNombre(e.target.value)}
                  placeholder="Ej. Jared Mendoza"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-stone-950 border border-stone-700 text-sm text-stone-100 focus:outline-none focus:border-amber-500"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-xs text-stone-300">Correo electrónico</label>
              <input
                type="email"
                required
                value={authCorreo}
                onChange={(e) => setAuthCorreo(e.target.value)}
                placeholder="correo@ejemplo.com"
                className="w-full px-3.5 py-2.5 rounded-xl bg-stone-950 border border-stone-700 text-sm text-stone-100 focus:outline-none focus:border-amber-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs text-stone-300">Contraseña</label>
              <input
                type="password"
                required
                minLength={6}
                value={authPassword}
                onChange={(e) => setAuthPassword(e.target.value)}
                placeholder="Mínimo 6 caracteres"
                className="w-full px-3.5 py-2.5 rounded-xl bg-stone-950 border border-stone-700 text-sm text-stone-100 focus:outline-none focus:border-amber-500"
              />
            </div>

            <button
              type="submit"
              disabled={authCargando}
              className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-stone-950 font-semibold text-sm transition"
            >
              {authCargando
                ? "Procesando..."
                : modoAuth === "registro"
                ? "Registrarme"
                : "Entrar"}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const tieneDocs = (expedienteActivo?.documentos?.length || 0) > 0;
  const keyActual = expedienteActivo ? `${expedienteActivo.id}:${pestana}` : "";
  const totalPaginasActivo = docActivo ? contarPaginas(docActivo) : 0;
  const textoDocActivo = docActivo ? obtenerTextoDoc(docActivo) : "";

  return (
    <div className="min-h-screen bg-stone-950 text-stone-100 flex">
      {/* Sidebar izquierdo */}
      <aside className="w-64 shrink-0 border-r border-stone-800 bg-stone-900/60 flex flex-col">
        <div className="p-4 border-b border-stone-800 flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center font-serif font-bold text-amber-400 tracking-wider">
            JCM
          </div>
          <div>
            <h1 className="text-sm font-serif font-bold tracking-wide text-stone-100">
              LEGAL AI PERÚ
            </h1>
            <p className="text-[11px] text-stone-400">Asistente jurídico</p>
          </div>
        </div>

        <div className="p-3 border-b border-stone-800">
          <button
            onClick={() => setMostrarNuevoExp((v) => !v)}
            className="w-full py-2 px-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-stone-950 font-semibold text-xs transition"
          >
            + Nuevo expediente
          </button>

          {mostrarNuevoExp && (
            <form onSubmit={crearExpediente} className="mt-3 space-y-2">
              <input
                type="text"
                placeholder="Nombre del caso"
                value={nuevoTitulo}
                onChange={(e) => setNuevoTitulo(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-stone-950 border border-stone-700 text-xs text-stone-100 focus:outline-none focus:border-amber-500"
                required
              />
              <input
                type="text"
                placeholder="N.° expediente (opcional)"
                value={nuevoNumero}
                onChange={(e) => setNuevoNumero(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-stone-950 border border-stone-700 text-xs text-stone-100 focus:outline-none focus:border-amber-500"
              />
              <input
                type="text"
                placeholder="Materia (Civil, Penal...)"
                value={nuevaMateria}
                onChange={(e) => setNuevaMateria(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-stone-950 border border-stone-700 text-xs text-stone-100 focus:outline-none focus:border-amber-500"
              />
              <button
                type="submit"
                className="w-full py-1.5 rounded-lg bg-stone-800 hover:bg-stone-700 text-amber-400 text-xs font-medium"
              >
                Crear
              </button>
            </form>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-4">
          {/* Expedientes */}
          <div className="space-y-3">
            {expedientes.length === 0 ? (
              <p className="text-xs text-stone-500 text-center py-4">
                Crea un expediente para comenzar.
              </p>
            ) : (
              expedientes.map((exp) => {
                const activo = exp.id === expedienteActivoId;
                return (
                  <div
                    key={exp.id}
                    className={`rounded-xl border transition ${
                      activo
                        ? "border-amber-500/40 bg-stone-900"
                        : "border-stone-800 bg-stone-950/50 hover:border-stone-700"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-1 px-3 py-2.5">
                      <button
                        onClick={() => {
                          setExpedienteActivoId(exp.id);
                          setDocActivoId(exp.documentos[0]?.id || null);
                          setPestana("leer");
                        }}
                        className="flex-1 min-w-0 text-left"
                      >
                        <p className="text-xs font-semibold text-stone-100 truncate">
                          {exp.titulo}
                        </p>
                        <p className="text-[11px] text-amber-400/90 truncate">
                          {exp.numero ? `${exp.numero} · ` : ""}
                          {exp.materia || "Civil"}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => eliminarExpediente(exp.id, exp.titulo)}
                        title="Eliminar expediente"
                        className="text-stone-500 hover:text-red-400 px-1.5 py-0.5 rounded transition shrink-0 text-xs"
                      >
                        ✕
                      </button>
                    </div>

                    {activo && exp.documentos.length > 0 && (
                      <div className="px-2 pb-2 space-y-1 border-t border-stone-800 pt-2">
                        {exp.documentos.map((doc, dIdx) => {
                          const color = getDocColor(dIdx);
                          const seleccionado = docActivo?.id === doc.id && pestana === "leer";
                          return (
                            <div
                              key={doc.id}
                              className={`flex items-center gap-2 px-2 py-1.5 rounded-lg text-[11px] transition ${
                                seleccionado
                                  ? "bg-amber-500/15 text-amber-200"
                                  : "text-stone-300 hover:bg-stone-800"
                              }`}
                            >
                              <span className={`h-2 w-2 rounded-full shrink-0 ${color.dot}`} />
                              <button
                                onClick={() => {
                                  setDocActivoId(doc.id);
                                  setPestana("leer");
                                }}
                                className="flex-1 text-left truncate"
                                title={doc.nombre}
                              >
                                {doc.nombre}
                              </button>
                              <button
                                type="button"
                                onClick={() => eliminarDocumento(exp.id, doc.id, doc.nombre)}
                                title="Eliminar documento"
                                className="text-stone-500 hover:text-red-400 px-1 transition shrink-0"
                              >
                                ✕
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Nuevo apartado: Audios guardados y subidos */}
          <div className="border-t border-stone-800 pt-3 space-y-2">
            <div className="flex items-center justify-between px-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
                Audios ({audiosGuardados.length})
              </p>
              <input
                ref={audioUploadRef}
                type="file"
                multiple
                accept="audio/*,.mp3,.wav,.m4a,.webm,.ogg"
                className="hidden"
                onChange={(e) => subirArchivosAudio(e.target.files)}
              />
              <button
                type="button"
                onClick={() => audioUploadRef.current?.click()}
                className="text-[11px] px-2 py-0.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20 transition"
              >
                + Subir
              </button>
            </div>

            {audiosGuardados.length === 0 ? (
              <p className="text-[11px] text-stone-500 px-1">
                Descarga un audio grabado o sube uno para analizarlo con IA.
              </p>
            ) : (
              <div className="space-y-1.5">
                {audiosGuardados.map((aud) => {
                  const sel =
                    audioSeleccionadoId === aud.id && pestana === "analisis_audio";
                  return (
                    <div
                      key={aud.id}
                      className={`rounded-lg border p-2 space-y-1.5 transition ${
                        sel
                          ? "border-emerald-500/50 bg-emerald-500/10"
                          : "border-stone-800 bg-stone-950/60"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span
                          className="text-[11px] font-semibold text-stone-200 truncate"
                          title={aud.archivoNombre}
                        >
                          {aud.nombre}
                        </span>
                        <button
                          type="button"
                          onClick={() => eliminarAudioGuardado(aud.id)}
                          className="text-stone-500 hover:text-red-400 text-[11px] px-1 shrink-0"
                          title="Quitar audio"
                        >
                          ✕
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (aud.analisis) {
                            setAudioSeleccionadoId(aud.id);
                            setPestana("analisis_audio");
                          } else {
                            analizarAudioConIA(aud);
                          }
                        }}
                        className="w-full py-1 rounded bg-emerald-600/90 hover:bg-emerald-500 text-white text-[11px] font-semibold transition"
                      >
                        {aud.analisis ? "Ver análisis IA" : "Enviar a IA"}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Usuario logueado */}
        <div className="p-3 border-t border-stone-800 bg-stone-950/60 space-y-2">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-stone-200 truncate">{usuario.nombre}</p>
            <p className="text-[11px] text-stone-500 truncate">{usuario.correo}</p>
          </div>
          <button
            type="button"
            onClick={cerrarSesion}
            className="w-full py-1.5 rounded-lg border border-stone-700 bg-stone-900 hover:bg-stone-800 text-stone-300 hover:text-white text-xs transition"
          >
            Cerrar sesión
          </button>
        </div>
      </aside>

      {/* Área principal */}
      <main className="flex-1 flex flex-col min-w-0">
        {/* Barra superior */}
        <header className="h-16 px-5 border-b border-stone-800 bg-stone-950/90 flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h2 className="text-sm font-serif font-bold text-stone-100 truncate">
              {expedienteActivo ? expedienteActivo.titulo : "Sin expediente"}
            </h2>
            {expedienteActivo && (
              <p className="text-[11px] text-amber-400 truncate">
                {expedienteActivo.numero ? `${expedienteActivo.numero} • ` : ""}
                {expedienteActivo.materia || "Civil"}
              </p>
            )}
          </div>

          {tieneDocs && (
            <nav className="flex items-center gap-1 p-1 rounded-xl border border-stone-800 bg-stone-900 overflow-x-auto">
              {(
                [
                  { id: "leer", label: "Leer" },
                  { id: "resumen", label: "Resumen" },
                  { id: "analisis", label: "Análisis" },
                  { id: "integral", label: "Integral" },
                  { id: "audiencia", label: "Audiencia" },
                ] as { id: Pestana; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => cambiarPestana(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition whitespace-nowrap ${
                    pestana === tab.id
                      ? "bg-amber-500 text-stone-950 font-semibold"
                      : "text-stone-300 hover:text-stone-100 hover:bg-stone-800"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
              <button
                onClick={() => cambiarPestana("transcripcion")}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 whitespace-nowrap ${
                  pestana === "transcripcion"
                    ? "bg-rose-600 text-white"
                    : "text-rose-300 hover:text-white hover:bg-rose-600/20"
                }`}
              >
                <span className="h-2 w-2 rounded-full bg-current" />
                Transcripción
              </button>
              <button
                onClick={() => cambiarPestana("audiencia_vivo")}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition whitespace-nowrap ${
                  pestana === "audiencia_vivo"
                    ? "bg-emerald-600 text-white"
                    : "text-emerald-300 hover:text-white hover:bg-emerald-600/20"
                }`}
              >
                Audiencia en vivo
              </button>
            </nav>
          )}

          <div className="shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".pdf,.docx,.jpg,.jpeg,.png,.webp"
              className="hidden"
              onChange={(e) => subirDocumentos(e.target.files)}
            />
            <button
              disabled={!expedienteActivo || subiendo}
              onClick={() => fileInputRef.current?.click()}
              className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-stone-950 font-semibold text-xs transition"
            >
              {subiendo ? "Subiendo..." : "Subir documentos"}
            </button>
          </div>
        </header>

        {errorMsg && (
          <div className="mx-5 mt-3 px-4 py-2.5 rounded-xl border border-red-500/40 bg-red-500/10 text-red-300 text-xs flex items-center justify-between gap-3">
            <span>{errorMsg}</span>
            <button onClick={() => setErrorMsg(null)} className="text-red-300 hover:text-white">
              ✕
            </button>
          </div>
        )}

        <section className="flex-1 overflow-y-auto p-6">
          {!expedienteActivo ? (
            <div className="h-full flex items-center justify-center text-stone-400 text-sm">
              Crea o selecciona un expediente en el panel izquierdo.
            </div>
          ) : !tieneDocs ? (
            <div className="h-full flex flex-col items-center justify-center text-center">
              <p className="text-stone-300 text-base font-medium mb-2">
                Este expediente aún no tiene documentos
              </p>
              <p className="text-stone-500 text-xs mb-5 max-w-md">
                Sube archivos en formato PDF, Word (.docx) o fotos (.jpg, .png, .webp) para habilitar la lectura, el resumen, el análisis, la transcripción y la audiencia en vivo.
              </p>
              <button
                onClick={() => fileInputRef.current?.click()}
                className="px-5 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-stone-950 font-semibold text-sm transition"
              >
                Subir documentos
              </button>
            </div>
          ) : pestana === "leer" && docActivo ? (
            <div className="max-w-5xl mx-auto h-full flex flex-col gap-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-stone-200">{docActivo.nombre}</h3>
                <span className="text-xs text-stone-500">
                  {totalPaginasActivo > 0 ? `${totalPaginasActivo} página(s)` : ""}
                </span>
              </div>

              {esPdf(docActivo.nombre) ? (
                <iframe
                  src={`${API_URL}/expedientes/${expedienteActivo.id}/documentos/${docActivo.id}/archivo?token=${encodeURIComponent(token)}`}
                  className="w-full flex-1 min-h-[75vh] rounded-xl border border-stone-800 bg-white"
                  title={docActivo.nombre}
                />
              ) : esImagen(docActivo.nombre) ? (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  <div className="rounded-xl border border-stone-800 bg-stone-900 p-3 flex items-center justify-center">
                    <img
                      src={`${API_URL}/expedientes/${expedienteActivo.id}/documentos/${docActivo.id}/archivo?token=${encodeURIComponent(token)}`}
                      alt={docActivo.nombre}
                      className="max-h-[70vh] rounded-lg object-contain"
                    />
                  </div>
                  <div className="rounded-xl border border-stone-800 bg-stone-900 p-5 overflow-y-auto max-h-[70vh]">
                    <p className="text-xs font-semibold uppercase tracking-wide text-amber-400 mb-3">
                      Texto extraído (OCR)
                    </p>
                    <pre className="whitespace-pre-wrap text-sm text-stone-200 font-sans leading-relaxed">
                      {textoDocActivo || "No se detectó texto en la imagen."}
                    </pre>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-stone-300 bg-white text-stone-900 p-8 shadow-xl max-w-4xl mx-auto w-full whitespace-pre-wrap text-sm leading-relaxed">
                  {textoDocActivo || "Documento sin texto extraíble."}
                </div>
              )}
            </div>
          ) : pestana === "transcripcion" ? (
            <div className="max-w-4xl mx-auto space-y-5 pb-12">
              <div className="rounded-2xl border border-stone-800 bg-stone-900/90 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-stone-100">
                      Transcripción en vivo (solo texto)
                    </h3>
                    <p className="text-xs text-stone-400">
                      Escucha las preguntas de la audiencia y consulta sugerencias basadas en el expediente.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {!escuchando ? (
                      <button
                        type="button"
                        onClick={iniciarMicrofono}
                        className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold transition"
                      >
                        Activar micrófono
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={alternarSilencio}
                          className={`px-3.5 py-2 rounded-lg text-xs font-semibold border transition ${
                            silenciado
                              ? "border-amber-500/50 bg-amber-500/15 text-amber-300"
                              : "border-stone-700 bg-stone-800 text-stone-200 hover:bg-stone-700"
                          }`}
                        >
                          {silenciado ? "Reanudar micro" : "Silenciar micro"}
                        </button>
                        <button
                          type="button"
                          onClick={detenerMicrofono}
                          className="px-3.5 py-2 rounded-lg bg-stone-800 hover:bg-stone-700 border border-stone-700 text-stone-200 text-xs font-semibold transition"
                        >
                          Detener
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <textarea
                  rows={4}
                  value={transcripcion}
                  onChange={(e) => setTranscripcion(e.target.value)}
                  placeholder="Aquí aparecerá lo que escuche el micrófono (también puedes editar el texto)..."
                  className="w-full rounded-xl bg-stone-950 border border-stone-800 p-4 text-sm text-stone-100 placeholder:text-stone-600 focus:outline-none focus:border-amber-500"
                />

                <div>
                  <button
                    type="button"
                    disabled={consultandoVivo || !transcripcion.trim()}
                    onClick={() => consultarAsesorVivo(transcripcion)}
                    className="px-5 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-stone-950 font-semibold text-sm transition"
                  >
                    {consultandoVivo
                      ? "Consultando asesor..."
                      : "Consultar asesor IA sobre lo escuchado"}
                  </button>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    consultarAsesorVivo(preguntaRapida);
                  }}
                  className="flex items-center gap-2 pt-1"
                >
                  <input
                    type="text"
                    value={preguntaRapida}
                    onChange={(e) => setPreguntaRapida(e.target.value)}
                    placeholder="O escribe una pregunta rápida al asesor..."
                    className="flex-1 rounded-xl bg-stone-950 border border-stone-800 px-4 py-2.5 text-sm text-stone-100 placeholder:text-stone-500 focus:outline-none focus:border-amber-500"
                  />
                  <button
                    type="submit"
                    disabled={consultandoVivo || !preguntaRapida.trim()}
                    className="px-5 py-2.5 rounded-xl bg-stone-800 hover:bg-stone-700 disabled:opacity-50 border border-stone-700 text-stone-100 text-sm font-medium transition"
                  >
                    Preguntar
                  </button>
                </form>
              </div>

              {historialVivo.length > 1 && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={limpiarHistorialVivo}
                    className="text-xs text-stone-400 hover:text-red-400 transition"
                  >
                    Limpiar todas las preguntas ({historialVivo.length})
                  </button>
                </div>
              )}

              {historialVivo.map((item) => (
                <div
                  key={item.id}
                  className="rounded-2xl border border-amber-500/35 bg-stone-900/90 p-5 space-y-3 shadow-lg"
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs font-semibold uppercase tracking-wide text-amber-400">
                      «{item.pregunta}»
                    </span>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-xs text-stone-500 font-mono">{item.hora}</span>
                      <button
                        type="button"
                        onClick={() => eliminarPreguntaVivo(item.id)}
                        title="Eliminar pregunta"
                        className="h-6 w-6 rounded-md border border-stone-700 bg-stone-950 text-stone-400 hover:border-red-500/60 hover:bg-red-500/10 hover:text-red-400 transition flex items-center justify-center text-xs leading-none"
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                  <div className="rounded-xl bg-stone-950 border border-stone-800 p-4 text-sm text-stone-200 leading-relaxed space-y-2">
                    {item.respuesta
                      .split("\n")
                      .filter((l) => l.trim().length > 0)
                      .map((linea, idx) => {
                        const esBullet = /^[-*•]\s+/.test(linea.trim());
                        const contenido = linea.trim().replace(/^[-*•]\s+/, "");
                        return esBullet ? (
                          <div key={idx} className="flex items-start gap-2.5">
                            <span className="mt-2 h-1.5 w-1.5 rounded-full bg-amber-400 shrink-0" />
                            <p className="flex-1">
                              {renderTextoConCitas(contenido, expedienteActivo.documentos)}
                            </p>
                          </div>
                        ) : (
                          <p key={idx}>
                            {renderTextoConCitas(contenido, expedienteActivo.documentos)}
                          </p>
                        );
                      })}
                  </div>
                </div>
              ))}
            </div>
          ) : pestana === "audiencia_vivo" ? (
            <div className="max-w-4xl mx-auto space-y-5 pb-14">
              <div className="rounded-2xl border border-emerald-500/30 bg-stone-900/90 p-5">
                <h3 className="text-base font-serif font-bold text-emerald-400">
                  Uso en audiencia en tiempo real
                </h3>
                <p className="text-xs text-stone-400 mt-1">
                  Graba cada intervención y asígnale el nombre de quien habla. Pulsa{" "}
                  <strong className="text-stone-200">Descargar y guardar</strong> para enviarlo a tu panel izquierdo de <strong className="text-emerald-300">Audios</strong>, o{" "}
                  <strong className="text-amber-300">Analizar con IA</strong> para cruzarlo con el expediente.
                </p>
              </div>

              <div className="space-y-4">
                {audiosAudiencia.map((audio, idx) => {
                  const estaGrabando = grabandoId === audio.id;
                  return (
                    <div
                      key={audio.id}
                      className={`rounded-2xl border p-5 space-y-4 transition ${
                        estaGrabando
                          ? "border-rose-500/70 bg-stone-900 shadow-lg shadow-rose-950/30"
                          : "border-stone-800 bg-stone-900/90"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3 flex-1 min-w-[220px]">
                          <span className="h-7 w-7 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs font-bold flex items-center justify-center shrink-0">
                            {idx + 1}
                          </span>
                          <input
                            type="text"
                            value={audio.nombre}
                            onChange={(e) => renombrarAudio(audio.id, e.target.value)}
                            placeholder="Nombre de quien habla (ej. Juez)"
                            className="flex-1 rounded-xl bg-stone-950 border border-stone-700 px-3.5 py-2 text-sm font-semibold text-stone-100 placeholder:text-stone-500 focus:outline-none focus:border-emerald-500"
                          />
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {!estaGrabando ? (
                            <button
                              type="button"
                              onClick={() => iniciarGrabacionAudio(audio.id)}
                              className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold transition flex items-center gap-1.5"
                            >
                              <span className="h-2 w-2 rounded-full bg-white" />
                              {audio.url ? "Volver a grabar" : "Grabar audio"}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={detenerGrabacionAudio}
                              className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-stone-950 text-xs font-semibold transition flex items-center gap-2"
                            >
                              <span className="h-2 w-2 rounded-sm bg-stone-950 animate-pulse" />
                              Detener ({formatearDuracion(segundosGrabacion)})
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => eliminarAudio(audio.id)}
                            title="Eliminar audio"
                            className="h-8 w-8 rounded-lg border border-stone-700 bg-stone-950 text-stone-400 hover:border-red-500/60 hover:bg-red-500/10 hover:text-red-400 transition flex items-center justify-center text-xs"
                          >
                            ✕
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {ETIQUETAS_AUDIO.map((etiqueta) => (
                          <button
                            key={etiqueta}
                            type="button"
                            onClick={() => renombrarAudio(audio.id, etiqueta)}
                            className={`px-2.5 py-1 rounded-full text-[11px] border transition ${
                              audio.nombre.trim().toLowerCase() === etiqueta.toLowerCase()
                                ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-300 font-semibold"
                                : "border-stone-700 bg-stone-950 text-stone-400 hover:text-stone-200 hover:border-stone-500"
                            }`}
                          >
                            {etiqueta}
                          </button>
                        ))}
                      </div>

                      {audio.url && (
                        <div className="space-y-3">
                          <div className="rounded-xl bg-stone-950 border border-stone-800 p-3 flex flex-col sm:flex-row sm:items-center gap-3">
                            <audio controls src={audio.url} className="w-full h-9" />
                            <div className="text-[11px] text-stone-400 font-mono whitespace-nowrap shrink-0">
                              {formatearDuracion(audio.duracion)}
                              {audio.hora ? ` · ${audio.hora}` : ""}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => descargarYGuardarAudio(audio)}
                              className="px-4 py-2 rounded-lg border border-emerald-500/50 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 text-xs font-semibold transition"
                            >
                              Descargar y guardar en Audios
                            </button>
                            <button
                              type="button"
                              onClick={() => analizarDesdeGrabacion(audio)}
                              className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-stone-950 text-xs font-semibold transition"
                            >
                              Analizar con IA
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="flex justify-center pt-2">
                <button
                  type="button"
                  onClick={agregarNuevoAudio}
                  title="Agregar nuevo audio"
                  className="group flex items-center gap-2.5 px-6 py-3 rounded-2xl border-2 border-dashed border-emerald-500/50 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 hover:text-emerald-200 transition"
                >
                  <span className="h-7 w-7 rounded-full bg-emerald-500 text-stone-950 text-lg font-bold flex items-center justify-center leading-none">
                    +
                  </span>
                  <span className="text-sm font-semibold">Agregar nuevo audio</span>
                </button>
              </div>
            </div>
          ) : pestana === "analisis_audio" ? (
            <div className="max-w-4xl mx-auto space-y-5 pb-14">
              {audioSeleccionado && (
                <div className="rounded-2xl border border-emerald-500/30 bg-stone-900/90 p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs uppercase tracking-wider text-emerald-400 font-semibold">
                        Audio analizado
                      </p>
                      <h3 className="text-base font-serif font-bold text-stone-100">
                        {audioSeleccionado.nombre}
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPestana("audiencia_vivo")}
                      className="px-3 py-1.5 rounded-lg border border-stone-700 bg-stone-950 hover:bg-stone-800 text-stone-300 text-xs transition"
                    >
                      Volver a Audiencia en vivo
                    </button>
                  </div>
                  <audio controls src={audioSeleccionado.url} className="w-full h-9" />
                </div>
              )}

              <VisorAnalisisEstructurado
                texto={audioSeleccionado?.analisis || ""}
                documentos={expedienteActivo.documentos}
                titulo={
                  audioSeleccionado
                    ? `Análisis de audio: ${audioSeleccionado.nombre}`
                    : "Análisis de audio"
                }
                cargando={analizandoAudio}
                onRegenerar={() => {
                  if (audioSeleccionado) analizarAudioConIA(audioSeleccionado);
                }}
              />
            </div>
          ) : (
            <VisorAnalisisEstructurado
              texto={analisisCache[keyActual] || ""}
              documentos={expedienteActivo.documentos}
              titulo={
                pestana === "resumen"
                  ? "Resumen del expediente"
                  : pestana === "analisis"
                  ? "Análisis jurídico"
                  : pestana === "integral"
                  ? "Análisis integral"
                  : "Guía de audiencia"
              }
              cargando={cargandoAnalisis}
              onRegenerar={() =>
                ejecutarAnalisis(
                  pestana as "resumen" | "analisis" | "integral" | "audiencia",
                  true
                )
              }
            />
          )}
        </section>
      </main>
    </div>
  );
}
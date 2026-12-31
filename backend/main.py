import json
import mimetypes
import os
import shutil
import uuid
from datetime import datetime
from typing import List

import fitz  # PyMuPDF
from docx import Document as DocxDocument
from dotenv import load_dotenv
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from google import genai
from google.genai import types
from pydantic import BaseModel

load_dotenv()

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")
MODELO_GEMINI = "gemini-3.5-flash-lite"

client = genai.Client(api_key=GEMINI_API_KEY) if GEMINI_API_KEY else None

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(BASE_DIR, "data")
UPLOADS_DIR = os.path.join(BASE_DIR, "uploads")
DB_FILE = os.path.join(DATA_DIR, "expedientes.json")

os.makedirs(DATA_DIR, exist_ok=True)
os.makedirs(UPLOADS_DIR, exist_ok=True)

app = FastAPI(title="LEGAL AI PERÚ API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def cargar_datos() -> list:
    if not os.path.exists(DB_FILE):
        return []
    try:
        with open(DB_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
        if isinstance(data, list):
            return data
        if isinstance(data, dict):
            if "expedientes" in data and isinstance(data["expedientes"], list):
                return data["expedientes"]
            return [v for v in data.values() if isinstance(v, dict)]
        return []
    except Exception:
        return []


def guardar_datos(expedientes: list):
    with open(DB_FILE, "w", encoding="utf-8") as f:
        json.dump(expedientes, f, ensure_ascii=False, indent=2)


def extraer_texto_pdf(ruta: str) -> list:
    paginas = []
    with fitz.open(ruta) as pdf:
        for i, page in enumerate(pdf):
            paginas.append({"pagina": i + 1, "texto": page.get_text("text").strip()})
    return paginas


def extraer_texto_docx(ruta: str) -> list:
    doc = DocxDocument(ruta)
    parrafos = [p.text.strip() for p in doc.paragraphs if p.text.strip()]
    tablas = []
    for tabla in doc.tables:
        for fila in tabla.rows:
            celdas = [c.text.strip() for c in fila.cells if c.text.strip()]
            if celdas:
                tablas.append(" | ".join(celdas))
    texto_completo = "\n\n".join(parrafos + tablas)
    return [{"pagina": 1, "texto": texto_completo}]


def extraer_texto_imagen(ruta: str) -> list:
    if not client:
        return [{"pagina": 1, "texto": "Falta configurar GEMINI_API_KEY para OCR."}]
    mime_type, _ = mimetypes.guess_type(ruta)
    if not mime_type:
        mime_type = "image/jpeg"
    with open(ruta, "rb") as f:
        img_bytes = f.read()
    resp = client.models.generate_content(
        model=MODELO_GEMINI,
        contents=[
            types.Part.from_bytes(data=img_bytes, mime_type=mime_type),
            "Transcribe fielmente todo el texto visible en esta imagen en español. "
            "Si hay sellos, fechas, firmas o partes ilegibles, indícalo entre corchetes.",
        ],
    )
    return [{"pagina": 1, "texto": (resp.text or "").strip()}]


def construir_contexto_expediente(expediente: dict) -> str:
    bloques = []
    for doc in expediente.get("documentos", []):
        nombre = doc["nombre"]
        paginas = doc.get("paginas", [])
        if isinstance(paginas, list):
            for p in paginas:
                num = p.get("pagina", 1)
                txt = p.get("texto", "").strip()
                if txt:
                    bloques.append(f"[{nombre}, pág. {num}]\n{txt}")
        elif doc.get("texto"):
            bloques.append(f"[{nombre}, pág. 1]\n{doc['texto']}")
    return "\n\n---\n\n".join(bloques)


class NuevoExpediente(BaseModel):
    titulo: str
    numero: str = ""
    materia: str = "Civil"


class SolicitudAnalisis(BaseModel):
    tipo: str


class SolicitudAsesorVivo(BaseModel):
    pregunta: str


@app.get("/")
def inicio():
    return {"estado": "ok", "servicio": "LEGAL AI PERÚ"}


@app.get("/expedientes")
def listar_expedientes():
    return cargar_datos()


@app.post("/expedientes")
def crear_expediente(datos: NuevoExpediente):
    expedientes = cargar_datos()
    nuevo = {
        "id": str(uuid.uuid4())[:8],
        "titulo": datos.titulo.strip(),
        "numero": datos.numero.strip(),
        "materia": datos.materia.strip() or "Civil",
        "fecha_creacion": datetime.now().isoformat(),
        "documentos": [],
    }
    expedientes.insert(0, nuevo)
    guardar_datos(expedientes)
    return nuevo


@app.get("/expedientes/{exp_id}")
def obtener_expediente(exp_id: str):
    expedientes = cargar_datos()
    exp = next((e for e in expedientes if e["id"] == exp_id), None)
    if not exp:
        raise HTTPException(status_code=404, detail="Expediente no encontrado")
    return exp


@app.delete("/expedientes/{exp_id}")
def eliminar_expediente(exp_id: str):
    expedientes = cargar_datos()
    exp = next((e for e in expedientes if e["id"] == exp_id), None)
    if not exp:
        raise HTTPException(status_code=404, detail="Expediente no encontrado")

    for doc in exp.get("documentos", []):
        ruta = doc.get("ruta")
        if ruta and os.path.exists(ruta):
            try:
                os.remove(ruta)
            except Exception:
                pass

    carpeta_exp = os.path.join(UPLOADS_DIR, exp_id)
    if os.path.isdir(carpeta_exp):
        try:
            shutil.rmtree(carpeta_exp)
        except Exception:
            pass

    nuevos = [e for e in expedientes if e["id"] != exp_id]
    guardar_datos(nuevos)
    return {"ok": True, "id": exp_id}


@app.post("/expedientes/{exp_id}/documentos")
async def subir_documentos(exp_id: str, archivos: List[UploadFile] = File(...)):
    expedientes = cargar_datos()
    exp = next((e for e in expedientes if e["id"] == exp_id), None)
    if not exp:
        raise HTTPException(status_code=404, detail="Expediente no encontrado")

    carpeta_exp = os.path.join(UPLOADS_DIR, exp_id)
    os.makedirs(carpeta_exp, exist_ok=True)

    agregados = []
    for archivo in archivos:
        nombre = archivo.filename or "documento"
        ext = os.path.splitext(nombre)[1].lower()
        doc_id = str(uuid.uuid4())[:8]
        ruta_destino = os.path.join(carpeta_exp, f"{doc_id}_{nombre}")

        contenido = await archivo.read()
        with open(ruta_destino, "wb") as f:
            f.write(contenido)

        if ext == ".pdf":
            paginas = extraer_texto_pdf(ruta_destino)
            tipo = "pdf"
        elif ext == ".docx":
            paginas = extraer_texto_docx(ruta_destino)
            tipo = "docx"
        elif ext in {".jpg", ".jpeg", ".png", ".webp"}:
            paginas = extraer_texto_imagen(ruta_destino)
            tipo = "imagen"
        else:
            paginas = [{"pagina": 1, "texto": ""}]
            tipo = "otro"

        texto_total = "\n\n".join(p.get("texto", "") for p in paginas if p.get("texto"))
        doc_obj = {
            "id": doc_id,
            "nombre": nombre,
            "tipo": tipo,
            "ruta": ruta_destino,
            "paginas": paginas,
            "texto": texto_total,
            "fecha_subida": datetime.now().isoformat(),
        }
        exp.setdefault("documentos", []).append(doc_obj)
        agregados.append(doc_obj)

    guardar_datos(expedientes)
    return {"ok": True, "documentos": agregados}


@app.get("/expedientes/{exp_id}/documentos/{doc_id}/archivo")
def ver_archivo_documento(exp_id: str, doc_id: str):
    expedientes = cargar_datos()
    exp = next((e for e in expedientes if e["id"] == exp_id), None)
    if not exp:
        raise HTTPException(status_code=404, detail="Expediente no encontrado")
    doc = next((d for d in exp.get("documentos", []) if d["id"] == doc_id), None)
    if not doc:
        raise HTTPException(status_code=404, detail="Documento no encontrado")
    ruta = doc.get("ruta")
    if not ruta or not os.path.exists(ruta):
        raise HTTPException(status_code=404, detail="Archivo físico no encontrado")
    media_type, _ = mimetypes.guess_type(ruta)
    return FileResponse(ruta, media_type=media_type or "application/octet-stream")


@app.delete("/expedientes/{exp_id}/documentos/{doc_id}")
def eliminar_documento(exp_id: str, doc_id: str):
    expedientes = cargar_datos()
    exp = next((e for e in expedientes if e["id"] == exp_id), None)
    if not exp:
        raise HTTPException(status_code=404, detail="Expediente no encontrado")
    doc = next((d for d in exp.get("documentos", []) if d["id"] == doc_id), None)
    if not doc:
        raise HTTPException(status_code=404, detail="Documento no encontrado")

    ruta = doc.get("ruta")
    if ruta and os.path.exists(ruta):
        try:
            os.remove(ruta)
        except Exception:
            pass

    exp["documentos"] = [d for d in exp.get("documentos", []) if d["id"] != doc_id]
    guardar_datos(expedientes)
    return {"ok": True, "id": doc_id}


@app.post("/expedientes/{exp_id}/analizar")
def analizar_expediente(exp_id: str, body: SolicitudAnalisis):
    if not client:
        raise HTTPException(status_code=500, detail="GEMINI_API_KEY no configurada en .env")

    expedientes = cargar_datos()
    exp = next((e for e in expedientes if e["id"] == exp_id), None)
    if not exp:
        raise HTTPException(status_code=404, detail="Expediente no encontrado")
    if not exp.get("documentos"):
        raise HTTPException(status_code=400, detail="El expediente no tiene documentos")

    contexto = construir_contexto_expediente(exp)
    instrucciones = {
        "resumen": "Elabora un resumen estructurado y claro del expediente.",
        "analisis": "Elabora un análisis jurídico riguroso evaluando tanto la posición del cliente como los posibles argumentos de la contraparte, separando **Hecho documentado**, **Inferencia** y **Pendiente / Riesgo / Contradicción**.",
        "integral": "Elabora un informe integral que combine cronología, hechos probados, contradicciones, vacíos probatorios, fortalezas, debilidades y estrategia procesal (evaluando ambas partes).",
        "audiencia": "Elabora una guía práctica de audiencia: puntos controvertidos, preguntas clave para la contraparte, respuestas sugeridas a posibles objeciones y citas exactas para tener a la mano.",
    }
    tarea = instrucciones.get(body.tipo, instrucciones["resumen"])

    prompt = f"""Eres LEGAL AI PERÚ, un asistente jurídico de apoyo para abogados en el Perú.
Usa formato Markdown con títulos de nivel ###.
Cita siempre el documento y la página exacta entre corchetes, por ejemplo [archivo.pdf, pág. 1].
No inventes leyes, artículos ni hechos que no estén en los documentos.
Distingue claramente usando etiquetas en negrita: **Hecho documentado**, **Inferencia**, **Pendiente** o **Contradicción**.

TAREA:
{tarea}

EXPEDIENTE: {exp['titulo']} ({exp.get('materia', 'Civil')})

DOCUMENTOS:
{contexto}
"""
    resp = client.models.generate_content(model=MODELO_GEMINI, contents=prompt)
    return {"resultado": resp.text or ""}


@app.post("/expedientes/{exp_id}/asesor-vivo")
def asesor_vivo(exp_id: str, body: SolicitudAsesorVivo):
    if not client:
        raise HTTPException(status_code=500, detail="GEMINI_API_KEY no configurada en .env")

    expedientes = cargar_datos()
    exp = next((e for e in expedientes if e["id"] == exp_id), None)
    if not exp:
        raise HTTPException(status_code=404, detail="Expediente no encontrado")

    contexto = construir_contexto_expediente(exp)
    prompt = f"""Eres un asesor jurídico en vivo (solo apoyo escrito, breve y directo) para el abogado durante una audiencia.
Responde en máximo 5 viñetas claras, citando exactamente el documento y página entre corchetes [archivo, pág. X].
No inventes hechos ni normas que no consten en el expediente.

PREGUNTA O LO ESCUCHADO EN AUDIENCIA:
"{body.pregunta}"

DOCUMENTOS DEL EXPEDIENTE:
{contexto}
"""
    resp = client.models.generate_content(model=MODELO_GEMINI, contents=prompt)
    return {"respuesta": resp.text or ""}
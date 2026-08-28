import { NextRequest, NextResponse } from 'next/server';
import { ImageAnnotatorClient } from '@google-cloud/vision';
import { getSession } from '@/lib/auth';

const METADATA_LINE_PATTERNS: RegExp[] = [
  /^estudiante\s*:/i,
  /^curso\s*:/i,
  /^fecha\s*:/i,
  /^nota\s*:/i,
  /^bitacora\b/i,
  /^bitacora\s*n\s*\d+/i,
  /^temas\b/i,
  /^\[?preguntas?\]?$/i,
  /^\d+\s*$/,
];

const PROMPT_LINE_PATTERNS: RegExp[] = [
  /elabore un resumen/i,
  /incluya los temas tratados/i,
  /argumentos principales/i,
  /hilo de conexion|hilo de conexión/i,
  /plantee una pregunta/i,
  /por que le interesa|por qué le interesa/i,
  /como fue mi desempeno|cómo fue mi desempeño/i,
  /que dificultades encontre|qué dificultades encontré/i,
  /como las enfrente|cómo las enfrent[eé]/i,
  /indique claramente/i,
  /verdadero y falso/i,
];

const NOISE_LINE_PATTERNS: RegExp[] = [
  /^[\W_]+$/,
  /^[a-zA-Z]{1,2}$/,
  /^\d+[.)-]?$/,
];

function isMostlyUppercase(line: string): boolean {
  const letters = (line.match(/[a-zA-ZÁÉÍÓÚÜÑáéíóúüñ]/g) ?? []).join('');
  if (letters.length < 4) return false;
  const upperCount = (letters.match(/[A-ZÁÉÍÓÚÜÑ]/g) ?? []).length;
  return upperCount / letters.length > 0.75;
}

function extractHandwrittenAnswers(rawText: string): string {
  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const cleaned = lines.filter((line) => {
    if (line.length <= 1) return false;
    if (line.endsWith(':')) return false;
    if (line.includes('?')) return false;
    if (isMostlyUppercase(line)) return false;
    if (METADATA_LINE_PATTERNS.some((pattern) => pattern.test(line))) return false;
    if (PROMPT_LINE_PATTERNS.some((pattern) => pattern.test(line))) return false;
    if (NOISE_LINE_PATTERNS.some((pattern) => pattern.test(line))) return false;
    return true;
  });

  return cleaned.join('\n');
}

function normalizeText(text: string): string {
  return text
    .replace(/\r/g, '')
    .replace(/\t/g, ' ')
    .replace(/[ ]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session || session.role === 'STUDENT') {
    return NextResponse.json({ success: false, error: 'No autorizado' }, { status: 401 });
  }

  try {
    const { image } = await request.json();

    if (!image) {
      return NextResponse.json({ success: false, error: 'No image provided' }, { status: 400 });
    }

    // Inicializar el cliente de Google Vision
    const client = new ImageAnnotatorClient({
      credentials: {
        client_email: process.env.GOOGLE_CLIENT_EMAIL,
        private_key: process.env.GOOGLE_PRIVATE_KEY?.replace(/\\n/g, '\n'),
      },
      projectId: process.env.GOOGLE_PROJECT_ID,
    });

    // Convertir base64 a buffer
    const imageBuffer = Buffer.from(image, 'base64');

    // Document OCR suele rendir mejor que textDetection para hojas completas.
    const [result] = await client.documentTextDetection({
      image: {
        content: imageBuffer,
      },
      imageContext: {
        languageHints: ['es', 'es-419'],
      },
    });

    const docText = result.fullTextAnnotation?.text ?? '';
    const detections = result.textAnnotations;
    const fallbackText = detections && detections[0] ? detections[0].description ?? '' : '';
    const fullText = normalizeText(docText || fallbackText);

    const handwrittenOnlyText = normalizeText(extractHandwrittenAnswers(fullText));
    const finalText = handwrittenOnlyText || fullText;

    return NextResponse.json({
      success: true,
      text: finalText || 'No se encontró texto en la imagen'
    });

  } catch (error) {
    console.error('Error en OCR:', error);
    return NextResponse.json({
      success: false,
      error: 'Error al procesar la imagen'
    }, { status: 500 });
  }
}
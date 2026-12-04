// Historial de las iteraciones de entrenamiento (CRISP-DM), medido siempre
// en el conjunto de PRUEBA. Fuentes: ml/modelos*/**/metricas.json (it. 2 a
// 9), resultados de la it. 1 y ml/modelos/duplicados/resumen_duplicados.json.
// Validación y prueba son los mismos 980/981 productos desde la it. 2.

export interface Iteracion {
  numero: number;
  nombre: string;
  descripcion: string;
  enProduccion?: boolean;
  noPublicada?: boolean;
  entrenamiento: number; // productos de entrenamiento
  resnet: { acc: number; f1: number };
  efficientnet: { acc: number; f1: number };
  beto: { acc: number; f1: number };
  tfidf: { acc: number; f1: number };
  fusion: { acc: number; f1: number };
  duplicadosPrecision?: number;
  // Modelo de imagen principal (el que mide OE1). Hasta la it. 8 es ResNet-50.
  imagen?: { nombre: string; acc: number; f1: number };
}

const BASE: Iteracion[] = [
  {
    numero: 1, nombre: "It. 1", descripcion: "Solo Shopify, entrenamiento inicial", entrenamiento: 2054,
    resnet: { acc: 0.662, f1: 0.642 }, efficientnet: { acc: 0.592, f1: 0.471 }, beto: { acc: 0.61, f1: 0.362 },
    tfidf: { acc: 0.678, f1: 0.658 }, fusion: { acc: 0.687, f1: 0.656 },
  },
  {
    numero: 2, nombre: "It. 2", descripcion: "3 fuentes, traducción y LP-FT", entrenamiento: 4573,
    resnet: { acc: 0.732, f1: 0.694 }, efficientnet: { acc: 0.714, f1: 0.699 }, beto: { acc: 0.822, f1: 0.775 },
    tfidf: { acc: 0.835, f1: 0.799 }, fusion: { acc: 0.862, f1: 0.82 },
  },
  {
    numero: 3, nombre: "It. 3", descripcion: "Sobremuestreo de clases pequeñas", entrenamiento: 4573,
    resnet: { acc: 0.747, f1: 0.728 }, efficientnet: { acc: 0.708, f1: 0.695 }, beto: { acc: 0.817, f1: 0.779 },
    tfidf: { acc: 0.831, f1: 0.78 }, fusion: { acc: 0.865, f1: 0.853 }, duplicadosPrecision: 0.934,
  },
  {
    numero: 4, nombre: "It. 4", descripcion: "+1 400 productos en 6 clases pequeñas", entrenamiento: 5973,
    resnet: { acc: 0.747, f1: 0.728 }, efficientnet: { acc: 0.708, f1: 0.695 }, beto: { acc: 0.828, f1: 0.781 },
    tfidf: { acc: 0.836, f1: 0.825 }, fusion: { acc: 0.878, f1: 0.867 }, duplicadosPrecision: 0.929,
  },
  {
    numero: 5, nombre: "It. 5", descripcion: "+3 600 productos en las 21 clases", entrenamiento: 9573,
    resnet: { acc: 0.747, f1: 0.728 }, efficientnet: { acc: 0.708, f1: 0.695 }, beto: { acc: 0.839, f1: 0.82 },
    tfidf: { acc: 0.862, f1: 0.857 }, fusion: { acc: 0.878, f1: 0.863 }, duplicadosPrecision: 0.949,
  },
  {
    numero: 6, nombre: "It. 6", descripcion: "+6 300 productos, 288 px y doble lectura", entrenamiento: 15873, noPublicada: true,
    resnet: { acc: 0.741, f1: 0.72 }, efficientnet: { acc: 0.708, f1: 0.695 }, beto: { acc: 0.834, f1: 0.807 },
    tfidf: { acc: 0.854, f1: 0.838 }, fusion: { acc: 0.875, f1: 0.853 },
  },
  {
    numero: 7, nombre: "It. 7", descripcion: "Fotos reales del equipo, ResNet-50 SWSL y BETO uncased", entrenamiento: 20283,
    resnet: { acc: 0.735, f1: 0.705 }, efficientnet: { acc: 0.742, f1: 0.709 }, beto: { acc: 0.811, f1: 0.81 },
    tfidf: { acc: 0.862, f1: 0.857 }, fusion: { acc: 0.888, f1: 0.876 }, duplicadosPrecision: 0.933,
  },
  {
    numero: 8, nombre: "It. 8", descripcion: "Modelo de texto multilingual-E5 en lugar de BETO", entrenamiento: 20283,
    resnet: { acc: 0.735, f1: 0.705 }, efficientnet: { acc: 0.742, f1: 0.709 }, beto: { acc: 0.874, f1: 0.863 },
    tfidf: { acc: 0.862, f1: 0.857 }, fusion: { acc: 0.899, f1: 0.889 }, duplicadosPrecision: 0.93,
  },
  {
    numero: 9, nombre: "It. 9", descripcion: "Modelo de imagen SigLIP 2 y +18 000 fotos del equipo", entrenamiento: 38343, enProduccion: true,
    resnet: { acc: 0.735, f1: 0.705 }, efficientnet: { acc: 0.742, f1: 0.709 }, beto: { acc: 0.874, f1: 0.863 },
    tfidf: { acc: 0.862, f1: 0.857 }, fusion: { acc: 0.922, f1: 0.912 }, duplicadosPrecision: 0.919,
    imagen: { nombre: "SigLIP 2", acc: 0.879, f1: 0.866 },
  },
];

export const ITERACIONES = BASE.map((i) => ({
  ...i,
  imagen: i.imagen ?? { nombre: "ResNet-50", acc: i.resnet.acc, f1: i.resnet.f1 },
}));

export const EN_PRODUCCION = ITERACIONES.find((i) => i.enProduccion)!;

// Objetivo general: aceptación automática por confianza (diagnóstico it. 9,
// ml/modelos/diagnostico/por_confianza.csv, 980 productos de prueba).
export const AUTOPUBLICACION = { umbral: 0.8, cobertura: 0.604, error: 0.0068 };

# Dataset de entrenamiento — fuentes, licencias y limitaciones

Lo arma `ml/preparar_dataset.py` (orquestador) con `ml/fuentes_datos.py`
(una función por fuente). Cómo correrlo: `docs/ENTRENAMIENTO_LOCAL.md`.

## Por qué hay tres fuentes y no una

La primera versión usaba solo `Shopify/product-catalogue` (split train, 300
por clase) y quedó en **2 935 productos con 11 de las 21 clases por debajo
de 100 ejemplos** — algunas con 10-21 (Relojes 10, Peluches 15, Bloques
18, Balones 21, Fragancias 21). Con 15% para test, esas clases tenían 2-3
ejemplos de prueba: su F1 pasaba a depender de acertar o fallar uno o dos
productos, y el F1-macro (que promedia las 21 clases por igual) quedaba
bajo y muy ruidoso. Contando el dataset COMPLETO (los dos splits, 48 289
productos) con el mismo mapeo, el techo de Shopify para esas clases sigue
siendo bajísimo (Relojes 15, Peluches 18, Fragancias 23, Balones 25,
Bloques 27): no es un problema de tope, el dataset casi no tiene esos
productos. Por eso se suman fuentes con licencia abierta para las clases
débiles.

## Fuentes

### Principal: Shopify/product-catalogue

- **Dónde:** https://huggingface.co/datasets/Shopify/product-catalogue
- **Licencia:** Apache-2.0
- **Tamaño:** 48 289 productos (train 38 631 + test 9 658), ~9.5 GB
- **Se usan los dos splits** (antes solo train). Se lee primero solo
  texto/categoría (lectura parcial de los parquet) y después se bajan
  solo las imágenes de las filas elegidas.
- **Columnas:** `product_title`, `product_description`, `product_image`,
  `ground_truth_category` (Google Product Taxonomy, mapeada con
  `mapeo_categorias.py`, ver abajo).

### Complemento: Fashion Product Images (Small)

- **Dónde:** Kaggle `paramaggarwal/fashion-product-images-small`
  (espejo en Hugging Face: `ashraq/fashion-product-images-small`)
- **Licencia:** MIT (verificada en la API de Kaggle: `licenseNameNullable: "MIT"`)
- **Tamaño:** 44 072 productos de moda con `articleType`, `usage` y
  `productDisplayName` (título corto en inglés, sin descripción).
- **Mapeo** (`MODA_ARTICLE_TYPE` en `fuentes_datos.py`): Tshirts/Shirts/
  Tops → Polos y camisas; Jackets/Rain Jacket → Casacas y abrigos; los
  calzados → Zapatillas y calzado; Watches → Relojes; Perfume and Body
  Mist/Fragrance Gift Set → Fragancias (desodorantes NO); labiales,
  esmaltes, delineadores, bases, máscaras, sombras, rubores →
  Maquillaje; Track Pants/Tracksuits y cualquier prenda con
  `usage == "Sports"` → Ropa deportiva (así un polo deportivo no cae en
  "Polos y camisas").
- **Limitación:** las imágenes son de 60x80 px. Ver "Sesgo por fuente".

### Complemento: Amazon Berkeley Objects (ABO)

- **Dónde:** https://amazon-berkeley-objects.s3.amazonaws.com
- **Licencia:** CC BY 4.0
- **Cómo se usa:** metadatos (`listings/metadata/*.json.gz`, ~90 MB) e
  imágenes "small" (hasta 256 px) bajadas archivo por archivo — no hace
  falta el tar de varios GB.
- **Mapeo por `product_type`** (`ABO_PRODUCT_TYPE`), **revisado contra
  nombres reales** antes de usarlo:
  - SHOES/BOOT/SANDAL/TECHNICAL_SPORT_SHOE → Zapatillas y calzado
  - WATCH → Relojes; maquillaje (LIP_COLOR, EYELID_COLOR, MASCARA, …) →
    Maquillaje; COSMETIC_BRUSH/HAIR_IRON → Herramientas de belleza;
    TOY_BUILDING_BLOCK → Bloques de construcción
  - RECREATION_BALL → Balones **solo si el nombre es de un balón
    deportivo**: el tipo mezcla balones de fútbol con *medicine balls* y
    *slam balls* de gimnasio.
  - TOY_FIGURE/TOYS_AND_GAMES → Peluches **solo si el nombre lo indica**
    (son casi todos peluches "Jam & Honey", pero no todos).
  - **Descartados a propósito:** NOTEBOOK_COMPUTER, PERSONAL_COMPUTER y
    COMPUTER (traen cables, hubs y brazos de monitor, no computadoras) y
    NON_RIDING_TOY_VEHICLE (traía baterías).
- **Títulos:** se prefiere el nombre en español (ABO tiene es_MX/es_ES/
  es_US para parte del catálogo); si no, el inglés; otros idiomas se
  descartan (el traductor es solo inglés → español).
- **Duplicados:** el mismo producto aparece en varios mercados y tallas
  con la MISMA foto; se deduplica por imagen para que copias casi
  idénticas no caigan a la vez en train y en test.

## Selección por clase

`preparar_dataset.py` (por defecto):

1. Deduplica por título+descripción entre todas las fuentes.
2. Por categoría, toma primero Shopify (hasta 500, muestra con semilla 42
   si hay más) y completa el cupo con las fuentes complementarias,
   **cada una con un tope de 300 por clase**, para que ninguna fuente
   externa domine una clase.

Resultado de la corrida de referencia (6 534 productos):

| Categoría | Shopify | Moda (MIT) | ABO | Total |
|---|---:|---:|---:|---:|
| Audio y audífonos | 411 | 0 | 0 | 411 |
| Laptops y computadoras | 70 | 0 | 0 | **70** |
| Relojes inteligentes y wearables | 15 | 300 | 20 | 335 |
| Electrodomésticos de cocina | 425 | 0 | 0 | 425 |
| Muebles | 500 | 0 | 0 | 500 |
| Decoración y menaje | 500 | 0 | 0 | 500 |
| Casacas y abrigos | 112 | 163 | 0 | 275 |
| Zapatillas y calzado | 63 | 218 | 219 | 500 |
| Polos y camisas | 59 | 300 | 0 | 359 |
| Balones | 25 | 0 | 23 | **48** |
| Ropa deportiva | 112 | 300 | 0 | 412 |
| Equipos de fitness | 500 | 0 | 0 | 500 |
| Fragancias | 23 | 300 | 0 | 323 |
| Maquillaje | 128 | 300 | 41 | 469 |
| Herramientas de belleza | 234 | 0 | 23 | 257 |
| Bloques de construcción | 27 | 0 | 5 | **32** |
| Peluches | 18 | 0 | 41 | **59** |
| Vehículos de juguete | 45 | 0 | 0 | **45** |
| Bebidas | 306 | 0 | 0 | 306 |
| Abarrotes y snacks | 500 | 0 | 0 | 500 |
| Limpieza del hogar | 208 | 0 | 0 | 208 |

Las clases con menos de 100 ejemplos bajaron de 11 a 5 (en negrita).
**Siguen débiles** Laptops, Balones, Bloques, Peluches y Vehículos de
juguete: ninguna de las tres fuentes tiene más de esos productos con
etiqueta confiable. Se probó relabelear filas de Shopify por palabras
clave ("plush", "lego", "die-cast", …) y se descartó: las coincidencias
eran mayormente ruido (camas para mascotas, toallas, accesorios de baño
"DUPLO", martillos "die-cast").

## Sesgo por fuente (y cómo se controla)

Las fuentes no se ven igual: Moda trae fotos de estudio de 60x80 px;
ABO, fotos de catálogo de Amazon con fondo blanco; Shopify, fotos reales
de tiendas. Un modelo podría aprender "foto chica y borrosa = clase de
moda" en vez de mirar el producto, y eso inflaría las métricas de test
(que tienen la misma mezcla) sin servir para fotos reales de la tienda.
Por eso:

- `entrenar_cu1.py` aplica a TODAS las imágenes de entrenamiento una
  degradación de resolución aleatoria (`BajaResolucionAleatoria`), para
  que la resolución deje de delatar la fuente.
- Todos los scripts reportan las métricas **también separadas por
  fuente** (`por_fuente` en `metricas.json`). La de `shopify` es la más
  cercana al caso real (fotos reales de la tienda) y la más comparable con la
  corrida anterior.

## El mapeo de categorías de Shopify (`mapeo_categorias.py`)

Mapea por PREFIJO de `ground_truth_category` (gana el prefijo más largo).
Cada prefijo está marcado `confirmado=True` (visto tal cual en el dataset)
o `confirmado=False` (inferido de la taxonomía pública de Google).
Varios prefijos inferidos "a ojo" resultaron tener otro nombre exacto en
este dataset y se corrigieron contra datos reales:

| Categoría NovaStore | Prefijo que se asumió primero | Prefijo real confirmado |
|---|---|---|
| Relojes inteligentes y wearables | `Jewelry > Watches` | `Jewelry > Smart Watches` |
| Equipos de fitness | `Sporting Goods > Exercise & Fitness` | `Sporting Goods > Fitness & General Exercise Equipment` |
| Fragancias | `Cosmetics > Perfume & Cologne` | `Cosmetics > Perfumes & Colognes` |
| Maquillaje | `Cosmetics > Make-Up` (con guion) | `Cosmetics > Makeup` (sin guion) |
| Herramientas de belleza | `Cosmetics > Make-Up Tools` | `Cosmetics > Cosmetic Tools` |

## Traducción a español (`traducir_a_espanol`)

BETO espera texto en español. El texto de entrada es "título.
descripción" (descripción cortada a 400 caracteres) — el mismo formato
que arma ai-service al clasificar. Lo que `langdetect` no identifica como
español (o lo que ABO ya trae en español) se traduce con
`Helsinki-NLP/opus-mt-en-es` usando búsqueda greedy (2.4x más rápida que
la de 4 haces y sin pérdida apreciable en las pruebas). Las traducciones
se guardan en `datos/cache/traducciones.json`: una segunda corrida no
vuelve a traducir lo mismo.

**Limitación metodológica:** el traductor es inglés → español. Un texto
en un tercer idioma (se vieron títulos en sueco en Shopify) se traduce
igual y puede quedar de mala calidad. Se documenta en vez de filtrar
porque filtrar achicaría todavía más las clases débiles.

## Partición

70 % entrenamiento / 15 % validación / 15 % prueba, estratificada por
categoría, semilla 42 (`particionar()`). **Todos los scripts y notebooks
usan exactamente esta partición** para que CU1, CU2 y la fusión sean
comparables. Si una clase tiene menos de 10 ejemplos, `particionar()` se
niega a partir y explica por qué (la corrida anterior había bajado ese
mínimo a 3, lo que dejaba clases con 1 ejemplo de test).

**Importante:** al cambiar el dataset cambió la partición, así que las
métricas nuevas no son directamente comparables con las del PR #5. Para
compararlas de forma justa, `docs/MEJORA_MODELOS_IA.md` reporta también
el baseline viejo reproducido sobre la partición nueva.

## Reproducibilidad: versiones fijadas (`requirements.txt`)

`datasets==3.2.0` + `transformers==4.47.1` están fijados a propósito:
`transformers` 5.x eliminó el pipeline de traducción y además genera
conflictos con `datasets`. No actualices estas dos librerías sueltas sin
volver a probar `preparar_dataset.py`.

## Iteración 4: datos nuevos para las clases pequeñas (Amazon Reviews 2023)

`ml/preparar_iteracion4.py` agrega productos REALES (no repeticiones) a
las seis categorías más pequeñas, solo en entrenamiento. Validación (980)
y prueba (981) son exactamente las de las iteraciones 2 y 3.

- **Fuente:** metadatos de productos de Amazon Reviews 2023 (McAuley Lab,
  UCSD; `McAuley-Lab/Amazon-Reviews-2023` en Hugging Face), uso académico.
  Se leen por streaming y solo se baja la foto principal de los elegidos.
- **Mapeo por la ruta de categorías de Amazon** (`REGLAS` en el script):
  Laptops/Desktops → Laptops y computadoras; balones de fútbol, básquet,
  vóley, fútbol americano, rugby y béisbol → Balones; Building Sets →
  Bloques de construcción; Plush Figures / Teddy Bears / Plush Puppets →
  Peluches; Vehicles y autos/camiones a control remoto → Vehículos de
  juguete; Household Cleaning, Cleaning Tools y Dishwashing → Limpieza
  del hogar (lavandería no).
- **Agregados:** 250 por clase (150 en Limpieza), 1 400 en total; texto
  traducido al español con el mismo traductor del resto del dataset.
- **Anti-fuga:** se descartan títulos iguales o parecidos (Jaccard >= 0,5)
  a validación/prueba y fotos casi idénticas (dHash <= 6), porque Amazon
  y ABO comparten catálogo. Ver `datos_it4/reporte_it4.json`.

Resultado (mismos 981 de prueba): BETO y TF-IDF mejoraron con los datos
nuevos; las redes de imagen no (su fine-tuning no superó a la sonda
lineal en validación), así que en producción quedan ResNet-50 y
EfficientNet-B0 de la iteración 3 con BETO y TF-IDF de la iteración 4,
combinación elegida en VALIDACIÓN (F1-macro de la fusión 0,865).

## Iteración 5: datos nuevos para las 21 categorías

`ml/preparar_iteracion5.py` parte del entrenamiento de la iteración 4 y
agrega, con la misma fuente y los mismos controles anti-fuga, 200
productos nuevos a cada una de las 15 categorías que no habían recibido
datos y 100 más a cada una de las 6 pequeñas (3 600 en total; el
entrenamiento pasa de 5 973 a 9 573). Validación y prueba sin cambios.

Resultado: BETO (F1 de prueba 0,820) y TF-IDF (0,857) vuelven a mejorar;
ResNet-50 y EfficientNet-B0 reentrenados (también con LR más bajo y más
paciencia) siguen sin superar en validación a los de la iteración 3. En
producción: imagen de la iteración 3 + texto de la iteración 5, peso de
imagen 0,60 elegido en validación (F1-macro de la fusión en validación
0,872; en prueba 87,8 % y 0,863).

## Iteración 6 (no publicada)

Se agregaron 300 productos más por categoría (6 300; entrenamiento de
15 873) y se probó, para imagen, seguir entrenando desde el modelo de la
iteración 3 con fotos de 288 px y doble lectura (foto + espejo); estas
opciones quedaron en `entrenar_cu1.py` (`--inicial`, `--tamano`, `--tta`)
y el microservicio las respeta si el checkpoint las trae.

Resultado: las mejoras en validación fueron mínimas (ResNet-50 F1 val
0,753 frente a 0,737; BETO 0,820 frente a 0,812) y en prueba los modelos
quedaron igual o peor (ResNet-50 74,1 %; BETO F1 0,807). La fusión con
todos los modelos elegidos por validación dio F1 val 0,868, por debajo de
la iteración 5 (0,872), así que **producción sigue con la iteración 5**.
Conclusión: con esta fuente de datos se alcanzó el techo; más datos del
mismo tipo ya no mejoran los modelos.

## Iteración 7: fotos reales del equipo y mejores puntos de partida

`ml/preparar_iteracion7.py` agrega al entrenamiento de la iteración 6 las
fotos reales reunidas por el equipo (dos zips): las ya ordenadas por
carpeta y 547 sueltas etiquetadas una por una (pre-etiqueta del modelo y
revisión visual; 110 corregidas, 3 descartadas). Con el mismo control
anti-fuga se descartaron 324 por parecerse a validación o prueba; quedaron
4 410 fotos nuevas (entrenamiento de imagen: 20 283). Para ResNet-50 se
partió de pesos preentrenados SWSL (`--pesos swsl`, 940 millones de
imágenes de Instagram) y para texto de BETO sin mayúsculas
(`--modelo-base dccuchile/bert-base-spanish-wwm-uncased`).

Resultado (F1 de validación frente a producción): ResNet-50 0,744 frente
a 0,737; EfficientNet-B0 0,737 frente a 0,724; BETO 0,817 frente a 0,812.
TF-IDF se mantiene de la iteración 5. La fusión elegida en validación
(peso de imagen 0,55) sube a F1 val 0,881 (antes 0,872) y en prueba a
88,8 % de exactitud y F1 0,876 (antes 87,8 % y 0,863), por lo que **se
publicó**. Los modelos individuales de imagen y BETO no mejoran en prueba
(ResNet-50 73,5 %, EfficientNet-B0 74,2 %, BETO F1 0,810): OE1 y OE2
siguen sin alcanzarse por separado.

## Iteración 8: otro modelo base para texto

Con los mismos datos de texto (iteración 6) se probaron, con
`entrenar_cu2_beto.py --modelo-base`, dos modelos en lugar de BETO:
BERTIN (`bertin-project/bertin-roberta-base-spanish`, RoBERTa en español)
y multilingual-E5 (`intfloat/multilingual-e5-base`, XLM-RoBERTa base
preentrenado para representar frases). RoBERTa-BNE ya no estaba
disponible para descarga pública.

Resultado (F1 de validación): BETO 0,817; BERTIN 0,825; multilingual-E5
**0,889**. En prueba, multilingual-E5 llega a 87,4 % de exactitud y F1
0,863, por encima de 0,85 y de TF-IDF (0,857): **se cumple la meta del
modelo de texto**. Reemplaza a BETO en producción (el código del modelo
sigue siendo `cu2-beto-v1` para no romper referencias). La fusión elegida
en validación (peso de imagen 0,50) sube a F1 val 0,904 y en prueba a
89,9 % y F1 0,889. Duplicados: umbral 0,86 elegido en validación; en
prueba 93,0 % de precisión y 79,7 % de recuperación. Publicación
automática con confianza >= 0,70: 62,6 % de las fichas con 1,6 % de
error. Se recalcularon los embeddings de los productos de la tienda
(`ml/it4_trabajo/reembeber.py`, carpeta de trabajo local).

## Iteración 9: modelo de imagen SigLIP 2 y fotos del equipo

`ml/preparar_iteracion9.py` agrega al entrenamiento de la iteración 7 el
zip "dataset_retail_real" del equipo (≈20 800 fotos ya ordenadas en las 21
categorías: Open Images V7, ABO, Fashion Product Images y fotos de LEGO y
Hot Wheels de Roboflow). Como ABO y Fashion Product Images también son
fuentes de validación y prueba, se descartaron 3 803 fotos casi idénticas
(dHash <= 6) a alguna de esas particiones; quedaron 18 060 (entrenamiento
de imagen: 38 343). El otro zip ("FotosReales", SKU110K) no sirve: son
fotos de anaqueles con una sola etiqueta genérica.

Antes de entrenar se compararon, con una sonda lineal sobre 300 fotos por
clase (`it4_trabajo/sondeo_backbones.py`), varios codificadores de
imagen: ResNet-50 SWSL 0,712 de F1 en validación, ResNet-50 CLIP 0,723,
ConvNeXt DINOv3 0,765 (tiny) y 0,803 (base), ViT CLIP 0,776, SigLIP 0,852
y **SigLIP 2 ViT-B/16 0,864**. `ml/entrenar_cu1_siglip.py` deja congelado
SigLIP 2 y entrena solo la cabeza lineal de 21 clases (foto + espejo), con
la configuración elegida en validación.

Resultado: SigLIP 2 llega a F1 0,865 en validación y, en prueba, a 87,9 %
de exactitud y F1 0,866: **se cumple la meta de imagen** (80 % y 0,75).
La fusión que mejor sale en validación promedia los tres modelos de imagen
(ResNet-50, EfficientNet-B0 y SigLIP 2; peso de imagen 0,70) con
multilingual-E5: F1 val 0,922 y, en prueba, 91,4 % y F1 0,908 (antes
89,9 % y 0,889). Duplicados con el promedio de los cuatro modelos, umbral
0,86: 91,9 % de precisión y 83,7 % de recuperación en prueba. Publicación
automática con confianza >= 0,70: 59,1 % de las fichas con 1,4 % de error.

### Ajuste de la regla de confianza (iteración 9)

Para bajar el error y a la vez publicar solas más fichas, se compararon en
VALIDACIÓN distintas combinaciones de la fusión por su curva
cobertura/error (`it4_trabajo/calibrar_confianza.py` y `calibrar2.py`).
La que mejora las dos cosas sin bajar la exactitud es: **solo SigLIP 2 +
multilingual-E5 en la fusión** (peso de imagen 0,55; `MODELOS_FUSION_IMAGEN`
en ai-service/.env) y **publicación automática con confianza >= 0,80**. En
validación: 65,1 % de fichas con 1,41 % de error (antes 61,6 % y 1,49 %),
misma exactitud (91,4 %). En prueba: fusión 92,2 % y F1 0,912; se
publican solas el 60,4 % de las fichas con 0,68 % de error (antes 59,1 % y
1,38 %). ResNet-50 y EfficientNet-B0 siguen cargados solo para los
embeddings de duplicados: con los cuatro modelos el umbral 0,86 da 91,9 %
de precisión y 83,7 % de recuperación, frente a 94,1 % y 53 % usando solo
SigLIP 2 y E5.


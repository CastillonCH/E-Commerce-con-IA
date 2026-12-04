"""Arma el dataset de la iteración 4: datos NUEVOS para las categorías
pequeñas, SIN tocar validación ni prueba (las mismas 980 y 981 de la
iteración 2 y 3, para que la comparación sea justa).

Fuente nueva: Amazon Reviews 2023 (McAuley Lab, UCSD), metadatos de
productos (título, descripción, categoría de Amazon y foto principal),
publicados en Hugging Face (McAuley-Lab/Amazon-Reviews-2023). Uso
académico. Se leen los archivos por streaming y solo se bajan las fotos
de los productos elegidos.

Por qué: en Shopify, Fashion Product Images y ABO ya no quedan más
productos de estas clases (ver ml/DATASET.md). La iteración 3 solo las
repitió (sobremuestreo); aquí se agregan productos reales distintos.

Controles para no hacer trampa:
  - Se descarta todo producto cuyo título sea igual o muy parecido
    (Jaccard de palabras >= 0,5) a uno de validación o prueba.
  - Se descarta toda foto casi idéntica (dHash, distancia <= 6) a una
    foto de validación o prueba (Amazon y ABO comparten catálogo).
  - Solo cambia el ENTRENAMIENTO.

Uso, desde la raíz del proyecto:
    python ml/preparar_iteracion4.py
    python ml/entrenar_cu1.py --datos ml/datos_it4 --salida-base ml/modelos_it4
    python ml/entrenar_cu2_beto.py --datos ml/datos_it4 --salida ml/modelos_it4/cu2-beto-v1
    python ml/entrenar_cu2_tfidf.py --datos ml/datos_it4 --salida ml/modelos_it4/cu2-tfidf-logreg-v1
    python ml/evaluar_fusion.py --datos ml/datos_it4 --modelos ml/modelos_it4
"""

from __future__ import annotations

import argparse
import ast
import io
import json
import random
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pandas as pd
import requests
from PIL import Image

CARPETA_ML = Path(__file__).resolve().parent
sys.path.insert(0, str(CARPETA_ML))
from comun import CLASES, LABEL2ID  # noqa: E402
from preparar_iteracion3 import COLUMNAS, con_rutas_locales, normalizar  # noqa: E402

DATOS = CARPETA_ML / "datos"
URL = "https://huggingface.co/datasets/McAuley-Lab/Amazon-Reviews-2023/resolve/main/raw/meta_categories/meta_{}.jsonl"
SEMILLA = 42

# (categoría NovaStore, archivo de Amazon, regex sobre la ruta de categorías,
#  regex de exclusión sobre los dos últimos niveles, meta de productos nuevos)
REGLAS = [
    ("Laptops y computadoras", "Electronics",
     r"^Electronics > Computers & Accessories > Computers & Tablets > (Laptops|Desktops)", r"Accessor|Parts", 250),
    ("Balones", "Sports_and_Outdoors",
     r"> (Soccer > Balls|Basketball > Basketballs|Volleyball > Volleyballs|Football > Footballs|Rugby > Balls|Baseball > Baseballs)$",
     r"Golf|Bowling|Billiard|Exercise", 250),
    ("Bloques de construcción", "Toys_and_Games",
     r"(Building Toys > Building Sets|Activity > Building Sets|STEM Toys > Technology & Engineering > Building Toys)$", r"Storage|Figures", 250),
    ("Peluches", "Toys_and_Games",
     r"Stuffed Animals & Plush Toys > (Plush Figures|Stuffed Animals & Teddy Bears|Plush Puppets)$", r"Pillow", 250),
    ("Vehículos de juguete", "Toys_and_Games",
     r"^Toys & Games > (Vehicles|Remote & App Controlled Vehicles & Parts > Remote & App Controlled Vehicles > (Cars|Trucks))", r"Parts|Batter|Charger", 250),
    ("Limpieza del hogar", "Health_and_Household",
     r"^Health & Household > Household Supplies > (Household Cleaning|Cleaning Tools|Dishwashing)", r"Eyeglass|Laundry", 150),
]
PALABRA = re.compile(r"\w+", re.U)


def palabras(texto: str) -> set[str]:
    return {p for p in PALABRA.findall(str(texto).lower()) if len(p) > 2}


def jaccard(a: set[str], b: set[str]) -> float:
    return len(a & b) / len(a | b) if a and b else 0.0


def dhash(imagen: Image.Image) -> int:
    g = imagen.convert("L").resize((9, 8), Image.BILINEAR)
    px = list(g.tobytes())
    bits = 0
    for fila in range(8):
        for col in range(8):
            bits = (bits << 1) | (px[fila * 9 + col] > px[fila * 9 + col + 1])
    return bits


def lista_a_texto(valor) -> str:
    if isinstance(valor, list):
        return " ".join(str(v) for v in valor if v)
    return str(valor or "")


def foto_principal(imagenes) -> str | None:
    if isinstance(imagenes, str):
        try:
            imagenes = ast.literal_eval(imagenes)
        except Exception:
            return None
    if isinstance(imagenes, dict):  # formato columnar
        variantes = imagenes.get("variant") or []
        grandes = imagenes.get("large") or []
        for v, g in zip(variantes, grandes):
            if v == "MAIN" and g:
                return g
        return grandes[0] if grandes else None
    for img in imagenes or []:
        if img.get("variant") == "MAIN" and img.get("large"):
            return img["large"]
    return (imagenes[0].get("large") if imagenes else None)


def lineas_con_reintento(url: str):
    """Lee un .jsonl remoto línea por línea; si la conexión se corta o se
    queda lenta, reconecta desde el último byte leído (Range)."""
    desplazamiento, resto, intentos = 0, b"", 0
    while True:
        try:
            cabeceras = {"Range": f"bytes={desplazamiento}-"} if desplazamiento else {}
            with requests.get(url, stream=True, timeout=(30, 30), headers=cabeceras) as r:
                r.raise_for_status()
                for trozo in r.iter_content(chunk_size=1 << 20):
                    desplazamiento += len(trozo)
                    partes = (resto + trozo).split(b"\n")
                    resto = partes.pop()
                    for p in partes:
                        if p.strip():
                            yield p
            if resto.strip():
                yield resto
            return
        except (requests.RequestException, ConnectionError) as error:
            intentos += 1
            if intentos > 20:
                raise
            print(f"  [reconectando desde el byte {desplazamiento}: {type(error).__name__}]", flush=True)
            time.sleep(3)


def leer_candidatos(archivo: str, reglas: list, max_lineas: int, por_clase: int) -> dict[str, list[dict]]:
    compiladas = [(c, re.compile(inc), re.compile(exc) if exc else None) for c, _, inc, exc, _ in reglas]
    candidatos: dict[str, list[dict]] = {c: [] for c, *_ in reglas}
    inicio, n = time.time(), 0
    for linea in lineas_con_reintento(URL.format(archivo)):
        n += 1
        d = json.loads(linea)
        niveles = d.get("categories") or []
        ruta = " > ".join(niveles)
        hoja = " > ".join(niveles[-2:])  # la exclusión mira solo los últimos niveles
        if ruta:
            for categoria, inc, exc in compiladas:
                if len(candidatos[categoria]) >= por_clase or not inc.search(ruta) or (exc and exc.search(hoja)):
                    continue
                titulo = (d.get("title") or "").strip()
                foto = foto_principal(d.get("images"))
                if len(titulo) < 5 or not foto:
                    continue
                descripcion = lista_a_texto(d.get("description")) or lista_a_texto(d.get("features"))
                candidatos[categoria].append({"asin": d.get("parent_asin"), "titulo": titulo,
                                              "descripcion": descripcion[:1000], "url": foto, "ruta_amazon": ruta})
        if n % 200000 == 0:
            print(f"  {archivo}: {n} líneas, " + ", ".join(f"{c}={len(v)}" for c, v in candidatos.items()), flush=True)
        if n >= max_lineas or all(len(v) >= por_clase for v in candidatos.values()):
            break
    print(f"  {archivo}: {n} líneas en {time.time() - inicio:.0f} s", flush=True)
    return candidatos


def bajar(url: str) -> Image.Image | None:
    for _ in range(3):
        try:
            r = requests.get(url, timeout=30)
            if r.status_code == 200:
                img = Image.open(io.BytesIO(r.content))
                img.load()
                return img.convert("RGB")
        except Exception:
            time.sleep(1)
    return None


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--salida", type=Path, default=CARPETA_ML / "datos_it4")
    parser.add_argument("--max-lineas", type=int, default=1_500_000)
    parser.add_argument("--minimo", type=int, default=150, help="Sobremuestreo mínimo por clase (como la iteración 3)")
    args = parser.parse_args()
    random.seed(SEMILLA)

    train, val, test = (con_rutas_locales(pd.read_csv(DATOS / f"{p}.csv", dtype={"id": str})) for p in ("train", "val", "test"))
    evaluacion = pd.concat([val, test], ignore_index=True)
    todos_titulos = {normalizar(t) for t in pd.concat([train, evaluacion])["titulo"]}
    palabras_eval = {c: [palabras(t) for t in g["titulo"]] for c, g in evaluacion.groupby("categoria")}
    print("Calculando huellas de las fotos de validación y prueba...", flush=True)
    huellas_eval = []
    for ruta in evaluacion["ruta_imagen"]:
        with Image.open(ruta) as im:
            huellas_eval.append(dhash(im))

    carpeta_fotos = args.salida / "imagenes_amazon"
    carpeta_fotos.mkdir(parents=True, exist_ok=True)

    por_archivo: dict[str, list] = {}
    for regla in REGLAS:
        por_archivo.setdefault(regla[1], []).append(regla)

    nuevos, reporte = [], {}
    for archivo, reglas in por_archivo.items():
        meta_max = max(r[4] for r in reglas)
        print(f"\n[{archivo}] leyendo candidatos...", flush=True)
        cands = leer_candidatos(archivo, reglas, args.max_lineas, por_clase=meta_max * 4)
        for categoria, _, _, _, meta in reglas:
            lista = cands[categoria]
            random.shuffle(lista)
            vistos, filtrados, desc_titulo = set(), [], 0
            for c in lista:
                clave = normalizar(c["titulo"])
                if clave in vistos or clave in todos_titulos or any(
                        jaccard(palabras(c["titulo"]), p) >= 0.5 for p in palabras_eval.get(categoria, [])):
                    desc_titulo += 1
                    continue
                vistos.add(clave)
                filtrados.append(c)
            elegidos, desc_foto, desc_bajada = [], 0, 0
            for inicio in range(0, len(filtrados), 64):
                if len(elegidos) >= meta:
                    break
                lote = filtrados[inicio:inicio + 64]
                with ThreadPoolExecutor(16) as pool:
                    imagenes = list(pool.map(lambda c: bajar(c["url"]), lote))
                for c, img in zip(lote, imagenes):
                    if len(elegidos) >= meta:
                        break
                    if img is None or min(img.size) < 100:
                        desc_bajada += 1
                        continue
                    h = dhash(img)
                    if any(bin(h ^ e).count("1") <= 6 for e in huellas_eval):
                        desc_foto += 1
                        continue
                    img.thumbnail((512, 512))
                    ruta = carpeta_fotos / f"amz_{c['asin']}.jpg"
                    img.save(ruta, "JPEG", quality=90)
                    elegidos.append({"id": f"amz_{c['asin']}", "fuente": "amazon2023", "titulo": c["titulo"],
                                     "descripcion": c["descripcion"], "ruta_imagen": str(ruta),
                                     "indice_clase": LABEL2ID[categoria], "categoria": categoria,
                                     "idioma": None})
            reporte[categoria] = {"candidatos": len(lista), "descartados_titulo_parecido": desc_titulo,
                                  "descartados_foto_parecida": desc_foto, "descartados_foto_invalida": desc_bajada,
                                  "agregados": len(elegidos)}
            print(f"  {categoria}: {reporte[categoria]}", flush=True)
            nuevos.extend(elegidos)

    nuevos_df = pd.DataFrame(nuevos)
    from preparar_dataset import traducir_a_espanol
    nuevos_df = traducir_a_espanol(nuevos_df, carpeta_cache=DATOS / "cache")
    nuevos_df[COLUMNAS].to_csv(args.salida / "nuevos_amazon2023.csv", index=False)

    base = pd.concat([train[COLUMNAS], nuevos_df[COLUMNAS]], ignore_index=True)
    reales = base["categoria"].value_counts()
    partes = [base]
    for categoria in CLASES:
        de_la_clase = base[base["categoria"] == categoria]
        faltan = args.minimo - len(de_la_clase)
        if faltan > 0 and len(de_la_clase) > 0:
            partes.append(de_la_clase.sample(n=faltan, replace=True, random_state=SEMILLA))
    train_it4 = pd.concat(partes, ignore_index=True).sample(frac=1, random_state=SEMILLA)
    for nombre, df in (("train", train_it4), ("val", val), ("test", test)):
        df[COLUMNAS].to_csv(args.salida / f"{nombre}.csv", index=False)

    resumen = {
        "fuente_nueva": "Amazon Reviews 2023 (McAuley Lab), metadatos y foto principal",
        "nuevos_por_clase": reporte,
        "train_it2": int(len(train)), "nuevos": int(len(nuevos_df)), "train_it4": int(len(train_it4)),
        "val_igual_a_iteracion_2": int(len(val)), "test_igual_a_iteracion_2": int(len(test)),
        "reales_por_clase": {c: int(reales.get(c, 0)) for c in CLASES},
    }
    (args.salida / "reporte_it4.json").write_text(json.dumps(resumen, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\nEntrenamiento: {len(train)} -> {len(train_it4)} filas ({len(nuevos_df)} nuevas). Validación y prueba sin cambios.")
    print(f"Listo en {args.salida}")


if __name__ == "__main__":
    main()

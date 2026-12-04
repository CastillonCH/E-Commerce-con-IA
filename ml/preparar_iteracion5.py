"""Dataset de la iteración 5: datos nuevos para LAS 21 categorías.

Parte del entrenamiento de la iteración 4 (ml/datos_it4/train.csv, que ya
trae 1 400 productos de Amazon Reviews 2023 para las 6 clases pequeñas) y
agrega ~200 productos nuevos por cada una de las otras 15 categorías y 100
más por cada una de las 6 pequeñas. Misma fuente y mismos controles
anti-fuga que ml/preparar_iteracion4.py; validación y prueba sin cambios.

Uso, desde la raíz del proyecto:
    python ml/preparar_iteracion5.py
"""

from __future__ import annotations

import argparse
import json
import random
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pandas as pd
from PIL import Image

from preparar_iteracion4 import (CARPETA_ML, CLASES, COLUMNAS, DATOS, LABEL2ID, REGLAS as REGLAS_IT4, SEMILLA, bajar,
                                 con_rutas_locales, dhash, jaccard, leer_candidatos, normalizar, palabras)

MAS_PEQUENAS = [(c, a, inc, exc, 100) for c, a, inc, exc, _ in REGLAS_IT4]
REGLAS = MAS_PEQUENAS + [
    ("Audio y audífonos", "Electronics",
     r"^Electronics > (Headphones, Earbuds & Accessories > Headphones & Earbuds|Portable Audio & Video > Portable Speakers & Docks|Home Audio > Speakers)",
     r"Parts|Mount|Accessor|Cases|Earpads", 200),
    ("Relojes inteligentes y wearables", "Electronics", r"^Electronics > Wearable Technology > Smartwatches", r"Accessor|Band", 100),
    ("Relojes inteligentes y wearables", "Clothing_Shoes_and_Jewelry", r"> (Women|Men) > Watches > Wrist Watches", None, 100),
    ("Electrodomésticos de cocina", "Home_and_Kitchen", r"^Home & Kitchen > Kitchen & Dining > Small Appliances", r"Parts|Accessor", 200),
    ("Muebles", "Home_and_Kitchen", r"^Home & Kitchen > Furniture", r"Hardware|Parts|Slipcover|Covers", 200),
    ("Decoración y menaje", "Home_and_Kitchen",
     r"^Home & Kitchen > (Home Décor Products > (Home Décor Accents|Candles & Holders|Clocks|Artificial Plants & Flowers|Photo Albums, Frames & Accessories > Picture Frames)|Kitchen & Dining > Dining & Entertaining > (Dinnerware & Serveware|Glassware & Drinkware|Flatware))",
     None, 200),
    ("Casacas y abrigos", "Clothing_Shoes_and_Jewelry", r"> (Women|Men) > Clothing > (Coats, Jackets & Vests|Jackets & Coats)", None, 200),
    ("Zapatillas y calzado", "Clothing_Shoes_and_Jewelry", r"> (Women|Men) > Shoes > ", r"Accessor|Care", 200),
    ("Polos y camisas", "Clothing_Shoes_and_Jewelry", r"> (Women > Clothing > Tops, Tees & Blouses|Men > Clothing > Shirts)", None, 200),
    ("Ropa deportiva", "Clothing_Shoes_and_Jewelry", r"> (Women|Men) > Clothing > Active", None, 200),
    ("Equipos de fitness", "Sports_and_Outdoors",
     r"^Sports & Outdoors > Exercise & Fitness > (Strength Training Equipment|Cardio Training|Yoga > Mats|Accessories)", r"Clothing", 200),
    ("Fragancias", "Beauty_and_Personal_Care", r"^Beauty & Personal Care > Fragrance > (Women's|Men's)", None, 200),
    ("Maquillaje", "Beauty_and_Personal_Care", r"^Beauty & Personal Care > Makeup > (Lips|Eyes|Face)", r"Tattoo", 200),
    ("Herramientas de belleza", "Beauty_and_Personal_Care",
     r"^Beauty & Personal Care > (Tools & Accessories > Makeup Brushes & Tools|Hair Care > Styling Tools & Appliances)", None, 200),
    ("Bebidas", "Grocery_and_Gourmet_Food", r"^Grocery & Gourmet Food > Beverages", None, 200),
    ("Abarrotes y snacks", "Grocery_and_Gourmet_Food", r"^Grocery & Gourmet Food > (Snacks & Sweets|Pantry Staples)", None, 200),
]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--base", type=Path, default=CARPETA_ML / "datos_it4")
    parser.add_argument("--salida", type=Path, default=CARPETA_ML / "datos_it5")
    parser.add_argument("--max-lineas", type=int, default=3_000_000)
    parser.add_argument("--meta", type=int, default=None,
                        help="Productos nuevos por categoría para TODAS (iteración 6: 300); si una categoría tiene dos reglas, se reparte.")
    parser.add_argument("--etiqueta", default="it5", help="Sufijo del CSV de nuevos y del reporte")
    args = parser.parse_args()
    args.salida = args.salida.resolve()  # rutas absolutas en los CSV
    reglas_usar = REGLAS
    if args.meta:
        cuenta = {}
        for r in REGLAS:
            cuenta[r[0]] = cuenta.get(r[0], 0) + 1
        reglas_usar = [(c, a, inc, exc, args.meta // cuenta[c]) for c, a, inc, exc, _ in REGLAS]
    random.seed(SEMILLA)

    base = pd.read_csv(args.base / "train.csv", dtype={"id": str})
    faltan = [r for r in base["ruta_imagen"] if not Path(r).exists()]
    if faltan:
        raise SystemExit(f"Faltan {len(faltan)} fotos del entrenamiento base, p. ej. {faltan[0]}")
    val, test = (con_rutas_locales(pd.read_csv(DATOS / f"{p}.csv", dtype={"id": str})) for p in ("val", "test"))
    evaluacion = pd.concat([val, test], ignore_index=True)
    usados_asin = {i[4:] for i in base["id"] if str(i).startswith("amz_")}
    todos_titulos = {normalizar(t) for t in pd.concat([base, evaluacion])["titulo"]}
    palabras_eval = {c: [palabras(t) for t in g["titulo"]] for c, g in evaluacion.groupby("categoria")}
    print("Calculando huellas de las fotos de validación y prueba...", flush=True)
    huellas_eval = []
    for ruta in evaluacion["ruta_imagen"]:
        with Image.open(ruta) as im:
            huellas_eval.append(dhash(im))

    carpeta_fotos = args.salida / "imagenes_amazon"
    carpeta_fotos.mkdir(parents=True, exist_ok=True)
    por_archivo: dict[str, list] = {}
    for regla in reglas_usar:
        por_archivo.setdefault(regla[1], []).append(regla)

    nuevos, reporte = [], {}
    for archivo, reglas in por_archivo.items():
        meta_max = max(r[4] for r in reglas)
        print(f"\n[{archivo}] leyendo candidatos...", flush=True)
        cands = leer_candidatos(archivo, reglas, args.max_lineas, por_clase=meta_max * 6)
        for categoria, _, _, _, meta in reglas:
            lista = [c for c in cands[categoria] if c["asin"] not in usados_asin]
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
                    usados_asin.add(c["asin"])
                    elegidos.append({"id": f"amz_{c['asin']}", "fuente": "amazon2023", "titulo": c["titulo"],
                                     "descripcion": c["descripcion"], "ruta_imagen": str(ruta),
                                     "indice_clase": LABEL2ID[categoria], "categoria": categoria, "idioma": None})
            reporte[f"{categoria} ({archivo})"] = {"candidatos": len(lista), "descartados_titulo_parecido": desc_titulo,
                                                   "descartados_foto_parecida": desc_foto,
                                                   "descartados_foto_invalida": desc_bajada, "agregados": len(elegidos)}
            print(f"  {categoria}: {reporte[f'{categoria} ({archivo})']}", flush=True)
            nuevos.extend(elegidos)

    nuevos_df = pd.DataFrame(nuevos)
    from preparar_dataset import traducir_a_espanol
    nuevos_df = traducir_a_espanol(nuevos_df, carpeta_cache=DATOS / "cache")
    nuevos_df[COLUMNAS].to_csv(args.salida / f"nuevos_amazon2023_{args.etiqueta}.csv", index=False)

    train_it5 = pd.concat([base[COLUMNAS], nuevos_df[COLUMNAS]], ignore_index=True).sample(frac=1, random_state=SEMILLA)
    for nombre, df in (("train", train_it5), ("val", val), ("test", test)):
        df[COLUMNAS].to_csv(args.salida / f"{nombre}.csv", index=False)
    conteo = train_it5["categoria"].value_counts()
    resumen = {"nuevos_por_regla": reporte, "train_it4": int(len(base)), "nuevos": int(len(nuevos_df)),
               "train_it5": int(len(train_it5)), "val": int(len(val)), "test": int(len(test)),
               "por_clase": {c: int(conteo.get(c, 0)) for c in CLASES}}
    (args.salida / f"reporte_{args.etiqueta}.json").write_text(json.dumps(resumen, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\nEntrenamiento: {len(base)} -> {len(train_it5)} filas ({len(nuevos_df)} nuevas). Validación y prueba sin cambios.")


if __name__ == "__main__":
    main()

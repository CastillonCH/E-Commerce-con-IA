"""Dataset de imagen de la iteración 9 (solo CU1).

Entrenamiento = el de la iteración 7 (ml/datos_it7/train.csv)
              + el zip "dataset_retail_real" del equipo (≈20 800 fotos ya ordenadas
                en las 21 categorías: Open Images V7, ABO, Fashion Product Images,
                LEGO y Hot Wheels de Roboflow).
Validación y prueba: las mismas 980 / 981 de siempre. Como ABO y Fashion
Product Images también son fuentes de validación y prueba, se descarta toda
foto casi idéntica (dHash <= 6) a una de validación o prueba.
"""
from __future__ import annotations
import json, sys
from pathlib import Path
import numpy as np
import pandas as pd
from PIL import Image
CARPETA_ML = Path(__file__).resolve().parent
sys.path.insert(0, str(CARPETA_ML))
from comun import LABEL2ID  # noqa: E402
from preparar_iteracion3 import COLUMNAS  # noqa: E402
from preparar_iteracion4 import dhash  # noqa: E402

RAIZ_ZIP = CARPETA_ML / "datos_compas" / "retail_real" / "dataset_retail_real"


def main() -> None:
    base = pd.read_csv(CARPETA_ML / "datos_it7" / "train.csv", dtype={"id": str})
    val = pd.read_csv(CARPETA_ML / "datos_it7" / "val.csv", dtype={"id": str})
    test = pd.read_csv(CARPETA_ML / "datos_it7" / "test.csv", dtype={"id": str})
    huellas = []
    for r in pd.concat([val, test])["ruta_imagen"]:
        with Image.open(r) as im:
            huellas.append(dhash(im))
    huellas = np.array(huellas, dtype=np.uint64)
    meta = pd.read_csv(RAIZ_ZIP / "metadata.csv", encoding="utf-8-sig")
    nuevas, descartadas, ilegibles = [], 0, 0
    for fila in meta.itertuples(index=False):
        ruta = (RAIZ_ZIP / fila.archivo).resolve()
        try:
            with Image.open(ruta) as im:
                h = np.uint64(dhash(im))
        except Exception:
            ilegibles += 1
            continue
        distancias = np.unpackbits((huellas ^ h).view(np.uint8).reshape(-1, 8), axis=1).sum(1)
        if distancias.min() <= 6:
            descartadas += 1
            continue
        nuevas.append({"id": f"rr_{ruta.stem}", "fuente": "retail_real", "titulo": "", "descripcion": "", "texto_es": "",
                       "ruta_imagen": str(ruta), "indice_clase": LABEL2ID[fila.categoria], "categoria": fila.categoria})
    salida = CARPETA_ML / "datos_it9"
    salida.mkdir(exist_ok=True)
    train = pd.concat([base[COLUMNAS], pd.DataFrame(nuevas, columns=COLUMNAS)], ignore_index=True).sample(frac=1, random_state=42)
    for nombre, df in (("train", train), ("val", val), ("test", test)):
        df[COLUMNAS].to_csv(salida / f"{nombre}.csv", index=False)
    reporte = {"train_it7": len(base), "fotos_nuevas": len(nuevas), "descartadas_parecidas_a_val_test": descartadas,
               "ilegibles": ilegibles, "train_it9": len(train), "por_clase": train["categoria"].value_counts().to_dict()}
    (salida / "reporte_it9.json").write_text(json.dumps(reporte, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(reporte, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()

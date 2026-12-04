"""Dataset de imagen de la iteración 7 (solo CU1).

Entrenamiento = el de la iteración 6 (ml/datos_it6/train.csv)
              + 4 187 fotos reales ordenadas por categoría (zip "imagenes limpias")
              + 547 fotos sueltas etiquetadas a mano (zip "fotos de entrenamiento").
Las fotos nuevas no traen texto: sirven solo para las redes de imagen.
Validación y prueba: las mismas 980 / 981 de siempre. Se descartan fotos
casi idénticas (dHash <= 6) a una de validación o prueba.
"""
from __future__ import annotations
import json, sys
from pathlib import Path
import pandas as pd
from PIL import Image
CARPETA_ML = Path(__file__).resolve().parent
sys.path.insert(0, str(CARPETA_ML))
from comun import LABEL2ID  # noqa: E402
from preparar_iteracion3 import COLUMNAS, con_rutas_locales  # noqa: E402
from preparar_iteracion4 import dhash  # noqa: E402

CARPETAS = {
    "abarrotes_y_snacks": "Abarrotes y snacks", "audio_y_audifonos": "Audio y audífonos", "balones": "Balones",
    "bebidas": "Bebidas", "bloques_de_construccion": "Bloques de construcción", "casacas_y_abrigos": "Casacas y abrigos",
    "decoracion_y_menaje": "Decoración y menaje", "electrodomesticos_de_cocina": "Electrodomésticos de cocina",
    "equipos_de_fitness": "Equipos de fitness", "fragancias": "Fragancias", "herramientas_de_belleza": "Herramientas de belleza",
    "laptops_y_computadoras": "Laptops y computadoras", "limpieza_del_hogar": "Limpieza del hogar", "maquillaje": "Maquillaje",
    "muebles": "Muebles", "peluches": "Peluches", "polos_y_camisas": "Polos y camisas",
    "relojes_y_wearables": "Relojes inteligentes y wearables", "ropa_deportiva": "Ropa deportiva",
    "vehiculos_de_juguete": "Vehículos de juguete", "zapatillas_y_calzado": "Zapatillas y calzado",
}

def main() -> None:
    base = pd.read_csv(CARPETA_ML / "datos_it6" / "train.csv", dtype={"id": str})
    val, test = (con_rutas_locales(pd.read_csv(CARPETA_ML / "datos" / f"{p}.csv", dtype={"id": str})) for p in ("val", "test"))
    huellas = []
    for r in pd.concat([val, test])["ruta_imagen"]:
        with Image.open(r) as im:
            huellas.append(dhash(im))
    nuevas, descartadas = [], 0
    def agregar(ruta: Path, categoria: str, fuente: str, ident: str):
        nonlocal descartadas
        with Image.open(ruta) as im:
            h = dhash(im)
        if any(bin(h ^ e).count("1") <= 6 for e in huellas):
            descartadas += 1
            return
        nuevas.append({"id": ident, "fuente": fuente, "titulo": "", "descripcion": "", "texto_es": "",
                       "ruta_imagen": str(ruta), "indice_clase": LABEL2ID[categoria], "categoria": categoria})
    limpias = CARPETA_ML / "datos_compas" / "limpias"
    for parte in ("train", "val", "test"):
        for carpeta in sorted((limpias / parte).iterdir()):
            for f in sorted(carpeta.iterdir()):
                agregar(f.resolve(), CARPETAS[carpeta.name], "fotos_reales", f"lim_{parte}_{f.stem}")
    for r in json.loads((CARPETA_ML / "datos_compas" / "sueltas_etiquetadas.json").read_text(encoding="utf-8")):
        agregar(Path(r["ruta"]), r["categoria"], "fotos_equipo", f"equ_{r['id']}")
    salida = CARPETA_ML / "datos_it7"
    salida.mkdir(exist_ok=True)
    nuevas_df = pd.DataFrame(nuevas, columns=COLUMNAS)
    train = pd.concat([base[COLUMNAS], nuevas_df], ignore_index=True).sample(frac=1, random_state=42)
    for nombre, df in (("train", train), ("val", val), ("test", test)):
        df[COLUMNAS].to_csv(salida / f"{nombre}.csv", index=False)
    reporte = {"train_it6": len(base), "fotos_nuevas": len(nuevas_df), "descartadas_parecidas_a_val_test": descartadas,
               "train_it7": len(train), "por_clase": train["categoria"].value_counts().to_dict()}
    (salida / "reporte_it7.json").write_text(json.dumps(reporte, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(reporte, ensure_ascii=False, indent=1))

if __name__ == "__main__":
    main()

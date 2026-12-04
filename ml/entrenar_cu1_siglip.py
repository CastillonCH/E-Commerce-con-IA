"""CU1 — modelo de imagen de la iteración 9: SigLIP 2 (ViT-B/16) + cabeza lineal.

El codificador de imagen SigLIP 2 (Google, preentrenado con pares imagen-texto
de WebLI) se deja congelado y solo se entrena la cabeza lineal de 21 clases
sobre sus características (sonda lineal). En la iteración 7 el ajuste fino
completo empeoraba a ResNet-50 frente a su sonda lineal, y en una prueba
rápida con 300 fotos por clase SigLIP 2 dio F1 de validación 0,864 frente a
0,712 de ResNet-50 SWSL con el mismo método.

Aumento de datos: cada foto de entrenamiento entra dos veces (original y
espejo). La cabeza (y el weight decay) se elige por F1-macro de VALIDACIÓN.
Guarda el mismo formato que entrenar_cu1.py (modelo.pt, probs_*.npy,
metricas.json), con "timm_nombre" en el checkpoint para que ai-service arme
la red sin descargar nada.
"""
from __future__ import annotations

import argparse
import copy
import time
from pathlib import Path

import numpy as np
import torch
from PIL import Image
from torch import nn

from comun import (
    CARPETA_MODELOS, CLASES, META_CU1, cargar_particiones, configurar_consola, escribir_sql_registro, fijar_semillas,
    guardar_matriz_confusion, guardar_resultados, metricas, metricas_por_fuente, resumen,
)

CODIGO = "cu1-siglip-v1"
TIMM_NOMBRE = "vit_base_patch16_siglip_224.v2_webli"


class Fotos(torch.utils.data.Dataset):
    def __init__(self, rutas, transform, espejo=False):
        self.rutas, self.transform, self.espejo = list(rutas), transform, espejo

    def __len__(self):
        return len(self.rutas)

    def __getitem__(self, i):
        try:
            im = Image.open(self.rutas[i]).convert("RGB")
        except Exception:
            im = Image.new("RGB", (224, 224))
        x = self.transform(im)
        return torch.flip(x, dims=[2]) if self.espejo else x


@torch.no_grad()
def caracteristicas(modelo, transform, rutas, espejo=False, workers=6):
    carga = torch.utils.data.DataLoader(Fotos(rutas, transform, espejo), batch_size=128, num_workers=workers)
    salida = []
    for x in carga:
        with torch.autocast("cuda", dtype=torch.float16):
            f = modelo.forward_head(modelo.forward_features(x.cuda(non_blocking=True)), pre_logits=True)
        salida.append(f.float().cpu())
    return torch.cat(salida)


def main() -> None:
    configurar_consola()
    parser = argparse.ArgumentParser()
    parser.add_argument("--datos", type=Path, required=True)
    parser.add_argument("--salida-base", type=Path, default=CARPETA_MODELOS)
    parser.add_argument("--workers", type=int, default=6)
    args = parser.parse_args()
    fijar_semillas()
    import timm

    train, val, test = cargar_particiones(args.datos)
    modelo = timm.create_model(TIMM_NOMBRE, pretrained=True, num_classes=len(CLASES)).cuda().eval()
    cfg = timm.data.resolve_data_config({}, model=modelo)
    transform = timm.data.create_transform(**cfg)
    t = time.time()
    f_train = torch.cat([caracteristicas(modelo, transform, train.ruta_imagen, False, args.workers),
                         caracteristicas(modelo, transform, train.ruta_imagen, True, args.workers)])
    y_train = torch.tensor(np.concatenate([train.etiqueta.to_numpy()] * 2))
    f_val = caracteristicas(modelo, transform, val.ruta_imagen, workers=args.workers)
    f_test = caracteristicas(modelo, transform, test.ruta_imagen, workers=args.workers)
    print(f"características: train {tuple(f_train.shape)} val {tuple(f_val.shape)} ({time.time() - t:.0f}s)", flush=True)

    y_val = val.etiqueta.to_numpy()
    mejor = None
    for wd in (0.0, 1e-4, 1e-3, 1e-2):
        for lr in (1e-3, 3e-3):
            torch.manual_seed(42)
            cabeza = nn.Linear(f_train.shape[1], len(CLASES)).cuda()
            opt = torch.optim.AdamW(cabeza.parameters(), lr=lr, weight_decay=wd)
            perdida = nn.CrossEntropyLoss(label_smoothing=0.1)
            X, Y = f_train.cuda(), y_train.cuda()
            for epoca in range(60):
                orden = torch.randperm(len(X), device="cuda")
                for i in range(0, len(X), 1024):
                    idx = orden[i:i + 1024]
                    opt.zero_grad()
                    perdida(cabeza(X[idx]), Y[idx]).backward()
                    opt.step()
                if epoca % 5 == 4:
                    with torch.no_grad():
                        pred = cabeza(f_val.cuda()).argmax(1).cpu().numpy()
                    f1 = metricas(y_val, pred)["f1_macro"]
                    if mejor is None or f1 > mejor[0]:
                        mejor = (f1, wd, lr, epoca + 1, copy.deepcopy(cabeza.state_dict()))
        print(f"wd={wd}: mejor F1 val hasta ahora {mejor[0]:.4f} (wd={mejor[1]}, lr={mejor[2]}, épocas={mejor[3]})", flush=True)

    f1_val, wd, lr, epocas, estado_cabeza = mejor
    modelo.head.load_state_dict({k: v.cpu() for k, v in estado_cabeza.items()})
    modelo = modelo.cpu()
    with torch.no_grad():
        probs_val = torch.softmax(modelo.head(f_val), 1).numpy()
        probs_test = torch.softmax(modelo.head(f_test), 1).numpy()
    m_val = metricas(y_val, probs_val.argmax(1))
    y_pred = probs_test.argmax(1)
    m_test = metricas(test.etiqueta, y_pred)
    por_fuente = metricas_por_fuente(test, y_pred)
    print(f"validación: accuracy={m_val['accuracy']:.4f} f1_macro={m_val['f1_macro']:.4f}")
    print("\n" + resumen("siglip2 (test)", m_test, META_CU1))
    for fuente, v in por_fuente.items():
        print(f"  {fuente:12} n={v['n']:4} acc={v['accuracy']:.4f} f1(clases presentes)={v['f1_macro_clases_presentes']:.4f}")

    salida = args.salida_base / CODIGO
    salida.mkdir(parents=True, exist_ok=True)
    torch.save({"modelo": modelo.state_dict(), "clases": CLASES, "arquitectura": "timm", "timm_nombre": TIMM_NOMBRE,
                "tamano_imagen": int(cfg["input_size"][1]), "media": list(cfg["mean"]), "desviacion": list(cfg["std"]),
                "interpolacion": cfg["interpolation"], "crop_pct": float(cfg["crop_pct"]), "tta": False}, salida / "modelo.pt")
    np.save(salida / "probs_val.npy", probs_val)
    np.save(salida / "probs_test.npy", probs_test)
    hiper = {"arquitectura": "SigLIP 2 ViT-B/16 (codificador congelado) + cabeza lineal", "pesos_iniciales": f"timm/{TIMM_NOMBRE}",
             "metodo": "sonda lineal sobre características (foto + espejo)", "lr_cabeza": lr, "weight_decay": wd,
             "epocas": epocas, "batch": 1024, "label_smoothing": 0.1, "tamano_imagen": int(cfg["input_size"][1]),
             "n_train": len(train)}
    guardar_resultados(salida, m_test, {"por_fuente": por_fuente, "hiperparametros": hiper, "val_f1_macro": f1_val,
                                        "val_accuracy": m_val["accuracy"], "modo_rapido": False})
    guardar_matriz_confusion(test["etiqueta"], y_pred, salida / "matriz_confusion.png")
    escribir_sql_registro(salida, CODIGO, m_test, hiper, f"{CODIGO}/modelo.pt")


if __name__ == "__main__":
    main()

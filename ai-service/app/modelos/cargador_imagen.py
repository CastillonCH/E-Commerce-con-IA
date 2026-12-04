"""CU1 — carga un checkpoint de ResNet-50/EfficientNet-B0 ya entrenado
(ml/notebooks/03_cu1_imagen.ipynb) y corre inferencia/embeddings. No
descarga nada de internet: la arquitectura se arma vacía (weights=None)
y los pesos reales vienen del checkpoint local — por eso este servicio
puede correr sin salida a internet en producción."""

from __future__ import annotations

from dataclasses import dataclass
from io import BytesIO

import torch
from PIL import Image
from torch import nn
from torchvision import models, transforms

from app.esquemas import TopK
from app.modelos.distribucion import a_taxonomia, resumir, validar_clases

def _transform(tamano: int = 224) -> transforms.Compose:
    # Misma receta que ml/entrenar_cu1.py (transform_eval): proporción 256/224.
    return transforms.Compose(
        [
            transforms.Resize(round(tamano * 256 / 224)),
            transforms.CenterCrop(tamano),
            transforms.ToTensor(),
            transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225]),
        ]
    )


_TRANSFORM = _transform(224)


@dataclass
class ModeloImagen:
    codigo: str
    arquitectura: str
    modelo: nn.Module
    clases: list[str]
    extractor_embedding: nn.Module
    # Iteración 6: el checkpoint puede traer otro tamaño de entrada y la
    # doble lectura (foto + espejo). Sin esos datos, se usa lo de antes.
    transform: transforms.Compose = _TRANSFORM
    tta: bool = False


class _CaracteristicasTimm(nn.Module):
    """Embedding de un modelo timm: la salida justo antes de la cabeza."""

    def __init__(self, modelo: nn.Module):
        super().__init__()
        self.modelo = modelo

    def forward(self, x):
        return self.modelo.forward_head(self.modelo.forward_features(x), pre_logits=True)


def _transform_timm(estado: dict) -> transforms.Compose:
    # Misma receta que timm.data.create_transform en evaluación (ml/entrenar_cu1_siglip.py).
    tamano = int(estado.get("tamano_imagen", 224))
    interpolacion = {"bicubic": transforms.InterpolationMode.BICUBIC}.get(estado.get("interpolacion"), transforms.InterpolationMode.BILINEAR)
    return transforms.Compose(
        [
            transforms.Resize(int(tamano / float(estado.get("crop_pct", 1.0))), interpolation=interpolacion),
            transforms.CenterCrop(tamano),
            transforms.ToTensor(),
            transforms.Normalize(mean=estado["media"], std=estado["desviacion"]),
        ]
    )


def _construir_arquitectura(arquitectura: str, num_clases: int) -> nn.Module:
    if arquitectura == "resnet50":
        modelo = models.resnet50(weights=None)
        modelo.fc = nn.Linear(modelo.fc.in_features, num_clases)
        return modelo
    if arquitectura == "efficientnet_b0":
        modelo = models.efficientnet_b0(weights=None)
        modelo.classifier[1] = nn.Linear(modelo.classifier[1].in_features, num_clases)
        return modelo
    raise ValueError(f"Arquitectura de imagen no soportada: {arquitectura}")


def cargar(ruta_checkpoint, codigo: str, arquitectura: str) -> ModeloImagen:
    # weights_only=True: el checkpoint es {"modelo": state_dict, "clases":
    # list[str]} nada más — no hace falta deserializar pickle arbitrario,
    # y es la recomendación actual de seguridad de PyTorch para torch.load.
    estado = torch.load(ruta_checkpoint, map_location="cpu", weights_only=True)
    clases: list[str] = list(estado["clases"])
    validar_clases(clases, f"{codigo} ({ruta_checkpoint})")
    if arquitectura == "timm":
        # Iteración 9: SigLIP 2. La red se arma vacía (pretrained=False) y los
        # pesos vienen del checkpoint, igual que con torchvision.
        import timm

        modelo = timm.create_model(estado["timm_nombre"], pretrained=False, num_classes=len(clases))
        modelo.load_state_dict(estado["modelo"])
        modelo.eval()
        return ModeloImagen(codigo=codigo, arquitectura=estado["timm_nombre"], modelo=modelo, clases=clases,
                            extractor_embedding=_CaracteristicasTimm(modelo), transform=_transform_timm(estado),
                            tta=bool(estado.get("tta", False)))
    modelo = _construir_arquitectura(arquitectura, len(clases))
    modelo.load_state_dict(estado["modelo"])
    modelo.eval()
    extractor = nn.Sequential(*list(modelo.children())[:-1])
    tamano = int(estado.get("tamano_imagen", 224))
    return ModeloImagen(codigo=codigo, arquitectura=arquitectura, modelo=modelo, clases=clases, extractor_embedding=extractor,
                        transform=_transform(tamano), tta=bool(estado.get("tta", False)))


def _decodificar(imagen_bytes: bytes) -> Image.Image:
    return Image.open(BytesIO(imagen_bytes)).convert("RGB")


def distribucion(modelo_imagen: ModeloImagen, imagen_bytes: bytes) -> list[float]:
    """Las 21 probabilidades en el orden de la taxonomía (indice_clase)."""
    entrada = modelo_imagen.transform(_decodificar(imagen_bytes)).unsqueeze(0)
    with torch.no_grad():
        probs = torch.softmax(modelo_imagen.modelo(entrada), dim=1)
        if modelo_imagen.tta:
            probs = (probs + torch.softmax(modelo_imagen.modelo(torch.flip(entrada, dims=[3])), dim=1)) / 2
        probabilidades = probs.squeeze(0).tolist()
    return a_taxonomia(probabilidades, modelo_imagen.clases)


def clasificar(modelo_imagen: ModeloImagen, imagen_bytes: bytes, k: int = 5) -> tuple[int, str, float, list[TopK]]:
    return resumir(distribucion(modelo_imagen, imagen_bytes), k)


def embedding(modelo_imagen: ModeloImagen, imagen_bytes: bytes) -> list[float]:
    entrada = modelo_imagen.transform(_decodificar(imagen_bytes)).unsqueeze(0)
    with torch.no_grad():
        salida = modelo_imagen.extractor_embedding(entrada)
    return salida.flatten(1).squeeze(0).tolist()

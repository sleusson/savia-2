# CLIP: prototipo local de evaluación visual de plantas

- Base preentrenada: [OpenAI CLIP ViT-B/32](https://huggingface.co/openai/clip-vit-base-patch32).
- Exportación ONNX: [Xenova/clip-vit-base-patch32](https://huggingface.co/Xenova/clip-vit-base-patch32).
- Revisión fija: `6b7c523703ae26e39be4b03774966f8571c7f523`.
- Licencia declarada del repositorio ONNX: MIT. Se conserva el aviso OpenAI en [LICENSE](LICENSE).
- Pesos originales: `onnx/vision_model_uint8.onnx`, distribuidos como `vision-uint8.onnx`, sin reconversión.
- Tamaño: 88.648.915 bytes.
- SHA-256: `b95448754a6ae56964ec80c570c80bb9863787ee85f51b664abed8c0e5f22a7a`.

La versión signed-int8 no se utilizó: su `ConvInteger` no tenía implementación en el runtime CPU instalado. Se verificó la versión uint8 con ONNX Runtime 1.22.1; el navegador utiliza ONNX Runtime Web 1.22.0.

## Categorías y procedencia

[prototypes.json](prototypes.json) contiene vectores de texto reales generados con el encoder preentrenado `onnx/text_model_int8.onnx` de la misma revisión, no vectores inventados. Se normaliza cada descripción, se promedian los vectores de su categoría y se normaliza el resultado.

SHA-256 del encoder de texto utilizado: `18845f2ccc35223bb7fec403383a131154b11ac0918df25cf51986df5efd3a21`. No es necesario distribuirlo al navegador: las descripciones son fijas y sus vectores ya están calculados.

Las descripciones en inglés representan aspecto saludable, posibles signos de enfermedad, deterioro visible y ejemplos fuera del alcance. Son una taxonomía definida para este prototipo, **no clases de salud vegetal aprendidas en entrenamiento supervisado**.

## Inferencia y abstención

Entrada `pixel_values`: float32 `[1,3,224,224]`, RGB con normalización CLIP y recorte central cuadrado. El canvas usa escalado de alta calidad como aproximación al preprocesamiento original. Salida `image_embeds`: float32 `[1,512]`.

El navegador normaliza el vector de imagen, calcula similitud coseno con los vectores de texto y obtiene puntuaciones relativas con softmax y escala 100. Devuelve `incierto` si la categoría principal está fuera del alcance, la similitud es menor de 0,25, la puntuación menor de 0,75 o el margen respecto a la segunda categoría menor de 0,15.

Estos umbrales son reglas conservadoras del prototipo, **no están calibrados con un dataset de plantas**. Las puntuaciones no representan probabilidades verificadas de enfermedad. Un resultado no confirma que la planta esté sana, no distingue todas las causas de daño y no demuestra funcionamiento para cualquier especie.

La ficha original de CLIP advierte sobre sus limitaciones en clasificación fina y la necesidad de evaluación específica antes de desplegarlo. Se presenta aquí como prototipo experimental autorizado, no como diagnóstico agronómico.

No se genera un mapa Grad-CAM de CLIP. El mapa Swin mostrado por FitoLens pertenece al análisis especializado y está identificado como tal.

## Verificación en navegador

La versión de producción ejecutó realmente el encoder con WASM. Una fotografía de planta en maceta dio aspecto saludable (puntuación relativa 80,7 %); la evaluación se guardó sin cambiar la etiqueta humana y persistió tras recargar. El ZIP generado por la interfaz conservó la evaluación CLIP y los 49 valores Grad-CAM separados de Swin; la vista de 390 px no desbordó.

Se probaron también entradas directas al Worker, sin guardarlas como capturas:

- [Early blight on tomato leaves](https://commons.wikimedia.org/wiki/File:Early_blight_on_tomato_leaves_(7871930010).jpg), Dwight Sipler, [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/): posibles signos de enfermedad, 85,0 % relativo.
- [Dried leaf skeleton](https://commons.wikimedia.org/wiki/File:Dried_leaf_skeleton.png), Ganesh Mohan T, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/): incierto; la categoría principal no superó el umbral.
- [Sweetgum leaf interveinal chlorosis](https://commons.wikimedia.org/wiki/File:Sweetgum-leaf-interveinal-chlorosis.jpg), Jim Conrad, dominio público: posibles signos de enfermedad. No identifica la causa de la clorosis y demuestra la limitación para separar enfermedad y deterioro.
- Una imagen vacía: incierto, con fuera del alcance como categoría principal.

Estos ejemplos comprueban ejecución y abstención, **no precisión agronómica**, sensibilidad ni generalización entre especies. No se ajustaron los umbrales para esos ejemplos. Las imágenes de prueba no se distribuyen con la aplicación. Se usaron cámara canvas y MQTT interceptado, sin activar la webcam del usuario ni enviar órdenes al broker real.

## Reproducción

Desde la raíz, con el entorno Python existente que contiene NumPy, ONNX Runtime, Transformers y huggingface_hub:

```bash
.venv/bin/python dashboard/tools/prepare_health_model.py \
  --output dashboard/public/models/plant-health-clip-6b7c523
```

El script verifica los hashes, ejecuta los encoders de texto e imagen y valida formas y finitud. Es una prueba de ejecución, no una evaluación de precisión.

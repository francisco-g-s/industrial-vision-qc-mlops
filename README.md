# Sistema de Control de Calidad Visual y Detección de Anomalías

![Python](https://img.shields.io/badge/Python-3.10%2B-3776AB?logo=python&logoColor=white)
![PyTorch](https://img.shields.io/badge/PyTorch-MC%20Dropout-EE4C2C?logo=pytorch&logoColor=white)
![Django](https://img.shields.io/badge/Django%20REST-API-092E20?logo=django&logoColor=white)
![Celery](https://img.shields.io/badge/Celery-Redis-37814A?logo=celery&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-DB-4169E1?logo=postgresql&logoColor=white)
![React](https://img.shields.io/badge/React-Vite-61DAFB?logo=react&logoColor=black)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)

Aplicación web de inspección visual industrial que simula o procesa piezas en una línea de producción, detecta anomalías con **PyTorch**, pide ayuda a una persona cuando el modelo no está seguro (*Human-in-the-Loop*) y vigila si las piezas cambian con el tiempo (*drift*), todo ello sin bloquear la interfaz gracias al procesamiento en segundo plano.

### ¿Qué ocurre en la aplicación en pocas palabras?

Imagina una línea de inspección de una fábrica donde pasan piezas para comprobar su estado (como botellas, cables o tuercas):

1. **Entra una pieza:** el usuario inicia la simulación en la cinta, pide una muestra o sube imágenes desde su ordenador (debe pertenecer al dataset original MVTec AD para que el análisis tenga sentido).
2. **La IA la evalúa sin congelar la pantalla:** un trabajador en segundo plano (Celery) analiza la imagen y calcula si parece anómala y cuánta duda tiene el modelo.
3. **Se toma una decisión:**
   - **Pasa limpia (`AUTO_OK`):** la pieza parece sana y el modelo tiene alta confianza.
   - **Se aparta (`AUTO_DEFECT`):** hay un defecto claro con alta confianza.
   - **Pasa a una persona (`NEEDS_REVIEW`):** el caso es ambiguo o el modelo tiene incertidumbre; queda marcado para que un operador lo revise en pantalla con un mapa de calor y decida si está bien (`APPROVED_OK`) o mal (`CONFIRMED_DEFECT`).
4. **Queda registro y se vigila el cambio:** todo queda guardado en base de datos, se refleja en los indicadores de la web y se comprueba periódicamente si la distribución de las piezas está cambiando en producción (*drift*).

---

## Vista general y demostración

> **Captura de la interfaz principal**:
>
> ![Interfaz principal de inspección visual](docs/Interfaz_detector_anomalías_pytorch.png)

> **Demostración en GIF**:
>
> - **Simulación de línea en tiempo real:**
>
> ![Simulación de línea en tiempo real](docs/Interfaz_estadísticas_y_anomalías.gif)
>
> - **Revisión humana (HITL) y monitorización de drift:**
>
> ![Revisión humana (HITL) y monitorización de drift](docs/Interfaz_detector_anomalías.gif)

---

### Flujo de extremo a extremo

```mermaid
flowchart LR
    A["Llega una pieza a la línea de inspección"] --> B["Se captura la imagen y entra por la API (Django)"]
    B --> C["Un trabajador en segundo plano (Celery) evalúa la imagen con la IA"]
    C --> D{"¿Qué detecta el modelo (PyTorch + MC Dropout)?"}
    D -->|"Pieza sana y con alta confianza"| E["Pasa sin intervenir (AUTO_OK)"]
    D -->|"Defecto claro con alta confianza"| F["Se descarta automáticamente (AUTO_DEFECT)"]
    D -->|"Incertidumbre alta o caso dudoso"| G["Pasa a revisión humana (NEEDS_REVIEW)"]
    G --> H["Una persona valida el caso en la app (HITL)"]
    E --> I["Queda trazado en base de datos (PostgreSQL) y visible en el panel"]
    F --> I
    H --> I
    I --> J["Se vigila periódicamente si los datos cambian en producción (Drift)"]
```
---

## Stack y arquitectura

- **Visión y ML:** PyTorch (`UncertaintyConvAutoencoder` con *MC Dropout*), `NumPy`, `scikit-learn`, `Pillow`, `SciPy`, evaluación con PR-AUC y Best F1, calibración de umbrales y test de Kolmogorov-Smirnov (`ks_2samp`) para detección de *drift*.
- **Backend y colas:** Django REST Framework, Celery, Redis y PostgreSQL (`InspectionItem`, `DriftSnapshot`, cola de revisión humana HITL, latencias y métricas).
- **Frontend:** React y Vite (`TopBar`, `KpiStrip`, `ConveyorBelt`, `VisualInspector`, `DriftMonitor` y `TelemetryLog`), simulador de flujo continuo con OpenCV y cliente API (`/api/sample-image/`).
- **Infraestructura y pruebas:** Docker (`docker-compose`).
---

## Funcionamiento de la aplicación web

La interfaz en **React y Vite** (`http://localhost/`) conecta con la API de Django (`http://localhost:8000/api/`) a través de `qcClient.js` y el hook `useLineSimulation.js` para operar la cinta de inspección en tiempo real sin frenar el flujo de piezas:

- **Simulación, carga y envío de piezas (`ConveyorBelt` y `useLineSimulation`):** permite simular el paso continuo de piezas a un ritmo configurable, solicitar muestras a `/api/sample-image/` (desde `data_test` o `data/raw`) o cargar imágenes desde el ordenador del usuario, enviándolas con `POST /api/inspections/` (`202 Accepted`) y animando su avance mientras Celery calcula el resultado en segundo plano. Dado que los modelos están entrenados y calibrados sobre MVTec AD, las imágenes cargadas deben pertenecer a este dataset original para obtener resultados válidos.
- **Indicadores y registro en vivo (`TopBar`, `KpiStrip` y `TelemetryLog`):** la barra superior permite seleccionar categoría (incluyendo `mixed`) y controles generales; las tarjetas de KPI resumen el volumen, los estados (`AUTO_OK`, `NEEDS_REVIEW`, `AUTO_DEFECT`), tasas de revisión y latencias; el registro de telemetría muestra la actividad reciente de la sesión.
- **Inspección visual y revisión HITL (`VisualInspector`):** al hacer clic en una pieza, muestra la imagen, el mapa de calor generado en `/media/`, el `anomaly_score` y la `uncertainty`. Si el estado es `NEEDS_REVIEW`, permite que un operador resuelva el caso (`APPROVED_OK` o `CONFIRMED_DEFECT`) con notas mediante `POST /api/inspections/<id>/review/`.
- **Monitorización de drift (`DriftMonitor`):** consulta `/api/drift/status/` y permite lanzar `POST /api/drift/evaluate/` para revisar el historial de `DriftSnapshot` (`ks_statistic`, `p_value`, desplazamiento de media y estado de *drift*).

---



### Arquitectura de ML, calibración e inferencia

```mermaid
flowchart LR
    A["Dataset MVTec AD (256x256, normalizado)"] --> B["MVTecAnomalyDataset"]
    B -->|"Solo train/good (sin fuga)"| C["UncertaintyConvAutoencoder (ResNet18 congelada + Dropout2d)"]
    B -->|"Test (good + defectos)"| D["train_and_calibrate.py (PR-AUC, Best F1, good_p95, umbrales)"]
    C --> D
    D -->|"Guarda <categoria>_ae.pt"| E["checkpoints/"]

    E --> F["AnomalyPredictor (MC Dropout)"]
    G["Imagen de entrada"] --> F
    F -->|"Top-k% error espacial de features"| H["anomaly_score"]
    F -->|"Desviacion entre pasadas MC"| I["uncertainty"]
    F -->|"Mapa de error normalizado"| J["Heatmap"]

    H --> K{"Politica de decision"}
    I --> K
    K -->|"Score bajo umbral, fuera de margen y baja incertidumbre"| L["AUTO_OK"]
    K -->|"Incertidumbre alta o en banda de margen"| M["NEEDS_REVIEW"]
    K -->|"Score >= umbral y sin duda"| N["AUTO_DEFECT"]

    H --> O["drift.py (Test KS ks_2samp y cambio de media)"]
```

### Arquitectura de Backend, colas y Frontend

```mermaid
flowchart LR
    subgraph Entrada["1. Entrada de piezas y simulación"]
        F1["Frontend React + Vite (cinta, inspector, paneles)"]
        S1["Simulador OpenCV (scripts/simulate_line.py)"]
        M1["Endpoint /api/sample-image/ (muestras de prueba)"]
    end

    subgraph API["2. API REST (Django REST Framework)"]
        A1["POST /api/inspections/ (recibe imagen y devuelve 202)"]
        A2["GET /api/inspections/ y /api/metrics/summary/"]
        A3["POST /api/inspections/id/review/ (resolucion HITL)"]
        A4["GET /api/drift/status/ y POST /api/drift/evaluate/"]
    end

    subgraph Cola["3. Cola y almacenamiento"]
        R1[("Redis (cola de tareas)")]
        DB1[("PostgreSQL (InspectionItem y DriftSnapshot)")]
        MED1["Carpeta /media/ (imagenes y mapas de calor)"]
    end

    subgraph Worker["4. Procesamiento asincrono (Celery)"]
        W1["run_inspection_task (inferencia + mapa de calor)"]
        W2["evaluate_drift_task (test KS ks_2samp)"]
    end

    F1 -->|"Pide muestra"| M1
    M1 -->|"Devuelve imagen"| F1
    F1 -->|"Envia inspeccion"| A1
    S1 -->|"Simula flujo continuo"| A1

    A1 -->|"Guarda estado QUEUED"| DB1
    A1 -->|"Encola tarea"| R1
    R1 -->|"Despacha tarea"| W1

    W1 -->|"Actualiza score, incertidumbre y estado"| DB1
    W1 -->|"Guarda mapa de calor"| MED1

    F1 -->|"Consulta estado y metricas"| A2
    A2 -->|"Lee datos"| DB1
    F1 -->|"Envia decision humana"| A3
    A3 -->|"Guarda resolucion HITL"| DB1

    F1 -->|"Pide o dispara check de drift"| A4
    A4 -->|"Encola evaluacion"| R1
    R1 -->|"Despacha evaluacion"| W2
    W2 -->|"Compara scores y guarda snapshot"| DB1
```
---

## Calibración, incertidumbre y limitaciones del modelo

El sistema utiliza un reconstructor convolucional de características con **MC Dropout** (`UncertaintyConvAutoencoder`) cuyo extractor visual `ResNet18` permanece congelado (`eval()`) mientras se entrena el *encoder*/*decoder* exclusivamente sobre piezas sanas (`train/good`, sin fuga de datos de prueba) con imágenes redimensionadas a `256x256` (por defecto) y normalizadas con estadísticas de ImageNet.

- **Entrenamiento sobre mapas de características:** extrae y normaliza características multiescala (`layer2` y `layer3` alineadas a `384` canales en `32x32`) y entrena con una pérdida combinada de MSE y distancia coseno (`0.5 * mse_loss + 0.5 * cos_loss`).
- **`anomaly_score`:** se calcula a partir del error espacial de características (combinación de error coseno con peso `0.7` y L2 con peso `0.3`, reescalada a la resolución de la imagen) tomando el promedio del top-`k`% más anómalo (`top_k_ratio=0.05` por defecto).
- **`uncertainty`:** es la desviación estándar del `anomaly_score` a lo largo de `mc_samples` pasadas estocásticas reactivando únicamente las capas `Dropout2d` en inferencia.

### Política de decisión y revisión humana (HITL)

En una línea de inspección continua, un corte rígido entre «sano» y «defectuoso» suele provocar falsos rechazos en piezas válidas o dejar pasar casos dudosos cuando el modelo no tiene suficiente certeza. Para evitar bloquear la cinta ni saturar al operario, cada inspección se clasifica en tres estados:

- **`NEEDS_REVIEW`**: cuando la dispersión entre pasadas MC Dropout supera o iguala `uncertainty_threshold` o el `anomaly_score` cae dentro de una banda estrecha alrededor de `anomaly_threshold` (`margin_ratio`, `0.05` por defecto).
- **`AUTO_DEFECT`**: cuando no hay duda ni incertidumbre alta y `anomaly_score >= anomaly_threshold`.
- **`AUTO_OK`**: cuando no hay duda ni incertidumbre alta y `anomaly_score < anomaly_threshold`.

Los casos derivados a revisión humana pueden resolverse mediante el flujo **HITL** (*Human-in-the-Loop*) registrando la decisión del operador (`APPROVED_OK` o `CONFIRMED_DEFECT`), notas y marca temporal de revisión.

### Calibración por categoría y referencia empírica inicial

Durante el entrenamiento (`train_and_calibrate.py`), el modelo se evalúa sobre `test` calculando **PR-AUC**, **Best F1**, el percentil 95 de las muestras `good` (`good_p95`) y el umbral de incertidumbre (cuantil `0.90` por defecto), guardando los pesos, `dropout_p`, `image_size` y métricas en `checkpoints/<category>_ae.pt` para que los cargue `AnomalyPredictor` / `MultiCategoryPredictor`.

Como referencia del criterio inicial validado sobre `bottle` al arrancar el proyecto:

- Se observó buena detección en defectos claros o de mayor contraste y solapamiento parcial en defectos localizados pequeños o sutiles (como `broken_small` o `broken_large`), un reto habitual cuando se evalúa anomalía global sin supervisión de defectos.
- En esa referencia base se tomaron valores orientativos en torno a `anomaly_threshold` (`0.0280`), `uncertainty_threshold` (`0.0150`) y `margin_ratio` (`0.05`) para evitar rechazos masivos en piezas sanas y derivar casos ambiguos a `NEEDS_REVIEW`, conservando cada checkpoint entrenado su propia calibración.


---

## Categorías, checkpoints y monitorización de drift

- **Categorías entrenadas actualmente (8 de 15 de MVTec AD):** `bottle`, `cable`, `capsule`, `hazelnut`, `metal_nut`, `pill`, `tile` y `wood` (el catálogo completo de MVTec AD contempla 10 objetos y 5 texturas, además del modo de línea mixta `mixed`).
- **Tareas asíncronas en Celery:**
  - `run_inspection_task`: procesa el `InspectionItem` (`QUEUED` → `PROCESSING`), ejecuta `AnomalyPredictor` sobre el checkpoint de la categoría, genera y guarda el mapa de calor en `media/` y registra `anomaly_score`, `uncertainty`, `latency_ms` y estado final.
  - `evaluate_drift_task`: con el tiempo, cambios en iluminación, cámara o distribución de piezas pueden alejar los datos reales de la referencia sana con la que se entrenó el modelo. Compara los últimos `anomaly_score` registrados frente a la distribución de referencia mediante el test de **Kolmogorov-Smirnov** (`ks_2samp`) y el desplazamiento de media (`mean_shift`), marcando `drift_detected` cuando `p_value < p_value_threshold` (`0.05` por defecto) y guardando el resultado en `DriftSnapshot` (`drift_detected`, `ks_statistic`, `p_value`, medias y `mean_shift`).
- **Endpoints principales de la API (`/api/`):**
  - `/api/inspections/` (`GET`, `POST`, `DELETE`) y `/api/inspections/<pk>/` (`GET`): listado con filtros (`category`, `status`, `limit`), envío de nuevas imágenes (`202 Accepted` con encolado a Celery), consulta detallada y limpieza de registros.
  - `/api/inspections/<pk>/review/` (`POST`): registro de decisión humana (`APPROVED_OK` / `CONFIRMED_DEFECT`) y notas de revisión.
  - `/api/metrics/summary/` (`GET`): métricas agregadas por estado, tasa de revisión, latencias y último `DriftSnapshot`.
  - `/api/drift/status/` (`GET`) y `/api/drift/evaluate/` (`POST`): consulta del último snapshot e historial, y ejecución bajo demanda de la evaluación de *drift*.
  - `/api/sample-image/`: entrega imágenes de muestra desde disco (`data_test` con respaldo en `data/raw`) para alimentar la cinta y las pruebas de flujo.
  
---

## Estructura del repositorio

```text
industrial-vision-qc-mlops/                
├── backend/                                 # API REST, lógica de negocio y tareas asíncronas en Django + Celery
│   ├── config/                              
│   │   ├── __init__.py                      
│   │   ├── asgi.py                          
│   │   ├── celery.py                        # Configuración y app de Celery conectada al broker/backend
│   │   ├── settings.py                      # Ajustes de Django, DRF, base de datos, media y Celery
│   │   ├── urls.py                          # Enrutador principal de URLs de la API (/api/)
│   │   └── wsgi.py                          
│   ├── inspections/                         
│   │   ├── migrations/                      # Migraciones del esquema de base de datos
│   │   │   ├── __init__.py                  
│   │   │   └── 0001_initial.py              
│   │   ├── __init__.py                      
│   │   ├── admin.py                         
│   │   ├── apps.py                          
│   │   ├── models.py                        # Modelos de datos (inspecciones, estados, revisión, snapshots de drift)
│   │   ├── serializers.py                   # Serializadores DRF para entradas, salidas y URLs de imágenes/heatmaps
│   │   ├── tasks.py                         # Tareas Celery (inferencia asíncrona con mapa de calor y evaluación de drift)                       
│   │   ├── urls.py                          # Rutas de endpoints de inspecciones, revisión, métricas, drift y muestras
│   │   └── views.py                         # Vistas API REST para inspecciones, revisión humana, métricas y drift
│   ├── Dockerfile                           # Imagen Docker para el backend Django y worker Celery
│   └── manage.py                            # CLI de gestión de Django
├── checkpoints/                             # Pesos (.pt) entrenados por categoría con umbrales y métricas
│   ├── bottle_ae.pt                         
│   ├── cable_ae.pt                          
│   ├── capsule_ae.pt                        
│   ├── hazelnut_ae.pt                       
│   ├── metal_nut_ae.pt                      
│   ├── pill_ae.pt                           
│   ├── tile_ae.pt                          
│   └── wood_ae.pt                           
├── data/                                    # Datasets locales de entrenamiento y evaluación
│   ├── processed/                           # Datos preprocesados o preparados para experimentos
│   └── raw/                                 # Dataset original (p. ej., MVTec AD) sin procesar
├── data_test/                               # Subconjuntos de imágenes de muestra por categoría para pruebas y cinta
│   ├── bottle/                              
│   ├── cable/                               
│   ├── capsule/                             
│   ├── hazelnut/                            
│   ├── metal_nut/                           
│   ├── pill/                                
│   ├── tile/                                
│   └── wood/                                
├── frontend/                                # Interfaz web en React + Vite para monitorización y revisión
│   ├── src/                                 
│   │   ├── api/                             
│   │   │   └── qcClient.js                  # Cliente API (inspecciones, métricas, drift, revisión y sample-image)
│   │   ├── components/                      # Componentes visuales de la interfaz
│   │   │   ├── ConveyorBelt.jsx             # Visualización animada de la cinta de inspección
│   │   │   ├── DriftMonitor.jsx             # Panel de estado e historial de drift (KS / estadísticas)
│   │   │   ├── KpiStrip.jsx                 # Tarjetas de métricas y estados (AUTO_OK, AUTO_DEFECT, NEEDS_REVIEW)
│   │   │   ├── TelemetryLog.jsx             # Registro de eventos/telemetría de la sesión o línea
│   │   │   ├── TopBar.jsx                   # Barra superior de navegación, categoría y controles generales
│   │   │   └── VisualInspector.jsx          # Inspector visual de pieza, mapa de calor y resolución HITL
│   │   ├── hooks/                           
│   │   │   └── useLineSimulation.js         # Lógica de simulación continua de piezas y envío a la API
│   │   ├── App.jsx                          # Componente raíz que integra vista, simulación y paneles
│   │   ├── index.css                        
│   │   └── main.jsx                         
│   ├── Dockerfile                           # Imagen Docker para compilar y servir el frontend
│   ├── index.html                           
│   ├── nginx.conf                           # Configuración de Nginx para servir el frontend y proxy/estáticos
│   ├── package.json                         # Dependencias y scripts npm del frontend
│   ├── package-lock.json                    
│   ├── tailwind.config.ts                   
│   └── vite.config.js                       
├── scripts/                                 # Scripts auxiliares de preparación de datos, simulación y checks
│   ├── build_data_test.py                   # Script para preparar o extraer muestras en data_test
│   ├── run_drift_check.ps1                  # Script en PowerShell para ejecutar comprobaciones de drift
│   └── simulate_line.py                     # Simulador de flujo continuo con OpenCV enviando piezas a la API
├── src/                                     # Núcleo modular de ML y visión por computador en PyTorch
│   ├── data/                                # Carga y transformación de datasets
│   │   ├── __init__.py                      
│   │   └── mvtec_dataset.py                 # Dataset PyTorch (train/good sin fuga y test con defectos)
│   ├── inference/                           # Inferencia en producción/local y detección de drift
│   │   ├── __init__.py                      
│   │   ├── drift.py                         # Cálculo de drift comparando scores mediante Kolmogorov-Smirnov
│   │   └── predictor.py                     # Inferencia con MC Dropout, mapas de calor, clasificación y benchmark
│   ├── models/                              # Definición de arquitecturas neuronales
│   │   ├── __init__.py                      
│   │   └── uncertainty_autoencoder.py       # Autoencoder convolucional con Dropout2d para estimar incertidumbre
│   ├── training/                            # Entrenamiento y calibración de umbrales
│   │   ├── __init__.py                      
│   │   └── train_and_calibrate.py           # Entrenamiento sobre sanos, evaluación y calibración de umbrales
│   └── __init__.py                          
├── .dockerignore                            # Archivos y carpetas excluidos del contexto de build de Docker
├── .env.example                             # Plantilla de variables de entorno requeridas
├── .gitignore                               # Archivos y carpetas ignorados por Git
├── docker-compose.yml                       # Orquestación de servicios (web, worker, db, redis, frontend)
├── README.md                                # Documentación principal, arquitectura, uso y licencias
└── requirements.txt                         # Dependencias Python del proyecto
```


---

## Requisitos mínimos y entorno de ejecución

- **Consumo medido y memoria recomendada:** el conjunto de servicios ronda los **~1,16 GiB** de consumo real en ejecución (`frontend` ~17,9 MiB, `web` ~600,4 MiB, `worker` ~515,4 MiB, `db` ~22,5 MiB y `redis` ~4,6 MiB). Se recomiendan **1,5–2 GB de RAM** como base (evitando planes de 512 MB–1 GB por riesgo de *OOM kills* al levantar Django + Celery + PyTorch).
- **CPU y disco:** **1–2 vCPU** compartidos (suficientes para inferencia en CPU con worker en `--pool=solo`) y **5–10 GB de disco** libres para imágenes Docker, `checkpoints/`, `data_test/`, base de datos y archivos en `/media/`.
- **URLs locales y ritmo de cinta:** el frontend se sirve en `http://localhost/` (puerto `80`) y la API en `http://localhost:8000/api/`. En entornos ajustados conviene usar cadencias de cinta de **2s–3s** para evitar saturación, mientras que en una máquina personal con GPU/recursos holgados puede operar más rápido.


## Instalación, entrenamiento y despliegue

El flujo está dividido en dos etapas independientes: primero preparas el entorno local para **entrenar y calibrar los modelos** en PyTorch, y después levantas **toda la aplicación web (backend, worker, base de datos, cola y frontend)** con Docker Compose.

### Fase 1: Entorno local y entrenamiento del modelo

Antes de entrenar o preparar las muestras de prueba, obtén el dataset **MVTec Anomaly Detection (MVTec AD)** desde su [página oficial de MVTec](https://www.mvtec.com/company/research/datasets/mvtec-ad) o desde [Hugging Face (Voxel51/mvtec-ad)](https://huggingface.co/datasets/Voxel51/mvtec-ad) y coloca las carpetas extraídas en `data/raw/` (y las muestras de prueba en `data_test/`).

#### 1. Clonar el repositorio y crear el entorno virtual

```powershell
git clone [https://github.com/](https://github.com/francisco-g-s/industrial-vision-qc-mlops.git)
cd industrial-visual-qc-pytorch
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python.exe -m pip install --upgrade pip
```

#### 2. Instalar dependencias de PyTorch y del proyecto

Instala `torch` y `torchvision` según tu versión de CUDA (por ejemplo, `cu128`) y el resto de paquetes de `requirements.txt`:

```powershell
pip install torch torchvision --index-url [https://download.pytorch.org/whl/cu128](https://download.pytorch.org/whl/cu128)
pip install -r requirements.txt
```

Comprueba si CUDA está disponible:

```powershell
python -c "import torch; print('CUDA:', torch.cuda.is_available(), '| GPU:', torch.cuda.get_device_name(0) if torch.cuda.is_available() else 'None')"
```

#### 3. Entrenar, calibrar y validar en local

Entrena el autoencoder con *MC Dropout* y calibra los umbrales por categoría (los pesos entrenados se guardan en `checkpoints/`):

```powershell
# Entrenar y calibrar indicando una categorías y épocas (Cable, Bottle, Wood, etc)
python -m src.training.train_and_calibrate --category cable --epochs 120

# Comprobar inferencia, drift y pruebas unitarias en local
python -m src.inference.predictor --category cable
.\scripts\run_drift_check.ps1 -Category cable
```

---

### Fase 2: Despliegue de la aplicación con Docker Compose

Una vez entrenados los modelos (o usando los checkpoints disponibles en `checkpoints/`), levanta el stack completo de la aplicación web.

#### 1. Configurar variables de entorno (`.env`)

Copia `.env.example` a `.env` y ajusta los valores si lo necesitas:

* **Dentro de Docker Compose:** los hosts internos son `db` (puerto interno `5432`, expuesto en el host como `5433` en `"5433:5432"`) y `redis` (puerto `6379`).
* **En local sin contenedores:** usa `localhost` o `127.0.0.1` y adapta `DJANGO_MEDIA_ROOT` / `DJANGO_STATIC_ROOT` si no trabajas bajo `/app`.

```powershell
Copy-Item .env.example .env
```

Incluye configuración de **Django/CORS/CSRF**, conexión a **PostgreSQL**, **Redis y Celery**, dispositivo y muestras de inferencia (`QC_DEVICE`, `QC_MC_SAMPLES=10`) y rutas de archivos (`DJANGO_MEDIA_ROOT`, `DJANGO_STATIC_ROOT`).

#### 2. Levantar backend, worker, base de datos, cola y frontend

El `docker-compose.yml` construye y arranca los cinco servicios en conjunto (`db` en `5433:5432`, `redis` en `6379:6379`, `web` en `8000` ejecutando migraciones y `runserver`, `worker` de Celery con `--pool=solo` y `frontend` en `80`), montando `./data_test` y `./checkpoints` en solo lectura (`:ro`) y compartiendo `media_data` para `/app/media`:

```powershell
docker compose up -d --build
```

Si necesitas modificar el código del frontend en caliente fuera del contenedor durante el desarrollo, puedes ejecutar `npm install` y `npm run dev` dentro de `frontend/`.

#### 3. Usar la aplicación, simular piezas y consultar la API

Abre `http://localhost/` en el navegador para operar la cinta, el inspector visual, la revisión HITL y el panel de *drift*, o lanza simulaciones y consultas desde la terminal:

```powershell
# Simular paso de piezas por la línea
python scripts/simulate_line.py --category cable --shuffle --max-items 5 --interval 1.0

# Comprobar inspecciones y métricas vía API
curl.exe -s "[http://127.0.0.1:8000/api/inspections/?category=cable&limit=5](http://127.0.0.1:8000/api/inspections/?category=cable&limit=5)"
curl.exe -s "[http://127.0.0.1:8000/api/metrics/summary/?category=cable](http://127.0.0.1:8000/api/metrics/summary/?category=cable)"
```
---

## Licencias y atribución

### Código del proyecto

Este proyecto es de mi autoría (`Copyright (c) 2026 francisco-g-s`) y el código fuente se distribuye bajo licencia **MIT**, lo que permite usarlo, modificarlo y compartirlo. Quienes lo redistribuyan o compartan (en su totalidad o en parte) deben conservar el aviso de copyright y la licencia **MIT**, e indicar su procedencia citando este repositorio.

### Dataset Attribution & License (MVTec AD)

This project uses the MVTec Anomaly Detection (MVTec AD) dataset.

```text
Attribution
-----------
If you use the dataset in scientific work, please cite:

Paul Bergmann, Michael Fauser, David Sattlegger, and Carsten Steger,
"A Comprehensive Real-World Dataset for Unsupervised Anomaly Detection",
IEEE Conference on Computer Vision and Pattern Recognition, 2019


License
-------
Copyright 2019 MVTec Software GmbH

This work is licensed under a Creative Commons 
Attribution-NonCommercial-ShareAlike 4.0 International License.

You should have received a copy of the license along with this work.
If not, see http://creativecommons.org/licenses/by-nc-sa/4.0/.

For using the data in a way that falls under the commercial use clause
of the license, please contact us.


Contact
-------
If you have any questions or comments about the dataset, feel free to
contact us via: paul.bergmann@mvtec.com, fauser@mvtec.com,
sattlegger@mvtec.com, steger@mvtec.com
```

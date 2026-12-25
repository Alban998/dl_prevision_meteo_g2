# Prévision météorologique par Deep Learning

**Auteur :** Alban Komla HENOVI
**Cours :** Atelier de Deep Learning dans le cadre du cours de Machine Learning, Deep Learning et Image Processing
**Sous la supervision de :** Mme Ayah LYACOUBI

## Accès rapide

- [Dépôt GitHub](https://github.com/Alban998/dl_prevision_meteo_g2)
- [GeoWeb Météo Atlas](https://meteo-atlas-web.onrender.com/)
- [Documentation interactive de l'API](https://meteo-atlas-api.onrender.com/docs)

## Objectif

Ce projet étudie la prévision de la température moyenne du lendemain à partir
de données météorologiques historiques pour la région de Rabat-Salé, au Maroc.
Les données journalières sont récupérées depuis l'API historique Open-Meteo,
qui fournit une réanalyse ERA5.

Le notebook compare trois approches :

- une prévision zéro-shot avec Chronos-2 ;
- une adaptation de Chronos-2 par LoRA lorsque `peft` est disponible, sinon par fine-tuning complet ;
- un réseau récurrent GRU entraîné avec PyTorch ;
- un réseau récurrent LSTM entraîné avec PyTorch.

## Modèle préentraîné et apprentissage par transfert

Le projet comprend une démonstration de prise en main d'un modèle de Deep
Learning déjà entraîné. Chronos-2 est chargé depuis un modèle préentraîné et
utilisé en mode **zero-shot** pour produire des prévisions sans réentraîner ses
poids. Cette étape relève de l'utilisation d'un modèle préentraîné et constitue
une base solide pour une démarche de transfert learning ; le transfert learning
au sens strict nécessiterait ici une adaptation supplémentaire, par exemple un
fine-tuning ou l'entraînement d'une tête sur les représentations du modèle.

En parallèle, les modèles GRU et LSTM sont entraînés localement avec PyTorch.
La comparaison permet de distinguer clairement l'utilisation d'un modèle
préentraîné, l'entraînement supervisé d'architectures récurrentes et l'analyse
quantitative de leurs performances.

Ce projet met donc en évidence les compétences suivantes :

- prise en main et déploiement d'un modèle préentraîné ;
- appropriation et préparation d'une base de données météorologiques ;
- conception d'un protocole d'évaluation chronologique ;
- entraînement, comparaison et analyse de modèles Deep Learning ;
- interprétation des métriques et des résultats expérimentaux.

Une fenêtre de sept jours est utilisée pour prévoir la température du jour
suivant. L'évaluation porte sur les 60 derniers jours de la série, conservés
comme période de test chronologique.

## Apprentissage par transfert et fine-tuning

Chronos-2 est un modèle préentraîné de prévision de séries temporelles. Le
projet l'évalue d'abord en mode zero-shot, puis adapte une copie du modèle aux
données météorologiques locales. Le notebook sélectionne LoRA lorsque `peft`
est disponible ; sinon, il utilise explicitement un fine-tuning complet. Le
jeu de test final n'est jamais utilisé pendant cette adaptation.

Cette démarche démontre la capacité à prendre en main un modèle de Deep
Learning déjà entraîné, à préparer des données spécifiques, à déployer un
protocole d'adaptation et à comparer objectivement les performances avant et
après fine-tuning.

## Arborescence

```text
dl_prevision_meteo_g2/
├── data/                         # données générées localement
├── models/                       # poids et paramètres sauvegardés
├── backend/                      # API FastAPI et Dockerfile
├── frontend/                     # interface React/Vite et carte Leaflet
├── notebooks/
│   └── 01_weather_forecasting.ipynb
├── src/                          # code factorisé du projet
├── tests/                        # tests futurs
├── docker-compose.yml            # exécution locale des deux services
├── render.yaml                   # configuration du déploiement Render
├── requirements.txt
└── README.md
```

## Installation

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
```

Ouvrir ensuite `notebooks/01_weather_forecasting.ipynb` et exécuter les
cellules dans l'ordre. Le notebook télécharge automatiquement les données
Open-Meteo et sauvegarde localement les poids du GRU ainsi que les paramètres
du normaliseur.

## Données et variables

La période étudiée couvre 2023–2025. Les variables utilisées sont :

- température moyenne à 2 m ;
- précipitations cumulées ;
- pression de surface moyenne ;
- vitesse maximale du vent à 10 m ;
- humidité relative moyenne à 2 m.

Les données sont agrégées au pas journalier par l'API Open-Meteo et nettoyées
avant l'entraînement.

## Évaluation

Les modèles sont comparés avec la MAE, la RMSE et le coefficient de détermination
R². Le découpage respecte l'ordre temporel afin d'éviter une fuite d'information
entre l'entraînement et le test.

## Références

- [Open-Meteo Historical Weather API](https://open-meteo.com/en/docs/historical-weather-api)
- [Chronos-2](https://huggingface.co/amazon/chronos-2)
- [PyTorch documentation](https://pytorch.org/docs/stable/)

## Géoweb — Météo Atlas

### Version en ligne

Le GeoWeb est accessible à l'adresse suivante :

**[Ouvrir Météo Atlas](https://meteo-atlas-web.onrender.com/)**

L'API FastAPI est disponible séparément avec sa documentation Swagger :

**[Ouvrir la documentation de l'API](https://meteo-atlas-api.onrender.com/docs)**

Le projet comprend une interface cartographique premium construite avec React,
Leaflet et une API FastAPI. Elle permet de rechercher une ville, d'explorer la
carte par clic, de consulter la situation actuelle, les prévisions à 7 jours et
l'évolution horaire sur 24 heures. Les données sont servies par le backend
depuis Open-Meteo afin de centraliser les appels et de préparer un déploiement
propre.

### Lancement local

```powershell
# Terminal 1 — API
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r backend/requirements.txt
uvicorn backend.app.main:app --reload --port 8000

# Terminal 2 — frontend
cd frontend
npm install
npm run dev
```

L'application est disponible sur `http://localhost:5173` et l'API sur
`http://localhost:8000/docs`.

### Lancement avec Docker

```powershell
docker compose up --build
```

Le frontend est alors disponible sur `http://localhost:8080`.

### Déploiement Render

Le déploiement est décrit dans `render.yaml` et comprend deux services :

- `meteo-atlas-api` : API FastAPI exécutée avec Docker ;
- `meteo-atlas-web` : interface React publiée comme site statique.

La variable `VITE_API_URL` doit pointer vers l'URL publique de l'API et
`CORS_ORIGINS` vers celle du frontend. Les deux services peuvent être
synchronisés automatiquement avec la branche `master`.

La frontière utilisée par la carte est dérivée de `data/communes_maroc2.gpkg`
avec `scripts/prepare_weather_zone.py`. La grille météo est interpolée côté
frontend à partir des points Open-Meteo afin d'obtenir une surface continue,
plutôt qu'un affichage limité à des marqueurs ponctuels.

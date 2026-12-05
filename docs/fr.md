# Quartz Solar

La production de vos panneaux solaires, prévue toutes les 15 minutes pour les 48
prochaines heures, pour lancer le lave-linge, le chauffe-eau ou la pompe de la
piscine quand le soleil est là.

La prévision vient de
[Quartz Solar](https://github.com/openclimatefix/open-source-quartz-solar-forecast),
la prévision solaire open source
d'[Open Climate Fix](https://openclimatefix.org), une association **à but non
lucratif** : un modèle d'apprentissage automatique entraîné sur environ 25 000
installations solaires, nourri des prévisions météo d'Open-Meteo. Son API
publique est gratuite, sans compte ni clé. Elle est fournie **sans garantie** :
c'est une prévision, pas une mesure, et un service gratuit qui peut changer ou
s'arrêter.

Développée sans le matériel : vos retours sont les bienvenus. Sans lien avec
Open Climate Fix.

## Présentation

- Un appareil par installation, **Prévision solaire Quartz** : la puissance
  prévue maintenant, l'énergie d'aujourd'hui, du reste du jour et de demain, le
  pic de puissance du jour et son heure.
- Un widget de tableau de bord : la courbe prévue d'aujourd'hui (ou d'aujourd'hui
  et demain) de toutes vos installations réunies, avec les énergies et le pic.
- Un déclencheur de scène : la production prévue passe au-dessus d'un seuil
  pendant au moins un temps donné.
- Une action de scène : trouver les heures les plus ensoleillées dans un délai
  donné.

Les appareils ont les mêmes fonctionnalités que l'intégration Forecast.Solar :
ajoutez les deux pour comparer les deux prévisions.

## Prérequis

- Gladys Assistant 5.2.0 ou plus récent.
- Une maison avec sa position dans Gladys (**Paramètres > Maisons**).
- Un accès à Internet depuis la machine de Gladys.

## Installation

1. Dans Gladys, allez dans **Intégrations → Installer depuis GitHub**.
2. Saisissez l'adresse du dépôt :
   `https://github.com/guim31/gladys-quartz-solar`.
3. Acceptez l'accès à la position des maisons : la prévision en a besoin.

## Configuration

Jusqu'à trois installations, une par groupe de panneaux de même inclinaison et
orientation (un toit est-ouest en fait deux) :

- **Puissance crête (kWc)** : la somme des panneaux, `3,5` ou `3.5`. Vide :
  l'installation est désactivée.
- **Inclinaison (°)** : 0 = à plat, 90 = vertical. 35 par défaut.
- **Orientation (°)** : la direction vers laquelle les panneaux sont tournés,
  depuis le nord : 90 = est, 180 = sud, 270 = ouest.
- **Maison** : où sont les panneaux. Vide : la première maison qui a une
  position.

**Langue des noms de fonctionnalités** : utilisée quand un appareil est ajouté ;
les noms ne changent plus ensuite.

Ajoutez ensuite les appareils depuis l'onglet **Découverte**.

## L'appareil de prévision

| Fonctionnalité                     | Unité | Signification                                              |
| ---------------------------------- | ----- | ---------------------------------------------------------- |
| Puissance prévue maintenant        | W     | La puissance prévue pour le quart d'heure en cours         |
| Énergie prévue aujourd'hui         | kWh   | Toute la journée, de minuit à minuit                       |
| Énergie prévue reste du jour       | kWh   | De maintenant jusqu'à minuit                               |
| Énergie prévue demain              | kWh   | Toute la journée de demain                                 |
| Pic de puissance prévu aujourd'hui | W     | Le quart d'heure le plus fort de la journée                |
| Heure du pic prévu aujourd'hui     | texte | Son heure (`10:15`), à l'heure de Gladys ; `-` sans soleil |

L'appareil est en lecture seule. Ses valeurs suivent l'horloge de Gladys :
« aujourd'hui » commence à minuit, heure locale.

## Widget du tableau de bord

**Prévision solaire** : la puissance prévue d'aujourd'hui (ou d'aujourd'hui et
demain) en courbe, en kW, le pic marqué, avec des tuiles pour maintenant,
aujourd'hui, le reste du jour et demain, puis l'heure du pic et de la dernière
lecture. Réglages : la courbe affichée, et l'affichage des tuiles et des lignes
d'état. Le widget additionne toutes les installations.

## Déclencheur de scène

### La production solaire prévue passe au-dessus d'un seuil

Toutes installations confondues. Se déclenche quand commence un quart d'heure où
la puissance prévue atteint le **seuil** (250 W à 5 kW) et y reste au moins le
**temps** choisi (15 minutes à 3 heures) : de quoi faire tourner un lave-linge au
soleil. Puis rien jusqu'à la fin de cette période, même si une prévision plus
récente la prolonge : une fois par période ensoleillée. Un seul quart d'heure sous
le seuil entre deux au-dessus ne coupe pas la période. Gladys démarrée plus de 10
minutes après le début d'un quart d'heure : celui-ci ne déclenche rien, le
suivant si.

Variables : la puissance prévue maintenant (W), la fin de la période (`HH:MM`),
sa durée en minutes et son énergie (kWh).

## Action de scène

### Trouver les heures prévues les plus ensoleillées

La plage de la **durée** choisie (30 minutes à 6 heures), à partir de maintenant
et dans le **délai** choisi (6 à 36 heures), où toutes les installations
réunies doivent produire le plus. Sorties : si elle commence maintenant, sa date
et son heure de début, sa fin, son énergie (kWh), sa puissance moyenne (W) et
les minutes avant son début. Échoue (en rouge) si aucun soleil n'est prévu dans
ce délai.

## Exemples de scènes

- _Laver au soleil_ : déclencheur « production au-dessus de 1,5 kW pendant au
  moins 2 heures », action : allumer la prise du lave-linge.
- _Programmer le lave-vaisselle_ : chaque matin à 8 h, « trouver les 2 heures
  les plus ensoleillées dans les 12 prochaines heures », puis attendre l'heure de
  début renvoyée et allumer la prise.

## Rafraîchissement et usage de l'API

- Une requête par installation et par heure, la première de la journée depuis
  minuit (heure locale) pour que la journée soit complète ; les quarts d'heure
  passés gardent la prévision faite pour eux.
- La prévision est gardée dans le volume de l'intégration : un redémarrage ne
  perd pas la journée et ne redemande pas tout de suite.
- Les coordonnées envoyées sont celles de la maison, **arrondies à 0,01° (1 km
  environ)**.
- Après un échec : nouvel essai après 5, 10, 20, 40 puis 60 minutes, la dernière
  prévision restant utilisée. L'état passe au rouge après 3 heures sans réponse.
- **Lire la prévision maintenant** (page de l'intégration) lit toutes les
  installations tout de suite (au plus une fois toutes les 10 minutes).

## Dépannage

- _« Aucune position »_ : renseignez la position de la maison dans
  **Paramètres > Maisons**, ou choisissez une maison qui en a une.
- _« Une puissance crête est illisible »_ : écrivez-la en kWc, avec des chiffres
  seulement, `3,5` ou `3.5`.
- _L'API Quartz Solar ne répond pas_ : le service est gratuit et tenu par une
  association ; la dernière prévision reste utilisée. `LOG_LEVEL=debug` affiche
  chaque requête.

## Limites

- Une prévision sans garantie, d'un modèle entraîné surtout sur des
  installations britanniques : comparez-la quelques jours avec votre onduleur.
- L'ombre, la neige, un onduleur qui écrête et le stockage sur batterie ne sont
  pas modélisés.
- Aucune restriction de pays, mais la qualité hors d'Europe n'est pas
  documentée.
- Les filtres de scène ne comparent que des égalités : seuils et durées sont des
  listes fixes.

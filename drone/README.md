# CielDrone

Application web installable sur téléphone (PWA) pour préparer un vol de drone en France.

## Ce qu'elle fait

- **Carte** : fond Plan IGN, Satellite (IGN) ou OpenStreetMap, avec ces couches :
  - Restrictions drones de la DGAC (hauteurs max. en catégorie ouverte)
  - Zones interdites à la prise de vue aérienne
  - Plans de servitudes aéronautiques (PSA)
  - Parcs nationaux, réserves naturelles nationales et régionales, arrêtés de biotope, Natura 2000 (ZPS et SIC), parcs naturels régionaux
- **Analyse d'un point** (touchez la carte, cherchez une adresse ou utilisez « Me localiser ») : hauteur max. autorisée, remarques DGAC, zones naturelles avec lien vers la fiche INPN, prise de vue interdite, servitudes, météo (vent à 10 m et 120 m, rafales, pluie, visibilité, lever et coucher du soleil) et indice Kp.
- **Analyse d'une zone** : tracez un polygone, l'appli donne la contrainte la plus forte sur toute la zone et sa surface.
- **Prévol** : check-list (documents, zone, météo, matériel, terrain) et notes, gardées sur le téléphone.
- **Missions** : points et zones enregistrés, renommables, exportables en GeoJSON.

Données : IGN Géoplateforme (data.geopf.fr), DGAC, PatriNat (OFB/MNHN), Open-Meteo, NOAA SWPC. Aucune clé d'API n'est nécessaire.
Ces informations sont indicatives : vérifiez toujours les NOTAM, les SUP AIP et les arrêtés préfectoraux.

## Mise en ligne

Il suffit de servir le dossier `drone/` en HTTPS. Le HTTPS est nécessaire pour la géolocalisation et l'installation.

- **Netlify Drop** : glissez le dossier `drone` sur https://app.netlify.com/drop.
- **GitHub Pages** : publiez le dossier depuis un dépôt public, ou depuis ce dépôt si votre offre GitHub permet Pages sur les dépôts privés.

Pour l'installer sur iPhone : ouvrez l'adresse dans Safari, appuyez sur Partager, puis « Sur l'écran d'accueil ». Sur Android : Chrome, menu ⋮, puis « Installer l'application ».

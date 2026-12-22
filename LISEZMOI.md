# Pique en ligne — version de base

Jeu de Pique à 4, chacun pour soi, avec 4 tables, des bots pour les places vides,
une limite de points réglable par table, le surmontage et la main bolée avec dénonciation.

## Jouer entre amis

- Le jeu est en ligne : https://pique-en-ligne.onrender.com
- Chacun choisit un pseudo, gardé sur son téléphone : pas de compte à créer.
- Pour jouer à la même table : un joueur rejoint une table, touche « Inviter des amis » et envoie
  le lien (par exemple `…/#table-2`). Ceux qui l'ouvrent arrivent directement à cette table.
- Le premier assis est l'hôte. Il choisit la limite de points et s'il veut compléter avec des bots.
  Sans bots, la partie ne démarre qu'à 4 joueurs.
- Si quelqu'un quitte en cours de partie, un bot garde sa place et ses points jusqu'à son retour.

## Installer l'appli sur le téléphone

- Android (Chrome) : bouton « Installer l'appli » dans le salon, ou menu ⋮ > « Installer l'application ».
- iPhone : ouvrir le lien dans Safari, bouton Partager, puis « Sur l'écran d'accueil ».
- L'appli s'ouvre alors en plein écran, avec son icône, comme une vraie application.

## Lancer sur ton PC (pour tester)

1. Installe Node.js 18 ou plus récent (nodejs.org).
2. Dans le dossier du projet :
   ```
   npm install
   npm start
   ```
3. Ouvre http://localhost:3000. Tes camarades sur le même Wi-Fi ouvrent
   http://ADRESSE-IP-DE-TON-PC:3000.

## Mettre en ligne gratuitement (Render)

1. Crée un dépôt GitHub et mets-y tout le dossier (sauf `node_modules`).
2. Sur render.com, choisis « New > Web Service » et branche le dépôt.
3. Réglages : Build command `npm install`, Start command `npm start`, offre Free.
4. Render te donne un lien du type `https://pique-xxxx.onrender.com` : partage-le à tes camarades.

En offre gratuite, le serveur s'endort après 15 minutes sans visite.
La première ouverture prend alors environ une minute.

## Héberger sur ton téléphone (Termux)

```
pkg install nodejs
cd pique
npm install
npm start
```
Le jeu tourne sur le port 3000 de ton téléphone. Les autres doivent être sur le même réseau.

## Organisation du code

- `shared/engine.js` : les règles (barème, surmontage, bolé, plis, bots).
- `shared/table.js` : les tables, l'arbitre, les minuteries, le salon.
- `server.js` : le serveur Socket.io.
- `public/` : l'interface et le dessin des cartes (`cards.js`).
- `public/cartes/` : les images des cartes (Vectorized Playing Cards de Chris Aguilar, licence LGPL, voir le dossier).
- `public/fond-as.svg` : l'as de pique du fond de table. Pour le remplacer par une autre image, garde le même nom ou change-le dans `style.css`.
- `build-demo.js` : fabrique le dossier `demo/`, une version solo contre 3 bots, sans serveur.

## Règles codées

- Annonce de 2 à 13 plis, dans l'ordre, en partant de la gauche du donneur.
- Surmontage : tant qu'il reste au moins 4 plis en l'air sur 13, tout le monde +1.
- Barème, annonce n et t plis : t < n → −10n ; de n à 2n → 10n + t ; au-delà de 2n → −10n.
- Pique jouable dès le premier pli. On doit fournir la couleur demandée si on peut.
- Bolé : déclaré par le joueur, jamais automatique, avant la première carte jouée.
  Ses cartes s'affichent à tous, les autres ont 20 secondes pour valider ou verser contre lui.
  - Personne ne verse : on redistribue, sans points, même si c'était une triche.
  - Quelqu'un verse et le jeu était bien bolé : on redistribue, sans pénalité.
  - Quelqu'un verse et c'était faux : le tricheur perd 10 fois son annonce (20 s'il n'a pas annoncé),
    chacun des autres gagne 10 fois son annonce (20 s'il n'a pas annoncé).
- Fin de partie dès qu'un joueur atteint la limite ; égalité en tête → main supplémentaire.
- 40 secondes par coup : passé ce délai, l'ordinateur joue à ta place.
- Si tu quittes en cours de partie, un bot garde ta place et tes points. Reviens avec le même
  téléphone et le même navigateur pour la reprendre.

## Chat, vocal et sons

- **Chat écrit** : bouton bulle à côté de ton nom. Les messages défilent sur la table, nom en rouge, et s'effacent après quelques secondes.
- **Vocal** : bouton micro pour rejoindre ou quitter le vocal, puis bouton pour couper ton micro. Chacun le rejoint quand il veut. La voix passe directement entre les téléphones (WebRTC).
  Limite : sans serveur relais (TURN), certains réseaux mobiles ou wifi d'entreprise peuvent bloquer la voix. Le texte, lui, marche toujours.
- **Bruitages** : bouton haut-parleur pour couper ou remettre les sons du jeu (distribution, carte posée, pli gagné, ton tour). Ils marchent après ton premier toucher sur l'écran.
- **Annonces** : une fois les 4 annonces faites, la partie démarre au bout de 5 secondes. Jusqu'à la première carte jouée, chacun peut encore modifier son annonce sans aucune pénalité.

## Comptes joueurs

- On se connecte avec un pseudo et un code à 4 chiffres. Un pseudo libre crée le compte (code tapé deux fois).
- Le pseudo est unique (majuscules et minuscules confondues) ; les noms des bots sont réservés.
- 5 codes faux de suite bloquent ce pseudo 10 minutes.
- Une seule connexion à la fois : se connecter sur un autre appareil déconnecte le premier.
- L'appareil garde une clé de session : au retour, on est reconnecté sans retaper le code. « Se déconnecter » efface cette clé.
- Statistiques gardées d'une soirée à l'autre : parties, victoires, points, record, tournois gagnés, triches démasquées. Section « Classement » sur l'accueil.

## Base de données (Neon)

- Le serveur lit l'adresse de la base dans la variable d'environnement `DATABASE_URL` (réglée dans Render > Environment). Elle ne doit jamais être écrite dans le code ni partagée.
- Les tables `players` et `sessions` sont créées toutes seules au démarrage.
- Sans `DATABASE_URL` (tests sur ton PC), les comptes sont gardés en mémoire et disparaissent à l'arrêt du serveur.

## Tournois

- Accueil > Tournois : n'importe qui crée un tournoi (nom, limite, formule « 4 joueurs par table » ou « 3 joueurs + 1 bot ») et partage le lien `#tournoi-CODE`.
- À chaque tour, la moitié haute des humains de chaque table monte chez les gagnants, le reste joue entre perdants, jusqu'à la finale et au classement complet. Les bots ne montent jamais.

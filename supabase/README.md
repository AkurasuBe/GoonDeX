# Activation de la communauté

## Vidéos PornDeX

Sur un site existant, exécuter `porndex.sql` après la création de la table des vidéos. Les vidéos existantes restent dans le catalogue principal. Chaque nouveau lien est enregistré dans le catalogue choisi au moment de l’ajout. Un lien peut figurer une fois dans chacun des deux catalogues.

## Catégorie Actrices

Sur une installation existante avec administration et GoonMaster à jour, exécuter une fois `actrices.sql` dans Supabase. Ce script crée la table, actualise les fonctions de vote, de modération et de tirage et active le journal des modifications. Les visiteurs peuvent consulter les fiches. Les comptes connectés peuvent les créer et les modifier. La suppression est réservée aux modérateurs.

Pour une nouvelle installation, exécuter `install.sql` puis `admin.sql`. La catégorie est déjà intégrée aux deux scripts.

## GoonMaster

Exécuter `boosters.sql` pour installer ou mettre à jour toutes les fonctions GoonMaster. Les anciens correctifs isolés ne sont plus nécessaires. La publication de la vitrine utilise le profil public de `profiles-plus.sql`. Les vitrines restent privées tant que le profil public est désactivé.

Les boosters normaux et bonus avancent les deux compteurs indépendants de 50 et 150 ouvertures. Chaque rang remet son compteur à zéro. Un rang indisponible reste dû jusqu’à son retour. À la première installation, les compteurs sont estimés à partir des 150 dernières ouvertures et des cartes encore présentes. Les suppressions et recyclages ultérieurs ne changent plus les compteurs.

### Classement des cartes

Dans **Administration → Raretés**, les images sans rang restent hors des tirages jusqu’à leur classement. « Sélectionner les résultats » inclut toutes les pages du filtre courant. « Ma sélection » permet de relire le lot avant confirmation. Le classement automatique remplace les rangs de commune à épique dans ce lot et préserve les légendaires et mythiques. Les proportions 50/20/15/15 sont arrondies par la méthode des plus grands restes. Les anciens scripts `rarities-*-once.sql` visent tout le catalogue et ne sont pas nécessaires.

## Installation

Dans l’éditeur SQL du projet Supabase, exécuter uniquement `install.sql`. Ce fichier regroupe `library.sql`, `community.sql` et `videos.sql` en une transaction. Si les deux premiers scripts ont déjà été exécutés, `videos.sql` seul suffit. Ces scripts peuvent être rejoués. Ils utilisent les quatre tables de fiches du projet et Supabase Auth. Le déploiement GitHub Pages ne les applique pas.

Pour désigner un modérateur, remplacer la valeur entre apostrophes par l’identifiant du compte dans Authentication > Users, puis exécuter cette instruction dans l’éditeur SQL administrateur.

```sql
insert into public.gx_moderators(user_id)
values ('UUID_DU_COMPTE') on conflict do nothing;
```

Actualiser le site après l’attribution du rôle. Pour le retirer, supprimer la ligne correspondante dans `gx_moderators`.

## Profils enrichis

Après `install.sql`, exécuter `profiles-plus.sql` une fois. Ce complément ajoute le partage facultatif et la conservation des badges par compte. Aucun changement de rôle n’est nécessaire. Les badges sont cosmétiques et ne confèrent aucun droit.

Le profil est privé par défaut. Activer le partage dans Mon profil pour copier son lien. Désactiver le partage empêche les prochaines consultations. Les attributions déjà visibles dans les fiches restent publiques. Un avatar HTTPS externe est chargé depuis son hébergeur.

## Fonctionnement

- Chaque compte dispose d’un vote modifiable de 1 à 5 par fiche. Seul le premier vote compte dans la fenêtre glissante de sept jours. La note d’origine reste intacte.
- Les classements partagent les moyennes, les volumes de votes et les totaux de favoris synchronisés. Les noms de collections et les votes individuels des autres comptes restent privés.
- Les fiches sont identifiées par catégorie et identifiant, avec le nom en secours. Sur une table sans identifiant permanent, renommer la fiche change sa clé.
- Les signalements sont réservés aux utilisateurs connectés. Seuls les modérateurs peuvent lire et modifier leur état. Traiter un signalement ne modifie pas la fiche.
- Les profils utilisent le pseudo existant et l’avatar enregistré dans les métadonnées Auth. Les badges obtenus sont conservés même après un retrait de favoris ou un effacement de l’historique. Seul le badge est synchronisé, pas l’historique.
- Le classement des contributions repose sur le champ historique `created_by` et les fiches chargées. Ce champ descriptif ne confère aucun droit.
- Le catalogue vidéo est public. Un compte connecté peut publier des liens et modifier ou supprimer ses propres vidéos. La liste « À regarder plus tard » est synchronisée par compte et privée.
- Les anciens liens locaux restent accessibles dans Vidéos > Anciens liens sur cet appareil, depuis le navigateur et le site où ils ont été ajoutés. « Vérifier et publier » préremplit le formulaire. La publication exige une validation explicite. Les fichiers vidéo restent sur les sites sources.
- L’historique et les réglages avancés restent sur l’appareil.

## Vérification

Avec deux comptes distincts, vérifier qu’une seconde note du même compte remplace la première. Vérifier ensuite qu’un signalement envoyé par un compte ordinaire apparaît dans la file du modérateur et que le compte ordinaire ne peut pas consulter cette file.

## Administration

Après install.sql, exécuter admin.sql dans le SQL Editor avant publication. Les modérateurs déjà inscrits conservent leurs droits. Seuls les modérateurs peuvent supprimer les fiches des quatre collections. Les règles des vidéos restent inchangées.

Le journal commence à l’installation du script et suit les fiches, vidéos et signalements. Seuls les modérateurs peuvent le consulter. La liste Images indique les échecs de chargement observés dans cet onglet et se vide au rechargement.

## Abonnements, collections partagées et notifications

Pour une base existante avec install.sql, appliquer profiles-plus.sql et admin.sql si nécessaire, puis social.sql. Chaque fichier peut être rejoué. Aucun nouveau rôle à attribuer.

- La table gx_following conserve les pseudos suivis par chaque compte. Le fil repose sur le champ created_by des fiches. Un pseudo ne constitue pas une preuve de propriété.
- Le bouton Partager dans Favoris publie le nom et les références des fiches de la collection choisie. Toute personne ayant le lien peut les consulter. Un nouveau partage de même nom remplace la copie. Les modifications et la suppression de la collection privée ne désactivent pas la copie. Utiliser Abonnements pour révoquer le lien.
- La table gx_inbox conserve les compteurs des contributions, les dates de détection et les 50 dernières notifications avec leur état de lecture. La synchronisation intervient au chargement des données communautaires et au marquage comme lu. La reprise vidéo et l’historique restent locaux.

Pour vérifier le déploiement, ouvrir un lien en navigation privée, révoquer le partage, puis recharger le lien. Vérifier également la lecture des notifications sur deux appareils avec le même compte.
### Booster Prisme

Sur une base existante, exécuter `premium.sql` après `actrices.sql` et `open-ten.sql`. Les installations neuves via `install.sql` incluent déjà Prisme. Vérifier ensuite avec `verify.sql`.

Prisme coûte 30 éclats par ouverture et utilise les mêmes garanties que le classique. Les taux de base par carte sont de 25 %, 22 %, 20 %, 18 %, 12 % et 3 % de commune à mythique. L’image facultative se place dans `public/booster-prisme.png`.

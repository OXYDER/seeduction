# Règles obligatoires du dépôt Seeduction

## Ne jamais retirer des fonctionnalités pour construire une version

- Ne jamais supprimer, déplacer, renommer, mettre temporairement de côté, commenter ou restaurer ensuite des fichiers source afin de faire réussir une compilation ou une publication.
- Ne jamais construire un APK « sans les reprises de matchs », puis remettre les fichiers après la compilation. Un APK ainsi produit ne contient pas ces fonctions, même si le dépôt semble ensuite intact.
- Les reprises des diffusions en direct sont une fonctionnalité requise : enregistrement sur le relais, conservation des trois dernières archives terminées, affichage dans la section **Hockey** de Seeduction TV et lecture HLS. Elles doivent rester dans chaque APK distribué.
- Toujours compiler le projet Android complet tel qu'il est dans le commit destiné à être publié : `cd android-player && ./gradlew --no-daemon clean assembleRelease`.
- Si la compilation échoue, ne contourne jamais l'erreur en retirant des fichiers ou en revenant à une version antérieure de ces fichiers. Lis le message d'erreur, corrige le code ou la configuration de façon permanente, puis relance la compilation complète.
- Avant de publier un APK, vérifier que les sources de la fonctionnalité de reprises sont présentes et incluses dans le commit. Vérifier aussi le succès de la tâche Gradle qui construit cet APK.
- Ne jamais annoncer qu'un APK contient les reprises si l'APK a été construit sans les fichiers de cette fonctionnalité.
- Ne pas réécrire, réinitialiser ou écraser le travail local de l'utilisateur. Examiner d'abord `git status` et préserver les modifications non commitées.

## Publication

- Utiliser `tools/publier-lecteurs.bat` / `tools/publier-lecteurs.mjs` pour la publication standard.
- Le script de publication doit compiler le code source complet. Ne pas le modifier pour exclure des fichiers ou des fonctionnalités.
- Une compilation locale et la publication sur le site ne sont pas considérées réussies tant que la vérification de l'empreinte SHA-256 du fichier publié n'a pas réussi.

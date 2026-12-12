# Masque

Retirez les noms d'un document avant de le confier à une IA, puis rétablissez-les dans sa réponse.

Masque est un fichier HTML unique. Il s'ouvre dans le navigateur, sans installation, et sa politique de sécurité lui interdit tout accès au réseau.

## Démarrer

1. Téléchargez `masque.html` et ouvrez-le dans Chrome, Edge ou Firefox.
2. Choisissez « Essayer avec un exemple » pour découvrir l'outil avec des personnes fictives.
3. Importez vos listes depuis PRONOTE : *Imports/Exports > TXT/CSV/XML > Exporter un fichier texte*, au format TXT ou CSV.
4. Masquez, relisez, envoyez à l'IA, puis rétablissez les identités.

## Fonctions

- Import des élèves et de leurs responsables, des personnels, de mots libres
- Texte, Word, Excel, PowerPoint, LibreOffice, PDF (texte seul), courriels `.eml`
- Coordonnées, identifiants, dates de naissance, personnes hors référentiel
- Sessions enregistrées dans le navigateur, chiffrées (AES-GCM, PBKDF2)
- Aide intégrée et visite guidée

## Limites à connaître

- **Pseudonymiser n'est pas anonymiser.** Le résultat reste une donnée personnelle au sens du RGPD. Avant tout usage avec de vraies données, consultez votre délégué à la protection des données.
- La détection n'est pas garantie : surnoms inconnus, fautes, indices de contexte et texte dans les images peuvent passer. Relisez toujours.
- Essais réalisés uniquement avec des données fictives, dans un navigateur de type Chrome. Outil sans certification ni audit de sécurité.
- Un mot de passe perdu ne se récupère pas.

## Ne déposez jamais de données réelles dans ce dépôt

Ni export PRONOTE, ni document d'élève, ni fichier coffre, y compris dans les tickets. Pour signaler un défaut, utilisez un exemple inventé.

## Construire depuis les sources

```
npm ci
python3 build.py
```

## Licence

MIT, voir `LICENSE`. Auteur : julientexier86.

## Composants tiers

| Composant | Licence |
|---|---|
| JSZip 3.10.2 | MIT (au choix avec GPL-3.0) |
| PDF.js 3.11.174 | Apache-2.0, utilisé avec `isEvalSupported: false` |
| Atkinson Hyperlegible | SIL OFL 1.1 |
| Bricolage Grotesque | SIL OFL 1.1 |

Les textes complets sont dans `LICENCES-TIERCES.txt`.

Outil développé avec l'assistance de Claude (Anthropic).

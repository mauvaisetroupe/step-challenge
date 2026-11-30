# HUAWEI : ce qu'il reste à faire

Liste unique de ce qu'il reste pour que Step Challenge marche bien avec HUAWEI Health et passe la vérification Health Kit. Mise à jour le 2026-11-30, après la publication de la 1.20.0.

Les exigences de Huawei, point par point, sont dans [Vérification Huawei Health Kit](huawei-verification.md) ; l'historique technique dans [l'intégration Huawei](../explanation/huawei-integration.md). Cocher ici au fur et à mesure, et reporter les étapes importantes dans [`STATUS.md`](../STATUS.md).

**Échéance** : la permission de test (100 utilisateurs) expire fin novembre 2027. La vérification prend environ 15 jours ouvrés, plus chaque aller-retour.

## Où on en est

- Lecture de HUAWEI Health par l'API REST, sur tout téléphone Android avec HMS Core (ADR 0013) : 1.14.0 et suivantes.
- Marque « HUAWEI Health », retrait de l'accès, messages des scénarios 3.3 à 3.5, réveil de HMS Core : 1.16.0.
- Historique d'un mois (scope `historydata.open.month`) : 1.17.0, confirmé chez la testeuse.
- Accord explicite, journal des accords et des autorisations HUAWEI, export, choix de l'historique au retrait (ADR 0017) : 1.18.0, `api-v1.6.0` ; conditions et politique du 2026-11-27 (âge minimum 16 ans).
- Relecture des 30 derniers jours, à la baisse (ADR 0013, amendement du 2026-11-27) : 1.19.0, `api-v1.7.0`.
- Pas minute par minute de HUAWEI Health : courbe 1j, inactivité, minutes actives et score (ADR 0013, amendement du 2026-11-30) : codé, pour la 1.21.0, sans changement d'API.

## 1. Finir les publications en cours (le mainteneur)

- [ ] Tag `mobile-v1.19.0` (absent du dépôt local le 2026-11-29).
- [x] `api-v1.8.0` en service (déployée le 2026-11-29).
- [ ] Pousser le site (`architech-sport`) : conditions, politique, aide et FAQ des 1.18.0 et 1.19.0 ; l'aide HUAWEI Health (détail minute par minute) avec la 1.21.0.
- [ ] Avec un compte Google neuf : la case d'accord à la création du compte (pas testable avec le build de debug).

## 2. Retours des testeurs

- [x] **Testeuse HUAWEI** : diagnostic de la 1.20.0 (2026-11-30), ligne « Détail à la minute » : beaucoup de minutes, cadence réaliste. Branché (ADR 0013, amendement du 2026-11-30).
- [ ] **Testeuse HUAWEI**, avec la 1.21.0 : courbe 1j, inactivité et score sur aujourd'hui et sur des jours passés (le détail à la minute est-il gardé sur 30 jours ?).
- [ ] **Testeuse Mi Fitness** (pas en double) : corriger Santé Connect (aide Santé Connect, section 5), puis **Relire mes 30 derniers jours**. Un jour de plus de 30 jours : correction en base par le mainteneur. Si les doublons reviennent à chaque séance de sport : un diagnostic des enregistrements bruts par source, puis peut-être un filtrage.

## 3. Ce que la politique annonce et que le serveur ne fait pas encore (`vps-infra`)

À faire **avant** la demande de vérification : Huawei vérifie la politique.

- [ ] Sauvegardes de la base **chiffrées** (`age`) et gardées **7 jours**, par application.
- [ ] Disque du VPS : chiffré ou non (`lsblk -f`), pour la ligne « Stockage sécurisé » de la check-list.
- [ ] ADR 0001 de `vps-infra` : le VPS est au Canada, pas en France.

## 4. Vérification Health Kit

### Lot 4 — Consoles (le mainteneur)

- [ ] HUAWEI Developers → Health Service Kit : seulement « Lire les pas » et « Reading historical data / 1 month », rien en écriture.
- [ ] AppGallery Connect : nom de l'application exactement « Step Challenge » ; icône identique au Play Store.
- [ ] Nom du développeur identique à celui de la politique (« Lionel Coquin », section 11).
- [ ] Adresses de la fiche AppGallery (politique, aide) sur `sport.architech.lu` (ADR 0014).

### Lot 5 — Publication sur AppGallery

- [ ] Construire la version courante avec le profil `appgallery` ([publier sur AppGallery](../how-to/publish-on-appgallery.md)) et la soumettre.
- [ ] Décider du podomètre du téléphone dans le build AppGallery (gardé, ou retiré au profit de HUAWEI Health par défaut : voir l'ADR 0018, point ouvert 3).
- [ ] Accès de démonstration pour les examinateurs AppGallery (ADR 0006, point ouvert 6).

### Lot 6 — Le dossier de vérification

- [ ] Préparer, dans [huawei-verification.md](huawei-verification.md), le script de chaque vidéo et le texte anglais de chaque ligne de la check-list (proposé, pas encore écrit).
- [ ] Filmer une vidéo par scénario, de préférence sur un téléphone Huawei : 1.1 politique ; 2.1 marque ; 3.1 première autorisation ; 3.2 retrait dans l'application ; 3.3 retrait dans HUAWEI Health ; 3.4 autorisation incomplète (pas décochés, puis historique décoché) ; 3.5 interrupteur HUAWEI Health Kit coupé.
- [ ] Remplir `App Release Checklist.xlsx` en anglais. Remarques à prévoir : transfert vers le Canada (décision d'adéquation) ; profil et photo HUAWEI ID cochés d'office (connexion HUAWEI ID, pas Health Kit) ; base non chiffrée au repos si c'est le cas.
- [ ] Relire le guide et la check-list de Huawei juste avant (ils peuvent changer), puis **Get verified**.

## 5. Les téléphones Huawei sans services Google

Sans services Google, la connexion Google est impossible : l'application n'y est pas utilisable (sauf l'accès de démonstration). Ce n'est pas exigé par la vérification, mais c'est le public le plus concerné.

- [ ] Valider l'[ADR 0018](../adr/0018-sign-in-without-google.md) (connexion par code e-mail, adresse non conservée), état Proposé :
  - [ ] fournisseur d'envoi : Brevo gratuit (plafond de 300 par jour, bloquant) ou Scaleway (facturé au-delà de 300 par mois) ;
  - [ ] domaine d'envoi (sous-domaine conseillé) et où est géré le DNS d'`architech.lu`.
- [ ] Le mainteneur : compte chez le fournisseur, enregistrements SPF, DKIM et DMARC, variables d'environnement (`EMAIL_HASH_KEY`, `SMTP_*`, `EMAIL_FROM`).
- [ ] Code : migration `V009`, routes, écrans de connexion, « Ajouter la connexion par e-mail » dans Plus → Compte.
- [ ] Politique : connexion par e-mail et sous-traitant d'envoi (nouvelle version, à accepter de nouveau).
- [ ] Source des pas par défaut sans Santé Connect : HUAWEI Health plutôt que le podomètre (ADR 0018, point 3).
- [ ] Invitations depuis AppGallery : seulement par code, à dire sur la page des invitations (point 4).
- [ ] Tester sur un téléphone ou un émulateur sans services Google (point 5).

## 6. Plus tard, sous condition

- **Lecture en arrière-plan pour HUAWEI Health / [ADR 0016](../adr/0016-huawei-health-through-the-server.md)** (autorisation par notre serveur) : à reprendre si les amis d'utilisateurs HUAWEI se plaignent de pas en retard, si HMS Core fait abandonner l'installation, ou si le gel de HMS revient malgré la parade. La politique dit aujourd'hui que la lecture se fait application ouverte seulement : la changer avec la fonction.
- **HUAWEI ID** comme connexion (ADR 0018, option A), si le code e-mail freine les utilisateurs Huawei.
- **HarmonyOS NEXT** (version 5 et plus) ne fait plus tourner d'applications Android : hors de portée de l'application actuelle.
